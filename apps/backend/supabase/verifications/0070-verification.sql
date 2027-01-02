-- Vérification de la migration 0070 (« Site d'administration », étape 1).
-- Lecture seule. À lancer sur la base où la migration vient d'être appliquée
-- (spotto-dev-2, puis la production). Avant elle, false partout, sans erreur.
--
-- Résultat attendu : une seule ligne, true | true | true | true | true, soit :
--   tables = true : les six tables existent, l'état du site tient en une ligne,
--     et une seule session peut être ouverte à la fois ;
--   fermees_au_public = true : RLS active partout, aucune règle d'accès public,
--     aucun droit des visiteurs ni des comptes connectés ;
--   serveur_en_lecture = true : la clé du serveur LIT quatre de ces tables, et
--     n'en modifie, n'en efface ni n'en vide aucune ;
--   journal_garde = true : les deux déclencheurs du journal sont en place et
--     allumés (ni modifier, ni effacer, ni vider) ;
--   fonctions = true : les seize fonctions sont là, pour le serveur seul, et le
--     masquage automatique accepte le mode absence.
with noms(t) as (
  values ('admin_state'), ('admin_sessions'), ('admin_journal'), ('admin_journal_targets'), ('admin_hits'), ('admin_used_codes')
),
cibles as (select t, to_regclass('public.' || t) as oid from noms),
fonctions as (
  select to_regprocedure('public.' || f) as oid
  from (values
    ('admin_note(text, text, text, bigint, uuid, text, text, text, boolean, text, text, uuid, bigint)'),
    ('admin_close_sessions(text, boolean)'),
    ('admin_enter(text, integer, integer, text, text)'),
    ('admin_attempt(text, boolean)'),
    ('admin_attempt_failed(text, bigint, text, text)'),
    ('admin_attempt_undo(text)'),
    ('admin_code_right(bigint, boolean)'),
    ('admin_open_session(text, text, uuid, text, text, boolean)'),
    ('admin_stop()'),
    ('admin_set_absence(date)'),
    ('admin_account_check(uuid)'),
    ('admin_numbers(integer)'),
    ('admin_journal_check()'),
    ('admin_purge()'),
    ('admin_claim_daily(text, date)'),
    ('admin_version()')
  ) as liste(f)
),
droits as (
  select grantee, table_name, privilege_type from information_schema.role_table_grants
  where table_schema = 'public' and table_name in (select t from noms)
)
select
  (select count(oid) from cibles) = 6
    and exists (select 1 from pg_constraint c join cibles k on k.oid = c.conrelid where k.t = 'admin_state' and c.contype = 'p')
    and exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'admin_sessions_one_open_idx' and indexdef like '%UNIQUE%') as tables,
  (select count(*) from cibles k join pg_class c on c.oid = k.oid where c.relrowsecurity) = 6
    and not exists (select 1 from pg_policies where schemaname = 'public' and tablename in (select t from noms))
    and not exists (select 1 from droits where grantee in ('PUBLIC', 'anon', 'authenticated')) as fermees_au_public,
  (select count(*) from cibles) = (select count(oid) from cibles)
    and (select coalesce(string_agg(table_name || ':' || privilege_type, ',' order by table_name, privilege_type), '') from droits where grantee = 'service_role')
      = 'admin_journal:SELECT,admin_journal_targets:SELECT,admin_sessions:SELECT,admin_state:SELECT' as serveur_en_lecture,
  (select count(*) from pg_trigger g join cibles k on k.oid = g.tgrelid
     where k.t = 'admin_journal' and g.tgname in ('admin_journal_guard_rows', 'admin_journal_guard_all') and g.tgenabled in ('O', 'A')) = 2 as journal_garde,
  (select count(*) from fonctions
     where oid is not null
       and has_function_privilege('service_role', oid, 'execute')
       and not has_function_privilege('anon', oid, 'execute')
       and not has_function_privilege('authenticated', oid, 'execute')) = 16
    and (to_regprocedure('public.moderation_auto_hide(text, uuid, integer)') is null
      or pg_get_functiondef(to_regprocedure('public.moderation_auto_hide(text, uuid, integer)')) like '%coalesce(p_threshold, 0) < 1%') as fonctions;
