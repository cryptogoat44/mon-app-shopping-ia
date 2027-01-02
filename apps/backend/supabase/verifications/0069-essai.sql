-- Essai de la migration 0069 (photos masquées, retirées, rétablies). À lancer
-- sur une base d'ESSAI seulement (jamais spotto-prod) : tout se passe dans une
-- transaction annulée à la fin, rien ne reste. Résultat attendu :
-- « ESSAI 0069 : tout est bon » dans les messages, et aucune erreur.
-- Aucun fichier n'est touché : c'est le serveur qui les déplace.
begin;
do $$
declare
  a uuid := gen_random_uuid();
  b uuid := gen_random_uuid();
  chef uuid := gen_random_uuid();
  base text := 'https://essai.exemple.invalid/storage/v1/object/public/';
  pa text;
  v_look uuid := gen_random_uuid();
  v_achat uuid := gen_random_uuid();
  v_envie uuid := gen_random_uuid();
  v_piece uuid := gen_random_uuid();
  v_vault uuid := gen_random_uuid();
  v_wish uuid := gen_random_uuid();
  v_col uuid := gen_random_uuid();
  v_col2 uuid := gen_random_uuid();
  v_item uuid := gen_random_uuid();
  v_photos uuid[] := array[gen_random_uuid(), gen_random_uuid(), gen_random_uuid()];
  v_hide uuid;
  v_suspend uuid;
  v_id uuid;
  n integer;
  r record;
