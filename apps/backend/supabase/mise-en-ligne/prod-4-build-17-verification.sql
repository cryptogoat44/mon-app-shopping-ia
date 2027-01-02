-- Vérification (lecture seule) de prod-4-build-17-production.sql. À coller
-- dans l'éditeur SQL de Supabase (spotto-prod), puis « Run ».
-- Résultat attendu : 13 lignes (0062 à 0077), toutes avec
-- tout_est_bon = true. Une ligne à false : copier le résultat à Claude, ne
-- rien relancer à la main. Le détail de chaque contrôle est dans
-- supabase/verifications/NNNN-verification.sql.

select '0062' as migration,
  not exists (select 1 from json_each_text(row_to_json(t)) where value is distinct from 'true') as tout_est_bon
from (
select
  exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid where t.typname = 'consent_type' and e.enumlabel = 'affiliate_links') as valeur,
  (select count(*) from pg_enum e join pg_type t on t.oid = e.enumtypid
     where t.typname = 'consent_type'
       and e.enumlabel in ('terms', 'privacy_policy', 'marketing_email', 'age_declaration', 'analytics', 'analyse_video_ia')) = 6 as anciennes_intactes
) t
union all
select '0063' as migration,
  not exists (select 1 from json_each_text(row_to_json(t)) where value is distinct from 'true') as tout_est_bon
from (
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
     and (table_name, column_name) in (('tryon_events', 'mode'), ('tryon_events', 'unreported'), ('tryon_profiles', 'age_minimum'), ('tryon_usage_months', 'live_cost_usd'))) = 4 as colonnes
) t
union all
select '0064' as migration,
  not exists (select 1 from json_each_text(row_to_json(t)) where value is distinct from 'true') as tout_est_bon
from (
with cible as (select to_regclass('public.tryon_shares') as oid),
regles as (
  select string_agg(pg_get_constraintdef(c.oid), ' ') as texte
  from pg_constraint c, cible where c.conrelid = cible.oid and c.contype = 'c'
)
select
  exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'tryon_events' and column_name = 'result_sha256' and data_type = 'text' and is_nullable = 'YES'
  ) and exists (
    select 1 from pg_constraint c
    where c.conrelid = to_regclass('public.tryon_events') and c.conname = 'tryon_events_result_sha256_check' and pg_get_constraintdef(c.oid) like '%{64}%'
  ) as empreinte,
  (select count(*) from information_schema.columns
     where table_schema = 'public' and table_name = 'tryon_shares'
       and column_name in ('message_id', 'sender_id', 'recipient_id', 'image_path', 'image_width', 'image_height', 'pieces', 'created_at', 'expires_at')) = 9 as table_envois,
  coalesce((select texte ~ 'jsonb_array_length\(pieces\) >= 1' and texte ~ 'jsonb_array_length\(pieces\) <= 5' from regles), false) as une_a_cinq_pieces,
  coalesce((select texte ~ 'expires_at <= \(created_at \+ ''30 days''::interval\)' from regles), false)
    and exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'tryon_shares' and column_name = 'expires_at' and column_default like '%30 days%'
    ) as trente_jours,
  (select count(*) from pg_constraint c, cible
     where c.conrelid = cible.oid and c.contype = 'f' and c.confdeltype = 'c'
       and c.confrelid in ('public.messages'::regclass, 'public.profiles'::regclass)) = 3 as suppression_en_cascade,
  coalesce((select k.relrowsecurity from pg_class k, cible where k.oid = cible.oid), false)
    and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'tryon_shares')
    and not exists (
      select 1 from information_schema.role_table_grants
      where table_schema = 'public' and table_name = 'tryon_shares' and grantee in ('PUBLIC', 'anon', 'authenticated')
    )
    and (select count(*) from information_schema.role_table_grants
           where table_schema = 'public' and table_name = 'tryon_shares' and grantee = 'service_role'
             and privilege_type in ('SELECT', 'INSERT', 'UPDATE', 'DELETE')) = 4
    and not exists (select 1 from pg_trigger t, cible where t.tgrelid = cible.oid and not t.tgisinternal) as fermee_au_public
) t
union all
select '0066' as migration,
  not exists (select 1 from json_each_text(row_to_json(t)) where value is distinct from 'true') as tout_est_bon
from (
with t(name) as (values ('usage_events'), ('usage_trend_months'), ('usage_trends'), ('tendances')),
c as (select p.oid, p.relname, p.relkind, p.relrowsecurity from t join pg_class p on p.oid = to_regclass('public.' || t.name)),
f(name) as (values ('usage_consent_day'), ('usage_event_record'), ('usage_events_forget'), ('usage_events_purge'), ('usage_trends_compute'), ('usage_stats_version'))
select
  (select count(*) from c) = 4 as tables,
  (select count(*) from c where (c.relrowsecurity or c.relkind = 'v')
     and not has_table_privilege('anon', c.oid, 'select') and not has_table_privilege('authenticated', c.oid, 'select')) = 4 as fermees,
  (select count(*) from f join pg_proc p on p.proname = f.name and p.pronamespace = 'public'::regnamespace
     where not has_function_privilege('anon', p.oid, 'execute') and not has_function_privilege('authenticated', p.oid, 'execute')
       and has_function_privilege('service_role', p.oid, 'execute')) = 6 as fonctions,
  (select count(*) from pg_constraint k join c on c.oid = k.conrelid
     where c.relname = 'usage_trends' and k.conname = 'usage_trends_50_membres' and pg_get_constraintdef(k.oid) like '%members >= 50%') = 1 as seuil,
  (select count(*) from c where c.relname in ('usage_trend_months', 'usage_trends')
     and not has_table_privilege('service_role', c.oid, 'update') and not has_table_privilege('service_role', c.oid, 'delete')) = 2 as figees
) t
union all
select '0067' as migration,
  not exists (select 1 from json_each_text(row_to_json(t)) where value is distinct from 'true') as tout_est_bon
