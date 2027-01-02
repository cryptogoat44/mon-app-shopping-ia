-- 0063 (lot « formules », décisions du fondateur du 30 décembre 2026) : les
-- trois formules (gratuit, vidéo, miroir), leurs quotas réglables sans
-- nouvelle version de l'app, le mois glissant propre à chaque membre, les
-- bonus d'achat, l'abonnement Apple et la consommation réelle de chacun.
--
-- Retour en arrière (dans cet ordre, puis redémarrer le serveur chez Render :
-- la sonde de la migration est mémorisée tant qu'il tourne). Sont alors
-- perdus : la consommation enregistrée, les bonus d'achat et les abonnements
-- Apple (l'app et Apple les présentent de nouveau si 0063 est remise) :
--   drop function if exists member_formulas_version();
--   drop trigger if exists apple_transactions_release on profiles;
--   drop function if exists apple_transactions_release();
--   drop function if exists formulas_purge(integer);
--   drop function if exists subscription_apply(uuid, text, text, text, text, timestamptz, timestamptz, timestamptz, boolean, text, text, timestamptz, boolean);
--   drop function if exists grant_purchase_bonus(uuid, text, text, boolean, timestamptz);
--   drop function if exists tryon_live_beat(uuid, uuid, timestamptz);
--   drop function if exists tryon_finish(uuid, uuid, text, text, integer, numeric, integer, integer, numeric, numeric, text, timestamptz);
--   drop function if exists tryon_reserve_v2(uuid, uuid, text, boolean, boolean, text, integer, numeric, numeric, integer, integer, text, timestamptz);
--   drop function if exists tryon_close_stale(text, timestamptz);
--   drop function if exists tryon_unreported_seconds(tryon_events, integer);
--   drop function if exists tryon_note_usage(tryon_events, integer, numeric);
--   drop function if exists tryon_spend(text, text, integer, numeric, numeric, numeric, integer, boolean);
--   drop function if exists tryon_remaining_v2(uuid, boolean, timestamptz);
--   drop function if exists serpapi_quota_v3(integer, integer, integer, uuid, boolean, boolean, integer, uuid, timestamptz);
--   drop function if exists member_formula(uuid, boolean, timestamptz);
--   drop function if exists apple_periods(uuid);
--   drop table if exists purchase_bonuses;
--   drop table if exists reward_refs;
--   drop table if exists member_usage;
--   drop table if exists apple_notifications;
--   drop table if exists apple_transactions;
--   drop table if exists formula_settings;
-- Les colonnes ajoutées à tryon_events, tryon_profiles et tryon_usage_months
-- peuvent rester : personne d'autre ne les lit.
--
-- Ce qu'elle ajoute :
-- 1. formula_settings : une ligne par formule. LES QUOTAS SE RÈGLENT ICI, à la
--    main dans Supabase (Table Editor) : effet immédiat, aucune mise en ligne.
-- 2. apple_transactions : une ligne par période payée chez Apple. Un
--    renouvellement signé avant l'heure, un remboursement du mois passé ou un
--    second abonnement ne touchent ainsi que leur propre période. Compte
--    supprimé pendant un mois payé : l'achat reste jusqu'à la fin de ce mois,
--    sans le membre, avec ce qui en a été utilisé (apple_transactions_release).
--    member_entitlements (0053) ne change pas : les droits donnés à la main.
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
--    jour du mois s'il est plus court) ; pour un abonné, au début de la
--    période payée en cours. Rien n'est reporté.
-- 6. serpapi_quota_v3 : le plafond des recherches (0053) avec cette période.
-- 7. Essayage : trois modes (photo, vidéo, direct), réservation et décompte
--    d'après la formule ; le direct est décompté à la seconde, à l'horloge du
--    serveur. Un jeton de direct donné compte en entier dans la dépense : le
--    serveur ne voit pas ce que le fournisseur diffuse vraiment. Les essais
--    offerts (0042) restent valables. Les fonctions de 0042 ne changent pas.
-- 8. subscription_apply : un achat ou un renouvellement signé par Apple, déjà
--    vérifié par le serveur. Un abonnement n'appartient qu'à un seul membre ;
--    repris après une interruption, il suit le compte qui paie ; son compte
--    supprimé, celui qui le présente le reprend, avec ce qui reste du mois.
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
  -- Recherches par période, et par jour (jamais plus du tiers du plafond du
  -- jour de tout le service, voir serpapi_quota_v3). Vide : aucune limite du
  -- jour. Une formule payante n'a que son plafond du mois.
  searches integer not null check (searches between 0 and 100000),
  searches_per_day integer check (searches_per_day between 1 and 10000),
  -- Vrai : le compteur est affiché. Faux : plafond d'usage raisonnable, écrit dans les conditions.
  searches_shown boolean not null,
  photos integer not null check (photos between 0 and 10000),
  videos integer not null check (videos between 0 and 10000),
  live_minutes integer not null check (live_minutes between 0 and 10000),
  -- Ajoutés à la période en cours à chaque achat signalé.
  bonus_searches integer not null check (bonus_searches between 0 and 10000),
  bonus_photos integer not null check (bonus_photos between 0 and 1000),
  -- Achats récompensés au plus par période. Vide : sans limite.
  bonus_orders_max integer check (bonus_orders_max between 0 and 10000),
  updated_at timestamptz not null default now()
);
insert into formula_settings (formula, searches, searches_per_day, searches_shown, photos, videos, live_minutes, bonus_searches, bonus_photos)
values
  ('gratuit', 250, 50, true, 5, 0, 0, 100, 5),
  ('video', 500, null, false, 100, 30, 0, 100, 0),
  ('miroir', 500, null, false, 200, 50, 30, 100, 0)
on conflict (formula) do nothing;
alter table formula_settings enable row level security;
revoke all on table formula_settings from public, anon, authenticated;
grant select, insert, update, delete on table formula_settings to service_role;

-- ---- 2. Les périodes payées chez Apple ----
-- Une ligne par transaction : l'achat, puis chaque renouvellement ou
-- changement de formule. started_at peut être dans le futur (Apple encaisse un
-- renouvellement jusqu'à 24 h avant l'heure) : la période attend alors son jour.
create table if not exists apple_transactions (
  transaction_id text primary key check (transaction_id ~ '^[0-9]{1,40}$'),
  -- Le même du premier achat à la fin de l'abonnement.
  original_transaction_id text not null check (original_transaction_id ~ '^[0-9]{1,40}$'),
  -- Vide : achat gardé sans compte jusqu'à la fin de sa période, pour ne pas
  -- servir deux fois (remboursé avant qu'un membre ne le présente, ou en cours
  -- quand son compte a été supprimé).
  user_id uuid references profiles(id) on delete cascade,
  entitlement text not null check (entitlement in ('video', 'miroir')),
  product_id text not null check (char_length(product_id) between 1 and 200),
  environment text not null check (environment in ('Production', 'Sandbox')),
  started_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > started_at),
  -- Remboursé, ou retiré par Apple.
  revoked_at timestamptz,
  -- Vide : Apple ne l'a pas encore dit.
  will_renew boolean,
  -- La formule du prochain renouvellement : une autre quand le membre en a
  -- choisi une plus basse, qui attend la fin de la période.
  renews_as text check (renews_as is null or renews_as in ('video', 'miroir')),
  renewal_signed_at timestamptz,
  -- Déjà utilisé de cette période par un compte supprimé depuis : qui reprend
  -- l'abonnement a ce qui reste du mois payé.
  used_searches integer not null default 0 check (used_searches >= 0),
  used_photos integer not null default 0 check (used_photos >= 0),
  used_videos integer not null default 0 check (used_videos >= 0),
  used_live_seconds integer not null default 0 check (used_live_seconds >= 0),
  signed_at timestamptz not null,
  updated_at timestamptz not null default now()
);
create index if not exists apple_transactions_user_idx on apple_transactions (user_id);
create index if not exists apple_transactions_original_idx on apple_transactions (original_transaction_id, started_at);
alter table apple_transactions enable row level security;
revoke all on table apple_transactions from public, anon, authenticated;
grant select, insert, update, delete on table apple_transactions to service_role;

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
  -- Pour suivre les coûts, jamais pour refuser. searches : le plus haut atteint
  -- (une recherche tombée en panne ensuite y reste). search_calls : appels
  -- réservés chez le fournisseur (1 à 3 par recherche), même rendus depuis.
  searches integer not null default 0 check (searches >= 0),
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

