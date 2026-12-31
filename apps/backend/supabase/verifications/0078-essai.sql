-- Essai de la migration 0078 (« Retours »). À lancer sur une base d'ESSAI
-- seulement (jamais spotto-prod) : tout se passe dans une transaction annulée à
-- la fin, rien ne reste. Résultat attendu : « ESSAI 0078 : tout est bon » dans
-- les messages, et aucune erreur.
begin;
do $$
declare
  a uuid := gen_random_uuid();
  b uuid := gen_random_uuid();
  t1 uuid; t2 uuid; m1 uuid;
  r record;
begin
  insert into auth.users (id, email) values (a, 'essai78-a@exemple.invalid'), (b, 'essai78-b@exemple.invalid');
  set local role service_role;

  -- 1. Un premier message : une conversation, à répondre.
  select * into r from support_write(a, null, 'problem', 'fr', 'La recherche ne répond plus.', '{"version": "1.0.3 (17)", "device": "iPhone 13, iOS 26.2", "screen": "spotter", "errorCode": "503 search_paused", "errorAt": "2027-01-10T13:21:00Z"}');
  assert r.outcome = 'ok', 'premier message';
  t1 := r.thread_id;
  assert (select state = 'waiting' and waiting_since is not null and due_at is null and error_code = '503 search_paused' from support_threads where id = t1), 'à répondre';

  -- 2. Une minute entre deux messages, cinq par jour, comptés pour toutes ses conversations.
  select * into r from support_write(a, t1, null, 'fr', 'Toujours rien.');
  assert r.outcome = 'minute' and r.retry_at > clock_timestamp(), 'une minute';
  update support_messages set at = at - interval '2 minutes' where thread_id = t1;
  select * into r from support_write(a, null, 'data', 'fr', 'Je voudrais tout ce que vous avez sur moi.');
  t2 := r.thread_id;
  assert r.outcome = 'ok' and (select due_at between created_at + interval '27 days' and created_at + interval '32 days' from support_threads where id = t2), 'un mois pour ses données';
  insert into support_messages (thread_id, body, at) select t2, 'suite', clock_timestamp() - make_interval(mins => 5 + n) from generate_series(1, 3) n;
  update support_messages set at = at - interval '2 minutes' where thread_id = t2;
  select * into r from support_write(a, t2, null, 'fr', 'Encore une chose.');
  assert r.outcome = 'day' and r.retry_at > clock_timestamp() + interval '23 hours', 'cinq par jour';
  select * into r from support_write(b, null, 'idea', 'en', 'A small idea for you.');
  assert r.outcome = 'ok', 'la limite est à chacun';

  -- 3. La conversation d'un autre n'existe pas.
  update support_messages set at = at - interval '2 minutes' where thread_id = r.thread_id;
  select * into r from support_write(b, t1, null, 'fr', 'Je lis chez vous ?');
  assert r.outcome = 'not_found' and (select count(*) = 1 from support_messages where thread_id = t1), 'chacun chez soi';

  -- 4. Une réponse part dans dix secondes ; une seule attend ; elle s'annule.
  select * into r from support_reply(t1, 'Tout est revenu.', 10);
  m1 := r.message_id;
  assert r.outcome = 'ok' and r.leaves_at > clock_timestamp() + interval '8 seconds', 'dix secondes';
  assert (select state = 'answered' and waiting_since is null from support_threads where id = t1), 'répondu';
  assert (select count(*) = 0 from support_departures()), 'pas encore partie : rien à annoncer';
  assert (select l.excerpt = 'La recherche ne répond plus.' and not l.unread from support_list(null, a, 50) l where l.id = t1), 'le membre ne la voit pas encore';
  assert (select l.excerpt = 'Tout est revenu.' from support_list('answered', null, 50) l where l.id = t1), 'l''équipe, oui';
  assert (select outcome = 'pending' from support_reply(t1, 'Deux fois ?', 10)), 'une seule à la fois';
  assert support_cancel(m1) = t1, 'annulée';
  assert (select state = 'waiting' and waiting_since is not null from support_threads where id = t1), 'annulée : à répondre de nouveau';
  select * into r from support_reply(t1, 'Tout est revenu, pour de bon.', 0);
  assert (select array_agg(d.user_id) = array[a] from support_departures() d), 'partie : à annoncer';
  assert (select count(*) = 0 from support_departures()), 'une seule fois';
  assert (select l.unread and l.last_from_team from support_list(null, a, 50) l where l.id = t1), 'le membre la voit, non lue';
  assert support_cancel(r.message_id) is null, 'partie : ne s''annule plus';
  assert exists (select 1 from support_messages where id = r.message_id), 'partie : trop tard';
  assert (select outcome = 'not_found' from support_reply(gen_random_uuid(), 'Personne', 10)), 'conversation inconnue';

  -- 5. Terminée, puis rouverte par un nouveau message : seul le nouveau attend.
  assert support_close(t2, true), 'fermer';
  assert (select state = 'closed' and waiting_since is null from support_threads where id = t2), 'terminée';
  assert support_close(t2, false), 'rouvrir';
  assert (select state = 'waiting' and waiting_since is not null from support_threads where id = t2), 'rouverte à la main : tout attend de nouveau';
  assert support_close(t2, true), 'refermer';
  update support_messages set at = at - interval '2 days' where thread_id in (t1, t2);
  select * into r from support_write(a, t2, null, 'fr', 'Une dernière question.');
  assert r.outcome = 'ok' and (select state = 'waiting' and waiting_since > clock_timestamp() - interval '1 minute' from support_threads where id = t2), 'rouverte';

  -- 6. « Ne plus recevoir ses messages ».
  insert into support_mutes (user_id, until) values (a, clock_timestamp() + interval '30 days');
  update support_messages set at = at - interval '2 days' where thread_id = t2;
  assert (select outcome = 'muted' and retry_at > clock_timestamp() + interval '29 days' from support_write(a, t1, null, 'fr', 'Allô ?')), 'muet';
  assert (select outcome = 'ok' from support_write(a, t2, null, 'fr', 'Et mes données ?')), 'ses données : toujours';

  -- 7. La purge : les détails au bout de 30 jours, tout au bout de 12 mois.
  update support_threads set last_at = clock_timestamp() - interval '31 days' where id = t1;
  perform support_purge();
  assert (select num_nonnulls(app_version, device, screen, error_code, error_at) = 0 from support_threads where id = t1), 'détails effacés';
  update support_threads set last_at = clock_timestamp() - interval '13 months' where id = t1;
  assert support_purge() = 1, 'une conversation effacée';
  assert not exists (select 1 from support_messages where thread_id = t1), 'douze mois';

  -- 8. Le compte part : tout part avec lui.
  reset role;
  delete from auth.users where id = a;
  assert not exists (select 1 from support_threads where user_id = a) and not exists (select 1 from support_mutes where user_id = a), 'compte supprimé';
  raise notice 'ESSAI 0078 : tout est bon';
end;
$$;
rollback;
