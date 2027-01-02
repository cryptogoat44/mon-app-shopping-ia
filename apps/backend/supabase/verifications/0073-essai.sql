-- Essai de la migration 0073 (pays, numéros d'essai, demandes de retrait). À
-- lancer sur une base d'ESSAI seulement (jamais spotto-prod) : tout se passe
-- dans une transaction annulée à la fin, rien ne reste. Résultat attendu :
-- « ESSAI 0073 : tout est bon » dans les messages, et aucune erreur.
begin;
do $$
declare
  a uuid := gen_random_uuid();
  b uuid := gen_random_uuid();
  c uuid := gen_random_uuid();
  chef uuid := gen_random_uuid();
  base text := 'https://essai.invalid/storage/v1/object/public/';
  p1 uuid; p2 uuid; p3 uuid; p4 uuid; v1 uuid; r1 uuid; r2 uuid;
  r record;
begin
  insert into auth.users (id, email) values
    (a, 'essai73-a@exemple.invalid'), (b, 'essai73-b@exemple.invalid'), (c, 'essai73-c@exemple.invalid'), (chef, 'essai73-chef@exemple.invalid');
  insert into admins (user_id) values (chef);

  -- Les fichiers : la même image chez deux personnes, une autre de même taille, et la photo de profil d'une troisième.
  insert into storage.objects (bucket_id, name, metadata) values
    ('post-media', a || '/nue.jpg', '{"eTag": "\"e1\"", "size": 1000}'),
    ('post-media', a || '/nue-mini.jpg', '{"eTag": "\"e2\"", "size": 100}'),
    ('post-media', b || '/copie.jpg', '{"eTag": "\"e1\"", "size": 1000}'),
    ('post-media', b || '/autre.jpg', '{"eTag": "\"e9\"", "size": 1000}'),
    ('vault-media', b || '/seule.jpg', '{"eTag": "\"e1\"", "size": 1000}'),
    ('avatars', c || '/profil.jpg', '{"eTag": "\"e1\"", "size": 1000}');
  update profiles set avatar_url = base || 'avatars/' || c || '/profil.jpg' where id = c;
  insert into posts (user_id, type, media_kind, media_url, media_thumb_url) values (a, 'lifestyle', 'photo', base || 'post-media/' || a || '/nue.jpg', base || 'post-media/' || a || '/nue-mini.jpg') returning id into p1;
  insert into posts (user_id, type, media_kind, media_url) values (b, 'lifestyle', 'photo', base || 'post-media/' || b || '/copie.jpg') returning id into p2;
  insert into posts (user_id, type, media_kind, media_url) values (b, 'lifestyle', 'photo', base || 'post-media/' || b || '/autre.jpg') returning id into p3;
  insert into posts (user_id, type, media_kind, media_url) values (a, 'lifestyle', 'photo', 'https://boutique.invalid/photo.jpg') returning id into p4;

  set local role service_role;

  -- 1. Le pays : l'app iPhone corrige, le site n'écrit que s'il n'y avait rien.
  assert member_country_seen(a, 'FR', false) = 'FR', 'premier pays';
  assert member_country_seen(a, 'BE', false) = 'FR', 'le site ne remplace pas';
  assert member_country_seen(a, 'US', true) = 'US', 'l''app remplace';
  assert member_country_seen(gen_random_uuid(), 'US', true) is null, 'compte inconnu : rien';

  -- 2. Le numéro d'essai survit au compte, sans lui.
  insert into tryon_provider_jobs (job, provider, user_id) values ('essai-1', 'fashn', b);

  -- 3. Une demande : 48 heures.
  insert into removal_requests (reference, kind, location, contact_name, contact_email) values ('ABCD-2345-EFGH', 'intimate', 'le lien', 'Prénom Nom', 'x@exemple.invalid') returning id into r1;
  assert (select due_at - created_at = interval '48 hours' and state = 'open' from removal_requests where id = r1), '48 heures';
  begin
    insert into removal_requests (reference, kind, location, contact_name, contact_email) values ('0000-1111-OOOO', 'intimate', 'x', 'x', 'x@x');
    raise exception 'un numéro ambigu est passé';
  exception when check_violation then null;
  end;

  -- 4. Les refus.
  select * into r from removal_take_down(b, r1, 'post', p1, 30);
  assert r.outcome = 'not_admin', 'un membre ordinaire : refusé';
  select * into r from removal_take_down(chef, gen_random_uuid(), 'post', p1, 30);
  assert r.outcome = 'request_not_found', 'demande inconnue';
  select * into r from removal_take_down(chef, r1, 'post', p4, 30);
  assert r.outcome = 'target_not_found', 'image d''une boutique : rien à ranger';
  assert (select state from removal_requests where id = r1) = 'open', 'refusé : toujours ouverte';

  -- 5. L'image, sa copie chez un autre, un fichier que plus rien ne montre, et la photo de profil.
  select * into r from removal_take_down(chef, r1, 'post', p1, 30);
  assert r.outcome = 'ok' and r.contents = 3 and r.files = 5, format('trois contenus, cinq fichiers (%s, %s)', r.contents, r.files);
  assert (select count(*) from posts where id in (p1, p2) and hidden_at is not null) = 2, 'les deux publications masquées';
  assert (select hidden_at is null from posts where id = p3), 'même taille, autre image : elle reste';
  assert (select avatar_url is null from profiles where id = c), 'la photo de profil retirée';
  assert (select count(*) from moderation_files where reason = 'removed' and purge_after > now() + interval '29 days') = 5, 'gardés 30 jours';
  assert not exists (select 1 from moderation_files where url like '%autre.jpg'), 'pas l''autre';
  assert (select state = 'removed' and taken_down = 3 and handled_at is not null and handled_by = chef from removal_requests where id = r1), 'demande close';
  assert (select count(*) from notifications where type = 'moderation' and user_id in (a, b, c)) = 3, 'chaque auteur est prévenu';

  -- 6. Une seconde fois : sans danger.
  select * into r from removal_take_down(chef, r1, 'post', p1, 30);
  assert r.outcome = 'ok', 'recommencer ne casse rien';

  -- 7. Refusée : la réponse ; puis les coordonnées effacées.
  insert into removal_requests (reference, kind, location, work, contact_name, contact_email) values ('ZZZZ-2345-EFGH', 'copyright', 'le lien', 'ma photo', 'Prénom Nom', 'x@exemple.invalid') returning id into r2;
  update removal_requests set state = 'refused', handled_at = now(), handled_by = chef, answer = 'Image introuvable.' where id = r2;
  select * into r from removal_take_down(chef, r2, 'post', p3, 30);
  assert r.outcome = 'request_not_found', 'déjà refusée';
  update removal_requests set erased_at = now(), location = null, work = null, contact_name = null, contact_email = null where id = r2;
  begin
    update removal_requests set location = null where id = r1;
    raise exception 'effacée à moitié';
  exception when check_violation then null;
  end;

  -- 8. Compte supprimé : le pays part, le numéro d'essai reste sans la personne.
  reset role;
  delete from auth.users where id in (a, b);
  assert not exists (select 1 from member_country where user_id = a), 'le pays part avec le compte';
  assert (select user_id is null from tryon_provider_jobs where job = 'essai-1'), 'le numéro reste, sans le compte';
  raise notice 'ESSAI 0073 : tout est bon';
end;
$$;
rollback;
