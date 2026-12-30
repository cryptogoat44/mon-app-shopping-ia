-- 0063 (lot « formules », décisions du fondateur du 30 décembre 2026) : les
-- trois formules (gratuit, vidéo, miroir), leurs quotas réglables sans
-- nouvelle version de l'app, le mois glissant propre à chaque membre, les
-- bonus d'achat, l'abonnement Apple et la consommation réelle de chacun.
--
-- Retour en arrière (dans cet ordre, puis redémarrer le serveur chez Render :
-- la sonde de la migration est mémorisée tant qu'il tourne). Sont alors
-- perdus : la consommation enregistrée, les bonus d'achat et le détail des
-- abonnements Apple :
--   drop function if exists member_formulas_version();
--   drop function if exists formulas_purge(integer);
--   drop function if exists subscription_apply(uuid, text, text, text, text, timestamptz, timestamptz, timestamptz, boolean, text, timestamptz);
--   drop function if exists grant_purchase_bonus(uuid, text, text, timestamptz);
--   drop function if exists tryon_live_beat(uuid, uuid, timestamptz);
--   drop function if exists tryon_finish(uuid, uuid, text, text, integer, numeric, integer, integer, numeric, numeric, text, timestamptz);
--   drop function if exists tryon_reserve_v2(uuid, uuid, text, boolean, boolean, text, integer, numeric, numeric, integer, integer, text, timestamptz);
--   drop function if exists tryon_close_stale(text, timestamptz);
--   drop function if exists tryon_note_usage(tryon_events, integer, numeric);
--   drop function if exists tryon_spend(text, text, integer, numeric, numeric, numeric, integer, boolean);
--   drop function if exists tryon_remaining_v2(uuid, boolean, timestamptz);
--   drop function if exists serpapi_quota_v3(integer, integer, integer, uuid, boolean, boolean, integer, uuid, timestamptz);
--   drop function if exists member_formula(uuid, boolean, timestamptz);
--   drop table if exists purchase_bonuses;
--   drop table if exists reward_refs;
--   drop table if exists member_usage;
--   drop table if exists apple_notifications;
--   drop table if exists formula_settings;
-- Les colonnes ajoutées à member_entitlements, tryon_events, tryon_profiles et
-- tryon_usage_months peuvent rester : personne d'autre ne les lit.
--
-- Ce qu'elle ajoute :
-- 1. formula_settings : une ligne par formule. LES QUOTAS SE RÈGLENT ICI, à la
--    main dans Supabase (Table Editor) : effet immédiat, aucune mise en ligne.
-- 2. member_entitlements (0053) : la période payée, l'abonnement Apple.
-- 3. purchase_bonuses : +recherches et +essais photo à chaque achat signalé
--    par un réseau d'affiliation, une seule fois par commande, ajoutés à la
--    période en cours et jamais retirés (décision du fondateur). reward_refs :
--    la référence anonyme des liens d'un membre qui a activé ses récompenses.
-- 4. member_usage : ce que chaque membre consomme vraiment, période par
--    période (recherches, appels payés, photos, vidéos, secondes de direct,
--    coût estimé de l'essayage). Gardée 13 mois, effacée avec le compte.
-- 5. member_formula : la formule d'un membre à un instant, sa période et ses
--    quotas. Le mois est GLISSANT : pour un compte gratuit, il commence à
--    0 h (heure de Paris) le jour anniversaire de l'inscription (le dernier
--    jour du mois s'il est plus court) ; pour un abonné, à la date de son
--    dernier renouvellement. Rien n'est reporté.
-- 6. serpapi_quota_v3 : le plafond des recherches (0053) avec cette période.
-- 7. Essayage : trois modes (photo, vidéo, direct), réservation et décompte
--    d'après la formule ; le direct est décompté à la seconde, à l'horloge du
--    serveur. Les fonctions de 0042 ne changent pas.
-- 8. subscription_apply : un achat ou un renouvellement signé par Apple, déjà
--    vérifié par le serveur. Un abonnement n'appartient qu'à un seul membre.
--
-- Facultative pour le serveur : sans elle, tout fonctionne comme avant (100
-- recherches et 5 essais par mois civil). À appliquer APRÈS 0042 et 0053.
-- D'abord sur spotto-dev-2, puis sur spotto-prod. Rejouable sans effet ; ne
-- supprime ni ne modifie aucune donnée existante. Aucune règle d'accès
-- public : seul le serveur, avec sa clé secrète, lit, écrit et appelle.

do $$
begin
  if to_regprocedure('public.member_quotas_version()') is null then
    raise exception '0063 demande la migration 0053 (quotas par membre) : appliquez-la d''abord.';
  end if;
  if to_regprocedure('public.tryon_version()') is null then
    raise exception '0063 demande la migration 0042 (essayage virtuel) : appliquez-la d''abord.';
  end if;
end;
$$;

-- ---- 1. Les formules et leurs quotas ----
create table if not exists formula_settings (
  formula text primary key check (formula in ('gratuit', 'video', 'miroir')),
  -- Recherches par période, et par jour (garde-fou contre les robots).
  searches integer not null check (searches between 0 and 100000),
  searches_per_day integer not null check (searches_per_day between 1 and 10000),
  -- Vrai : le compteur est affiché. Faux : plafond d'usage raisonnable, écrit dans les conditions.
  searches_shown boolean not null,
  photos integer not null check (photos between 0 and 10000),
  videos integer not null check (videos between 0 and 10000),
  live_minutes integer not null check (live_minutes between 0 and 10000),
  -- Ajoutés à la période en cours à chaque achat signalé.
  bonus_searches integer not null check (bonus_searches between 0 and 10000),
  bonus_photos integer not null check (bonus_photos between 0 and 1000),
  updated_at timestamptz not null default now()
);
insert into formula_settings (formula, searches, searches_per_day, searches_shown, photos, videos, live_minutes, bonus_searches, bonus_photos)
values
  ('gratuit', 250, 50, true, 5, 0, 0, 100, 5),
  ('video', 500, 50, false, 100, 30, 0, 100, 0),
  ('miroir', 500, 50, false, 200, 50, 30, 100, 0)
on conflict (formula) do nothing;
alter table formula_settings enable row level security;
revoke all on table formula_settings from public, anon, authenticated;
grant select, insert, update, delete on table formula_settings to service_role;

-- ---- 2. L'abonnement Apple d'un membre ----
alter table member_entitlements add column if not exists period_started_at timestamptz;
alter table member_entitlements add column if not exists original_transaction_id text check (original_transaction_id is null or original_transaction_id ~ '^[0-9]{1,40}$');
alter table member_entitlements add column if not exists transaction_id text check (transaction_id is null or transaction_id ~ '^[0-9]{1,40}$');
alter table member_entitlements add column if not exists product_id text check (product_id is null or char_length(product_id) between 1 and 200);
alter table member_entitlements add column if not exists environment text check (environment is null or environment in ('Production', 'Sandbox'));
alter table member_entitlements add column if not exists will_renew boolean;
alter table member_entitlements add column if not exists signed_at timestamptz;
create unique index if not exists member_entitlements_apple_idx on member_entitlements (original_transaction_id) where original_transaction_id is not null;

-- Messages d'Apple déjà traités (chacun ne compte qu'une fois). Aucun membre ici.
create table if not exists apple_notifications (
  notification_id uuid primary key,
  kind text not null check (char_length(kind) between 1 and 80),
  signed_at timestamptz not null,
  received_at timestamptz not null default now()
);
create index if not exists apple_notifications_received_idx on apple_notifications (received_at);
alter table apple_notifications enable row level security;
revoke all on table apple_notifications from public, anon, authenticated;
grant select, insert, update, delete on table apple_notifications to service_role;

-- ---- 3. Bonus d'achat ----
create table if not exists purchase_bonuses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  network text not null check (network ~ '^[a-z][a-z0-9_]{0,39}$'),
  -- Référence de la commande chez le réseau, jamais le détail de l'achat.
  order_ref text not null check (char_length(order_ref) between 1 and 200 and order_ref = btrim(order_ref)),
  searches integer not null check (searches >= 0),
  photos integer not null check (photos >= 0),
  granted_at timestamptz not null default now(),
  unique (network, order_ref)
);
create index if not exists purchase_bonuses_user_idx on purchase_bonuses (user_id, granted_at);
alter table purchase_bonuses enable row level security;
revoke all on table purchase_bonuses from public, anon, authenticated;
grant select, insert, update, delete on table purchase_bonuses to service_role;

