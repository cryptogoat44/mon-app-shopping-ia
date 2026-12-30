-- Essai de la migration 0077 (l'auteur d'une page look arrêtée est prévenu). À
-- lancer sur une base d'ESSAI seulement (jamais spotto-prod) : tout se passe
-- dans une transaction annulée à la fin, rien ne reste. Résultat attendu :
-- « ESSAI 0077 : tout est bon » dans les messages, et aucune erreur.
begin;
do $$
declare
  v_admin uuid := gen_random_uuid();
  v_author uuid := gen_random_uuid();
  v_look uuid := gen_random_uuid();
begin
  insert into auth.users (id, email) values (v_admin, 'essai77-a@exemple.invalid'), (v_author, 'essai77-b@exemple.invalid');
  insert into admins (user_id) values (v_admin);

  set local role service_role;
  assert look_stop_notice(v_author, v_look, v_author, 'spam', null) = 'not_admin', 'un membre ne décide rien';
  assert look_stop_notice(v_admin, v_look, v_author, null, null) = 'invalid', 'jamais sans motif';
  assert not exists (select 1 from notifications where user_id = v_author), 'personne n''est prévenu pour rien';
  assert look_stop_notice(v_admin, v_look, v_author, 'inappropriate', '  ') = 'ok', 'arrêtée, avec un motif';
  assert look_stop_notice(v_admin, v_look, v_author, 'inappropriate', null) = 'already_told', 'une seule fois';
  assert (select count(*) from notifications n join moderation_actions m on m.id = n.moderation_action_id
          where n.user_id = v_author and n.actor_id is null and n.type = 'moderation'
            and m.target_type = 'look' and m.action = 'hide' and m.reason = 'inappropriate' and m.note is null and m.target_user_id = v_author) = 1, 'la notification et son motif';
  begin
    insert into reports (reporter_id, target_type, target_id, reason) values (v_author, 'look', v_look, 'spam');
    raise exception 'un signalement « look » est passé';
  exception when check_violation then null;
  end;
  reset role;
  raise notice 'ESSAI 0077 : tout est bon';
end;
$$;
rollback;
