-- 0073 (« Prêt pour les États-Unis », 30 décembre 2026) : ce qu'il faut garder
-- pour ouvrir l'app aux États-Unis. Facultative : le serveur marche sans elle.
--
-- Retour en arrière (les demandes de retrait et les numéros d'essai sont
-- perdus : sortir d'abord la liste avec scripts/fashn-effacement.ts) :
--   drop function if exists removal_take_down(uuid, uuid, text, uuid, integer);
--   drop function if exists removal_uses(text[]);
--   drop table if exists removal_requests;
--   drop table if exists tryon_provider_jobs;
--   drop function if exists member_country_seen(uuid, text, boolean);
--   drop table if exists member_country;
--   update formula_settings set searches_shown = false where formula in ('video', 'miroir');
--
-- Ce qu'elle ajoute :
-- 1. Le compteur « 312 sur 500 » pour les formules payantes : « 500 recherches
--    par mois » est écrit dans l'app, le compteur le montre donc aussi.
-- 2. member_country : le dernier pays connu d'un membre (deux lettres et un
--    jour). Il sert à refuser l'essayage et les statistiques là où elles sont
--    fermées, même sur le site et même pour un achat signalé par un réseau.
-- 3. tryon_provider_jobs : le numéro de chaque essai chez le fournisseur, pour
--    lui demander l'effacement. Jamais une photo. Le compte supprimé, le numéro
--    reste, sans plus aucun lien avec la personne.
-- 4. removal_requests : les demandes de retrait d'une image (image intime, « je
--    suis sur cette image », droit d'auteur), sans compte, avec leur numéro de
--    suivi et leur délai ; et la fonction qui masque une image et ses copies
--    identiques.
do $$
begin
  if to_regclass('public.formula_settings') is null then
    raise exception '0073 demande la migration 0063 (formules) : appliquez-la d''abord.';
  end if;
  if to_regprocedure('public.moderation_files_keep(uuid, text[], uuid, integer)') is null then
    raise exception '0073 demande la migration 0069 (quarantaine) : appliquez-la d''abord.';
  end if;
end;
$$;

-- ---- 1. Le nombre affiché ----
update formula_settings set searches_shown = true where formula in ('video', 'miroir');

-- ---- 2. Le dernier pays connu d'un membre ----
create table if not exists member_country (
  user_id uuid primary key references profiles(id) on delete cascade,
  country text not null check (country ~ '^[A-Z]{2}$'),
  seen_on date not null default current_date
);
alter table member_country enable row level security;
revoke all on table member_country from public, anon, authenticated;
grant select, insert, update, delete on table member_country to service_role;

