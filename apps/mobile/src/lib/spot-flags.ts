// Lecteur intégré (mission « liens vidéo ») : les lecteurs présents dans le
// build sont décidés par lib/features.ts (options du build) et coupés au
// besoin par le serveur (lib/player-decision.ts). Il ne reste ici que
// l'accord préalable.
//
// Accord préalable (« deux clics », CNIL) avant de charger le premier lecteur
// officiel, qui peut déposer ses propres traceurs. Choix mémorisé par
// plateforme, retirable dans Réglages (components/player-consent-setting.tsx).
export const PLAYER_CONSENT_GATE = true;
// Retours du build 3 (fondateur, 26 novembre 2026) : le bouton Lecture vaut
// accord (fond sobre, rien de chargé avant le premier appui, une phrase
// dessous). false : l'écran d'accord d'avant (stage « consent »), inchangé,
// si l'avocat le demande à la relecture juridique.
export const PLAYER_CONSENT_BY_PLAY_BUTTON = true;

// Retours du build 4 (fondateur, 29 novembre 2026 : « une seule voie »,
// entourer). Sur « Entourez la pièce », on entoure puis « Chercher cette
// pièce » : plus de champ « Quelle pièce ? (facultatif) » ni sa note, et
// aucun mot n'est envoyé. true : l'écran du build 4, à l'identique (le code
// du champ et la note relue par l'avocat sont gardés tels quels). Les mots
// d'un lien analysé par l'IA (tapés dans le lecteur, jamais dans ce champ)
// partent comme au build 4, quelle que soit cette valeur.
export const SPOT_WORDS_FIELD = false;
// Même lot : l'image à ne pas garder (instantané du lecteur, capture de la
// recherche d'image d'iOS) reste sur le téléphone jusqu'à la fermeture des
// résultats, pour « Entourer une autre pièce » sur la même image ; elle est
// effacée à « Fermer », à tout nouveau brouillon, quand « Entourez la pièce »
// est quitté, et au lancement suivant de l'app. false : le comportement du
// build 4, à l'identique (effacée dès que la recherche est partie).
// ALLUMÉ par le lot « textes juridiques » du build 5 (accord du fondateur du
// 29 novembre 2026) : la politique de confidentialité (legal/confidentialite.ts
// et .en.ts, « Vidéos… » et « Sur votre téléphone… ») dit ce fait. Remettre à
// false exige de revenir aux phrases « effacée dès que la recherche est partie ».
export const KEEP_SEARCHED_IMAGE_UNTIL_CLOSE = true;
// Retours du build 4, lot 7A (29 novembre 2026, « préciser la pièce par
// écrit quand plusieurs pièces sont entourées ») : sur « Entourez la pièce »,
// quand la zone tracée est large (règle « zone large », silhouette comprise),
// « Plusieurs pièces dans la zone ? Précisez laquelle » et le champ court
// apparaissent sous l'image, sans clavier automatique ; sinon un seul petit
// lien « Préciser la pièce » l'ouvre. Des mots tapés ne disparaissent jamais ;
// « Chercher cette pièce » n'est jamais bloqué. false : l'écran du lot 5
// (aucun champ). Sans effet quand SPOT_WORDS_FIELD est vrai (champ toujours là).
// Retours du build 5 (2 décembre 2026, option A) : plus de lien ; sur une
// photo, « Plusieurs pièces dans la zone ? Précisez laquelle. », « Sans
// précision, la recherche peut se tromper de pièce. » et le champ sont
// toujours là ; la note au toucher du champ (lib/words-outcome.ts). false :
// l'écran du lot 5, inchangé.
export const SPOT_WORDS_WHEN_WIDE = true;
// Build 9, lot « recherche précise » (8 décembre 2026, essai Google Lens : un
// mot de catégorie avec l'image fait remonter la bonne pièce). À true, quand
// la recherche porte sur toute l'image remise par la recherche d'image d'iOS,
// l'app déduit des mots qu'iOS y a joints UNE catégorie d'une liste fermée
// (« sac », « robe »… : lib/capture-category.ts) et l'envoie avec l'image
// (champ « category ») ; les mots d'iOS eux-mêmes ne partent jamais. ÉTEINT :
// rien ne part, comme avant. Seul le lot « textes juridiques » l'allume, une
// fois la politique de confidentialité réécrite (FR et EN : la catégorie part
// chez SerpApi, qui interroge Google Lens). Le serveur l'ignore de toute façon
// tant que son interrupteur LENS_CATEGORY_ENABLED est éteint, et il ne
// s'allume qu'après une mesure favorable sur plusieurs pièces
// (pnpm --filter backend mesure-categorie).
export const CAPTURE_CATEGORY_SENT = false;