-- Un compte supprimé : ses achats en cours restent jusqu'à la fin de leur
-- période, sans lui, avec ce qu'il en a utilisé ; tout le reste part. Sinon un
-- seul paiement donnerait un mois entier à chaque nouveau compte, et un achat
-- remboursé servirait de nouveau. Avec les droits du propriétaire (comme 0038 :
-- sinon la suppression échoue) ; une panne ici ne l'empêche jamais.
create or replace function apple_transactions_release()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update apple_transactions t
    set user_id = null,
        (used_searches, used_photos, used_videos, used_live_seconds) = (
          select t.used_searches + coalesce(sum(u.searches), 0), t.used_photos + coalesce(sum(u.photos), 0),
                 t.used_videos + coalesce(sum(u.videos), 0), t.used_live_seconds + coalesce(sum(u.live_seconds), 0)
            from member_usage u
            where u.user_id = old.id and u.period_start = t.started_at)
    where t.user_id = old.id and t.ends_at > clock_timestamp();
  return old;
exception when others then
  raise warning 'apple_transactions_release : %', sqlstate;
  return old;
end;
$$;
drop trigger if exists apple_transactions_release on profiles;
create trigger apple_transactions_release before delete on profiles
  for each row execute function apple_transactions_release();

-- ---- 5. La formule d'un membre à un instant ----
-- Les périodes payées d'un membre, avec leur vraie fin : un remboursement, ou
-- la période suivante du même abonnement (changement de formule), l'avance.
-- next_formula : ce qui suit, d'après cette période suivante si elle est déjà
-- payée, sinon d'après le renouvellement annoncé par Apple.
create or replace function apple_periods(p_user_id uuid)
returns table (entitlement text, started_at timestamptz, ends_at timestamptz, will_renew boolean, sandbox boolean, next_formula text, transaction_id text)
language sql
stable
set search_path = public
as $$
  select p.entitlement, p.started_at, p.ends_at, p.will_renew, p.sandbox, p.next_formula, p.transaction_id
    from (
      select t.transaction_id, t.entitlement, t.started_at, t.will_renew, t.environment = 'Sandbox' as sandbox,
             least(t.ends_at, t.revoked_at, lead(t.started_at) over w) as ends_at,
             coalesce(lead(t.entitlement) over w, case when t.will_renew then t.renews_as end) as next_formula
        from apple_transactions t
        where t.user_id = p_user_id
        window w as (partition by t.original_transaction_id order by t.started_at, t.signed_at)
    ) p
    where p.ends_at > p.started_at;
