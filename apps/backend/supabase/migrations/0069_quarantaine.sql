-- 0069 (« Quarantaine », 30 décembre 2026, étape 0 du site d'administration) :
-- une photo masquée ou retirée par la modération quitte vraiment son adresse
-- publique. Avant, un contenu masqué disparaissait de l'app, mais son fichier
-- restait lisible par quiconque avait gardé son adresse ; et une image retirée
-- était effacée tout de suite, sans rien pour répondre à une contestation.
--
-- Retour en arrière (seulement si l'espace « quarantaine » est VIDE : un
-- serveur plus ancien ne sait pas y reprendre une photo) :
--   drop function if exists moderation_files_version();
--   drop function if exists moderation_first_report_hide(uuid, uuid, integer, integer);
--   drop function if exists moderation_remove_profile_part_kept(uuid, uuid, text, text, text, integer);
--   drop function if exists moderation_remove_collection_image_kept(uuid, uuid, uuid, text, integer);
--   drop function if exists moderation_remove_image_kept(uuid, text, uuid, text, integer);
--   drop function if exists moderation_files_keep(uuid, text[], uuid, integer);
--   drop function if exists moderation_files_done(uuid, text, text);
--   drop function if exists moderation_files_claim(integer);
--   drop function if exists moderation_files_sync();
--   drop function if exists moderation_file_owned(text, uuid);
--   drop table if exists moderation_files;
-- L'espace lui-même se supprime ensuite dans Supabase (Storage).
--
-- Ce qu'elle ajoute :
-- 1. « quarantaine » : un espace de fichiers PRIVÉ. Personne ne le lit sans une
--    adresse signée par le serveur, courte.
-- 2. moderation_files : une ligne par fichier à ranger ou rangé. L'adresse
--    publique du fichier ne change nulle part ailleurs : rétabli, il retrouve
--    la même. `reason` : hidden (un contenu masqué, ou la photo d'un compte
--    suspendu) ou removed (une image retirée, gardée jusqu'à `purge_after`).
--    `state` : pending (encore à son adresse publique), held (rangé),
--    restoring (à remettre), purging (à effacer), missing (introuvable).
--    Effacée avec le compte.
-- 3. Des fonctions, pour le serveur seul :
--    moderation_files_sync : regarde ce qui est masqué MAINTENANT (y compris
--      ce qui l'était avant cette migration) et note quoi ranger, remettre ou
--      effacer. Elle peut être relancée sans fin : une panne se rattrape ;
--    moderation_files_claim, moderation_files_done : le serveur prend un
--      fichier (personne d'autre pendant 5 minutes), puis dit ce qui s'est
--      passé. Un échec est retenté, de plus en plus espacé (une heure au plus) ;
--    moderation_remove_…_kept : les décisions « Retirer l'image » et « Retirer
--      la photo de profil » d'avant, avec les fichiers notés dans la même
--      opération, à garder 30 jours.
--    La base ne touche jamais un fichier : c'est le serveur qui les déplace.
-- 4. moderation_first_report_hide : cacher une photo dès le PREMIER signalement
--    « inapproprié ». Le serveur ne l'appelle que si le fondateur l'a allumé
--    (MODERATION_HIDE_FIRST_REPORT) ; sinon, la règle des trois personnes reste
--    seule (moderation_auto_hide, 0034, inchangée).
--
-- Facultative pour le serveur : sans elle, tout se passe comme avant (sonde du
-- schéma, lib/moderationFiles.ts). À appliquer APRÈS 0067 (vérifié ci-dessous).
-- D'abord sur spotto-dev-2 (migrer-dev), puis sur spotto-prod. Rejouable sans
-- effet ; ne supprime ni ne modifie aucune donnée existante. Aucune règle
-- d'accès public (RLS active, aucune politique).

do $$
begin
  if to_regclass('public.post_tryons') is null then
    raise exception '0069 demande la migration 0067 (« Avis dans le Fil ») : appliquez-la d''abord.';
  end if;
  if to_regclass('public.collection_image_copies') is null
     or to_regprocedure('public.moderation_remove_collection_image(uuid, uuid, uuid, text)') is null
     or to_regprocedure('public.moderation_remove_profile_part(uuid, uuid, text, text, text)') is null then
    raise exception '0069 demande les migrations 0034 et 0049 (modération) : appliquez-les d''abord.';
  end if;
end;
$$;

-- ---- L'espace privé ----
insert into storage.buckets (id, name, public)
values ('quarantaine', 'quarantaine', false)
on conflict (id) do update set public = false;

-- ---- Les fichiers ----
create table if not exists moderation_files (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  url text not null unique,
  reason text not null check (reason in ('hidden', 'removed')),
  state text not null default 'pending' check (state in ('pending', 'held', 'restoring', 'purging', 'missing')),
  -- La décision qui a retiré l'image (« removed » seulement).
  moderation_action_id uuid references moderation_actions(id) on delete set null,
  purge_after timestamptz,
  attempts integer not null default 0,
  next_try_at timestamptz not null default now(),
  claimed_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((reason = 'removed') = (purge_after is not null))
);
create index if not exists moderation_files_user_idx on moderation_files (user_id);
create index if not exists moderation_files_action_idx on moderation_files (moderation_action_id);
create index if not exists moderation_files_todo_idx on moderation_files (next_try_at) where state in ('pending', 'restoring', 'purging');
alter table moderation_files enable row level security;
revoke all on table moderation_files from public, anon, authenticated;
grant select, insert, update, delete on table moderation_files to service_role;

-- Un fichier de NOTRE stockage public, dans le dossier de cette personne : le
-- seul que la modération déplace (jamais l'adresse d'une boutique).
create or replace function moderation_file_owned(p_url text, p_owner uuid)
returns boolean
language sql
immutable
set search_path = public
as $$
  select coalesce(
    split_part(p_url, '/storage/v1/object/public/', 2) ~ '^(post-media|vault-media|avatars)/[0-9a-f-]{36}/[^/?#]+$'
      and split_part(split_part(p_url, '/storage/v1/object/public/', 2), '/', 2) = p_owner::text,
    false
  );
$$;

-- ---- Ce qui doit être rangé, remis ou effacé, d'après l'état d'aujourd'hui ----
-- Un fichier se range si un contenu masqué l'utilise et qu'aucun contenu
-- encore montré ne l'utilise aussi. La photo d'un achat (vault_items) n'est
-- montrée qu'à son propriétaire et à ses amis : elle suit la publication
-- masquée qui la montre, et revient dès qu'aucune ne la montre plus. Renvoie
-- le nombre de fichiers à traiter.
create or replace function moderation_files_sync()
returns integer
language plpgsql
set search_path = public
as $$
begin
  -- Le même verrou que les décisions : jamais une décision prise à moitié.
  perform pg_advisory_xact_lock(hashtext('spotto_moderation'));

  with owners as (
    select p.user_id as id from posts p where p.hidden_at is not null
    union select s.sender_id from piece_sends s where s.hidden_at is not null
    union select m.sender_id from messages m where m.hidden_at is not null
    union select k.user_id from collections k where k.hidden_at is not null
    union select s.user_id from suspensions s
    union select f.user_id from moderation_files f where f.reason = 'hidden'
  ),
  uses (owner, url, hidden, shown) as (
    select p.user_id, u.url, p.hidden_at is not null, p.hidden_at is null
      from posts p cross join lateral unnest(array[p.media_url, p.media_thumb_url]) u(url)
      where p.user_id in (select o.id from owners o)
    union all
    select p.user_id, u.url, p.hidden_at is not null, p.hidden_at is null
      from posts p join post_media x on x.post_id = p.id cross join lateral unnest(array[x.media_url, x.media_thumb_url]) u(url)
      where p.user_id in (select o.id from owners o)
    union all
    select p.user_id, u.url, p.hidden_at is not null, p.hidden_at is null
      from posts p join post_tryons t on t.post_id = p.id
        cross join lateral jsonb_array_elements(t.pieces) piece(value)
        cross join lateral unnest(array[piece.value ->> 'imageUrl', piece.value ->> 'imageThumbUrl']) u(url)
      where p.user_id in (select o.id from owners o)
    union all
    select s.sender_id, u.url, s.hidden_at is not null, s.hidden_at is null
      from piece_sends s cross join lateral unnest(array[s.image_url, s.image_thumb_url]) u(url)
      where s.sender_id in (select o.id from owners o)
    union all
    select m.sender_id, u.url, m.hidden_at is not null, m.hidden_at is null
      from messages m cross join lateral unnest(array[m.wish_image_url, m.wish_image_thumb_url]) u(url)
      where m.sender_id in (select o.id from owners o) and m.wish_image_url is not null
    union all
    -- Une copie par envie, partagée par toutes ses collections.
    select c.user_id, u.url, w.hidden, w.shown or not w.hidden
      from collection_image_copies c
        cross join lateral unnest(array[c.image_url, c.image_thumb_url]) u(url)
        cross join lateral (
          select coalesce(bool_or(k.hidden_at is not null), false) as hidden,
                 coalesce(bool_or(k.hidden_at is null and k.visibility = 'friends'), false) as shown
            from collection_items i join collections k on k.id = i.collection_id
            where i.wishlist_item_id = c.wishlist_item_id and i.user_id = c.user_id
        ) w
      where c.user_id in (select o.id from owners o)
    union all
    select v.user_id, v.image_url, false, false from vault_items v where v.user_id in (select o.id from owners o)
    union all
    select p.id, p.avatar_url, x.suspended, not x.suspended
      from profiles p cross join lateral (select exists (select 1 from suspensions s where s.user_id = p.id) as suspended) x
      where p.id in (select o.id from owners o)
  ),
  files as (
    select u.owner, u.url, bool_or(u.hidden) and not bool_or(u.shown) as hidden
      from uses u
      where moderation_file_owned(u.url, u.owner)
      group by u.owner, u.url
  ),
  added as (
    insert into moderation_files (user_id, url, reason)
      select f.owner, f.url, 'hidden' from files f where f.hidden
      on conflict (url) do nothing
  ),
  wanted as (
    select m.id, case when f.url is null then 'purging' when f.hidden then 'pending' else 'restoring' end as state
      from moderation_files m left join files f on f.url = m.url and f.owner = m.user_id
      where m.reason = 'hidden'
  )
  update moderation_files m
    set state = w.state, attempts = 0, next_try_at = now(), updated_at = now()
    from wanted w
    where w.id = m.id and m.state <> w.state
      -- Déjà rangé (ou introuvable) et toujours masqué : rien à faire.
      and not (w.state = 'pending' and m.state in ('held', 'missing'));

  -- Images retirées depuis plus longtemps que prévu : effacées.
  update moderation_files m
    set state = 'purging', attempts = 0, next_try_at = now(), updated_at = now()
    where m.reason = 'removed' and m.purge_after <= now() and m.state in ('pending', 'held', 'missing');

  return (select count(*)::integer from moderation_files m where m.state in ('pending', 'restoring', 'purging'));
end;
$$;

-- ---- Prendre des fichiers à traiter ----
create or replace function moderation_files_claim(p_limit integer)
returns table (id uuid, user_id uuid, url text, state text, attempts integer)
language sql
set search_path = public
as $$
  update moderation_files m
    set claimed_until = now() + interval '5 minutes', attempts = m.attempts + 1, updated_at = now()
    where m.id in (
      select c.id from moderation_files c
        where c.state in ('pending', 'restoring', 'purging')
          and c.next_try_at <= now()
          and (c.claimed_until is null or c.claimed_until <= now())
        order by c.next_try_at, c.created_at
        limit least(greatest(coalesce(p_limit, 0), 0), 50)
        for update skip locked
    )
    returning m.id, m.user_id, m.url, m.state, m.attempts;
$$;

-- ---- Ce qui s'est passé ----
-- p_worked : l'état traité ; p_result : done, missing (le fichier n'est nulle
-- part) ou failed (rien n'est sûr : à recommencer). Renvoie :
--   gone : la ligne n'existe plus (compte supprimé entre-temps) ;
--   changed : la décision a changé pendant le déplacement, à reprendre ;
--   retry : échec noté, prochain essai plus tard ; ok : c'est fait.
create or replace function moderation_files_done(p_id uuid, p_worked text, p_result text)
returns text
language plpgsql
set search_path = public
as $$
declare
  v_state text;
  v_attempts integer;
begin
  if p_result is null or p_result not in ('done', 'missing', 'failed') then
    raise exception 'moderation_files_done : résultat inconnu';
  end if;
  select m.state, m.attempts into v_state, v_attempts from moderation_files m where m.id = p_id for update;
  if v_state is null then
    return 'gone';
  end if;
  if v_state is distinct from p_worked then
    update moderation_files m set claimed_until = null, attempts = 0, next_try_at = now(), updated_at = now() where m.id = p_id;
    return 'changed';
  end if;
  if p_result = 'failed' then
    update moderation_files m
      set claimed_until = null, next_try_at = now() + make_interval(mins => least(60, power(2, least(v_attempts, 6))::integer)), updated_at = now()
      where m.id = p_id;
    return 'retry';
  end if;
  if v_state = 'pending' then
    update moderation_files m
      set state = case p_result when 'done' then 'held' else 'missing' end, claimed_until = null, attempts = 0, updated_at = now()
      where m.id = p_id;
  else
    -- Remis à son adresse, ou effacé : plus rien à suivre.
    delete from moderation_files m where m.id = p_id;
  end if;
  return 'ok';
end;
$$;

-- ---- Retirer une image, et la garder ----
-- Note les fichiers d'une image retirée (la décision vient d'être prise dans la
-- même opération). Déjà rangés parce que le contenu était masqué : ils le restent.
create or replace function moderation_files_keep(p_owner uuid, p_urls text[], p_action_id uuid, p_days integer)
returns integer
language sql
set search_path = public
as $$
  with kept as (
    insert into moderation_files (user_id, url, reason, moderation_action_id, purge_after)
      select distinct p_owner, u.url, 'removed', p_action_id, now() + make_interval(days => p_days)
        from unnest(p_urls) u(url) where moderation_file_owned(u.url, p_owner)
      on conflict (url) do update
        set reason = 'removed', moderation_action_id = excluded.moderation_action_id, purge_after = excluded.purge_after,
            state = case when moderation_files.state = 'held' then 'held' else 'pending' end,
            attempts = 0, next_try_at = now(), updated_at = now()
      returning 1
  )
  select count(*)::integer from kept;
$$;

create or replace function moderation_remove_image_kept(p_admin_id uuid, p_target_type text, p_target_id uuid, p_note text, p_days integer)
returns table (outcome text, action_id uuid)
language plpgsql
set search_path = public
as $$
declare
  v_owner uuid;
  v_urls text[];
  v_outcome text;
  v_action uuid;
begin
  if p_days is null or p_days not between 1 and 365 then
    raise exception 'moderation_remove_image_kept : durée invalide';
  end if;
  perform pg_advisory_xact_lock(hashtext('spotto_moderation'));
  -- Lues avant : la décision vide ces adresses.
  if p_target_type = 'post' then
    select p.user_id, array[p.media_url, p.media_thumb_url] into v_owner, v_urls from posts p where p.id = p_target_id for update;
  elsif p_target_type = 'piece' then
    select s.sender_id, array[s.image_url, s.image_thumb_url] into v_owner, v_urls from piece_sends s where s.id = p_target_id for update;
  end if;
  select r.outcome, r.action_id into v_outcome, v_action from moderation_remove_image(p_admin_id, p_target_type, p_target_id, p_note) r;
  if v_outcome = 'ok' then
    perform moderation_files_keep(v_owner, v_urls, v_action, p_days);
  end if;
  return query select v_outcome, v_action;
end;
$$;

create or replace function moderation_remove_collection_image_kept(p_admin_id uuid, p_collection_id uuid, p_item_id uuid, p_note text, p_days integer)
returns table (outcome text, action_id uuid)
language plpgsql
set search_path = public
as $$
declare
  v_owner uuid;
  v_urls text[];
  v_outcome text;
  v_action uuid;
begin
  if p_days is null or p_days not between 1 and 365 then
    raise exception 'moderation_remove_collection_image_kept : durée invalide';
  end if;
  perform pg_advisory_xact_lock(hashtext('spotto_moderation'));
  select c.user_id, array[c.image_url, c.image_thumb_url] into v_owner, v_urls
    from collection_items i join collection_image_copies c on c.wishlist_item_id = i.wishlist_item_id and c.user_id = i.user_id
    where i.id = p_item_id and i.collection_id = p_collection_id
    for update of c;
  select r.outcome, r.action_id into v_outcome, v_action from moderation_remove_collection_image(p_admin_id, p_collection_id, p_item_id, p_note) r;
  if v_outcome = 'ok' then
    perform moderation_files_keep(v_owner, v_urls, v_action, p_days);
  end if;
  return query select v_outcome, v_action;
end;
$$;

-- « Retirer la bio » n'a pas de fichier : elle passe ici comme avant.
create or replace function moderation_remove_profile_part_kept(p_admin_id uuid, p_user_id uuid, p_part text, p_reason text, p_note text, p_days integer)
returns table (outcome text, action_id uuid)
language plpgsql
set search_path = public
as $$
declare
  v_url text;
  v_outcome text;
  v_action uuid;
begin
  if p_days is null or p_days not between 1 and 365 then
    raise exception 'moderation_remove_profile_part_kept : durée invalide';
  end if;
  perform pg_advisory_xact_lock(hashtext('spotto_moderation'));
  if p_part = 'avatar' then
    select p.avatar_url into v_url from profiles p where p.id = p_user_id for update;
  end if;
  select r.outcome, r.action_id into v_outcome, v_action from moderation_remove_profile_part(p_admin_id, p_user_id, p_part, p_reason, p_note) r;
  if v_outcome = 'ok' and v_url is not null then
    perform moderation_files_keep(p_user_id, array[v_url], v_action, p_days);
  end if;
  return query select v_outcome, v_action;
end;
$$;

-- La version de cette migration, que le serveur demande avant de s'en servir.
-- ---- Le premier signalement « inapproprié » d'une photo ----
-- Les mêmes protections que la règle des trois personnes (0034), et quatre de
-- plus, parce qu'une seule personne suffit ici : le motif « inapproprié »
-- seulement, une publication avec une image seulement, `p_daily_max` masquages
-- par personne en 24 heures, et plus rien au-delà de `p_member_max` membres.
-- Une publication déjà jugée par un administrateur (rétablie, ou « classé sans
-- suite ») n'est plus jamais cachée par une seule personne. Le journal ne dit
-- pas qui a signalé.
create or replace function moderation_first_report_hide(p_target_id uuid, p_reporter_id uuid, p_daily_max integer, p_member_max integer)
returns table (outcome text, action_id uuid)
language plpgsql
set search_path = public
as $$
declare
  v_user uuid;
  v_hidden timestamptz;
  v_image text;
  v_action uuid;
begin
  perform pg_advisory_xact_lock(hashtext('spotto_moderation'));
  if p_target_id is null or p_reporter_id is null or coalesce(p_daily_max, 0) < 1 or coalesce(p_member_max, 0) < 1 then
    return query select 'invalid'::text, null::uuid;
    return;
  end if;
  select p.user_id, p.hidden_at, p.media_url into v_user, v_hidden, v_image from posts p where p.id = p_target_id;
  if v_user is null then
    return query select 'target_not_found'::text, null::uuid;
    return;
  end if;
  if v_hidden is not null then
    return query select 'already_hidden'::text, null::uuid;
    return;
  end if;
  if v_image is null or v_user = p_reporter_id then
    return query select 'not_eligible'::text, null::uuid;
    return;
  end if;
  if (select count(*) from (select 1 from profiles limit p_member_max + 1) m) > p_member_max then
    return query select 'too_many_members'::text, null::uuid;
    return;
  end if;
  if exists (
    select 1 from moderation_actions m
    where m.target_type = 'post' and m.target_id = p_target_id and m.action in ('restore', 'dismiss')
  ) then
    return query select 'already_judged'::text, null::uuid;
    return;
  end if;
  -- Son signalement, encore à traiter, fait par un compte de plus d'un jour, non suspendu.
  if not exists (
    select 1 from reports r join profiles p on p.id = r.reporter_id
    where r.target_type = 'post' and r.target_id = p_target_id and r.reporter_id = p_reporter_id
      and r.reason = 'inappropriate' and r.handled_at is null
      and r.created_at >= p.created_at + interval '1 day'
      and not exists (select 1 from suspensions s where s.user_id = r.reporter_id)
  ) then
    return query select 'not_eligible'::text, null::uuid;
    return;
  end if;
  -- Masquages automatiques qui ont suivi un de ses signalements (dans la
  -- minute) depuis 24 heures : le journal n'a pas à garder qui a signalé.
  if (
    select count(distinct m.id) from moderation_actions m join reports r on r.target_type = m.target_type and r.target_id = m.target_id
    where m.automatic and m.action = 'hide' and m.target_type = 'post' and m.created_at > now() - interval '24 hours'
      and r.reporter_id = p_reporter_id and r.reason = 'inappropriate'
      and m.created_at between r.created_at and r.created_at + interval '1 minute'
  ) >= p_daily_max then
    return query select 'daily_limit'::text, null::uuid;
    return;
  end if;

  insert into moderation_actions (admin_id, action, target_type, target_id, target_user_id, reason, note, automatic)
    values (null, 'hide', 'post', p_target_id, v_user, 'inappropriate', null, true)
    returning id into v_action;
  perform moderation_set_hidden('post', p_target_id, now());
  insert into notifications (user_id, actor_id, type, moderation_action_id) values (v_user, null, 'moderation', v_action);
  return query select 'ok'::text, v_action;
end;
$$;

create or replace function moderation_files_version()
returns integer
language sql
immutable
set search_path = public
as $$ select 1; $$;

-- Le serveur seul : ni les visiteurs, ni les comptes connectés.
revoke all on function moderation_file_owned(text, uuid) from public, anon, authenticated;
revoke all on function moderation_files_sync() from public, anon, authenticated;
revoke all on function moderation_files_claim(integer) from public, anon, authenticated;
revoke all on function moderation_files_done(uuid, text, text) from public, anon, authenticated;
revoke all on function moderation_files_keep(uuid, text[], uuid, integer) from public, anon, authenticated;
revoke all on function moderation_remove_image_kept(uuid, text, uuid, text, integer) from public, anon, authenticated;
revoke all on function moderation_remove_collection_image_kept(uuid, uuid, uuid, text, integer) from public, anon, authenticated;
revoke all on function moderation_remove_profile_part_kept(uuid, uuid, text, text, text, integer) from public, anon, authenticated;
revoke all on function moderation_first_report_hide(uuid, uuid, integer, integer) from public, anon, authenticated;
revoke all on function moderation_files_version() from public, anon, authenticated;
grant execute on function moderation_file_owned(text, uuid) to service_role;
grant execute on function moderation_files_sync() to service_role;
grant execute on function moderation_files_claim(integer) to service_role;
grant execute on function moderation_files_done(uuid, text, text) to service_role;
grant execute on function moderation_files_keep(uuid, text[], uuid, integer) to service_role;
grant execute on function moderation_remove_image_kept(uuid, text, uuid, text, integer) to service_role;
grant execute on function moderation_remove_collection_image_kept(uuid, uuid, uuid, text, integer) to service_role;
grant execute on function moderation_remove_profile_part_kept(uuid, uuid, text, text, text, integer) to service_role;
grant execute on function moderation_first_report_hide(uuid, uuid, integer, integer) to service_role;
grant execute on function moderation_files_version() to service_role;

notify pgrst, 'reload schema';
