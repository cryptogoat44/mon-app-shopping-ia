-- 0079 (« Données », étape 3 du site d'administration, 31 décembre 2026) : lire
-- les données de l'app depuis le site d'administration, chaque lecture notée au
-- journal avant d'être faite.
--
-- Retour en arrière (rien n'est perdu : cette migration ne garde aucune donnée
-- de plus ; les consultations déjà notées restent au journal, la contrainte
-- garde donc « l ») :
--   drop function if exists admin_costs(date);
--   drop function if exists admin_object(text, text);
--   drop function if exists admin_lock(text, text);
--   drop function if exists admin_list(text, text, uuid, timestamptz, text, integer);
--   drop function if exists admin_member(uuid);
--   drop function if exists admin_reported_member(text, uuid);
--   drop function if exists admin_email(uuid, text);
--   drop function if exists admin_find(text);
--   drop index if exists profiles_username_debut_idx;
--   drop index if exists product_searches_created_at_idx;
--   drop index if exists product_matches_created_at_idx;
--   drop index if exists posts_created_at_idx;
--   drop index if exists wishlist_items_created_at_idx;
--   drop index if exists vault_items_created_at_idx;
--   drop index if exists admin_journal_kind_idx;
--
-- Ce qu'elle ajoute :
-- 1. Le journal accepte « l » : une consultation. La même ligne que les gestes,
--    avec le membre concerné à part (il part avec son compte), le genre de fiche
--    et son numéro. Jamais un nom, un e-mail, un mot cherché ni un contenu.
-- 2. admin_find : les membres dont le nom d'utilisateur commence par ces
--    lettres, dix au plus. Jamais une liste de tous les membres. admin_email :
--    l'adresse d'UN membre, ou le membre qui porte cette adresse exacte.
-- 3. admin_member : la fiche d'un membre, avec le nombre de ses activités.
--    Jamais ses messages, son mot de passe ni sa date de naissance.
-- 4. admin_list : une page d'une liste, de toute l'app ou d'un seul membre.
--    Jamais un message, ni la légende d'une publication « pour lui seul ». Pour
--    « Pièces qui plaisent », rien que leur nombre : les membres ont dit oui à
--    des tendances sans lien avec un compte.
-- 5. admin_lock : à qui est une fiche, et faut-il un code pour l'ouvrir. Lue
--    avant d'écrire au journal ; elle ne rend aucun contenu.
-- 6. admin_object : une fiche. Un message privé ne se lit que par le numéro
--    d'un signalement qui le vise : sans signalement, aucune réponse.
-- 7. admin_costs : ce qu'un mois a consommé, par service et par membre, et les
--    recherches tombées en panne depuis minuit.
-- 8. Les index de ces lectures.
--
-- Facultative pour le serveur : sans elle, « Données » dit « Pas encore en
-- service ». À appliquer APRÈS 0062 à 0078 (vérifié ci-dessous). D'abord sur
-- spotto-dev-2 (migrer-dev), puis sur spotto-prod. Rejouable sans effet ; ne
-- supprime ni ne modifie aucune donnée existante. Aucune de ces fonctions
-- n'écrit : elles lisent, pour le serveur seul.

do $$
begin
  if to_regclass('public.admin_journal') is null or to_regclass('public.support_threads') is null or to_regclass('public.reported_purchases') is null
    or to_regclass('public.apple_transactions') is null or to_regclass('public.removal_requests') is null or to_regclass('public.usage_events') is null
    or to_regclass('public.post_tryons') is null or to_regclass('public.tryon_shares') is null then
    raise exception '0079 : appliquer d''abord les migrations 0062 à 0078';
  end if;
end;
$$;

-- ---- 1. Le journal ----

alter table admin_journal drop constraint if exists admin_journal_kind_check;
alter table admin_journal add constraint admin_journal_kind_check check (kind in ('g', 'c', 'l'));
create index if not exists admin_journal_kind_idx on admin_journal (kind, n desc);

-- ---- 8. Les index ----

create index if not exists profiles_username_debut_idx on profiles (username text_pattern_ops);
create index if not exists product_searches_created_at_idx on product_searches (created_at desc, id desc);
create index if not exists product_matches_created_at_idx on product_matches (created_at desc, id desc);
create index if not exists posts_created_at_idx on posts (created_at desc, id desc);
create index if not exists wishlist_items_created_at_idx on wishlist_items (created_at desc, id desc);
create index if not exists vault_items_created_at_idx on vault_items (created_at desc, id desc);

-- ---- 2. Chercher ----

create or replace function admin_find(p_start text)
returns table (id uuid, username text, display_name text, avatar_url text, created_at timestamptz, suspended boolean)
language sql
stable
set search_path = pg_catalog, public, pg_temp
as $$
  select p.id, p.username, p.display_name, p.avatar_url, p.created_at, exists (select 1 from suspensions s where s.user_id = p.id)
  from profiles p
  where p_start ~ '^[a-z0-9_]{3,20}$' and p.username like replace(p_start, '_', '\_') || '%'
  order by p.username
  limit 10;
$$;

-- Le compte d'une personne est rangé à part, hors de portée du serveur : d'où
-- « security definer », comme admin_account_check (0070). Une adresse entière,
-- jamais un morceau ; un seul membre, jamais une liste.
create or replace function admin_email(p_user uuid, p_email text)
returns table (user_id uuid, email text)
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select p.id, u.email::text
  from auth.users u join public.profiles p on p.id = u.id
  where (p_user is not null and p_email is null and u.id = p_user)
    or (p_user is null and p_email is not null and lower(u.email) = lower(p_email))
  limit 1;
$$;

-- ---- Le membre derrière un contenu signalé ----

create or replace function admin_reported_member(p_type text, p_id uuid)
returns uuid
language sql
stable
set search_path = pg_catalog, public, pg_temp
as $$
  select case p_type
    when 'user' then (select p.id from profiles p where p.id = p_id)
    when 'post' then (select o.user_id from posts o where o.id = p_id)
    when 'comment' then (select c.user_id from comments c where c.id = p_id)
    when 'piece' then (select s.sender_id from piece_sends s where s.id = p_id)
    when 'message' then (select m.sender_id from messages m where m.id = p_id)
    when 'collection' then (select c.user_id from collections c where c.id = p_id)
  end;
$$;

-- ---- 3. La fiche d'un membre ----

create or replace function admin_member(p_user uuid)
returns jsonb
language sql
stable
set search_path = pg_catalog, public, pg_temp
as $$
  select jsonb_build_object(
    'id', p.id,
    'username', p.username,
    'display_name', p.display_name,
    'avatar_url', p.avatar_url,
    'bio', p.bio,
    'link_url', p.link_url,
    'locale', p.locale,
    'is_private', p.is_private,
    'created_at', p.created_at,
    'country', (select c.country from member_country c where c.user_id = p.id),
    'seen_on', (select c.seen_on from member_country c where c.user_id = p.id),
    'suspended_at', (select s.created_at from suspensions s where s.user_id = p.id),
    'suspension', (select s.moderation_action_id from suspensions s where s.user_id = p.id),
    'age_version', (select c.document_version from consents c where c.user_id = p.id and c.type = 'age_declaration' and c.revoked_at is null order by c.created_at desc limit 1),
    'age_at', (select c.created_at from consents c where c.user_id = p.id and c.type = 'age_declaration' and c.revoked_at is null order by c.created_at desc limit 1),
    'tryon', (select jsonb_build_object('age', t.age_status, 'age_at', t.age_checked_at) from tryon_profiles t where t.user_id = p.id),
    'tryons', (select count(*) from tryon_events e where e.user_id = p.id),
    'settings', jsonb_build_object('default_privacy', p.default_privacy, 'messages_from', p.messages_from, 'piece_sends_from', p.piece_sends_from, 'mentions_from', p.mentions_from, 'discoverable', p.discoverable,
      'wishes_shown', p.wishes_shown_to_friends, 'vault_shown', p.vault_shown_to_friends, 'price_alerts', p.price_alerts_enabled, 'help_others', p.help_others, 'read_receipts', p.read_receipts),
    'searches', (select jsonb_build_object('n', count(*), 'at', max(s.created_at)) from product_searches s where s.user_id = p.id),
    'pieces', (select jsonb_build_object('n', count(*), 'at', max(m.created_at)) from product_matches m join product_searches s on s.id = m.search_id where s.user_id = p.id),
    'posts', (select jsonb_build_object('n', count(*), 'at', max(o.created_at)) from posts o where o.user_id = p.id),
    'wishes', (select jsonb_build_object('n', count(*), 'at', max(w.created_at), 'title', (select x.title from wishlist_items x where x.user_id = p.id order by x.created_at desc, x.id desc limit 1)) from wishlist_items w where w.user_id = p.id),
    'purchases', (select jsonb_build_object('n', count(*), 'at', max(v.created_at), 'title', (select x.title from vault_items x where x.user_id = p.id order by x.created_at desc, x.id desc limit 1)) from vault_items v where v.user_id = p.id),
    'consents', (select count(distinct c.type) from consents c where c.user_id = p.id),
    'reports_received', (select count(*) from reports r where admin_reported_member(r.target_type, r.target_id) = p.id),
    'reports_made', (select count(*) from reports r where r.reporter_id = p.id),
    'support', (select count(*) from support_threads t where t.user_id = p.id),
    'rest', jsonb_build_object(
      'comments', (select count(*) from comments x where x.user_id = p.id),
      'likes', (select count(*) from post_reactions x where x.user_id = p.id) + (select count(*) from comment_reactions x where x.user_id = p.id),
      'tags', (select count(*) from post_people_tags x where x.user_id = p.id) + (select count(*) from comment_mentions x where x.user_id = p.id),
      'followers', (select count(*) from follows x where x.followee_id = p.id),
      'following', (select count(*) from follows x where x.follower_id = p.id),
      'requests', (select count(*) from follow_requests x where x.target_id = p.id),
      'blocks', (select count(*) from blocks x where x.blocker_id = p.id),
      'collections', (select count(*) from collections x where x.user_id = p.id),
      'saved', (select count(*) from saved_posts x where x.user_id = p.id),
      'looks', (select count(*) from shared_looks x where x.user_id = p.id),
      'trends', (select count(*) from usage_events x where x.user_id = p.id),
      'stock', (select count(*) from stock_reports x where x.user_id = p.id),
      'confirmations', (select count(*) from video_item_confirmations x where x.user_id = p.id),
      'clicks', (select count(*) from affiliate_clicks x where x.user_id = p.id),
      'notifications', (select count(*) from notifications x where x.user_id = p.id),
      'devices', (select count(*) from push_tokens x where x.user_id = p.id),
      'exports', (select count(*) from data_export_requests x where x.user_id = p.id),
      'removed', (select count(*) from moderation_files x where x.user_id = p.id)
    )
  )
  from profiles p
  where p.id = p_user;
$$;

-- ---- 4. Les listes ----
-- Une ligne : son numéro, son membre, sa date, un titre, et les codes dont le
-- serveur fait une phrase. La page suivante part de la dernière date et du
-- dernier numéro. « p_user » vide : toute l'app, pour ces neuf listes
-- seulement ; les autres ne se lisent que membre par membre.

create or replace function admin_list(p_list text, p_filter text, p_user uuid, p_before timestamptz, p_before_ref text, p_limit integer)
returns table (ref text, user_id uuid, username text, at timestamptz, title text, data jsonb)
language plpgsql
stable
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 51), 1), 101);
begin
  if p_user is null and p_list not in ('searches', 'pieces', 'posts', 'wishes', 'purchases', 'subscriptions', 'reports', 'removals', 'tryon_reports') then
    return;
  end if;

  if p_list = 'searches' then
    return query
      select s.id::text, s.user_id, p.username, s.created_at, null::text,
        jsonb_build_object('platform', s.source_platform, 'status', s.status, 'outcome', s.outcome, 'kept', s.kept_count, 'erased', s.erased_at is not null)
      from product_searches s join profiles p on p.id = s.user_id
      where (p_user is null or s.user_id = p_user)
        and (p_before is null or (s.created_at, s.id) < (p_before, p_before_ref::uuid))
        and (p_filter = 'all'
          or (p_filter = 'found' and s.outcome = 'found')
          or (p_filter = 'nothing' and s.outcome in ('nothing_buyable', 'empty_lens', 'empty_text'))
          or (p_filter = 'failed' and (s.outcome = 'failure' or s.status = 'failed')))
      order by s.created_at desc, s.id desc limit v_limit;

  elsif p_list = 'pieces' then
    return query
      select m.id::text, s.user_id, p.username, m.created_at, m.product_name,
        jsonb_build_object('shop', m.merchant_name, 'price', m.price_min, 'currency', m.currency, 'image', m.image_url,
          'wrong', (select f.reason from match_feedback f where f.match_id = m.id order by f.updated_at desc limit 1))
      from product_matches m join product_searches s on s.id = m.search_id join profiles p on p.id = s.user_id
      where (p_user is null or s.user_id = p_user)
        and (p_before is null or (m.created_at, m.id) < (p_before, p_before_ref::uuid))
        and (p_filter = 'all'
          or (p_filter = 'wrong' and exists (select 1 from match_feedback f where f.match_id = m.id))
          or (p_filter = 'no_price' and m.price_min is null))
      order by m.created_at desc, m.id desc limit v_limit;

  elsif p_list = 'posts' then
    -- « Pour lui seul » : ni légende, ni photo.
    return query
      select o.id::text, o.user_id, p.username, o.created_at, case when o.privacy = 'private' then null else o.caption end,
        jsonb_build_object('privacy', o.privacy, 'hidden', o.hidden_at is not null, 'type', o.type,
          'image', case when o.privacy = 'private' then null else coalesce(o.media_thumb_url, o.media_url) end)
      from posts o join profiles p on p.id = o.user_id
      where (p_user is null or o.user_id = p_user)
        and (p_before is null or (o.created_at, o.id) < (p_before, p_before_ref::uuid))
        and (p_filter = 'all'
          or (p_filter = 'public' and o.privacy = 'public' and not p.is_private)
          or (p_filter = 'not_public' and (o.privacy <> 'public' or p.is_private))
          or (p_filter = 'hidden' and o.hidden_at is not null))
      order by o.created_at desc, o.id desc limit v_limit;

  elsif p_list = 'wishes' then
    return query
      select w.id::text, w.user_id, p.username, w.created_at, w.title,
        jsonb_build_object('price', w.price_min, 'currency', w.currency, 'image', w.image_url, 'alert', coalesce(a.notify_price_drop, false), 'sold_out', coalesce(k.stock_state = 'sold_out', false))
      from wishlist_items w join profiles p on p.id = w.user_id
        left join wish_watches a on a.wishlist_item_id = w.id left join wish_tracking k on k.wishlist_item_id = w.id
      where (p_user is null or w.user_id = p_user)
        and (p_before is null or (w.created_at, w.id) < (p_before, p_before_ref::uuid))
        and (p_filter = 'all' or (p_filter = 'alert' and a.notify_price_drop) or (p_filter = 'sold_out' and k.stock_state = 'sold_out'))
      order by w.created_at desc, w.id desc limit v_limit;

  elsif p_list = 'purchases' then
    -- Un achat signalé par une boutique et pas encore rangé n'a pas de pièce
    -- dans « Mes achats » : il vient alors de sa seule ligne.
    return query
      with lignes as (
        select v.id, v.user_id, v.created_at, v.title, v.image_url,
          case when r.state = 'returned' then 'returned' when v.verified then 'verified' when v.reported then 'reported' else 'manual' end as state
        from vault_items v
          left join lateral (select x.state from reported_purchases x where x.vault_item_id = v.id order by x.reported_at desc limit 1) r on true
        where p_user is null or v.user_id = p_user
        union all
        select r.id, r.user_id, r.reported_at, m.product_name, m.image_url, case r.state when 'returned' then 'returned' else 'to_confirm' end
        from reported_purchases r left join product_matches m on m.id = r.product_match_id
        where r.vault_item_id is null and r.state in ('ready', 'to_confirm', 'returned') and (p_user is null or r.user_id = p_user)
      )
      select l.id::text, l.user_id, p.username, l.created_at, l.title, jsonb_build_object('state', l.state, 'image', l.image_url)
      from lignes l join profiles p on p.id = l.user_id
      where (p_before is null or (l.created_at, l.id) < (p_before, p_before_ref::uuid)) and (p_filter = 'all' or l.state = p_filter or (p_filter = 'to_confirm' and l.state = 'reported'))
      order by l.created_at desc, l.id desc limit v_limit;

  elsif p_list = 'subscriptions' then
    -- Un abonnement, une ligne : sa dernière période connue. Les essais d'Apple (Sandbox) n'en sont pas.
    return query
      with derniers as (
        select distinct on (t.original_transaction_id) t.*
        from apple_transactions t
        where t.environment = 'Production' and (p_user is null or t.user_id = p_user)
        order by t.original_transaction_id, t.started_at desc, t.transaction_id desc
      )
      select d.original_transaction_id, d.user_id, p.username, d.started_at, null::text,
        jsonb_build_object('formula', d.entitlement, 'ends_at', d.ends_at, 'will_renew', d.will_renew, 'renews_as', d.renews_as, 'revoked_at', d.revoked_at)
      from derniers d join profiles p on p.id = d.user_id
      where (p_before is null or (d.started_at, d.original_transaction_id) < (p_before, p_before_ref))
        and ((p_filter = 'current' and d.revoked_at is null and d.ends_at > clock_timestamp())
          or (p_filter = 'ending' and d.revoked_at is null and d.will_renew is false and d.ends_at between clock_timestamp() and clock_timestamp() + interval '14 days')
          or (p_filter = 'refunded' and d.revoked_at is not null)
          or p_filter = 'all')
      order by d.started_at desc, d.original_transaction_id desc limit v_limit;

  elsif p_list = 'reports' then
    -- Un contenu, une ligne, même signalé par plusieurs personnes. À traiter :
    -- le plus ancien d'abord, celui dont le délai finit en premier ; traités :
    -- le plus récent d'abord.
    return query
      with contenus as (
        select (array_agg(r.id order by r.created_at, r.id))[1] as id, r.target_type, r.target_id, min(r.created_at) as premier, max(r.handled_at) as traite,
          count(distinct r.reporter_id) as personnes, (array_agg(r.reason order by r.created_at, r.id))[1] as motif
        from reports r where (r.handled_at is not null) = (p_filter = 'handled') and (p_user is null or admin_reported_member(r.target_type, r.target_id) = p_user)
        group by r.target_type, r.target_id
      )
      select c.id::text, p.id, p.username, coalesce(c.traite, c.premier), c.target_type,
        jsonb_build_object('reason', c.motif, 'people', c.personnes, 'first_at', c.premier, 'handled_at', c.traite,
          'decision', case when c.traite is not null then (select a.action from moderation_actions a where a.target_type = c.target_type and a.target_id = c.target_id order by a.created_at desc limit 1) end)
      from contenus c left join profiles p on p.id = admin_reported_member(c.target_type, c.target_id)
      where p_before is null
        or (p_filter = 'handled' and (c.traite, c.id) < (p_before, p_before_ref::uuid))
        or (p_filter <> 'handled' and (c.premier, c.id) > (p_before, p_before_ref::uuid))
      order by case when p_filter = 'handled' then c.traite end desc, case when p_filter = 'handled' then c.id end desc, c.premier, c.id limit v_limit;

  elsif p_list = 'removals' then
    return query
      select r.id::text, null::uuid, null::text, r.created_at, r.reference, jsonb_build_object('kind', r.kind, 'state', r.state, 'due_at', r.due_at, 'location', r.location)
      from removal_requests r where p_before is null or (r.created_at, r.id) < (p_before, p_before_ref::uuid)
      order by r.created_at desc, r.id desc limit v_limit;

  elsif p_list = 'tryon_reports' then
    return query
      select r.id::text, r.user_id, p.username, r.created_at, null::text, jsonb_build_object('reason', r.reason)
      from tryon_reports r join profiles p on p.id = r.user_id
      where (p_user is null or r.user_id = p_user) and (p_before is null or (r.created_at, r.id) < (p_before, p_before_ref::uuid))
      order by r.created_at desc, r.id desc limit v_limit;

  elsif p_list = 'rewards' then
    -- Jamais le numéro de la commande : il se retrouve chez la boutique.
    return query
      select x.ref, p_user, null::text, x.at, x.kind, x.data
      from (
        select b.id::text as ref, b.granted_at as at, 'purchase'::text as kind, jsonb_build_object('searches', b.searches, 'photos', b.photos) as data from purchase_bonuses b where b.user_id = p_user
        union all
        select g.id::text, g.created_at, 'tryons'::text, jsonb_build_object('quantity', g.quantity, 'remaining', g.remaining, 'expires_at', g.expires_at) from tryon_bonus_grants g where g.user_id = p_user
      ) x
      where p_before is null or (x.at, x.ref) < (p_before, p_before_ref)
      order by x.at desc, x.ref desc limit v_limit;

  elsif p_list = 'periods' then
    return query
      select extract(epoch from u.period_start)::bigint::text, u.user_id, null::text, u.period_start, null::text, to_jsonb(u) - 'user_id'
      from member_usage u where u.user_id = p_user and (p_before is null or u.period_start < p_before)
      order by u.period_start desc limit v_limit;

  elsif p_list = 'consents' then
    return query
      select c.id::text, c.user_id, null::text, c.created_at, c.type::text,
        jsonb_build_object('choice', c.choice, 'granted_at', c.granted_at, 'revoked_at', c.revoked_at, 'version', c.document_version)
      from consents c where c.user_id = p_user and (p_filter = 'all' or c.type::text = p_filter)
        and (p_before is null or (c.created_at, c.id) < (p_before, p_before_ref::uuid))
      order by c.created_at desc, c.id desc limit v_limit;

  elsif p_list = 'reports_made' then
    return query
      select r.id::text, r.reporter_id, null::text, r.created_at, r.target_type, jsonb_build_object('reason', r.reason, 'handled_at', r.handled_at)
      from reports r where r.reporter_id = p_user and (p_before is null or (r.created_at, r.id) < (p_before, p_before_ref::uuid))
      order by r.created_at desc, r.id desc limit v_limit;

  elsif p_list = 'reports_received' then
    return query
      select r.id::text, p_user, null::text, r.created_at, r.target_type, jsonb_build_object('reason', r.reason, 'handled_at', r.handled_at)
      from reports r
      where admin_reported_member(r.target_type, r.target_id) = p_user
        and (p_before is null or (r.created_at, r.id) < (p_before, p_before_ref::uuid))
      order by r.created_at desc, r.id desc limit v_limit;

  elsif p_list = 'decisions' then
    return query
      select a.id::text, a.target_user_id, null::text, a.created_at, a.action,
        jsonb_build_object('target_type', a.target_type, 'reason', a.reason, 'automatic', a.automatic, 'undoes', a.undoes_action_id is not null)
      from moderation_actions a where a.target_user_id = p_user and (p_before is null or (a.created_at, a.id) < (p_before, p_before_ref::uuid))
      order by a.created_at desc, a.id desc limit v_limit;

  elsif p_list = 'support' then
    return query
      select t.number::text, t.user_id, null::text, t.last_at, t.topic, jsonb_build_object('state', t.state)
      from support_threads t where t.user_id = p_user and (p_before is null or (t.last_at, t.number) < (p_before, p_before_ref::bigint))
      order by t.last_at desc, t.number desc limit v_limit;

  elsif p_list = 'tryons' then
    return query
      select e.id::text, e.user_id, null::text, e.created_at, null::text,
        jsonb_build_object('mode', e.mode, 'status', e.status, 'seconds', e.seconds, 'cost', e.cost_usd, 'error', e.error_code, 'offered', e.offered or e.quota_source = 'bonus')
      from tryon_events e where e.user_id = p_user and (p_before is null or (e.created_at, e.id) < (p_before, p_before_ref::uuid))
      order by e.created_at desc, e.id desc limit v_limit;

  -- « Tout le reste » : ce qui touche un autre membre donne son nom d'utilisateur, rien d'autre de lui.
  elsif p_list = 'comments' then
    return query
      select c.id::text, c.user_id, null::text, c.created_at, case when o.privacy = 'private' then null else c.body end,
        jsonb_build_object('hidden', c.hidden_at is not null, 'on', a.username, 'own', o.user_id = p_user)
      from comments c join posts o on o.id = c.post_id join profiles a on a.id = o.user_id
      where c.user_id = p_user and (p_before is null or (c.created_at, c.id) < (p_before, p_before_ref::uuid))
      order by c.created_at desc, c.id desc limit v_limit;
  elsif p_list = 'likes' then
    return query
      select x.ref, p_user, null::text, x.at, null::text, jsonb_build_object('on', a.username, 'what', x.what)
      from (
        select r.post_id::text as ref, r.created_at as at, o.user_id as author, 'post'::text as what from post_reactions r join posts o on o.id = r.post_id where r.user_id = p_user
        union all
        select r.comment_id::text, r.created_at, c.user_id, 'comment'::text from comment_reactions r join comments c on c.id = r.comment_id where r.user_id = p_user
      ) x join profiles a on a.id = x.author
      where p_before is null or (x.at, x.ref) < (p_before, p_before_ref)
      order by x.at desc, x.ref desc limit v_limit;
  elsif p_list = 'tags' then
    return query
      select x.ref, p_user, null::text, x.at, null::text, jsonb_build_object('on', a.username, 'what', x.what)
      from (
        select t.post_id::text as ref, t.created_at as at, t.author_id as author, 'tag'::text as what from post_people_tags t where t.user_id = p_user
        union all
        select m.comment_id::text, m.created_at, m.author_id, 'mention'::text from comment_mentions m where m.user_id = p_user
      ) x left join profiles a on a.id = x.author
      where p_before is null or (x.at, x.ref) < (p_before, p_before_ref)
      order by x.at desc, x.ref desc limit v_limit;
  elsif p_list in ('followers', 'following', 'requests', 'blocks') then
    return query
      select x.other::text, p_user, null::text, x.at, null::text, jsonb_build_object('on', a.username)
      from (
        select f.follower_id as other, f.created_at as at from follows f where p_list = 'followers' and f.followee_id = p_user
        union all select f.followee_id, f.created_at from follows f where p_list = 'following' and f.follower_id = p_user
        union all select q.requester_id, q.created_at from follow_requests q where p_list = 'requests' and q.target_id = p_user
        union all select b.blocked_id, b.created_at from blocks b where p_list = 'blocks' and b.blocker_id = p_user
      ) x join profiles a on a.id = x.other
      where p_before is null or (x.at, x.other) < (p_before, p_before_ref::uuid)
      order by x.at desc, x.other desc limit v_limit;
  elsif p_list = 'collections' then
    return query
      select c.id::text, c.user_id, null::text, c.created_at, c.name,
        jsonb_build_object('visibility', c.visibility, 'hidden', c.hidden_at is not null, 'items', (select count(*) from collection_items i where i.collection_id = c.id))
      from collections c where c.user_id = p_user and (p_before is null or (c.created_at, c.id) < (p_before, p_before_ref::uuid))
      order by c.created_at desc, c.id desc limit v_limit;
  elsif p_list = 'saved' then
    return query
      select s.post_id::text, s.user_id, null::text, s.created_at, null::text, jsonb_build_object('on', a.username)
      from saved_posts s join posts o on o.id = s.post_id join profiles a on a.id = o.user_id
      where s.user_id = p_user and (p_before is null or (s.created_at, s.post_id) < (p_before, p_before_ref::uuid))
      order by s.created_at desc, s.post_id desc limit v_limit;
  elsif p_list = 'looks' then
    return query
      select l.id::text, l.user_id, null::text, l.created_at, m.product_name, jsonb_build_object('expires_at', l.expires_at)
      from shared_looks l left join product_matches m on m.id = l.match_id
      where l.user_id = p_user and (p_before is null or (l.created_at, l.id) < (p_before, p_before_ref::uuid))
      order by l.created_at desc, l.id desc limit v_limit;
  elsif p_list = 'stock' then
    return query
      select s.id::text, s.user_id, null::text, s.created_on::timestamptz, null::text, jsonb_build_object('helps', s.helps_others)
      from stock_reports s where s.user_id = p_user and (p_before is null or (s.created_on::timestamptz, s.id::text) < (p_before, p_before_ref))
      order by s.created_on desc, s.id::text desc limit v_limit;
  elsif p_list = 'confirmations' then
    return query
      select v.video_source_id::text || ':' || md5(v.product_key), v.user_id, null::text, v.created_at, null::text, jsonb_build_object('platform', x.platform)
      from video_item_confirmations v left join video_sources x on x.id = v.video_source_id
      where v.user_id = p_user and (p_before is null or (v.created_at, v.video_source_id::text || ':' || md5(v.product_key)) < (p_before, p_before_ref))
      order by v.created_at desc, 1 desc limit v_limit;
  elsif p_list = 'clicks' then
    return query
      select c.id::text, c.user_id, null::text, c.clicked_at, m.product_name, jsonb_build_object('shop', m.merchant_name, 'context', c.context)
      from affiliate_clicks c left join affiliate_links l on l.id = c.affiliate_link_id left join product_matches m on m.id = l.product_match_id
      where c.user_id = p_user and (p_before is null or (c.clicked_at, c.id) < (p_before, p_before_ref::uuid))
      order by c.clicked_at desc, c.id desc limit v_limit;
  elsif p_list = 'notifications' then
    return query
      select n.id::text, n.user_id, null::text, n.created_at, n.type::text, jsonb_build_object('on', a.username, 'read', n.read_at is not null)
      from notifications n left join profiles a on a.id = n.actor_id
      where n.user_id = p_user and (p_before is null or (n.created_at, n.id) < (p_before, p_before_ref::uuid))
      order by n.created_at desc, n.id desc limit v_limit;
  elsif p_list = 'devices' then
    -- Jamais l'adresse d'envoi de l'appareil : elle suffit à lui écrire.
    return query
      select md5(t.token), t.user_id, null::text, t.updated_at, t.platform::text, jsonb_build_object('since', t.created_at, 'error', t.last_error is not null)
      from push_tokens t where t.user_id = p_user and (p_before is null or (t.updated_at, md5(t.token)) < (p_before, p_before_ref))
      order by t.updated_at desc, 1 desc limit v_limit;
  elsif p_list = 'exports' then
    return query
      select e.id::text, e.user_id, null::text, e.requested_at, e.status::text, jsonb_build_object('completed_at', e.completed_at)
      from data_export_requests e where e.user_id = p_user and (p_before is null or (e.requested_at, e.id) < (p_before, p_before_ref::uuid))
      order by e.requested_at desc, e.id desc limit v_limit;
  elsif p_list = 'removed' then
    return query
      select f.id::text, f.user_id, null::text, f.created_at, f.reason, jsonb_build_object('state', f.state, 'purge_after', f.purge_after)
      from moderation_files f where f.user_id = p_user and (p_before is null or (f.created_at, f.id::text) < (p_before, p_before_ref))
      order by f.created_at desc, f.id::text desc limit v_limit;
  end if;
