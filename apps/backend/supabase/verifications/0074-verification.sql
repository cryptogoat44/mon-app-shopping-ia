-- Vérification de la migration 0074 (« Photos vraiment privées »). Lecture
-- seule. À lancer sur la base où la migration vient d'être appliquée
-- (spotto-dev-2, puis la production). Avant elle, false partout, sans erreur.
--
-- Résultat attendu : une seule ligne, true | true | true | true, soit :
--   fonctions = true : les huit fonctions sont là, pour le serveur seul ;
--   accords = true : consents dit le choix, sur toutes ses lignes ; le serveur ne
--     peut plus en modifier une ; l'essayage y entre à chaque choix ;
--   quotas = true : l'ancien nombre est gardé à chaque réglage, et
--     member_formula en tient compte (faux si 0063 a été relancée après 0074) ;
--   fermee_au_public = true : RLS active sur formula_settings_history, aucun
--     droit des visiteurs ni des comptes connectés.
--
-- Les deux espaces de photos se ferment APRÈS, par scripts/fermer-photos.ts.
with fonctions as (
  select f.oid
  from (values
    ('public.photo_files_renamed(uuid, text[], text[])'),
    ('public.consent_choice()'),
    ('public.tryon_consent_note(uuid, text, text, timestamptz, timestamptz)'),
    ('public.tryon_consents_kept()'),
    ('public.formula_settings_kept()'),
    ('public.member_formula(uuid, boolean, timestamptz)'),
    ('public.member_quota_change(uuid, boolean, timestamptz)'),
    ('public.private_photos_version()')
  ) as noms(nom), lateral (select to_regprocedure(noms.nom) as oid) f
),
declencheurs as (
  select t.tgname, t.tgrelid from pg_trigger t where t.tgname in ('consent_choice', 'tryon_consents_kept', 'formula_settings_kept') and t.tgenabled <> 'D'
)
select
  (select count(*) from fonctions
     where oid is not null
       and has_function_privilege('service_role', oid, 'execute')
       and not has_function_privilege('anon', oid, 'execute')
       and not has_function_privilege('authenticated', oid, 'execute')) = 8 as fonctions,
  exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'consents' and column_name = 'choice')
    and coalesce((xpath('/row/n/text()', query_to_xml('select count(*) as n from public.consents c where to_jsonb(c)->>''choice'' is null', false, true, '')))[1]::text::integer, 0) = 0
    and not has_table_privilege('service_role', 'public.consents', 'update')
    and (select count(*) from declencheurs where (tgname, tgrelid) in (('consent_choice', to_regclass('public.consents')), ('tryon_consents_kept', to_regclass('public.tryon_profiles')))) = 2
    and (select count(*) from pg_enum e join pg_type y on y.oid = e.enumtypid where y.typname = 'consent_type' and e.enumlabel in ('tryon_photo', 'tryon_live')) = 2 as accords,
  exists (select 1 from declencheurs where tgname = 'formula_settings_kept' and tgrelid = to_regclass('public.formula_settings'))
    and coalesce((select p.prosrc like '%formula_settings_history%' from pg_proc p where p.oid = to_regprocedure('public.member_formula(uuid, boolean, timestamptz)')), false) as quotas,
  coalesce((select k.relrowsecurity from pg_class k where k.oid = to_regclass('public.formula_settings_history')), false)
    and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'formula_settings_history')
    and not exists (
      select 1 from information_schema.role_table_grants
      where table_schema = 'public' and table_name = 'formula_settings_history' and grantee in ('PUBLIC', 'anon', 'authenticated')
    ) as fermee_au_public;