from (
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
    and not exists (select 1 from pg_trigger t, cibles where t.tgrelid in (cibles.essais, cibles.reponses) and not t.tgisinternal) as fermees_au_public
) t
union all
select '0068' as migration,
  not exists (select 1 from json_each_text(row_to_json(t)) where value is distinct from 'true') as tout_est_bon
from (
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
             and privilege_type in ('SELECT', 'INSERT', 'UPDATE', 'DELETE')) = 4 as fermee_au_public
) t
union all
select '0069' as migration,
  not exists (select 1 from json_each_text(row_to_json(t)) where value is distinct from 'true') as tout_est_bon
from (
with cible as (select to_regclass('public.moderation_files') as fichiers),
fonctions as (
  select f.oid
  from (values
    ('public.moderation_file_owned(text, uuid)'),
    ('public.moderation_files_sync()'),
    ('public.moderation_files_claim(integer)'),
    ('public.moderation_files_done(uuid, text, text)'),
    ('public.moderation_files_keep(uuid, text[], uuid, integer)'),
    ('public.moderation_remove_image_kept(uuid, text, uuid, text, integer)'),
    ('public.moderation_remove_collection_image_kept(uuid, uuid, uuid, text, integer)'),
    ('public.moderation_remove_profile_part_kept(uuid, uuid, text, text, text, integer)'),
    ('public.moderation_first_report_hide(uuid, uuid, integer, integer)'),
    ('public.moderation_files_version()')
  ) as noms(nom), lateral (select to_regprocedure(noms.nom) as oid) f
)
select
  exists (select 1 from storage.buckets b where b.id = 'quarantaine' and b.public is false)
    and not exists (
      select 1 from pg_policies p
      where p.schemaname = 'storage' and (coalesce(p.qual, '') || coalesce(p.with_check, '')) like '%quarantaine%'
    ) as espace_prive,
  (select string_agg(column_name, ',' order by column_name) from information_schema.columns where table_schema = 'public' and table_name = 'moderation_files')
    is not distinct from 'attempts,claimed_until,created_at,id,moderation_action_id,next_try_at,purge_after,reason,state,updated_at,url,user_id'
    and exists (select 1 from pg_constraint c, cible where c.conrelid = cible.fichiers and c.contype = 'u' and pg_get_constraintdef(c.oid) = 'UNIQUE (url)')
    and exists (
      select 1 from pg_constraint c, cible
      where c.conrelid = cible.fichiers and c.contype = 'f' and c.confrelid = 'public.profiles'::regclass and c.confdeltype = 'c'
    ) as table_fichiers,
  (select count(*) from fonctions
     where oid is not null
       and has_function_privilege('service_role', oid, 'execute')
       and not has_function_privilege('anon', oid, 'execute')
       and not has_function_privilege('authenticated', oid, 'execute')) = 10 as fonctions,
  coalesce((select k.relrowsecurity from pg_class k, cible where k.oid = cible.fichiers), false)
    and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'moderation_files')
    and not exists (
      select 1 from information_schema.role_table_grants
      where table_schema = 'public' and table_name = 'moderation_files' and grantee in ('PUBLIC', 'anon', 'authenticated')
    )
    and (select count(*) from information_schema.role_table_grants
           where table_schema = 'public' and table_name = 'moderation_files' and grantee = 'service_role'
             and privilege_type in ('SELECT', 'INSERT', 'UPDATE', 'DELETE')) = 4 as fermee_au_public
) t
union all
select '0070' as migration,
  not exists (select 1 from json_each_text(row_to_json(t)) where value is distinct from 'true') as tout_est_bon
from (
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
      or pg_get_functiondef(to_regprocedure('public.moderation_auto_hide(text, uuid, integer)')) like '%coalesce(p_threshold, 0) < 1%') as fonctions
) t
union all
select '0071' as migration,
  not exists (select 1 from json_each_text(row_to_json(t)) where value is distinct from 'true') as tout_est_bon
from (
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
    and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'vault_items' and column_name = 'reported') as une_mention
) t
union all
select '0073' as migration,
  not exists (select 1 from json_each_text(row_to_json(t)) where value is distinct from 'true') as tout_est_bon
