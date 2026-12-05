// Réglages du lecteur « vidéo partagée » (retours du build 4, lot 4b). Une
// constante changée = un nouveau build d'essai ; chacune a son repli écrit.
// Imports relatifs : fichier testé par vitest.

/** Décision du fondateur du 29 novembre 2026 (« une seule voie : entourer ») :
 * « Trouver la pièce automatiquement » n'est plus proposé. `true` rend
 * exactement le build 4 (le code de l'analyse est gardé, intact). */
export const LINK_AI_OFFERED = false;

/** La vidéo s'ouvre arrêtée sur sa première image, son coupé (« amorçage »).
 * `false` rend l'ouverture du build 4 (la vidéo démarre seule). */
export const PLAYER_OPEN_PAUSED = true;

/** Pas des boutons « ‹ » et « › », en secondes (un dixième de seconde). */
export const PLAYER_STEP_SECONDS = 0.1;

/** Toucher la vidéo la met en pause ou la relance (couche transparente de
 * l'app). `false` la retire : le toucher retombe sur le lecteur de TikTok. */
export const VIDEO_TAP_TOGGLES = true;

/** Si l'image de TikTok ne change pas en pause après un saut (non vérifié) :
 * `true` relance la vidéo un court instant puis la remet en pause au bon
 * endroit, après chaque glissé ou série de pas. L'essai iPhone n° 2 décide. */
export const PAUSED_SEEK_NUDGE = false;

/** Instagram comme TikTok (lot 4c) : un script de l'app, donné à la seule
 * vue web du lecteur, montre la vidéo seule et la fait piloter par nos
 * commandes. Build 7 (lot 4) : `false`, la carte d'Instagram telle quelle, du
 * lot 4b, sans script, car nos commandes déplaçaient la barre sans que l'image
 * suive (capture 08) ; c'est le repli de la voie B. `true` rend le build 6. */
export const INSTAGRAM_OUR_CONTROLS = false;

/** Build 7 (voie B) : le lecteur de Spotto — la vidéo jouée par l'app depuis un fichier du téléphone, entourée
 * directement en pause, l'image cherchée prise sur le téléphone (components/native-spot.tsx). ALLUMÉ par le lot
 * « branchement » : dans l'app iPhone, un lien TikTok ou Instagram passe par components/spot-viewer-gate.tsx (obtenir,
 * télécharger, afficher), et tout échec rend l'écran du build 6, inchangé. Le site et Android ne le voient jamais.
 * `false` = l'écran du build 6 partout, inchangé. */
export const NATIVE_VIEWER = true;