-- La référence glissée dans les liens affiliés d'un membre qui a activé ses
-- récompenses : un numéro au hasard, renouvelé chaque mois, qui ne dit rien de
-- lui au réseau. C'est ce qui permet de lui rendre ses bonus.
create table if not exists reward_refs (
  ref text primary key check (ref ~ '^[a-f0-9]{32}$'),
  user_id uuid not null references profiles(id) on delete cascade,
  month text not null check (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  created_at timestamptz not null default now(),
  unique (user_id, month)
);
alter table reward_refs enable row level security;
revoke all on table reward_refs from public, anon, authenticated;
grant select, insert, update, delete on table reward_refs to service_role;

-- ---- 4. Consommation réelle, période par période ----
create table if not exists member_usage (
  user_id uuid not null references profiles(id) on delete cascade,
  period_start timestamptz not null,
  period_end timestamptz not null,
  formula text not null check (formula in ('gratuit', 'video', 'miroir')),
  searches integer not null default 0 check (searches >= 0),
  -- Appels payés au fournisseur des recherches (une recherche en fait 1 à 3).
  search_calls integer not null default 0 check (search_calls >= 0),
  photos integer not null default 0 check (photos >= 0),
  videos integer not null default 0 check (videos >= 0),
  live_seconds integer not null default 0 check (live_seconds >= 0),
  -- Coût estimé de l'essayage (photos, vidéos, direct), en dollars.
  tryon_cost_usd numeric(12, 4) not null default 0 check (tryon_cost_usd >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, period_start)
);
create index if not exists member_usage_end_idx on member_usage (period_end);
alter table member_usage enable row level security;
revoke all on table member_usage from public, anon, authenticated;
grant select, insert, update, delete on table member_usage to service_role;

-- ---- 5. La formule d'un membre à un instant ----
-- p_subscriptions : les abonnements sont-ils allumés (SUBSCRIPTIONS_ENABLED) ?
-- Coupés : tout le monde est gratuit. searches et photos : bonus compris.
create or replace function member_formula(p_user_id uuid, p_subscriptions boolean, p_at timestamptz default null)
returns table (
  formula text, period_start timestamptz, period_end timestamptz,
  searches integer, searches_per_day integer, searches_shown boolean,
  photos integer, videos integer, live_seconds integer,
  bonus_searches integer, bonus_photos integer,
  gain_searches integer, gain_photos integer, will_renew boolean
)
language plpgsql
stable
set search_path = public
as $$
#variable_conflict use_column
declare
  v_at timestamptz := coalesce(p_at, now());
  v_created timestamptz;
  v_first date;
  v_today date;
  v_months integer;
  v_formula text;
  v_start timestamptz;
  v_end timestamptz;
  v_renew boolean;
  v_last_end timestamptz;
  v_settings formula_settings%rowtype;
  v_bonus_searches integer;
  v_bonus_photos integer;
begin
  if p_user_id is null or p_subscriptions is null then
    raise exception 'member_formula : paramètres invalides';
  end if;
  select p.created_at into v_created from profiles p where p.id = p_user_id;
  if not found then
    raise exception 'member_formula : membre introuvable';
  end if;

  if p_subscriptions then
    select e.entitlement, e.period_started_at, e.expires_at, e.will_renew
      into v_formula, v_start, v_end, v_renew
      from member_entitlements e
      where e.user_id = p_user_id and (e.expires_at is null or e.expires_at > v_at)
      order by (e.entitlement = 'miroir') desc
      limit 1;
  end if;

  if v_formula is null or v_start is null or v_end is null then
    -- Mois glissant depuis l'inscription. Aussi pour un droit donné à la main
    -- (sans date de début ou de fin) : ses quotas, avec cette période-là.
    v_first := (v_created at time zone 'Europe/Paris')::date;
    v_today := (v_at at time zone 'Europe/Paris')::date;
    v_months := greatest((extract(year from v_today)::integer - extract(year from v_first)::integer) * 12
                         + extract(month from v_today)::integer - extract(month from v_first)::integer, 0);
    if (v_first + make_interval(months => v_months))::date > v_today then
      v_months := greatest(v_months - 1, 0);
    end if;
    v_start := (v_first + make_interval(months => v_months)) at time zone 'Europe/Paris';
    v_end := (v_first + make_interval(months => v_months + 1)) at time zone 'Europe/Paris';
    if v_formula is null then
      v_formula := 'gratuit';
      -- Abonnement terminé pendant ce mois : ce qu'il a permis ne compte pas
      -- contre le compte gratuit.
      if p_subscriptions then
        select max(e.expires_at) into v_last_end from member_entitlements e
          where e.user_id = p_user_id and e.expires_at <= v_at;
        if v_last_end > v_start then
          v_start := v_last_end;
        end if;
      end if;
    end if;
  end if;

  select * into v_settings from formula_settings f where f.formula = v_formula;
  if not found then
    raise exception 'member_formula : formule sans réglages';
  end if;
  select coalesce(sum(b.searches), 0), coalesce(sum(b.photos), 0) into v_bonus_searches, v_bonus_photos
    from purchase_bonuses b
    where b.user_id = p_user_id and b.granted_at >= v_start and b.granted_at <= v_at;

  return query select v_formula, v_start, v_end,
    v_settings.searches + v_bonus_searches, v_settings.searches_per_day, v_settings.searches_shown,
    v_settings.photos + v_bonus_photos, v_settings.videos, v_settings.live_minutes * 60,
    v_bonus_searches, v_bonus_photos,
    v_settings.bonus_searches, v_settings.bonus_photos, v_renew;
end;
$$;

-- ---- 6. Le plafond des recherches, avec la période du membre ----
-- Corps de serpapi_quota_v2 (0053), avec : la période et les parts de
-- member_formula, au lieu du mois civil et de parts données par le serveur ;
-- la réserve des abonnés pour un compte gratuit seulement ; la consommation
-- écrite à chaque place réservée.
create or replace function serpapi_quota_v3(
  p_daily_cap integer,
  p_monthly_cap integer,
  p_renewal_day integer,
  p_user_id uuid,
  p_reserve boolean,
  p_subscriptions boolean,
  p_reserve_percent integer,
  p_exclude_search uuid default null,
  p_at timestamptz default null
)
returns table (
  allowed boolean, refused_by text, day_count integer, month_count integer, user_day_count integer,
  next_renewal date, reservation_id bigint, user_month_count integer, month_resets_on date,
  formula text, user_month_cap integer, user_day_cap integer, user_month_shown boolean, user_month_bonus integer, period_end timestamptz
)
language plpgsql
set search_path = public
as $$
#variable_conflict use_column
declare
  v_at timestamptz;
  v_day_start timestamptz;
  v_next date;
  v_resets date;
  v_percent integer;
  v_daily_cap integer;
  v_monthly_cap integer;
  v_day integer;
  v_month integer;
  v_user integer;
  v_user_period integer;
  v_stores integer;
  v_reservation bigint;
  v_refused text;
  v_formula record;
begin
  if p_daily_cap is null or p_monthly_cap is null or p_user_id is null or p_reserve is null or p_subscriptions is null
     or p_daily_cap < 1 or p_monthly_cap < 1
     or p_reserve_percent is null or p_reserve_percent < 0 or p_reserve_percent > 90 then
    raise exception 'serpapi_quota_v3 : paramètres invalides';
  end if;
  -- Le même verrou que serpapi_quota et serpapi_quota_v2.
  perform pg_advisory_xact_lock(hashtext('serpapi_quota'));
  v_at := coalesce(p_at, clock_timestamp());
  select * into v_formula from member_formula(p_user_id, p_subscriptions, v_at);
  v_day_start := date_trunc('day', v_at at time zone 'Europe/Paris') at time zone 'Europe/Paris';
  v_next := serpapi_next_renewal(p_renewal_day, v_at);
  -- Le jour où les recherches reviennent : celui de la fin de la période.
  v_resets := (v_formula.period_end at time zone 'Europe/Paris')::date;
  v_percent := case when p_subscriptions and v_formula.formula = 'gratuit' then p_reserve_percent else 0 end;
  v_daily_cap := ((p_daily_cap::bigint * (100 - v_percent)) / 100)::integer;
  v_monthly_cap := ((p_monthly_cap::bigint * (100 - v_percent)) / 100)::integer;

  select count(*) filter (where c.called_at >= v_day_start), count(*)
    into v_day, v_month
    from serpapi_calls c
    where c.called_at >= serpapi_cycle_start(p_renewal_day, v_at) and c.called_at <= v_at
      and c.released_at is null;

  -- La période peut commencer en cours de journée (un abonnement).
  select count(*) filter (where s.created_at >= v_day_start), count(*) filter (where s.created_at >= v_formula.period_start)
    into v_user, v_user_period
    from product_searches s
    where s.user_id = p_user_id
      and s.status in ('processing', 'completed', 'failed')
      and s.created_at >= least(v_day_start, v_formula.period_start) and s.created_at <= v_at
      and s.id is distinct from p_exclude_search
      and s.failure_kind is null
      and not s.served_from_cache;

  select count(*)
    into v_stores
    from product_matches m
    join product_searches s on s.id = m.search_id
    where s.user_id = p_user_id
      and m.stores_requested_at >= v_day_start and m.stores_requested_at <= v_at;
  v_user := v_user + v_stores;

  v_refused := case
    when v_month >= v_monthly_cap then 'month'
    when v_user_period >= v_formula.searches then 'user_month'
    when v_user >= v_formula.searches_per_day then 'user'
    when v_day >= v_daily_cap then 'day'
  end;

  if v_refused is null and p_reserve then
    insert into serpapi_calls (called_at) values (v_at) returning id into v_reservation;
    v_day := v_day + 1;
    v_month := v_month + 1;
    v_user := v_user + 1;
    v_user_period := v_user_period + 1;
    -- Plusieurs appels pour une même recherche : elle ne compte qu'une fois
    -- (greatest), chaque appel payé compte (search_calls).
    insert into member_usage as u (user_id, period_start, period_end, formula, searches, search_calls, updated_at)
      values (p_user_id, v_formula.period_start, v_formula.period_end, v_formula.formula, v_user_period, 1, v_at)
      on conflict (user_id, period_start) do update
        set searches = greatest(u.searches, excluded.searches), search_calls = u.search_calls + 1,
            period_end = excluded.period_end, formula = excluded.formula, updated_at = excluded.updated_at;
  end if;
  return query select v_refused is null, v_refused, v_day, v_month, v_user, v_next, v_reservation, v_user_period, v_resets,
    v_formula.formula, v_formula.searches, v_formula.searches_per_day, v_formula.searches_shown, v_formula.bonus_searches, v_formula.period_end;
end;
$$;

-- ---- 7. Essayage : photo, vidéo, direct ----
alter table tryon_events add column if not exists mode text not null default 'photo' check (mode in ('photo', 'video', 'direct'));
alter table tryon_events add column if not exists formula text check (formula is null or formula in ('gratuit', 'video', 'miroir'));
alter table tryon_events add column if not exists period_start timestamptz;
alter table tryon_events add column if not exists period_end timestamptz;
-- Durée réservée (vidéo filmée, ou direct au plus) et durée décomptée.
alter table tryon_events add column if not exists max_seconds integer check (max_seconds is null or max_seconds between 1 and 7200);
alter table tryon_events add column if not exists seconds integer check (seconds is null or seconds between 0 and 7200);
alter table tryon_events add column if not exists reserved_cost_usd numeric(12, 4) check (reserved_cost_usd is null or reserved_cost_usd >= 0);
alter table tryon_events add column if not exists cost_usd numeric(12, 4) check (cost_usd is null or cost_usd >= 0);
-- Au-delà, un essai resté en cours est refermé (vide : 3 minutes, comme 0042).
alter table tryon_events add column if not exists hold_until timestamptz;
alter table tryon_events add column if not exists live_started_at timestamptz;
alter table tryon_events add column if not exists live_beat_at timestamptz;
-- Numéro du travail chez le fournisseur (vidéo) : jamais une adresse ni une image.
alter table tryon_events add column if not exists provider_job text check (provider_job is null or char_length(provider_job) between 1 and 200);
create index if not exists tryon_events_mode_idx on tryon_events (user_id, mode, created_at);

-- Accord propre à la vidéo et au direct (un autre fournisseur que la photo).
alter table tryon_profiles add column if not exists live_consent_version text check (live_consent_version is null or char_length(live_consent_version) between 1 and 40);
alter table tryon_profiles add column if not exists live_consent_accepted_at timestamptz;
alter table tryon_profiles add column if not exists live_consent_withdrawn_at timestamptz;

-- Dépense du mois, par fournisseur : la photo d'un côté, la vidéo et le direct de l'autre.
alter table tryon_usage_months add column if not exists photo_cost_usd numeric(12, 4) not null default 0;
alter table tryon_usage_months add column if not exists live_cost_usd numeric(12, 4) not null default 0;
alter table tryon_usage_months add column if not exists videos_succeeded integer not null default 0;
alter table tryon_usage_months add column if not exists live_seconds integer not null default 0;

alter table tryon_alerts drop constraint if exists tryon_alerts_kind_check;
alter table tryon_alerts add constraint tryon_alerts_kind_check
  check (kind in ('budget_80', 'budget_100', 'low_credits', 'live_budget_80', 'live_budget_100'));

create or replace function tryon_remaining_v2(p_user_id uuid, p_subscriptions boolean, p_at timestamptz default null)
returns table (
  formula text, period_end timestamptz, will_renew boolean,
  photos_limit integer, photos_left integer, videos_limit integer, videos_left integer, live_limit integer, live_left integer, bonus_photos integer
)
language plpgsql
stable
set search_path = public
as $$
#variable_conflict use_column
declare
  v_at timestamptz := coalesce(p_at, now());
  v_formula record;
  v_photos integer;
  v_videos integer;
  v_seconds integer;
begin
  select * into v_formula from member_formula(p_user_id, p_subscriptions, v_at);
  -- quota_source vide : essai réussi mais refermé avant (jamais décompté).
  select count(*) filter (where e.mode = 'photo'), count(*) filter (where e.mode = 'video'), coalesce(sum(e.seconds) filter (where e.mode = 'direct'), 0)
    into v_photos, v_videos, v_seconds
    from tryon_events e
    where e.user_id = p_user_id and e.status = 'succeeded' and e.quota_source is not null
      and e.created_at >= v_formula.period_start and e.created_at <= v_at;
  return query select v_formula.formula, v_formula.period_end, v_formula.will_renew,
    v_formula.photos, greatest(v_formula.photos - v_photos, 0),
    v_formula.videos, greatest(v_formula.videos - v_videos, 0),
    v_formula.live_seconds, greatest(v_formula.live_seconds - v_seconds, 0),
    v_formula.bonus_photos;
end;
$$;

-- Ajoute une dépense au mois, et dit les alertes de budget qui apparaissent.
create or replace function tryon_spend(
  p_month text, p_mode text, p_credits integer, p_cost_usd numeric, p_budget_usd numeric, p_alert_threshold numeric, p_seconds integer, p_succeeded boolean
)
returns text[]
language plpgsql
set search_path = public
as $$
declare
  v_photo boolean := p_mode = 'photo';
  v_spent numeric;
  v_prefix text := case when p_mode = 'photo' then '' else 'live_' end;
  v_details jsonb;
  v_alerts text[] := array[]::text[];
begin
  insert into tryon_usage_months as u (month, credits_used, tries_succeeded, photo_cost_usd, live_cost_usd, videos_succeeded, live_seconds, updated_at)
    values (p_month, p_credits,
            case when v_photo and p_succeeded then 1 else 0 end,
            case when v_photo then p_cost_usd else 0 end,
            case when v_photo then 0 else p_cost_usd end,
            case when p_mode = 'video' and p_succeeded then 1 else 0 end,
            case when p_mode = 'direct' then coalesce(p_seconds, 0) else 0 end,
            clock_timestamp())
    on conflict (month) do update
      set credits_used = u.credits_used + excluded.credits_used,
          tries_succeeded = u.tries_succeeded + excluded.tries_succeeded,
          photo_cost_usd = u.photo_cost_usd + excluded.photo_cost_usd,
          live_cost_usd = u.live_cost_usd + excluded.live_cost_usd,
          videos_succeeded = u.videos_succeeded + excluded.videos_succeeded,
          live_seconds = u.live_seconds + excluded.live_seconds,
          updated_at = excluded.updated_at
    returning case when v_photo then u.photo_cost_usd else u.live_cost_usd end into v_spent;
  if p_budget_usd is null or p_cost_usd <= 0 then
    return v_alerts;
  end if;
  v_details := jsonb_build_object('spent_usd', round(v_spent, 2), 'budget_usd', p_budget_usd);
  if v_spent >= p_alert_threshold * p_budget_usd then
    insert into tryon_alerts (kind, period, details) values (v_prefix || 'budget_80', p_month, v_details) on conflict (kind, period) do nothing;
    if found then v_alerts := v_alerts || (v_prefix || 'budget_80'); end if;
  end if;
  if v_spent + p_cost_usd > p_budget_usd then
    insert into tryon_alerts (kind, period, details) values (v_prefix || 'budget_100', p_month, v_details) on conflict (kind, period) do nothing;
    if found then v_alerts := v_alerts || (v_prefix || 'budget_100'); end if;
  end if;
  return v_alerts;
end;
$$;

-- Consommation d'un essai réussi, dans la période où il a été réservé.
create or replace function tryon_note_usage(p_event tryon_events, p_seconds integer, p_cost_usd numeric)
returns void
language plpgsql
set search_path = public
as $$
begin
  if p_event.period_start is null or p_event.period_end is null or p_event.formula is null then
    return;
  end if;
  insert into member_usage as u (user_id, period_start, period_end, formula, photos, videos, live_seconds, tryon_cost_usd, updated_at)
    values (p_event.user_id, p_event.period_start, p_event.period_end, p_event.formula,
            case when p_event.mode = 'photo' and p_seconds is not null then 1 else 0 end,
            case when p_event.mode = 'video' and p_seconds is not null then 1 else 0 end,
            case when p_event.mode = 'direct' then coalesce(p_seconds, 0) else 0 end,
            p_cost_usd, clock_timestamp())
    on conflict (user_id, period_start) do update
      set photos = u.photos + excluded.photos, videos = u.videos + excluded.videos,
          live_seconds = u.live_seconds + excluded.live_seconds, tryon_cost_usd = u.tryon_cost_usd + excluded.tryon_cost_usd,
          updated_at = excluded.updated_at;
end;
$$;

-- Referme les essais restés en cours. Photo et vidéo : échec, jamais décompté.
-- Direct : décompté jusqu'au dernier signe de vie de l'app (10 secondes de
-- marge), jamais au-delà de la durée réservée ; jamais commencé : rien pour le
-- membre, mais sa durée entière compte dans la dépense (le jeton a été donné).
create or replace function tryon_close_stale(p_timezone text, p_at timestamptz)
returns integer
language plpgsql
set search_path = public
as $$
declare
  v_event tryon_events%rowtype;
  v_seconds integer;
  v_cost numeric;
  v_closed integer := 0;
begin
  for v_event in
    select * from tryon_events e
      where e.status = 'pending' and coalesce(e.hold_until, e.created_at + interval '3 minutes') < p_at
      for update skip locked
  loop
    v_closed := v_closed + 1;
    if v_event.mode = 'direct' and v_event.live_started_at is not null then
      v_seconds := least(v_event.max_seconds, ceil(extract(epoch from (v_event.live_beat_at - v_event.live_started_at)))::integer + 10);
      v_cost := round(v_event.reserved_cost_usd * v_seconds / v_event.max_seconds, 4);
      update tryon_events set status = 'succeeded', quota_source = 'free', seconds = v_seconds, cost_usd = v_cost, finished_at = p_at
        where id = v_event.id;
      perform tryon_note_usage(v_event, v_seconds, v_cost);
      perform tryon_spend(v_event.month, 'direct', 0, v_cost, null, null, v_seconds, true);
    else
      v_cost := case when v_event.mode = 'direct' then coalesce(v_event.reserved_cost_usd, 0) else 0 end;
      update tryon_events
        set status = 'failed', error_code = case when v_event.mode = 'direct' then 'not_started' else 'expired' end,
            cost_usd = v_cost, finished_at = p_at
        where id = v_event.id;
      if v_cost > 0 then
        perform tryon_spend(v_event.month, 'direct', 0, v_cost, null, null, 0, false);
      end if;
    end if;
  end loop;
  return v_closed;
end;
$$;

-- Réserve un essai : accord, un essai à la fois par mode, quota de la formule,
-- essais en cours du service, budget du fournisseur. p_seconds : durée filmée
-- (vidéo) ou durée voulue (direct ; réduite à ce qu'il reste). p_price_usd :
-- prix d'un essai (photo) ou d'une seconde (vidéo, direct).
create or replace function tryon_reserve_v2(
  p_user_id uuid,
  p_item_id uuid,
  p_mode text,
  p_subscriptions boolean,
  p_require_adult boolean,
  p_consent_version text,
  p_seconds integer,
  p_price_usd numeric,
  p_budget_usd numeric,
  p_max_in_flight integer,
  p_hold_seconds integer,
  p_timezone text,
  p_at timestamptz default null
)
returns table (status text, event_id uuid, left_after integer, granted_seconds integer)
language plpgsql
set search_path = public
as $$
#variable_conflict use_column
declare
  v_profile tryon_profiles%rowtype;
  v_has_profile boolean;
  v_consent boolean;
  v_at timestamptz;
  v_month text;
  v_left integer;
  v_remaining record;
  v_formula record;
  v_seconds integer := p_seconds;
  v_cost numeric;
  v_spent numeric;
  v_pending integer;
  v_pending_cost numeric;
  v_event uuid;
begin
  if p_user_id is null or p_item_id is null or p_mode is null or p_mode not in ('photo', 'video', 'direct')
     or p_subscriptions is null or p_require_adult is null
     or p_consent_version is null or char_length(p_consent_version) not between 1 and 40
     or (p_mode = 'photo') <> (p_seconds is null) or (p_seconds is not null and p_seconds not between 1 and 7200)
     or p_price_usd is null or p_price_usd <= 0 or p_budget_usd is null or p_budget_usd <= 0
     or p_max_in_flight is null or p_max_in_flight < 1
     or p_hold_seconds is null or p_hold_seconds not between 30 and 10800
     or p_timezone is null or p_timezone !~ '^[A-Za-z_]+(/[A-Za-z0-9_+-]+){0,2}$' then
    raise exception 'tryon_reserve_v2 : paramètres invalides';
  end if;
  -- Même ordre de verrous que tryon_reserve : le membre, puis le budget.
  select * into v_profile from tryon_profiles t where t.user_id = p_user_id for update;
  v_has_profile := found;
  perform pg_advisory_xact_lock(hashtext('tryon_budget'));
  v_at := coalesce(p_at, clock_timestamp());
  v_month := to_char(v_at at time zone p_timezone, 'YYYY-MM');
  perform tryon_close_stale(p_timezone, v_at);

  v_consent := v_has_profile and case when p_mode = 'photo'
    then v_profile.consent_version is not distinct from p_consent_version and v_profile.consent_accepted_at is not null and v_profile.consent_withdrawn_at is null
    else v_profile.live_consent_version is not distinct from p_consent_version and v_profile.live_consent_accepted_at is not null and v_profile.live_consent_withdrawn_at is null
  end;
  if not coalesce(v_consent, false) or (p_require_adult and v_profile.age_status is distinct from 'adult') then
    return query select 'not_allowed'::text, null::uuid, null::integer, null::integer;
    return;
  end if;
  if exists (select 1 from tryon_events e where e.user_id = p_user_id and e.status = 'pending' and e.mode = p_mode) then
    return query select 'in_progress'::text, null::uuid, null::integer, null::integer;
    return;
  end if;

  select * into v_remaining from tryon_remaining_v2(p_user_id, p_subscriptions, v_at);
  v_left := case p_mode when 'photo' then v_remaining.photos_left when 'video' then v_remaining.videos_left else v_remaining.live_left end;
  if (case p_mode when 'photo' then v_remaining.photos_limit when 'video' then v_remaining.videos_limit else v_remaining.live_limit end) = 0 then
    return query select 'not_included'::text, null::uuid, 0, null::integer;
    return;
  end if;
  if v_left <= 0 then
    return query select 'quota_exhausted'::text, null::uuid, 0, null::integer;
    return;
  end if;
  if p_mode = 'direct' then
    v_seconds := least(p_seconds, v_left);
    -- Trois directs jamais commencés en un jour : chacun a pu coûter sa durée entière.
    if (select count(*) from tryon_events e where e.user_id = p_user_id and e.mode = 'direct' and e.status = 'failed'
          and e.error_code = 'not_started' and e.created_at > v_at - interval '24 hours') >= 3 then
      return query select 'unreported'::text, null::uuid, v_left, null::integer;
      return;
    end if;
  end if;

  select count(*), coalesce(sum(e.reserved_cost_usd), 0) into v_pending, v_pending_cost
    from tryon_events e where e.status = 'pending' and (e.mode = 'photo') = (p_mode = 'photo');
  if (select count(*) from tryon_events e where e.status = 'pending' and e.mode = p_mode) >= p_max_in_flight then
    return query select 'busy'::text, null::uuid, v_left, null::integer;
    return;
  end if;
  v_cost := p_price_usd * coalesce(v_seconds, 1);
  select coalesce((select case when p_mode = 'photo' then u.photo_cost_usd else u.live_cost_usd end from tryon_usage_months u where u.month = v_month), 0) into v_spent;
  if v_spent + v_pending_cost + v_cost > p_budget_usd then
    return query select 'budget_reached'::text, null::uuid, v_left, null::integer;
    return;
  end if;

  select * into v_formula from member_formula(p_user_id, p_subscriptions, v_at);
  insert into tryon_events (user_id, item_id, status, month, created_at, mode, formula, period_start, period_end, max_seconds, reserved_cost_usd, hold_until)
    values (p_user_id, p_item_id, 'pending', v_month, v_at, p_mode, v_formula.formula, v_formula.period_start, v_formula.period_end, v_seconds, v_cost, v_at + make_interval(secs => p_hold_seconds))
    returning id into v_event;
  return query select 'reserved'::text, v_event, case when p_mode = 'direct' then v_left else v_left - 1 end, v_seconds;
end;
$$;

-- Fin d'un essai. Réussi : décompté du quota (sauf s'il avait été refermé
-- entre-temps). Échoué : jamais décompté ; ce que le fournisseur a pu facturer
-- compte dans la dépense. Direct : la durée vient de l'horloge du serveur
-- (p_seconds est ignoré), et un direct jamais commencé est un échec.
create or replace function tryon_finish(
  p_event_id uuid,
  p_user_id uuid,
  p_outcome text,
  p_error_code text,
  p_credits integer,
  p_cost_usd numeric,
  p_seconds integer,
  p_duration_ms integer,
  p_budget_usd numeric,
  p_alert_threshold numeric,
  p_timezone text,
  p_at timestamptz default null
)
returns table (status text, counted boolean, seconds integer, new_alerts text[])
language plpgsql
set search_path = public
as $$
#variable_conflict use_column
declare
  v_at timestamptz;
  v_event tryon_events%rowtype;
  v_outcome text := p_outcome;
  v_code text := p_error_code;
  v_seconds integer := p_seconds;
  v_cost numeric := p_cost_usd;
  v_counted boolean;
  v_alerts text[];
begin
  if p_event_id is null or p_user_id is null or p_outcome is null or p_outcome not in ('succeeded', 'failed')
     or (p_outcome = 'failed' and (p_error_code is null or p_error_code !~ '^[a-z][a-z0-9_]{0,39}$'))
     or p_credits is null or p_credits not between 0 and 10
     or p_cost_usd is null or p_cost_usd < 0
     or (p_duration_ms is not null and p_duration_ms not between 0 and 600000)
     or p_budget_usd is null or p_budget_usd <= 0
     or p_alert_threshold is null or p_alert_threshold <= 0 or p_alert_threshold > 1
     or p_timezone is null then
    raise exception 'tryon_finish : paramètres invalides';
  end if;
  perform 1 from tryon_profiles t where t.user_id = p_user_id for update;
  perform pg_advisory_xact_lock(hashtext('tryon_budget'));
  v_at := coalesce(p_at, clock_timestamp());
  select * into v_event from tryon_events e where e.id = p_event_id and e.user_id = p_user_id for update;
  if not found or not (v_event.status = 'pending'
                       or (v_event.status = 'failed' and v_event.error_code = 'expired' and v_event.finished_at > v_at - interval '30 minutes')) then
    return query select 'not_found'::text, false, null::integer, array[]::text[];
    return;
  end if;
  v_counted := v_event.status = 'pending' and p_outcome = 'succeeded';

  if v_event.mode = 'direct' then
    if v_event.live_started_at is null then
      v_outcome := 'failed';
      v_code := 'not_started';
      v_counted := false;
      v_seconds := 0;
      v_cost := v_event.reserved_cost_usd;
    else
      -- Un direct commencé est toujours décompté, même s'il finit par une panne.
      v_outcome := 'succeeded';
      v_counted := true;
      v_seconds := least(v_event.max_seconds, greatest(ceil(extract(epoch from (v_at - v_event.live_started_at)))::integer, 1));
      v_cost := round(v_event.reserved_cost_usd * v_seconds / v_event.max_seconds, 4);
    end if;
  end if;

  update tryon_events e
    set status = v_outcome, error_code = case when v_outcome = 'failed' then v_code end,
        credits_used = case when v_outcome = 'succeeded' then p_credits else 0 end,
        quota_source = case when v_counted then 'free' end,
        seconds = case when v_event.mode = 'photo' then null else v_seconds end,
        cost_usd = v_cost, duration_ms = p_duration_ms, finished_at = v_at
    where e.id = p_event_id;
  if v_counted or v_cost > 0 then
    -- Durée vide : seul le coût s'ajoute à la consommation du membre.
    perform tryon_note_usage(v_event, case when v_counted then coalesce(v_seconds, 0) end, v_cost);
  end if;
  v_alerts := tryon_spend(v_event.month, v_event.mode, p_credits, v_cost, p_budget_usd, p_alert_threshold, v_seconds, v_outcome = 'succeeded');
  return query select v_outcome, v_counted, v_seconds, v_alerts;
end;
$$;

-- Signe de vie d'un direct : le premier le fait commencer. Renvoie les
-- secondes déjà passées et la durée réservée ; rien s'il n'est plus en cours.
create or replace function tryon_live_beat(p_event_id uuid, p_user_id uuid, p_at timestamptz default null)
returns table (elapsed_seconds integer, max_seconds integer)
language plpgsql
set search_path = public
as $$
#variable_conflict use_column
declare
  v_at timestamptz := coalesce(p_at, clock_timestamp());
begin
  return query
    update tryon_events e
      set live_started_at = coalesce(e.live_started_at, v_at), live_beat_at = greatest(coalesce(e.live_beat_at, v_at), v_at),
          hold_until = coalesce(e.live_started_at, v_at) + make_interval(secs => e.max_seconds + 30)
      where e.id = p_event_id and e.user_id = p_user_id and e.mode = 'direct' and e.status = 'pending' and e.hold_until >= v_at
      returning least(e.max_seconds, ceil(extract(epoch from (v_at - e.live_started_at)))::integer), e.max_seconds;
end;
$$;

-- ---- 8. Bonus d'achat et abonnement ----
-- Un achat signalé par un réseau : une seule fois par commande. Les nombres
-- sont ceux de la formule du membre au moment de l'achat.
create or replace function grant_purchase_bonus(p_user_id uuid, p_network text, p_order_ref text, p_at timestamptz default null)
returns table (granted boolean, searches integer, photos integer)
language plpgsql
set search_path = public
as $$
#variable_conflict use_column
declare
  v_at timestamptz := coalesce(p_at, clock_timestamp());
  v_formula record;
  v_id uuid;
begin
  if p_user_id is null or p_network is null or p_order_ref is null then
    raise exception 'grant_purchase_bonus : paramètres invalides';
  end if;
  -- true : la formule payée compte si elle existe ; sans abonnement, gratuit.
  select * into v_formula from member_formula(p_user_id, true, v_at);
  insert into purchase_bonuses (user_id, network, order_ref, searches, photos, granted_at)
    values (p_user_id, p_network, p_order_ref, v_formula.gain_searches, v_formula.gain_photos, v_at)
    on conflict (network, order_ref) do nothing
    returning id into v_id;
  return query select v_id is not null, v_formula.gain_searches, v_formula.gain_photos;
end;
$$;

-- Un achat signé par Apple, vérifié par le serveur. p_user_id vide : message
-- d'Apple (le membre est celui qui a déjà cet abonnement). Réponses :
-- applied, stale (plus ancien que ce qu'on sait), other_member (déjà lié à un
-- autre compte), unknown (personne ne l'a encore présenté).
create or replace function subscription_apply(
  p_user_id uuid,
  p_original_transaction_id text,
  p_transaction_id text,
  p_product_id text,
  p_entitlement text,
  p_period_started_at timestamptz,
  p_expires_at timestamptz,
  p_revoked_at timestamptz,
  p_will_renew boolean,
  p_environment text,
  p_signed_at timestamptz
)
returns text
language plpgsql
set search_path = public
as $$
declare
  v_row member_entitlements%rowtype;
  v_same member_entitlements%rowtype;
  v_user uuid := p_user_id;
  v_expires timestamptz;
begin
  if p_original_transaction_id is null or p_transaction_id is null or p_product_id is null
     or p_entitlement is null or p_entitlement not in ('video', 'miroir')
     or p_period_started_at is null or p_expires_at is null or p_expires_at <= p_period_started_at
     or p_environment is null or p_signed_at is null then
    raise exception 'subscription_apply : paramètres invalides';
  end if;
  perform pg_advisory_xact_lock(hashtext('subscription:' || p_original_transaction_id));
  select * into v_row from member_entitlements m where m.original_transaction_id = p_original_transaction_id for update;
  if found then
    if v_user is not null and v_row.user_id <> v_user then
      return 'other_member';
    end if;
    v_user := v_row.user_id;
    if v_row.signed_at > p_signed_at then
      return 'stale';
    end if;
  elsif v_user is null then
    return 'unknown';
  end if;
  if not exists (select 1 from profiles p where p.id = v_user) then
    return 'unknown';
  end if;
  v_expires := least(p_expires_at, coalesce(p_revoked_at, p_expires_at));
  -- Le même membre a déjà cette formule par un autre abonnement qui dure plus : rien à changer.
  select * into v_same from member_entitlements m where m.user_id = v_user and m.entitlement = p_entitlement for update;
  if found and v_same.original_transaction_id is distinct from p_original_transaction_id
     and (v_same.expires_at is null or v_same.expires_at > v_expires) then
    return 'stale';
  end if;
  -- Passage de vidéo à miroir (ou l'inverse) : le même abonnement Apple change de formule.
  delete from member_entitlements m where m.original_transaction_id = p_original_transaction_id and m.entitlement <> p_entitlement;
  insert into member_entitlements as m (user_id, entitlement, expires_at, source, updated_at, period_started_at, original_transaction_id, transaction_id, product_id, environment, will_renew, signed_at)
    values (v_user, p_entitlement, v_expires, 'apple', clock_timestamp(), p_period_started_at, p_original_transaction_id, p_transaction_id, p_product_id, p_environment, p_will_renew, p_signed_at)
    on conflict (user_id, entitlement) do update
      set expires_at = excluded.expires_at, source = excluded.source, updated_at = excluded.updated_at,
          period_started_at = excluded.period_started_at, original_transaction_id = excluded.original_transaction_id,
          transaction_id = excluded.transaction_id, product_id = excluded.product_id, environment = excluded.environment,
          will_renew = coalesce(excluded.will_renew, m.will_renew), signed_at = excluded.signed_at;
  return 'applied';
end;
$$;

-- Au-delà de la durée promise : la consommation, les bonus et les messages d'Apple.
create or replace function formulas_purge(p_months integer default 13)
returns void
language plpgsql
set search_path = public
as $$
begin
  if p_months is null or p_months < 2 or p_months > 120 then
    raise exception 'formulas_purge : paramètres invalides';
  end if;
  delete from member_usage u where u.period_end < clock_timestamp() - make_interval(months => p_months);
  delete from purchase_bonuses b where b.granted_at < clock_timestamp() - make_interval(months => p_months);
  delete from reward_refs r where r.created_at < clock_timestamp() - make_interval(months => p_months);
  delete from apple_notifications n where n.received_at < clock_timestamp() - make_interval(months => p_months);
end;
$$;

create or replace function member_formulas_version()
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
        'member_formula', 'serpapi_quota_v3', 'tryon_remaining_v2', 'tryon_spend', 'tryon_note_usage', 'tryon_close_stale',
        'tryon_reserve_v2', 'tryon_finish', 'tryon_live_beat', 'grant_purchase_bonus', 'subscription_apply', 'formulas_purge', 'member_formulas_version')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', v_function);
    execute format('grant execute on function %s to service_role', v_function);
  end loop;
end;
$$;

notify pgrst, 'reload schema';
