-- EFFACEMENT À PART (point 9 de l'avocat, 30 décembre 2026) : le type de
-- téléphone gardé avec les anciens clics vers les boutiques.
--
-- ⚠️ CE N'EST PAS UNE MIGRATION. Rien ici ne part avec une autre mise en ligne :
-- à lancer à la main, seulement après le « oui » écrit du fondateur.
--
-- CONSÉQUENCE, en une phrase : le navigateur et le type de téléphone notés avec
-- chaque ancien clic sont perdus pour toujours, et rien d'autre ne change (la
-- pièce, le membre et la date de chaque clic restent ; aucune fonction de l'app
-- ni du serveur ne lit cette colonne, sauf l'export des données d'un membre, qui
-- cesse alors de la montrer).
--
-- ⚠️ La base n'a aucune sauvegarde prouvée : proposer d'abord une copie de secours.
-- ⚠️ D'abord le serveur qui n'écrit plus cette colonne (sinon elle se remplit à
-- nouveau), puis spotto-dev-2, puis la production.
--
-- 1. CONTRÔLE AVANT (lecture seule ; c'est la seule requête active du fichier) :
--    combien de clics, combien portent encore un type de téléphone, et la date
--    du plus récent. Si cette date est d'aujourd'hui, l'ancien serveur écrit
--    encore : ne pas effacer.
select count(*) as clics,
       count(user_agent) as avec_type_de_telephone,
       max(clicked_at) filter (where user_agent is not null) as dernier_avec_type
  from affiliate_clicks;

-- 2. L'EFFACEMENT, à décommenter après le « oui » (retirer les « -- » des trois lignes) :
-- begin;
-- update affiliate_clicks set user_agent = null where user_agent is not null;
-- commit;

-- 3. CONTRÔLE APRÈS : relancer la requête 1. Attendu : le même nombre de clics,
--    « avec_type_de_telephone » à 0, « dernier_avec_type » vide.
