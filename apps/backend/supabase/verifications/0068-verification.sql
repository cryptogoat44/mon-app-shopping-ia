-- Vérification de la migration 0068 (« L'achat s'ajoute tout seul »). Lecture
-- seule. À lancer sur la base où la migration vient d'être appliquée
-- (spotto-dev-2, puis la production). Avant elle, false partout, sans erreur.
--
-- Résultat attendu : une seule ligne, true | true | true | true, soit :
--   table_achats = true : reported_purchases existe avec ses neuf colonnes, une
--     ligne par commande, sans colonne pour le montant ni la boutique
--     (0071 y ajoute « accepted », laissée de côté ici) ;
--   effacements = true : la ligne part avec le compte ; la recherche ou la
--     pièce de Mes achats effacée, elle reste, vidée de ce lien ;
--   fonctions = true : les cinq fonctions sont là, pour le serveur seul ;
--   fermee_au_public = true : RLS active, aucune règle d'accès public, aucun
--     droit des visiteurs ni des comptes connectés ; le serveur, oui.
with cible as (select to_regclass('public.reported_purchases') as achats),
fonctions as (
  select f.oid
  from (values
    ('public.purchase_report(uuid, text, text, uuid, boolean, boolean)'),
    ('public.purchase_answer(uuid, uuid, boolean, text, text, vault_category)'),
    ('public.purchase_withdraw(text, text[])'),
    ('public.reported_purchases_purge(integer)'),
    ('public.reported_purchases_version()')
  ) as noms(nom), lateral (select to_regprocedure(noms.nom) as oid) f
)
select
  (select string_agg(column_name, ',' order by column_name) from information_schema.columns where table_schema = 'public' and table_name = 'reported_purchases' and column_name <> 'accepted')
    is not distinct from 'id,network,order_ref,product_match_id,proves,reported_at,state,user_id,vault_item_id'
    and exists (select 1 from pg_constraint c, cible where c.conrelid = cible.achats and c.contype = 'u' and pg_get_constraintdef(c.oid) = 'UNIQUE (network, order_ref)') as table_achats,
  (select count(*) from pg_constraint c, cible
     where c.contype = 'f' and c.conrelid = cible.achats
       and ((c.confrelid = 'public.profiles'::regclass and c.confdeltype = 'c')
         or (c.confrelid in ('public.product_matches'::regclass, 'public.vault_items'::regclass) and c.confdeltype = 'n'))) = 3 as effacements,
  (select count(*) from fonctions
     where oid is not null
       and has_function_privilege('service_role', oid, 'execute')
       and not has_function_privilege('anon', oid, 'execute')
       and not has_function_privilege('authenticated', oid, 'execute')) = 5 as fonctions,
  coalesce((select k.relrowsecurity from pg_class k, cible where k.oid = cible.achats), false)
    and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'reported_purchases')
    and not exists (
      select 1 from information_schema.role_table_grants
      where table_schema = 'public' and table_name = 'reported_purchases' and grantee in ('PUBLIC', 'anon', 'authenticated')
    )
    and (select count(*) from information_schema.role_table_grants
           where table_schema = 'public' and table_name = 'reported_purchases' and grantee = 'service_role'
             and privilege_type in ('SELECT', 'INSERT', 'UPDATE', 'DELETE')) = 4 as fermee_au_public;
