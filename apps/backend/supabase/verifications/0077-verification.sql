-- Vérification de 0077 : une ligne, quatre « true ». Elle ne change rien.
select
  (select pg_get_constraintdef(c.oid) like '%look%' from pg_constraint c where c.conname = 'moderation_actions_target_type_check') as decisions_sur_les_pages_look,
  (select pg_get_constraintdef(c.oid) not like '%look%' from pg_constraint c where c.conname = 'reports_target_type_check') as signalements_inchanges,
  has_function_privilege('service_role', 'look_stop_notice(uuid, uuid, uuid, text, text)', 'execute') as serveur_autorise,
  not (has_function_privilege('anon', 'look_stop_notice(uuid, uuid, uuid, text, text)', 'execute')
    or has_function_privilege('authenticated', 'look_stop_notice(uuid, uuid, uuid, text, text)', 'execute')) as membres_refuses;
