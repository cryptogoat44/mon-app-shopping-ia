-- Vérification de la migration 0064 (« Avis » : l'image d'un essai envoyée à
-- un ami). Lecture seule. À lancer sur la base où la migration vient d'être
-- appliquée (spotto-dev-2, puis la production). Avant la migration (0042 et
-- 0044 déjà là), elle répond false partout, sans erreur.
--
-- Résultat attendu : une seule ligne, true | true | true | true | true | true, soit :
--   empreinte = true : tryon_events.result_sha256 existe, peut être vide, et
--     n'accepte qu'une empreinte (64 caractères hexadécimaux) ;
--   table_envois = true : tryon_shares existe avec ses neuf colonnes ;
--   une_a_cinq_pieces = true : la règle des pièces est là (une à cinq) ;
--   trente_jours = true : aucune image ne peut expirer plus de 30 jours après
--     son envoi, et c'est ce que la base écrit d'elle-même ;
--   suppression_en_cascade = true : la ligne part avec le message, et avec le
--     compte de l'un ou de l'autre membre ;
--   fermee_au_public = true : RLS active, aucune règle d'accès public, aucun
--     droit des visiteurs ni des comptes connectés, aucun déclencheur ; le
--     serveur, oui.
with cible as (select to_regclass('public.tryon_shares') as oid),
regles as (
  select string_agg(pg_get_constraintdef(c.oid), ' ') as texte
  from pg_constraint c, cible where c.conrelid = cible.oid and c.contype = 'c'
)
select
  exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'tryon_events' and column_name = 'result_sha256' and data_type = 'text' and is_nullable = 'YES'
  ) and exists (
    select 1 from pg_constraint c
    where c.conrelid = to_regclass('public.tryon_events') and c.conname = 'tryon_events_result_sha256_check' and pg_get_constraintdef(c.oid) like '%{64}%'
  ) as empreinte,
  (select count(*) from information_schema.columns
     where table_schema = 'public' and table_name = 'tryon_shares'
       and column_name in ('message_id', 'sender_id', 'recipient_id', 'image_path', 'image_width', 'image_height', 'pieces', 'created_at', 'expires_at')) = 9 as table_envois,
  coalesce((select texte ~ 'jsonb_array_length\(pieces\) >= 1' and texte ~ 'jsonb_array_length\(pieces\) <= 5' from regles), false) as une_a_cinq_pieces,
  coalesce((select texte ~ 'expires_at <= \(created_at \+ ''30 days''::interval\)' from regles), false)
    and exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'tryon_shares' and column_name = 'expires_at' and column_default like '%30 days%'
    ) as trente_jours,
  (select count(*) from pg_constraint c, cible
     where c.conrelid = cible.oid and c.contype = 'f' and c.confdeltype = 'c'
       and c.confrelid in ('public.messages'::regclass, 'public.profiles'::regclass)) = 3 as suppression_en_cascade,
  coalesce((select k.relrowsecurity from pg_class k, cible where k.oid = cible.oid), false)
    and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'tryon_shares')
    and not exists (
      select 1 from information_schema.role_table_grants
      where table_schema = 'public' and table_name = 'tryon_shares' and grantee in ('PUBLIC', 'anon', 'authenticated')
    )
    and (select count(*) from information_schema.role_table_grants
           where table_schema = 'public' and table_name = 'tryon_shares' and grantee = 'service_role'
             and privilege_type in ('SELECT', 'INSERT', 'UPDATE', 'DELETE')) = 4
    and not exists (select 1 from pg_trigger t, cible where t.tgrelid = cible.oid and not t.tgisinternal) as fermee_au_public;