end;
$$;

-- ---- 5. À qui est une fiche, et faut-il un code ? ----
-- Rend une ligne au plus, sans aucun contenu : le membre concerné, et la raison
-- du code (« private » : publication pour lui seul ; « reported » : message
-- privé, pièce envoyée ou essai, signalé). Rien : la fiche n'existe pas, ou
-- elle n'est pas de celles qui s'ouvrent.

create or replace function admin_lock(p_kind text, p_ref text)
returns table (user_id uuid, locked text)
language plpgsql
stable
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if p_kind in ('search', 'piece', 'post', 'wish', 'purchase', 'report', 'tryon_report', 'removal') and p_ref !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
    return;
  end if;
  case p_kind
    when 'search' then return query select s.user_id, null::text from product_searches s where s.id = p_ref::uuid;
    when 'piece' then return query select s.user_id, null::text from product_matches m join product_searches s on s.id = m.search_id where m.id = p_ref::uuid;
    when 'post' then return query select o.user_id, case when o.privacy = 'private' then 'private' end from posts o where o.id = p_ref::uuid;
    when 'wish' then return query select w.user_id, null::text from wishlist_items w where w.id = p_ref::uuid;
    when 'purchase' then return query
      select v.user_id, null::text from vault_items v where v.id = p_ref::uuid
      union all select r.user_id, null::text from reported_purchases r where r.id = p_ref::uuid and r.vault_item_id is null;
    when 'subscription' then return query select t.user_id, null::text from apple_transactions t where t.original_transaction_id = p_ref and t.environment = 'Production' order by t.started_at desc limit 1;
    when 'report' then return query
      select admin_reported_member(r.target_type, r.target_id),
        case when r.target_type in ('message', 'piece') then 'reported'
          when r.target_type = 'post' and exists (select 1 from posts o where o.id = r.target_id and o.privacy = 'private') then 'reported' end
      from reports r where r.id = p_ref::uuid;
    when 'tryon_report' then return query select t.user_id, 'reported'::text from tryon_reports t where t.id = p_ref::uuid;
    when 'removal' then return query select null::uuid, null::text from removal_requests r where r.id = p_ref::uuid;
    else return;
  end case;
