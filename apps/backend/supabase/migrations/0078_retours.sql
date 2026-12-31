-- 0078 (« Retours », étape 2 du site d'administration, 31 décembre 2026) : les
-- messages des membres à l'équipe, et les réponses du fondateur. Rien ne
-- s'ouvre tant que SUPPORT_FORM_ENABLED n'est pas exactement "true" chez Render,
-- avec le site d'administration : appliquer cette migration ne change rien.
--
-- Retour en arrière (après avoir éteint SUPPORT_FORM_ENABLED ; les messages et
-- les réponses sont perdus) :
--   drop function if exists support_purge();
--   drop function if exists support_list(text, uuid, integer);
--   drop function if exists support_departures();
--   drop function if exists support_close(uuid, boolean);
--   drop function if exists support_cancel(uuid);
--   drop function if exists support_reply(uuid, text, integer);
--   drop function if exists support_write(uuid, uuid, text, text, text, jsonb);
--   drop function if exists support_settle(uuid);
--   drop table if exists support_messages, support_threads, support_mutes;
--
-- Ce qu'elle ajoute :
-- 1. support_threads : une conversation, son sujet, son état, et ce que le
--    membre a accepté de joindre (version, iPhone, écran, erreur). Jamais une
--    photo, une recherche ni un mot tapé ailleurs.
-- 2. support_messages : ce que chacun a écrit. Une réponse de l'équipe porte
--    son heure de DÉPART, dix secondes après l'envoi : avant, le membre ne la
--    voit pas et elle s'annule ; après, elle est partie, même si le serveur a
--    redémarré entre-temps.
-- 3. support_mutes : « Ne plus recevoir ses messages », 30 jours. Une demande
--    sur ses données passe toujours : la loi donne un mois pour y répondre.
-- 4. Les limites d'un membre (un message par minute, cinq par jour) sont
--    comptées ici, pas en mémoire : un redémarrage ne les remet pas à zéro.
-- 5. support_purge, sans paramètre : 12 mois après le dernier échange, la
--    conversation part ; 30 jours après, la version, l'iPhone, l'écran et
--    l'erreur s'effacent. Tout part aussi avec le compte.
--
-- Facultative pour le serveur : sans elle, « Pas encore en service ». D'abord
-- sur spotto-dev-2 (migrer-dev), puis sur spotto-prod. Rejouable sans effet ; ne
-- supprime ni ne modifie aucune donnée existante.

create table if not exists support_threads (
  id uuid primary key default gen_random_uuid(),
  number bigint generated always as identity unique,
  user_id uuid not null references profiles(id) on delete cascade,
  topic text not null check (topic in ('problem', 'wrong_result', 'subscription', 'decision', 'data', 'idea')),
  language text not null default 'fr' check (language in ('fr', 'en')),
  -- waiting : à répondre ; answered : répondu ; closed : terminé.
  state text not null default 'waiting' check (state in ('waiting', 'answered', 'closed')),
  created_at timestamptz not null default clock_timestamp(),
  last_at timestamptz not null default clock_timestamp(),
  -- Le premier message resté sans réponse ; vide : rien n'attend.
  waiting_since timestamptz default clock_timestamp(),
  -- « Conversation terminée » : ce qui a été écrit avant n'attend plus.
  closed_at timestamptz,
  -- Une demande sur ses données a une réponse sous un mois ; vide pour le reste.
  due_at timestamptz,
  app_version text check (char_length(app_version) between 1 and 40),
  device text check (char_length(device) between 1 and 60),
  screen text check (screen ~ '^[a-z…/ >-]{1,120}$'),
  error_code text check (error_code ~ '^[0-9a-z_ ]{1,60}$'),
  error_at timestamptz
);
create index if not exists support_threads_user_id_idx on support_threads (user_id, last_at desc);
create index if not exists support_threads_state_idx on support_threads (state, waiting_since, last_at desc);

create table if not exists support_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references support_threads(id) on delete cascade,
  from_team boolean not null default false,
  body text not null check (char_length(body) between 1 and 2000),
  -- Pour l'équipe : l'heure de départ.
  at timestamptz not null default clock_timestamp(),
  -- Réponse de l'équipe : ouverte par le membre ; notification partie.
  read_at timestamptz,
  notified_at timestamptz
);
create index if not exists support_messages_thread_id_idx on support_messages (thread_id, at);
create index if not exists support_messages_to_notify_idx on support_messages (at) where from_team and notified_at is null;

