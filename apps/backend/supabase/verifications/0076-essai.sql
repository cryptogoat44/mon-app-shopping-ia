-- Essai de la migration 0076 (« pièces qui plaisent » : sa case, la majorité, 3
-- mois, 50 membres soustraction comprise). À lancer sur une base d'ESSAI
-- seulement (jamais spotto-prod) : tout se passe dans une transaction annulée à
-- la fin, rien ne reste. Résultat attendu : « ESSAI 0076 : tout est bon » dans
-- les messages, et aucune erreur. (0066-essai.sql, lui, vaut AVANT 0076.)
begin;

-- Un membre note une recherche ce jour-là ; sert aux parties 4 et 5.
create function pg_temp.note(p_user uuid, p_day date, p_piece text, p_brand text, p_category text, p_price numeric, p_country text) returns void language sql as $$
  select usage_event_record(p_user, array['pieces-qui-plaisent-2026-12-30'], 'recherche', p_day, md5(p_piece) || md5(p_piece), p_piece, p_brand, p_category, p_price, 'EUR', p_country, null, 3);
$$;

-- Tout ce qu'on peut trouver par soustraction dans les tendances publiées d'un
-- mois : le plus petit groupe non vide. Écrit autrement que la migration (une
-- table des groupes publiés, puis chaque paire et chaque sorte de morceaux).
create function pg_temp.smallest_deduced(p_month date) returns integer language plpgsql as $$
declare
  v_least integer := null;
  v_found integer;
  l record;
  s record;
begin
  create temp table e on commit drop as
    select u.id, u.user_id, u.kind as action, u.brand, u.category, u.country, u.piece_key,
           case when u.price >= 1000 then '1000 EUR et plus' when u.price >= 500 then '500 à 999,99 EUR' when u.price >= 200 then '200 à 499,99 EUR' when u.price >= 100 then '100 à 199,99 EUR'
                when u.price >= 50 then '50 à 99,99 EUR' when u.price >= 25 then '25 à 49,99 EUR' when u.price < 25 then 'moins de 25 EUR' end as band
      from usage_events u where u.day >= p_month and u.day < p_month + interval '1 month';
  create temp table g on commit drop as
    select t.id as cell, t.dimension, e.id, e.user_id from usage_trends t join e on e.action = t.action
      and (t.brand is null or t.brand = e.brand) and (t.category is null or t.category = e.category) and (t.country is null or t.country = e.country)
      and (t.price_band is null or t.price_band = e.band) and (t.piece_key is null or t.piece_key = e.piece_key)
      where t.month = p_month;
  for l in select distinct cell from g loop
    for s in select x.cell, x.dimension from (select distinct cell, dimension from g where cell <> l.cell) x
        where not exists (select 1 from g y where y.cell = x.cell and y.id not in (select id from g where cell = l.cell)) loop
      -- Membres du grand qui ne sont pas du tout dans le petit ; puis ceux qui ont fait autre chose.
      select count(distinct user_id) into v_found from g where cell = l.cell and user_id not in (select user_id from g where cell = s.cell);
      if v_found > 0 then v_least := least(v_least, v_found); end if;
      select count(distinct user_id) into v_found from g where cell = l.cell and id not in (select id from g where cell = s.cell);
      if v_found > 0 then v_least := least(v_least, v_found); end if;
      -- Le grand moins tous ses morceaux publiés de la même sorte que ce petit-là.
      select count(distinct user_id) into v_found from g where cell = l.cell and id not in (
        select o.id from g o where o.dimension = s.dimension and o.cell <> l.cell
          and not exists (select 1 from g y where y.cell = o.cell and y.id not in (select id from g where cell = l.cell)));
      if v_found > 0 then v_least := least(v_least, v_found); end if;
    end loop;
  end loop;
  drop table e;
  drop table g;
  return coalesce(v_least, 0);
end;
$$;

do $$
declare
  v_text constant text[] := array['pieces-qui-plaisent-2026-12-30'];
  v_today date := (clock_timestamp() at time zone 'Europe/Paris')::date;
  -- Le mois dernier et celui d'avant : toujours terminés, et entiers malgré la purge à 3 mois.
  v_month date := (date_trunc('month', v_today::timestamp) - interval '2 months')::date;
  v_key text := repeat('a', 64);
  m uuid[] := array(select gen_random_uuid() from generate_series(1, 260));
  a uuid;
  v_count integer;
  v_published integer := 0;
  i integer;
  v_round integer;
