-- Vérification de la migration 0060 (réactions aux messages). Lecture
-- seule. À lancer sur la base où la migration vient d'être appliquée
-- (spotto-dev-2, puis la production). Avant la migration (0044 déjà là),
-- elle répond false | false | true | true, sans erreur.
--
-- Résultat attendu : une seule ligne, true | true | true | true, soit :
--   colonne = true : message_reactions.kind existe, un texte jamais vide,
--     « heart » par défaut (chaque « j'aime » d'avant est un cœur) ;
--   six_reactions = true : la règle message_reactions_kind_check n'accepte
--     que les six clés (heart, laugh, wow, sad, angry, thumbs), aucune autre ;
--   une_par_membre = true : toujours une seule réaction par membre et par
--     message (la clé primaire message_id, user_id de 0044) ;
--   fermee_au_public = true : message_reactions garde sa RLS active, sans
--     aucune règle d'accès public, et ni les visiteurs ni les comptes
--     connectés n'ont de droit sur elle.
select
  exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'message_reactions' and column_name = 'kind'
      and data_type = 'text' and is_nullable = 'NO' and column_default = '''heart''::text'
  ) as colonne,
  exists (
    select 1 from pg_constraint c
    where c.conrelid = to_regclass('public.message_reactions') and c.contype = 'c' and c.conname = 'message_reactions_kind_check'
      and pg_get_constraintdef(c.oid) like '%kind%'
      and (select array_agg(m[1] order by m[1]) from regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g') as m)
          = array['angry', 'heart', 'laugh', 'sad', 'thumbs', 'wow']
  ) as six_reactions,
  exists (
    select 1 from pg_constraint c
    where c.conrelid = to_regclass('public.message_reactions') and c.contype = 'p'
      and (select array_agg(a.attname::text order by a.attname) from pg_attribute a where a.attrelid = c.conrelid and a.attnum = any (c.conkey))
          = array['message_id', 'user_id']
  ) as une_par_membre,
  coalesce((select c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace
              where n.nspname = 'public' and c.relname = 'message_reactions'), false)
    and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'message_reactions')
    and not exists (
      select 1 from information_schema.role_table_grants
      where table_schema = 'public' and table_name = 'message_reactions' and grantee in ('PUBLIC', 'anon', 'authenticated')
    ) as fermee_au_public;
