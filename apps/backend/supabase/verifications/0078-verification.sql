-- Vérification de la migration 0078 (« Retours »). Lecture seule. À lancer sur
-- la base où la migration vient d'être appliquée (spotto-dev-2, puis la
-- production). Avant elle, false partout, sans erreur.
--
-- Résultat attendu : une seule ligne, true | true | true, soit :
--   tables = true : les trois tables ont leurs colonnes, et partent avec le compte ;
--   fonctions = true : les huit fonctions sont là, pour le serveur seul ;
--   fermees_au_public = true : RLS active, aucune règle d'accès public, aucun
--     droit des visiteurs ni des comptes connectés ; le serveur, oui.
with tables (nom, colonnes) as (
  values
    ('support_threads', 'app_version,closed_at,created_at,device,due_at,error_at,error_code,id,language,last_at,number,screen,state,topic,user_id,waiting_since'),
    ('support_messages', 'at,body,from_team,id,notified_at,read_at,thread_id'),
    ('support_mutes', 'until,user_id')
),
fonctions as (
  select to_regprocedure(n.nom) as oid
  from (values
    ('public.support_settle(uuid)'),
    ('public.support_write(uuid, uuid, text, text, text, jsonb)'),
    ('public.support_reply(uuid, text, integer)'),
    ('public.support_cancel(uuid)'),
    ('public.support_close(uuid, boolean)'),
    ('public.support_departures()'),
    ('public.support_list(text, uuid, integer)'),
    ('public.support_purge()')
  ) as n(nom)
)
select
  (select bool_and((select string_agg(c.column_name, ',' order by c.column_name) from information_schema.columns c where c.table_schema = 'public' and c.table_name = t.nom) is not distinct from t.colonnes) from tables t)
    and (select count(*) from pg_constraint c where c.contype = 'f' and c.confdeltype = 'c'
           and c.conrelid in (to_regclass('public.support_threads'), to_regclass('public.support_messages'), to_regclass('public.support_mutes'))) = 3 as tables,
  (select count(*) from fonctions
     where oid is not null
       and has_function_privilege('service_role', oid, 'execute')
       and not has_function_privilege('anon', oid, 'execute')
       and not has_function_privilege('authenticated', oid, 'execute')) = 8 as fonctions,
  (select bool_and(coalesce((select k.relrowsecurity from pg_class k where k.oid = to_regclass('public.' || t.nom)), false)) from tables t)
    and not exists (select 1 from pg_policies p join tables t on t.nom = p.tablename where p.schemaname = 'public')
    and not exists (
      select 1 from information_schema.role_table_grants g join tables t on t.nom = g.table_name
      where g.table_schema = 'public' and g.grantee in ('PUBLIC', 'anon', 'authenticated')
    )
    and (select count(*) from information_schema.role_table_grants g join tables t on t.nom = g.table_name
           where g.table_schema = 'public' and g.grantee = 'service_role'
             and g.privilege_type in ('SELECT', 'INSERT', 'UPDATE', 'DELETE')) = 12 as fermees_au_public;