end;
$$;

-- ---- 6. Une fiche ----

create or replace function admin_object(p_kind text, p_ref text)
returns jsonb
language plpgsql
stable
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v jsonb;
  v_id uuid;
  r reports%rowtype;
begin
  if p_kind <> 'subscription' then
    if p_ref !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
      return null;
    end if;
    v_id := p_ref::uuid;
  end if;
  case p_kind
    when 'search' then
      select to_jsonb(s) - array['query', 'screenshot_url', 'crop_x', 'crop_y', 'crop_width', 'crop_height'] || jsonb_build_object(
          'username', p.username,
          'typed', s.query is not null,
          'moment', (select x.moment_seconds from video_spots x where x.search_id = s.id order by x.created_at limit 1),
          'from', (select x.source from video_spots x where x.search_id = s.id order by x.created_at limit 1),
          'pieces', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', m.product_name, 'shop', m.merchant_name, 'price', m.price_min, 'currency', m.currency, 'image', m.image_url,
              'wrong', exists (select 1 from match_feedback f where f.match_id = m.id)) order by m.rank), '[]'::jsonb)
            from (select * from product_matches x where x.search_id = s.id order by x.rank limit 40) m))
        into v
      from product_searches s join profiles p on p.id = s.user_id where s.id = v_id;
    when 'piece' then
      select jsonb_build_object('id', m.id, 'user_id', s.user_id, 'username', p.username, 'search_id', s.id, 'at', m.created_at, 'name', m.product_name, 'brand', m.brand, 'shop', m.merchant_name, 'url', m.merchant_url,
          'price', m.price_min, 'price_max', m.price_max, 'currency', m.currency, 'image', coalesce(m.image_hd_url, m.image_url), 'origin', m.origin, 'in_stock', m.in_stock, 'brand_shop', m.brand_shop,
          'wrong', (select f.reason from match_feedback f where f.match_id = m.id order by f.updated_at desc limit 1))
        into v
      from product_matches m join product_searches s on s.id = m.search_id join profiles p on p.id = s.user_id where m.id = v_id;
    when 'post' then
      select jsonb_build_object('id', o.id, 'user_id', o.user_id, 'username', p.username, 'account_private', p.is_private, 'at', o.created_at, 'type', o.type, 'caption', o.caption, 'privacy', o.privacy, 'hidden_at', o.hidden_at,
          'media_removed_at', o.media_removed_at, 'video', o.media_kind = 'video',
          'images', (select coalesce(jsonb_agg(x.url), '[]'::jsonb) from (
              select coalesce(o.media_url, o.media_thumb_url) as url, -1 as position where coalesce(o.media_url, o.media_thumb_url) is not null
              union all select m.media_url, m.position from post_media m where m.post_id = o.id and m.media_url is not null order by position) x),
          'likes', (select count(*) from post_reactions x where x.post_id = o.id),
          'comments', (select count(*) from comments x where x.post_id = o.id),
          'votes', case when exists (select 1 from post_tryons t where t.post_id = o.id) then (select jsonb_object_agg(z.choice, z.n) from (select x.choice, count(*) as n from post_tryon_votes x where x.post_id = o.id group by x.choice) z) end,
          'reports', (select count(*) from reports x where x.target_type = 'post' and x.target_id = o.id),
          'open_report', (select x.id from reports x where x.target_type = 'post' and x.target_id = o.id and x.handled_at is null order by x.created_at desc limit 1),
          'piece', coalesce((select x.title from wishlist_items x where x.id = o.wishlist_item_id), (select x.title from vault_items x where x.id = o.vault_item_id)),
          'hide_action', (select a.id from moderation_actions a where a.target_type = 'post' and a.target_id = o.id and a.action = 'hide' and not exists (select 1 from moderation_actions u where u.undoes_action_id = a.id) order by a.created_at desc limit 1))
        into v
      from posts o join profiles p on p.id = o.user_id where o.id = v_id;
    when 'wish' then
      select jsonb_build_object('id', w.id, 'user_id', w.user_id, 'username', p.username, 'at', w.created_at, 'title', w.title, 'shop', w.merchant_name, 'url', w.merchant_url, 'price', w.price_min, 'currency', w.currency, 'image', w.image_url,
          'last_price', k.last_price, 'last_currency', k.last_currency, 'last_seen_on', k.last_seen_on, 'stock', k.stock_state, 'stock_on', k.stock_on,
          'alert', coalesce(a.notify_price_drop, false), 'restock', coalesce(a.notify_restock, false), 'target', a.target_price, 'target_currency', a.target_currency,
          'collections', (select coalesce(jsonb_agg(c.name order by c.name), '[]'::jsonb) from collection_items i join collections c on c.id = i.collection_id where i.wishlist_item_id = w.id),
          'friends', p.wishes_shown_to_friends)
        into v
      from wishlist_items w join profiles p on p.id = w.user_id left join wish_watches a on a.wishlist_item_id = w.id left join wish_tracking k on k.wishlist_item_id = w.id where w.id = v_id;
    when 'purchase' then
      select jsonb_build_object('id', b.id, 'user_id', b.user_id, 'username', p.username, 'at', b.created_at, 'title', b.title, 'image', b.image_url, 'category', b.category, 'friends', b.friends_see is distinct from false and p.vault_shown_to_friends,
          'shop', m.merchant_name, 'network', x.network, 'reported_at', x.reported_at,
          'state', case when x.state = 'returned' then 'returned' when b.verified then 'verified' when b.reported then 'reported' else 'manual' end)
        into v
      from vault_items b join profiles p on p.id = b.user_id left join product_matches m on m.id = b.product_match_id
        left join lateral (select y.* from reported_purchases y where y.vault_item_id = b.id order by y.reported_at desc limit 1) x on true
      where b.id = v_id;
      if v is null then
        select jsonb_build_object('id', x.id, 'user_id', x.user_id, 'username', p.username, 'at', x.reported_at, 'title', m.product_name, 'image', m.image_url, 'category', null, 'friends', false,
            'shop', m.merchant_name, 'network', x.network, 'reported_at', x.reported_at, 'state', case x.state when 'returned' then 'returned' else 'to_confirm' end)
          into v
        from reported_purchases x join profiles p on p.id = x.user_id left join product_matches m on m.id = x.product_match_id where x.id = v_id and x.vault_item_id is null;
      end if;
    when 'report' then
      select * into r from reports x where x.id = v_id;
      if r.id is null then return null; end if;
      v := jsonb_build_object('id', r.id, 'target_type', r.target_type, 'target_id', r.target_id, 'handled_at', r.handled_at,
        'first_at', (select min(x.created_at) from reports x where x.target_type = r.target_type and x.target_id = r.target_id and (x.handled_at is null) = (r.handled_at is null)),
        'people', (select count(distinct x.reporter_id) from reports x where x.target_type = r.target_type and x.target_id = r.target_id and (x.handled_at is null) = (r.handled_at is null)),
        'reasons', (select jsonb_object_agg(z.reason, z.n) from (select x.reason, count(*) as n from reports x where x.target_type = r.target_type and x.target_id = r.target_id and (x.handled_at is null) = (r.handled_at is null) group by x.reason) z),
        'notes', (select coalesce(jsonb_agg(x.note order by x.created_at) filter (where x.note is not null), '[]'::jsonb) from (select * from reports y where y.target_type = r.target_type and y.target_id = r.target_id and (y.handled_at is null) = (r.handled_at is null) order by y.created_at desc limit 20) x),
        'actions', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'action', a.action, 'reason', a.reason, 'at', a.created_at, 'automatic', a.automatic, 'undone', exists (select 1 from moderation_actions u where u.undoes_action_id = a.id)) order by a.created_at desc), '[]'::jsonb)
          from (select * from moderation_actions y where y.target_type = r.target_type and y.target_id = r.target_id order by y.created_at desc limit 10) a));
      -- Le seul contenu signalé, jamais ce qui l'entoure.
      v := v || coalesce(case r.target_type
        when 'user' then (select jsonb_build_object('user_id', p.id, 'username', p.username, 'text', p.bio, 'images', jsonb_build_array(p.avatar_url), 'at', p.created_at) from profiles p where p.id = r.target_id)
        when 'post' then (select jsonb_build_object('user_id', o.user_id, 'username', p.username, 'text', o.caption, 'hidden_at', o.hidden_at, 'at', o.created_at,
            'images', (select coalesce(jsonb_agg(x.url), '[]'::jsonb) from (select coalesce(o.media_url, o.media_thumb_url) as url, -1 as position union all select m.media_url, m.position from post_media m where m.post_id = o.id order by position) x where x.url is not null))
          from posts o join profiles p on p.id = o.user_id where o.id = r.target_id)
        when 'comment' then (select jsonb_build_object('user_id', c.user_id, 'username', p.username, 'text', c.body, 'hidden_at', c.hidden_at, 'at', c.created_at, 'images', '[]'::jsonb) from comments c join profiles p on p.id = c.user_id where c.id = r.target_id)
        when 'piece' then (select jsonb_build_object('user_id', s.sender_id, 'username', p.username, 'text', s.title, 'hidden_at', s.hidden_at, 'at', s.created_at, 'images', jsonb_build_array(coalesce(s.image_url, s.image_thumb_url))) from piece_sends s join profiles p on p.id = s.sender_id where s.id = r.target_id)
        when 'message' then (select jsonb_build_object('user_id', m.sender_id, 'username', p.username, 'text', m.body, 'piece', m.wish_title, 'hidden_at', m.hidden_at, 'at', m.created_at, 'images', jsonb_build_array(m.wish_image_url),
            'deleted', m.deleted_at is not null, 'tryon', exists (select 1 from tryon_shares t where t.message_id = m.id)) from messages m join profiles p on p.id = m.sender_id where m.id = r.target_id)
        when 'collection' then (select jsonb_build_object('user_id', c.user_id, 'username', p.username, 'text', c.name, 'hidden_at', c.hidden_at, 'at', c.created_at, 'images', '[]'::jsonb, 'items', (select count(*) from collection_items i where i.collection_id = c.id)) from collections c join profiles p on p.id = c.user_id where c.id = r.target_id)
      end, '{"gone": true}'::jsonb);
      v := v || jsonb_build_object('suspended', exists (select 1 from suspensions s where s.user_id = (v ->> 'user_id')::uuid));
    when 'subscription' then
      select jsonb_build_object('id', d.original_transaction_id, 'user_id', d.user_id, 'username', p.username, 'formula', d.entitlement, 'ends_at', d.ends_at, 'will_renew', d.will_renew, 'renews_as', d.renews_as, 'revoked_at', d.revoked_at,
          'at', (select min(t.started_at) from apple_transactions t where t.original_transaction_id = p_ref and t.environment = 'Production'))
        into v
      from apple_transactions d join profiles p on p.id = d.user_id where d.original_transaction_id = p_ref and d.environment = 'Production' order by d.started_at desc, d.transaction_id desc limit 1;
    when 'tryon_report' then
      select jsonb_build_object('id', t.id, 'user_id', t.user_id, 'username', p.username, 'at', t.created_at, 'reason', t.reason, 'comment', t.comment, 'piece', w.title, 'image', w.image_url)
        into v
      from tryon_reports t join profiles p on p.id = t.user_id left join wishlist_items w on w.id = t.item_id where t.id = v_id;
    when 'removal' then
      -- Le nom et l'adresse e-mail ne sont pas ici : ils se demandent à part, avec un code.
      select to_jsonb(x) - array['contact_email', 'contact_name'] into v from removal_requests x where x.id = v_id;
    else v := null;
  end case;
  return v;
