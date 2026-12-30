-- 0066 (statistiques d'usage, demande du fondateur du 30 décembre 2026) : ce
-- que les membres QUI L'ONT ACCEPTÉ cherchent, ouvrent, gardent, essaient et
-- achètent, puis des tendances par mois où un groupe de moins de 50 membres
-- n'existe jamais. Rien n'est vendu ni partagé.
--
-- Retour en arrière (dans cet ordre, puis redémarrer le serveur chez Render :
-- la sonde de la migration est mémorisée tant qu'il tourne). Sont alors
-- perdus : le détail par membre et toutes les tendances déjà calculées :
--   drop view if exists tendances;
--   drop function if exists usage_stats_version();
--   drop function if exists usage_trends_compute(text[], integer, date);
--   drop function if exists usage_events_purge(integer, text[]);
--   drop function if exists usage_events_forget(uuid);
--   drop function if exists usage_event_record(uuid, text[], text, date, text, text, text, text, numeric, text, text, text, integer);
--   drop function if exists usage_consent_day(uuid, text[]);
--   drop table if exists usage_trends;
--   drop table if exists usage_trend_months;
--   drop table if exists usage_events;
--
-- Ce qu'elle ajoute :
-- 1. usage_events : le détail par membre. Le JOUR seulement (heure de Paris),
--    jamais l'heure ; la pièce, sa marque, sa catégorie, son prix, le pays.
--    Jamais les mots cherchés, une image, une vidéo, la boutique, l'écran,
--    l'appareil ni l'adresse IP. Une ligne par jour, par action et par pièce.
--    Effacé après 3 mois (la durée vient du serveur, qui la passe à chaque
--    appel), au retrait de l'accord, et avec le compte.
-- 2. usage_event_record : la SEULE écriture. La base relit elle-même le
--    dernier choix du membre : sans accord sur le texte des tendances, rien.
-- 3. usage_trends : les tendances, pour des mois ENTIERS et TERMINÉS. Sans
--    aucun lien vers un membre. Trois protections :
--    - 50 membres au moins : dans le calcul, ET par une règle de la table ;
--    - les nombres sont arrondis à la dizaine en dessous : on ne retrouve pas
--      un petit groupe caché en soustrayant deux lignes ;
--    - un mois calculé ne l'est plus jamais (usage_trend_months) : sinon la
--      différence avant et après un retrait montrerait une personne.
--    NE JAMAIS EFFACER une ligne de usage_trend_months.
-- 4. tendances : la même chose avec des titres en français, à ouvrir dans
--    Supabase (Table Editor, ou SQL Editor : select * from tendances;).
--
-- Facultative pour le serveur : sans elle, rien n'est lu ni enregistré, même
-- avec USAGE_STATS_ENABLED allumé. D'abord sur spotto-dev-2, puis sur
-- spotto-prod. Rejouable sans effet ; ne lit, ne supprime et ne modifie aucune
-- donnée existante. Aucune règle d'accès public : seul le serveur, avec sa clé
-- secrète, lit, écrit et appelle.

-- ---- 1. Le détail par membre ----
create table if not exists usage_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles (id) on delete cascade,
  kind text not null check (kind in ('recherche', 'clic_boutique', 'envie_ajoutee', 'envie_retiree', 'essayage', 'achat')),
  -- Le jour, heure de Paris. Aucune heure n'est gardée, nulle part.
  day date not null,
  -- La clé « même page » de la pièce (lib/videoMemory.ts, productKeyOf) : une empreinte, pas l'adresse.
  piece_key text check (piece_key ~ '^[0-9a-f]{64}$'),
  piece_name text check (char_length(piece_name) between 1 and 200),
  brand text check (char_length(brand) between 1 and 80),
  category text check (char_length(category) between 1 and 60),
  price numeric(12, 2) check (price > 0),
  currency text check (currency ~ '^[A-Z]{3}$'),
  country text check (country ~ '^[A-Z]{2}$'),
  -- Achat seulement : signalé par le membre, ou par le réseau d'une boutique.
  source text check (source in ('membre', 'reseau')),
  constraint usage_events_source check ((kind = 'achat') = (source is not null)),
  constraint usage_events_price check ((price is null) = (currency is null)),
  -- Le réseau d'une boutique ne dit pas quelle pièce : la date seulement.
  constraint usage_events_network check (source is distinct from 'reseau' or num_nonnulls(piece_key, piece_name, brand, category, price, currency) = 0)
);

-- Une ligne par membre, par jour, par action et par pièce.
create unique index if not exists usage_events_once on usage_events (user_id, day, kind, coalesce(piece_key, ''), coalesce(source, ''));
create index if not exists usage_events_day_idx on usage_events (day);

-- ---- 2. Les tendances ----
-- Les mois déjà calculés : jamais refaits. Aucun nombre ici.
create table if not exists usage_trend_months (
  month date primary key check (extract(day from month) = 1),
  computed_on date not null
);

create table if not exists usage_trends (
  id uuid primary key default gen_random_uuid(),
  month date not null references usage_trend_months (month),
  action text not null check (action in ('recherche', 'clic_boutique', 'envie_ajoutee', 'envie_retiree', 'essayage', 'achat_membre', 'achat_reseau')),
  dimension text not null,
  brand text,
  category text,
  country text,
  price_band text,
  piece_key text,
  piece_name text,
  members integer not null,
  events integer not null,
  -- La règle des 50 membres, tenue par la base elle-même.
  constraint usage_trends_50_membres check (members >= 50),
  constraint usage_trends_dizaines check (members % 10 = 0 and events % 10 = 0 and events >= members),
  -- Chaque ligne ne dit que ce que son regroupement annonce.
  constraint usage_trends_dimension check (
    case dimension
      when 'ensemble' then num_nonnulls(brand, category, country, price_band, piece_key, piece_name) = 0
      when 'marque' then brand is not null and num_nonnulls(category, country, price_band, piece_key, piece_name) = 0
      when 'categorie' then category is not null and num_nonnulls(brand, country, price_band, piece_key, piece_name) = 0
      when 'pays' then country is not null and num_nonnulls(brand, category, price_band, piece_key, piece_name) = 0
      when 'prix' then price_band is not null and num_nonnulls(brand, category, country, piece_key, piece_name) = 0
      when 'piece' then piece_key is not null and num_nonnulls(brand, category, country, price_band) = 0
      when 'marque_pays' then num_nonnulls(brand, country) = 2 and num_nonnulls(category, price_band, piece_key, piece_name) = 0
      when 'categorie_pays' then num_nonnulls(category, country) = 2 and num_nonnulls(brand, price_band, piece_key, piece_name) = 0
      else false
    end
  )
);

create unique index if not exists usage_trends_once on usage_trends
  (month, action, dimension, coalesce(brand, ''), coalesce(category, ''), coalesce(country, ''), coalesce(price_band, ''), coalesce(piece_key, ''));

alter table usage_events enable row level security;
alter table usage_trend_months enable row level security;
alter table usage_trends enable row level security;
revoke all on table usage_events, usage_trend_months, usage_trends from public, anon, authenticated, service_role;
grant select, insert, delete on table usage_events to service_role;
-- Ni modifier ni effacer : une tendance calculée ne change plus.
grant select, insert on table usage_trend_months, usage_trends to service_role;

-- ---- 3. L'accord ----
-- Le jour (Paris) où le membre a donné son accord sur un des textes
-- p_versions, si c'est son DERNIER choix sur les statistiques ; sinon null. Un
-- refus, un retrait, ou un accord sur un autre texte, plus récents : null.
-- Deux choix au même instant : le plus prudent l'emporte.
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
  where c.user_id = p_user_id and c.type = 'analytics'
    and c.created_at = (select max(l.created_at) from consents l where l.user_id = p_user_id and l.type = 'analytics');
$$;

-- ---- 4. Écrire, oublier, purger ----
-- Vrai si la ligne est écrite. Faux, sans erreur : pas d'accord, accord donné
-- après ce jour-là, jour futur ou trop ancien, même ligne déjà là.
create or replace function usage_event_record(
  p_user_id uuid,
  p_versions text[],
  p_kind text,
  p_day date,
  p_piece_key text,
  p_piece_name text,
  p_brand text,
  p_category text,
  p_price numeric,
  p_currency text,
  p_country text,
  p_source text,
  p_months integer
)
returns boolean
language plpgsql
set search_path = public
as $$
declare
  v_today date := (clock_timestamp() at time zone 'Europe/Paris')::date;
  v_agreed date;
begin
  if p_user_id is null or p_day is null or p_months is null or p_months < 1 or p_months > 120 then
    raise exception 'usage_event_record : paramètres invalides';
  end if;
  if p_day > v_today or p_day < (v_today - make_interval(months => p_months))::date then
    return false;
  end if;
  -- Même verrou que usage_events_forget : un retrait fait au même moment
  -- efface aussi cette ligne, ou l'empêche.
  perform pg_advisory_xact_lock(hashtextextended('usage_events:' || p_user_id::text, 0));
  v_agreed := usage_consent_day(p_user_id, p_versions);
  if v_agreed is null or v_agreed > p_day then
    return false;
  end if;
  insert into usage_events (user_id, kind, day, piece_key, piece_name, brand, category, price, currency, country, source)
    values (p_user_id, p_kind, p_day, p_piece_key, p_piece_name, p_brand, p_category, p_price, p_currency, p_country, p_source)
    on conflict do nothing;
  return found;
end;
$$;

-- Retrait de l'accord : tout le détail du membre, aussitôt.
create or replace function usage_events_forget(p_user_id uuid)
returns integer
language plpgsql
set search_path = public
as $$
declare
  v_count integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('usage_events:' || p_user_id::text, 0));
  delete from usage_events e where e.user_id = p_user_id;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Le détail de plus de p_months mois, et celui de tout membre dont le dernier