begin
  delete from usage_trends;
  delete from usage_trend_months;
  delete from usage_events;
  insert into auth.users (id, email) select id, 'essai76-' || n || '@exemple.invalid' from unnest(m) with ordinality t(id, n);
  a := m[1];

  -- 1. Sa case, et elle seule ; seulement un membre connu comme majeur.
  insert into consents (user_id, type, granted_at, document_version, created_at) values
    (a, 'analytics', now() - interval '90 days', 'statistiques-2026-12-30', now() - interval '90 days'),
    (a, 'analytics', now() - interval '80 days', v_text[1], now() - interval '80 days');
  insert into tryon_profiles (user_id, age_status, age_checked_at) values (a, 'adult', now());
  assert usage_consent_day(a, v_text) is null, 'les statistiques d''usage n''ouvrent jamais les pièces';
  insert into consents (user_id, type, granted_at, document_version, created_at) values (a, 'piece_trends', now() - interval '70 days', v_text[1], now() - interval '70 days');
  assert usage_consent_day(a, v_text) is not null, 'sa case, majeur : oui';
  insert into consents (user_id, type, revoked_at, document_version, created_at) values (a, 'analytics', now(), 'statistiques-2026-12-30', now());
  assert usage_consent_day(a, v_text) is not null, 'retirer les statistiques d''usage ne touche pas aux pièces';
  update tryon_profiles set age_status = 'minor' where user_id = a;
  assert usage_consent_day(a, v_text) is null, 'mineur : non';
  delete from tryon_profiles where user_id = a;
  assert usage_consent_day(a, v_text) is null, 'âge inconnu : non';
  assert not usage_event_record(a, v_text, 'recherche', v_today, v_key, 'Veste', null, null, null, null, 'FR', null, 3), 'âge inconnu : aucune ligne';
  insert into tryon_profiles (user_id, age_status, age_checked_at) values (a, 'adult', now());
  insert into consents (user_id, type, revoked_at, document_version, created_at) values (a, 'piece_trends', now(), v_text[1], now());
  assert usage_consent_day(a, v_text) is null, 'retiré : non';

  -- 2. Tous les autres : majeurs, d'accord depuis longtemps.
  insert into tryon_profiles (user_id, age_status, age_checked_at) select id, 'adult', now() from unnest(m[2:]) id;
  insert into consents (user_id, type, granted_at, document_version, created_at)
    select id, 'piece_trends', now() - interval '150 days', v_text[1], now() - interval '150 days' from unnest(m[2:]) id;
  set local role service_role;

  -- 3. Trois mois : la purge, et un mois calculé AVANT que son premier jour ne parte.
  insert into usage_events (user_id, kind, day) values
    (m[2], 'recherche', (v_today - interval '3 months')::date - 1),
    (m[2], 'recherche', (v_today - interval '3 months')::date),
    (a, 'recherche', v_today);
  perform usage_events_purge(3, v_text);
  assert (select array_agg(day) from usage_events) = array[(v_today - interval '3 months')::date], 'plus de 3 mois, ou accord retiré : effacé';
  delete from usage_events;
  -- Un mois est calculable dès le 4 du mois suivant ; ses lignes du 1er restent jusqu'au 1er du troisième mois d'après.
  assert (v_month + interval '3 months')::date - ((v_month + interval '1 month')::date + 3) >= 55, 'au moins 55 jours de marge pour un serveur endormi';
  -- Un mois déjà entamé par la purge n'est jamais calculé.
  for i in 2..80 loop
    insert into usage_events (user_id, kind, day) values (m[i], 'recherche', (date_trunc('month', v_today - interval '3 months') + interval '1 month - 1 day')::date);
  end loop;
  perform usage_trends_compute(v_text, 3);
  assert not exists (select 1 from usage_trends where month < (v_today - interval '3 months')::date), 'un mois incomplet n''est jamais publié';
  reset role;
  delete from usage_trends;
  delete from usage_trend_months;
  delete from usage_events;

  -- 4. La soustraction. Marque Alpha : membres 2 à 121 (120), dont 100 en France et 20 en Belgique.
  -- Marque Beta : membres 122 à 181 (60), en France, tous des sacs, comme 3 sacs Alpha. Un seul autre pays.
  for i in 2..121 loop
    perform pg_temp.note(m[i], v_month + 2, 'Veste nuage', 'Alpha', 'Vestes et manteaux', 90, case when i <= 101 then 'FR' else 'BE' end);
    if i <= 4 then perform pg_temp.note(m[i], v_month + 3, 'Sac lune', 'Alpha', 'Sacs', 90, 'FR'); end if;
  end loop;
  for i in 122..181 loop perform pg_temp.note(m[i], v_month + 4, 'Sac soleil', 'Beta', 'Sacs', 300, 'FR'); end loop;
  set local role service_role;
  assert usage_trends_compute(v_text, 3, (v_month + interval '1 month')::date + 2) = 0, 'le 3 : trop tôt';
  assert usage_trends_compute(v_text, 3, (v_month + interval '1 month')::date + 3) = 1, 'le 4 : calculé';
  reset role;
  assert exists (select 1 from usage_trends where dimension = 'ensemble' and members = 150 and events = 150), '180 membres et 183 lignes, à la cinquantaine en dessous';
  assert exists (select 1 from usage_trends where dimension = 'marque' and brand = 'Alpha' and members = 100), 'Alpha : 120, 60 ailleurs : publiée';
  assert not exists (select 1 from usage_trends where dimension = 'pays'), 'France 160 : « ensemble moins France » montrerait 20 membres : cachée';
  assert not exists (select 1 from usage_trends where dimension = 'marque_pays' and brand = 'Alpha'), '« Alpha moins Alpha en France » montrerait 20 membres : caché';
  assert exists (select 1 from usage_trends where dimension = 'categorie' and category = 'Sacs' and members = 50) and not exists (select 1 from usage_trends where brand = 'Beta'),
    'Beta, 60 membres, ne vend que des sacs : « Sacs moins Beta » montrerait 3 membres : les sacs, sans Beta';
  assert not exists (select 1 from usage_trends where piece_name = 'Sac lune'), '3 membres : jamais';
  v_count := pg_temp.smallest_deduced(v_month);
  assert v_count = 0 or v_count >= 50, format('groupe de %s retrouvé par soustraction', v_count);

  -- 5. Au hasard, trente mois différents : rien de plus petit que 50 ne se déduit, et il reste des tendances à lire.
  for v_round in 1..30 loop
    perform setseed(v_round / 31.0);
    delete from usage_trends;
    delete from usage_trend_months;
    delete from usage_events;
    insert into usage_events (user_id, kind, day, piece_key, piece_name, brand, category, price, currency, country)
      select m[2 + floor(random() * (59 + 200 * random()))::integer], 'recherche', v_month + floor(random() * 28)::integer, md5(p.n::text) || md5(p.n::text), 'Pièce ' || p.n,
             case p.n % 4 when 0 then 'Alpha' when 1 then 'Beta' when 2 then 'Gamma' end, case p.n % 3 when 0 then 'Sacs' when 1 then 'Robes' end, 20 + 60 * (p.n % 3), 'EUR',
             (array['FR', 'FR', 'FR', 'FR', 'FR', 'FR', 'BE', 'BE', 'CH', null])[1 + floor(random() * 10)::integer]
      from (select floor(9 * random() * random())::integer as n from generate_series(1, 150 + 40 * v_round)) p
      on conflict do nothing;
    perform usage_trends_compute(v_text, 3);
    v_count := pg_temp.smallest_deduced(v_month);
    assert v_count = 0 or v_count >= 50, format('tirage %s : groupe de %s retrouvé par soustraction', v_round, v_count);
    assert not exists (select 1 from usage_trends where members < 50 or members % 50 <> 0 or events % 50 <> 0), 'des cinquantaines, 50 au moins';
    v_published := v_published + (select count(*) from usage_trends where dimension <> 'ensemble');
  end loop;
  assert v_published > 60, format('trop peu de tendances : %s', v_published);

  -- 6. La base refuse elle-même un nombre plus fin que la cinquantaine.
  begin
    insert into usage_trends (month, action, dimension, members, events) values (v_month, 'clic_boutique', 'ensemble', 60, 100);
    raise exception 'accepté à tort';
  exception when check_violation then null; end;

  raise notice 'ESSAI 0076 : tout est bon (% lignes publiées dans les tirages)', v_published;
end;
$$;
rollback;
