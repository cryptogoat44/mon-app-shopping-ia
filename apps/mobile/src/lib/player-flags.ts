// Réglages du lecteur « vidéo partagée » (retours du build 4, lot 4b). Une
// constante changée = un nouveau build d'essai ; chacune a son repli écrit.
// Imports relatifs : fichier testé par vitest.

// Build 9 (lot « branchement ») : RETIRÉS, avec le code qu'ils gardaient — LINK_AI_OFFERED (l'analyse d'un lien par
// l'IA, masquée depuis le build 4) et NATIVE_VIEWER (le lecteur de Spotto des builds 7-8, qui téléchargeait la
// publication). Les interrupteurs que les lots du build 9 avaient posés éteints pour le lecteur officiel
// (OFFICIAL_TIKTOK_SPOT, INSTAGRAM_ELSEWHERE_CARD, MOMENT_TRACES) sont devenus la vérité : dans l'app iPhone, le
// lecteur officiel EST le lecteur (components/official-gate.tsx), et « Mes vidéos » garde des traces, jamais un
// fichier. Les coupe-circuits sont sur le serveur et ne font que couper : les lecteurs eux-mêmes (`players`), et,
// nouveau, `instagramControls: false`, qui rend la carte d'Instagram telle quelle, sans script.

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

// ---- Build 9, lot « Instagram prévisible » ----

/** « La pièce entourée vient bien de cette vidéo ? » et « C'est bien cette pièce » sous « Votre pièce », sur les
 * résultats d'une recherche associée à une vidéo par une capture (lien probable : components/video-attest-line.tsx).
 * ALLUMÉE par le lot « branchement ». Elle demande VIDEO_FOUND_PIECES_ENABLED sur le serveur : coupé (ou serveur plus
 * ancien), la ligne disparaît d'elle-même au premier toucher, sans phrase d'échec. `false` : la ligne n'existe pas. */
export const PROBABLE_PIECE_ATTEST = true;

/** Une vidéo sans fichier avec une musique du catalogue est bien refusée pour sa musique : la carte le dit (« Sa musique ne se lit
 * que dans l'app Instagram. »). ALLUMÉE le 1er janvier 2027 (essai du build 16) : sur 31 vraies vidéos de créateurs, 7 étaient
 * verrouillées par leurs droits (`copyright_blocked`, aucun fichier), dont 6 avec une musique du catalogue. */
export const IG_MUSIC_REASON_CONFIRMED = true;

/** Allumée seulement si la sonde montre le cas « lisible sans son » (`should_mute_audio`) : la ligne « Le son de cette
 * vidéo est réservé à Instagram. » sous la vidéo (montée par le lot du lecteur Instagram ; ici, la clé et la constante
 * seulement). `false` : aucune ligne. */
export const IG_MUTED_LINE_CONFIRMED = false;

