-- Vérification de la migration 0063 (formules). Lecture seule. À lancer sur la
-- base où la migration vient d'être appliquée (spotto-dev-2, puis la
-- production). Avant la migration, elle répond false partout, sans erreur.
--
-- Résultat attendu : une seule ligne, true | true | true | true, soit :
--   tables : les six tables existent ;
--   fermees : aucune n'est lisible par un visiteur ni par un compte connecté ;
--   fonctions : les seize fonctions existent, réservées au serveur, et la suppression
--     d'un compte passe bien par la sienne ;
--   colonnes : les colonnes des trois modes d'essayage sont là.
with t(name) as (values ('formula_settings'), ('purchase_bonuses'), ('member_usage'), ('reward_refs'), ('apple_transactions'), ('apple_notifications')),
f(name) as (values ('apple_transactions_release'), ('apple_periods'), ('member_formula'), ('serpapi_quota_v3'), ('tryon_remaining_v2'), ('tryon_spend'), ('tryon_note_usage'), ('tryon_unreported_seconds'), ('tryon_close_stale'), ('tryon_reserve_v2'),
  ('tryon_finish'), ('tryon_live_beat'), ('grant_purchase_bonus'), ('subscription_apply'), ('formulas_purge'), ('member_formulas_version'))
select
  (select count(*) from t where to_regclass('public.' || t.name) is not null) = 6 as tables,
  (select count(*) from t join pg_class c on c.oid = to_regclass('public.' || t.name)
     where c.relrowsecurity and not has_table_privilege('anon', c.oid, 'select') and not has_table_privilege('authenticated', c.oid, 'select')) = 6 as fermees,
  (select count(*) from f join pg_proc p on p.proname = f.name and p.pronamespace = 'public'::regnamespace
     where not has_function_privilege('anon', p.oid, 'execute') and not has_function_privilege('authenticated', p.oid, 'execute')
       and has_function_privilege('service_role', p.oid, 'execute')) = 16
    and exists (select 1 from pg_trigger where tgname = 'apple_transactions_release' and tgrelid = to_regclass('public.profiles')) as fonctions,
  (select count(*) from information_schema.columns where table_schema = 'public'
     and (table_name, column_name) in (('tryon_events', 'mode'), ('tryon_events', 'unreported'), ('tryon_profiles', 'age_minimum'), ('tryon_usage_months', 'live_cost_usd'))) = 4 as colonnes;
