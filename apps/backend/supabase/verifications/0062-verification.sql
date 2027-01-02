-- Vérification de la migration 0062 (accord pour les liens affiliés). Lecture
-- seule. À lancer sur la base où la migration vient d'être appliquée
-- (spotto-dev-2, puis la production). Avant la migration, elle répond
-- false | true, sans erreur.
--
-- Résultat attendu : une seule ligne, true | true, soit :
--   valeur = true : « affiliate_links » est dans la liste des consentements ;
--   anciennes_intactes = true : les six valeurs d'avant sont toujours là.
select
  exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid where t.typname = 'consent_type' and e.enumlabel = 'affiliate_links') as valeur,
  (select count(*) from pg_enum e join pg_type t on t.oid = e.enumtypid
     where t.typname = 'consent_type'
       and e.enumlabel in ('terms', 'privacy_policy', 'marketing_email', 'age_declaration', 'analytics', 'analyse_video_ia')) = 6 as anciennes_intactes;
