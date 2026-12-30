-- Essai de la migration 0071 (signalé, accepté, refusé ; privée d'abord ; accord
-- retiré). À lancer sur une base d'ESSAI seulement (jamais spotto-prod) : tout
-- se passe dans une transaction annulée à la fin, rien ne reste. Résultat
-- attendu : « ESSAI 0071 : tout est bon » dans les messages, et aucune erreur.
begin;
do $$
declare
  a uuid := gen_random_uuid();
  b uuid := gen_random_uuid();
  v_search uuid;
  m uuid[] := array(select gen_random_uuid() from generate_series(1, 7));
  o text[] := array(select repeat(chr(96 + n), 64) from generate_series(1, 6) n) || array[repeat('0', 64), repeat('1', 64)];
  v_id uuid;
  v_item uuid;
  v_mine uuid;
  r record;
begin
  insert into auth.users (id, email) values (a, 'essai71-a@exemple.invalid'), (b, 'essai71-b@exemple.invalid');
  insert into product_searches (user_id, source_platform, method, status) values (a, 'photo', 'manual_screenshot', 'completed') returning id into v_search;
  insert into product_matches (id, search_id, rank, product_name, image_url, merchant_url)
    select id, v_search, n, 'Pièce ' || n, 'https://exemple.invalid/' || n || '.jpg', 'https://exemple.invalid/' || n from unnest(m) with ordinality t(id, n);
  insert into reward_refs (ref, user_id, month) values (repeat('a', 32), a, '2026-12');

  set local role service_role;

  -- 1. Sûr : noté, rien dans Mes achats tant que le membre n'est pas là ; un autre membre n'y peut rien.
  assert purchase_report(a, 'essai', o[1], m[1], true, true) = 'ready', 'sûr : prêt';
  assert purchase_report(a, 'essai', o[1], m[1], true, true) is null, 'la même commande : une seule fois';
  assert purchase_report(b, 'essai', o[2], m[1], true, true) is null, 'la pièce d''un autre : rien';
  assert (select count(*) from vault_items where user_id in (a, b)) = 0, 'rien n''entre tout seul dans Mes achats';
  select id into v_id from reported_purchases where order_ref = o[1];
  assert (select count(*) from purchase_answer(b, v_id, true, 'Vol', 'https://exemple.invalid/v.jpg', 'other')) = 0, 'l''achat d''un autre : rien';

  -- 2. L'app l'ajoute : « signalé », pas « vérifié », et vue du membre seul.
  select * into r from purchase_answer(a, v_id, true, 'Escarpins', 'https://exemple.invalid/1.jpg', 'shoes');
  assert r.vault_item_id is not null and not r.already, 'ajoutée';
  v_item := r.vault_item_id;
  assert exists (select 1 from vault_items where id = v_item and reported and not verified and friends_see = false and category = 'shoes' and title = 'Escarpins'), 'signalée, privée';
  select * into r from purchase_answer(a, v_id, true, 'Escarpins', 'https://exemple.invalid/1.jpg', 'shoes');
  assert r.vault_item_id = v_item and r.already, 'demandé deux fois : la même pièce';

  -- 3. Acceptée des semaines après : « vérifié ». Deux fois de suite : sans effet. Ce que voient les amis ne change pas.
  update vault_items set friends_see = true where id = v_item;
  assert purchase_accept('essai', array[o[1], o[6]]) = 1, 'une vente acceptée';
  assert purchase_accept('essai', array[o[1]]) = 0, 'déjà acceptée';
  assert purchase_accept('autre', array[o[1]]) = 0, 'un autre réseau : rien';
  assert exists (select 1 from vault_items where id = v_item and verified and not reported and friends_see), 'vérifiée, toujours montrée';

  -- 4. Retournée ensuite : plus aucune mention, la pièce reste. Acceptée après un retour : rien.
  assert purchase_withdraw('essai', array[o[1]]) = 1, 'retournée';
  assert exists (select 1 from vault_items where id = v_item and not verified and not reported and friends_see), 'la pièce reste, sans mention';
  assert purchase_accept('essai', array[o[1]]) = 0, 'retournée : le reste';

  -- 5. Refusée avant d'être acceptée : « signalé » s'en va aussi.
  assert purchase_report(a, 'essai', o[2], m[2], true, true) = 'ready', 'prêt';
  select id into v_id from reported_purchases where order_ref = o[2];
  select * into r from purchase_answer(a, v_id, true, 'Veste', 'https://exemple.invalid/2.jpg', 'clothing');
  assert (select reported from vault_items where id = r.vault_item_id), 'signalée';
  assert purchase_withdraw('essai', array[o[2]]) = 1, 'refusée';
  assert not (select reported or verified from vault_items where id = r.vault_item_id), 'plus de mention';

  -- 6. Acceptée avant que le membre n'ouvre l'app : « vérifié » dès l'ajout.
  assert purchase_report(a, 'essai', o[3], m[3], false, true) = 'to_confirm', 'à confirmer';
  assert purchase_accept('essai', array[o[3]]) = 1, 'acceptée';
  select id into v_id from reported_purchases where order_ref = o[3];
  select * into r from purchase_answer(a, v_id, true, 'Montre', 'https://exemple.invalid/3.jpg', 'watches');
  assert exists (select 1 from vault_items where id = r.vault_item_id and verified and not reported and friends_see = false), 'vérifiée, privée';

  -- 7. Montant trop bas : « Oui » ajoute, sans aucune mention, même acceptée.
  assert purchase_report(a, 'essai', o[4], m[4], false, false) = 'to_confirm', 'à confirmer';
  select id into v_id from reported_purchases where order_ref = o[4];
  select * into r from purchase_answer(a, v_id, true, 'Foulard', 'https://exemple.invalid/4.jpg', 'accessories');
  assert purchase_accept('essai', array[o[4]]) = 1, 'acceptée';
  assert not (select reported or verified from vault_items where id = r.vault_item_id), 'ne prouve rien';

  -- 8. Déjà ajoutée à la main : la mention arrive toute seule, ses règles ne changent pas ; deux achats la prouvent.
  insert into vault_items (user_id, product_match_id, title, image_url) values (a, m[5], 'Sac', 'https://exemple.invalid/5.jpg') returning id into v_mine;
  assert (select not verified and not reported and friends_see is null from vault_items where id = v_mine), 'à la main : rien du tout';
  assert purchase_report(a, 'essai', o[5], m[5], false, true) = 'added', 'déjà là';
  assert exists (select 1 from vault_items where id = v_mine and reported and not verified and friends_see is null), 'signalée, règles inchangées';
  assert purchase_report(a, 'essai', o[6], m[5], true, true) = 'added', 'un second achat';
  assert purchase_accept('essai', array[o[6]]) = 1, 'le second accepté';
  assert (select verified and not reported from vault_items where id = v_mine), 'vérifiée';
  assert purchase_withdraw('essai', array[o[6]]) = 1, 'le second retourné';
  assert (select reported and not verified from vault_items where id = v_mine), 'le premier attend encore';

  -- 9. « Non » : écarté pour de bon. Pièce retirée par le membre : jamais remise, et son acceptation ne casse rien.
  assert purchase_report(a, 'essai', o[7], m[6], false, true) = 'to_confirm', 'à confirmer';
  select id into v_id from reported_purchases where order_ref = o[7];
  assert (select count(*) from purchase_answer(a, v_id, false, 'x', 'https://exemple.invalid/6.jpg', 'other')) = 0, '« Non » : aucune pièce';
  assert purchase_accept('essai', array[o[7]]) = 0, 'écarté : rien';
  assert (select count(*) from purchase_answer(a, v_id, true, 'x', 'https://exemple.invalid/6.jpg', 'other')) = 0, 'écarté : plus rien à dire';

  -- 10. Accord retiré (référence effacée) : une réponse positive n'est plus suivie, un retour si.
  delete from reward_refs where user_id = a;
  assert purchase_accept('essai', array[o[5]]) = 0, 'accord retiré : pas suivie';
  assert (select reported and not verified from vault_items where id = v_mine), 'la mention reste comme elle était';
  assert purchase_withdraw('essai', array[o[5]]) = 1, 'un retour';
  assert not (select reported or verified from vault_items where id = v_mine), 'sa mention s''en va';
  reset role;
  raise notice 'ESSAI 0071 : tout est bon';
end;
$$;
rollback;
