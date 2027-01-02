-- Vérification de la migration 0076 (« pièces qui plaisent » : sa propre case,
-- membres majeurs, 50 membres soustraction comprise). Lecture seule. À lancer
-- sur la base où la migration vient d'être appliquée (spotto-dev-2, puis la
-- production). Avant la migration, elle répond false partout, sans erreur.
--
-- Résultat attendu : une seule ligne, true | true | true | true | true, soit :
--   sa_case : le type d'accord « piece_trends » existe ;
--   accord : la base relit cette case, et la majorité, avant chaque ligne ;
--   seuil : 50 membres au moins, et des nombres arrondis à la cinquantaine ;
--   version : le serveur voit la version 2 ;
--   fermees : ces fonctions restent réservées au serveur.
with f as (select p.oid, p.proname, p.prosrc from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('usage_consent_day', 'usage_trends_compute', 'usage_stats_version'))
select
  exists (select 1 from pg_enum e where e.enumtypid = to_regtype('public.consent_type') and e.enumlabel = 'piece_trends') as sa_case,
  (select count(*) from f where proname = 'usage_consent_day' and prosrc like '%''piece_trends''%' and prosrc like '%''adult''%' and prosrc not like '%analytics%') = 1 as accord,
  (select count(*) from pg_constraint k where k.conrelid = to_regclass('public.usage_trends') and k.conname in ('usage_trends_50_membres', 'usage_trends_cinquantaines')) = 2 as seuil,
  (select count(*) from f where proname = 'usage_stats_version' and prosrc like '%return 2;%') = 1 as version,
  (select count(*) from f where not has_function_privilege('anon', oid, 'execute') and not has_function_privilege('authenticated', oid, 'execute') and has_function_privilege('service_role', oid, 'execute')) = 3 as fermees;
