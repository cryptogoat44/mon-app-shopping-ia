-- Essai de la migration 0068 (achat signalé, ajouté, écarté, retourné), AVANT
-- 0071 : après elle, 0071-essai.sql le remplace (deux mentions au lieu d'une). À
-- lancer sur une base d'ESSAI seulement (jamais spotto-prod) : tout se passe
-- dans une transaction annulée à la fin, rien ne reste. Résultat attendu :
-- « ESSAI 0068 : tout est bon » dans les messages, et aucune erreur.
begin;
do $$
declare
  a uuid := gen_random_uuid();
  b uuid := gen_random_uuid();
  v_search uuid;
  m uuid[] := array(select gen_random_uuid() from generate_series(1, 5));
  o text[] := array(select repeat(chr(96 + n), 64) from generate_series(1, 6) n);
  v_id uuid;
  v_item uuid;
  v_mine uuid;
  r record;
begin
  insert into auth.users (id, email) values (a, 'essai68-a@exemple.invalid'), (b, 'essai68-b@exemple.invalid');
  insert into product_searches (user_id, source_platform, method, status) values (a, 'photo', 'manual_screenshot', 'completed') returning id into v_search;
  insert into product_matches (id, search_id, rank, product_name, image_url, merchant_url)
    select id, v_search, n, 'Pièce ' || n, 'https://exemple.invalid/' || n || '.jpg', 'https://exemple.invalid/' || n from unnest(m) with ordinality t(id, n);

  set local role service_role;

  -- 1. Sûr : noté, mais rien dans Mes achats tant que le membre n'est pas là.
  assert purchase_report(a, 'essai', o[1], m[1], true, true) = 'ready', 'sûr : prêt';
  assert purchase_report(a, 'essai', o[1], m[1], true, true) is null, 'la même commande : une seule fois';
  assert purchase_report(b, 'essai', o[2], m[1], true, true) is null, 'la pièce d''un autre : rien';
  assert (select count(*) from vault_items where user_id in (a, b)) = 0, 'rien n''entre tout seul dans Mes achats';
  select id into v_id from reported_purchases where order_ref = o[1];

  -- 2. L'app l'ajoute : une fois, avec « Achat vérifié ».
  assert (select count(*) from purchase_answer(b, v_id, true, 'Vol', 'https://exemple.invalid/v.jpg', 'other')) = 0, 'l''achat d''un autre : rien';
  select * into r from purchase_answer(a, v_id, true, 'Escarpins', 'https://exemple.invalid/1.jpg', 'shoes');
  assert r.vault_item_id is not null and not r.already, 'ajoutée';
  v_item := r.vault_item_id;
  assert exists (select 1 from vault_items where id = v_item and user_id = a and verified and category = 'shoes' and product_match_id = m[1] and title = 'Escarpins'), 'la pièce, vérifiée';
  select * into r from purchase_answer(a, v_id, true, 'Escarpins', 'https://exemple.invalid/1.jpg', 'shoes');
  assert r.vault_item_id = v_item and r.already, 'demandé deux fois : la même pièce';
  assert (select count(*) from vault_items where user_id = a) = 1, 'une seule';

  -- 3. Retournée : plus de mention, la pièce reste. Deux fois de suite : sans effet.
  assert purchase_withdraw('essai', array[o[1], o[6]]) = 1, 'une commande retirée';
  assert purchase_withdraw('essai', array[o[1]]) = 0, 'déjà retirée';
  assert exists (select 1 from vault_items where id = v_item and not verified), 'la pièce reste, sans mention';

  -- 4. Montant douteux : l'app demande ; « Non » l'écarte pour de bon.
  assert purchase_report(a, 'essai', o[2], m[2], false, true) = 'to_confirm', 'à confirmer';
  select id into v_id from reported_purchases where order_ref = o[2];
  assert (select count(*) from purchase_answer(a, v_id, false, 'x', 'https://exemple.invalid/2.jpg', 'other')) = 0, '« Non » : aucune pièce';
  assert (select state from reported_purchases where id = v_id) = 'dismissed', 'écarté';
  assert (select count(*) from purchase_answer(a, v_id, true, 'x', 'https://exemple.invalid/2.jpg', 'other')) = 0, 'écarté : plus rien à dire';

  -- 5. Montant trop bas : « Oui » ajoute, sans la mention.
  assert purchase_report(a, 'essai', o[3], m[3], false, false) = 'to_confirm', 'à confirmer';
  select id into v_id from reported_purchases where order_ref = o[3];
  select * into r from purchase_answer(a, v_id, true, 'Veste', 'https://exemple.invalid/3.jpg', 'clothing');
  assert exists (select 1 from vault_items where id = r.vault_item_id and not verified), 'ajoutée, non vérifiée';

  -- 6. Déjà ajoutée à la main : la mention arrive toute seule ; deux achats la prouvent, un retour ne suffit pas.
  insert into vault_items (user_id, product_match_id, title, image_url) values (a, m[4], 'Sac', 'https://exemple.invalid/4.jpg') returning id into v_mine;
  assert purchase_report(a, 'essai', o[4], m[4], false, true) = 'added', 'déjà là';
  assert (select verified from vault_items where id = v_mine), 'vérifiée';
  assert purchase_report(a, 'essai', o[5], m[4], true, true) = 'added', 'un second achat';
  assert purchase_withdraw('essai', array[o[4]]) = 1, 'le premier retourné';
  assert (select verified from vault_items where id = v_mine), 'l''autre achat la prouve encore';
  assert purchase_withdraw('essai', array[o[5]]) = 1, 'le second aussi';
  assert not (select verified from vault_items where id = v_mine), 'plus aucun achat ne la prouve';

  -- 7. Pièce ajoutée puis retirée par le membre : jamais remise.
  delete from vault_items where id = v_item;
  assert purchase_report(a, 'essai', o[1], m[1], true, true) is null, 'jamais remise';

  -- 8. Recherche effacée avant la visite : plus rien à ajouter ; le ménage ; le compte supprimé emporte tout.
  assert purchase_report(a, 'essai', o[6], m[5], true, true) = 'ready', 'prêt';
  select id into v_id from reported_purchases where order_ref = o[6];
  delete from product_matches where id = m[5];
  assert (select count(*) from purchase_answer(a, v_id, true, 'x', 'https://exemple.invalid/5.jpg', 'other')) = 0, 'pièce effacée';
  update reported_purchases set reported_at = now() - interval '14 months' where order_ref = o[2];
  assert reported_purchases_purge(13) = 1, 'une ligne de plus de 13 mois';
  reset role;
  delete from auth.users where id in (a, b);
  assert (select count(*) from reported_purchases where user_id = a) = 0, 'le compte emporte tout';
  raise notice 'ESSAI 0068 : tout est bon';
end;
$$;
rollback;
