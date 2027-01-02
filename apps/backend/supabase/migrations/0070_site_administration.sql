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
