-- 0067 (« Avis dans le Fil », 30 décembre 2026, demande du fondateur : « je veux
-- aussi que les gens puissent publier dans leur feed avec la pièce ou les
-- pièces qu'ils ont essayé afin que les gens puissent juger directement ») :
-- publier l'image d'un essai, avec les pièces essayées, et demander un avis.
--
-- Retour en arrière (après avoir remis un serveur qui ne connaît pas 0067) :
--   update posts set hidden_at = now() where hidden_at is null and id in (select post_id from post_tryons);
--   drop function if exists tryon_vote(uuid, uuid, integer);
--   drop function if exists tryon_posts_read(uuid, uuid[]);
--   drop function if exists tryon_post_publish(uuid, uuid, text, text, jsonb, jsonb, text, uuid[]);
--   drop table if exists post_tryon_votes;
--   drop table if exists post_tryons;
-- La première ligne masque les publications d'essai : sans elle, elles
-- passeraient pour de vraies photos (« Image générée par IA » n'est gravé
-- qu'au bas de l'image, qu'un cadre carré rogne). Les réponses et les pièces
-- recopiées sont perdues. ATTENTION : les copies des images des pièces restent dans le
-- stockage, dans le dossier de chaque membre (post-media/<compte>/…), jusqu'à
-- la suppression de son compte.
--
-- Ce qu'elle ajoute :
-- 1. post_tryons : ce qu'une publication d'essai a de plus qu'une photo. Une
--    ligne par publication, effacée avec elle.
--    `pieces` : une à cinq pièces, dans l'ordre, recopiées à la publication
--    comme celles de tryon_shares (0064), avec le lien DIRECT de la boutique
--    (jamais un lien affilié). Avec plusieurs images, la pièce n est celle de
--    l'image n.
--    `vote` : la question posée. Vide : aucune ; « yes_no » : « Je la
--    prends ? » (0 : oui, 1 : non) ; « which » : « Laquelle je prends ? » (le
--    rang de la pièce, à partir de 0).
--    Les images, elles, sont rangées comme celles de toute publication : la
--    première dans posts, les suivantes dans post_media (0047), sous un nom
--    qui dit que c'est un essai (lib/tryon/publishedImage.ts). Une app plus
--    ancienne reçoit la publication sans son image, avec ses pièces taguées.
-- 2. post_tryon_votes : la réponse d'un membre à une publication. Une seule
--    par membre et par publication, modifiable ; effacée avec la publication
--    ou avec le compte de qui a répondu.
-- 3. Trois fonctions, pour le serveur seul :
--    tryon_post_publish : écrit la publication, ses images, ses pièces et sa
--      question en une fois (tout ou rien) ;
--    tryon_vote : note une réponse (jamais sur sa propre publication, jamais
--      un choix qui n'existe pas), ou change celle déjà donnée ;
--    tryon_posts_read : pour une page de publications, les pièces, la
--      question, les nombres exacts (comptés par la base, donc justes au-delà
--      de 1 000 réponses) et la réponse de la personne qui regarde. TOUTES
--      les réponses comptent, même celles d'un compte en blocage avec elle :
--      les retirer dirait, en bloquant puis en débloquant quelqu'un, ce qu'il
--      a répondu. Personne ne doit le savoir ; un total ne dit rien de lui.
--
-- Facultative pour le serveur : sans elle, « Dans mon Fil » n'est pas proposé
-- (sonde du schéma, lib/tryon/posts.ts). Rien n'apparaît non plus tant que
-- l'essayage est éteint. À appliquer APRÈS 0047 et 0064 (vérifié ci-dessous) ;
-- elle ne dépend ni de 0063 ni de 0066. D'abord sur spotto-dev-2
-- (migrer-dev), puis sur spotto-prod. Rejouable sans effet (if not exists,
-- create or replace) ; ne supprime ni ne modifie aucune donnée existante.
-- Aucune règle d'accès public : seul le serveur, avec sa clé secrète, lit et
-- écrit ces tables (RLS active, aucune politique). Aucun déclencheur : la
-- suppression d'un compte ne fait que des suppressions en cascade.

do $$
begin
  if to_regclass('public.post_media') is null then
    raise exception '0067 demande la migration 0047 (plusieurs photos par publication) : appliquez-la d''abord.';
  end if;
  if to_regclass('public.tryon_shares') is null then
    raise exception '0067 demande la migration 0064 (« Avis ») : appliquez-la d''abord.';
  end if;
end;
$$;

-- ---- Ce qu'une publication d'essai a de plus ----
create table if not exists post_tryons (
  post_id uuid primary key references posts(id) on delete cascade,
  pieces jsonb not null check (
    case when jsonb_typeof(pieces) = 'array' then jsonb_array_length(pieces) between 1 and 5 else false end
    and octet_length(pieces::text) <= 40000
  ),
  vote text check (vote in ('yes_no', 'which')),
  created_at timestamptz not null default now(),
  -- « Laquelle ? » n'a de sens qu'entre deux pièces au moins.
  check (vote is distinct from 'which' or jsonb_array_length(pieces) >= 2)
);

-- ---- Les réponses ----
create table if not exists post_tryon_votes (
  post_id uuid not null references post_tryons(post_id) on delete cascade,
  voter_id uuid not null references profiles(id) on delete cascade,
  choice smallint not null check (choice between 0 and 4),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (post_id, voter_id)
);
-- Réponses d'un compte (export, suppression du compte) ; celles d'une publication passent par la clé.
create index if not exists post_tryon_votes_voter_idx on post_tryon_votes (voter_id);

-- ---- Publier : tout, ou rien ----
-- p_media : les images dans l'ordre, [{"url": …, "thumbUrl": …}], une à cinq.
-- p_match_ids : les propositions à taguer, pour les apps plus anciennes qui ne
-- connaissent pas les pièces d'un essai ; une proposition disparue entre-temps
-- est laissée de côté (la pièce, elle, est recopiée dans p_pieces).
create or replace function tryon_post_publish(
  p_post_id uuid,
  p_user_id uuid,
  p_caption text,
  p_privacy text,
  p_media jsonb,
  p_pieces jsonb,
  p_vote text,
  p_match_ids uuid[]
)
returns setof posts
language plpgsql
set search_path = public
as $$
declare
  v_images integer;
begin
  if p_post_id is null or p_user_id is null or p_privacy is null
     or jsonb_typeof(p_media) is distinct from 'array' or jsonb_typeof(p_pieces) is distinct from 'array' then
    raise exception 'tryon_post_publish : paramètres invalides';
  end if;
  v_images := jsonb_array_length(p_media);
  if v_images not between 1 and 5
     or exists (
       select 1 from jsonb_array_elements(p_media) m
       where coalesce(m.value ->> 'url', '') = '' or coalesce(m.value ->> 'thumbUrl', '') = ''
     )
     -- Plusieurs images : une pièce par image, dans le même ordre.
     or (v_images > 1 and jsonb_array_length(p_pieces) <> v_images)
     or (p_vote = 'yes_no' and v_images <> 1)
     or (p_vote = 'which' and v_images < 2) then
    raise exception 'tryon_post_publish : paramètres invalides';
  end if;

  insert into posts (id, user_id, type, caption, media_kind, media_url, media_thumb_url, privacy)
    values (p_post_id, p_user_id, 'lifestyle', p_caption, 'photo', p_media -> 0 ->> 'url', p_media -> 0 ->> 'thumbUrl', p_privacy::privacy_level);
  insert into post_media (user_id, post_id, position, media_url, media_thumb_url)
    select p_user_id, p_post_id, (m.rang - 1)::smallint, m.value ->> 'url', m.value ->> 'thumbUrl'
    from jsonb_array_elements(p_media) with ordinality as m(value, rang)
    where m.rang > 1;
  insert into post_tryons (post_id, pieces, vote) values (p_post_id, p_pieces, p_vote);
  insert into post_tagged_pieces (post_id, product_match_id, position)
    select p_post_id, t.match_id, (row_number() over (order by t.rang) - 1)::smallint
    from (select u.match_id, min(u.rang) as rang from unnest(p_match_ids) with ordinality as u(match_id, rang) group by u.match_id) t
    join product_matches pm on pm.id = t.match_id;

  return query select * from posts p where p.id = p_post_id;
end;
$$;

-- ---- Lire une page de publications ----
create or replace function tryon_posts_read(p_viewer_id uuid, p_post_ids uuid[])
returns table (post_id uuid, pieces jsonb, vote text, counts integer[], choice smallint)
language sql
stable
set search_path = public
as $$
  select
    t.post_id,
    t.pieces,
    t.vote,
    case when t.vote is not null then (
      select array_agg(coalesce(n.total, 0) order by o.rang)
      from generate_series(0, case when t.vote = 'yes_no' then 1 else jsonb_array_length(t.pieces) - 1 end) as o(rang)
      left join (
        select v.choice, count(*)::integer as total
        from post_tryon_votes v
        where v.post_id = t.post_id
        group by v.choice
      ) n on n.choice = o.rang
    ) end,
    (select mine.choice from post_tryon_votes mine where mine.post_id = t.post_id and mine.voter_id = p_viewer_id)
  from post_tryons t
  where t.post_id = any(p_post_ids);
$$;

-- ---- Répondre, ou changer sa réponse ----
-- outcome : « ok » (avec la question, les nombres et la réponse, à jour),
-- « not_found » (publication absente, masquée, sans image ou sans question),
-- « own_post » (la sienne) ou « bad_choice » (ce choix n'existe pas).
-- QUI voit la publication se vérifie avant, dans le serveur (lib/visibility.ts).
create or replace function tryon_vote(p_post_id uuid, p_voter_id uuid, p_choice integer)
returns table (outcome text, vote text, counts integer[], choice smallint)
language plpgsql
set search_path = public
as $$
#variable_conflict use_column
declare
  v_author uuid;
  v_vote text;
  v_options integer;
begin
  if p_post_id is null or p_voter_id is null or p_choice is null then
    raise exception 'tryon_vote : paramètres invalides';
  end if;
  -- La publication est tenue jusqu'à la fin : elle ne peut pas disparaître
  -- entre cette lecture et l'écriture de la réponse.
  select p.user_id, t.vote, case when t.vote = 'yes_no' then 2 else jsonb_array_length(t.pieces) end
    into v_author, v_vote, v_options
    from posts p join post_tryons t on t.post_id = p.id
    where p.id = p_post_id and p.hidden_at is null and p.media_removed_at is null and p.media_url is not null
    for key share of p, t;
  if not found or v_vote is null then
    return query select 'not_found'::text, null::text, null::integer[], null::smallint;
    return;
  end if;
  if v_author = p_voter_id then
    return query select 'own_post'::text, null::text, null::integer[], null::smallint;
    return;
  end if;
  if p_choice < 0 or p_choice >= v_options then
    return query select 'bad_choice'::text, null::text, null::integer[], null::smallint;
    return;
  end if;

  insert into post_tryon_votes as v (post_id, voter_id, choice)
    values (p_post_id, p_voter_id, p_choice::smallint)
    on conflict (post_id, voter_id) do update
      set choice = excluded.choice, updated_at = now()
      where v.choice <> excluded.choice;

  return query select 'ok'::text, r.vote, r.counts, r.choice from tryon_posts_read(p_voter_id, array[p_post_id]) r;
end;
$$;

-- Le serveur seul : ni les visiteurs, ni les comptes connectés.
alter table post_tryons enable row level security;
alter table post_tryon_votes enable row level security;
revoke all on table post_tryons from public, anon, authenticated;
grant select, insert, update, delete on table post_tryons to service_role;
revoke all on table post_tryon_votes from public, anon, authenticated;
grant select, insert, update, delete on table post_tryon_votes to service_role;
revoke all on function tryon_post_publish(uuid, uuid, text, text, jsonb, jsonb, text, uuid[]) from public, anon, authenticated;
grant execute on function tryon_post_publish(uuid, uuid, text, text, jsonb, jsonb, text, uuid[]) to service_role;
revoke all on function tryon_posts_read(uuid, uuid[]) from public, anon, authenticated;
grant execute on function tryon_posts_read(uuid, uuid[]) to service_role;
revoke all on function tryon_vote(uuid, uuid, integer) from public, anon, authenticated;
grant execute on function tryon_vote(uuid, uuid, integer) to service_role;

notify pgrst, 'reload schema';