create table if not exists support_mutes (
  user_id uuid primary key references profiles(id) on delete cascade,
  until timestamptz not null
);

do $$
declare
  t text;
begin
  foreach t in array array['support_threads', 'support_messages', 'support_mutes'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on table %I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on table %I to service_role', t);
  end loop;
end;
$$;

-- L'état d'une conversation, déduit de ses messages : qui a parlé en dernier.
create or replace function support_settle(p_thread uuid)
returns void
language sql
set search_path = pg_catalog, public, pg_temp
as $$
  update support_threads t set
    state = case when w.since is null then 'answered' else 'waiting' end,
    waiting_since = w.since,
    last_at = coalesce((select max(m.at) from support_messages m where m.thread_id = p_thread), t.last_at)
  from (
    select min(m.at) as since from support_messages m
    where m.thread_id = p_thread and not m.from_team
      and m.at > greatest((select max(r.at) from support_messages r where r.thread_id = p_thread and r.from_team), (select c.closed_at from support_threads c where c.id = p_thread), '-infinity')
  ) w
  where t.id = p_thread;
$$;

-- Un membre écrit : une conversation neuve (p_thread vide), ou la suite d'une
-- des siennes. Rend toujours une ligne. retry_at : quand il pourra réessayer.
create or replace function support_write(p_user uuid, p_thread uuid, p_topic text, p_language text, p_body text, p_details jsonb default '{}')
returns table (outcome text, thread_id uuid, retry_at timestamptz)
language plpgsql
set search_path = pg_catalog, public, pg_temp
as $$
#variable_conflict use_column
declare
  v_now timestamptz;
  v_thread uuid := p_thread;
  v_topic text := p_topic;
  v_retry timestamptz;
begin
  -- Un message à la fois par membre : deux envois ensemble ne passent pas la limite.
  perform pg_advisory_xact_lock(hashtextextended('support:' || p_user, 0));
  v_now := clock_timestamp();
  if v_thread is not null then
    select t.topic into v_topic from support_threads t where t.id = v_thread and t.user_id = p_user for update;
    if not found then return query select 'not_found'::text, null::uuid, null::timestamptz; return; end if;
  end if;
  select m.until into v_retry from support_mutes m where m.user_id = p_user and m.until > v_now and v_topic <> 'data';
  if found then return query select 'muted'::text, null::uuid, v_retry; return; end if;
  select max(m.at) + interval '1 minute' into v_retry
    from support_messages m join support_threads t on t.id = m.thread_id where t.user_id = p_user and not m.from_team;
  if v_retry > v_now then return query select 'minute'::text, null::uuid, v_retry; return; end if;
  -- Le cinquième message en remontant : tant qu'il a moins d'un jour, on attend.
  select m.at + interval '1 day' into v_retry
    from support_messages m join support_threads t on t.id = m.thread_id where t.user_id = p_user and not m.from_team
    order by m.at desc offset 4 limit 1;
  if v_retry > v_now then return query select 'day'::text, null::uuid, v_retry; return; end if;

  if v_thread is null then
    insert into support_threads (user_id, topic, language, due_at, app_version, device, screen, error_code, error_at)
      values (p_user, p_topic, p_language, case when p_topic = 'data' then v_now + interval '1 month' end,
              p_details ->> 'version', p_details ->> 'device', p_details ->> 'screen', p_details ->> 'errorCode', (p_details ->> 'errorAt')::timestamptz)
      returning id into v_thread;
  end if;
  insert into support_messages (thread_id, body, at) values (v_thread, p_body, v_now);
  perform support_settle(v_thread);
  return query select 'ok'::text, v_thread, null::timestamptz;
end;
$$;

-- L'équipe répond. La réponse part dans p_delay secondes ; une seule à la fois
-- par conversation peut attendre son départ.
create or replace function support_reply(p_thread uuid, p_body text, p_delay integer)
returns table (outcome text, message_id uuid, leaves_at timestamptz)
language plpgsql
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_id uuid;
  v_at timestamptz;
begin
  if p_delay is null or p_delay < 0 or p_delay > 60 then raise exception 'support_reply : délai invalide'; end if;
  perform 1 from support_threads t where t.id = p_thread for update;
  if not found then return query select 'not_found'::text, null::uuid, null::timestamptz; return; end if;
  if exists (select 1 from support_messages m where m.thread_id = p_thread and m.from_team and m.at > clock_timestamp()) then
    return query select 'pending'::text, null::uuid, null::timestamptz;
    return;
  end if;
  insert into support_messages (thread_id, from_team, body, at) values (p_thread, true, p_body, clock_timestamp() + make_interval(secs => p_delay)) returning id, at into v_id, v_at;
  perform support_settle(p_thread);
  return query select 'ok'::text, v_id, v_at;
end;
$$;

-- « Annuler », tant qu'elle n'est pas partie. Rend la conversation ; rien : trop tard.
create or replace function support_cancel(p_message uuid)
returns uuid
language plpgsql
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_thread uuid;
begin
  select m.thread_id into v_thread from support_messages m where m.id = p_message;
  perform 1 from support_threads t where t.id = v_thread for update;
  delete from support_messages m where m.id = p_message and m.from_team and m.at > clock_timestamp();
  if not found then return null; end if;
  perform support_settle(v_thread);
  return v_thread;
end;
$$;

-- « Conversation terminée », ou « Rouvrir ». Un nouveau message du membre la rouvre aussi.
create or replace function support_close(p_thread uuid, p_closed boolean)
returns boolean
language plpgsql
set search_path = pg_catalog, public, pg_temp
as $$
begin
  update support_threads set state = 'closed', waiting_since = null, closed_at = case when p_closed then clock_timestamp() end where id = p_thread;
  if not found then return false; end if;
  if not p_closed then perform support_settle(p_thread); end if;
  return true;
end;
$$;

-- Les réponses parties depuis le dernier passage : à qui l'annoncer, une fois.
create or replace function support_departures()
returns table (user_id uuid, language text)
language sql
set search_path = pg_catalog, public, pg_temp
as $$
  with gone as (
    update support_messages set notified_at = clock_timestamp()
    where from_team and notified_at is null and at <= clock_timestamp()
    returning thread_id, read_at
  )
  select t.user_id, min(t.language) from support_threads t join gone g on g.thread_id = t.id where g.read_at is null group by t.user_id;
$$;

-- La liste : pour l'équipe (p_user vide), ou celle d'un membre, qui ne voit
-- jamais une réponse avant son départ. Au plus ancien d'abord s'il attend.
create or replace function support_list(p_state text, p_user uuid, p_limit integer)
returns table (id uuid, number bigint, topic text, state text, username text, last_at timestamptz, waiting_since timestamptz, due_at timestamptz,
               excerpt text, last_from_team boolean, unread boolean)
language sql
stable
set search_path = pg_catalog, public, pg_temp
as $$
  select t.id, t.number, t.topic, t.state, p.username, l.at, t.waiting_since, t.due_at, left(l.body, 200), l.from_team,
    exists (select 1 from support_messages m where m.thread_id = t.id and m.from_team and m.read_at is null and m.at <= clock_timestamp())
  from support_threads t
  join profiles p on p.id = t.user_id
  cross join lateral (
    select m.at, m.body, m.from_team from support_messages m
    where m.thread_id = t.id and (p_user is null or m.at <= clock_timestamp()) order by m.at desc limit 1
  ) l
  where (p_state is null or t.state = p_state) and (p_user is null or t.user_id = p_user)
  order by case when p_state = 'waiting' then t.waiting_since end nulls last, l.at desc
  limit least(greatest(p_limit, 1), 200);
$$;

-- Sans paramètre : les durées sont celles de la politique de confidentialité.
create or replace function support_purge()
returns integer
language plpgsql
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_count integer;
begin
  delete from support_threads where last_at < clock_timestamp() - interval '12 months';
  get diagnostics v_count = row_count;
  update support_threads set app_version = null, device = null, screen = null, error_code = null, error_at = null
    where last_at < clock_timestamp() - interval '30 days' and num_nonnulls(app_version, device, screen, error_code, error_at) > 0;
  delete from support_mutes where until < clock_timestamp();
  return v_count;
end;
$$;

do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p join pg_namespace s on s.oid = p.pronamespace
    where s.nspname = 'public' and p.proname in ('support_settle', 'support_write', 'support_reply', 'support_cancel', 'support_close', 'support_departures', 'support_list', 'support_purge')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end;
$$;

notify pgrst, 'reload schema';