-- choix n'est pas un accord (rattrape un effacement qui aurait échoué).
create or replace function usage_events_purge(p_months integer, p_versions text[])
returns void
language plpgsql
set search_path = public
as $$
begin
  if p_months is null or p_months < 1 or p_months > 120 or p_versions is null then
    raise exception 'usage_events_purge : paramètres invalides';
  end if;
  delete from usage_events e
    where e.day < ((clock_timestamp() at time zone 'Europe/Paris')::date - make_interval(months => p_months))::date;
  delete from usage_events e
    where e.user_id in (
      select m.user_id from (select distinct u.user_id from usage_events u) m
        where usage_consent_day(m.user_id, p_versions) is null
    );
end;
$$;

-- ---- 5. Calculer les tendances ----
-- Tous les mois terminés qui manquent, et eux seuls ; renvoie leur nombre.
-- Aucune période au choix : comparer deux périodes voisines montrerait une
-- personne. Un mois est calculé à partir du 4 du mois suivant : les achats
-- signalés avec un peu de retard y sont. p_today ne sert qu'aux essais et ne
-- peut jamais dépasser le vrai jour.
create or replace function usage_trends_compute(p_versions text[], p_months integer, p_today date default null)
returns integer
language plpgsql
set search_path = public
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
    select v_month, g.action, g.dimension, g.brand, g.category, g.country, g.price_band, g.piece_key,
           case when g.dimension = 'piece' then g.piece_name end, g.members / 10 * 10, g.events / 10 * 10
    from (
      select e.action,
             case
               when grouping(e.brand) = 0 and grouping(e.country) = 0 then 'marque_pays'
               when grouping(e.category) = 0 and grouping(e.country) = 0 then 'categorie_pays'
               when grouping(e.brand) = 0 then 'marque'
               when grouping(e.category) = 0 then 'categorie'
               when grouping(e.country) = 0 then 'pays'
               when grouping(e.price_band) = 0 then 'prix'
               when grouping(e.piece_key) = 0 then 'piece'
               else 'ensemble'
             end as dimension,
             e.brand, e.category, e.country, e.price_band, e.piece_key,
             mode() within group (order by e.piece_name) as piece_name,
             count(distinct e.user_id)::integer as members,
             count(*)::integer as events
      from (
        select u.user_id, u.brand, u.category, u.country, u.piece_key, u.piece_name,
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
      ) e
      group by grouping sets (
        (e.action), (e.action, e.brand), (e.action, e.category), (e.action, e.country), (e.action, e.price_band),
        (e.action, e.piece_key), (e.action, e.brand, e.country), (e.action, e.category, e.country)
      )
      having count(distinct e.user_id) >= c_members
    ) g
    -- « Inconnu » n'est jamais une ligne : elle aiderait à deviner un groupe caché.
    where case g.dimension
            when 'ensemble' then true
            when 'marque' then g.brand is not null
            when 'categorie' then g.category is not null
            when 'pays' then g.country is not null
            when 'prix' then g.price_band is not null
            when 'piece' then g.piece_key is not null
            when 'marque_pays' then g.brand is not null and g.country is not null
            else g.category is not null and g.country is not null
          end;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- ---- 6. Les tendances, en français ----
