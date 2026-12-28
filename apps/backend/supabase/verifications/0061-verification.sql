-- Vérification de la migration 0061 (le petit « + » des réactions). Lecture
-- seule. À lancer sur la base où la migration vient d'être appliquée
-- (spotto-dev-2, puis la production). Avant la migration (0060 déjà là),
-- elle répond false | false | true | true, sans erreur.
--
-- Résultat attendu : une seule ligne, true | true | true | true, soit :
--   colonne = true : message_reactions.emoji existe, un texte qui peut être
--     vide (vide pour les six réactions) ;
--   regle = true : la règle message_reactions_emoji_check est là (court,
--     jamais une lettre, un chiffre ni un espace) ;
--   six_intactes = true : la règle des six réactions de 0060 n'a pas changé ;
--   fermee_au_public = true : message_reactions garde sa RLS active, sans
--     aucune règle d'accès public, et ni les visiteurs ni les comptes
--     connectés n'ont de droit sur elle.
select
  exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'message_reactions' and column_name = 'emoji'
      and data_type = 'text' and is_nullable = 'YES' and column_default is null
  ) as colonne,
  exists (
    select 1 from pg_constraint c
    where c.conrelid = to_regclass('public.message_reactions') and c.contype = 'c' and c.conname = 'message_reactions_emoji_check'
      and pg_get_constraintdef(c.oid) like '%char_length(emoji)%' and pg_get_constraintdef(c.oid) like '%!~%'
  ) as regle,
  exists (
    select 1 from pg_constraint c
    where c.conrelid = to_regclass('public.message_reactions') and c.contype = 'c' and c.conname = 'message_reactions_kind_check'
      and (select array_agg(m[1] order by m[1]) from regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g') as m)
          = array['angry', 'heart', 'laugh', 'sad', 'thumbs', 'wow']
  ) as six_intactes,
  coalesce((select c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace
              where n.nspname = 'public' and c.relname = 'message_reactions'), false)
    and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'message_reactions')
    and not exists (
      select 1 from information_schema.role_table_grants
      where table_schema = 'public' and table_name = 'message_reactions' and grantee in ('PUBLIC', 'anon', 'authenticated')
    ) as fermee_au_public;
