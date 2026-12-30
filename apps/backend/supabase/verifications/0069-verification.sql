-- Vérification de la migration 0069 (« Quarantaine »). Lecture seule. À lancer
-- sur la base où la migration vient d'être appliquée (spotto-dev-2, puis la
-- production). Avant elle, false partout, sans erreur.
--
-- Résultat attendu : une seule ligne, true | true | true | true, soit :
--   espace_prive = true : l'espace de fichiers « quarantaine » existe et n'est
--     PAS public, et aucune règle d'accès ne le cite ;
--   table_fichiers = true : moderation_files a ses douze colonnes, une ligne
--     par adresse, effacée avec le compte ;
--   fonctions = true : les dix fonctions sont là, pour le serveur seul ;
--   fermee_au_public = true : RLS active, aucune règle d'accès public, aucun
--     droit des visiteurs ni des comptes connectés ; le serveur, oui.
with cible as (select to_regclass('public.moderation_files') as fichiers),
fonctions as (
  select f.oid
  from (values
    ('public.moderation_file_owned(text, uuid)'),
    ('public.moderation_files_sync()'),
    ('public.moderation_files_claim(integer)'),
    ('public.moderation_files_done(uuid, text, text)'),
    ('public.moderation_files_keep(uuid, text[], uuid, integer)'),
    ('public.moderation_remove_image_kept(uuid, text, uuid, text, integer)'),
    ('public.moderation_remove_collection_image_kept(uuid, uuid, uuid, text, integer)'),
    ('public.moderation_remove_profile_part_kept(uuid, uuid, text, text, text, integer)'),
    ('public.moderation_first_report_hide(uuid, uuid, integer, integer)'),
    ('public.moderation_files_version()')
  ) as noms(nom), lateral (select to_regprocedure(noms.nom) as oid) f
)
select
  exists (select 1 from storage.buckets b where b.id = 'quarantaine' and b.public is false)
    and not exists (
      select 1 from pg_policies p
      where p.schemaname = 'storage' and (coalesce(p.qual, '') || coalesce(p.with_check, '')) like '%quarantaine%'
    ) as espace_prive,
  (select string_agg(column_name, ',' order by column_name) from information_schema.columns where table_schema = 'public' and table_name = 'moderation_files')
    is not distinct from 'attempts,claimed_until,created_at,id,moderation_action_id,next_try_at,purge_after,reason,state,updated_at,url,user_id'
    and exists (select 1 from pg_constraint c, cible where c.conrelid = cible.fichiers and c.contype = 'u' and pg_get_constraintdef(c.oid) = 'UNIQUE (url)')
    and exists (
      select 1 from pg_constraint c, cible
      where c.conrelid = cible.fichiers and c.contype = 'f' and c.confrelid = 'public.profiles'::regclass and c.confdeltype = 'c'
    ) as table_fichiers,
  (select count(*) from fonctions
     where oid is not null
       and has_function_privilege('service_role', oid, 'execute')
       and not has_function_privilege('anon', oid, 'execute')
       and not has_function_privilege('authenticated', oid, 'execute')) = 10 as fonctions,
  coalesce((select k.relrowsecurity from pg_class k, cible where k.oid = cible.fichiers), false)
    and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'moderation_files')
    and not exists (
      select 1 from information_schema.role_table_grants
      where table_schema = 'public' and table_name = 'moderation_files' and grantee in ('PUBLIC', 'anon', 'authenticated')
    )
    and (select count(*) from information_schema.role_table_grants
           where table_schema = 'public' and table_name = 'moderation_files' and grantee = 'service_role'
             and privilege_type in ('SELECT', 'INSERT', 'UPDATE', 'DELETE')) = 4 as fermee_au_public;
