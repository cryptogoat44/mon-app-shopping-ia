-- Essai de la migration 0079 (« Données »). À lancer sur une base d'ESSAI
-- seulement (jamais spotto-prod) : tout se passe dans une transaction annulée à
-- la fin, rien ne reste. Résultat attendu : « ESSAI 0079 : tout est bon » dans
-- les messages, et aucune erreur.
begin;
do $$
declare
  a uuid := gen_random_uuid();
  b uuid := gen_random_uuid();
  s1 uuid; s2 uuid; m1 uuid; o1 uuid; o2 uuid; w1 uuid; v1 uuid; c1 uuid; k1 uuid; d1 uuid; g1 uuid; g2 uuid; r1 uuid; r2 uuid; r3 uuid; r4 uuid; r5 uuid; x1 uuid; t1 uuid; q1 uuid;
  v jsonb;
  one record;
  liste text;
begin
  insert into auth.users (id, email) values (a, 'essai79-a@exemple.invalid'), (b, 'essai79-b@exemple.invalid');
  update profiles set username = 'essai79_ana' where id = a;
  update profiles set username = 'essai79xbob', bio = 'Une bio' where id = b;
  set local role service_role;

  -- 1. Chercher : trois lettres au moins, et « _ » n'est pas un joker.
  assert (select array_agg(f.id) = array[a] from admin_find('essai79_') f), 'le tiret bas est une lettre';
  assert (select count(*) = 2 from admin_find('essai79') f), 'le début du nom';
  assert (select count(*) = 1 and bool_and(e.user_id = a) from admin_email(null, 'ESSAI79-A@exemple.invalid') e), 'une adresse entière';
  assert (select count(*) = 0 from admin_email(null, 'essai79') e) and (select count(*) = 0 from admin_email(null, null) e), 'un morceau, ou rien : personne';
  assert (select e.email = 'essai79-b@exemple.invalid' from admin_email(b, null) e), 'l''adresse d''un membre';
  assert (select count(*) = 0 from admin_find('es') f) and (select count(*) = 0 from admin_find('%ana') f), 'deux lettres, ou un joker : rien';

  -- 2. Ce que fait le membre « a ».
  insert into product_searches (user_id, source_platform, method, status, outcome, kept_count, shopping_calls, query, created_at)
    values (a, 'tiktok', (enum_range(null::recognition_method))[1], 'completed', 'found', 1, 1, 'mot que personne ne doit lire', now() - interval '2 minutes') returning id into s1;
  insert into product_searches (user_id, source_platform, method, status, outcome, created_at)
    values (a, 'photo', (enum_range(null::recognition_method))[1], 'failed', 'failure', now() - interval '1 minute') returning id into s2;
  insert into product_matches (search_id, rank, product_name, image_url, merchant_url, merchant_name, price_min, currency)
    values (s1, 1, 'Robe essai', 'images/robe.jpg', 'boutique/robe', 'Boutique essai', 120, 'EUR') returning id into m1;
  insert into match_feedback (user_id, match_id, reason) values (a, m1, 'wrong_price');
  insert into wishlist_items (user_id, title, image_url, price_min, currency) values (a, 'Envie essai', 'images/envie.jpg', 90, 'EUR') returning id into w1;
  insert into vault_items (user_id, title, image_url) values (a, 'Achat essai', 'images/achat.jpg') returning id into v1;
  insert into posts (user_id, type, media_kind, caption, privacy, media_url) values (a, 'lifestyle', 'photo', 'Légende publique', 'public', 'images/p1.jpg') returning id into o1;
  insert into posts (user_id, type, media_kind, caption, privacy, media_url) values (a, 'lifestyle', 'photo', 'Légende pour moi', 'private', 'images/p2.jpg') returning id into o2;
  insert into comments (post_id, user_id, body) values (o1, a, 'Un commentaire') returning id into c1;
  insert into collections (user_id, name) values (a, 'Mes robes') returning id into k1;
  insert into piece_sends (sender_id, recipient_id, title) values (a, b, 'Pièce envoyée') returning id into g1;
  insert into conversations (user_low, user_high) values (least(a, b), greatest(a, b)) returning id into d1;
  insert into messages (conversation_id, sender_id, body) values (d1, a, 'Message signalé') returning id into g2;
  insert into messages (conversation_id, sender_id, body) values (d1, b, 'Message que personne n''a signalé');
  insert into reported_purchases (user_id, network, order_ref, proves, state) values (a, 'essai', repeat('a', 64), true, 'to_confirm') returning id into q1;
  insert into apple_transactions (transaction_id, original_transaction_id, user_id, entitlement, product_id, environment, started_at, ends_at, signed_at, will_renew)
    values ('7900000000001', '7900000000001', a, 'video', 'essai', 'Production', now() - interval '40 days', now() - interval '10 days', now(), true),
           ('7900000000002', '7900000000001', a, 'video', 'essai', 'Production', now() - interval '10 days', now() + interval '10 days', now(), false),
           ('7900000000003', '7900000000003', b, 'miroir', 'essai', 'Sandbox', now() - interval '1 day', now() + interval '10 days', now(), true);
  insert into tryon_events (user_id, item_id, month, status, mode, cost_usd, finished_at) values (a, w1, to_char(now(), 'YYYY-MM'), 'succeeded', 'photo', 0.05, now());
  insert into tryon_reports (user_id, item_id, reason) values (a, w1, 'wrong_piece') returning id into t1;
  insert into removal_requests (reference, kind, location, contact_name, contact_email) values ('ABCD-EFGH-JKMN', 'pictured', 'Une publication', 'Une personne', 'essai79-c@exemple.invalid') returning id into x1;
  insert into reports (reporter_id, target_type, target_id, reason, created_at) values (b, 'message', g2, 'harassment', now() - interval '3 hours') returning id into r1;
  insert into reports (reporter_id, target_type, target_id, reason, created_at) values (b, 'post', o1, 'spam', now() - interval '2 hours') returning id into r2;
  insert into reports (reporter_id, target_type, target_id, reason, created_at) values (b, 'post', o2, 'other', now() - interval '1 hour') returning id into r3;
  insert into reports (reporter_id, target_type, target_id, reason, created_at, handled_at) values (b, 'comment', c1, 'spam', now() - interval '4 hours', now()) returning id into r4;
  insert into reports (reporter_id, target_type, target_id, reason) values (a, 'user', b, 'spam') returning id into r5;

  -- 3. La fiche : des nombres, jamais un texte d'un autre ni un mot cherché.
  v := admin_member(a);
  assert v ->> 'username' = 'essai79_ana' and (v #>> '{searches,n}')::int = 2 and (v #>> '{pieces,n}')::int = 1 and (v #>> '{posts,n}')::int = 2 and v #>> '{wishes,title}' = 'Envie essai', 'la fiche';
  assert (v ->> 'reports_received')::int = 4 and (v ->> 'reports_made')::int = 1 and (v #>> '{rest,comments}')::int = 1 and (v ->> 'tryons')::int = 1, 'les signalements et le reste';
  assert v #>> '{settings,messages_from}' is not null and v::text not like '%exemple.invalid%' and v::text not like '%Message%', 'ni e-mail ni message';
  assert admin_member(gen_random_uuid()) is null, 'membre inconnu';

  -- 4. Chaque liste se lit, filtre par filtre, et sa page suivante aussi.
  for one in
    select * from (values
      ('searches', array['all', 'found', 'nothing', 'failed']), ('pieces', array['all', 'wrong', 'no_price']), ('posts', array['all', 'public', 'not_public', 'hidden']),
      ('wishes', array['all', 'alert', 'sold_out']), ('purchases', array['all', 'verified', 'to_confirm', 'returned', 'manual']), ('subscriptions', array['all', 'current', 'ending', 'refunded']),
      ('reports', array['open', 'handled']), ('removals', array['all']), ('tryon_reports', array['all'])) as n(nom, filtres)
  loop
    foreach liste in array one.filtres loop
      perform count(*) from admin_list(one.nom, liste, null, null, null, 51);
      perform count(*) from admin_list(one.nom, liste, a, null, null, 51);
      perform count(*) from admin_list(one.nom, liste, null, now(), case one.nom when 'subscriptions' then '0' else gen_random_uuid()::text end, 51);
    end loop;
  end loop;
  foreach liste in array array['periods', 'rewards', 'consents', 'reports_made', 'reports_received', 'decisions', 'support', 'tryons', 'comments', 'likes', 'tags', 'followers', 'following', 'requests', 'blocks', 'collections',
    'saved', 'looks', 'stock', 'confirmations', 'clicks', 'notifications', 'devices', 'exports', 'removed'] loop
    perform count(*) from admin_list(liste, 'all', a, null, null, 51);
    perform count(*) from admin_list(liste, 'all', a, now(), case liste when 'support' then '1' else gen_random_uuid()::text end, 51);
    assert (select count(*) = 0 from admin_list(liste, 'all', null, null, null, 51)), 'jamais pour toute l''app : ' || liste;
  end loop;
  assert (select count(*) = 0 from admin_list('trends', 'all', a, null, null, 51)), 'les tendances : rien que leur nombre';

  -- 5. Ce qu'elles rendent.
  assert (select array_agg(l.ref) = array[s2::text, s1::text] from admin_list('searches', 'all', a, null, null, 51) l), 'la plus récente d''abord';
  assert (select array_agg(l.ref) = array[s1::text] from admin_list('searches', 'all', a, now() - interval '1 minute', s2::text, 51) l), 'la page suivante';
  assert (select array_agg(l.ref) = array[s2::text] from admin_list('searches', 'failed', a, null, null, 51) l), 'les pannes';
  assert (select l.data ->> 'wrong' = 'wrong_price' from admin_list('pieces', 'wrong', a, null, null, 51) l), 'une pièce jugée fausse';
  assert (select l.title is null and l.data ->> 'image' is null from admin_list('posts', 'all', a, null, null, 51) l where l.ref = o2::text), 'pour lui seul : ni légende ni photo';
  assert (select l.title = 'Légende publique' from admin_list('posts', 'public', a, null, null, 51) l), 'une publication publique';
  assert (select count(*) = 2 from admin_list('purchases', 'all', a, null, null, 51)) and (select l.ref = q1::text from admin_list('purchases', 'to_confirm', a, null, null, 51) l), 'un achat à confirmer';
  assert (select l.ref = '7900000000001' and (l.data ->> 'will_renew')::boolean is false from admin_list('subscriptions', 'ending', a, null, null, 51) l), 'un abonnement, une ligne : sa dernière période';
  assert (select count(*) = 0 from admin_list('subscriptions', 'all', b, null, null, 51)), 'un essai d''Apple n''est pas un abonnement';
  assert (select array_agg(l.ref) = array[r1::text, r2::text, r3::text] from admin_list('reports', 'open', a, null, null, 51) l), 'à traiter : le plus ancien d''abord';
  assert (select array_agg(l.ref) = array[r2::text, r3::text] from admin_list('reports', 'open', a, now() - interval '3 hours', r1::text, 51) l), 'à traiter : la page suivante';
  assert (select array_agg(l.ref) = array[r4::text] from admin_list('reports', 'handled', a, null, null, 51) l), 'traités';
  assert (select l.data::text not like '%exemple.invalid%' from admin_list('removals', 'all', null, null, null, 51) l where l.ref = x1::text), 'une demande de retrait, sans son adresse';

  -- 6. Faut-il un code ?
  assert (select l.locked is null and l.user_id = a from admin_lock('post', o1::text) l), 'publique : ouverte';
  assert (select l.locked = 'private' from admin_lock('post', o2::text) l), 'pour lui seul : un code';
  assert (select l.locked = 'reported' and l.user_id = a from admin_lock('report', r1::text) l) and (select l.locked is null from admin_lock('report', r2::text) l) and (select l.locked = 'reported' from admin_lock('report', r3::text) l), 'un message signalé : un code';
  assert (select count(*) = 0 from admin_lock('message', g2::text)) and (select count(*) = 0 from admin_lock('post', 'x')) and (select count(*) = 0 from admin_lock('post', gen_random_uuid()::text)), 'inconnu : rien';

  -- 7. Une fiche.
  v := admin_object('search', s1::text);
  assert (v ->> 'typed')::boolean and v::text not like '%mot que personne%' and v #>> '{pieces,0,name}' = 'Robe essai', 'une recherche, sans les mots tapés';
  assert admin_object('piece', m1::text) ->> 'wrong' = 'wrong_price', 'une pièce';
  assert jsonb_array_length(admin_object('post', o1::text) -> 'images') = 1 and admin_object('post', o1::text) ->> 'open_report' = r2::text, 'une publication';
  assert admin_object('wish', w1::text) ->> 'title' = 'Envie essai', 'une Envie';
  assert (admin_object('purchase', v1::text) ->> 'friends')::boolean, 'ajoutée à la main : ses amis la voient';
  assert admin_object('purchase', v1::text) ->> 'state' = 'manual' and admin_object('purchase', q1::text) ->> 'state' = 'to_confirm', 'un achat';
  assert admin_object('subscription', '7900000000001') ->> 'formula' = 'video' and (admin_object('subscription', '7900000000001') ->> 'at')::timestamptz < now() - interval '30 days', 'un abonnement, depuis son début';
  v := admin_object('report', r1::text);
  assert v ->> 'text' = 'Message signalé' and v::text not like '%n''a signalé%' and v ->> 'user_id' = a::text and (v ->> 'people')::int = 1 and v #>> '{reasons,harassment}' = '1', 'le seul message signalé';
  assert admin_object('message', g2::text) is null and admin_object('report', g2::text) is null, 'sans signalement, aucun message';
  assert admin_object('tryon_report', t1::text) ->> 'piece' = 'Envie essai', 'un essayage signalé';
  v := admin_object('removal', x1::text);
  assert v ->> 'location' = 'Une publication' and not v ? 'contact_email' and not v ? 'contact_name', 'une demande de retrait, sans le nom ni l''adresse';
  foreach liste in array array['user', 'comment', 'piece', 'collection'] loop
    insert into reports (reporter_id, target_type, target_id, reason)
      values (b, liste, case liste when 'user' then a when 'comment' then c1 when 'piece' then g1 else k1 end, 'other') returning id into r5;
    assert admin_object('report', r5::text) ->> 'user_id' = a::text, 'signalé : ' || liste;
  end loop;
  delete from comments where id = c1;
  assert (admin_object('report', r4::text) ->> 'gone')::boolean, 'un contenu disparu';

  -- 8. Les coûts du mois, et les pannes depuis minuit.
  v := admin_costs(current_date);
  assert (select (x ->> 'calls')::int = 3 and (x ->> 'searches')::int = 2 and (x ->> 'photos')::int = 1 from jsonb_array_elements(v -> 'members') x where x ->> 'user_id' = a::text) is not false, 'ce que coûte un membre';
  assert (v ->> 'failures_today')::int >= 0 and v ? 'tryon_usd', 'le mois';

  -- 9. Une consultation s'inscrit au journal, et rien d'autre que « g », « c » ou « l ».
  perform admin_note('l', 'fiche_membre', 'done', null, null, null, null, 'essai', false, null, null, a, null);
  begin
    perform admin_note('z', 'fiche_membre', 'done', null, null, null, null, 'essai', false, null, null, a, null);
    raise exception 'un genre inconnu est passé';
  exception when check_violation then null;
  end;
  raise notice 'ESSAI 0079 : tout est bon';
end;
$$;
rollback;