end;
$$;

-- ---- 7. Les coûts d'un mois ----

create or replace function admin_costs(p_month date)
returns jsonb
language sql
stable
set search_path = pg_catalog, public, pg_temp
as $$
  with bornes as (
    select (date_trunc('month', p_month::timestamp) at time zone 'Europe/Paris') as debut, ((date_trunc('month', p_month::timestamp) + interval '1 month') at time zone 'Europe/Paris') as fin
  ),
  recherches as (
    select s.user_id, count(*) as n, sum(case when s.lens_from_cache or s.source_platform = 'text' then 0 else 1 end + coalesce(s.shopping_calls, 0)) as appels
    from product_searches s, bornes b where s.created_at >= b.debut and s.created_at < b.fin group by s.user_id
  ),
  essais as (
    select e.user_id, count(*) filter (where e.mode = 'photo') as photos, count(*) filter (where e.mode = 'video') as videos, coalesce(sum(e.seconds) filter (where e.mode = 'direct'), 0) as secondes, coalesce(sum(e.cost_usd), 0) as cout
    from tryon_events e, bornes b where e.created_at >= b.debut and e.created_at < b.fin and e.status = 'succeeded' group by e.user_id
  ),
  membres as (
    select coalesce(r.user_id, e.user_id) as user_id, coalesce(r.n, 0) as recherches, coalesce(r.appels, 0) as appels, coalesce(e.photos, 0) as photos, coalesce(e.videos, 0) as videos, coalesce(e.secondes, 0) as secondes, coalesce(e.cout, 0) as cout
    from recherches r full join essais e on e.user_id = r.user_id
  )
  select jsonb_build_object(
    'calls', (select count(*) from serpapi_calls c, bornes b where c.called_at >= b.debut and c.called_at < b.fin and c.released_at is null),
    'failures_today', (select count(*) from product_searches s where s.created_at >= (date_trunc('day', clock_timestamp() at time zone 'Europe/Paris') at time zone 'Europe/Paris') and (s.outcome = 'failure' or s.status = 'failed')),
    'searches', (select coalesce(sum(m.recherches), 0) from membres m),
    'photos', (select coalesce(sum(m.photos), 0) from membres m),
    'videos', (select coalesce(sum(m.videos), 0) from membres m),
    'live_seconds', (select coalesce(sum(m.secondes), 0) from membres m),
    'tryon_usd', (select coalesce(sum(m.cout), 0) from membres m),
    'members', (select coalesce(jsonb_agg(jsonb_build_object('user_id', x.user_id, 'username', x.username, 'calls', x.appels, 'searches', x.recherches, 'photos', x.photos, 'videos', x.videos, 'live_seconds', x.secondes, 'usd', x.cout) order by x.appels desc, x.cout desc, x.username), '[]'::jsonb)
      from (select m.*, p.username from membres m join profiles p on p.id = m.user_id order by m.appels desc, m.cout desc, p.username limit 20) x)
  );
$$;

do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p join pg_namespace s on s.oid = p.pronamespace
    where s.nspname = 'public' and p.proname in ('admin_find', 'admin_email', 'admin_reported_member', 'admin_member', 'admin_list', 'admin_lock', 'admin_object', 'admin_costs')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end;
$$;

notify pgrst, 'reload schema';
