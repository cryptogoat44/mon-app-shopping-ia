-- Vérification de la migration 0059 (effacer l'historique). Lecture seule. À
-- lancer sur la base où la migration vient d'être appliquée (spotto-dev-2,
-- puis la production). Avant la migration, elle répond false | false | true,
-- sans erreur.
--
-- Résultat attendu : une seule ligne, true | true | true, soit :
--   colonne = true : product_searches.erased_at existe (une date avec fuseau) ;
--   vide_par_defaut = true : sans valeur, une recherche n'est jamais effacée d'office ;
--   aucune_effacee = true : aucune recherche n'est encore effacée (juste
--     aussitôt après l'avoir appliquée ; devient false dès qu'un membre efface
--     une recherche, ce qui est normal : le retour en arrière n'est alors plus
--     conseillé, voir l'en-tête de la migration).
select
  exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'product_searches' and column_name = 'erased_at' and data_type = 'timestamp with time zone'
  ) as colonne,
  exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'product_searches' and column_name = 'erased_at' and column_default is null and is_nullable = 'YES'
  ) as vide_par_defaut,
  case
    when not exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'product_searches' and column_name = 'erased_at'
    ) then true
    else (xpath('/row/n/text()', query_to_xml('select count(*) as n from product_searches where erased_at is not null', false, true, '')))[1]::text = '0'
  end as aucune_effacee;
