-- Mise en production groupée 4 (build 17, décembre 2026) : tout ce que le
-- build 17 attend de la base, en un seul passage. À coller EN ENTIER dans
-- l'éditeur SQL de Supabase, projet spotto-prod (adresse contenant
-- selhqdqfrflsqivgxypf), puis « Run ». Ensuite, coller
-- prod-4-build-17-verification.sql : 13 lignes, toutes avec
-- tout_est_bon = true.
--
-- AUCUNE SAUVEGARDE : la base de production n'en a aucune (offre gratuite
-- de Supabase, rien dans Database → Backups ; voir RESTAURATION.md). Faites
-- D'ABORD la copie de sauvegarde de spotto-prod, et ne collez ce fichier
-- qu'une fois cette copie faite.
--
-- AVANT, dans cet ordre :
--   1. ce fichier est déjà passé sur spotto-dev-2, avec sa vérification ;
--   2. le serveur (spotto-api) ET le site du build 17 sont en ligne : 0077 et
--      0074 le demandent (un serveur plus ancien ne sait pas lire ce qu'elles
--      permettent d'écrire). Le serveur marche sans ce fichier, aussi
--      longtemps qu'il le faut ;
--   3. le build 17 est sur les iPhone des testeurs : avant lui, l'app parle
--      encore d'un « mois civil » ;
--   4. chez Render, SERPAPI_DAILY_CAP et SERPAPI_MONTHLY_CAP sont relevés, au
--      niveau de l'offre SerpApi payée (0063 fait passer un compte gratuit à
--      250 recherches par mois) ;
--   5. la politique de confidentialité du build 17 est celle qui est en ligne
--      (images retirées gardées 30 jours, pays connu, demandes de retrait).
-- Rien à redémarrer ensuite : le serveur voit la base changée en 5 minutes au
-- plus. Tous les interrupteurs restent comme ils sont : ce fichier n'allume ni
-- l'essayage, ni les abonnements, ni l'affiliation, ni les statistiques, ni le
-- site d'administration.
--
-- CE QUI CHANGE TOUT DE SUITE POUR LES MEMBRES :
--   - un compte gratuit passe à 250 recherches, 50 par jour au plus, sur un mois
--     qui commence le jour de son inscription (0063) ;
--   - les photos des membres reçoivent des adresses qui expirent (0074) ;
--   - les photos des contenus déjà masqués quittent leur adresse publique
--     (0069).
--
-- Contenu, dans cet ordre (chaque fichier est recopié tel quel depuis
-- supabase/migrations/, sans aucun changement ; le test
-- tests/migrationsProductionGroupees.test.ts le vérifie) :
--   0062 — accord pour les liens affiliés ;
--   0063 — les trois formules, leurs quotas, l'abonnement Apple ;
--   0064 — « Avis » : l'image d'un essai envoyée à un ami ;
--   0066 — statistiques d'usage, pour les seuls membres d'accord ;
--   0067 — « Avis dans le Fil » : publier un essai, y répondre ;
--   0068 — l'achat signalé par une boutique partenaire ;
--   0069 — « Quarantaine » : les photos retirées, à l'abri 30 jours ;
--   0070 — site d'administration, étape 1 ;
--   0071 — « Achat signalé », puis « Achat vérifié » ;
--   0073 — dernier pays connu, demandes de retrait ;
--   0074 — photos vraiment privées, accords datés, baisse de quota annoncée ;
--   0076 — « Pièces qui plaisent » : sa propre case, 50 membres au moins ;
--   0077 — un motif à chaque page de look arrêtée.
-- 0061 (le petit « + » des réactions) n'en fait pas partie : elle va avec le
-- build 16. 0065, 0072 et 0075 n'existent pas.
-- Rien de ce qui existe n'est supprimé, et aucune donnée d'un membre n'est
-- effacée ni changée (0074 écrit seulement, à côté de chaque accord déjà
-- enregistré, s'il a été donné, refusé ou retiré) : des tables et des colonnes neuves, des fonctions neuves, une fonction élargie
-- (moderation_auto_hide), deux listes de valeurs élargies (tryon_alerts et
-- moderation_actions), et le droit de modifier un accord déjà donné, retiré
-- au serveur (consents : il ne s'en sert pas).
--
-- Tout ou rien : l'éditeur l'exécute en une seule transaction. S'il s'est
-- arrêté sur une erreur, rien n'a changé : copier le message à Claude ; on
-- peut ensuite le relancer tel quel.
-- Rejouable : relancer ce fichier EN ENTIER ne change rien (seul le nombre de
-- recherches des formules payantes redeviendrait visible, si vous l'aviez
-- caché à la main dans formula_settings). Ne relancez jamais
-- 0063, 0066 ou 0068 SEULES après coup : elles remettraient d'anciennes
-- fonctions, que 0074, 0076 et 0071 remplacent plus bas.
-- « destructive operation » : Supabase l'affichera, c'est attendu : ce fichier
-- contient des « drop … if exists » de contraintes, de déclencheurs et de
-- fonctions recréés aussitôt, et des « delete » écrits DANS les fonctions de
-- ménage, qui ne s'exécutent pas maintenant. Vous pouvez confirmer (« Run
-- this query »).
-- APRÈS, un jour plus tard au moins : fermer les espaces de photos avec
-- scripts/fermer-photos.ts (essai à blanc, puis --fermer --production).
-- Vérification : prod-4-build-17-verification.sql (lecture seule).
-- Retour en arrière : voir l'en-tête de chaque migration, dans l'ordre inverse
-- (0077, puis 0076… jusqu'à 0063 ; 0062 ne se retire pas). ⚠️ Pas de retour à un
-- serveur plus ancien une fois les espaces de photos fermés, ni tant que
-- l'espace « quarantaine » n'est pas vide.

-- ========================================================================
-- 0062_consent_affiliation.sql
-- ========================================================================

-- Affiliation (30 décembre 2026) : consentement « compter un achat fait par un
-- Lien affilié ». Le réseau de la boutique dépose un témoin dans le navigateur
-- pour rattacher l'achat à Spotto : le membre l'accepte ou le refuse, et peut
-- changer d'avis dans Réglages. Facultatif, comme « statistiques » : chaque
-- choix est un nouvel événement daté et versionné.
--
-- Une valeur de plus dans la liste des consentements, rien d'autre : aucune
-- donnée existante lue, modifiée ni supprimée. Rejouable sans risque.
-- Sans elle, l'app ne pose aucune question et tous les liens restent directs.
-- ⚠️ Une valeur ajoutée à une liste ne se retire pas : sans effet tant que
-- personne n'a répondu.
alter type consent_type add value if not exists 'affiliate_links';

-- ========================================================================
-- 0063_formules.sql
-- ========================================================================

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

-- ========================================================================
-- 0064_avis_essayage.sql
-- ========================================================================

-- 0064 (« Avis », 30 décembre 2026, décision du fondateur : « pour les avis je
-- veux que ce soit opérationnel dès maintenant ») : envoyer l'image d'un essai
-- à un ami Spotto, dans la conversation, avec les pièces essayées.
--
-- Retour en arrière (après avoir remis un serveur qui ne connaît pas 0064) :
--   drop table if exists tryon_shares;
--   alter table tryon_events drop constraint if exists tryon_events_result_sha256_check;
--   drop index if exists tryon_events_result_idx;
--   alter table tryon_events drop column if exists result_sha256;
-- Les messages restent, avec la première pièce essayée en carte ; les images
-- envoyées ne sont plus montrées. ATTENTION : leurs fichiers, dans le dossier
-- « essais-envoyes » du stockage privé « screenshots », ne sont alors plus
-- effacés par personne : videz ce dossier dans Supabase (Storage).
--
-- Ce qu'elle ajoute :
-- 1. tryon_events.result_sha256 : l'empreinte (SHA-256) de l'image rendue au
--    membre par un essai réussi. Une empreinte ne permet pas de retrouver
--    l'image ; elle permet de reconnaître la même image, à l'octet près,
--    quand le membre l'envoie. Le serveur n'accepte dans un message QUE
--    l'image exacte d'un essai réussi de ce membre dans les dernières
--    24 heures : aucune photo libre n'entre dans la messagerie par là.
--    Vidée au passage des purges, une fois ces 24 heures passées.
-- 2. tryon_shares : une image d'essai envoyée dans un message. Une ligne par
--    message (elle part avec lui), l'expéditeur et la personne qui reçoit
--    (elle part avec le compte de l'un ou de l'autre), le nom du fichier dans
--    le stockage PRIVÉ (jamais une adresse), ses dimensions, les pièces
--    essayées, et l'expiration : 30 jours au plus. L'image elle-même n'est
--    jamais dans la base.
--    `pieces` : une à cinq pièces, dans l'ordre (l'essayage photo en envoie
--    une ; le miroir en enverra plusieurs), écrites comme la carte d'une
--    envie dans un message, avec le lien DIRECT de la boutique (jamais un
--    lien affilié). La première est aussi la carte du message (colonnes
--    wish_* de 0032) : une app plus ancienne la montre comme avant, et la
--    page « Pièces échangées », les aperçus et l'export ne changent pas.
--    C'est pourquoi la règle messages_content_check de 0044 n'est pas
--    touchée : un message qui porte un essai porte toujours une pièce.
--
-- Facultative pour le serveur : sans elle, l'app ne propose que le partage de
-- l'iPhone (sonde du schéma, lib/tryon/shares.ts). Rien n'apparaît non plus
-- tant que l'essayage est éteint. À appliquer APRÈS 0042 et 0044 (vérifié
-- ci-dessous) ; elle ne dépend pas de 0063. D'abord sur spotto-dev-2
-- (migrer-dev), puis sur spotto-prod. Rejouable sans effet (if not exists) ;
-- ne supprime ni ne modifie aucune donnée existante.
-- Aucune règle d'accès public : seul le serveur, avec sa clé secrète, lit et
-- écrit cette table (RLS active, aucune politique). Aucun déclencheur : la
-- suppression d'un compte ne fait que des suppressions en cascade.

