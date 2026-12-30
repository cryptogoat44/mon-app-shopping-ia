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