$$;

-- p_subscriptions : les abonnements sont-ils allumés (SUBSCRIPTIONS_ENABLED) ?
-- Coupés : tout le monde est gratuit. searches et photos : bonus compris.
-- counts_from : l'instant depuis lequel la consommation compte. C'est le début
-- de la période, sauf pour un achat d'essai d'Apple (Sandbox) : il se
-- renouvelle toutes les quelques minutes, on compte donc sur 30 jours.
-- paid : Apple fait payer ce membre en ce moment, même si la formule montrée
-- est une autre, donnée à la main ; faux : rien n'est prélevé nulle part.
-- next_formula : la formule qui suit, vide si c'est la même. used_… : déjà
-- utilisé de la période payée par un compte supprimé depuis.
create or replace function member_formula(p_user_id uuid, p_subscriptions boolean, p_at timestamptz default null)
returns table (
  formula text, period_start timestamptz, period_end timestamptz,
  searches integer, searches_per_day integer, searches_shown boolean,
  photos integer, videos integer, live_seconds integer,
  bonus_searches integer, bonus_photos integer,
  gain_searches integer, gain_photos integer, will_renew boolean, counts_from timestamptz,
  paid boolean, next_formula text,
  used_searches integer, used_photos integer, used_videos integer, used_live_seconds integer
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
  v_sandbox boolean;
  v_paid boolean := false;
  v_following text;
  v_transaction text;
  v_apple apple_transactions%rowtype;
  v_last_end timestamptz;
  v_bonus_start timestamptz;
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
    -- Le miroir d'abord ; puis une période payée avant un droit donné à la
    -- main (sans période à lui) ; puis la période la plus récente.
    select r.entitlement, r.started_at, r.ends_at, r.will_renew, r.sandbox, r.next_formula, r.transaction_id
      into v_formula, v_start, v_end, v_renew, v_sandbox, v_following, v_transaction
      from (
        select a.entitlement, a.started_at, a.ends_at, a.will_renew, a.sandbox, a.next_formula, a.transaction_id
          from apple_periods(p_user_id) a
          where a.started_at <= v_at and a.ends_at > v_at
        union all
        select e.entitlement, null, null, null, false, null, null
          from member_entitlements e
          where e.user_id = p_user_id and (e.expires_at is null or e.expires_at > v_at)
      ) r
      order by (r.entitlement = 'miroir') desc, r.started_at desc nulls last
      limit 1;
    v_paid := exists (select 1 from apple_periods(p_user_id) a where a.started_at <= v_at and a.ends_at > v_at);
    select * into v_apple from apple_transactions t where t.transaction_id = v_transaction;
  end if;

  if v_formula is null or v_start is null then
    -- Mois glissant depuis l'inscription. Aussi pour un droit donné à la main :
    -- ses quotas, avec cette période-là.
    v_first := (v_created at time zone 'Europe/Paris')::date;
    v_today := (v_at at time zone 'Europe/Paris')::date;
    v_months := greatest((extract(year from v_today)::integer - extract(year from v_first)::integer) * 12
                         + extract(month from v_today)::integer - extract(month from v_first)::integer, 0);
    if (v_first + make_interval(months => v_months))::date > v_today then
      v_months := greatest(v_months - 1, 0);
    end if;
    v_start := (v_first + make_interval(months => v_months)) at time zone 'Europe/Paris';
    v_end := (v_first + make_interval(months => v_months + 1)) at time zone 'Europe/Paris';
  end if;
  v_bonus_start := v_start;
  if v_formula is null then
    v_formula := 'gratuit';
    -- Abonnement terminé pendant ce mois : ce qu'il a permis ne compte pas
    -- contre le compte gratuit (les bonus d'achat du mois, eux, restent).
    if p_subscriptions then
      select max(r.ends_at) into v_last_end
        from (
          select a.ends_at from apple_periods(p_user_id) a where not a.sandbox
          union all
          select e.expires_at from member_entitlements e where e.user_id = p_user_id
        ) r
        where r.ends_at <= v_at;
      if v_last_end > v_start then
        v_start := v_last_end;
      end if;
    end if;
  end if;

  select * into v_settings from formula_settings f where f.formula = v_formula;
  if not found then
    raise exception 'member_formula : formule sans réglages';
  end if;
  select coalesce(sum(b.searches), 0), coalesce(sum(b.photos), 0) into v_bonus_searches, v_bonus_photos
    from purchase_bonuses b
    where b.user_id = p_user_id and b.granted_at >= v_bonus_start and b.granted_at <= v_at;

  return query select v_formula, v_start, v_end,
    v_settings.searches + v_bonus_searches, v_settings.searches_per_day, v_settings.searches_shown,
    v_settings.photos + v_bonus_photos, v_settings.videos, v_settings.live_minutes * 60,
    v_bonus_searches, v_bonus_photos,
    v_settings.bonus_searches, v_settings.bonus_photos, v_renew,
    case when v_sandbox then least(v_start, v_at - interval '30 days') else v_start end,
    v_paid, case when v_following <> v_formula then v_following end,
    coalesce(v_apple.used_searches, 0), coalesce(v_apple.used_photos, 0), coalesce(v_apple.used_videos, 0), coalesce(v_apple.used_live_seconds, 0);
end;
$$;

-- ---- 6. Le plafond des recherches, avec la période du membre ----
-- Corps de serpapi_quota_v2 (0053), avec : la période et les parts de
-- member_formula, au lieu du mois civil et de parts données par le serveur ;
-- la réserve des abonnés pour un compte gratuit ; la consommation écrite à
-- chaque place réservée. Un seul compte ne doit pas fermer la recherche à tous
-- pour la journée :
-- - une part du jour ne dépasse jamais le tiers du plafond du jour du service ;
-- - une formule payante n'a pas de part du jour (user_day_cap vide). Qui a
--   pourtant pris ce tiers à lui seul laisse la réserve aux AUTRES abonnés : il
--   s'arrête avec les comptes gratuits (refus « day »), donc seulement un jour
--   où le service est presque plein. Compté en APPELS, comme ce plafond
--   (user_day_calls) : une recherche en prend jusqu'à trois.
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
  formula text, user_month_cap integer, user_day_cap integer, user_month_shown boolean, user_month_bonus integer, period_end timestamptz,
  user_day_calls integer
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
  v_user_calls integer;
  v_stores integer;
  v_third integer;
  v_user_daily_cap integer;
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
  v_third := ceil(p_daily_cap / 3.0)::integer;
  -- least ignore un vide : un compte gratuit garde toujours cette borne.
  v_user_daily_cap := case when v_formula.formula = 'gratuit' or v_formula.searches_per_day is not null then least(v_formula.searches_per_day, v_third) end;

  select count(*) filter (where c.called_at >= v_day_start), count(*)
    into v_day, v_month
    from serpapi_calls c
    where c.called_at >= serpapi_cycle_start(p_renewal_day, v_at) and c.called_at <= v_at
      and c.released_at is null;

  -- La période peut commencer en cours de journée (un abonnement).
  select count(*) filter (where s.created_at >= v_day_start), count(*) filter (where s.created_at >= v_formula.counts_from),
         coalesce(sum(case when s.lens_from_cache then 0 else 1 end + s.shopping_calls) filter (where s.created_at >= v_day_start), 0)
    into v_user, v_user_period, v_user_calls
    from product_searches s
    where s.user_id = p_user_id
      and s.status in ('processing', 'completed', 'failed')
      and s.created_at >= least(v_day_start, v_formula.counts_from) and s.created_at <= v_at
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
  v_user_calls := v_user_calls + v_stores;
  v_user_period := v_user_period + v_formula.used_searches;
  if v_user_daily_cap is null and v_user_calls >= v_third then
    v_daily_cap := ((p_daily_cap::bigint * (100 - p_reserve_percent)) / 100)::integer;
  end if;

  v_refused := case
    when v_month >= v_monthly_cap then 'month'
    when v_user_period >= v_formula.searches then 'user_month'
    when v_user >= v_user_daily_cap then 'user'
    when v_day >= v_daily_cap then 'day'
  end;

  if v_refused is null and p_reserve then
    insert into serpapi_calls (called_at) values (v_at) returning id into v_reservation;
    v_day := v_day + 1;
    v_month := v_month + 1;
    v_user := v_user + 1;
    v_user_calls := v_user_calls + 1;
    v_user_period := v_user_period + 1;
    -- Plusieurs appels pour une même recherche : elle ne compte qu'une fois
    -- (greatest), chaque appel réservé compte (search_calls).
    insert into member_usage as u (user_id, period_start, period_end, formula, searches, search_calls, updated_at)
      values (p_user_id, v_formula.period_start, v_formula.period_end, v_formula.formula, v_user_period - v_formula.used_searches, 1, v_at)
      on conflict (user_id, period_start) do update
        set searches = greatest(u.searches, excluded.searches), search_calls = u.search_calls + 1,
            period_end = excluded.period_end, formula = excluded.formula, updated_at = excluded.updated_at;
  end if;
  return query select v_refused is null, v_refused, v_day, v_month, v_user, v_next, v_reservation, v_user_period, v_resets,
    v_formula.formula, v_formula.searches, v_user_daily_cap, v_formula.searches_shown, v_formula.bonus_searches, v_formula.period_end, v_user_calls;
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
-- Direct jamais commencé, ou dont l'app n'a pas annoncé la fin.
alter table tryon_events add column if not exists unreported boolean not null default false;
-- Première fois que la vidéo a été envoyée au membre.
alter table tryon_events add column if not exists delivered_at timestamptz;
-- Photo à prendre sur un essai offert (0042) : le quota était épuisé à la réservation.
alter table tryon_events add column if not exists offered boolean not null default false;
-- Numéro du travail chez le fournisseur (vidéo) : jamais une adresse ni une image.
alter table tryon_events add column if not exists provider_job text check (provider_job is null or char_length(provider_job) between 1 and 200);
create index if not exists tryon_events_mode_idx on tryon_events (user_id, mode, created_at);

-- Accord propre à la vidéo et au direct (un autre fournisseur que la photo).
alter table tryon_profiles add column if not exists live_consent_version text check (live_consent_version is null or char_length(live_consent_version) between 1 and 40);
alter table tryon_profiles add column if not exists live_consent_accepted_at timestamptz;
alter table tryon_profiles add column if not exists live_consent_withdrawn_at timestamptz;
-- L'âge demandé quand age_status a été rempli (TRYON_MINIMUM_AGE ; vide : 18).
-- « minor » pour 18 ans ne dit pas si le membre en a 15.
alter table tryon_profiles add column if not exists age_minimum smallint check (age_minimum is null or age_minimum in (15, 18));

-- Dépense du mois, par fournisseur : la photo d'un côté, la vidéo et le direct de l'autre.
alter table tryon_usage_months add column if not exists photo_cost_usd numeric(12, 4) not null default 0;
alter table tryon_usage_months add column if not exists live_cost_usd numeric(12, 4) not null default 0;
alter table tryon_usage_months add column if not exists videos_succeeded integer not null default 0;
alter table tryon_usage_months add column if not exists live_seconds integer not null default 0;

alter table tryon_alerts drop constraint if exists tryon_alerts_kind_check;
alter table tryon_alerts add constraint tryon_alerts_kind_check
  check (kind in ('budget_80', 'budget_100', 'low_credits', 'live_budget_80', 'live_budget_100'));

-- photos_offered : essais offerts (tryon_bonus_grants, 0042) encore valables,
-- pris une fois le quota de photos épuisé.
create or replace function tryon_remaining_v2(p_user_id uuid, p_subscriptions boolean, p_at timestamptz default null)
returns table (
  formula text, period_end timestamptz, will_renew boolean,
  photos_limit integer, photos_left integer, videos_limit integer, videos_left integer, live_limit integer, live_left integer, bonus_photos integer,
  photos_offered integer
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
  v_offered integer;
begin
  select * into v_formula from member_formula(p_user_id, p_subscriptions, v_at);
  -- quota_source vide : essai jamais décompté (refermé avant sa fin, ou vidéo
  -- que le membre n'a pas pu recevoir) ; « bonus » : essai offert.
  select count(*) filter (where e.mode = 'photo' and e.quota_source = 'free'), count(*) filter (where e.mode = 'video'), coalesce(sum(e.seconds) filter (where e.mode = 'direct'), 0)
    into v_photos, v_videos, v_seconds
    from tryon_events e
    where e.user_id = p_user_id and e.status = 'succeeded' and e.quota_source is not null
      and e.created_at >= v_formula.counts_from and e.created_at <= v_at;
  select coalesce(sum(g.remaining), 0) into v_offered from tryon_bonus_grants g
    where g.user_id = p_user_id and g.remaining > 0 and g.expires_at > v_at;
  return query select v_formula.formula, v_formula.period_end, v_formula.will_renew,
    v_formula.photos, greatest(v_formula.photos - v_photos - v_formula.used_photos, 0),
    v_formula.videos, greatest(v_formula.videos - v_videos - v_formula.used_videos, 0),
    v_formula.live_seconds, greatest(v_formula.live_seconds - v_seconds - v_formula.used_live_seconds, 0),
    v_formula.bonus_photos, v_offered;
end;
$$;

-- Ajoute une dépense au mois, et dit les alertes de budget qui apparaissent.
-- Photo : les crédits déjà comptés par 0042 ce mois-ci comptent aussi (le mois
-- où 0063 est appliquée, photo_cost_usd part de zéro).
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
    returning case when not v_photo then u.live_cost_usd
                   when p_credits > 0 then greatest(u.photo_cost_usd, u.credits_used * p_cost_usd / p_credits)
                   else u.photo_cost_usd end into v_spent;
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

-- Consommation d'un essai, dans la période où il a été réservé. p_seconds
-- vide : essai non décompté, seul son coût s'ajoute.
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

-- Les secondes à décompter pour un direct jamais commencé, ou dont la fin n'a
-- pas été annoncée à temps. Les trois premières fois de la période : ce que le
-- serveur a vu (p_seconds), une panne arrive. Ensuite : toute la durée accordée,
-- sinon une app modifiée n'aurait qu'à se taire pour ne jamais rien décompter.
create or replace function tryon_unreported_seconds(p_event tryon_events, p_seconds integer)
returns integer
language sql
stable
set search_path = public
as $$
  select case when (
      select count(*) from tryon_events e
        where e.user_id = p_event.user_id and e.mode = 'direct' and e.unreported and e.id <> p_event.id
          and e.created_at >= p_event.period_start and e.created_at < p_event.period_end
    ) >= 3 then p_event.max_seconds else least(p_seconds, p_event.max_seconds) end;
$$;

-- Referme les essais restés en cours. Photo et vidéo : échec, jamais décompté.
-- Direct : décompté jusqu'au dernier signe de vie de l'app (10 secondes de
-- marge) les trois premières fois, en entier ensuite. Vidéo et direct : le prix réservé
-- compte dans la dépense (le fournisseur a pu tout facturer).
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
    v_cost := case when v_event.mode = 'photo' then 0 else coalesce(v_event.reserved_cost_usd, 0) end;
    v_seconds := case when v_event.mode = 'direct' then
      tryon_unreported_seconds(v_event, coalesce(ceil(extract(epoch from (v_event.live_beat_at - v_event.live_started_at)))::integer + 10, 0)) end;
    if v_seconds > 0 then
      update tryon_events set status = 'succeeded', quota_source = 'free', seconds = v_seconds, unreported = true, cost_usd = v_cost, finished_at = p_at
        where id = v_event.id;
    else
      update tryon_events
        set status = 'failed', error_code = case when v_event.mode = 'direct' then 'not_started' else 'expired' end,
            seconds = v_seconds, unreported = v_event.mode = 'direct', cost_usd = v_cost, finished_at = p_at
        where id = v_event.id;
    end if;
    if v_cost > 0 then
      perform tryon_note_usage(v_event, nullif(v_seconds, 0), v_cost);
      perform tryon_spend(v_event.month, v_event.mode, 0, v_cost, null, null, coalesce(v_seconds, 0), false);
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
  v_offered integer;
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
  -- « minor » : trop jeune pour l'âge demandé, quel qu'il soit.
  if not coalesce(v_consent, false) or v_profile.age_status is not distinct from 'minor'
     or (p_require_adult and v_profile.age_status is distinct from 'adult') then
    return query select 'not_allowed'::text, null::uuid, null::integer, null::integer;
    return;
  end if;
  if exists (select 1 from tryon_events e where e.user_id = p_user_id and e.status = 'pending' and e.mode = p_mode) then
    return query select 'in_progress'::text, null::uuid, null::integer, null::integer;
    return;
  end if;

  select * into v_remaining from tryon_remaining_v2(p_user_id, p_subscriptions, v_at);
  v_left := case p_mode when 'photo' then v_remaining.photos_left when 'video' then v_remaining.videos_left else v_remaining.live_left end;
  v_offered := case when p_mode = 'photo' then v_remaining.photos_offered else 0 end;
  if v_offered = 0 and (case p_mode when 'photo' then v_remaining.photos_limit when 'video' then v_remaining.videos_limit else v_remaining.live_limit end) = 0 then
    return query select 'not_included'::text, null::uuid, 0, null::integer;
    return;
  end if;
  if v_left + v_offered <= 0 then
    return query select 'quota_exhausted'::text, null::uuid, 0, null::integer;
    return;
  end if;
  if p_mode = 'direct' then
    v_seconds := least(p_seconds, v_left);
    -- Trois directs jamais commencés en un jour : chacun a pu coûter sa durée entière.
    if (select count(*) from tryon_events e where e.user_id = p_user_id and e.mode = 'direct' and e.unreported
          and e.live_started_at is null and e.created_at > v_at - interval '24 hours') >= 3 then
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
  -- Photo : un essai vaut un crédit (voir tryon_spend).
  select coalesce((select case when p_mode = 'photo' then greatest(u.photo_cost_usd, u.credits_used * p_price_usd) else u.live_cost_usd end
                     from tryon_usage_months u where u.month = v_month), 0) into v_spent;
  if v_spent + v_pending_cost + v_cost > p_budget_usd then
    return query select 'budget_reached'::text, null::uuid, v_left, null::integer;
    return;
  end if;

  select * into v_formula from member_formula(p_user_id, p_subscriptions, v_at);
  insert into tryon_events (user_id, item_id, status, month, created_at, mode, formula, period_start, period_end, max_seconds, reserved_cost_usd, hold_until, offered)
    values (p_user_id, p_item_id, 'pending', v_month, v_at, p_mode, v_formula.formula, v_formula.period_start, v_formula.period_end, v_seconds, v_cost, v_at + make_interval(secs => p_hold_seconds), v_left <= 0)
    returning id into v_event;
  return query select 'reserved'::text, v_event, case when p_mode = 'direct' then v_left else greatest(v_left - 1, 0) end, v_seconds;
end;
$$;

-- Fin d'un essai. Réussi : décompté du quota, ou d'un essai offert (sauf s'il
-- avait été refermé entre-temps). Échoué : jamais décompté ; ce que le
-- fournisseur a pu facturer compte dans la dépense. Direct : la durée vient de
-- l'horloge du serveur (p_seconds est ignoré) ; le jeton donné vaut son prix
-- entier dans la dépense, même si l'app annonce une fin plus tôt. Un direct
-- jamais commencé n'est un simple échec que si le jeton n'a pas été donné
-- (p_outcome « failed ») ; sinon, voir tryon_unreported_seconds.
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
  v_unreported boolean := false;
  v_grant uuid;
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
    if v_event.live_started_at is null and p_outcome = 'failed' then
      v_seconds := 0;
    else
      v_cost := v_event.reserved_cost_usd;
      if v_event.live_started_at is null then
        v_unreported := true;
        v_seconds := tryon_unreported_seconds(v_event, 0);
      else
        -- Un direct commencé est toujours décompté, même s'il finit par une panne.
        v_seconds := least(v_event.max_seconds, greatest(ceil(extract(epoch from (v_at - v_event.live_started_at)))::integer, 1));
        -- Fin arrivée bien après le dernier signe de vie (envoyé toutes les
        -- 5 secondes) : l'app était coupée, le miroir éteint. Compté jusque-là.
        if v_event.live_beat_at < v_at - interval '30 seconds' then
          v_unreported := true;
          v_seconds := least(v_seconds, tryon_unreported_seconds(v_event, ceil(extract(epoch from (v_event.live_beat_at - v_event.live_started_at)))::integer + 10));
        end if;
      end if;
      v_counted := v_seconds > 0;
      v_outcome := case when v_counted then 'succeeded' else 'failed' end;
      v_code := 'not_started';
    end if;
  elsif v_counted and v_event.offered then
    -- L'essai offert qui expire le plus tôt, comme en 0042. Plus aucun
    -- (expiré entre-temps) : jamais décompté au-delà du quota.
    select g.id into v_grant from tryon_bonus_grants g
      where g.user_id = p_user_id and g.remaining > 0 and g.expires_at > v_event.created_at
      order by g.expires_at, g.created_at, g.id
      limit 1
      for update;
    update tryon_bonus_grants g set remaining = g.remaining - 1 where g.id = v_grant;
    v_counted := v_grant is not null;
  end if;
  -- Refermé entre-temps : son prix a déjà été compté (tryon_close_stale).
  v_cost := greatest(v_cost - coalesce(v_event.cost_usd, 0), 0);

  update tryon_events e
    set status = v_outcome, error_code = case when v_outcome = 'failed' then v_code end,
        credits_used = case when v_outcome = 'succeeded' then p_credits else 0 end,
        quota_source = case when v_grant is not null then 'bonus' when v_counted then 'free' end, bonus_grant_id = v_grant,
        seconds = case when v_event.mode = 'photo' then null else v_seconds end, unreported = v_unreported,
        cost_usd = coalesce(e.cost_usd, 0) + v_cost, duration_ms = p_duration_ms, finished_at = v_at
    where e.id = p_event_id;
  if v_counted or v_cost > 0 then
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
-- sont ceux de la formule du membre au moment de l'achat (gratuit quand les
-- abonnements sont coupés). Au-delà de bonus_orders_max achats récompensés dans
-- la période, la commande est notée, sans rien ajouter.
create or replace function grant_purchase_bonus(p_user_id uuid, p_network text, p_order_ref text, p_subscriptions boolean, p_at timestamptz default null)
returns table (granted boolean, searches integer, photos integer)
language plpgsql
set search_path = public
as $$
#variable_conflict use_column
declare
  v_at timestamptz := coalesce(p_at, clock_timestamp());
  v_formula record;
  v_max integer;
  v_full boolean;
  v_id uuid;
begin
  if p_user_id is null or p_network is null or p_order_ref is null or p_subscriptions is null then
    raise exception 'grant_purchase_bonus : paramètres invalides';
  end if;
  select * into v_formula from member_formula(p_user_id, p_subscriptions, v_at);
  select f.bonus_orders_max into v_max from formula_settings f where f.formula = v_formula.formula;
  v_full := v_max is not null and v_max <= (
    select count(*) from purchase_bonuses b
      where b.user_id = p_user_id and b.granted_at >= v_formula.period_start and (b.searches > 0 or b.photos > 0));
  insert into purchase_bonuses as b (user_id, network, order_ref, searches, photos, granted_at)
    values (p_user_id, p_network, p_order_ref, case when v_full then 0 else v_formula.gain_searches end, case when v_full then 0 else v_formula.gain_photos end, v_at)
    on conflict (network, order_ref) do nothing
    returning b.id, b.searches, b.photos into v_id, searches, photos;
  return query select v_id is not null, coalesce(searches, 0), coalesce(photos, 0);
end;
$$;

-- Un achat signé par Apple, vérifié par le serveur : écrit la période de CETTE
-- transaction, jamais celle d'une autre. p_user_id vide : message d'Apple (le
-- membre est celui qui a déjà cet abonnement). p_will_renew vide : l'achat
-- seul, présenté par l'app ; seuls les messages d'Apple disent le
-- renouvellement, le délai de grâce et un remboursement annulé. p_renews_as :
-- la formule du prochain renouvellement, dite avec p_will_renew. Un compte
-- supprimé depuis (p_user_id introuvable) vaut un message sans compte.
-- p_from_deleted : l'achat a été payé par un AUTRE compte, supprimé depuis. Réponses :
-- applied ; stale (on sait déjà plus récent de cette transaction) ;
-- other_member (abonnement lié à un autre compte ; après une vraie
-- interruption, il suit le compte qui paie) ; unknown (personne ne l'a encore
-- présenté ; un achat déjà remboursé est alors noté, sans membre, et celui
-- gardé d'un compte supprimé reste à jour).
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
  p_renews_as text,
  p_environment text,
  p_signed_at timestamptz,
  p_from_deleted boolean default false
)
returns text
language plpgsql
set search_path = public
as $$
declare
  v_row apple_transactions%rowtype;
  v_user uuid := p_user_id;
  v_owner uuid;
  v_last_end timestamptz;
  v_started timestamptz := p_period_started_at;
begin
  if p_original_transaction_id is null or p_transaction_id is null or p_product_id is null
     or p_entitlement is null or p_entitlement not in ('video', 'miroir')
     or (p_renews_as is not null and p_renews_as not in ('video', 'miroir'))
     or p_period_started_at is null or p_expires_at is null or p_expires_at <= p_period_started_at
     or p_environment is null or p_signed_at is null then
    raise exception 'subscription_apply : paramètres invalides';
  end if;
  -- L'heure d'Apple et celle de la base diffèrent parfois de quelques minutes :
  -- une période déjà commencée quand Apple l'a signée commence tout de suite.
  -- Un renouvellement signé avant l'heure (jusqu'à 24 h) attend, lui, son jour.
  if p_signed_at >= p_period_started_at and p_period_started_at <= clock_timestamp() + interval '5 minutes' then
    v_started := least(p_period_started_at, clock_timestamp());
  end if;
  if not exists (select 1 from profiles p where p.id = v_user) then
    v_user := null;
  end if;
  perform pg_advisory_xact_lock(hashtext('subscription:' || p_original_transaction_id));
  select * into v_row from apple_transactions t where t.transaction_id = p_transaction_id for update;
  v_owner := v_row.user_id;
  if v_owner is null then
    -- Une période nouvelle : au membre de la dernière période connue, tant que
    -- l'abonnement ne s'est pas arrêté. Payée par un compte supprimé, elle reste
    -- à qui l'a repris, même après un arrêt : jamais entre deux comptes vivants.
    select t.user_id into v_owner from apple_transactions t
      where t.original_transaction_id = p_original_transaction_id and t.user_id is not null
      order by t.started_at desc limit 1;
    select max(least(t.ends_at, t.revoked_at)) into v_last_end from apple_transactions t
      where t.original_transaction_id = p_original_transaction_id and t.user_id is not null;
    if v_user is not null and not p_from_deleted and p_period_started_at > v_last_end then
      v_owner := null;
    end if;
  end if;
  if v_owner <> v_user then
    return 'other_member';
  end if;
  v_user := coalesce(v_owner, v_user);
  -- Gardé sans compte : tout ce qui reste de cet abonnement passe à qui le
  -- reprend, même si l'iPhone présente une copie plus ancienne que la nôtre.
  if v_user is not null then
    update apple_transactions t set user_id = v_user where t.original_transaction_id = p_original_transaction_id and t.user_id is null;
  end if;

  if v_row.signed_at > p_signed_at then
    -- Le renouvellement est signé à part : il peut nous apprendre quelque chose.
    if p_will_renew is not null and (v_row.renewal_signed_at is null or v_row.renewal_signed_at <= p_signed_at) then
      update apple_transactions t
        set will_renew = p_will_renew, renews_as = p_renews_as, renewal_signed_at = p_signed_at, ends_at = greatest(t.ends_at, p_expires_at), updated_at = clock_timestamp()
        where t.transaction_id = p_transaction_id;
    end if;
    return 'stale';
  end if;
  if v_user is null and p_revoked_at is null and v_row.transaction_id is null then
    return 'unknown';
  end if;
  insert into apple_transactions as m (transaction_id, original_transaction_id, user_id, entitlement, product_id, environment, started_at, ends_at, revoked_at, will_renew, renews_as, renewal_signed_at, signed_at, updated_at)
    values (p_transaction_id, p_original_transaction_id, v_user, p_entitlement, p_product_id, p_environment, v_started, p_expires_at, p_revoked_at,
            p_will_renew, p_renews_as, case when p_will_renew is not null then p_signed_at end, p_signed_at, clock_timestamp())
    on conflict (transaction_id) do update
      set user_id = excluded.user_id, entitlement = excluded.entitlement, product_id = excluded.product_id, environment = excluded.environment,
          -- Le premier début écrit reste : la consommation de la période y est rangée.
          started_at = least(m.started_at, excluded.started_at),
          ends_at = case when p_will_renew is null then greatest(m.ends_at, excluded.ends_at) else excluded.ends_at end,
          revoked_at = case when p_will_renew is null then coalesce(excluded.revoked_at, m.revoked_at) else excluded.revoked_at end,
          will_renew = coalesce(excluded.will_renew, m.will_renew),
          renews_as = case when p_will_renew is null then m.renews_as else excluded.renews_as end, renewal_signed_at = coalesce(excluded.renewal_signed_at, m.renewal_signed_at),
          signed_at = excluded.signed_at, updated_at = excluded.updated_at;
  return case when v_user is null then 'unknown' else 'applied' end;
end;
$$;

-- Au-delà de la durée promise : la consommation, les bonus, les périodes
-- payées et les messages d'Apple. Un achat gardé sans compte : dès la fin de sa
-- période, il ne peut plus servir.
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
  delete from apple_transactions t where t.ends_at < clock_timestamp() - make_interval(months => p_months) or (t.user_id is null and t.ends_at < clock_timestamp());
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
        'apple_transactions_release', 'apple_periods', 'member_formula', 'serpapi_quota_v3', 'tryon_remaining_v2', 'tryon_spend', 'tryon_note_usage', 'tryon_unreported_seconds', 'tryon_close_stale',
        'tryon_reserve_v2', 'tryon_finish', 'tryon_live_beat', 'grant_purchase_bonus', 'subscription_apply', 'formulas_purge', 'member_formulas_version')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', v_function);
    execute format('grant execute on function %s to service_role', v_function);
  end loop;
end;
$$;

notify pgrst, 'reload schema';