do $$
begin
  if to_regclass('public.tryon_events') is null then
    raise exception '0064 demande la migration 0042 (essayage virtuel) : appliquez-la d''abord.';
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'messages' and column_name = 'deleted_at'
  ) then
    raise exception '0064 demande la migration 0044 (messages, plus de confort) : appliquez-la d''abord.';
  end if;
end;
$$;

-- ---- L'empreinte de l'image d'un essai réussi ----
alter table tryon_events add column if not exists result_sha256 text;
alter table tryon_events drop constraint if exists tryon_events_result_sha256_check;
alter table tryon_events add constraint tryon_events_result_sha256_check
  check (result_sha256 is null or result_sha256 ~ '^[0-9a-f]{64}$');
-- Retrouver l'essai d'une image, et vider les empreintes passées.
create index if not exists tryon_events_result_idx on tryon_events (user_id, result_sha256) where result_sha256 is not null;

-- ---- Les images d'essai envoyées dans un message ----
create table if not exists tryon_shares (
  message_id uuid primary key references messages(id) on delete cascade,
  sender_id uuid not null references profiles(id) on delete cascade,
  recipient_id uuid not null references profiles(id) on delete cascade,
  image_path text not null unique check (image_path ~ '^essais-envoyes/[0-9a-f-]{36}\.jpg$'),
  image_width integer not null check (image_width between 1 and 10000),
  image_height integer not null check (image_height between 1 and 10000),
  pieces jsonb not null check (
    case when jsonb_typeof(pieces) = 'array' then jsonb_array_length(pieces) between 1 and 5 else false end
    and octet_length(pieces::text) <= 40000
  ),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '30 days'),
  check (sender_id <> recipient_id),
  check (expires_at > created_at and expires_at <= created_at + interval '30 days')
);
-- Suppression d'un compte (ses envois, et ce qu'il a reçu), export des données.
create index if not exists tryon_shares_sender_idx on tryon_shares (sender_id);
create index if not exists tryon_shares_recipient_idx on tryon_shares (recipient_id);
alter table tryon_shares enable row level security;
revoke all on table tryon_shares from public, anon, authenticated;
grant select, insert, update, delete on table tryon_shares to service_role;

notify pgrst, 'reload schema';

-- ========================================================================
-- 0066_statistiques_usage.sql
-- ========================================================================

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

-- ========================================================================
-- 0067_avis_fil.sql
-- ========================================================================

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

-- ========================================================================
-- 0068_achats_signales.sql
-- ========================================================================

-- 0068 (« L'achat s'ajoute tout seul », 30 décembre 2026, demande du
-- fondateur : « je veux que la pièce s'ajoute aux achats toute seule, dès que
-- le paiement est passé ») : quand une boutique partenaire signale un achat,
-- Spotto le relie à la pièce ouverte. C'est la seule preuve d'un vrai achat.
--
-- Retour en arrière (après avoir remis un serveur qui ne connaît pas 0068) :
--   drop function if exists reported_purchases_version();
--   drop function if exists purchase_withdraw(text, text[]);
--   drop function if exists purchase_answer(uuid, uuid, boolean, text, text, vault_category);
--   drop function if exists purchase_report(uuid, text, text, uuid, boolean, boolean);
--   drop function if exists reported_purchases_purge(integer);
--   drop table if exists reported_purchases;
-- Les pièces ajoutées restent dans Mes achats, avec leur mention.
--
-- Ce qu'elle ajoute :
-- 1. reported_purchases : un achat signalé, une ligne. Ni la boutique, ni le
--    numéro de la commande (une empreinte), ni le montant. `state` :
--    ready (c'est bien cette pièce : l'app l'ajoute à sa prochaine ouverture),
--    to_confirm (le montant ne correspond pas : l'app demande d'abord),
--    added (dans Mes achats), dismissed (« Non »), returned (refusé, annulé
--    ou retourné ensuite). `proves` : l'achat prouve celui de la pièce, donc
--    « Achat vérifié ». Effacée avec le compte ; gardée 13 mois.
-- 2. Quatre fonctions, pour le serveur seul :
--    purchase_report : note l'achat. Une pièce déjà dans Mes achats reçoit
--      « Achat vérifié » tout de suite ; sinon, RIEN n'est ajouté ici : une
--      pièce de Mes achats peut être visible des amis (un cadeau…), elle
--      n'entre donc que quand le membre ouvre l'app et le voit ;
--    purchase_answer : l'ajoute (une seule fois, même demandé deux fois) ou
--      l'écarte ;
--    purchase_withdraw : l'achat n'a pas tenu, « Achat vérifié » s'en va, la
--      pièce reste ;
--    reported_purchases_purge : le ménage.
--
-- Facultative pour le serveur : sans elle, rien ne s'ajoute tout seul (sonde du
-- schéma, lib/affiliation/purchases.ts). À appliquer APRÈS 0063 (vérifié
-- ci-dessous). D'abord sur spotto-dev-2 (migrer-dev), puis sur spotto-prod.
-- Rejouable sans effet ; ne supprime ni ne modifie aucune donnée existante.
-- Aucune règle d'accès public : seul le serveur lit et écrit (RLS active,
-- aucune politique).

do $$
begin
  if to_regclass('public.reward_refs') is null then
    raise exception '0068 demande la migration 0063 (formules et récompenses) : appliquez-la d''abord.';
  end if;
end;
$$;

create table if not exists reported_purchases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  network text not null check (network ~ '^[a-z][a-z0-9_]{0,39}$'),
  order_ref text not null check (order_ref ~ '^[a-f0-9]{64}$'),
  -- Vides : la recherche, ou la pièce de Mes achats, a été effacée depuis.
  product_match_id uuid references product_matches(id) on delete set null,
  vault_item_id uuid references vault_items(id) on delete set null,
  proves boolean not null,
  state text not null check (state in ('ready', 'to_confirm', 'added', 'dismissed', 'returned')),
  reported_at timestamptz not null default now(),
  unique (network, order_ref)
);
create index if not exists reported_purchases_waiting_idx on reported_purchases (user_id, reported_at) where state in ('ready', 'to_confirm');
create index if not exists reported_purchases_item_idx on reported_purchases (vault_item_id) where vault_item_id is not null;
create index if not exists reported_purchases_match_idx on reported_purchases (product_match_id) where product_match_id is not null;
alter table reported_purchases enable row level security;
revoke all on table reported_purchases from public, anon, authenticated;
grant select, insert, update, delete on table reported_purchases to service_role;

-- La pièce doit venir d'une recherche de ce membre (vérifié ici aussi). Rend
-- l'état noté, ou rien : achat déjà connu, ou pièce d'un autre.
create or replace function purchase_report(p_user_id uuid, p_network text, p_order_ref text, p_match_id uuid, p_sure boolean, p_proves boolean)
returns text
language plpgsql
set search_path = public
as $$
declare
  v_item uuid;
  v_state text;
begin
  if p_user_id is null or p_match_id is null or p_sure is null or p_proves is null then
    raise exception 'purchase_report : paramètres invalides';
  end if;
  if not exists (select 1 from product_matches m join product_searches s on s.id = m.search_id where m.id = p_match_id and s.user_id = p_user_id) then
    return null;
  end if;
  select v.id into v_item from vault_items v where v.user_id = p_user_id and v.product_match_id = p_match_id order by v.created_at limit 1;
  insert into reported_purchases (user_id, network, order_ref, product_match_id, vault_item_id, proves, state)
    values (p_user_id, p_network, p_order_ref, p_match_id, v_item, p_proves, case when v_item is not null then 'added' when p_sure then 'ready' else 'to_confirm' end)
    on conflict (network, order_ref) do nothing
    returning state into v_state;
  if v_state = 'added' and p_proves then
    update vault_items set verified = true where id = v_item;
  end if;
  return v_state;
end;
$$;

