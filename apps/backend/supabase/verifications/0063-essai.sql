-- Essai de la migration 0063 (formules, mois glissant, abonnement, essayage).
-- À lancer sur une base d'ESSAI seulement (jamais spotto-prod) : tout se passe
-- dans une transaction annulée à la fin, rien ne reste. Résultat attendu :
-- « ESSAI 0063 : tout est bon » dans les messages, et aucune erreur.
begin;
do $$
declare
  a uuid := gen_random_uuid();  -- inscrite un 31
  b uuid := gen_random_uuid();  -- abonnée
  c uuid := gen_random_uuid();
  piece uuid := gen_random_uuid();
  f record;
  r record;
  q record;
  v_live uuid;
  v_event uuid;
  v_text text;
  t0 timestamptz := '2031-03-10 15:20:00+01';
  i integer;
begin
  insert into auth.users (id, email) values (a, 'essai63a@exemple.invalid'), (b, 'essai63b@exemple.invalid'), (c, 'essai63c@exemple.invalid');
  update profiles set created_at = '2031-01-31 18:00:00+01' where id = a;
  update profiles set created_at = '2031-02-20 09:00:00+01' where id in (b, c);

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
  select * into r from grant_purchase_bonus(a, 'awin', 'cmd-1', '2031-04-15 12:00+02');
  assert r.granted and r.searches = 100 and r.photos = 5, 'bonus accordé';
  select * into r from grant_purchase_bonus(a, 'awin', 'cmd-1', '2031-04-16 12:00+02');
  assert not r.granted, 'même commande : une seule fois';
  select * into f from member_formula(a, true, '2031-04-20 12:00+02');
  assert f.searches = 350 and f.photos = 10, 'bonus ajouté';
  select * into f from member_formula(a, true, '2031-05-01 12:00+02');
  assert f.searches = 250 and f.photos = 5, 'jamais reporté';

  -- 3. Abonnement : liaison à un seul membre, ancien message ignoré, changement de formule.
  assert subscription_apply(b, '1001', '1', 'p.video', 'video', t0, t0 + interval '1 month', null, true, 'Sandbox', t0) = 'applied', 'achat';
  assert subscription_apply(c, '1001', '1', 'p.video', 'video', t0, t0 + interval '1 month', null, true, 'Sandbox', t0) = 'other_member', 'autre compte';
  assert subscription_apply(null, '9999', '1', 'p.video', 'video', t0, t0 + interval '1 month', null, true, 'Sandbox', t0) = 'unknown', 'inconnu';
  assert subscription_apply(null, '1001', '0', 'p.video', 'video', t0 - interval '1 month', t0, null, true, 'Sandbox', t0 - interval '1 day') = 'stale', 'message ancien';
  select * into f from member_formula(b, true, t0 + interval '1 day');
  assert f.formula = 'video' and f.period_start = t0 and f.searches = 500 and not f.searches_shown and f.photos = 100 and f.videos = 30 and f.live_seconds = 0, 'formule vidéo';
  select * into f from member_formula(b, false, t0 + interval '1 day');
  assert f.formula = 'gratuit', 'abonnements coupés';
  assert subscription_apply(null, '1001', '2', 'p.miroir', 'miroir', t0 + interval '2 days', t0 + interval '2 days 1 month', null, true, 'Sandbox', t0 + interval '2 days') = 'applied', 'passage au miroir';
  assert (select count(*) from member_entitlements where user_id = b) = 1, 'une seule ligne';
  select * into f from member_formula(b, true, t0 + interval '3 days');
  assert f.formula = 'miroir' and f.period_start = t0 + interval '2 days' and f.photos = 200 and f.videos = 50 and f.live_seconds = 1800, 'formule miroir';
  -- Terminé : gratuit, et le mois repart de la fin de l'abonnement.
  select * into f from member_formula(b, true, t0 + interval '2 days 1 month 1 hour');
  assert f.formula = 'gratuit' and f.period_start = t0 + interval '2 days 1 month', 'fin d''abonnement';

  -- 4. Recherches : le compteur suit la période.
  for i in 1..3 loop
    insert into product_searches (user_id, source_platform, method, status, created_at) values (b, 'photo', 'manual_screenshot', 'completed', t0 + interval '3 days');
  end loop;
  insert into product_searches (user_id, source_platform, method, status, created_at) values (b, 'photo', 'manual_screenshot', 'completed', t0);
  select * into q from serpapi_quota_v3(100000, 100000, 1, b, true, true, 30, null, t0 + interval '4 days');
  assert q.allowed and q.user_month_count = 4 and q.formula = 'miroir' and q.user_month_cap = 500 and not q.user_month_shown, 'recherches de la période';
  assert (select searches = 4 and search_calls = 1 from member_usage where user_id = b and period_start = t0 + interval '2 days'), 'consommation écrite';
  update formula_settings set searches = 3 where formula = 'miroir';
  select * into q from serpapi_quota_v3(100000, 100000, 1, b, true, true, 30, null, t0 + interval '4 days');
  assert not q.allowed and q.refused_by = 'user_month' and q.month_resets_on = ((t0 + interval '2 days 1 month') at time zone 'Europe/Paris')::date, 'quota réglé à la main, effet immédiat';

  -- 5. Essayage photo.
  insert into tryon_profiles (user_id, consent_version, consent_accepted_at, live_consent_version, live_consent_accepted_at) values (b, 'v', t0, 'd', t0), (c, 'v', t0, 'd', t0);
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

  -- 6. Vidéo et direct : absents du gratuit, budget, secondes.
  select * into r from tryon_reserve_v2(c, piece, 'video', true, false, 'd', 10, 0.04, 100, 3, 1800, 'Europe/Paris', t0 + interval '4 days');
  assert r.status = 'not_included', 'vidéo hors du gratuit';
  select * into r from tryon_reserve_v2(b, piece, 'video', true, false, 'd', 10, 0.04, 0.39, 3, 1800, 'Europe/Paris', t0 + interval '5 days');
  assert r.status = 'budget_reached', 'budget de la vidéo';
  select * into r from tryon_reserve_v2(b, piece, 'video', true, false, 'd', 10, 0.04, 100, 3, 1800, 'Europe/Paris', t0 + interval '5 days');
  assert r.status = 'reserved' and r.left_after = 49, 'vidéo réservée';
  select * into r from tryon_finish(r.event_id, b, 'failed', 'moderation_blocked', 0, 0, 10, 60000, 100, 0.8, 'Europe/Paris', t0 + interval '5 days 1 minute');
  assert not r.counted, 'échec jamais décompté';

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
  assert (select live_cost_usd = 0.94 from tryon_usage_months where month = '2031-03'), 'coût du direct';
  -- L'app disparaît : décompté jusqu'au dernier signe de vie, plus 10 secondes.
  select * into r from tryon_reserve_v2(b, piece, 'direct', true, false, 'd', 180, 0.02, 100, 3, 240, 'Europe/Paris', t0 + interval '7 days');
  perform tryon_live_beat(r.event_id, b, t0 + interval '7 days 5 seconds');
  perform tryon_live_beat(r.event_id, b, t0 + interval '7 days 25 seconds');
  -- Trois directs jamais commencés : refus jusqu'au lendemain.
  for i in 1..3 loop
    select * into r from tryon_reserve_v2(b, piece, 'direct', true, false, 'd', 180, 0.02, 100, 3, 240, 'Europe/Paris', t0 + interval '7 days' + i * interval '10 minutes');
    assert r.status = 'reserved', 'direct ' || i;
  end loop;
  select * into r from tryon_reserve_v2(b, piece, 'direct', true, false, 'd', 180, 0.02, 100, 3, 240, 'Europe/Paris', t0 + interval '7 days 40 minutes');
  assert r.status = 'unreported', 'trop de directs jamais commencés';
  select * into r from tryon_remaining_v2(b, true, t0 + interval '7 days 41 minutes');
  assert r.live_left = 1753 - 30, 'app disparue : 20 secondes vues, plus 10';
  -- Fin de période toute proche : le direct est réduit à ce qu'il reste.
  update formula_settings set live_minutes = 2 where formula = 'miroir';
  select * into r from tryon_reserve_v2(b, piece, 'direct', true, false, 'd', 180, 0.02, 100, 3, 240, 'Europe/Paris', t0 + interval '9 days');
  assert r.status = 'reserved' and r.granted_seconds = 120 - 77, 'direct réduit à ce qu''il reste';
  assert (select photos = 1 and videos = 0 and live_seconds = 77 and tryon_cost_usd > 0 from member_usage where user_id = b and period_start = t0 + interval '2 days'), 'consommation du mois';

  -- 7. Remboursement par Apple : la formule s'arrête tout de suite.
  v_text := subscription_apply(null, '1001', '2', 'p.miroir', 'miroir', t0 + interval '2 days', t0 + interval '2 days 1 month', t0 + interval '10 days', false, 'Sandbox', t0 + interval '10 days');
  select * into f from member_formula(b, true, t0 + interval '10 days 1 second');
  assert v_text = 'applied' and f.formula = 'gratuit', 'remboursement';

  raise notice 'ESSAI 0063 : tout est bon';
end;
$$;
rollback;