begin
  insert into auth.users (id, email) values (a, 'essai69-a@exemple.invalid'), (b, 'essai69-b@exemple.invalid'), (chef, 'essai69-c@exemple.invalid');
  insert into admins (user_id) values (chef);
  pa := base || 'post-media/' || a || '/';
  update profiles set avatar_url = base || 'avatars/' || a || '/avatar-1.jpg' where id = a;
  insert into posts (id, user_id, type, media_kind, media_url, media_thumb_url, privacy) values
    (v_look, a, 'lifestyle', 'photo', pa || 'look.jpg', pa || 'look-mini.jpg', 'public');
  insert into post_media (post_id, user_id, position, media_url, media_thumb_url) values (v_look, a, 2, pa || 'look2.jpg', pa || 'look2-mini.jpg');
  insert into post_tryons (post_id, pieces) values (v_look, jsonb_build_array(jsonb_build_object('imageUrl', pa || 'essai.jpg', 'imageThumbUrl', pa || 'essai-mini.jpg')));
  insert into vault_items (id, user_id, title, image_url) values (v_vault, a, 'Sac', base || 'vault-media/' || a || '/sac.jpg');
  insert into posts (id, user_id, type, media_kind, media_url, vault_item_id, privacy) values
    (v_achat, a, 'purchase', 'photo', base || 'vault-media/' || a || '/sac.jpg', v_vault, 'public');
  insert into wishlist_items (id, user_id, title, image_url) values (v_wish, a, 'Veste', 'https://boutique.exemple.invalid/veste.jpg');
  insert into posts (id, user_id, type, media_kind, media_url, media_thumb_url, wishlist_item_id, privacy) values
    (v_envie, a, 'wish', 'photo', pa || 'envie.jpg', pa || 'envie-mini.jpg', v_wish, 'public');
  insert into piece_sends (id, sender_id, recipient_id, title, image_url, image_thumb_url, merchant_url) values
    (v_piece, a, b, 'Veste', 'https://boutique.exemple.invalid/x.jpg', pa || 'piece-mini.jpg', 'https://boutique.exemple.invalid/x');
  insert into collections (id, user_id, name, visibility) values (v_col, a, 'Été', 'friends'), (v_col2, a, 'Hiver', 'friends');
  insert into collection_items (id, collection_id, wishlist_item_id, user_id) values (v_item, v_col, v_wish, a);
  insert into collection_items (collection_id, wishlist_item_id, user_id) values (v_col2, v_wish, a);
  insert into collection_image_copies (wishlist_item_id, user_id, image_url, image_thumb_url) values (v_wish, a, pa || 'copie.jpg', pa || 'copie-mini.jpg');

  set local role service_role;

  -- 1. Rien de masqué : rien à faire. L'adresse d'une boutique, ou le dossier d'un autre : jamais.
  assert moderation_files_sync() = 0, 'rien de masqué';
  assert not moderation_file_owned('https://boutique.exemple.invalid/x.jpg', a), 'une boutique';
  assert not moderation_file_owned(pa || 'look.jpg', b), 'le dossier d''un autre';
  assert not moderation_file_owned(pa || '../' || b || '/x.jpg', a), 'un chemin détourné';
  assert not moderation_file_owned(null, a), 'aucune adresse';

  -- 2. Publication masquée : ses deux photos, leurs miniatures et la pièce essayée.
  select m.action_id into v_hide from moderation_apply(chef, 'hide', 'post', v_look, 'inappropriate', null) m;
  assert moderation_files_sync() = 6, 'six fichiers à ranger';
  assert moderation_files_sync() = 6, 'relancée : les mêmes';
  select count(*) into n from moderation_files_claim(4);
  assert n = 4, 'quatre pris';
  select count(*) into n from moderation_files_claim(50);
  assert n = 2, 'les deux autres seulement';
  select count(*) into n from moderation_files_claim(50);
  assert n = 0, 'personne ne reprend un fichier déjà pris';
  for r in select m.id, m.url from moderation_files m loop
    assert moderation_files_done(r.id, 'pending', case when r.url like '%look2-mini.jpg' then 'failed' else 'done' end)
      = case when r.url like '%look2-mini.jpg' then 'retry' else 'ok' end, 'fini';
  end loop;
  assert (select count(*) from moderation_files m where m.state = 'held') = 5, 'cinq rangés';
  assert (select m.state = 'pending' and m.attempts = 1 and m.next_try_at > now() and m.claimed_until is null from moderation_files m where m.url like '%look2-mini.jpg'), 'un échec attend son tour';
  assert moderation_files_sync() = 1, 'il reste le fichier en échec';

  -- 3. Rétablie : tous reviennent, même celui qui n'était pas parti ; puis plus aucune ligne.
  perform moderation_undo(chef, v_hide, null);
  assert moderation_files_sync() = 6, 'six à remettre';
  assert not exists (select 1 from moderation_files m where m.state <> 'restoring'), 'à remettre';
  for r in select * from moderation_files_claim(50) loop
    assert moderation_files_done(r.id, r.state, 'done') = 'ok', 'remis';
  end loop;
  assert (select count(*) from moderation_files) = 0, 'plus rien à suivre';

  -- 4. La décision change pendant le déplacement : à reprendre, jamais « rangé » à tort.
  select m.action_id into v_hide from moderation_apply(chef, 'hide', 'post', v_look, 'inappropriate', null) m;
  perform moderation_files_sync();
  select c.id into v_id from moderation_files_claim(1) c;
  perform moderation_undo(chef, v_hide, null);
  perform moderation_files_sync();
  assert moderation_files_done(v_id, 'pending', 'done') = 'changed', 'la décision a changé';
  assert (select m.state = 'restoring' and m.claimed_until is null and m.attempts = 0 from moderation_files m where m.id = v_id), 'à remettre';
  delete from moderation_files;
  assert moderation_files_done(v_id, 'pending', 'done') = 'gone', 'ligne disparue';

  -- 5. Un achat masqué : la photo de la pièce suit ; la publication supprimée, elle revient.
  perform moderation_apply(chef, 'hide', 'post', v_achat, 'inappropriate', null);
  assert moderation_files_sync() = 1, 'la photo de l''achat';
  update moderation_files set state = 'held';
  delete from posts where id = v_achat;
  assert moderation_files_sync() = 1, 'elle revient';
  assert (select m.state from moderation_files m) = 'restoring', 'à remettre dans Mes achats';
  -- La pièce aussi supprimée : plus rien ne la montre, elle s'efface.
  delete from vault_items where id = v_vault;
  assert moderation_files_sync() = 1, 'un fichier';
  assert (select m.state from moderation_files m) = 'purging', 'à effacer';
  delete from moderation_files;

  -- 6. Une collection masquée : la copie reste tant qu'une autre collection la montre.
  perform moderation_apply(chef, 'hide', 'collection', v_col, 'inappropriate', null);
  assert moderation_files_sync() = 0, 'encore montrée ailleurs';
  update collections set visibility = 'private' where id = v_col2;
  assert moderation_files_sync() = 2, 'plus montrée : rangée';
  update moderation_files set state = 'held';

  -- 7. « Retirer l'image » de cette envie : gardée 30 jours, puis effacée.
  select x.outcome, x.action_id into r from moderation_remove_collection_image_kept(chef, v_col, v_item, null, 30) x;
  assert r.outcome = 'ok', 'retirée';
  assert (select count(*) from moderation_files m where m.reason = 'removed' and m.state = 'held' and m.moderation_action_id = r.action_id and m.purge_after > now() + interval '29 days') = 2, 'déjà rangées : gardées 30 jours';
  assert moderation_files_sync() = 0, 'rien à faire avant 30 jours';
  update moderation_files set purge_after = now() - interval '1 minute';
  assert moderation_files_sync() = 2, '30 jours passés';
  assert not exists (select 1 from moderation_files m where m.state <> 'purging'), 'à effacer';
  delete from moderation_files;

  -- 8. « Retirer l'image » d'une publication : l'adresse d'une boutique n'est pas suivie ; un refus ne note rien.
  select x.outcome into r from moderation_remove_image_kept(chef, 'post', v_look, null, 30) x;
  assert r.outcome = 'not_a_copy', 'une photo publiée par la personne';
  select x.outcome into r from moderation_remove_image_kept(a, 'post', v_envie, null, 30) x;
  assert r.outcome = 'not_admin', 'pas un administrateur';
  assert (select count(*) from moderation_files) = 0, 'un refus ne note rien';
  select x.outcome into r from moderation_remove_image_kept(chef, 'post', v_envie, null, 30) x;
  assert r.outcome = 'ok', 'retirée';
  assert (select count(*) from moderation_files m where m.state = 'pending' and m.reason = 'removed') = 2, 'l''image et sa miniature';
  assert (select p.media_url is null and p.media_removed_at is not null from posts p where p.id = v_envie), 'la publication ne la montre plus';
  select x.outcome into r from moderation_remove_image_kept(chef, 'piece', v_piece, null, 30) x;
  assert r.outcome = 'ok', 'pièce envoyée';
  assert (select count(*) from moderation_files) = 3, 'sa miniature seulement';
  delete from moderation_files;

  -- 9. Compte suspendu : sa photo de profil ; levée, elle revient ; retirée, elle est gardée 30 jours.
  select m.action_id into v_suspend from moderation_apply(chef, 'suspend', 'user', a, 'spam', null) m;
  assert moderation_files_sync() = 1, 'la photo de profil';
  update moderation_files set state = 'held';
  perform moderation_undo(chef, v_suspend, null);
  assert moderation_files_sync() = 1, 'la suspension levée';
  assert (select m.state from moderation_files m) = 'restoring', 'elle revient';
  select x.outcome into r from moderation_remove_profile_part_kept(chef, a, 'avatar', 'inappropriate', null, 30) x;
  assert r.outcome = 'ok', 'retirée';
  assert (select m.state = 'pending' and m.reason = 'removed' from moderation_files m), 'gardée, à ranger';
  select x.outcome into r from moderation_remove_profile_part_kept(chef, a, 'avatar', 'inappropriate', null, 30) x;
  assert r.outcome = 'nothing_to_remove', 'déjà retirée';

  -- 10. Le premier signalement « inapproprié » : une seule personne suffit, avec ses garde-fous.
  reset role;
  update profiles set created_at = now() - interval '3 days' where id = b;
  insert into posts (id, user_id, type, media_kind, media_url, privacy)
    select x, a, 'lifestyle', 'photo', pa || x || '.jpg', 'public' from unnest(v_photos) x;
  insert into reports (reporter_id, target_type, target_id, reason) values (b, 'post', v_photos[1], 'spam');
  set local role service_role;
  select x.outcome into r from moderation_first_report_hide(v_photos[1], b, 2, 1000) x;
  assert r.outcome = 'not_eligible', 'un autre motif ne cache rien';
  insert into reports (reporter_id, target_type, target_id, reason) select b, 'post', x, 'inappropriate' from unnest(v_photos) x;
  select x.outcome into r from moderation_first_report_hide(v_photos[1], chef, 2, 1000) x;
  assert r.outcome = 'not_eligible', 'seul un signalement de cette personne compte';
  select count(*) into n from profiles;
  select x.outcome into r from moderation_first_report_hide(v_photos[1], b, 2, n - 1) x;
  assert r.outcome = 'too_many_members', 'un membre de trop';
  select x.outcome, x.action_id into r from moderation_first_report_hide(v_photos[1], b, 2, n) x;
  assert r.outcome = 'ok', 'cachée';
  assert (select m.automatic and m.admin_id is null and m.reason = 'inappropriate' and m.target_user_id = a from moderation_actions m where m.id = r.action_id), 'au journal, sans dire qui';
  assert (select p.hidden_at is not null from posts p where p.id = v_photos[1]), 'la publication est masquée';
  assert (select count(*) from notifications f where f.user_id = a and f.moderation_action_id = r.action_id) = 1, 'la personne est prévenue';
  assert (select count(*) from reports x where x.target_id = v_photos[1] and x.handled_at is null) = 2, 'les signalements restent à traiter';
  select x.outcome into r from moderation_first_report_hide(v_photos[1], b, 2, 1000) x;
  assert r.outcome = 'already_hidden', 'déjà cachée';
  select x.outcome into r from moderation_first_report_hide(v_photos[2], b, 2, 1000) x;
  assert r.outcome = 'ok', 'la deuxième du jour';
  select x.outcome into r from moderation_first_report_hide(v_photos[3], b, 2, 1000) x;
  assert r.outcome = 'daily_limit', 'jamais une troisième';
  assert (select p.hidden_at is null from posts p where p.id = v_photos[3]), 'elle reste visible';
  -- Classée sans suite : rétablie, et une seule personne ne la cache plus.
  perform moderation_apply(chef, 'dismiss', 'post', v_photos[1], null, null);
  assert (select p.hidden_at is null from posts p where p.id = v_photos[1]), 'rétablie';
  insert into reports (reporter_id, target_type, target_id, reason) values (b, 'post', v_photos[1], 'inappropriate');
  select x.outcome into r from moderation_first_report_hide(v_photos[1], b, 9, 1000) x;
  assert r.outcome = 'already_judged', 'déjà jugée';
  -- Compte de moins d'un jour, puis suspendu ; sa propre photo.
  reset role;
  update profiles set created_at = now() - interval '1 hour' where id = b;
  select x.outcome into r from moderation_first_report_hide(v_photos[3], b, 9, 1000) x;
  assert r.outcome = 'not_eligible', 'un compte tout neuf';
  update profiles set created_at = now() - interval '3 days' where id = b;
  perform moderation_apply(chef, 'suspend', 'user', b, 'spam', null);
  select x.outcome into r from moderation_first_report_hide(v_photos[3], b, 9, 1000) x;
  assert r.outcome = 'not_eligible', 'un compte suspendu';
  select x.outcome into r from moderation_first_report_hide(v_photos[3], a, 9, 1000) x;
  assert r.outcome = 'not_eligible', 'sa propre photo';

  -- 11. Le compte supprimé emporte ses lignes (le serveur vide l'espace).
  delete from auth.users where id = a;
  assert (select count(*) from moderation_files) = 0, 'le compte emporte tout';
  raise notice 'ESSAI 0069 : tout est bon';
end;
$$;
rollback;
