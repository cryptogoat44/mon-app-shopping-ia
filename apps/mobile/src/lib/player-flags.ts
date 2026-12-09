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

/** Build 9, lot « TikTok officiel » : un lien TikTok, dans l'app iPhone, s'ouvre dans le lecteur OFFICIEL de TikTok
 * (chargé chez TikTok, rien n'est téléchargé), entouré de notre écran (components/official-spot.tsx) : ouverture en
 * pause, notre barre, ‹ ›, toucher = lecture/pause, « ‹ 3 / 8 › » pour des photos, entourer directement en pause ou sur
 * l'image agrandie ×2. Tout repli (publication introuvable, lecteur muet, image impossible…) rend l'écran du build 8,
 * inchangé, sans message. ÉTEINT : l'écran du build 8 partout (le site et Android ne voient jamais ce lecteur). Allumé
 * seulement par le lot de branchement, après le prototype sur l'iPhone et le redessin (lot 2). */
export const OFFICIAL_TIKTOK_SPOT = false;

// ---- Build 9, lot « Instagram prévisible » : tout est ÉTEINT tant que le build 9 n'est pas assemblé ----

/** La pré-lecture des oui/non d'une publication Instagram (lib/instagram-precheck.ts) et la carte « À voir dans
 * Instagram » avec les pièces déjà trouvées depuis la vidéo (components/instagram-precheck-gate.tsx), pour un lien
 * Instagram dans l'app iPhone. Allumée par le lot « branchement » du build 9. `false` : l'écran du build 8, inchangé. */
export const INSTAGRAM_ELSEWHERE_CARD = false;

/** « La pièce entourée vient bien de cette vidéo ? » et « C'est bien cette pièce » sous « Votre pièce », sur les
 * résultats d'une recherche associée à une vidéo par une capture (lien probable : components/video-attest-line.tsx).
 * Allumée par le lot « branchement », avec VIDEO_FOUND_PIECES_ENABLED sur le serveur. `false` : la ligne n'existe pas. */
export const PROBABLE_PIECE_ATTEST = false;

/** Allumée seulement si la sonde E2 (Mac du fondateur) confirme qu'une vidéo sans fichier avec une musique du catalogue
 * est bien refusée pour sa musique : la carte dit alors « Sa musique est réservée à l'application Instagram. ».
 * `false` : « Instagram ne la laisse lire que dans son application. » (toujours vrai). */
export const IG_MUSIC_REASON_CONFIRMED = false;

/** Allumée seulement si la sonde montre le cas « lisible sans son » (`should_mute_audio`) : la ligne « Le son de cette
 * vidéo est réservé à Instagram. » sous la vidéo (montée par le lot du lecteur Instagram ; ici, la clé et la constante
 * seulement). `false` : aucune ligne. */
export const IG_MUTED_LINE_CONFIRMED = false;

/** Build 9 (lot « traces ») : « Mes vidéos » et « Une autre pièce de cette vidéo » sans AUCUN fichier de TikTok ni
 * d'Instagram (règle Apple 5.2.3). Par recherche faite dans un lecteur, le téléphone garde seulement une trace — le
 * lien, l'instant au dixième, le numéro de l'élément — et la copie du moment spotté (l'image sur laquelle la personne
 * a entouré, prise sur le téléphone), 30 jours, effacées par « Effacer l'historique » et à la déconnexion ; au premier
 * passage, les fichiers gardés par les builds 7-8 sont effacés et leurs entrées deviennent des traces
 * (lib/media-library.ts). ÉTEINT jusqu'au lot « branchement », avec les textes juridiques qui le décrivent : `false`
 * = « Mes vidéos » du build 8, inchangé. Le site et Android ne gardent jamais rien. */
export const MOMENT_TRACES = false;
