-- Essai de la migration 0063 (formules, mois glissant, abonnement, essayage).
-- À lancer sur une base d'ESSAI seulement (jamais spotto-prod) : tout se passe
-- dans une transaction annulée à la fin, rien ne reste. Résultat attendu :
-- « ESSAI 0063 : tout est bon » dans les messages, et aucune erreur.
-- (Depuis 0073, le nombre de recherches des formules payantes est affiché : les
-- deux contrôles concernés acceptent l'un ou l'autre selon qu'elle est passée.)
begin;
do $$
declare
  a uuid := gen_random_uuid();  -- inscrite un 31
  b uuid := gen_random_uuid();  -- abonnée
  c uuid := gen_random_uuid();
  d uuid := gen_random_uuid();  -- abonnée à Vidéo, tout consommé
  e uuid := gen_random_uuid();  -- paie depuis un autre compte
  g uuid := gen_random_uuid();
  h uuid := gen_random_uuid();
  m uuid := gen_random_uuid();  -- supprime son compte
  m2 uuid := gen_random_uuid();  -- son nouveau compte
  m3 uuid := gen_random_uuid();  -- et le suivant
  m4 uuid := gen_random_uuid();
  o uuid := gen_random_uuid();  -- abonnée à Vidéo, à qui l'on offre Miroir
  k uuid := gen_random_uuid();  -- achète à l'instant
  piece uuid := gen_random_uuid();
  f record;
  r record;
  q record;
  v_live uuid;
  v_event uuid;
  v_text text;
  t0 timestamptz := '2031-03-10 15:20:00+01';
  t1 timestamptz := '2031-04-10 15:20:00+02';  -- un mois plus tard
  i integer;
begin
  insert into auth.users (id, email) values (a, 'essai63a@exemple.invalid'), (b, 'essai63b@exemple.invalid'), (c, 'essai63c@exemple.invalid'),
    (d, 'essai63d@exemple.invalid'), (e, 'essai63e@exemple.invalid'), (g, 'essai63g@exemple.invalid'), (h, 'essai63h@exemple.invalid'),
    (m, 'essai63m@exemple.invalid'), (m2, 'essai63n@exemple.invalid'), (k, 'essai63k@exemple.invalid'),
    (m3, 'essai63p@exemple.invalid'), (m4, 'essai63q@exemple.invalid'), (o, 'essai63o@exemple.invalid');
  update profiles set created_at = '2031-01-31 18:00:00+01' where id = a;
  update profiles set created_at = '2031-02-20 09:00:00+01' where id in (b, c, d, e, g, h, m, m2, m3, m4, o);

  -- 1. Mois glissant, à 0 h heure de Paris, sans dérive en fin de mois.
  select * into f from member_formula(a, true, '2031-02-27 12:00+01');
  assert f.formula = 'gratuit' and f.period_start = '2031-01-31 00:00+01' and f.period_end = '2031-02-28 00:00+01', 'période de janvier';
  select * into f from member_formula(a, true, '2031-02-28 00:00+01');
  assert f.period_start = '2031-02-28 00:00+01' and f.period_end = '2031-03-31 00:00+02', 'période de février (dernier jour, puis 31 mars à l''heure d''été)';
  select * into f from member_formula(a, true, '2031-04-15 12:00+02');
  assert f.period_start = '2031-03-31 00:00+02' and f.period_end = '2031-04-30 00:00+02', 'période de mars';
  assert f.searches = 250 and f.photos = 5 and f.videos = 0 and f.live_seconds = 0 and f.searches_shown, 'quotas gratuits';
  select * into f from member_formula(a, true, '2032-01-31 00:00+01');
  assert f.period_start = '2032-01-31 00:00+01', 'un an plus tard';

  -- 2. Bonus : une fois par commande, dans la période en cours seulement.
  select * into r from grant_purchase_bonus(a, 'awin', 'cmd-1', true, '2031-04-15 12:00+02');
  assert r.granted and r.searches = 100 and r.photos = 5, 'bonus accordé';
  select * into r from grant_purchase_bonus(a, 'awin', 'cmd-1', true, '2031-04-16 12:00+02');
  assert not r.granted, 'même commande : une seule fois';
  select * into f from member_formula(a, true, '2031-04-20 12:00+02');
  assert f.searches = 350 and f.photos = 10, 'bonus ajouté';
  select * into f from member_formula(a, true, '2031-05-01 12:00+02');
  assert f.searches = 250 and f.photos = 5, 'jamais reporté';
  -- Un maximum d'achats récompensés, s'il est réglé : la commande est notée, sans rien ajouter.
  update formula_settings set bonus_orders_max = 1 where formula = 'gratuit';
  select * into r from grant_purchase_bonus(a, 'awin', 'cmd-2', true, '2031-05-02 12:00+02');
  assert r.granted and r.searches = 100, 'premier achat de la période';
  select * into r from grant_purchase_bonus(a, 'awin', 'cmd-3', true, '2031-05-03 12:00+02');
  assert r.granted and r.searches = 0 and r.photos = 0, 'au-delà du maximum';
  select * into f from member_formula(a, true, '2031-05-04 12:00+02');
  assert f.searches = 350 and f.photos = 10, 'un seul bonus compté';
  update formula_settings set bonus_orders_max = null where formula = 'gratuit';

  -- 3. Abonnement : liaison à un seul membre, ancien message ignoré, changement de formule.
  assert subscription_apply(b, '1001', '1', 'p.video', 'video', t0, t1, null, true, null, 'Production', t0) = 'applied', 'achat';
  assert subscription_apply(c, '1001', '1', 'p.video', 'video', t0, t1, null, true, null, 'Production', t0) = 'other_member', 'autre compte';
  assert subscription_apply(null, '9999', '9', 'p.video', 'video', t0, t1, null, true, null, 'Production', t0) = 'unknown', 'inconnu';
  assert subscription_apply(null, '1001', '1', 'p.video', 'video', t0, t1, null, false, null, 'Production', t0 - interval '1 day') = 'stale', 'message ancien';
  select * into f from member_formula(b, true, t0 + interval '1 day');
  assert f.formula = 'video' and f.period_start = t0 and f.searches = 500 and f.searches_shown = (to_regclass('public.member_country') is not null) and f.photos = 100 and f.videos = 30 and f.live_seconds = 0 and f.will_renew and f.paid, 'formule vidéo';
  select * into f from member_formula(b, false, t0 + interval '1 day');
  assert f.formula = 'gratuit', 'abonnements coupés';
  assert subscription_apply(null, '1001', '2', 'p.miroir', 'miroir', t0 + interval '2 days', t1 + interval '2 days', null, true, null, 'Production', t0 + interval '2 days') = 'applied', 'passage au miroir';
  assert (select ends_at = t0 + interval '2 days' from apple_periods(b) where entitlement = 'video'), 'la vidéo s''arrête au passage au miroir';
  select * into f from member_formula(b, true, t0 + interval '3 days');
  assert f.formula = 'miroir' and f.period_start = t0 + interval '2 days' and f.photos = 200 and f.videos = 50 and f.live_seconds = 1800, 'formule miroir';
  -- Terminé : gratuit, et le mois repart de la fin de l'abonnement.
  select * into f from member_formula(b, true, t1 + interval '2 days 1 hour');
  assert f.formula = 'gratuit' and f.period_start = t1 + interval '2 days', 'fin d''abonnement';
  -- Un droit donné à la main : ses quotas, sur le mois du membre.
  insert into member_entitlements (user_id, entitlement, expires_at, source) values (h, 'miroir', t0 + interval '5 days', 'manuel');
  select * into f from member_formula(h, true, t0 + interval '1 day');
  assert f.formula = 'miroir' and f.period_start = '2031-02-20 00:00+01' and f.period_end = '2031-03-20 00:00+01' and f.will_renew is null and not f.paid, 'droit donné à la main';
  -- Donné par-dessus une formule moins haute payée chez Apple : la formule offerte est montrée, et le prélèvement reste dit.
  assert subscription_apply(o, '1003', '60', 'p.video', 'video', t0, t1, null, true, null, 'Production', t0) = 'applied', 'vidéo de o';
  insert into member_entitlements (user_id, entitlement, expires_at, source) values (o, 'miroir', t0 + interval '5 days', 'manuel');
  select * into f from member_formula(o, true, t0 + interval '1 day');
  assert f.formula = 'miroir' and f.paid and f.will_renew is null and f.period_start = '2031-02-20 00:00+01', 'miroir offert, vidéo payée';
  select * into f from member_formula(o, true, t0 + interval '6 days');
  assert f.formula = 'video' and f.paid and f.will_renew and f.period_start = t0, 'le cadeau fini, la vidéo payée';
  select * into f from member_formula(o, false, t0 + interval '1 day');
  assert f.formula = 'gratuit' and not f.paid, 'abonnements coupés : rien de payé';

  -- 4. Recherches : le compteur suit la période.
  for i in 1..3 loop
    insert into product_searches (user_id, source_platform, method, status, created_at) values (b, 'photo', 'manual_screenshot', 'completed', t0 + interval '3 days');
  end loop;
  insert into product_searches (user_id, source_platform, method, status, created_at) values (b, 'photo', 'manual_screenshot', 'completed', t0);
  select * into q from serpapi_quota_v3(100000, 100000, 1, b, true, true, 30, null, t0 + interval '4 days');
  assert q.allowed and q.user_month_count = 4 and q.formula = 'miroir' and q.user_month_cap = 500 and q.user_month_shown = (to_regclass('public.member_country') is not null), 'recherches de la période';
  assert (select searches = 4 and search_calls = 1 from member_usage where user_id = b and period_start = t0 + interval '2 days'), 'consommation écrite';
  update formula_settings set searches = 3 where formula = 'miroir';
  select * into q from serpapi_quota_v3(100000, 100000, 1, b, true, true, 30, null, t0 + interval '4 days');
  assert not q.allowed and q.refused_by = 'user_month' and q.user_month_cap = 3 and q.month_resets_on = ((t1 + interval '2 days') at time zone 'Europe/Paris')::date, 'quota réglé à la main, effet immédiat';
  update formula_settings set searches = 500 where formula = 'miroir';
  -- La part du jour : 50 recherches passent, la 51e est refusée.
  insert into product_searches (user_id, source_platform, method, status, created_at)
    select g, 'photo', 'manual_screenshot', 'completed', '2031-03-14 10:00+01'::timestamptz + n * interval '1 minute' from generate_series(1, 49) n;
  select * into q from serpapi_quota_v3(100000, 100000, 1, g, false, true, 0, null, '2031-03-14 12:00+01');
  assert q.allowed and q.user_day_count = 49 and q.user_day_cap = 50, 'la 50e recherche du jour passe';
  insert into product_searches (user_id, source_platform, method, status, created_at) values (g, 'photo', 'manual_screenshot', 'completed', '2031-03-14 11:00+01');
  select * into q from serpapi_quota_v3(100000, 100000, 1, g, true, true, 0, null, '2031-03-14 12:00+01');
  assert not q.allowed and q.refused_by = 'user' and q.reservation_id is null, 'la 51e est refusée';
  select * into q from serpapi_quota_v3(100000, 100000, 1, g, false, true, 0, null, '2031-03-15 12:00+01');
  assert q.allowed and q.user_day_count = 0 and q.user_month_count = 50, 'le lendemain, seule la part du mois reste entamée';
  -- Petit plafond du service (25 par jour) : un membre n'en prend jamais plus du tiers.
  select * into q from serpapi_quota_v3(25, 100000, 1, h, false, true, 0, null, '2031-03-16 12:00+01');
  assert q.allowed and q.user_day_cap = 9, 'part du jour réduite avec un petit plafond';

  -- 5. Essayage photo.
  insert into tryon_profiles (user_id, consent_version, consent_accepted_at, live_consent_version, live_consent_accepted_at) values (b, 'v', t0, 'd', t0), (c, 'v', t0, 'd', t0),
    (d, 'v', t0, 'd', t0), (e, 'v', t0, 'd', t0), (g, 'v', t0, 'd', t0), (h, 'v', t0, 'd', t0);
  select * into r from tryon_reserve_v2(b, piece, 'photo', true, true, 'v', null, 0.075, 100, 6, 180, 'Europe/Paris', t0 + interval '4 days');
  assert r.status = 'not_allowed', 'âge demandé, pas donné';
  select * into r from tryon_reserve_v2(b, piece, 'photo', true, false, 'v', null, 0.075, 100, 6, 180, 'Europe/Paris', t0 + interval '4 days');
  assert r.status = 'reserved' and r.left_after = 199, 'photo réservée';
  v_event := r.event_id;
  select * into r from tryon_reserve_v2(b, piece, 'photo', true, false, 'v', null, 0.075, 100, 6, 180, 'Europe/Paris', t0 + interval '4 days 1 second');
  assert r.status = 'in_progress', 'une photo à la fois';
  select * into r from tryon_finish(v_event, b, 'succeeded', null, 1, 0.075, null, 9000, 100, 0.8, 'Europe/Paris', t0 + interval '4 days 9 seconds');
  assert r.status = 'succeeded' and r.counted, 'photo décomptée';
  select * into r from tryon_remaining_v2(b, true, t0 + interval '4 days 1 minute');
  assert r.photos_left = 199 and r.videos_left = 50 and r.live_left = 1800, 'restants';
  -- Oubliée : refermée après 3 minutes, jamais décomptée.
  select * into r from tryon_reserve_v2(b, piece, 'photo', true, false, 'v', null, 0.075, 100, 6, 180, 'Europe/Paris', t0 + interval '5 days');
  select * into r from tryon_reserve_v2(b, piece, 'photo', true, false, 'v', null, 0.075, 100, 6, 180, 'Europe/Paris', t0 + interval '5 days 4 minutes');
  assert r.status = 'reserved' and r.left_after = 198, 'essai oublié non décompté';
  -- Trop jeune pour l'âge demandé : refusé, même quand 18 ans ne sont pas exigés.
  update tryon_profiles set age_status = 'minor', age_checked_at = t0, age_minimum = 15 where user_id = g;
  select * into r from tryon_reserve_v2(g, piece, 'photo', true, false, 'v', null, 0.075, 100, 6, 180, 'Europe/Paris', t0 + interval '5 days');
  assert r.status = 'not_allowed', 'moins de 15 ans';
  -- Mois où 0063 est appliquée : les crédits déjà comptés par 0042 comptent dans le budget.
  insert into tryon_usage_months (month, credits_used, tries_succeeded) values ('2031-02', 1333, 1333);
  select * into r from tryon_reserve_v2(c, piece, 'photo', true, false, 'v', null, 0.075, 100, 6, 180, 'Europe/Paris', '2031-02-25 12:00+01');
  assert r.status = 'budget_reached', 'budget du mois déjà dépensé avant 0063';
  assert tryon_spend('2031-02', 'photo', 1, 0.075, 100, 0.8, null, true) = array['budget_80', 'budget_100'], 'alertes du budget avec les crédits d''avant';
  delete from tryon_usage_months where month = '2031-02';
  -- Essais offerts (0042) : pris une fois le quota épuisé, celui qui expire d'abord.
  update formula_settings set photos = 1 where formula = 'gratuit';
  insert into tryon_bonus_grants (user_id, order_ref, quantity, remaining, expires_at) values (c, 'offre-63-b', 2, 2, t0 + interval '60 days'), (c, 'offre-63-a', 1, 1, t0 + interval '30 days');
  select * into r from tryon_remaining_v2(c, true, t0 + interval '1 day');
  assert r.photos_left = 1 and r.photos_offered = 3, 'essais offerts lus';
  for i in 1..4 loop
    select * into r from tryon_reserve_v2(c, piece, 'photo', true, false, 'v', null, 0.075, 100, 6, 180, 'Europe/Paris', t0 + interval '1 day' + i * interval '1 minute');
    assert r.status = 'reserved' and r.left_after = 0, 'photo offerte ' || i;
    select * into q from tryon_finish(r.event_id, c, 'succeeded', null, 1, 0.075, null, 9000, 100, 0.8, 'Europe/Paris', t0 + interval '1 day 10 seconds' + i * interval '1 minute');
    assert q.counted, 'photo offerte décomptée ' || i;
    assert (select quota_source = case when i = 1 then 'free' else 'bonus' end from tryon_events where id = r.event_id), 'le quota d''abord, l''offert ensuite';
    assert i <> 2 or (select remaining = 0 from tryon_bonus_grants where order_ref = 'offre-63-a'), 'celui qui expire d''abord';
  end loop;
  select * into r from tryon_reserve_v2(c, piece, 'photo', true, false, 'v', null, 0.075, 100, 6, 180, 'Europe/Paris', t0 + interval '1 day 10 minutes');
  assert r.status = 'quota_exhausted', 'plus rien d''offert';
  select * into r from tryon_remaining_v2(c, true, t0 + interval '1 day 10 minutes');
  assert r.photos_left = 0 and r.photos_offered = 0, 'tout est pris';
  update formula_settings set photos = 5 where formula = 'gratuit';

  -- 6. Vidéo et direct : absents du gratuit, budget, secondes.
  select * into r from tryon_reserve_v2(c, piece, 'video', true, false, 'd', 10, 0.04, 100, 3, 1800, 'Europe/Paris', t0 + interval '4 days');
  assert r.status = 'not_included', 'vidéo hors du gratuit';
  select * into r from tryon_reserve_v2(b, piece, 'video', true, false, 'd', 10, 0.04, 0.39, 3, 1800, 'Europe/Paris', t0 + interval '5 days');
  assert r.status = 'budget_reached', 'budget de la vidéo';
  select * into r from tryon_reserve_v2(b, piece, 'video', true, false, 'd', 10, 0.04, 100, 3, 1800, 'Europe/Paris', t0 + interval '5 days');
  assert r.status = 'reserved' and r.left_after = 49, 'vidéo réservée';
  select * into r from tryon_finish(r.event_id, b, 'failed', 'moderation_blocked', 0, 0, 10, 60000, 100, 0.8, 'Europe/Paris', t0 + interval '5 days 1 minute');
  assert not r.counted, 'échec jamais décompté';
  -- Vidéo oubliée : jamais décomptée, mais son prix compte (le fournisseur a pu la facturer) ; finie après coup, il ne compte pas deux fois.
  select * into r from tryon_reserve_v2(b, piece, 'video', true, false, 'd', 10, 0.04, 100, 3, 1800, 'Europe/Paris', t0 + interval '5 days 1 hour');
  v_event := r.event_id;
  perform tryon_close_stale('Europe/Paris', t0 + interval '5 days 2 hours');
  assert (select status = 'failed' and error_code = 'expired' and cost_usd = 0.4 from tryon_events where id = v_event), 'vidéo refermée';
  assert (select live_cost_usd = 0.4 from tryon_usage_months where month = '2031-03'), 'son prix compte';
  select * into r from tryon_finish(v_event, b, 'succeeded', null, 0, 0.4, 10, 60000, 100, 0.8, 'Europe/Paris', t0 + interval '5 days 2 hours 5 minutes');
  assert r.status = 'succeeded' and not r.counted, 'vidéo finie après coup';
  assert (select live_cost_usd = 0.4 from tryon_usage_months where month = '2031-03'), 'compté une seule fois';

  select * into r from tryon_reserve_v2(b, piece, 'direct', true, false, 'd', 180, 0.02, 100, 3, 240, 'Europe/Paris', t0 + interval '6 days');
  assert r.status = 'reserved' and r.granted_seconds = 180, 'direct réservé';
  v_live := r.event_id;
  select * into q from tryon_live_beat(v_live, b, t0 + interval '6 days 10 seconds');
  assert q.elapsed_seconds = 0 and q.max_seconds = 180, 'début du direct';
  select * into q from tryon_live_beat(v_live, b, t0 + interval '6 days 50 seconds');
  assert q.elapsed_seconds = 40, 'quarante secondes';
  select * into r from tryon_finish(v_live, b, 'succeeded', null, 0, 0, 999, null, 100, 0.8, 'Europe/Paris', t0 + interval '6 days 57 seconds');
  assert r.counted and r.seconds = 47, 'décompté à la seconde, à l''horloge du serveur';
  select * into r from tryon_remaining_v2(b, true, t0 + interval '6 days 2 minutes');
  assert r.live_left = 1753, 'secondes restantes';
  assert (select live_cost_usd = 4 from tryon_usage_months where month = '2031-03'), 'coût du direct : tout le jeton (3,60 $), plus la vidéo';
  -- Le fournisseur n'a pas donné de jeton : ni secondes, ni coût, et le code de la panne reste.
  select * into r from tryon_reserve_v2(b, piece, 'direct', true, false, 'd', 180, 0.02, 100, 3, 240, 'Europe/Paris', t0 + interval '6 days 1 hour');
  v_live := r.event_id;
  select * into r from tryon_finish(v_live, b, 'failed', 'token_failed', 0, 0, null, null, 100, 0.8, 'Europe/Paris', t0 + interval '6 days 1 hour 2 seconds');
  assert r.status = 'failed' and not r.counted, 'jeton jamais donné';
  assert (select error_code = 'token_failed' and cost_usd = 0 and not unreported from tryon_events where id = v_live), 'sans coût';
  -- L'app disparaît, la première fois : décompté jusqu'au dernier signe de vie, plus 10 secondes.
  select * into r from tryon_reserve_v2(b, piece, 'direct', true, false, 'd', 180, 0.02, 100, 3, 240, 'Europe/Paris', t0 + interval '7 days');
  perform tryon_live_beat(r.event_id, b, t0 + interval '7 days 5 seconds');
  perform tryon_live_beat(r.event_id, b, t0 + interval '7 days 25 seconds');
  -- Jamais commencés ensuite : rien jusqu'à la troisième panne du mois, puis la durée accordée entière ; et au bout de trois, refus jusqu'au lendemain.
  for i in 1..3 loop
    select * into r from tryon_reserve_v2(b, piece, 'direct', true, false, 'd', 180, 0.02, 100, 3, 240, 'Europe/Paris', t0 + interval '7 days' + i * interval '10 minutes');
    assert r.status = 'reserved', 'direct ' || i;
  end loop;
  select * into r from tryon_reserve_v2(b, piece, 'direct', true, false, 'd', 180, 0.02, 100, 3, 240, 'Europe/Paris', t0 + interval '7 days 40 minutes');
  assert r.status = 'unreported', 'trop de directs jamais commencés';
  select * into r from tryon_remaining_v2(b, true, t0 + interval '7 days 41 minutes');
  assert r.live_left = 1753 - 30 - 180, 'app disparue : 20 secondes vues, plus 10 ; deux directs sans rien, le suivant entier';
  assert (select live_cost_usd = 0.4 + 5 * 3.6 from tryon_usage_months where month = '2031-03'), 'chaque jeton donné compte en entier dans la dépense';
  -- Fin de période toute proche : le direct est réduit à ce qu'il reste.
  update formula_settings set live_minutes = 5 where formula = 'miroir';
  select * into r from tryon_reserve_v2(b, piece, 'direct', true, false, 'd', 180, 0.02, 100, 3, 240, 'Europe/Paris', t0 + interval '9 days');
  assert r.status = 'reserved' and r.granted_seconds = 300 - 257, 'direct réduit à ce qu''il reste';
  assert (select photos = 1 and videos = 0 and live_seconds = 257 and tryon_cost_usd = 0.075 + 0.4 + 5 * 3.6 from member_usage where user_id = b and period_start = t0 + interval '2 days'), 'consommation du mois';

  update formula_settings set live_minutes = 30 where formula = 'miroir';
  -- Fin bien après le dernier signe de vie, ou sans un seul : ce qui a été vu les trois premières fois, tout ensuite.
  assert subscription_apply(g, '1002', '50', 'p.miroir', 'miroir', t0, t1, null, null, null, 'Production', t0) = 'applied', 'miroir de g';
  update tryon_profiles set age_status = null, age_checked_at = null, age_minimum = null where user_id = g;
  select * into r from tryon_reserve_v2(g, piece, 'direct', true, false, 'd', 180, 0.02, 100, 3, 240, 'Europe/Paris', t0 + interval '9 days');
  perform tryon_live_beat(r.event_id, g, t0 + interval '9 days 5 seconds');
  perform tryon_live_beat(r.event_id, g, t0 + interval '9 days 25 seconds');
  select * into q from tryon_finish(r.event_id, g, 'succeeded', null, 0, 0, null, null, 100, 0.8, 'Europe/Paris', t0 + interval '9 days 150 seconds');
  assert q.seconds = 30 and q.counted, 'fin tardive : 20 secondes vues, plus 10';
  for i in 1..3 loop
    select * into r from tryon_reserve_v2(g, piece, 'direct', true, false, 'd', 180, 0.02, 100, 3, 240, 'Europe/Paris', t0 + interval '10 days' + i * interval '10 minutes');
    select * into q from tryon_finish(r.event_id, g, 'succeeded', null, 0, 0, null, null, 100, 0.8, 'Europe/Paris', t0 + interval '10 days 5 seconds' + i * interval '10 minutes');
    assert q.seconds = case when i < 3 then 0 else 180 end and q.counted = (i = 3), 'direct sans signe de vie ' || i;
  end loop;

  -- 7. Remboursement par Apple : la formule s'arrête tout de suite.
  v_text := subscription_apply(null, '1001', '2', 'p.miroir', 'miroir', t0 + interval '2 days', t1 + interval '2 days', t0 + interval '10 days', false, null, 'Production', t0 + interval '10 days');
  select * into f from member_formula(b, true, t0 + interval '10 days 1 second');
  assert v_text = 'applied' and f.formula = 'gratuit', 'remboursement';

  -- 8. Renouvellement signé avant l'heure : la période en cours garde ses comptes jusqu'au bout.
  assert subscription_apply(d, '2001', '10', 'p.video', 'video', t0, t1, null, true, null, 'Production', t0) = 'applied', 'achat de d';
  insert into tryon_events (user_id, item_id, status, month, created_at, finished_at, mode, quota_source, seconds)
    select d, piece, 'succeeded', '2031-03', t0 + n * interval '1 hour', t0 + n * interval '1 hour', case when n <= 30 then 'video' else 'photo' end, 'free', null from generate_series(1, 130) n;
  insert into product_searches (user_id, source_platform, method, status, created_at)
    select d, 'photo', 'manual_screenshot', 'completed', t0 + n * interval '1 hour' from generate_series(1, 500) n;
  assert subscription_apply(d, '2001', '11', 'p.video', 'video', t1, t1 + interval '1 month', null, true, null, 'Production', t1 - interval '23 hours') = 'applied', 'renouvellement en avance';
  select * into r from tryon_remaining_v2(d, true, t1 - interval '20 hours');
  assert r.photos_left = 0 and r.videos_left = 0, 'renouvellement en avance : rien n''est rendu';
  select * into q from serpapi_quota_v3(100000, 100000, 1, d, true, true, 0, null, t1 - interval '20 hours');
  assert not q.allowed and q.refused_by = 'user_month', 'recherches épuisées jusqu''au bout de la période';
  -- L'achat en cours présenté de nouveau, signé plus tard : la période déjà payée ensuite reste.
  assert subscription_apply(d, '2001', '10', 'p.video', 'video', t0, t1, null, null, null, 'Production', t1 - interval '10 hours') = 'applied', 'achat en cours présenté de nouveau';
  select * into f from member_formula(d, true, t1 + interval '1 hour');
  assert f.formula = 'video' and f.period_start = t1, 'le mois suivant commence à son heure';
  select * into r from tryon_remaining_v2(d, true, t1 + interval '1 hour');
  assert r.photos_left = 100 and r.videos_left = 30, 'et repart entier';
  -- Le mois PASSÉ remboursé : celui déjà payé continue.
  assert subscription_apply(null, '2001', '10', 'p.video', 'video', t0, t1, t1 + interval '2 days', true, null, 'Production', t1 + interval '2 days') = 'applied', 'remboursement du mois passé';
  select * into f from member_formula(d, true, t1 + interval '3 days');
  assert f.formula = 'video' and f.period_start = t1, 'le mois en cours est gardé';
  -- Baisse de miroir à vidéo renouvelée en avance : le miroir reste jusqu'à son heure.
  assert subscription_apply(d, '2001', '12', 'p.miroir', 'miroir', t1 + interval '1 month', t1 + interval '2 months', null, true, null, 'Production', t1 + interval '1 month') = 'applied', 'miroir de d';
  assert subscription_apply(d, '2001', '13', 'p.video', 'video', t1 + interval '2 months', t1 + interval '3 months', null, true, null, 'Production', t1 + interval '2 months' - interval '20 hours') = 'applied', 'baisse en avance';
  select * into f from member_formula(d, true, t1 + interval '2 months' - interval '1 hour');
  assert f.formula = 'miroir', 'miroir jusqu''à la fin payée';
  select * into f from member_formula(d, true, t1 + interval '2 months 1 hour');
  assert f.formula = 'video', 'puis vidéo';

  -- 9. Deux abonnements chez le même membre : chacun sa ligne, un remboursement n'enlève que le sien.
  assert subscription_apply(d, '3001', '30', 'p.video', 'video', t1 + interval '2 months 5 days', t1 + interval '3 months 5 days', null, null, null, 'Production', t1 + interval '2 months 5 days') = 'applied', 'second abonnement';
  select * into f from member_formula(d, true, t1 + interval '2 months 6 days');
  assert f.formula = 'video' and f.period_start = t1 + interval '2 months 5 days' and f.will_renew is null, 'le renouvellement du premier ne déteint pas sur le second';
  assert subscription_apply(null, '3001', '30', 'p.video', 'video', t1 + interval '2 months 5 days', t1 + interval '3 months 5 days', t1 + interval '2 months 7 days', false, null, 'Production', t1 + interval '2 months 7 days') = 'applied', 'second remboursé';
  select * into f from member_formula(d, true, t1 + interval '2 months 8 days');
  assert f.formula = 'video' and f.period_start = t1 + interval '2 months' and f.will_renew, 'le premier reprend';
  -- Un achat remboursé ne revient jamais, même présenté après un autre.
  assert subscription_apply(d, '3001', '30', 'p.video', 'video', t1 + interval '2 months 5 days', t1 + interval '3 months 5 days', null, null, null, 'Production', t1 + interval '2 months 5 days') = 'stale', 'rejeu d''un achat remboursé';
  assert subscription_apply(d, '3001', '30', 'p.video', 'video', t1 + interval '2 months 5 days', t1 + interval '3 months 5 days', null, null, null, 'Production', t1 + interval '2 months 9 days') = 'applied', 'signé plus tard par l''iPhone';
  assert (select revoked_at is not null from apple_transactions where transaction_id = '30'), 'toujours remboursé';
  assert subscription_apply(null, '3001', '30', 'p.video', 'video', t1 + interval '2 months 5 days', t1 + interval '3 months 5 days', null, true, null, 'Production', t1 + interval '2 months 10 days') = 'applied', 'remboursement annulé par Apple';
  assert (select revoked_at is null from apple_transactions where transaction_id = '30'), 'le remboursement est annulé';
  assert subscription_apply(null, '4001', '40', 'p.miroir', 'miroir', t0, t1, t0 + interval '1 day', false, null, 'Production', t0 + interval '1 day') = 'unknown', 'remboursé avant d''être présenté';
  assert subscription_apply(e, '4001', '40', 'p.miroir', 'miroir', t0, t1, null, null, null, 'Production', t0) = 'stale', 'et présenté ensuite : refusé';
  select * into f from member_formula(e, true, t0 + interval '2 days');
  assert f.formula = 'gratuit', 'un achat remboursé n''ouvre rien';

  -- 10. Renouvellement et délai de grâce : dits par les messages d'Apple, gardés quand l'app présente l'achat seul.
  assert subscription_apply(e, '5001', '51', 'p.video', 'video', t0, t1, null, null, null, 'Production', t0 + interval '2 hours') = 'applied', 'achat de e';
  assert subscription_apply(null, '5001', '51', 'p.video', 'video', t0, t1, null, true, null, 'Production', t0 + interval '1 hour') = 'stale', 'message signé avant';
  select * into f from member_formula(e, true, t0 + interval '1 day');
  assert f.will_renew, 'le renouvellement est appris quand même';
  assert subscription_apply(null, '5001', '51', 'p.video', 'video', t0, t1 + interval '16 days', null, true, null, 'Production', t1) = 'applied', 'délai de grâce';
  assert subscription_apply(e, '5001', '51', 'p.video', 'video', t0, t1, null, null, null, 'Production', t1 + interval '1 hour') = 'applied', 'achat présenté pendant la grâce';
  select * into f from member_formula(e, true, t1 + interval '10 days');
  assert f.formula = 'video' and f.period_end = t1 + interval '16 days', 'délai de grâce gardé';
  -- Sans interruption, l'abonnement reste à son compte ; repris plus tard, il suit le compte qui paie.
  assert subscription_apply(h, '5001', '52', 'p.video', 'video', t1 + interval '16 days', t1 + interval '46 days', null, null, null, 'Production', t1 + interval '16 days') = 'other_member', 'sans interruption';
  assert subscription_apply(h, '5001', '53', 'p.video', 'video', t1 + interval '60 days', t1 + interval '90 days', null, null, null, 'Production', t1 + interval '60 days') = 'applied', 'repris après une interruption';
  assert subscription_apply(e, '5001', '51', 'p.video', 'video', t0, t1, null, null, null, 'Production', t1 + interval '61 days') = 'applied', 'les périodes d''avant restent à l''ancien compte';
  select * into f from member_formula(h, true, t1 + interval '61 days');
  assert f.formula = 'video', 'le compte qui paie';

  -- 11. Achats d'essai d'Apple : ils se renouvellent toutes les cinq minutes, les comptes restent sur 30 jours.
  for i in 0..3 loop
    perform subscription_apply(a, '6001', (600 + i)::text, 'p.video', 'video', t0 + i * interval '5 minutes', t0 + (i + 1) * interval '5 minutes', null, true, null, 'Sandbox', t0 + i * interval '5 minutes');
  end loop;
  insert into tryon_events (user_id, item_id, status, month, created_at, finished_at, mode, quota_source) values (a, piece, 'succeeded', '2031-03', t0 + interval '1 minute', t0 + interval '2 minutes', 'video', 'free');
  select * into r from tryon_remaining_v2(a, true, t0 + interval '16 minutes');
  assert r.formula = 'video' and r.videos_left = 29, 'un renouvellement d''essai ne rend rien';
  insert into product_searches (user_id, source_platform, method, status, created_at) values (a, 'photo', 'manual_screenshot', 'completed', t0 + interval '1 minute');
  select * into q from serpapi_quota_v3(100000, 100000, 1, a, false, true, 0, null, t0 + interval '16 minutes');
  assert q.user_month_count = 1, 'ni les recherches';
  select * into f from member_formula(a, true, t0 + interval '30 minutes');
  assert f.formula = 'gratuit' and f.period_start = '2031-02-28 00:00+01', 'sa fin ne remet pas à zéro le mois gratuit';

  -- 12. Récompenses : gratuit quand les abonnements sont coupés ; gardées quand un abonnement finit dans le mois.
  select * into r from grant_purchase_bonus(b, 'awin', 'cmd-4', false, t0 + interval '3 days');
  assert r.photos = 5, 'abonnements coupés : le bonus d''un compte gratuit';
  select * into r from grant_purchase_bonus(b, 'awin', 'cmd-5', true, t0 + interval '3 days');
  assert r.photos = 0 and r.searches = 100, 'abonnée : des recherches seulement';
  select * into f from member_formula(b, true, t0 + interval '10 days 1 second');
  assert f.formula = 'gratuit' and f.period_start = t0 + interval '10 days' and f.period_end = '2031-04-20 00:00+02' and f.bonus_searches = 0, 'mois d''après, hors du bonus';
  select * into f from member_formula(b, true, t0 + interval '9 days 23 hours');
  assert f.formula = 'miroir' and f.bonus_searches = 200, 'bonus de la période payée';
  insert into member_entitlements (user_id, entitlement, expires_at, source) values (c, 'video', '2031-03-25 12:00+01', 'manuel');
  select * into r from grant_purchase_bonus(c, 'awin', 'cmd-6', true, '2031-03-22 12:00+01');
  select * into f from member_formula(c, true, '2031-03-26 12:00+01');
  assert f.formula = 'gratuit' and f.period_start = '2031-03-25 12:00+01' and f.bonus_searches = 100, 'le bonus du mois reste quand l''abonnement finit';

  -- 13. Formule payante : aucune limite du jour ; mais qui a pris seul le tiers
  -- du service laisse la réserve aux autres abonnés quand il est presque plein.
  assert subscription_apply(m, '8001', '80', 'p.video', 'video', t0, t1, null, true, 'video', 'Production', t0) = 'applied', 'achat de m';
  insert into product_searches (user_id, source_platform, method, status, created_at)
    select m, 'photo', 'manual_screenshot', 'completed', '2031-03-24 10:00+01'::timestamptz + x * interval '1 minute' from generate_series(1, 60) x;
  select * into q from serpapi_quota_v3(100000, 100000, 1, m, false, true, 30, null, '2031-03-24 12:00+01');
  assert q.allowed and q.user_day_count = 60 and q.user_day_cap is null, 'la 61e recherche du jour passe';
  insert into serpapi_calls (called_at) select '2031-03-24 09:00+01'::timestamptz from generate_series(1, 69);
  select * into q from serpapi_quota_v3(100, 100000, 1, m, false, true, 30, null, '2031-03-24 12:00+01');
  assert q.allowed and q.day_count = 69, 'le service a de la place : aucun refus';
  insert into serpapi_calls (called_at) values ('2031-03-24 09:30+01');
  select * into q from serpapi_quota_v3(100, 100000, 1, m, false, true, 30, null, '2031-03-24 12:00+01');
  assert not q.allowed and q.refused_by = 'day', 'service presque plein : m, qui en a pris plus du tiers, s''arrête';
  select * into q from serpapi_quota_v3(100, 100000, 1, e, false, true, 30, null, '2031-03-24 12:00+01');
  assert q.allowed and q.formula = 'video' and q.user_day_cap is null, 'une autre abonnée cherche encore';
  select * into q from serpapi_quota_v3(100, 100000, 1, m2, false, true, 30, null, '2031-03-24 12:00+01');
  assert not q.allowed and q.refused_by = 'day' and q.user_day_cap = 34, 'un compte gratuit s''arrête aussi, et garde sa part du jour';
  -- Le plafond du service compte des appels : à trois par recherche, m en a pris le tiers (34) dès sa 12e.
  insert into product_searches (user_id, source_platform, method, status, shopping_calls, created_at)
    select m, 'photo', 'manual_screenshot', 'completed', 2, '2031-03-25 10:00+01'::timestamptz + x * interval '1 minute' from generate_series(1, 11) x;
  insert into serpapi_calls (called_at) select '2031-03-25 09:00+01'::timestamptz from generate_series(1, 70);
  select * into q from serpapi_quota_v3(100, 100000, 1, m, false, true, 30, null, '2031-03-25 12:00+01');
  assert q.allowed and q.user_day_count = 11 and q.user_day_calls = 33, 'moins du tiers : la 12e passe';
  insert into product_searches (user_id, source_platform, method, status, shopping_calls, lens_from_cache, created_at) values (m, 'photo', 'manual_screenshot', 'completed', 1, true, '2031-03-25 11:00+01');
  select * into q from serpapi_quota_v3(100, 100000, 1, m, false, true, 30, null, '2031-03-25 12:00+01');
  assert not q.allowed and q.refused_by = 'day' and q.user_day_count = 12 and q.user_day_calls = 34, 'le tiers en appels : m s''arrête';
  select * into q from serpapi_quota_v3(100, 100000, 1, e, false, true, 30, null, '2031-03-25 12:00+01');
  assert q.allowed and q.user_day_calls = 0, 'les 30 appels qui restent sont pour les autres abonnées';
  -- Une limite du jour réglée à la main pour une formule payante est appliquée.
  update formula_settings set searches_per_day = 40 where formula = 'video';
  select * into q from serpapi_quota_v3(100000, 100000, 1, m, false, true, 30, null, '2031-03-24 12:00+01');
  assert not q.allowed and q.refused_by = 'user' and q.user_day_cap = 40, 'réglée à la main';
  update formula_settings set searches_per_day = null where formula = 'video';

  -- 14. Baisse choisie : la formule qui suivra, gardée jusqu'à son jour.
  assert subscription_apply(null, '8001', '81', 'p.miroir', 'miroir', t1, t1 + interval '1 month', null, true, 'video', 'Production', t1) = 'applied', 'miroir de m, puis vidéo';
  select * into f from member_formula(m, true, t1 + interval '1 day');
  assert f.formula = 'miroir' and f.next_formula = 'video', 'la vidéo suivra';
  assert subscription_apply(m, '8001', '81', 'p.miroir', 'miroir', t1, t1 + interval '1 month', null, null, null, 'Production', t1 + interval '1 day') = 'applied', 'achat présenté de nouveau';
  select * into f from member_formula(m, true, t1 + interval '1 day');
  assert f.next_formula = 'video', 'l''achat seul ne l''efface pas';
  assert subscription_apply(null, '8001', '81', 'p.miroir', 'miroir', t1, t1 + interval '1 month', null, false, 'video', 'Production', t1 + interval '2 days') = 'applied', 'résiliation';
  select * into f from member_formula(m, true, t1 + interval '3 days');
  assert f.next_formula is null and not f.will_renew, 'résilié : rien ne suit';
  assert subscription_apply(null, '8001', '81', 'p.miroir', 'miroir', t1, t1 + interval '1 month', null, true, 'miroir', 'Production', t1 + interval '4 days') = 'applied', 'baisse annulée';
  select * into f from member_formula(m, true, t1 + interval '5 days');
  assert f.next_formula is null and f.will_renew, 'la même formule : rien à annoncer';
  assert subscription_apply(null, '8001', '82', 'p.video', 'video', t1 + interval '1 month', t1 + interval '2 months', null, true, 'video', 'Production', t1 + interval '1 month' - interval '20 hours') = 'applied', 'vidéo payée en avance';
  select * into f from member_formula(m, true, t1 + interval '1 month' - interval '1 hour');
  assert f.formula = 'miroir' and f.next_formula = 'video', 'la période déjà payée fait foi';

  -- 15. Compte supprimé : seuls restent ses achats en cours, sans lui, avec ce qu'il en a utilisé.
  insert into member_usage (user_id, period_start, period_end, formula, searches, photos, videos, live_seconds) values (m, t1, t1 + interval '1 month', 'miroir', 380, 150, 50, 1200);
  delete from auth.users where id = m;
  assert not exists (select 1 from member_usage where user_id = m), 'sa consommation est partie';
  assert (select count(*) = 3 and bool_and(user_id is null) from apple_transactions where original_transaction_id = '8001'), 'ses achats ne nomment plus personne';
  assert (select used_searches = 380 and used_photos = 150 and used_videos = 50 and used_live_seconds = 1200 from apple_transactions where transaction_id = '81'), 'ce qui a été utilisé du mois payé';
  assert (select used_searches + used_photos + used_videos + used_live_seconds = 0 from apple_transactions where transaction_id = '82'), 'rien encore du mois suivant';
  -- Entre-temps, les messages d'Apple ne vont à personne : l'achat gardé reste à jour, un renouvellement n'est pas écrit.
  assert subscription_apply(m, '8001', '81', 'p.miroir', 'miroir', t1, t1 + interval '1 month', null, false, null, 'Production', t1 + interval '10 days') = 'unknown', 'résiliée : personne';
  assert subscription_apply(m, '8001', '83', 'p.video', 'video', t1 + interval '2 months', t1 + interval '3 months', null, true, 'video', 'Production', t1 + interval '2 months' - interval '1 hour') = 'unknown', 'renouvelé entre-temps : personne';
  assert (select count(*) = 3 and bool_and(user_id is null) from apple_transactions where original_transaction_id = '8001'), 'toujours personne';
  -- Repris, même avec la copie de l'iPhone, signée avant ce message : le reste du mois payé, pas un second mois.
  perform subscription_apply(m2, '8001', '81', 'p.miroir', 'miroir', t1, t1 + interval '1 month', null, null, null, 'Production', t1 + interval '1 hour', true);
  select * into f from member_formula(m2, true, t1 + interval '11 days');
  assert f.formula = 'miroir' and f.paid and not f.will_renew and f.photos = 200, 'repris par le nouveau compte, avec ce qu''Apple a dit entre-temps';
  select * into r from tryon_remaining_v2(m2, true, t1 + interval '11 days');
  assert r.photos_limit = 200 and r.photos_left = 50 and r.videos_limit = 50 and r.videos_left = 0 and r.live_left = 600, 'le reste du mois';
  insert into tryon_profiles (user_id, consent_version, consent_accepted_at, live_consent_version, live_consent_accepted_at) values (m2, 'v', t0, 'd', t0);
  select * into r from tryon_reserve_v2(m2, piece, 'video', true, false, 'd', 10, 0.04, 100, 3, 1800, 'Europe/Paris', t1 + interval '11 days');
  assert r.status = 'quota_exhausted', 'les vidéos du mois sont prises';
  select * into q from serpapi_quota_v3(100000, 100000, 1, m2, true, true, 30, null, t1 + interval '11 days');
  assert q.allowed and q.user_month_count = 381, 'les recherches aussi se suivent';
  assert (select searches = 1 from member_usage where user_id = m2 and period_start = t1), 'sa consommation à lui, sans celle d''avant';
  update formula_settings set searches = 380 where formula = 'miroir';
  select * into q from serpapi_quota_v3(100000, 100000, 1, m2, false, true, 30, null, t1 + interval '11 days');
  assert not q.allowed and q.refused_by = 'user_month', 'le plafond du mois tient d''un compte à l''autre';
  update formula_settings set searches = 500 where formula = 'miroir';
  select * into r from tryon_remaining_v2(m2, true, t1 + interval '1 month 1 day');
  assert r.formula = 'video' and r.photos_left = 100 and r.videos_left = 30, 'le mois suivant, déjà payé, est entier';
  -- Supprimé encore : les deux consommations s'ajoutent.
  update member_usage set photos = 10 where user_id = m2 and period_start = t1;
  delete from auth.users where id = m2;
  perform subscription_apply(m3, '8001', '81', 'p.miroir', 'miroir', t1, t1 + interval '1 month', null, null, null, 'Production', t1 + interval '1 hour', true);
  select * into r from tryon_remaining_v2(m3, true, t1 + interval '12 days');
  assert r.photos_left = 40 and r.live_left = 600, 'un paiement, un seul mois de quotas';
  -- Remboursé, puis le compte supprimé : l'ancienne signature n'ouvre plus rien, à personne.
  assert subscription_apply(null, '8001', '81', 'p.miroir', 'miroir', t1, t1 + interval '1 month', t1 + interval '13 days', false, null, 'Production', t1 + interval '13 days') = 'applied', 'remboursement de m3';
  delete from auth.users where id = m3;
  assert subscription_apply(m4, '8001', '81', 'p.miroir', 'miroir', t1, t1 + interval '1 month', null, null, null, 'Production', t1 + interval '1 hour', true) = 'stale', 'rejeu d''un achat remboursé';
  select * into f from member_formula(m4, true, t1 + interval '14 days');
  assert f.formula = 'gratuit' and not f.paid, 'un achat remboursé n''ouvre rien, même après une suppression';
  -- Remboursement annulé pendant que personne n'a l'abonnement : le mois payé revient à qui le reprend.
  assert subscription_apply(null, '8201', '88', 'p.miroir', 'miroir', t0, t1, t0 + interval '1 day', false, null, 'Production', t0 + interval '1 day') = 'unknown', 'remboursé, sans compte';
  assert subscription_apply(null, '8201', '88', 'p.miroir', 'miroir', t0, t1, null, true, 'miroir', 'Production', t0 + interval '2 days') = 'unknown', 'annulé, toujours sans compte';
  perform subscription_apply(m4, '8201', '88', 'p.miroir', 'miroir', t0, t1, null, null, null, 'Production', t0 + interval '3 days');
  select * into f from member_formula(m4, true, t0 + interval '4 days');
  assert f.formula = 'miroir' and f.paid, 'le mois payé est rendu';
  -- Les messages d'Apple portent toujours l'ancien compte : ils vont au nouveau, même après une interruption.
  assert subscription_apply(m4, '8001', '83', 'p.video', 'video', t1 + interval '2 months', t1 + interval '3 months', null, null, null, 'Production', t1 + interval '2 months 1 day', true) = 'applied', 'le renouvellement, repris';
  select * into f from member_formula(m4, true, t1 + interval '2 months 1 day');
  assert f.formula = 'video' and f.paid and f.will_renew is null, 'payée, renouvellement pas encore dit';
  assert subscription_apply(m, '8001', '83', 'p.video', 'video', t1 + interval '2 months', t1 + interval '3 months', null, true, 'video', 'Production', t1 + interval '2 months 2 days') = 'applied', 'message avec l''ancien compte';
  -- Paiement en retard, présenté par un autre compte vivant avant le message d'Apple : il reste à qui l'a repris.
  assert subscription_apply(c, '8001', '84', 'p.video', 'video', t1 + interval '4 months', t1 + interval '5 months', null, null, null, 'Production', t1 + interval '4 months', true) = 'other_member', 'jamais entre deux comptes vivants';
  assert subscription_apply(m, '8001', '84', 'p.video', 'video', t1 + interval '4 months', t1 + interval '5 months', null, true, 'video', 'Production', t1 + interval '4 months') = 'applied', 'même après une interruption';
  assert (select bool_and(user_id = m4) from apple_transactions where original_transaction_id = '8001'), 'au nouveau compte';
  assert subscription_apply(c, '8001', '84', 'p.video', 'video', t1 + interval '4 months', t1 + interval '5 months', null, null, null, 'Production', t1 + interval '4 months 1 day', true) = 'other_member', 'ni ensuite';

  -- 16. L'horloge d'Apple en avance de deux minutes : la formule s'ouvre tout de suite, et son début ne bouge plus.
  t1 := clock_timestamp() + interval '2 minutes';
  assert subscription_apply(k, '8101', '90', 'p.video', 'video', t1, t1 + interval '1 month', null, null, null, 'Production', t1 + interval '1 second') = 'applied', 'achat à l''instant';
  select * into f from member_formula(k, true, clock_timestamp());
  assert f.formula = 'video' and f.period_start <= clock_timestamp(), 'ouverte tout de suite';
  assert subscription_apply(null, '8101', '90', 'p.video', 'video', t1, t1 + interval '1 month', null, true, 'video', 'Production', t1 + interval '2 seconds') = 'applied', 'message d''Apple';
  assert (select started_at = f.period_start from apple_transactions where transaction_id = '90'), 'même début, même ligne de consommation';
  -- Un renouvellement signé avant son heure attend, même à deux minutes près ; un écart plus grand aussi.
  assert subscription_apply(k, '8101', '91', 'p.miroir', 'miroir', t1 + interval '1 second', t1 + interval '2 months', null, true, 'miroir', 'Production', t1 - interval '3 minutes') = 'applied', 'signé avant l''heure';
  assert subscription_apply(k, '8102', '92', 'p.miroir', 'miroir', t1 + interval '1 hour', t1 + interval '2 months', null, true, 'miroir', 'Production', t1 + interval '1 hour') = 'applied', 'écart d''une heure';
  select * into f from member_formula(k, true, clock_timestamp());
  assert f.formula = 'video', 'rien n''est ouvert avant l''heure';

  -- 17. Purge : les périodes finies depuis plus de 13 mois.
  insert into apple_transactions (transaction_id, original_transaction_id, user_id, entitlement, product_id, environment, started_at, ends_at, signed_at)
    values ('70', '7001', a, 'video', 'p.video', 'Production', now() - interval '16 months', now() - interval '15 months', now() - interval '16 months'),
           ('71', '7001', a, 'video', 'p.video', 'Production', now() - interval '13 months', now() - interval '12 months', now() - interval '13 months'),
           -- Gardés sans compte : jusqu'à la fin de leur période, pas un jour de plus.
           ('72', '7002', null, 'video', 'p.video', 'Production', now() - interval '32 days', now() - interval '1 day', now() - interval '32 days'),
           ('73', '7003', null, 'video', 'p.video', 'Production', now() - interval '2 days', now() + interval '28 days', now() - interval '2 days');
  perform formulas_purge(13);
  assert (select count(*) = 1 and min(transaction_id) = '71' from apple_transactions where original_transaction_id = '7001'), 'purge des périodes payées';
  assert (select count(*) = 1 and min(transaction_id) = '73' from apple_transactions where original_transaction_id in ('7002', '7003')), 'purge des achats gardés sans compte';

  raise notice 'ESSAI 0063 : tout est bon';
end;
$$;
rollback;