from (
with tables (nom, colonnes) as (
  values
    ('member_country', 'country,seen_on,user_id'),
    ('tryon_provider_jobs', 'created_at,job,provider,user_id'),
    ('removal_requests', 'answer,contact_email,contact_name,created_at,due_at,erased_at,handled_at,handled_by,id,kind,language,location,reference,state,taken_down,work')
),
fonctions as (
  select to_regprocedure(n.nom) as oid
  from (values
    ('public.member_country_seen(uuid, text, boolean)'),
    ('public.removal_uses(text[])'),
    ('public.removal_take_down(uuid, uuid, text, uuid, integer)')
  ) as n(nom)
)
select
  coalesce((
    select (xpath('/row/v/text()', query_to_xml('select count(*) as v from formula_settings where formula in (''video'', ''miroir'') and searches_shown', false, true, '')))[1]::text = '2'
    where to_regclass('public.formula_settings') is not null
  ), false) as compteur_affiche,
  (select bool_and((select string_agg(c.column_name, ',' order by c.column_name) from information_schema.columns c where c.table_schema = 'public' and c.table_name = t.nom) is not distinct from t.colonnes) from tables t)
    and exists (select 1 from pg_constraint c where c.conrelid = to_regclass('public.member_country') and c.contype = 'f' and c.confrelid = 'public.profiles'::regclass and c.confdeltype = 'c')
    and exists (select 1 from pg_constraint c where c.conrelid = to_regclass('public.tryon_provider_jobs') and c.contype = 'f' and c.confrelid = 'public.profiles'::regclass and c.confdeltype = 'n') as tables,
  (select count(*) from fonctions
     where oid is not null
       and has_function_privilege('service_role', oid, 'execute')
       and not has_function_privilege('anon', oid, 'execute')
       and not has_function_privilege('authenticated', oid, 'execute')) = 3 as fonctions,
  (select bool_and(coalesce((select k.relrowsecurity from pg_class k where k.oid = to_regclass('public.' || t.nom)), false)) from tables t)
    and not exists (select 1 from pg_policies p join tables t on t.nom = p.tablename where p.schemaname = 'public')
    and not exists (
      select 1 from information_schema.role_table_grants g join tables t on t.nom = g.table_name
      where g.table_schema = 'public' and g.grantee in ('PUBLIC', 'anon', 'authenticated')
    )
    and (select count(*) from information_schema.role_table_grants g join tables t on t.nom = g.table_name
           where g.table_schema = 'public' and g.grantee = 'service_role'
             and g.privilege_type in ('SELECT', 'INSERT', 'UPDATE', 'DELETE')) = 12 as fermees_au_public,
  has_schema_privilege('service_role', 'storage', 'usage')
    and has_table_privilege('service_role', 'storage.objects', 'select')
    and exists (select 1 from information_schema.columns c where c.table_schema = 'storage' and c.table_name = 'objects' and c.column_name = 'metadata') as copies_reconnues
) t
union all
select '0074' as migration,
  not exists (select 1 from json_each_text(row_to_json(t)) where value is distinct from 'true') as tout_est_bon
from (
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
    ) as fermee_au_public
) t
union all
select '0076' as migration,
  not exists (select 1 from json_each_text(row_to_json(t)) where value is distinct from 'true') as tout_est_bon
from (
with f as (select p.oid, p.proname, p.prosrc from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('usage_consent_day', 'usage_trends_compute', 'usage_stats_version'))
select
  exists (select 1 from pg_enum e where e.enumtypid = to_regtype('public.consent_type') and e.enumlabel = 'piece_trends') as sa_case,
  (select count(*) from f where proname = 'usage_consent_day' and prosrc like '%''piece_trends''%' and prosrc like '%''adult''%' and prosrc not like '%analytics%') = 1 as accord,
  (select count(*) from pg_constraint k where k.conrelid = to_regclass('public.usage_trends') and k.conname in ('usage_trends_50_membres', 'usage_trends_cinquantaines')) = 2 as seuil,
  (select count(*) from f where proname = 'usage_stats_version' and prosrc like '%return 2;%') = 1 as version,
  (select count(*) from f where not has_function_privilege('anon', oid, 'execute') and not has_function_privilege('authenticated', oid, 'execute') and has_function_privilege('service_role', oid, 'execute')) = 3 as fermees
) t
union all
select '0077' as migration,
  not exists (select 1 from json_each_text(row_to_json(t)) where value is distinct from 'true') as tout_est_bon
from (
select
  (select pg_get_constraintdef(c.oid) like '%look%' from pg_constraint c where c.conname = 'moderation_actions_target_type_check') as decisions_sur_les_pages_look,
  (select pg_get_constraintdef(c.oid) not like '%look%' from pg_constraint c where c.conname = 'reports_target_type_check') as signalements_inchanges,
  has_function_privilege('service_role', 'look_stop_notice(uuid, uuid, uuid, text, text)', 'execute') as serveur_autorise,
  not (has_function_privilege('anon', 'look_stop_notice(uuid, uuid, uuid, text, text)', 'execute')
    or has_function_privilege('authenticated', 'look_stop_notice(uuid, uuid, uuid, text, text)', 'execute')) as membres_refuses
) t
order by migration;