-- « Oui » (ou l'ajout tout seul d'un achat sûr) range la pièce ; « Non »
-- l'écarte. Rend une ligne : la pièce, et si elle y était déjà ; rien si cet
-- achat n'attend plus de réponse. La ligne est verrouillée : deux appareils en
-- même temps n'en ajoutent qu'une.
create or replace function purchase_answer(p_user_id uuid, p_id uuid, p_yes boolean, p_title text, p_image_url text, p_category vault_category)
returns table (vault_item_id uuid, already boolean)
language plpgsql
set search_path = public
as $$
#variable_conflict use_column
declare
  v_row reported_purchases%rowtype;
  v_item uuid;
begin
  select * into v_row from reported_purchases r where r.id = p_id and r.user_id = p_user_id for update;
  if not found then return; end if;
  if v_row.state = 'added' and p_yes and v_row.vault_item_id is not null then
    return query select v_row.vault_item_id, true;
    return;
  end if;
  if v_row.state not in ('ready', 'to_confirm') then return; end if;
  if not p_yes then
    update reported_purchases set state = 'dismissed' where id = p_id;
    return;
  end if;
  if v_row.product_match_id is null then return; end if;
  select v.id into v_item from vault_items v where v.user_id = p_user_id and v.product_match_id = v_row.product_match_id order by v.created_at limit 1;
  already := v_item is not null;
  if v_item is null then
    insert into vault_items as v (user_id, product_match_id, title, image_url, category, verified)
      values (p_user_id, v_row.product_match_id, p_title, p_image_url, p_category, v_row.proves)
      returning v.id into v_item;
  elsif v_row.proves then
    update vault_items set verified = true where id = v_item;
  end if;
  update reported_purchases set state = 'added', vault_item_id = v_item where id = p_id;
  vault_item_id := v_item;
  return next;
end;
$$;

-- Refusés, annulés ou retournés : plus de « Achat vérifié », sauf si un autre
-- achat signalé le prouve encore. Rend le nombre d'achats retirés.
create or replace function purchase_withdraw(p_network text, p_order_refs text[])
returns integer
language plpgsql
set search_path = public
as $$
declare
  v_items uuid[];
  v_count integer;
begin
  with retires as (
    update reported_purchases set state = 'returned'
      where network = p_network and order_ref = any (p_order_refs) and state <> 'returned'
      returning vault_item_id
  )
  select count(*), array_agg(vault_item_id) filter (where vault_item_id is not null) into v_count, v_items from retires;
  update vault_items v set verified = false
    where v.id = any (coalesce(v_items, '{}'))
      and not exists (select 1 from reported_purchases r where r.vault_item_id = v.id and r.state = 'added' and r.proves);
  return v_count;
end;
$$;

create or replace function reported_purchases_purge(p_months integer)
returns integer
language plpgsql
set search_path = public
as $$
declare
  v_count integer;
begin
  if p_months is null or p_months < 1 then
    raise exception 'reported_purchases_purge : durée invalide';
  end if;
  delete from reported_purchases where reported_at < clock_timestamp() - make_interval(months => p_months);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- La sonde du serveur.
create or replace function reported_purchases_version()
returns integer
language sql
immutable
set search_path = public
as $$ select 1; $$;

revoke all on function reported_purchases_version() from public, anon, authenticated;
grant execute on function reported_purchases_version() to service_role;
revoke all on function purchase_report(uuid, text, text, uuid, boolean, boolean) from public, anon, authenticated;
revoke all on function purchase_answer(uuid, uuid, boolean, text, text, vault_category) from public, anon, authenticated;
revoke all on function purchase_withdraw(text, text[]) from public, anon, authenticated;
revoke all on function reported_purchases_purge(integer) from public, anon, authenticated;
grant execute on function purchase_report(uuid, text, text, uuid, boolean, boolean) to service_role;
grant execute on function purchase_answer(uuid, uuid, boolean, text, text, vault_category) to service_role;
grant execute on function purchase_withdraw(text, text[]) to service_role;
grant execute on function reported_purchases_purge(integer) to service_role;

notify pgrst, 'reload schema';

-- ========================================================================
-- 0069_quarantaine.sql
-- ========================================================================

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

-- La version de cette migration, que le serveur demande avant de s'en servir.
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

-- ========================================================================
-- 0070_site_administration.sql
-- ========================================================================

