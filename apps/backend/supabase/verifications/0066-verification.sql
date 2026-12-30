-- Vérification de la migration 0066 (statistiques d'usage). Lecture seule. À
-- lancer sur la base où la migration vient d'être appliquée (spotto-dev-2, puis
-- la production). Avant la migration, elle répond false partout, sans erreur.
--
-- Résultat attendu : une seule ligne, true | true | true | true | true, soit :
--   tables : les trois tables et la vue « tendances » existent ;
--   fermees : aucune n'est lisible par un visiteur ni par un compte connecté ;
--   fonctions : les six fonctions existent, réservées au serveur ;
--   seuil : la base refuse elle-même un groupe de moins de 50 membres ;
--   figees : le serveur ne peut ni modifier ni effacer une tendance calculée.
with t(name) as (values ('usage_events'), ('usage_trend_months'), ('usage_trends'), ('tendances')),
c as (select p.oid, p.relname, p.relkind, p.relrowsecurity from t join pg_class p on p.oid = to_regclass('public.' || t.name)),
f(name) as (values ('usage_consent_day'), ('usage_event_record'), ('usage_events_forget'), ('usage_events_purge'), ('usage_trends_compute'), ('usage_stats_version'))
select
  (select count(*) from c) = 4 as tables,
  (select count(*) from c where (c.relrowsecurity or c.relkind = 'v')
     and not has_table_privilege('anon', c.oid, 'select') and not has_table_privilege('authenticated', c.oid, 'select')) = 4 as fermees,
  (select count(*) from f join pg_proc p on p.proname = f.name and p.pronamespace = 'public'::regnamespace
     where not has_function_privilege('anon', p.oid, 'execute') and not has_function_privilege('authenticated', p.oid, 'execute')
       and has_function_privilege('service_role', p.oid, 'execute')) = 6 as fonctions,
  (select count(*) from pg_constraint k join c on c.oid = k.conrelid
     where c.relname = 'usage_trends' and k.conname = 'usage_trends_50_membres' and pg_get_constraintdef(k.oid) like '%members >= 50%') = 1 as seuil,
  (select count(*) from c where c.relname in ('usage_trend_months', 'usage_trends')
     and not has_table_privilege('service_role', c.oid, 'update') and not has_table_privilege('service_role', c.oid, 'delete')) = 2 as figees;
