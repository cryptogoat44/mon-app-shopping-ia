-- Vérification de la migration 0079 (« Données »). Lecture seule. À lancer sur
-- la base où la migration vient d'être appliquée (spotto-dev-2, puis la
-- production). Avant elle, false partout, sans erreur.
--
-- Résultat attendu : une seule ligne, true | true | true, soit :
--   journal = true : le journal accepte une consultation (« l ») ;
--   fonctions = true : les huit fonctions sont là, elles ne font que lire, et
--     pour le serveur seul ; une seule (l'adresse e-mail) lit hors de sa portée ;
--   index = true : les sept index de ces lectures sont là.
with fonctions as (
  select to_regprocedure(n.nom) as oid
  from (values
    ('public.admin_find(text)'),
    ('public.admin_email(uuid, text)'),
    ('public.admin_reported_member(text, uuid)'),
    ('public.admin_member(uuid)'),
    ('public.admin_list(text, text, uuid, timestamp with time zone, text, integer)'),
    ('public.admin_lock(text, text)'),
    ('public.admin_object(text, text)'),
    ('public.admin_costs(date)')
  ) as n(nom)
)
select
  exists (
    select 1 from pg_constraint c
    where c.conrelid = to_regclass('public.admin_journal') and c.conname = 'admin_journal_kind_check' and pg_get_constraintdef(c.oid) like '%''l''%'
  ) as journal,
  (select count(*) from fonctions f join pg_proc p on p.oid = f.oid
     where p.provolatile = 's' and p.prosecdef = (p.proname = 'admin_email')
       and has_function_privilege('service_role', p.oid, 'execute')
       and not has_function_privilege('anon', p.oid, 'execute')
       and not has_function_privilege('authenticated', p.oid, 'execute')) = 8 as fonctions,
  (select count(*) from pg_indexes i where i.schemaname = 'public' and i.indexname in (
     'profiles_username_debut_idx', 'product_searches_created_at_idx', 'product_matches_created_at_idx', 'posts_created_at_idx',
     'wishlist_items_created_at_idx', 'vault_items_created_at_idx', 'admin_journal_kind_idx')) = 7 as index;