-- 0070 (« Site d'administration », étape 1, 30 décembre 2026) : la porte, le
-- journal et l'arrêt d'urgence. Le site reste éteint tant que
-- ADMIN_SITE_ENABLED n'est pas exactement "true" chez Render : appliquer cette
-- migration n'ouvre rien et ne change rien pour les membres.
--
-- Retour en arrière (après avoir éteint le site chez Render) :
--   drop function if exists admin_version();
--   drop function if exists admin_claim_daily(text, date);
--   drop function if exists admin_purge();
--   drop function if exists admin_journal_check();
--   drop function if exists admin_numbers(integer);
--   drop function if exists admin_account_check(uuid);
--   drop function if exists admin_set_absence(date);
--   drop function if exists admin_stop();
--   drop function if exists admin_close_sessions(text, boolean);
--   drop function if exists admin_open_session(text, text, uuid, text, text, boolean);
--   drop function if exists admin_code_right(bigint, boolean);
--   drop function if exists admin_attempt_undo(text);
--   drop function if exists admin_attempt_failed(text, bigint, text, text);
--   drop function if exists admin_attempt(text, boolean);
--   drop function if exists admin_enter(text, integer, integer, text, text);
--   drop function if exists admin_note(text, text, text, bigint, uuid, text, text, text, boolean, text, text, uuid, bigint);
--   drop table if exists admin_journal_targets, admin_journal, admin_sessions, admin_used_codes, admin_hits, admin_state;
--   drop function if exists admin_state_reopened();
--   drop function if exists admin_journal_guard();
-- Le journal est alors perdu : l'exporter d'abord. moderation_auto_hide peut
-- rester : le serveur lui demande 3 personnes, comme avant.
--
-- Ce qu'elle ajoute :
-- 1. admin_state : UNE ligne. Le site est-il ouvert (`site_open`), le frein
--    après cinq codes refusés, le mode absence, le dernier numéro du journal.
--    POUR ROUVRIR après un arrêt d'urgence : dans Supabase, Table Editor,
--    admin_state, remettre `site_open` à true. Le mode absence s'éteint alors
--    seul. Le serveur, lui, ne peut pas rouvrir : aucune fonction ne le fait.
-- 2. admin_sessions : une session au plus à la fois. Jamais son numéro : son
--    empreinte, et celle du laissez-passer de Cloudflare qui l'a ouverte.
-- 3. admin_journal : ajout seulement. Personne ne modifie, n'efface ni ne vide
--    ces lignes, pas même avec la clé du serveur : droits retirés, et un
--    déclencheur. La purge ne prend aucun paramètre : 12 mois, écrits dans la
--    fonction ET dans le déclencheur. Les numéros se suivent sans trou. Jamais
--    un e-mail, un pseudo, un texte ni un secret : des mots de listes fermées.
-- 4. admin_journal_targets : le membre visé par un geste, rangé à part. Il part
--    avec son compte ; la ligne du journal reste, sans lui.
-- 5. admin_hits, admin_used_codes : les limites par heure et par jour, et les
--    codes déjà servis (un code ne sert qu'une fois).
-- 6. Les fonctions, pour le serveur seul. Elles écrivent avec les droits du
--    propriétaire (security definer) : le serveur, lui, ne peut que LIRE ces
--    tables. Une faille du serveur ne peut donc pas récrire le journal.
-- 7. moderation_auto_hide accepte un seuil de 1 : c'est le mode absence (tout
--    contenu signalé se masque au premier signalement). Un seul signe change,
--    dans la version en place, quelle qu'elle soit. Le serveur demande 3, comme
--    avant, tant que le mode absence est éteint.
--
-- Facultative pour le serveur : sans elle, le site répond « Pas encore en
-- service ». D'abord sur spotto-dev-2 (migrer-dev), puis sur spotto-prod.
-- Rejouable sans effet ; ne supprime ni ne modifie aucune donnée existante.

do $$
begin
  if to_regclass('public.admins') is null then
    raise exception '0070 demande la migration 0023 (modération) : appliquez-la d''abord.';
  end if;
end;
$$;

-- ---- L'état du site : une seule ligne ----
create table if not exists admin_state (
  id boolean primary key default true check (id),
  site_open boolean not null default true,
  stopped_at timestamptz,
  attempts smallint not null default 0 check (attempts between 0 and 5),
  locked_until timestamptz,
  absence_since timestamptz,
  -- Le jour du retour ; vide avec absence_since : jusqu'à la réouverture.
  absence_until date,
  last_number bigint not null default 0,
  first_number bigint not null default 1,
  morning_on date,
  evening_on date
);
insert into admin_state (id) values (true) on conflict (id) do nothing;

create table if not exists admin_sessions (
  id bigint generated always as identity primary key,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  gate_hash text not null check (gate_hash ~ '^[0-9a-f]{64}$'),
  account_id uuid not null,
  opened_at timestamptz not null default clock_timestamp(),
  last_seen_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null,
  -- Dernier code tapé pour un geste (jamais celui de la connexion).
  code_at timestamptz,
  read_only boolean not null default false,
  device text check (device ~ '^[A-Za-z, ]{1,40}$'),
  country text check (country ~ '^[A-Z]{2}$'),
  closed_at timestamptz,
  closed_reason text check (closed_reason ~ '^[a-z_]{1,40}$')
);
-- Une seule session vivante à la fois : la base le garantit.
create unique index if not exists admin_sessions_one_open_idx on admin_sessions ((true)) where closed_at is null;

create table if not exists admin_journal (
  n bigint primary key,
  at timestamptz not null default clock_timestamp(),
  -- g : un geste ; c : une connexion.
  kind text not null check (kind in ('g', 'c')),
  action text not null check (action ~ '^[a-z_]{2,40}$'),
  outcome text not null check (outcome in ('done', 'refused', 'failed')),
  session_id bigint,
  account_id uuid,
  reason text check (reason ~ '^[a-z_]{2,40}$'),
  -- Anciennes et nouvelles valeurs d'un réglage : jamais « @ », jamais une phrase.
  old_value text check (old_value ~ '^[0-9A-Za-z_:.-]{1,40}$'),
  new_value text check (new_value ~ '^[0-9A-Za-z_:.-]{1,40}$'),
  code_asked boolean not null default false,
  device text check (device ~ '^[A-Za-z, ]{1,40}$'),
  country text check (country ~ '^[A-Z]{2}$'),
  -- Un geste noté « fait » puis raté : la seconde ligne renvoie à la première.
  about bigint
);
create index if not exists admin_journal_at_idx on admin_journal (at);

create table if not exists admin_journal_targets (
  n bigint primary key references admin_journal(n) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade
);
create index if not exists admin_journal_targets_user_id_idx on admin_journal_targets (user_id);

create table if not exists admin_hits (
  id bigint generated always as identity primary key,
  action text not null check (action ~ '^[a-z_]{2,40}$'),
  at timestamptz not null default clock_timestamp()
);
create index if not exists admin_hits_action_at_idx on admin_hits (action, at);

create table if not exists admin_used_codes (
  code_hash text primary key check (code_hash ~ '^[0-9a-f]{64}$'),
  used_at timestamptz not null default clock_timestamp()
);

-- ---- Fermées à tous ; le serveur lit, et n'écrit que par les fonctions ----
do $$
declare
  t text;
begin
  foreach t in array array['admin_state', 'admin_sessions', 'admin_journal', 'admin_journal_targets', 'admin_hits', 'admin_used_codes'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on table %I from public, anon, authenticated, service_role', t);
  end loop;
  -- 0004 donne tous les droits au serveur sur chaque nouvelle table : retirés
  -- ci-dessus, puis la lecture seule.
  grant select on table admin_state, admin_sessions, admin_journal, admin_journal_targets to service_role;
end;
$$;

-- ---- Le journal ne se corrige pas ----
create or replace function admin_journal_guard()
returns trigger
language plpgsql
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if tg_op = 'DELETE' and old.at < clock_timestamp() - interval '12 months' then
    return old;
  end if;
  raise exception 'admin_journal : ajout seulement';
end;
$$;
drop trigger if exists admin_journal_guard_rows on admin_journal;
create trigger admin_journal_guard_rows before update or delete on admin_journal for each row execute function admin_journal_guard();
drop trigger if exists admin_journal_guard_all on admin_journal;
create trigger admin_journal_guard_all before truncate on admin_journal for each statement execute function admin_journal_guard();

-- Une ligne de plus. Le numéro vient de admin_state, verrouillée : les numéros
-- se suivent, même si deux gestes arrivent ensemble ou si l'un échoue.
create or replace function admin_note(
  p_kind text, p_action text, p_outcome text, p_session bigint default null, p_account uuid default null,
  p_reason text default null, p_old text default null, p_new text default null, p_code boolean default false,
  p_device text default null, p_country text default null, p_target uuid default null, p_about bigint default null
)
returns bigint
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_n bigint;
begin
  update admin_state set last_number = last_number + 1 where id returning last_number into v_n;
  if v_n is null then
    raise exception 'admin_note : état du site introuvable';
  end if;
  insert into admin_journal (n, kind, action, outcome, session_id, account_id, reason, old_value, new_value, code_asked, device, country, about)
    values (v_n, p_kind, p_action, p_outcome, p_session, p_account, p_reason, p_old, p_new, coalesce(p_code, false), p_device, p_country, p_about);
  if p_target is not null then
    insert into admin_journal_targets (n, user_id) values (v_n, p_target);
  end if;
  return v_n;
end;
$$;

-- La case `site_open` remise à true dans Supabase : tout repart propre, et le
-- journal le dit.
create or replace function admin_state_reopened()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if new.site_open and not old.site_open then
    new.stopped_at := null;
    new.absence_since := null;
    new.absence_until := null;
    new.attempts := 0;
    new.locked_until := null;
    new.last_number := old.last_number + 1;
    insert into admin_journal (n, kind, action, outcome) values (new.last_number, 'c', 'site_rouvert', 'done');
  end if;
  return new;
end;
$$;
drop trigger if exists admin_state_reopened_trigger on admin_state;
create trigger admin_state_reopened_trigger before update on admin_state for each row execute function admin_state_reopened();

-- Ferme la session vivante, s'il y en a une. p_note : une ligne au journal même
-- si aucune n'était ouverte (« Fermer toutes mes sessions »).
create or replace function admin_close_sessions(p_reason text, p_note boolean default false)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_session admin_sessions%rowtype;
begin
  perform 1 from admin_state where id for update;
  update admin_sessions set closed_at = clock_timestamp(), closed_reason = p_reason where closed_at is null returning * into v_session;
  if v_session.id is not null or p_note then
    perform admin_note('c', 'session_fermee', 'done', v_session.id, v_session.account_id, p_reason, p_device => v_session.device, p_country => v_session.country);
  end if;
  return case when v_session.id is null then 0 else 1 end;
end;
$$;

-- ---- Un seul passage, pour les contrôles 4, 5 et 6 (annexe A.4 du plan) ----
-- Les limites, le frein, puis la session vivante et liée au laissez-passer.
-- p_token_hash vide : la route se contente de la porte. Rend toujours une ligne.
create or replace function admin_enter(p_action text, p_hour integer, p_day integer, p_token_hash text, p_gate_hash text)
returns table (
  verdict text, session_id bigint, opened_at timestamptz, expires_at timestamptz, code_fresh boolean, read_only boolean,
  locked_until timestamptz, stopped_at timestamptz, absence_since timestamptz, absence_until date
)
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
#variable_conflict use_column
declare
  v_now timestamptz := clock_timestamp();
  v_state admin_state%rowtype;
  v_session admin_sessions%rowtype;
  v_verdict text;
  v_reason text;
begin
  if p_action is null or p_hour is null or p_hour < 1 or p_day is null or p_day < 1 or p_gate_hash is null then
    raise exception 'admin_enter : paramètres invalides';
  end if;
  select * into strict v_state from admin_state where id for update;

  delete from admin_hits where at < v_now - interval '1 day';
  if (select count(*) from admin_hits h where h.action = p_action and h.at > v_now - interval '1 hour') >= p_hour
     or (select count(*) from admin_hits h where h.action = p_action) >= p_day then
    v_verdict := 'limited';
  else
    insert into admin_hits (action, at) values (p_action, v_now);
    if not v_state.site_open then
      v_verdict := 'stopped';
    elsif v_state.locked_until > v_now then
      v_verdict := 'locked';
    elsif p_token_hash is null then
      v_verdict := 'ok';
    else
      select * into v_session from admin_sessions s where s.token_hash = p_token_hash;
      if v_session.id is null then
        v_verdict := 'session_none';
      elsif v_session.closed_at is not null then
        v_verdict := 'session_closed';
      else
        v_reason := case
          when v_now >= v_session.expires_at then 'une_heure'
          when v_now >= v_session.last_seen_at + interval '15 minutes' then 'inactivite'
          when v_session.gate_hash is distinct from p_gate_hash then 'autre_laissez_passer'
        end;
        if v_reason is null then
          update admin_sessions s set last_seen_at = v_now where s.id = v_session.id;
          v_verdict := 'ok';
        else
          perform admin_close_sessions(v_reason);
          v_verdict := 'session_closed';
        end if;
      end if;
    end if;
  end if;

  return query select v_verdict,
    case when v_verdict = 'ok' then v_session.id end,
    case when v_verdict = 'ok' then v_session.opened_at end,
    case when v_verdict = 'ok' then v_session.expires_at end,
    -- Le code d'un geste vaut dix minutes ; celui de la connexion, jamais.
    v_verdict = 'ok' and coalesce(v_session.code_at > v_now - interval '10 minutes', false),
    case when v_verdict = 'ok' then v_session.read_only end,
    v_state.locked_until, v_state.stopped_at, v_state.absence_since, v_state.absence_until;
end;
$$;

-- ---- Les codes : cinq refusés, connexion et gestes ensemble, tout se ferme ----
-- L'essai est compté AVANT la vérification : mille essais lancés ensemble n'en
-- font que cinq. p_code_hash : l'empreinte du code, qui ne sert qu'une fois.
-- p_even_stopped : la page d'installation, site éteint.
create or replace function admin_attempt(p_code_hash text, p_even_stopped boolean default false)
returns text
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_state admin_state%rowtype;
begin
  select * into strict v_state from admin_state where id for update;
  if not v_state.site_open and not coalesce(p_even_stopped, false) then return 'stopped'; end if;
  if v_state.locked_until > v_now then return 'locked'; end if;
  if v_state.attempts >= 5 then
    -- Cinq essais encore sans réponse : le même frein que cinq refus.
    update admin_state set attempts = 0, locked_until = v_now + interval '30 minutes' where id;
    perform admin_close_sessions('cinq_codes');
    perform admin_note('c', 'cinq_codes_refuses', 'refused');
    return 'locked';
  end if;
  update admin_state set attempts = attempts + 1 where id;
  if p_code_hash is not null then
    delete from admin_used_codes where used_at < v_now - interval '10 minutes';
    insert into admin_used_codes (code_hash, used_at) values (p_code_hash, v_now) on conflict (code_hash) do nothing;
    if not found then return 'used'; end if;
  end if;
  return 'ok';
end;
$$;

create or replace function admin_attempt_failed(p_action text, p_session bigint, p_device text, p_country text)
returns table (left_count integer, locked boolean)
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_attempts integer;
begin
  select s.attempts into strict v_attempts from admin_state s where s.id for update;
  perform admin_note('c', 'code_refuse', 'refused', p_session, null, p_action, null, greatest(v_attempts, 1) || '_sur_5', true, p_device, p_country);
  if v_attempts >= 5 then
    update admin_state set attempts = 0, locked_until = clock_timestamp() + interval '30 minutes' where id;
    perform admin_close_sessions('cinq_codes');
    perform admin_note('c', 'cinq_codes_refuses', 'refused', p_session, null, p_action, p_device => p_device, p_country => p_country);
    return query select 0, true;
  else
    return query select 5 - v_attempts, false;
  end if;
end;
$$;

-- Supabase n'a pas répondu : rien n'a été vérifié, l'essai ne compte pas.
create or replace function admin_attempt_undo(p_code_hash text)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  update admin_state set attempts = greatest(attempts - 1, 0) where id;
  delete from admin_used_codes where code_hash = p_code_hash;
end;
$$;

-- Un code juste remet le compte à zéro. p_fresh : il vaut encore 10 minutes pour
-- les gestes sensibles de cette session (jamais pour « un code à chaque fois »).
create or replace function admin_code_right(p_session bigint, p_fresh boolean)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  update admin_state set attempts = 0 where id;
  if p_fresh then
    update admin_sessions set code_at = clock_timestamp() where id = p_session and closed_at is null;
  end if;
end;
$$;

-- ---- La session ----
-- Une heure au plus, une seule à la fois : la précédente se ferme. Rien ne
-- s'ouvre si le site vient d'être arrêté ou freiné (aucune ligne rendue).
create or replace function admin_open_session(p_token_hash text, p_gate_hash text, p_account uuid, p_device text, p_country text, p_read_only boolean)
returns table (session_id bigint, opened_at timestamptz, expires_at timestamptz, replaced boolean)
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
#variable_conflict use_column
declare
  v_state admin_state%rowtype;
  v_replaced boolean;
  v_id bigint;
  v_now timestamptz := clock_timestamp();
begin
  select * into strict v_state from admin_state where id for update;
  if not v_state.site_open or v_state.locked_until > v_now then return; end if;
  v_replaced := admin_close_sessions('nouvelle_session') > 0;
  insert into admin_sessions (token_hash, gate_hash, account_id, opened_at, last_seen_at, expires_at, device, country, read_only)
    values (p_token_hash, p_gate_hash, p_account, v_now, v_now, v_now + interval '1 hour', p_device, p_country, p_read_only)
    returning id into v_id;
  update admin_state set attempts = 0 where id;
  perform admin_note('c', 'session_ouverte', 'done', v_id, p_account, null, null, case when p_read_only then 'lecture_seule' end, true, p_device, p_country);
  return query select v_id, v_now, v_now + interval '1 hour', v_replaced;
end;
$$;

-- ---- L'arrêt d'urgence : il ne sait que fermer ----
create or replace function admin_stop()
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  update admin_state
    set site_open = false, stopped_at = coalesce(stopped_at, clock_timestamp()),
        absence_since = coalesce(absence_since, clock_timestamp()), absence_until = null
    where id;
  perform admin_close_sessions('arret_urgence');
  perform admin_note('c', 'arret_urgence', 'done');
end;
$$;

-- Le mode absence. p_until : le jour du retour (deux mois au plus) ; vide : éteint.
create or replace function admin_set_absence(p_until date)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_today date := (clock_timestamp() at time zone 'Europe/Paris')::date;
begin
  if p_until is not null and (p_until <= v_today or p_until > v_today + 62) then
    raise exception 'admin_set_absence : jour invalide';
  end if;
  update admin_state set absence_since = case when p_until is not null then clock_timestamp() end, absence_until = p_until where id;
end;
$$;

-- ---- Le compte d'administration ----
-- Est-il dans la table admins, et l'empreinte de la version chiffrée de son mot
-- de passe (la moitié d'un sha256) : elle change quand le mot de passe change,
-- et ne permet pas de le retrouver. Rien pour un compte qui n'y est pas.
create or replace function admin_account_check(p_user uuid)
returns table (registered boolean, password_mark text)
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select true, left(encode(sha256(convert_to(u.encrypted_password, 'UTF8')), 'hex'), 32)
  from public.admins a join auth.users u on u.id = a.user_id
  where a.user_id = p_user;
$$;

-- ---- Les nombres du premier écran : aucun membre, aucun contenu ----
create or replace function admin_numbers(p_renewal_day integer)
returns table (reports integer, oldest_report timestamptz, month_calls integer, day_calls integer, week_calls integer, week_days numeric, next_renewal date)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_cycle timestamptz := serpapi_cycle_start(p_renewal_day, v_now);
  -- Le rythme : sur sept jours, ou depuis le début du cycle s'il est plus court.
  v_week timestamptz := greatest(v_now - interval '7 days', v_cycle);
begin
  return query
    with waiting as (
      select r.target_type, r.target_id, min(r.created_at) as first_at from reports r where r.handled_at is null group by 1, 2
    ), calls as (
      select count(*)::integer as month_n,
             (count(*) filter (where c.called_at >= date_trunc('day', v_now at time zone 'Europe/Paris') at time zone 'Europe/Paris'))::integer as day_n,
             (count(*) filter (where c.called_at >= v_week))::integer as week_n
      from serpapi_calls c where c.called_at >= v_cycle and c.called_at <= v_now and c.released_at is null
    )
    select (select count(*)::integer from waiting), (select min(first_at) from waiting), calls.month_n, calls.day_n, calls.week_n,
           round((extract(epoch from v_now - v_week) / 86400)::numeric, 3), serpapi_next_renewal(p_renewal_day, v_now)
    from calls;
end;
$$;

-- « Journal complet » : les numéros se suivent, du premier gardé au dernier écrit.
create or replace function admin_journal_check()
returns table (complete boolean, first_n bigint, last_n bigint)
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select case when s.last_number < s.first_number then j.total = 0
              else j.total = s.last_number - s.first_number + 1 and j.lowest = s.first_number and j.highest = s.last_number end,
         s.first_number, s.last_number
  from admin_state s, (select count(*) as total, min(n) as lowest, max(n) as highest from admin_journal) j
  where s.id;
$$;

-- Douze mois, sans paramètre. Rend le nombre de lignes du journal parties.
create or replace function admin_purge()
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_count integer;
begin
  perform 1 from admin_state where id for update;
  delete from admin_journal where at < clock_timestamp() - interval '12 months';
  get diagnostics v_count = row_count;
  if v_count > 0 then
    update admin_state set first_number = coalesce((select min(n) from admin_journal), last_number + 1) where id;
  end if;
  delete from admin_sessions where closed_at < clock_timestamp() - interval '12 months';
  delete from admin_used_codes where used_at < clock_timestamp() - interval '10 minutes';
  return v_count;
end;
$$;

-- Les deux e-mails du jour : le premier qui demande l'obtient, une fois par jour.
create or replace function admin_claim_daily(p_which text, p_day date)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if p_which = 'matin' then
    update admin_state set morning_on = p_day where id and morning_on is distinct from p_day;
  elsif p_which = 'soir' then
    update admin_state set evening_on = p_day where id and evening_on is distinct from p_day;
  else
    raise exception 'admin_claim_daily : paramètre invalide';
  end if;
  return found;
end;
$$;

-- La sonde du serveur.
create or replace function admin_version()
returns integer
language sql
immutable
set search_path = pg_catalog, public, pg_temp
as $$ select 1; $$;

do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p join pg_namespace s on s.oid = p.pronamespace
    where s.nspname = 'public' and p.proname in (
      'admin_note', 'admin_close_sessions', 'admin_enter', 'admin_attempt', 'admin_attempt_failed', 'admin_attempt_undo', 'admin_code_right',
      'admin_open_session', 'admin_stop', 'admin_set_absence', 'admin_account_check', 'admin_numbers', 'admin_journal_check', 'admin_purge',
      'admin_claim_daily', 'admin_version', 'admin_journal_guard', 'admin_state_reopened')
  loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
    -- Les deux fonctions des déclencheurs ne s'appellent pas à la main.
    if f::text !~ '^(public\.)?(admin_journal_guard|admin_state_reopened)\(' then
      execute format('grant execute on function %s to service_role', f);
    end if;
  end loop;
end;
$$;

-- ---- Le mode absence : un seul signalement suffit ----
-- moderation_auto_hide refuse un seuil de 1. On change ce seul signe dans la
-- version EN PLACE (0034, ou une plus récente), sans la recopier : la recopier
-- effacerait ce qu'une autre migration y aurait changé.
do $$
declare
  v_proc regprocedure := to_regprocedure('public.moderation_auto_hide(text, uuid, integer)');
  v_code text;
begin
  if v_proc is null then
    raise notice '0070 : masquage automatique absent (0030), le mode absence ne masquera rien de plus.';
    return;
  end if;
  v_code := pg_get_functiondef(v_proc);
  if position('coalesce(p_threshold, 0) < 2' in v_code) > 0 then
    execute replace(v_code, 'coalesce(p_threshold, 0) < 2', 'coalesce(p_threshold, 0) < 1');
  elsif position('coalesce(p_threshold, 0) < 1' in v_code) = 0 then
    raise exception '0070 : moderation_auto_hide a changé de forme ; le mode absence est à revoir avant d''appliquer cette migration.';
  end if;
end;
$$;

notify pgrst, 'reload schema';

-- ========================================================================
-- 0071_achats_deux_etats.sql
-- ========================================================================

-- 0071 (« Signalé, puis accepté », 30 décembre 2026, consignes du fondateur
-- après la relecture juridique) : un achat signalé n'est pas encore un achat
-- accepté. Tant que la boutique n'a pas répondu, la pièce porte « Achat signalé
-- par la boutique » ; « Achat vérifié » n'arrive qu'à son acceptation. Et une
-- pièce ajoutée toute seule n'est vue que du membre, tant qu'il ne l'a pas
-- montrée.
--
-- Retour en arrière (après avoir remis un serveur qui ne connaît pas 0071 ;
-- sans 0071, ce serveur-ci ne note aucun achat) :
--   drop function if exists purchase_accept(text, text[]);
--   puis rejouer 0068 (elle remet ses fonctions), puis :
--   drop function if exists purchase_marks(uuid[]);
--   alter table vault_items drop column if exists friends_see;
--   alter table vault_items drop column if exists reported;
--   alter table reported_purchases drop column if exists accepted;
-- ⚠️ Sans `friends_see`, les pièces ajoutées toutes seules deviennent visibles
-- des amis : les effacer d'abord, ou garder la colonne.
--
-- Ce qu'elle ajoute :
-- 1. reported_purchases.accepted : la boutique a accepté la vente pour de bon.
-- 2. vault_items.reported : « Achat signalé par la boutique » ; jamais en même
--    temps que `verified` (« Achat vérifié »).
-- 3. vault_items.friends_see : vide, une pièce ajoutée à la main (elle suit
--    « Montrer mes achats à mes amis », comme avant) ; false, ajoutée toute
--    seule et pas encore montrée ; true, montrée par le membre (elle suit alors
--    le même réglage).
-- 4. purchase_accept, pour le serveur seul : la boutique a accepté ces ventes.
--    Un membre qui a retiré son accord n'a plus de référence (reward_refs) :
--    pour lui, rien ne change.
-- 5. purchase_marks : les deux mentions, recalculées à un seul endroit.
--
-- Facultative pour le serveur : sans elle, rien ne s'ajoute tout seul (sonde
-- reported_purchases_version = 2, lib/affiliation/purchases.ts). À appliquer
-- APRÈS 0068 (vérifié ci-dessous). D'abord sur spotto-dev-2 (migrer-dev), puis
-- sur spotto-prod. Rejouable sans effet. Elle ne touche que les pièces dont un
-- achat a déjà été signalé (aucune en production : 0068 n'y a jamais servi) :
-- pas encore accepté, « Achat vérifié » devient « signalé ».

do $$
begin
  if to_regclass('public.reported_purchases') is null then
    raise exception '0071 demande la migration 0068 (achats signalés) : appliquez-la d''abord.';
  end if;
end;
$$;

alter table reported_purchases add column if not exists accepted boolean not null default false;
alter table vault_items add column if not exists reported boolean not null default false;
alter table vault_items add column if not exists friends_see boolean;

-- « Vérifié » : un achat accepté la prouve. « Signalé » : un achat la prouve,
-- aucun n'est encore accepté. Sinon, aucune mention.
create or replace function purchase_marks(p_items uuid[])
returns void
language sql
set search_path = public
as $$
  update vault_items v set verified = m.accepted, reported = m.proved and not m.accepted
  from (
    select i.id, count(r.id) > 0 as proved, coalesce(bool_or(r.accepted), false) as accepted
    from unnest(p_items) as i(id)
    left join reported_purchases r on r.vault_item_id = i.id and r.state = 'added' and r.proves
    group by i.id
  ) m
  where v.id = m.id and (v.verified, v.reported) is distinct from (m.accepted, m.proved and not m.accepted);
$$;

-- Comme 0068, avec les deux mentions.
create or replace function purchase_report(p_user_id uuid, p_network text, p_order_ref text, p_match_id uuid, p_sure boolean, p_proves boolean)
returns text
language plpgsql
set search_path = public
as $$
declare
  v_item uuid;
  v_state text;
begin
  if p_user_id is null or p_match_id is null or p_sure is null or p_proves is null then
    raise exception 'purchase_report : paramètres invalides';
  end if;
  if not exists (select 1 from product_matches m join product_searches s on s.id = m.search_id where m.id = p_match_id and s.user_id = p_user_id) then
    return null;
  end if;
  select v.id into v_item from vault_items v where v.user_id = p_user_id and v.product_match_id = p_match_id order by v.created_at limit 1;
  insert into reported_purchases (user_id, network, order_ref, product_match_id, vault_item_id, proves, state)
    values (p_user_id, p_network, p_order_ref, p_match_id, v_item, p_proves, case when v_item is not null then 'added' when p_sure then 'ready' else 'to_confirm' end)
    on conflict (network, order_ref) do nothing
    returning state into v_state;
  if v_state = 'added' and p_proves then
    perform purchase_marks(array[v_item]);
  end if;
  return v_state;
end;
$$;

-- Comme 0068 ; la pièce ajoutée ici n'est vue que du membre (friends_see =
-- false). Déjà ajoutée à la main : elle garde ses règles.
create or replace function purchase_answer(p_user_id uuid, p_id uuid, p_yes boolean, p_title text, p_image_url text, p_category vault_category)
returns table (vault_item_id uuid, already boolean)
language plpgsql
set search_path = public
as $$
#variable_conflict use_column
declare
  v_row reported_purchases%rowtype;
  v_item uuid;
begin
  select * into v_row from reported_purchases r where r.id = p_id and r.user_id = p_user_id for update;
  if not found then return; end if;
  if v_row.state = 'added' and p_yes and v_row.vault_item_id is not null then
    return query select v_row.vault_item_id, true;
    return;
  end if;
  if v_row.state not in ('ready', 'to_confirm') then return; end if;
  if not p_yes then
    update reported_purchases set state = 'dismissed' where id = p_id;
    return;
  end if;
  if v_row.product_match_id is null then return; end if;
  select v.id into v_item from vault_items v where v.user_id = p_user_id and v.product_match_id = v_row.product_match_id order by v.created_at limit 1;
  already := v_item is not null;
  if v_item is null then
    insert into vault_items as v (user_id, product_match_id, title, image_url, category, friends_see)
      values (p_user_id, v_row.product_match_id, p_title, p_image_url, p_category, false)
      returning v.id into v_item;
  end if;
  update reported_purchases set state = 'added', vault_item_id = v_item where id = p_id;
  if v_row.proves then
    perform purchase_marks(array[v_item]);
  end if;
  vault_item_id := v_item;
  return next;
end;
$$;

-- La boutique a accepté ces ventes, même des semaines après. Rend combien ne
-- l'étaient pas encore. Refusée ou retournée avant : elle le reste.
create or replace function purchase_accept(p_network text, p_order_refs text[])
returns integer
language plpgsql
set search_path = public
as $$
declare
  v_items uuid[];
  v_count integer;
begin
  with acceptes as (
    update reported_purchases p set accepted = true
      where p.network = p_network and p.order_ref = any (p_order_refs) and not p.accepted and p.state in ('ready', 'to_confirm', 'added')
        and exists (select 1 from reward_refs f where f.user_id = p.user_id)
      returning p.vault_item_id
  )
  select count(*), array_agg(vault_item_id) filter (where vault_item_id is not null) into v_count, v_items from acceptes;
  perform purchase_marks(coalesce(v_items, '{}'));
  return v_count;
end;
$$;

-- Comme 0068 : l'achat n'a pas tenu, sa mention s'en va (sauf si un autre achat
-- la prouve), la pièce reste.
create or replace function purchase_withdraw(p_network text, p_order_refs text[])
returns integer
language plpgsql
set search_path = public
as $$
declare
  v_items uuid[];
  v_count integer;
begin
  with retires as (
    update reported_purchases set state = 'returned'
      where network = p_network and order_ref = any (p_order_refs) and state <> 'returned'
      returning vault_item_id
  )
  select count(*), array_agg(vault_item_id) filter (where vault_item_id is not null) into v_count, v_items from retires;
  perform purchase_marks(coalesce(v_items, '{}'));
  return v_count;
end;
$$;

-- Les pièces dont l'achat a été signalé avant 0071 : pas encore accepté.
do $$
begin
  perform purchase_marks(array(select distinct vault_item_id from reported_purchases where vault_item_id is not null and state = 'added' and proves));
end;
$$;

-- La sonde du serveur.
create or replace function reported_purchases_version()
returns integer
language sql
immutable
set search_path = public
as $$ select 2; $$;

revoke all on function purchase_marks(uuid[]) from public, anon, authenticated;
revoke all on function purchase_accept(text, text[]) from public, anon, authenticated;
grant execute on function purchase_marks(uuid[]) to service_role;
grant execute on function purchase_accept(text, text[]) to service_role;

notify pgrst, 'reload schema';

-- ========================================================================
-- 0073_etats_unis.sql
-- ========================================================================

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

-- ========================================================================
-- 0074_photos_privees.sql
-- ========================================================================

-- 0074 (« Photos vraiment privées », 30 décembre 2026, relecture de l'avocat) :
-- trois protections du membre.
--
-- 1. LES PHOTOS. Les espaces post-media et vault-media étaient publics : une
--    photo réservée à ses amis s'ouvrait pour qui connaissait son adresse web.
--    private_photos_version dit au serveur de donner des adresses signées qui
--    expirent (lib/photoAddresses.ts). photo_files_renamed écrit d'un coup le
--    nouveau nom de fichiers renommés quand une publication devient plus privée.
--    ⚠️ Cette migration NE FERME PAS les deux espaces : c'est le script
--    scripts/fermer-photos.ts, lancé à la main, un jour après (les écrans déjà
--    ouverts gardent leurs anciennes adresses).
-- 2. LA PREUVE DES ACCORDS. consents garde déjà une ligne par choix ; elle les
--    garde maintenant tous, au même endroit : l'essayage photo (tryon_photo) et
--    celui de la vidéo et du miroir (tryon_live) y entrent seuls, à chaque
--    accord et à chaque retrait (déclencheur sur tryon_profiles, qui ne gardait
--    que le dernier). `choice` dit le choix : granted (accord), refused (refus),
--    withdrawn (retrait d'un accord) ; la base le remplit, aussi pour les lignes
--    d'avant. Le serveur ne peut plus modifier une ligne. Tout part dans
--    « Mes données » et s'efface avec le compte.
-- 3. LES QUOTAS D'UN ABONNÉ. formula_settings se règle toujours à la main. Une
--    hausse compte tout de suite. Une baisse attend, pour qui a payé, la fin de
--    son mois : formula_settings_history garde les nombres remplacés, et
--    member_formula prend les plus hauts que ce mois payé a eus.
--    member_quota_change dit ce qui baissera au renouvellement : l'app
--    l'annonce avant. Compte gratuit, ou droit donné à la main : tout de suite.
--
-- Facultative pour le serveur : sans elle, tout se passe comme avant. À
-- appliquer APRÈS 0063 et 0069. Ne plus relancer 0063 ensuite (sinon, relancer
-- 0074 : member_formula y est récrite). D'abord sur spotto-dev-2 (migrer-dev),
-- puis sur spotto-prod. Rejouable sans effet. Aucune donnée existante n'est
-- supprimée ; la seule écriture remplit `choice`, une colonne nouvelle. Aucune
-- règle d'accès public (RLS active, aucune politique).
--
-- Retour en arrière, dans cet ordre :
-- a. ROUVRIR les deux espaces (scripts/fermer-photos.ts --rouvrir), sinon plus
--    aucune photo ne s'affiche ; puis redémarrer le serveur chez Render après b.
-- b. drop function if exists private_photos_version();
--    drop function if exists photo_files_renamed(uuid, text[], text[]);
--    drop function if exists member_quota_change(uuid, boolean, timestamptz);
--    drop trigger if exists formula_settings_kept on formula_settings;
--    drop function if exists formula_settings_kept();
--    drop trigger if exists tryon_consents_kept on tryon_profiles;
--    drop function if exists tryon_consents_kept();
--    drop function if exists tryon_consent_note(uuid, text, text, timestamptz, timestamptz);
--    drop trigger if exists consent_choice on consents;
--    drop function if exists consent_choice();
--    grant update on table consents to service_role;
--    alter table consents drop column if exists choice;
-- c. relancer 0063 (elle remet member_formula d'avant), puis :
--    drop table if exists formula_settings_history;
-- Les deux valeurs ajoutées à consent_type restent (une valeur ajoutée à une
-- liste ne se retire pas) : sans effet, comme les lignes déjà gardées.

do $$
begin
  if to_regclass('public.formula_settings') is null then
    raise exception '0074 demande la migration 0063 (formules) : appliquez-la d''abord.';
  end if;
  if to_regprocedure('public.moderation_files_version()') is null then
    raise exception '0074 demande la migration 0069 (« Quarantaine ») : appliquez-la d''abord.';
  end if;
end;
$$;

-- ---- 1. Les photos ----
-- Ces fichiers de p_user_id ont un nouveau nom : p_from[i] devient p_to[i],
-- partout où une photo de membre est écrite, en une seule fois. Rend les
-- nouvelles adresses qui servent : relancée, elle rend la même chose.
create or replace function photo_files_renamed(p_user_id uuid, p_from text[], p_to text[])
returns text[]
language plpgsql
set search_path = public
as $$
begin
  if p_user_id is null or p_from is null or p_to is null or cardinality(p_from) <> cardinality(p_to) then
    raise exception 'photo_files_renamed : paramètres invalides';
  end if;
  update posts p set media_url = n.after from unnest(p_from, p_to) n(before, after) where p.user_id = p_user_id and p.media_url = n.before;
  update posts p set media_thumb_url = n.after from unnest(p_from, p_to) n(before, after) where p.user_id = p_user_id and p.media_thumb_url = n.before;
  update post_media m set media_url = n.after from unnest(p_from, p_to) n(before, after) where m.user_id = p_user_id and m.media_url = n.before;
  update post_media m set media_thumb_url = n.after from unnest(p_from, p_to) n(before, after) where m.user_id = p_user_id and m.media_thumb_url = n.before;
  update vault_items v set image_url = n.after from unnest(p_from, p_to) n(before, after) where v.user_id = p_user_id and v.image_url = n.before;
  return array(
    select u.url from unnest(p_to) u(url)
      where exists (select 1 from posts p where p.user_id = p_user_id and (p.media_url = u.url or p.media_thumb_url = u.url))
         or exists (select 1 from post_media m where m.user_id = p_user_id and (m.media_url = u.url or m.media_thumb_url = u.url))
         or exists (select 1 from vault_items v where v.user_id = p_user_id and v.image_url = u.url)
  );
end;
$$;

-- ---- 2. La preuve des accords ----
alter type consent_type add value if not exists 'tryon_photo';
alter type consent_type add value if not exists 'tryon_live';

alter table consents add column if not exists choice text check (choice in ('granted', 'refused', 'withdrawn'));

-- Un « non » après un accord est un retrait ; sinon, un refus. La précision par
-- écrit et l'analyse des vidéos partagent un type, mais sont deux choix
-- (lib/consents.ts) : chacun se compare aux siens. À l'essayage, un « non » n'est
-- noté qu'au retrait d'un accord.
create or replace function consent_choice()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.choice := case
    when new.granted_at is not null then 'granted'
    when new.type::text in ('tryon_photo', 'tryon_live') then 'withdrawn'
    when (
      select c.granted_at is not null from consents c
        where c.user_id = new.user_id and c.type = new.type and c.created_at <= new.created_at
          and (coalesce(c.document_version, '') like 'piece-nommee-ia-%') = (coalesce(new.document_version, '') like 'piece-nommee-ia-%')
        order by c.created_at desc limit 1
    ) then 'withdrawn'
    else 'refused' end;
  return new;
end;
$$;
drop trigger if exists consent_choice on consents;
create trigger consent_choice before insert on consents for each row execute function consent_choice();

-- Les lignes d'avant, par la même règle.
update consents c set choice = case when d.granted then 'granted' when d.before then 'withdrawn' else 'refused' end
  from (
    select id, granted_at is not null as granted,
           coalesce(lag(granted_at is not null) over (
             partition by user_id, type, (coalesce(document_version, '') like 'piece-nommee-ia-%') order by created_at, id), false) as before
      from consents
  ) d
  where d.id = c.id and c.choice is null;

-- Une preuve ne se récrit pas : le serveur ajoute des lignes, il n'en change aucune.
revoke update on table consents from service_role;

-- Un accord d'essayage, puis son retrait : une ligne chacun, une seule fois.
create or replace function tryon_consent_note(p_user_id uuid, p_type text, p_version text, p_accepted timestamptz, p_withdrawn timestamptz)
returns void
language sql
set search_path = public
as $$
  insert into consents (user_id, type, granted_at, revoked_at, document_version, created_at)
  select p_user_id, p_type::consent_type, n.granted, n.revoked, p_version, n.at
    from (values (p_accepted, null::timestamptz, p_accepted), (null, p_withdrawn, p_withdrawn)) n(granted, revoked, at)
    where n.at is not null
      and not exists (select 1 from consents c where c.user_id = p_user_id and c.type = p_type::consent_type and c.created_at = n.at)
    order by n.at;
$$;

-- Le choix d'avant d'abord (il a pu être fait avant cette migration), puis le nouveau.
create or replace function tryon_consents_kept()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' then
    perform tryon_consent_note(old.user_id, 'tryon_photo', old.consent_version, old.consent_accepted_at, old.consent_withdrawn_at);
    perform tryon_consent_note(old.user_id, 'tryon_live', old.live_consent_version, old.live_consent_accepted_at, old.live_consent_withdrawn_at);
  end if;
  perform tryon_consent_note(new.user_id, 'tryon_photo', new.consent_version, new.consent_accepted_at, new.consent_withdrawn_at);
  perform tryon_consent_note(new.user_id, 'tryon_live', new.live_consent_version, new.live_consent_accepted_at, new.live_consent_withdrawn_at);
  -- La vidéo et le miroir sont deux accords dans une colonne (« texte+video+live »,
  -- lib/tryon/liveConsent.ts) : l'un retiré, l'autre garde sa date. Le retrait
  -- s'écrit donc ici, avec ce qu'il retire (« texte+video »).
  if tg_op = 'UPDATE' and new.live_consent_withdrawn_at is null and new.live_consent_accepted_at = old.live_consent_accepted_at then
    insert into consents (user_id, type, revoked_at, document_version, created_at)
    select new.user_id, 'tryon_live'::consent_type, now(), split_part(old.live_consent_version, '+', 1) || '+' || string_agg(gone.feature, '+' order by gone.n), now()
      from unnest(string_to_array(old.live_consent_version, '+')) with ordinality gone(feature, n)
      where gone.n > 1 and gone.feature <> all (string_to_array(new.live_consent_version, '+'))
      having count(*) > 0;
  end if;
  return null;
end;
$$;
drop trigger if exists tryon_consents_kept on tryon_profiles;
create trigger tryon_consents_kept
  after insert or update of consent_version, consent_accepted_at, consent_withdrawn_at, live_consent_version, live_consent_accepted_at, live_consent_withdrawn_at
  on tryon_profiles for each row execute function tryon_consents_kept();

-- ---- 3. Les quotas d'un abonné ----
-- Les nombres remplacés d'une formule : en vigueur jusqu'à replaced_at.
create table if not exists formula_settings_history (
  id bigint generated always as identity primary key,
  formula text not null references formula_settings(formula) on delete cascade,
  searches integer not null,
  searches_per_day integer,
  photos integer not null,
  videos integer not null,
  live_minutes integer not null,
  replaced_at timestamptz not null default clock_timestamp()
);
create index if not exists formula_settings_history_idx on formula_settings_history (formula, replaced_at);
alter table formula_settings_history enable row level security;
revoke all on table formula_settings_history from public, anon, authenticated;
grant select, insert, update, delete on table formula_settings_history to service_role;

create or replace function formula_settings_kept()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  insert into formula_settings_history (formula, searches, searches_per_day, photos, videos, live_minutes)
    values (old.formula, old.searches, old.searches_per_day, old.photos, old.videos, old.live_minutes);
  return null;
end;
$$;
drop trigger if exists formula_settings_kept on formula_settings;
create trigger formula_settings_kept after update on formula_settings for each row
  when ((old.searches, old.searches_per_day, old.photos, old.videos, old.live_minutes) is distinct from (new.searches, new.searches_per_day, new.photos, new.videos, new.live_minutes))
  execute function formula_settings_kept();

-- Corps de member_formula (0063), avec une seule lecture de plus (« 0074 »).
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
  -- 0074 : un mois payé garde, jusqu'à son renouvellement, les quotas les plus
  -- hauts qu'il a eus. Une hausse compte tout de suite, une baisse jamais avant.
  if v_transaction is not null then
    select greatest(v_settings.searches, max(h.searches)), greatest(v_settings.photos, max(h.photos)),
           greatest(v_settings.videos, max(h.videos)), greatest(v_settings.live_minutes, max(h.live_minutes)),
           case when v_settings.searches_per_day is null or bool_or(h.searches_per_day is null) then null
                else greatest(v_settings.searches_per_day, max(h.searches_per_day)) end
      into v_settings.searches, v_settings.photos, v_settings.videos, v_settings.live_minutes, v_settings.searches_per_day
      from formula_settings_history h
      where h.formula = v_formula and h.replaced_at > v_start;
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

-- Ce qui baissera au renouvellement du mois payé en cours : une ligne, ou aucune
-- (rien ne baisse, abonnement qui s'arrête, autre formule choisie par le membre,
-- compte gratuit, droit donné à la main). Les bonus d'achat sont à part.
create or replace function member_quota_change(p_user_id uuid, p_subscriptions boolean, p_at timestamptz default null)
returns table (starts_at timestamptz, searches integer, next_searches integer, photos integer, next_photos integer, videos integer, next_videos integer, live_minutes integer, next_live_minutes integer)
language sql
stable
set search_path = public
as $$
  select f.period_end, f.searches - f.bonus_searches, s.searches, f.photos - f.bonus_photos, s.photos, f.videos, s.videos, f.live_seconds / 60, s.live_minutes
    from member_formula(p_user_id, p_subscriptions, p_at) f
    join formula_settings s on s.formula = f.formula
    where f.will_renew is not false and f.next_formula is null
      and exists (select 1 from apple_periods(p_user_id) a where a.entitlement = f.formula and a.started_at = f.period_start)
      and (s.searches < f.searches - f.bonus_searches or s.photos < f.photos - f.bonus_photos or s.videos < f.videos or s.live_minutes * 60 < f.live_seconds);
$$;

-- La sonde du serveur : les adresses des photos se signent dès maintenant.
create or replace function private_photos_version()
returns integer
language sql
immutable
set search_path = public
as $$ select 1; $$;

-- Le serveur seul : ni les visiteurs, ni les comptes connectés.
revoke all on function photo_files_renamed(uuid, text[], text[]) from public, anon, authenticated;
revoke all on function consent_choice() from public, anon, authenticated;
revoke all on function tryon_consent_note(uuid, text, text, timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function tryon_consents_kept() from public, anon, authenticated;
revoke all on function formula_settings_kept() from public, anon, authenticated;
revoke all on function member_formula(uuid, boolean, timestamptz) from public, anon, authenticated;
revoke all on function member_quota_change(uuid, boolean, timestamptz) from public, anon, authenticated;
revoke all on function private_photos_version() from public, anon, authenticated;
grant execute on function photo_files_renamed(uuid, text[], text[]) to service_role;
grant execute on function consent_choice() to service_role;
grant execute on function tryon_consent_note(uuid, text, text, timestamptz, timestamptz) to service_role;
grant execute on function tryon_consents_kept() to service_role;
grant execute on function formula_settings_kept() to service_role;
grant execute on function member_formula(uuid, boolean, timestamptz) to service_role;
grant execute on function member_quota_change(uuid, boolean, timestamptz) to service_role;
grant execute on function private_photos_version() to service_role;

notify pgrst, 'reload schema';

-- ========================================================================
-- 0076_pieces_qui_plaisent.sql
-- ========================================================================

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

-- ========================================================================
-- 0077_page_look_arretee.sql
-- ========================================================================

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
