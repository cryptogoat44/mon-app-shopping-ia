-- Vérification de la migration 0073 (« Prêt pour les États-Unis »). Lecture
-- seule. À lancer sur la base où la migration vient d'être appliquée
-- (spotto-dev-2, puis la production). Avant elle, false partout, sans erreur.
--
-- Résultat attendu : une seule ligne, true | true | true | true | true, soit :
--   compteur_affiche = true : le nombre de recherches est montré pour les deux
--     formules payantes ;
--   tables = true : member_country, tryon_provider_jobs et removal_requests ont
--     leurs colonnes ; le pays part avec le compte, le numéro d'essai reste sans lui ;
--   fonctions = true : les trois fonctions sont là, pour le serveur seul ;
--   fermees_au_public = true : RLS active, aucune règle d'accès public, aucun
--     droit des visiteurs ni des comptes connectés ; le serveur, oui ;
--   copies_reconnues = true : le serveur peut lire l'empreinte des fichiers du
--     stockage (sans elle, seules les copies de même adresse sont retirées).
with tables (nom, colonnes) as (
  values
    ('member_country', 'country,seen_on,user_id'),
    ('tryon_provider_jobs', 'created_at,job,provider,user_id'),
    ('removal_requests', 'answer,contact_email,contact_name,created_at,due_at,erased_at,handled_at,handled_by,id,kind,language,location,reference,state,taken_down,work')
),
fonctions as (
  select to_regprocedure(n.nom) as oid
  from (values
    ('public.member_country_seen(uuid, text, boolean)'),
    ('public.removal_uses(text[])'),
    ('public.removal_take_down(uuid, uuid, text, uuid, integer)')
  ) as n(nom)
)
select
  coalesce((
    select (xpath('/row/v/text()', query_to_xml('select count(*) as v from formula_settings where formula in (''video'', ''miroir'') and searches_shown', false, true, '')))[1]::text = '2'
    where to_regclass('public.formula_settings') is not null
  ), false) as compteur_affiche,
  (select bool_and((select string_agg(c.column_name, ',' order by c.column_name) from information_schema.columns c where c.table_schema = 'public' and c.table_name = t.nom) is not distinct from t.colonnes) from tables t)
    and exists (select 1 from pg_constraint c where c.conrelid = to_regclass('public.member_country') and c.contype = 'f' and c.confrelid = 'public.profiles'::regclass and c.confdeltype = 'c')
    and exists (select 1 from pg_constraint c where c.conrelid = to_regclass('public.tryon_provider_jobs') and c.contype = 'f' and c.confrelid = 'public.profiles'::regclass and c.confdeltype = 'n') as tables,
  (select count(*) from fonctions
     where oid is not null
       and has_function_privilege('service_role', oid, 'execute')
       and not has_function_privilege('anon', oid, 'execute')
       and not has_function_privilege('authenticated', oid, 'execute')) = 3 as fonctions,
  (select bool_and(coalesce((select k.relrowsecurity from pg_class k where k.oid = to_regclass('public.' || t.nom)), false)) from tables t)
    and not exists (select 1 from pg_policies p join tables t on t.nom = p.tablename where p.schemaname = 'public')
    and not exists (
      select 1 from information_schema.role_table_grants g join tables t on t.nom = g.table_name
      where g.table_schema = 'public' and g.grantee in ('PUBLIC', 'anon', 'authenticated')
    )
    and (select count(*) from information_schema.role_table_grants g join tables t on t.nom = g.table_name
           where g.table_schema = 'public' and g.grantee = 'service_role'
             and g.privilege_type in ('SELECT', 'INSERT', 'UPDATE', 'DELETE')) = 12 as fermees_au_public,
  has_schema_privilege('service_role', 'storage', 'usage')
    and has_table_privilege('service_role', 'storage.objects', 'select')
    and exists (select 1 from information_schema.columns c where c.table_schema = 'storage' and c.table_name = 'objects' and c.column_name = 'metadata') as copies_reconnues;