create or replace view tendances with (security_invoker = true) as
  select to_char(t.month, 'YYYY-MM') as mois,
         case t.action
           when 'recherche' then 'Recherche'
           when 'clic_boutique' then 'Clic vers une boutique'
           when 'envie_ajoutee' then 'Ajout aux Envies'
           when 'envie_retiree' then 'Retrait des Envies'
           when 'essayage' then 'Essayage'
           when 'achat_membre' then 'Achat signalé par le membre'
           else 'Achat signalé par une boutique'
         end as action,
         case t.dimension
           when 'ensemble' then 'Ensemble'
           when 'marque' then 'Marque'
           when 'categorie' then 'Catégorie'
           when 'pays' then 'Pays'
           when 'prix' then 'Tranche de prix'
           when 'piece' then 'Pièce'
           when 'marque_pays' then 'Marque et pays'
           else 'Catégorie et pays'
         end as regroupement,
         t.brand as marque,
         t.category as "catégorie",
         t.country as pays,
         t.price_band as "tranche de prix",
         t.piece_name as "pièce",
         t.members as membres,
         t.events as nombre
  from usage_trends t
  where t.members >= 50
  order by t.month desc, t.action, t.dimension, t.members desc, t.events desc;

revoke all on table tendances from public, anon, authenticated, service_role;
grant select on table tendances to service_role;

create or replace function usage_stats_version()
returns integer
language plpgsql
stable
set search_path = public
as $$
begin
  return 1;
end;
$$;

-- Le serveur seul : ni les visiteurs, ni les comptes connectés.
do $$
declare
  v_function regprocedure;
begin
  for v_function in
    select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname in (
        'usage_consent_day', 'usage_event_record', 'usage_events_forget', 'usage_events_purge', 'usage_trends_compute', 'usage_stats_version')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', v_function);
    execute format('grant execute on function %s to service_role', v_function);
  end loop;
end;
$$;

notify pgrst, 'reload schema';
