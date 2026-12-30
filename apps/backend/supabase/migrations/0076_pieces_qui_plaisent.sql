-- 0076 (points 13, 14 et 17 de l'avocat, 30 décembre 2026) : les statistiques sur
-- les pièces ont leur PROPRE case, « pièces qui plaisent », séparée de celle des
-- statistiques d'usage que reçoit PostHog.
--
-- APRÈS 0066. Rejouable sans effet. Aucune donnée supprimée. Une valeur de plus
-- dans la liste des consentements, et des fonctions de 0066 remplacées :
-- 1. consent_type : « piece_trends ». Accepter ou retirer une case ne change
--    jamais l'autre.
-- 2. usage_consent_day lit CETTE case, et elle seule : l'accord aux
--    statistiques d'usage (« analytics ») n'ouvre plus rien ici. Et seulement
--    pour un membre connu comme majeur (tryon_profiles, 0042).
-- 3. usage_trends_compute : le seuil de 50 membres vaut aussi pour ce qu'on
--    trouverait en SOUSTRAYANT deux tableaux, et les nombres sont arrondis à la
--    cinquantaine en dessous (à la dizaine dans 0066).
--
-- Facultative pour le serveur : sans elle, même avec 0066, rien n'est proposé ni
-- noté, même avec USAGE_STATS_ENABLED allumé. D'abord sur spotto-dev-2, puis sur
-- spotto-prod, APRÈS une copie de secours (la base n'a aucune sauvegarde prouvée).
--
-- Retour en arrière : rejouer 0066 en entier (elle remet ses fonctions), puis
--   alter table usage_trends drop constraint if exists usage_trends_cinquantaines;
--   alter table usage_trends add constraint usage_trends_dizaines check (members % 10 = 0 and events % 10 = 0 and events >= members);
-- et redémarrer le serveur chez Render (la sonde est mémorisée tant qu'il tourne).
-- Aucune donnée perdue.
-- La valeur « piece_trends » reste dans la liste : PostgreSQL n'en retire
-- jamais une ; elle ne sert alors plus à rien. Plus rien n'est noté, puisque le
-- serveur demande la version 2.

-- ---- 1. Une case de plus ----
alter type consent_type add value if not exists 'piece_trends';

-- ---- 2. L'accord, sur sa case ----
-- Le jour (Paris) où le membre a accepté un des textes p_versions, si c'est son
-- DERNIER choix sur cette case ET s'il est connu comme majeur ; sinon null.
-- « adult » : 18 ans et plus, d'après la date de naissance donnée pour l'essayage
-- ou l'abonnement, jamais gardée. Plus connu comme majeur : plus rien n'est noté,
-- et la purge efface ce qui l'était. Deux choix au même instant : le plus prudent
-- l'emporte. (« type::text » : une valeur qui vient d'être ajoutée à une
-- liste ne peut pas être nommée telle quelle dans la même transaction.)
create or replace function usage_consent_day(p_user_id uuid, p_versions text[])
returns date
language sql
stable
set search_path = public
as $$
  select case
    when bool_and(coalesce(c.granted_at is not null and c.revoked_at is null and c.document_version = any (p_versions), false))
      then (max(c.granted_at) at time zone 'Europe/Paris')::date
    end
  from consents c
  where c.user_id = p_user_id and c.type::text = 'piece_trends'
    and c.created_at = (select max(l.created_at) from consents l where l.user_id = p_user_id and l.type::text = 'piece_trends')
    and exists (select 1 from tryon_profiles a where a.user_id = p_user_id and a.age_status = 'adult');
$$;

-- ---- 3. Les tendances : 50 membres, soustraction comprise ----
-- Aucun nombre n'est arrondi plus finement que le seuil : une différence entre
-- deux lignes ne prouve jamais qu'un petit groupe existe.
alter table usage_trends drop constraint if exists usage_trends_dizaines;
alter table usage_trends drop constraint if exists usage_trends_cinquantaines;
alter table usage_trends add constraint usage_trends_cinquantaines check (members % 50 = 0 and events % 50 = 0 and events >= members);

-- Comme dans 0066 : tous les mois terminés qui manquent, et eux seuls. Un
-- « groupe » est une ligne possible du tableau (une marque, un pays, une pièce,
-- une marque dans un pays…). Il est publié seulement si :
-- a. il réunit 50 membres au moins, et rien d'inconnu ;
-- b. il ne trahit personne par soustraction : chaque fois qu'il est contenu dans
--    un autre groupe (« Marque X en France » dans « Marque X », mais aussi une
--    marque dont toutes les pièces sont des sacs, dans « Sacs »), les membres qui
--    ont fait autre chose dans le grand, et ceux qui ne sont pas du tout dans le
--    petit, sont zéro, ou 50 au moins. Sinon, le petit groupe n'est pas publié ;
-- c. leur somme ne trahit personne non plus : ce qui reste d'un groupe une fois
--    retirés tous ses morceaux publiés d'une même sorte (« tous les pays moins la
--    France et la Belgique ») vient de zéro membre, ou de 50 au moins. Sinon, son
--    plus petit morceau n'est pas publié : le reste contient alors ses 50 membres.
-- Retirer un groupe ne fait que grossir ce qui reste : b et c tiennent encore
-- après, sans recommencer.
create or replace function usage_trends_compute(p_versions text[], p_months integer, p_today date default null)
returns integer
language plpgsql
set search_path = public
-- La base devine mal la taille des étapes ci-dessous : sans ces deux réglages, cent mille lignes prendraient des
-- minutes au lieu de quelques secondes. Ils ne valent que pendant cette fonction.
set enable_nestloop = off
set jit = off
as $$
declare
  -- Le seuil : écrit aussi dans la règle usage_trends_50_membres et dans le serveur.
  c_members constant integer := 50;
  v_real date := (clock_timestamp() at time zone 'Europe/Paris')::date;
  v_today date := least(coalesce(p_today, v_real), v_real);
  v_first date;
  v_month date;
  v_count integer := 0;
begin
  perform pg_advisory_xact_lock(hashtextextended('usage_trends', 0));
  perform usage_events_purge(p_months, p_versions);
  select date_trunc('month', min(e.day))::date into v_first from usage_events e;
  -- Un mois déjà entamé par la purge n'est plus entier : jamais calculé.
  for v_month in
    select s::date from generate_series(v_first::timestamp, date_trunc('month', (v_today - 3)::timestamp) - interval '1 month', interval '1 month') s
      where s::date >= (v_real - make_interval(months => p_months))::date
        and not exists (select 1 from usage_trend_months m where m.month = s::date)
      order by s
  loop
    insert into usage_trend_months (month, computed_on) values (v_month, v_real);
    insert into usage_trends (month, action, dimension, brand, category, country, price_band, piece_key, piece_name, members, events)
    with lines as materialized (
      select u.id, u.user_id, u.brand, u.category, u.country, u.piece_key, u.piece_name,
             case when u.kind = 'achat' then 'achat_' || u.source else u.kind end as action,
             case
               when u.price >= 1000 then '1000 ' || u.currency || ' et plus'
               when u.price >= 500 then '500 à 999,99 ' || u.currency
               when u.price >= 200 then '200 à 499,99 ' || u.currency
               when u.price >= 100 then '100 à 199,99 ' || u.currency
               when u.price >= 50 then '50 à 99,99 ' || u.currency
               when u.price >= 25 then '25 à 49,99 ' || u.currency
               when u.price < 25 then 'moins de 25 ' || u.currency
             end as price_band
      from usage_events u
      where u.day >= v_month and u.day < (v_month + interval '1 month')::date
    ),
    -- Chaque ligne, dans chacun de ses groupes. Un renseignement inconnu n'en fait aucun.
    placed as materialized (
      select l.id, l.user_id, l.piece_name, l.action, g.dimension, g.brand, g.category, g.country, g.price_band, g.piece_key,
             jsonb_build_array(l.action, g.dimension, g.brand, g.category, g.country, g.price_band, g.piece_key)::text as label
      from lines l cross join lateral (values
        ('ensemble', null, null, null, null, null, true),
        ('marque', l.brand, null, null, null, null, l.brand is not null),
        ('categorie', null, l.category, null, null, null, l.category is not null),
        ('pays', null, null, l.country, null, null, l.country is not null),
        ('prix', null, null, null, l.price_band, null, l.price_band is not null),
        ('piece', null, null, null, null, l.piece_key, l.piece_key is not null),
        ('marque_pays', l.brand, null, l.country, null, null, l.brand is not null and l.country is not null),
        ('categorie_pays', null, l.category, l.country, null, null, l.category is not null and l.country is not null)
      ) g (dimension, brand, category, country, price_band, piece_key, known)
      where g.known
    ),
    -- a. 50 membres au moins.
    cells as materialized (
      select p.label, (row_number() over (order by p.label))::integer as cell,
             p.action, p.dimension, p.brand, p.category, p.country, p.price_band, p.piece_key,
             mode() within group (order by p.piece_name) as piece_name,
             count(distinct p.user_id)::integer as members, count(*)::integer as events
      from placed p
      group by p.label, p.action, p.dimension, p.brand, p.category, p.country, p.price_band, p.piece_key
      having count(distinct p.user_id) >= c_members
    ),
    inside as materialized (select c.cell, p.id, p.user_id from placed p join cells c using (label)),
    -- Ce que chaque membre a fait dans chaque groupe.
    done as materialized (select i.cell, i.user_id, count(*)::integer as n from inside i group by i.cell, i.user_id),
    -- Les groupes entièrement contenus dans un autre.
    shared as (select s.cell as small, l.cell as large, count(*) as n from inside s join inside l on l.id = s.id and l.cell <> s.cell group by s.cell, l.cell),
    nested as materialized (select h.small, h.large from shared h join cells c on c.cell = h.small and c.events = h.n),
    -- b. Le grand moins le petit.
    revealing as (
      select n.small
      from nested n
      join done l on l.cell = n.large
      left join done s on s.cell = n.small and s.user_id = l.user_id
      group by n.small, n.large
      having count(*) filter (where l.n > coalesce(s.n, 0)) between 1 and c_members - 1
          or count(*) filter (where s.n is null) between 1 and c_members - 1
    ),
    kept as materialized (select c.* from cells c where c.cell not in (select r.small from revealing r)),
    -- c. Le grand moins tous ses morceaux publiés d'une même sorte.
    pieces as materialized (
      select n.large, s.dimension, s.cell, s.members
      from nested n join kept s on s.cell = n.small join kept l on l.cell = n.large
    ),
    covered as materialized (select p.large, p.dimension, d.user_id, sum(d.n) as n from pieces p join done d on d.cell = p.cell group by p.large, p.dimension, d.user_id),
    leftover as (
      select w.large, w.dimension
      from (select distinct p.large, p.dimension from pieces p) w
      join done l on l.cell = w.large
      left join covered c on c.large = w.large and c.dimension = w.dimension and c.user_id = l.user_id
      group by w.large, w.dimension
      having count(*) filter (where l.n > coalesce(c.n, 0)) between 1 and c_members - 1
    ),
    withdrawn as (
      select distinct on (p.large, p.dimension) p.cell
      from pieces p join leftover o using (large, dimension)
      order by p.large, p.dimension, p.members, p.cell
    )
    select v_month, k.action, k.dimension, k.brand, k.category, k.country, k.price_band, k.piece_key,
           case when k.dimension = 'piece' then k.piece_name end, k.members / 50 * 50, k.events / 50 * 50
    from kept k
    where k.cell not in (select w.cell from withdrawn w);
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

comment on table usage_events is 'Pièces qui plaisent : le détail par membre, avec son accord (case « piece_trends »). Effacé après 3 mois, au retrait de l''accord et avec le compte.';

-- ---- 4. La sonde et les droits ----
-- La sonde du serveur : 2 = 0066 et 0076.
create or replace function usage_stats_version()
returns integer
language plpgsql
stable
set search_path = public
as $$
begin
  return 2;
end;
$$;

-- Le serveur seul (droits inchangés par « or replace », redits ici).
do $$
declare
  v_function regprocedure;
begin
  for v_function in
    select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname in ('usage_consent_day', 'usage_trends_compute', 'usage_stats_version')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', v_function);
    execute format('grant execute on function %s to service_role', v_function);
  end loop;
end;
$$;

notify pgrst, 'reload schema';
