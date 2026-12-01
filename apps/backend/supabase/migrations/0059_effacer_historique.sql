-- 0059 (lot « effacer l'historique », demande du fondateur du 29 novembre 2026). Aucune donnée personnelle de plus.
--
-- Le membre peut effacer une recherche (appui long sur sa case dans
-- « Récemment spottées ») ou tout son historique (lien « Effacer » sur
-- l'accueil, ligne dans Réglages). Effacer retire la recherche de
-- l'historique pour de bon, avec ses propositions ; ce qu'il a gardé (Envies,
-- Vault, alertes, collections, publications, pièces envoyées à un ami,
-- messages) ne change pas.
--
-- Pourquoi une colonne, et pas une simple suppression : les limites de
-- recherche de chaque membre (8 par jour, 100 par mois pour un compte
-- gratuit) sont comptées en relisant ses recherches du mois (fonction
-- serpapi_quota_v2, migration 0053). Une recherche effacée du mois en cours
-- reste donc une ligne SANS CONTENU (ni lien, ni mots, ni image, ni
-- propositions : seulement sa date et des données techniques), marquée
-- « effacée », jusqu'à la première recherche (ou au premier effacement) du
-- membre le mois suivant. De même, une recherche dont une pièce est gardée
-- garde sa ligne, marquée « effacée » et vidée, pour que la pièce gardée
-- reste intacte. Toute autre recherche effacée d'un mois précédent est
-- supprimée tout de suite (lib/searchErase.ts).
--
-- Colonne :
-- product_searches.erased_at : le moment où le membre a effacé la recherche ;
--   vide pour toutes les recherches (celles d'avant et les nouvelles). Une
--   recherche marquée n'est plus montrée nulle part, ne se rouvre plus et ne
--   peut plus rien déclencher.
--
-- Facultative pour le serveur : sans elle, rien ne change (aucune recherche
-- ne peut être effacée, l'app ne montre aucun bouton d'effacement ; sonde du
-- schéma, lib/searchErase.ts). Un serveur plus ancien fonctionne aussi sur
-- une base qui l'a (valeur par défaut : vide). À appliquer à la main par le
-- fondateur, d'abord sur spotto-dev-2 (migrer-dev), puis sur spotto-prod. Ne
-- demande que 0001 (vérifié ci-dessous). Rejouable sans effet (if not
-- exists) ; ne supprime ni ne modifie aucune donnée existante.
--
-- Retour en arrière (après avoir remis un serveur qui ne connaît pas 0059 ;
-- les recherches déjà effacées et gardées pour le compte du mois, ou pour une
-- pièce gardée, redeviendraient visibles, vides de leurs propositions
-- effacées : à faire seulement si aucune recherche n'a encore été effacée,
-- ce que dit la vérification 0059, troisième colonne) :
--   alter table product_searches drop column if exists erased_at;

do $$
begin
  if to_regclass('public.product_searches') is null then
    raise exception '0059 demande la migration 0001 (recherches) : appliquez d''abord les migrations précédentes.';
  end if;
end;
$$;

alter table product_searches
  add column if not exists erased_at timestamptz;

notify pgrst, 'reload schema';
