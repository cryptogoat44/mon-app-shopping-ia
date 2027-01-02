-- 0077 (« Un motif à chaque retrait », point 4 de l'avocat, 30 décembre 2026) :
-- quand la modération arrête la page web d'un look, son auteur n'en savait
-- rien. Il est désormais prévenu dans l'app, avec le motif, comme pour une
-- publication masquée.
--
-- Retour en arrière (après avoir remis un serveur qui ne connaît pas 0077) :
--   drop function if exists look_stop_notice(uuid, uuid, uuid, text, text);
--   delete from moderation_actions where target_type = 'look';
--   alter table moderation_actions drop constraint if exists moderation_actions_target_type_check;
--   alter table moderation_actions add constraint moderation_actions_target_type_check
--     check (target_type in ('user', 'post', 'comment', 'piece', 'message', 'collection'));
-- Seules les décisions sur ces pages, et leurs notifications, sont perdues.
--
-- Ce qu'elle ajoute :
-- 1. moderation_actions accepte « look ». Les signalements, eux, ne changent
--    pas : une page de look se signale par e-mail, sans compte.
-- 2. look_stop_notice, pour le serveur seul : la décision et la notification
--    de l'auteur, ensemble ou pas du tout. Personne n'est prévenu deux fois.
--
-- Facultative pour le serveur : sans elle, la page s'arrête comme avant, sans
-- prévenir (lib/lookStopNotice.ts). ⚠️ À appliquer une fois ce serveur en
-- ligne : l'ancien ne sait pas lire une décision « look », et l'écran Activité
-- de l'auteur ne s'ouvrirait plus. Après 0057. D'abord sur spotto-dev-2
-- (migrer-dev), puis sur spotto-prod. Rejouable sans effet. Aucune ligne
-- existante n'est touchée.

do $$
begin
  if to_regclass('public.shared_looks') is null then
    raise exception 'Appliquez d''abord la migration 0057 (page look), puis relancez 0077.';
  end if;
end;
$$;

alter table moderation_actions drop constraint if exists moderation_actions_target_type_check;
alter table moderation_actions add constraint moderation_actions_target_type_check
  check (target_type in ('user', 'post', 'comment', 'piece', 'message', 'collection', 'look'));

create or replace function look_stop_notice(p_admin_id uuid, p_look_id uuid, p_user_id uuid, p_reason text, p_note text)
returns text
language plpgsql
set search_path = public
as $$
declare
  v_action uuid;
begin
  perform pg_advisory_xact_lock(hashtext('spotto_moderation'));
  if not exists (select 1 from admins a where a.user_id = p_admin_id) then
    return 'not_admin';
  end if;
  if p_reason is null then
    return 'invalid';
  end if;
  if exists (select 1 from moderation_actions m where m.target_type = 'look' and m.target_id = p_look_id) then
    return 'already_told';
  end if;
  insert into moderation_actions (admin_id, action, target_type, target_id, target_user_id, reason, note)
    values (p_admin_id, 'hide', 'look', p_look_id, p_user_id, p_reason, nullif(btrim(p_note), ''))
    returning id into v_action;
  insert into notifications (user_id, actor_id, type, moderation_action_id) values (p_user_id, null, 'moderation', v_action);
  return 'ok';
end;
$$;

revoke all on function look_stop_notice(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function look_stop_notice(uuid, uuid, uuid, text, text) to service_role;

notify pgrst, 'reload schema';
