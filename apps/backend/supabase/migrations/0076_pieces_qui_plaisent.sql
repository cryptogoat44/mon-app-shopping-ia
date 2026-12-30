-- 0076 (points 13, 14 et 17 de l'avocat, 30 décembre 2026) : les statistiques sur
-- les pièces ont leur PROPRE case, « pièces qui plaisent », séparée de celle des
-- statistiques d'usage que reçoit PostHog.
--
-- APRÈS 0066. Rejouable sans effet. Aucune donnée supprimée. Une valeur de plus
-- dans la liste des consentements, et des fonctions de 0066 remplacées :
-- 1. consent_type : « piece_trends ». Accepter ou retirer une case ne change
--    jamais l'autre.
-- 2. usage_consent_day lit CETTE case, et elle seule : l'accord aux
--    statistiques d'usage (« analytics ») n'ouvre plus rien ici. Et seulement
--    pour un membre connu comme majeur (tryon_profiles, 0042).
--
-- Facultative pour le serveur : sans elle, même avec 0066, rien n'est proposé ni
-- noté, même avec USAGE_STATS_ENABLED allumé. D'abord sur spotto-dev-2, puis sur
-- spotto-prod, APRÈS une copie de secours (la base n'a aucune sauvegarde prouvée).
--
-- Retour en arrière : rejouer 0066 en entier (elle remet ses fonctions), puis
-- redémarrer le serveur chez Render (la sonde est mémorisée tant qu'il tourne).
-- La valeur « piece_trends » reste dans la liste : PostgreSQL n'en retire
-- jamais une ; elle ne sert alors plus à rien. Plus rien n'est noté, puisque le
-- serveur demande la version 2.

-- ---- 1. Une case de plus ----
alter type consent_type add value if not exists 'piece_trends';

-- ---- 2. L'accord, sur sa case ----
-- Le jour (Paris) où le membre a accepté un des textes p_versions, si c'est son
-- DERNIER choix sur cette case ET s'il est connu comme majeur ; sinon null.
-- « adult » : 18 ans et plus, d'après la date de naissance donnée pour l'essayage
-- ou l'abonnement, jamais gardée. Plus connu comme majeur : plus rien n'est noté,
-- et la purge efface ce qui l'était. Deux choix au même instant : le plus prudent
-- l'emporte. (« type::text » : une valeur qui vient d'être ajoutée à une
-- liste ne peut pas être nommée telle quelle dans la même transaction.)
create or replace function usage_consent_day(p_user_id uuid, p_versions text[])
returns date
language sql
stable
set search_path = public
as $$
  select case
    when bool_and(coalesce(c.granted_at is not null and c.revoked_at is null and c.document_version = any (p_versions), false))
      then (max(c.granted_at) at time zone 'Europe/Paris')::date
    end
  from consents c
  where c.user_id = p_user_id and c.type::text = 'piece_trends'
    and c.created_at = (select max(l.created_at) from consents l where l.user_id = p_user_id and l.type::text = 'piece_trends')
    and exists (select 1 from tryon_profiles a where a.user_id = p_user_id and a.age_status = 'adult');
$$;

comment on table usage_events is 'Pièces qui plaisent : le détail par membre, avec son accord (case « piece_trends »). Effacé après 3 mois, au retrait de l''accord et avec le compte.';

-- La sonde du serveur : 2 = 0066 et 0076.
create or replace function usage_stats_version()
returns integer
language plpgsql
stable
set search_path = public
as $$
begin
  return 2;
end;
$$;

-- Le serveur seul (droits inchangés par « or replace », redits ici).
do $$
declare
  v_function regprocedure;
begin
  for v_function in
    select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname in ('usage_consent_day', 'usage_trends_compute', 'usage_stats_version')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', v_function);
    execute format('grant execute on function %s to service_role', v_function);
  end loop;
end;
$$;

notify pgrst, 'reload schema';
