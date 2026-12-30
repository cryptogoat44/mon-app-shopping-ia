-- Vérification de la migration 0071 (« Signalé, puis accepté »). Lecture seule.
-- À lancer sur la base où la migration vient d'être appliquée (spotto-dev-2,
-- puis la production). Avant elle, false partout, sans erreur.
--
-- Résultat attendu : une seule ligne, true | true | true, soit :
--   colonnes = true : reported_purchases.accepted et vault_items.reported,
--     jamais vides, à false au départ ; vault_items.friends_see, vide au départ ;
--   fonctions = true : les six fonctions sont là, pour le serveur seul, et la
--     sonde répond 2 ;
--   une_mention = true : aucune pièce ne porte les deux mentions à la fois.
with fonctions as (
  select f.oid
  from (values
    ('public.purchase_marks(uuid[])'),
    ('public.purchase_accept(text, text[])'),
    ('public.purchase_report(uuid, text, text, uuid, boolean, boolean)'),
    ('public.purchase_answer(uuid, uuid, boolean, text, text, vault_category)'),
    ('public.purchase_withdraw(text, text[])'),
    ('public.reported_purchases_version()')
  ) as noms(nom), lateral (select to_regprocedure(noms.nom) as oid) f
)
select
  (select count(*) from information_schema.columns c
     where c.table_schema = 'public' and c.data_type = 'boolean'
       and ((c.table_name in ('reported_purchases', 'vault_items') and c.column_name = case c.table_name when 'vault_items' then 'reported' else 'accepted' end and c.is_nullable = 'NO' and c.column_default = 'false')
         or (c.table_name = 'vault_items' and c.column_name = 'friends_see' and c.is_nullable = 'YES' and c.column_default is null))) = 3 as colonnes,
  (select count(*) from fonctions
     where oid is not null
       and has_function_privilege('service_role', oid, 'execute')
       and not has_function_privilege('anon', oid, 'execute')
       and not has_function_privilege('authenticated', oid, 'execute')) = 6
    and coalesce((select p.prosrc ~ 'select 2' from pg_proc p where p.oid = to_regprocedure('public.reported_purchases_version()')), false) as fonctions,
  not exists (select 1 from vault_items v where v.verified and coalesce((to_jsonb(v) ->> 'reported')::boolean, false))
    and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'vault_items' and column_name = 'reported') as une_mention;
