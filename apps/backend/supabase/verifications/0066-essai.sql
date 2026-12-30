-- Essai de la migration 0066 (statistiques d'usage : accord, détail, retrait,
-- purge, seuil de 50 membres, mois figés). À lancer sur une base d'ESSAI
-- seulement (jamais spotto-prod) : tout se passe dans une transaction annulée à
-- la fin, rien ne reste. Résultat attendu : « ESSAI 0066 : tout est bon » dans
-- les messages, et aucune erreur. ⚠️ AVANT la migration 0076 : après elle, c'est
-- 0076-essai.sql (l'accord a sa propre case, les nombres un arrondi plus grand).
begin;
do $$
declare
  v_new constant text[] := array['statistiques-pieces-2026-12-30'];
  v_old constant text := 'statistiques-2026-09-30';
  v_today date := (clock_timestamp() at time zone 'Europe/Paris')::date;
  -- L'avant-dernier mois : toujours terminé, et toujours calculable.
  v_month date := (date_trunc('month', v_today::timestamp) - interval '2 months')::date;
  v_key text := repeat('a', 64);
  v_rare text := repeat('b', 64);
  m uuid[] := array(select gen_random_uuid() from generate_series(1, 63));
  a uuid;
  v_before text;
  v_count integer;
  r record;
  i integer;
begin
  -- La base d'essai doit être vide de statistiques (la transaction remettra tout).
  delete from usage_trends;
  delete from usage_trend_months;
  delete from usage_events;
  insert into auth.users (id, email) select id, 'essai66-' || n || '@exemple.invalid' from unnest(m) with ordinality t(id, n);
  a := m[1];

  -- Le serveur, avec ses seuls droits, à partir d'ici (sauf mention).
  set local role service_role;

  -- 1. L'accord, relu par la base à chaque écriture.
  assert not usage_event_record(a, v_new, 'recherche', v_today, v_key, 'Veste', null, null, null, null, 'FR', null, 12), 'jamais répondu : rien';
  insert into consents (user_id, type, granted_at, document_version, created_at) values (a, 'analytics', v_month - 30, v_old, v_month - 30);
  assert not usage_event_record(a, v_new, 'recherche', v_today, v_key, 'Veste', null, null, null, null, 'FR', null, 12), 'ancien texte : rien';
  insert into consents (user_id, type, granted_at, document_version, created_at)
    select id, 'analytics', v_month - 20, v_new[1], v_month - 20 from unnest(m) id;
  assert usage_event_record(a, v_new, 'recherche', v_today, v_key, 'Veste', null, null, 90, 'EUR', 'FR', null, 12), 'nouveau texte : écrit';
  assert not usage_event_record(a, v_new, 'recherche', v_today, v_key, 'Veste', null, null, 90, 'EUR', 'FR', null, 12), 'le même jour, la même pièce : une seule ligne';
  assert usage_event_record(a, v_new, 'clic_boutique', v_today, v_key, 'Veste', null, null, 90, 'EUR', 'FR', null, 12), 'autre action : une ligne';
  assert usage_event_record(a, v_new, 'achat', v_today, v_key, 'Veste', null, null, 90, 'EUR', 'FR', 'membre', 12), 'achat du membre';
  assert usage_event_record(a, v_new, 'achat', v_today, null, null, null, null, null, null, null, 'reseau', 12), 'achat du réseau : la date seulement';
  assert not usage_event_record(a, v_new, 'achat', v_today, null, null, null, null, null, null, null, 'reseau', 12), 'achat du réseau : une ligne par jour';
  assert not usage_event_record(a, v_new, 'recherche', v_today + 1, v_key, null, null, null, null, null, null, null, 12), 'jour futur';
  assert not usage_event_record(a, v_new, 'recherche', (v_today - interval '13 months')::date, v_key, null, null, null, null, null, null, null, 12), 'trop ancien';
  assert not usage_event_record(a, v_new, 'recherche', v_month - 25, v_key, null, null, null, null, null, null, null, 12), 'avant l''accord';
  assert (select count(*) from usage_events) = 4, 'quatre lignes en tout';

  -- 2. Ce que la table refuse.
  begin
    perform usage_event_record(a, v_new, 'achat', v_today - 1, v_key, 'Veste', null, null, null, null, null, 'reseau', 12);
    raise exception 'accepté à tort';
  exception when check_violation then null; end;
  begin
    perform usage_event_record(a, v_new, 'recherche', v_today - 1, v_key, 'Veste', null, null, 90, null, null, null, 12);
    raise exception 'accepté à tort';
  exception when check_violation then null; end;
  begin
    perform usage_event_record(a, v_new, 'essayage', v_today - 1, 'https://boutique.exemple/p', null, null, null, null, null, null, null, 12);
    raise exception 'accepté à tort';
  exception when check_violation then null; end;

  -- 3. Le retrait efface tout le détail et arrête la collecte ; l'ancien texte ne la rouvre pas.
  insert into consents (user_id, type, revoked_at, document_version, created_at) values (a, 'analytics', v_today - 3, v_old, v_today - 3);
  assert not usage_event_record(a, v_new, 'essayage', v_today, v_key, 'Veste', null, null, null, null, 'FR', null, 12), 'retiré : rien';
  assert usage_events_forget(a) = 4 and usage_events_forget(a) = 0, 'détail effacé';
  insert into consents (user_id, type, granted_at, document_version, created_at) values (a, 'analytics', v_today - 2, v_old, v_today - 2);
  assert usage_consent_day(a, v_new) is null, 'un accord sur l''ancien texte ne rouvre rien';
  insert into consents (user_id, type, granted_at, document_version, created_at) values (a, 'analytics', v_today - 1, v_new[1], v_today - 1);
  insert into consents (user_id, type, revoked_at, document_version, created_at) values (a, 'analytics', v_today - 1, v_new[1], v_today - 1);
  assert usage_consent_day(a, v_new) is null, 'accord et refus au même instant : refus';

  -- 4. La purge : plus de 12 mois, et tout membre sans accord.
  insert into usage_events (user_id, kind, day, country) values
    (a, 'recherche', v_today - 5, 'FR'),
    (m[2], 'recherche', (v_today - interval '12 months')::date - 1, 'FR'),
    (m[2], 'recherche', (v_today - interval '12 months')::date, 'FR');
  perform usage_events_purge(12, v_new);
  assert (select count(*) from usage_events) = 1 and (select min(day) from usage_events) = (v_today - interval '12 months')::date, 'purge';
  delete from usage_events;

  -- 5. Les tendances. Membres 2 à 58 (57) : la même pièce, marque Alpha. Parmi
  -- eux, 49 en France, 8 en Belgique. Membres 2 à 50 (49) : marque Beta.
  -- Membres 2 à 51 (50) : un clic, 30 EUR, deux pièces.
  for i in 2..58 loop
    assert usage_event_record(m[i], v_new, 'recherche', v_month + 2, v_key, 'Veste nuage', 'Alpha', 'Vestes et manteaux', 1200, 'EUR', case when i <= 50 then 'FR' else 'BE' end, null, 12), 'recherche';
  end loop;
  for i in 2..50 loop
    perform usage_event_record(m[i], v_new, 'recherche', v_month + 3, v_rare, 'Robe rare', 'Beta', 'Robes', 80, 'EUR', null, null, 12);
  end loop;
  for i in 2..51 loop
    perform usage_event_record(m[i], v_new, 'clic_boutique', v_month + 4, v_key, 'Veste nuage', 'Alpha', null, 30, 'EUR', 'FR', null, 12);
    perform usage_event_record(m[i], v_new, 'clic_boutique', v_month + 4, v_rare, 'Robe rare', 'Beta', null, 30, 'EUR', 'FR', null, 12);
  end loop;
  -- 50 achats dits par les membres, 49 par le réseau : jamais additionnés.
  for i in 2..51 loop
    perform usage_event_record(m[i], v_new, 'achat', v_month + 5, v_key, 'Veste nuage', 'Alpha', null, null, null, 'FR', 'membre', 12);
    if i <= 50 then perform usage_event_record(m[i], v_new, 'achat', v_month + 5, null, null, null, null, null, null, null, 'reseau', 12); end if;
  end loop;
  -- Le mois en cours et un mois futur demandé ne donnent rien.
  for i in 2..58 loop perform usage_event_record(m[i], v_new, 'recherche', v_today, v_key, 'Veste nuage', 'Alpha', null, null, null, 'FR', null, 12); end loop;

  -- Avant le 4 du mois suivant : pas encore.
  assert usage_trends_compute(v_new, 12, (v_month + interval '1 month')::date + 2) = 0, 'le 3 : trop tôt';
  assert usage_trends_compute(v_new, 12, (v_month + interval '1 month')::date + 3) = 1, 'le 4 : calculé';
  select * into r from usage_trends where action = 'recherche' and dimension = 'ensemble';
  assert r.members = 50 and r.events = 100, '57 membres et 106 lignes, arrondis à la dizaine en dessous';
  assert (select count(*) from usage_trends where action = 'recherche' and dimension = 'marque') = 1, 'Alpha seule (Beta : 49 membres)';
  assert not exists (select 1 from usage_trends where brand = 'Beta' and action = 'recherche'), '49 membres : jamais';
  assert not exists (select 1 from usage_trends where piece_name = 'Robe rare' and action = 'recherche'), '49 membres : jamais la pièce';
  assert not exists (select 1 from usage_trends where action = 'recherche' and country is not null), '49 en France, 8 en Belgique : aucun pays, seul ou avec la marque';
  assert exists (select 1 from usage_trends where action = 'recherche' and price_band = '1000 EUR et plus'), 'tranche de prix';
  assert exists (select 1 from usage_trends where action = 'clic_boutique' and price_band = '25 à 49,99 EUR' and members = 50 and events = 100), '50 membres : montré';
  assert exists (select 1 from usage_trends where action = 'clic_boutique' and dimension = 'marque_pays' and brand = 'Beta' and country = 'FR' and members = 50 and events = 50), 'marque et pays';
  assert not exists (select 1 from usage_trends where action = 'clic_boutique' and dimension in ('categorie', 'categorie_pays')), '« inconnu » n''est jamais une ligne';
  assert exists (select 1 from usage_trends where action = 'clic_boutique' and dimension = 'piece' and piece_key = v_key and piece_name = 'Veste nuage'), 'pièce';
  assert exists (select 1 from usage_trends where action = 'achat_membre' and dimension = 'ensemble' and members = 50), 'achats des membres';
  assert not exists (select 1 from usage_trends where action = 'achat_reseau'), 'achats du réseau : 49, cachés';
  assert not exists (select 1 from usage_trends where month <> v_month), 'jamais le mois en cours';
  assert (select count(*) from tendances where mois = to_char(v_month, 'YYYY-MM') and action = 'Recherche' and regroupement = 'Marque' and marque = 'Alpha' and membres = 50 and nombre = 50) = 1, 'la vue en français';

  -- 6. Un mois calculé ne bouge plus : ni après un retrait, ni après un ajout tardif.
  select md5(string_agg(t::text, '|' order by t.id)) into v_before from usage_trends t;
  insert into consents (user_id, type, revoked_at, document_version, created_at) values (m[2], 'analytics', now(), v_new[1], now());
  perform usage_events_forget(m[2]);
  for i in 59..63 loop perform usage_event_record(m[i], v_new, 'recherche', v_month + 2, v_rare, 'Robe rare', 'Beta', 'Robes', 80, 'EUR', 'FR', null, 12); end loop;
  assert (select count(distinct user_id) from usage_events where brand = 'Beta' and kind = 'recherche') = 53, 'la marque Beta dépasse 50 après coup';
  assert usage_trends_compute(v_new, 12, (v_month + interval '1 month')::date + 3) = 0, 'déjà calculé';
  assert (select md5(string_agg(t::text, '|' order by t.id)) from usage_trends t) = v_before, 'rien n''a changé';
  -- Les tendances restent quand tout le détail est parti.
  delete from usage_events;
  assert (select md5(string_agg(t::text, '|' order by t.id)) from usage_trends t) = v_before, 'les tendances restent';

  -- 7. La base refuse elle-même un petit groupe, et le serveur ne peut rien changer.
  begin
    insert into usage_trends (month, action, dimension, members, events) values (v_month, 'achat_reseau', 'ensemble', 49, 50);
    raise exception 'accepté à tort';
  exception when check_violation then null; end;
  begin
    insert into usage_trends (month, action, dimension, members, events) values (v_month, 'achat_reseau', 'ensemble', 53, 60);
    raise exception 'accepté à tort';
  exception when check_violation then null; end;
  begin
    delete from usage_trend_months;
    raise exception 'accepté à tort';
  exception when insufficient_privilege then null; end;
  begin
    update usage_trends set members = 60;
    raise exception 'accepté à tort';
  exception when insufficient_privilege then null; end;

  -- 8. Un visiteur ou un compte connecté ne lit rien.
  for r in select x.who, x.what from (values ('anon'), ('authenticated')) w(who) cross join (values ('usage_events'), ('usage_trends'), ('usage_trend_months'), ('tendances')) t(what)
    cross join lateral (select w.who, t.what) x loop
    execute format('reset role; set local role %I', r.who);
    begin
      execute format('select 1 from %I', r.what);
      raise exception 'lisible à tort : % par %', r.what, r.who;
    exception when insufficient_privilege then null; end;
  end loop;
  reset role;

  -- 9. Le compte supprimé : son détail part avec lui.
  insert into usage_events (user_id, kind, day) values (m[3], 'recherche', v_today);
  delete from auth.users where id = m[3];
  select count(*) into v_count from usage_events where user_id = m[3];
  assert v_count = 0, 'compte supprimé';

  raise notice 'ESSAI 0066 : tout est bon';
end;
$$;
rollback;
