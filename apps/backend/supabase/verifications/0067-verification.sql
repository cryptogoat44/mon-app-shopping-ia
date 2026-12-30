-- Vérification de la migration 0067 (« Avis dans le Fil » : publier l'image
-- d'un essai, et y répondre). Lecture seule. À lancer sur la base où la
-- migration vient d'être appliquée (spotto-dev-2, puis la production). Avant
-- la migration, elle répond false partout, sans erreur.
--
-- Résultat attendu : une seule ligne, true | true | true | true | true | true, soit :
--   table_essais = true : post_tryons existe avec ses quatre colonnes, une
--     ligne par publication ;
--   pieces_et_question = true : une à cinq pièces, une question parmi deux
--     (ou aucune), et « Laquelle ? » entre deux pièces au moins ;
--   table_reponses = true : post_tryon_votes existe avec ses cinq colonnes,
--     une seule réponse par membre et par publication ;
--   suppression_en_cascade = true : l'essai part avec la publication ; les
--     réponses, avec elle ou avec le compte de qui a répondu ;
--   fonctions = true : publier, lire et répondre sont là, pour le serveur seul ;
--   fermees_au_public = true : RLS active, aucune règle d'accès public, aucun
--     droit des visiteurs ni des comptes connectés, aucun déclencheur ; le
--     serveur, oui.
with cibles as (
  select to_regclass('public.post_tryons') as essais, to_regclass('public.post_tryon_votes') as reponses
),
regles as (
  select string_agg(pg_get_constraintdef(c.oid), ' ') as texte
  from pg_constraint c, cibles where c.conrelid = cibles.essais and c.contype = 'c'
),
fonctions as (
  select f.oid
  from (values
    ('public.tryon_post_publish(uuid, uuid, text, text, jsonb, jsonb, text, uuid[])'),
    ('public.tryon_posts_read(uuid, uuid[])'),
    ('public.tryon_vote(uuid, uuid, integer)')
  ) as noms(nom), lateral (select to_regprocedure(noms.nom) as oid) f
)
select
  (select count(*) from information_schema.columns
     where table_schema = 'public' and table_name = 'post_tryons'
       and column_name in ('post_id', 'pieces', 'vote', 'created_at')) = 4
    and exists (select 1 from pg_constraint c, cibles where c.conrelid = cibles.essais and c.contype = 'p' and pg_get_constraintdef(c.oid) = 'PRIMARY KEY (post_id)') as table_essais,
  coalesce((select texte ~ 'jsonb_array_length\(pieces\) >= 1' and texte ~ 'jsonb_array_length\(pieces\) <= 5'
                   and texte ~ 'yes_no' and texte ~ 'which' and texte ~ 'jsonb_array_length\(pieces\) >= 2' from regles), false) as pieces_et_question,
  (select count(*) from information_schema.columns
     where table_schema = 'public' and table_name = 'post_tryon_votes'
       and column_name in ('post_id', 'voter_id', 'choice', 'created_at', 'updated_at')) = 5
    and exists (select 1 from pg_constraint c, cibles where c.conrelid = cibles.reponses and c.contype = 'p' and pg_get_constraintdef(c.oid) = 'PRIMARY KEY (post_id, voter_id)') as table_reponses,
  (select count(*) from pg_constraint c, cibles
     where c.contype = 'f' and c.confdeltype = 'c'
       and ((c.conrelid = cibles.essais and c.confrelid = 'public.posts'::regclass)
         or (c.conrelid = cibles.reponses and c.confrelid in (cibles.essais, 'public.profiles'::regclass)))) = 3 as suppression_en_cascade,
  (select count(*) from fonctions
     where oid is not null
       and has_function_privilege('service_role', oid, 'execute')
       and not has_function_privilege('anon', oid, 'execute')
       and not has_function_privilege('authenticated', oid, 'execute')) = 3 as fonctions,
  (select count(*) from pg_class k, cibles where k.oid in (cibles.essais, cibles.reponses) and k.relrowsecurity) = 2
    and not exists (select 1 from pg_policies where schemaname = 'public' and tablename in ('post_tryons', 'post_tryon_votes'))
    and not exists (
      select 1 from information_schema.role_table_grants
      where table_schema = 'public' and table_name in ('post_tryons', 'post_tryon_votes') and grantee in ('PUBLIC', 'anon', 'authenticated')
    )
    and (select count(*) from information_schema.role_table_grants
           where table_schema = 'public' and table_name in ('post_tryons', 'post_tryon_votes') and grantee = 'service_role'
             and privilege_type in ('SELECT', 'INSERT', 'UPDATE', 'DELETE')) = 8
    and not exists (select 1 from pg_trigger t, cibles where t.tgrelid in (cibles.essais, cibles.reponses) and not t.tgisinternal) as fermees_au_public;