-- p_replace : l'app iPhone connaît le pays de l'App Store, elle peut corriger
-- le pays gardé ; le site, non (il n'écrit que s'il n'y avait rien).
create or replace function member_country_seen(p_user_id uuid, p_country text, p_replace boolean)
returns text
language sql
set search_path = public
as $$
  insert into member_country (user_id, country)
    select p.id, p_country from profiles p where p.id = p_user_id
    on conflict (user_id) do update
      set country = case when p_replace then excluded.country else member_country.country end,
          seen_on = case when p_replace or excluded.country = member_country.country then current_date else member_country.seen_on end
    returning country;
$$;

-- ---- 3. Les numéros d'essai chez le fournisseur ----
create table if not exists tryon_provider_jobs (
  job text primary key check (job ~ '^[A-Za-z0-9_-]{1,128}$'),
  provider text not null check (char_length(provider) between 1 and 40),
  -- null : compte supprimé, ou accord de l'essayage retiré. À demander sans attendre la fin du mois.
  user_id uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists tryon_provider_jobs_user_idx on tryon_provider_jobs (user_id);
create index if not exists tryon_provider_jobs_created_idx on tryon_provider_jobs (created_at);
alter table tryon_provider_jobs enable row level security;
revoke all on table tryon_provider_jobs from public, anon, authenticated;
grant select, insert, update, delete on table tryon_provider_jobs to service_role;

-- ---- 4. Les demandes de retrait ----
create table if not exists removal_requests (
  id uuid primary key default gen_random_uuid(),
  -- Le numéro de suivi donné à la personne : tiré au hasard, jamais une suite.
  reference text not null unique check (reference ~ '^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$'),
  kind text not null check (kind in ('intimate', 'pictured', 'copyright')),
  -- Où est l'image : un lien, un nom de compte, une description.
  location text check (char_length(location) between 1 and 2000),
  -- Droit d'auteur : l'œuvre d'origine.
  work text check (char_length(work) between 1 and 2000),
  -- Qui demande : nom écrit en guise de signature, et une adresse pour répondre.
  contact_name text check (char_length(contact_name) between 1 and 200),
  contact_email text check (char_length(contact_email) between 3 and 320),
  language text not null default 'fr' check (language in ('fr', 'en')),
  created_at timestamptz not null default now(),
  due_at timestamptz not null default now() + interval '48 hours',
  state text not null default 'open' check (state in ('open', 'removed', 'refused')),
  handled_at timestamptz,
  handled_by uuid references profiles(id) on delete set null,
  -- La réponse écrite à la personne quand rien n'est retiré.
  answer text check (char_length(answer) between 1 and 1000),
  -- Combien de contenus ont été masqués, copies identiques comprises.
  taken_down integer not null default 0 check (taken_down >= 0),
  -- Les coordonnées et la description s'effacent après la conservation prévue.
  erased_at timestamptz,
  check ((state = 'open') = (handled_at is null)),
  check (erased_at is not null or (location is not null and contact_email is not null and contact_name is not null)),
  check (erased_at is null or (state <> 'open' and location is null and work is null and contact_email is null and contact_name is null))
);
create index if not exists removal_requests_open_idx on removal_requests (due_at) where state = 'open';
create index if not exists removal_requests_handled_idx on removal_requests (handled_at) where state <> 'open' and erased_at is null;
alter table removal_requests enable row level security;
revoke all on table removal_requests from public, anon, authenticated;
grant select, insert, update, delete on table removal_requests to service_role;

-- Les contenus qui montrent une de ces adresses de fichiers. Mêmes endroits que
-- moderation_files_sync (0069), avec le contenu à masquer pour chacun.
create or replace function removal_uses(p_urls text[])
returns table (target_type text, target_id uuid, owner uuid, url text)
language sql
stable
set search_path = public
as $$
  select 'post', p.id, p.user_id, u.url from posts p cross join lateral unnest(array[p.media_url, p.media_thumb_url]) u(url) where u.url = any (p_urls)
  union
  select 'post', p.id, p.user_id, u.url
    from posts p join post_media x on x.post_id = p.id cross join lateral unnest(array[x.media_url, x.media_thumb_url]) u(url) where u.url = any (p_urls)
  union
  select 'post', p.id, p.user_id, u.url
    from posts p join post_tryons t on t.post_id = p.id
      cross join lateral jsonb_array_elements(t.pieces) piece(value)
      cross join lateral unnest(array[piece.value ->> 'imageUrl', piece.value ->> 'imageThumbUrl']) u(url)
    where u.url = any (p_urls)
  union
  select 'piece', s.id, s.sender_id, u.url from piece_sends s cross join lateral unnest(array[s.image_url, s.image_thumb_url]) u(url) where u.url = any (p_urls)
  union
  select 'message', m.id, m.sender_id, u.url from messages m cross join lateral unnest(array[m.wish_image_url, m.wish_image_thumb_url]) u(url) where u.url = any (p_urls)
  union
  select 'collection', i.collection_id, c.user_id, u.url
    from collection_image_copies c
      join collection_items i on i.wishlist_item_id = c.wishlist_item_id and i.user_id = c.user_id
      cross join lateral unnest(array[c.image_url, c.image_thumb_url]) u(url)
    where u.url = any (p_urls)
  union
  -- Jamais masqués eux-mêmes : seul leur fichier s'en va.
  select 'vault', v.id, v.user_id, v.image_url from vault_items v where v.image_url = any (p_urls)
  union
  select 'user', p.id, p.id, p.avatar_url from profiles p where p.avatar_url = any (p_urls);
$$;

-- Retire l'image d'un contenu, avec toutes ses copies identiques (le même
-- fichier, octet pour octet, d'après l'empreinte que garde le stockage) : chaque
-- contenu est masqué par une décision de modération ordinaire (journal,
-- information de son auteur), et chaque fichier quitte son adresse publique,
-- gardé `p_days` jours pour répondre à une contestation, puis effacé.
-- p_target_type : post, piece, message, collection, ou user (photo de profil).
-- Renvoie une seule ligne : ok et le nombre de contenus, ou le refus.
create or replace function removal_take_down(p_admin_id uuid, p_request_id uuid, p_target_type text, p_target_id uuid, p_days integer)
returns table (outcome text, contents integer, files integer)
language plpgsql
set search_path = public
as $$
declare
  v_urls text[];
  v_all text[];
  v_contents integer := 0;
  v_files integer := 0;
  v_outcome text;
  v_action uuid;
  one record;
begin
  if p_days is null or p_days not between 1 and 365 then
    raise exception 'removal_take_down : durée invalide';
  end if;
  perform pg_advisory_xact_lock(hashtext('spotto_moderation'));
  if not exists (select 1 from admins a where a.user_id = p_admin_id) then
    return query select 'not_admin'::text, 0, 0;
    return;
  end if;
  if not exists (select 1 from removal_requests r where r.id = p_request_id and r.state <> 'refused' for update) then
    return query select 'request_not_found'::text, 0, 0;
    return;
  end if;

  v_urls := case p_target_type
    when 'post' then array(
      select u.url from posts p cross join lateral unnest(array[p.media_url, p.media_thumb_url]) u(url) where p.id = p_target_id
      union select u.url from post_media x cross join lateral unnest(array[x.media_url, x.media_thumb_url]) u(url) where x.post_id = p_target_id)
    when 'piece' then array(select u.url from piece_sends s cross join lateral unnest(array[s.image_url, s.image_thumb_url]) u(url) where s.id = p_target_id)
    when 'message' then array(select u.url from messages m cross join lateral unnest(array[m.wish_image_url, m.wish_image_thumb_url]) u(url) where m.id = p_target_id)
    when 'collection' then array(
      select u.url from collection_items i
        join collection_image_copies c on c.wishlist_item_id = i.wishlist_item_id and c.user_id = i.user_id
        cross join lateral unnest(array[c.image_url, c.image_thumb_url]) u(url)
      where i.collection_id = p_target_id)
    when 'user' then array(select p.avatar_url from profiles p where p.id = p_target_id)
  end;
  v_urls := array(select distinct u.url from unnest(v_urls) u(url) where u.url like '%/storage/v1/object/public/%');
  if cardinality(v_urls) = 0 then
    return query select 'target_not_found'::text, 0, 0;
    return;
  end if;

  -- Les fichiers identiques : même empreinte et même taille dans nos espaces
  -- publics. L'image visée peut déjà être rangée en quarantaine (0069).
  v_all := array(
    with asked as (
      select u.url, split_part(u.url, '/storage/v1/object/public/', 1) || '/storage/v1/object/public/' as base,
             split_part(split_part(u.url, '/storage/v1/object/public/', 2), '/', 1) as bucket,
             split_part(split_part(u.url, '/storage/v1/object/public/', 2), '/', 2) as folder,
             split_part(split_part(u.url, '/storage/v1/object/public/', 2), '/', 3) as name
        from unnest(v_urls) u(url)
    ),
    prints as (
      select distinct a.base, o.metadata ->> 'eTag' as print, o.metadata ->> 'size' as size
        from asked a join storage.objects o
          on (o.bucket_id = a.bucket and o.name = a.folder || '/' || a.name)
          or (o.bucket_id = 'quarantaine' and o.name = a.folder || '/' || a.bucket || '__' || a.name)
        where coalesce(o.metadata ->> 'eTag', '') <> '' and coalesce(o.metadata ->> 'size', '') <> ''
    )
    select a.url from asked a
    union
    select p.base || o.bucket_id || '/' || o.name
      from prints p join storage.objects o on o.metadata ->> 'eTag' = p.print and o.metadata ->> 'size' = p.size
      where o.bucket_id in ('post-media', 'vault-media', 'avatars')
  );

  for one in
    select distinct u.target_type, u.target_id from removal_uses(v_all) u
      where u.target_type in ('post', 'piece', 'message', 'collection')
      order by 1, 2
  loop
    select m.outcome, m.action_id into v_outcome, v_action from moderation_apply(p_admin_id, 'hide', one.target_type, one.target_id, 'inappropriate', null) m;
    if v_outcome in ('ok', 'already_hidden') then
      v_contents := v_contents + 1;
    end if;
  end loop;
  -- Une photo de profil ne se masque pas : elle se retire.
  for one in select distinct u.target_id as id from removal_uses(v_all) u where u.target_type = 'user' loop
    select m.outcome into v_outcome from moderation_remove_profile_part(p_admin_id, one.id, 'avatar', 'inappropriate', null) m;
    if v_outcome = 'ok' then
      v_contents := v_contents + 1;
    end if;
  end loop;

  -- Chaque fichier quitte son adresse publique, qu'un contenu le montre ou non.
  for one in
    select split_part(split_part(u.url, '/storage/v1/object/public/', 2), '/', 2) as owner, array_agg(u.url) as urls
      from unnest(v_all) u(url) group by 1
  loop
    if one.owner ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' and exists (select 1 from profiles p where p.id = one.owner::uuid) then
      v_files := v_files + moderation_files_keep(one.owner::uuid, one.urls, null, p_days);
    end if;
  end loop;

  update removal_requests r
    set state = 'removed', handled_at = coalesce(r.handled_at, now()), handled_by = p_admin_id, taken_down = r.taken_down + v_contents
    where r.id = p_request_id;
  return query select 'ok'::text, v_contents, v_files;
end;
$$;

-- Le serveur seul : ni les visiteurs, ni les comptes connectés.
revoke all on function member_country_seen(uuid, text, boolean) from public, anon, authenticated;
revoke all on function removal_uses(text[]) from public, anon, authenticated;
revoke all on function removal_take_down(uuid, uuid, text, uuid, integer) from public, anon, authenticated;
grant execute on function member_country_seen(uuid, text, boolean) to service_role;
grant execute on function removal_uses(text[]) to service_role;
grant execute on function removal_take_down(uuid, uuid, text, uuid, integer) to service_role;

notify pgrst, 'reload schema';
