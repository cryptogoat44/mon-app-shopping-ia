-- Essai de la migration 0074 (photos privées, preuve des accords, quotas d'un
-- abonné). À lancer sur une base d'ESSAI seulement (jamais spotto-prod) : tout
-- se passe dans une transaction annulée à la fin, rien ne reste. Résultat
-- attendu : « ESSAI 0074 : tout est bon » dans les messages, et aucune erreur.
-- Aucun fichier n'est touché : c'est le serveur qui les renomme.
begin;
do $$
declare
  a uuid := gen_random_uuid();
  b uuid := gen_random_uuid();
  g uuid := gen_random_uuid();
  base text := 'https://essai.exemple.invalid/storage/v1/object/public/';
  pa text;
  va text;
  v_look uuid := gen_random_uuid();
  v_achat uuid := gen_random_uuid();
  v_vault uuid := gen_random_uuid();
  v_autre uuid := gen_random_uuid();
  t0 timestamptz := '2031-03-10 15:20:00+01';
  f record;
  c record;
  v_urls text[];
  v_refused boolean := false;
begin
  insert into auth.users (id, email) values (a, 'essai74-a@exemple.invalid'), (b, 'essai74-b@exemple.invalid'), (g, 'essai74-g@exemple.invalid');
  update profiles set created_at = '2031-01-20 09:00:00+01' where id in (a, b, g);
  pa := base || 'post-media/' || a || '/';
  va := base || 'vault-media/' || a || '/';
  insert into posts (id, user_id, type, media_kind, media_url, media_thumb_url, privacy) values (v_look, a, 'lifestyle', 'photo', pa || 'un.jpg', pa || 'un-mini.jpg', 'private');
  insert into post_media (post_id, user_id, position, media_url, media_thumb_url) values (v_look, a, 2, pa || 'deux.jpg', pa || 'deux-mini.jpg');
  insert into vault_items (id, user_id, title, image_url) values (v_vault, a, 'Sac', va || 'sac.jpg');
  insert into posts (id, user_id, type, media_kind, media_url, vault_item_id, privacy) values (v_achat, a, 'purchase', 'photo', va || 'sac.jpg', v_vault, 'private');
  -- La même adresse chez quelqu'un d'autre : jamais touchée.
  insert into posts (id, user_id, type, media_kind, media_url, privacy) values (v_autre, b, 'lifestyle', 'photo', pa || 'un.jpg', 'public');

  set local role service_role;

  -- 1. Les fichiers renommés : partout où la photo est écrite, chez ce membre seulement ; relancée, la même réponse.
  v_urls := photo_files_renamed(a, array[pa || 'un.jpg', pa || 'un-mini.jpg', pa || 'deux.jpg', pa || 'deux-mini.jpg', va || 'sac.jpg', pa || 'parti.jpg'],
                                array[pa || 'x1.jpg', pa || 'x1-mini.jpg', pa || 'x2.jpg', pa || 'x2-mini.jpg', va || 'x3.jpg', pa || 'x4.jpg']);
  assert cardinality(v_urls) = 5 and not (pa || 'x4.jpg') = any (v_urls), 'cinq servent, celle d''une photo partie non';
  assert (select media_url = pa || 'x1.jpg' and media_thumb_url = pa || 'x1-mini.jpg' from posts where id = v_look), 'la photo et sa miniature';
  assert (select media_url = pa || 'x2.jpg' and media_thumb_url = pa || 'x2-mini.jpg' from post_media where post_id = v_look), 'la deuxième photo';
  assert (select image_url = va || 'x3.jpg' from vault_items where id = v_vault) and (select media_url = va || 'x3.jpg' from posts where id = v_achat), 'l''achat et sa publication ensemble';
  assert (select media_url = pa || 'un.jpg' from posts where id = v_autre), 'jamais chez un autre membre';
  assert cardinality(photo_files_renamed(a, array[pa || 'un.jpg'], array[pa || 'x1.jpg'])) = 1, 'relancée : la même réponse';
  assert cardinality(photo_files_renamed(a, array[]::text[], array[]::text[])) = 0, 'rien à renommer';

  -- 2. La preuve des accords : une ligne par choix, avec le mot juste.
  insert into consents (user_id, type, revoked_at, document_version, created_at) values (a, 'affiliate_links', t0, 'v1', t0);
  insert into consents (user_id, type, granted_at, document_version, created_at) values (a, 'affiliate_links', t0 + interval '1 day', 'v1', t0 + interval '1 day');
  insert into consents (user_id, type, revoked_at, document_version, created_at) values (a, 'affiliate_links', t0 + interval '2 days', 'v1', t0 + interval '2 days');
  insert into consents (user_id, type, revoked_at, document_version, created_at) values (a, 'affiliate_links', t0 + interval '3 days', 'v1', t0 + interval '3 days');
  assert (select array_agg(choice order by created_at) from consents where user_id = a and type = 'affiliate_links') = array['refused', 'granted', 'withdrawn', 'refused'], 'refus, accord, retrait, refus';
  -- L'analyse des vidéos et la précision par écrit : deux choix séparés, sous le même type.
  insert into consents (user_id, type, granted_at, document_version, created_at) values (a, 'analyse_video_ia', t0, 'analyse-video-ia-2026-10-06', t0);
  insert into consents (user_id, type, revoked_at, document_version, created_at) values (a, 'analyse_video_ia', t0 + interval '1 day', 'piece-nommee-ia-2026-12-01', t0 + interval '1 day');
  assert (select choice from consents where user_id = a and document_version = 'piece-nommee-ia-2026-12-01') = 'refused', 'l''accord des vidéos ne compte pas pour la précision par écrit';

  -- L'essayage : l'accord d'avant n'est plus perdu quand un nouveau le remplace.
  insert into tryon_profiles (user_id, consent_version, consent_accepted_at) values (a, 'photo-1', t0);
  update tryon_profiles set consent_withdrawn_at = t0 + interval '1 day' where user_id = a;
  update tryon_profiles set consent_version = 'photo-2', consent_accepted_at = t0 + interval '2 days', consent_withdrawn_at = null where user_id = a;
  update tryon_profiles set live_consent_version = 'direct-1', live_consent_accepted_at = t0 + interval '3 days', live_consent_withdrawn_at = null where user_id = a;
  update tryon_profiles set age_status = 'adult', age_checked_at = t0 where user_id = a;
  assert (select array_agg(choice || ' ' || document_version order by created_at) from consents where user_id = a and type::text = 'tryon_photo')
    = array['granted photo-1', 'withdrawn photo-1', 'granted photo-2'], 'chaque accord et chaque retrait de la photo';
  assert (select array_agg(choice || ' ' || document_version order by created_at) from consents where user_id = a and type::text = 'tryon_live') = array['granted direct-1'], 'la vidéo et le miroir, à part';
  -- L'accord de la vidéo, puis celui du miroir ; la vidéo retirée seule (le miroir garde sa date), puis le miroir.
  update tryon_profiles set live_consent_version = 'direct-2+video', live_consent_accepted_at = t0 + interval '4 days' where user_id = a;
  update tryon_profiles set live_consent_version = 'direct-2+video+live', live_consent_accepted_at = t0 + interval '5 days' where user_id = a;
  update tryon_profiles set live_consent_version = 'direct-2+live' where user_id = a;
  assert (select live_consent_accepted_at = t0 + interval '5 days' from tryon_profiles where user_id = a), 'le miroir reste accepté';
  update tryon_profiles set live_consent_withdrawn_at = t0 + interval '6 days' where user_id = a;
  assert (select array_agg(choice || ' ' || document_version order by document_version, choice) from consents where user_id = a and type::text = 'tryon_live')
    = array['granted direct-1', 'withdrawn direct-2+live', 'granted direct-2+video', 'withdrawn direct-2+video', 'granted direct-2+video+live'], 'chaque accord et chaque retrait, vidéo et miroir séparés';
  assert (select bool_and(coalesce(granted_at, revoked_at) = created_at) from consents where user_id = a and type::text like 'tryon_%'), 'à leur date';
  -- Une preuve ne se récrit pas.
  begin
    update consents set document_version = 'autre' where user_id = a;
  exception when insufficient_privilege then
    v_refused := true;
  end;
  assert v_refused, 'le serveur ne peut pas modifier un accord';

  reset role;
  -- Un accord d'avant 0074, jamais noté : il l'est au premier changement.
  delete from consents where user_id = a and type::text like 'tryon_%';
  set local role service_role;
  update tryon_profiles set consent_withdrawn_at = t0 + interval '9 days' where user_id = a;
  assert (select array_agg(choice || ' ' || document_version order by created_at) from consents where user_id = a and type::text = 'tryon_photo') = array['granted photo-2', 'withdrawn photo-2'], 'l''accord d''avant, puis son retrait';

  -- 3. Les quotas. Deux abonnés : a jusqu'au 10 avril ; b jusqu'au 1er avril. g est gratuit.
  assert subscription_apply(a, '7401', '741', 'p.miroir', 'miroir', t0, '2031-04-10 15:20:00+02', null, true, null, 'Production', t0) = 'applied', 'a est abonnée';
  assert subscription_apply(b, '7402', '742', 'p.miroir', 'miroir', '2031-03-01 10:00:00+01', '2031-04-01 10:00:00+02', null, true, null, 'Production', t0) = 'applied', 'b est abonné';
  assert not exists (select 1 from member_quota_change(a, true, t0 + interval '1 day')), 'rien ne change : rien à annoncer';
  update formula_settings set photos = 80, live_minutes = 40, searches_per_day = 30 where formula = 'miroir';
  update formula_settings set photos = 3 where formula = 'gratuit';
  update formula_settings_history set replaced_at = t0 + interval '5 days';
  assert (select count(*) from formula_settings_history) = 2, 'les deux anciens réglages sont gardés';
  select * into f from member_formula(a, true, t0 + interval '6 days');
  assert f.photos = 200 and f.searches_per_day is null, 'la baisse attend : 200 photos, aucune limite du jour';
  assert f.live_seconds = 40 * 60, 'la hausse compte tout de suite';
  select * into c from member_quota_change(a, true, t0 + interval '6 days');
  assert c.starts_at = '2031-04-10 15:20:00+02' and c.photos = 200 and c.next_photos = 80 and c.live_minutes = 40 and c.next_live_minutes = 40 and c.searches = c.next_searches, 'annoncée avant, avec sa date';
  select * into f from member_formula(g, true, t0 + interval '6 days');
  assert f.photos = 3, 'compte gratuit : tout de suite';
  assert not exists (select 1 from member_quota_change(g, true, t0 + interval '6 days')), 'et rien à annoncer';
  -- Une deuxième baisse dans le même mois : toujours ce que le mois payé a eu de plus haut.
  update formula_settings set photos = 60, live_minutes = 20 where formula = 'miroir';
  update formula_settings_history set replaced_at = t0 + interval '8 days' where photos = 80;
  select * into f from member_formula(a, true, t0 + interval '9 days');
  assert f.photos = 200 and f.live_seconds = 40 * 60, 'le plus haut du mois';
  -- Renouvelé : les nouveaux nombres, et plus rien à annoncer.
  assert subscription_apply(b, '7402', '743', 'p.miroir', 'miroir', '2031-04-01 10:00:00+02', '2031-05-01 10:00:00+02', null, true, null, 'Production', '2031-04-01 09:00:00+02') = 'applied', 'b renouvelle';
  select * into f from member_formula(b, true, '2031-04-02 10:00:00+02');
  assert f.photos = 60 and f.live_seconds = 20 * 60 and f.searches_per_day = 30, 'au renouvellement : les nouveaux nombres';
  assert not exists (select 1 from member_quota_change(b, true, '2031-04-02 10:00:00+02')), 'plus rien à annoncer';
  -- L'abonnement qui s'arrête : rien à annoncer, rien ne baisse.
  update apple_transactions set will_renew = false where transaction_id = '741';
  assert not exists (select 1 from member_quota_change(a, true, t0 + interval '9 days')), 'résilié : aucun renouvellement à annoncer';
  select * into f from member_formula(a, true, t0 + interval '20 days');
  assert f.photos = 200, 'jusqu''au dernier jour payé';

  reset role;
  -- Compte supprimé : ses accords partent avec lui.
  delete from auth.users where id = a;
  assert not exists (select 1 from consents where user_id = a), 'effacés avec le compte';
  raise notice 'ESSAI 0074 : tout est bon';
end;
$$;
rollback;
