// Build 9, lot « TikTok officiel » : la machine du lecteur officiel de TikTok (player/v1), pilotée par nos commandes
// (components/official-spot.tsx, crochet lib/use-tiktok-official.ts). Logique pure, testée : un pas = un nouvel état et
// les commandes à envoyer, dans l'ordre. Aucune adresse, aucun appel réseau, aucun texte d'interface ici ; le lecteur
// n'est joint que par ses messages officiels, relayés par notre page hôte (lib/player-host-page.ts).
//
// - Vidéo : sous le voile, l'amorçage (lecture automatique obligatoire) : son coupé au premier signe, pause à la
//   première lecture, saut à l'instant voulu, puis l'attente d'un temps proche ou de TIKTOK_PRIME_SEEK_WAIT_MS → prête,
//   en pause. Toute lecture que nous n'avons pas demandée est remise en pause. Fin de la vidéo : retour sur la dernière
//   image, en pause (l'écran de fin de TikTok n'apparaît pas) ; Lecture repart de 0.
// - Photos : son coupé puis pause au « prêt » (la musique ne part pas), le nombre de photos demandé au lecteur lui-même
//   (navigateTo(99), puis onImageChange(n − 1)), puis la photo voulue. Un changement de photo non demandé est défait.
// - Erreurs : 1001 → « plus disponible » ; 2001 → « ne répond pas » (un seul « Réessayer ») ; 3001 → un rechargement,
//   puis le repli ; 3002 (lecture automatique refusée) → rechargement avec les commandes de TikTok, le membre touche
//   SON bouton Lecture, et notre couche revient à la première lecture ; rien en 12 s → le repli.
// - `still` compte les arrêts confirmés (prête, pause, fin d'un glissé, photo montrée) : l'écran prend l'image posée
//   à chacun (lib/player-capture.ts), jamais en lecture.
// - Build 10, « PAUSE TENUE » (`hold`, seulement avec le module natif du build 10 ; sans lui, tout ce qui précède vaut
//   tel quel). Depuis sa mise à jour du 7 décembre 2026, le lecteur de TikTok dessine ses vidéos suggérées moins de
//   4 ms après tout arrêt (mesures sur iPhone du 12 décembre). La vidéo n'est donc plus jamais arrêtée par le message
//   « pause » : la commande `freeze` demande au téléphone, d'un seul geste, l'arrêt, l'image nette prise au même
//   instant, et la vue figée posée sur le lecteur (elle cache les vidéos suggérées). Reprise : saut un rien avant
//   l'image, lecture, et la vue figée est retirée quand le lecteur annonce qu'il joue (`release`). Un pas ou un
//   glissé en pause : son coupé, saut, courte lecture sous la vue figée, puis `freeze`. Ouverture : la vidéo joue
//   sous le voile jusqu'à l'instant voulu, puis `freeze`. Fin : `freeze` juste avant la fin (l'écran de fin de TikTok
//   n'apparaît pas). Si le téléphone ne peut pas figer (app en retrait) : le chemin du build 9.
import { normalizeVideoLink } from "@monapp/shared-types";
import type { HostMessage } from "./player-state";
import { PLAYER_TIMINGS } from "./player-state";
import { startSeconds } from "./viewer-state";

/** Amorçage : après le saut d'ouverture, un temps proche de l'instant voulu, ou ce délai (réglé au prototype). */
export const TIKTOK_PRIME_SEEK_WAIT_MS = 600;
/** Amorçage : après « pause », l'état « en pause » ou ce délai, puis le saut. */
export const TIKTOK_PRIME_PAUSE_WAIT_MS = PLAYER_TIMINGS.primePauseMs;
/** « Proche » de l'instant voulu, en secondes. */
export const TIKTOK_PRIME_NEAR_S = 0.3;
/** Photos : l'index demandé pour connaître le nombre (le lecteur s'arrête sur la dernière). */
export const PHOTO_PROBE_INDEX = 99;
/** Photos : la réponse (onImageChange) attendue au plus ce délai, pour le nombre comme pour une photo demandée. */
export const PHOTO_PROBE_MS = 500;
/** Relecture du build 10 : après ces 500 ms, la réponse tardive au nombre est encore reconnue pendant ce temps (bien
 * moins que la durée d'une photo du diaporama : le défilement de TikTok n'est jamais pris pour elle). */
export const PHOTO_COUNT_LATE_MS = 1_200;
/** Glissé de la barre : un saut au plus toutes les 250 ms (le prototype essaiera 120, puis 80). */
export const TIKTOK_SEEK_SPACING_MS = 250;
/** Arrêt confirmé : après une pause demandée (ou dès l'état « en pause »). */
export const TIKTOK_STILL_AFTER_PAUSE_MS = 400;
/** Arrêt confirmé : après la fin d'un glissé ou d'une série de pas (le temps que l'image soit peinte). */
export const TIKTOK_STILL_AFTER_SEEK_MS = TIKTOK_PRIME_SEEK_WAIT_MS;
/** Arrêt confirmé : après une photo montrée. Sur un téléphone, TikTok la fait GLISSER ≈ 0,9 s après l'avoir annoncée
 * (mesuré le 13 décembre 2026) : la première prise part vers la fin du glissement, et l'image n'est gardée que lorsque
 * le lecteur ne bouge plus (lib/player-snapshot.ts, `settle`). */
export const TIKTOK_STILL_AFTER_PHOTO_MS = 700;
/** Une pause annoncée par le lecteur moins de 1 s après notre Lecture est un état de passage, pas un arrêt. */
export const TIKTOK_PLAY_SETTLE_MS = 1_000;
/** Fin de la vidéo : la dernière image, juste avant la fin. */
const END_GAP_S = 0.1;
/** Pause tenue, reprise : la vue figée est retirée DÈS « lecture » annoncée, en un fondu très court (retour du
 * fondateur, enregistrement du 14 décembre 2026, 00:06 : « la vidéo ne recommence toujours pas exactement au même
 * moment »). Mesuré sur cet enregistrement : la vidéo repartait bien de l'image figée, mais sous elle ; retirée 0,15 s
 * après l'annonce puis en fondu de 0,14 s, elle découvrait une vidéo déjà avancée de 4 à 7 images. Sur le vrai lecteur
 * (banc), la page de TikTok est propre 0,04 s après l'annonce : aucune vidéo suggérée ne se montre. */
export const HOLD_RELEASE_AFTER_MS = 30;
export const HOLD_RELEASE_FADE_MS = 70;
/** Pause tenue, reprise : le son coupé sous la vue figée revient ce délai après « lecture » annoncée (la vidéo a
 * démarré sans le son : l'iPhone ne coupe plus la lecture un quart de seconde, enregistrement du 13 décembre, 23:42). */
export const HOLD_SOUND_AFTER_MS = 150;
/** Pause tenue, reprise : le même délai quand le son était déjà coupé pendant la pause (HOLD_QUIET_AFTER_MS) : le moteur
 * du son tourne déjà, le son revient avec l'image (retour du fondateur du 27 décembre 2026 : « un léger décalage
 * lorsque je reprends la vidéo, 2 dixièmes de seconde »). Reprise plus rapide : HOLD_SOUND_AFTER_MS, comme avant. */
export const HOLD_SOUND_AWAKE_MS = 30;
/** Pause tenue : le son est coupé ce délai APRÈS l'arrêt, sous la vue figée, au lieu de l'être à l'instant de la reprise
 * (retour du fondateur sur le build 14 : « lorsque je mets pause et que je refais la lecture, les grésillements
 * apparaissent »). La reprise n'envoie alors plus que « lecture ». Le délai laisse finir la pause du téléphone. */
export const HOLD_QUIET_AFTER_MS = 200;
/** Pause tenue : après une reprise, TikTok garde un court instant ses vidéos suggérées à l'écran ; aucune image n'est
 * figée avant ce délai après « lecture » annoncée (ou le second, plus long, après la commande, si l'annonce manque).
 * 0,2 s : à chaque reprise, la vue figée commence à partir 150 ms après l'annonce — le fondateur n'y a jamais vu les
 * suggestions ; 0,6 s puis 0,3 s rendaient chaque pas de 0,1 s trop lent (ses retours des 13 et 14 décembre) :
 * une pause redemandée tout de suite attend ce reste de temps (lib/use-tiktok-official.ts). */
export const HOLD_CLEAR_AFTER_PLAYING_MS = 200;
export const HOLD_CLEAR_AFTER_PLAY_MS = 700;
/** Pause tenue, reprise : sans annonce du lecteur, la vue figée est retirée quand même après ce délai. */
export const HOLD_RELEASE_BACKSTOP_MS = 1_200;
/** Pause tenue, pas ou glissé : après « lecture » annoncée, le temps que l'image du saut soit à l'écran. */
export const HOLD_STEP_SETTLE_MS = 120;
/** Pause tenue, pas ou glissé : sans annonce du lecteur, l'image est figée quand même après ce délai. */
export const HOLD_STEP_BACKSTOP_MS = 1_000;
/** Pause tenue, fin : la vidéo est figée ce temps avant sa fin. */
export const HOLD_END_GAP_S = 0.3;
/** Pause tenue : dans sa page EN PAUSE, TikTok grossit l'image de la vidéo de ce facteur autour du centre du cadre
 * (mesure du 12 décembre 2026 sur l'iPhone, 78 points : 1,0509 sur les deux axes, centre à moins de 1 pt ; ses
 * boutons, eux, ne bougent pas). L'image posée (le redessin de la page en pause) a donc ce grossissement, pas la vue
 * figée (le lecteur tel qu'il jouait) : une zone tracée sur la vue figée est rapportée à l'image posée par ce facteur
 * (lib/zoom-view.ts, zoneAboutCentre). */
export const TIKTOK_PAUSED_PICTURE_SCALE = 1.05;
/** Pause tenue, ouverture à 0 : le temps que la première image soit à l'écran. */
export const HOLD_PRIME_FIRST_MS = 350;
/** Après un saut demandé, un temps du lecteur loin de la cible est ignoré pendant ce délai (comme le build 6). */
const SEEK_SETTLE_MS = 400;

export type TikTokKind = "video" | "photos";
export type TikTokParams = "official" | "native";
/** - loading : la page charge (voile) ; priming : l'amorçage d'une vidéo (voile) ; probing : le nombre de photos
 *   (voile) ; ready : prête, nos commandes ; tapPlay : 3002, les commandes de TikTok, en attente du toucher du membre ;
 * - gone (1001), busy (2001) : un message et son bouton ; fallback : le repli (l'appelant rend l'écran d'avant). */
export type TikTokPhase = "loading" | "priming" | "probing" | "ready" | "tapPlay" | "gone" | "busy" | "fallback";
export type TikTokTimer =
  | "noAnswer"
  | "primeBackstop"
  | "primePause"
  | "primeSeek"
  | "probe"
  | "navigate"
  | "tapPlay"
  | "still"
  /** Pause tenue : figer après un pas, son repli, le retrait de la vue figée sans annonce, la fin de la vidéo. */
  | "stepFreeze"
  | "stepBackstop"
  | "holdRelease"
  | "end"
  /** Pause tenue, reprise : le son revient quand la vue figée s'en va. */
  | "resumeSound"
  /** Pause tenue : le son se coupe une fois la vidéo arrêtée, prêt pour la reprise. */
  | "quietPause";
const ALL_TIMERS: readonly TikTokTimer[] = ["noAnswer", "primeBackstop", "primePause", "primeSeek", "probe", "navigate", "tapPlay", "still", "stepFreeze", "stepBackstop", "holdRelease", "end", "resumeSound", "quietPause"];

export interface TikTokState {
  phase: TikTokPhase;
  kind: TikTokKind;
  params: TikTokParams;
  /** L'instant d'ouverture voulu (vidéo), borné par la durée au moment du saut. */
  startAt: number;
  primeStep: "awaitBuilt" | "pausing" | "seeking" | null;
  /** Le lecteur a parlé depuis le dernier chargement. */
  answered: boolean;
  duration: number | null;
  /** L'instant montré (le dernier demandé ou reçu). */
  currentTime: number;
  seekTarget: number | null;
  lastSeekAt: number | null;
  lastPlayAt: number | null;
  /** Ce que NOUS avons demandé : lecture (true) ou pause. */
  playing: boolean;
  /** Le son montré (l'icône) et voulu : celui que le membre a (ou n'a pas) choisi, ou coupé par l'amorçage. Recette du
   * build 12 (point 54) : une fois prête, jamais changé par une annonce du lecteur (voir `playerMuted`). */
  muted: boolean;
  /** Le son a été coupé par nous (amorçage) : le premier Lecture le rouvre, sauf si le membre a déjà choisi. */
  mutedByUs: boolean;
  soundTouched: boolean;
  /** Recette du build 12 (point 54) : le dernier état du son ANNONCÉ par le lecteur (null : rien d'annoncé). Il peut
   * différer du son voulu : annonce en retard d'un son coupé par nous le temps d'un pas ou d'une reprise, ou son coupé
   * par TikTok lui-même pendant que l'écran était recouvert. Le prochain Lecture rend alors le son voulu. */
  playerMuted: boolean | null;
  ended: boolean;
  /** Photos : la photo choisie, le nombre (null : inconnu), la photo demandée en attente de réponse, celle d'avant. */
  photoIndex: number;
  photoCount: number | null;
  pendingPhoto: number | null;
  previousPhoto: number;
  /** Nombre inconnu : au-delà de cette photo, « › » est éteint (navigateTo sans réponse). */
  forwardEnd: number | null;
  /** Relecture du build 10 : la question du nombre de photos (navigateTo vers la dernière) est restée sans réponse à
   * temps ; jusqu'à cette heure, une autre photo annoncée est sa réponse tardive. null : aucune question ouverte. */
  countOpenUntil: number | null;
  /** Rechargements faits après 3001 ou un arrêt de la vue web (un seul), et « Réessayer » après 2001 (un seul). */
  reloads: number;
  retries: number;
  /** Les arrêts confirmés (l'image posée est prise à chacun). */
  still: number;
  /** Build 10 (retour du fondateur du 14 décembre 2026 : « je veux avoir un petit bouton pour activer la musique ») :
   * des photos, la musique du diaporama est lancée par le membre. Tant qu'elle joue, le lecteur fait défiler ses photos
   * lui-même : l'écran le suit (au lieu de défaire chaque changement). */
  music: boolean;
  /** Build 10 (le fondateur, 14 décembre 2026 : « je veux que la musique soit mise par défaut ») : des photos ouvertes
   * par un lien partagé lancent leur musique dès qu'elles sont prêtes (une fois) ; depuis le retour du build 14, une
   * recherche rouverte aussi, sur SA photo, gardée (`pinned`). */
  musicAtStart: boolean;
  /** Retour du fondateur sur le build 14 (26 décembre 2026 : « dès que je change de photo, le son se coupe ») : une photo
   * choisie pendant que la musique joue RESTE montrée et la musique continue. TikTok n'a qu'une lecture pour les deux :
   * il avance donc quand même, et chaque avance est défaite aussitôt, sous l'image posée (elle ne se voit pas ; essai sur
   * le vrai lecteur : le retour part 10 ms après l'annonce, la musique ne s'interrompt pas). Le bouton du son, éteint
   * puis rallumé, cesse de la garder (à TikTok de reprendre, ou non, son défilement). */
  pinned: boolean;
  /** Build 10 : la pause tenue est possible (module natif du build 10). */
  hold: boolean;
  /** Build 10, lecture d'arrivée (décision du fondateur du 12 décembre 2026) : le voile se lève sur la vidéo qui JOUE
   * (plus d'ouverture en pause) ; vrai jusqu'à ce que ce soit fait. Seulement avec la pause tenue, pour un lien ouvert
   * à son début (une recherche rouverte s'ouvre toujours en pause, à son moment). */
  autoplay: boolean;
  /** Pause tenue : une image figée est demandée au téléphone, sa réponse est attendue ; pour quoi. */
  freezing: "pause" | "step" | "prime" | "end" | null;
  /** Pause tenue : la vue figée est posée sur le lecteur. */
  held: boolean;
  /** Pause tenue : un pas ou un glissé en pause est en cours (saut et courte lecture sous la vue figée). */
  stepping: boolean;
  /** Pause tenue : le lecteur a annoncé la lecture de ce pas. */
  stepPlaying: boolean;
  /** Pause tenue : le son coupé le temps d'un pas, rouvert après l'image. */
  stepMuted: boolean;
  /** Reprise d'une pause tenue : le son était déjà coupé avant « Lecture » ; il revient avec l'image. */
  soundAwake: boolean;
  /** Pause tenue : un saut demandé pendant qu'une image se figeait, rejoué dès sa réponse. */
  stepAgain: number | null;
  /** L'heure (ms) du dernier temps reçu en lecture : l'instant montré est estimé entre deux temps (toutes les 0,5 s). */
  timeAt: number | null;
}

export type TikTokEvent =
  | { type: "message"; message: HostMessage; now: number }
  | { type: "timer"; name: TikTokTimer; now: number }
  | { type: "play"; now: number }
  | { type: "pause"; now: number }
  /** Un saut demandé par la barre ou les pas (déjà espacé par elle). */
  | { type: "seek"; seconds: number; now: number }
  /** Fin d'un glissé ou d'une série de pas : la position finale. */
  | { type: "settle"; seconds: number; now: number }
  | { type: "sound" }
  | { type: "photo"; index: number; now: number }
  /** « Réessayer » (après 2001). */
  | { type: "retry" }
  /** Pause tenue : la réponse du téléphone à `freeze` (ok : il a arrêté la vidéo ; held : la vue figée est posée). */
  | { type: "frozen"; ok: boolean; held: boolean; now: number }
  /** Pause tenue : l'écran n'a pas d'image pour cet arrêt (retour au premier plan, repli) : une nouvelle est prise. */
  | { type: "refresh"; now: number }
  /** Pause tenue : l'image attendue ne sera pas figée (la lecture a été redemandée pendant qu'elle attendait le départ
   * des vidéos suggérées de TikTok) ; rien n'a été arrêté ni posé. */
  | { type: "unfreeze" }
  /** Des photos : le membre lance ou arrête la musique du diaporama. */
  | { type: "music" }
  /** Des photos : la photo montrée est gardée (son point touché, un zoom, une pièce entourée) ; la musique continue. */
  | { type: "pin" }
  /** La vue web a été arrêtée par iOS. */
  | { type: "crash" }
  /** La page hôte n'a pas pu se charger : le repli. */
  | { type: "fail" };

export type TikTokCommand =
  | { kind: "send"; command: "play" | "pause" | "mute" | "unMute" }
  | { kind: "seek"; seconds: number }
  /** Pause tenue : un saut envoyé tout de suite, hors de la file des sauts (une lecture le suit). */
  | { kind: "seekNow"; seconds: number }
  /** Pause tenue : arrêt, image nette et vue figée, d'un seul geste ; la réponse revient par « frozen ». */
  | { kind: "freeze" }
  /** Pause tenue : la vue figée est retirée après `afterMs`, en fondu de `fadeMs`. */
  | { kind: "release"; afterMs: number; fadeMs: number }
  | { kind: "navigate"; index: number }
  | { kind: "reload"; params: TikTokParams }
  | { kind: "timer"; name: TikTokTimer; ms: number }
  | { kind: "cancel"; name: TikTokTimer };

export interface TikTokStep {
  state: TikTokState;
  commands: TikTokCommand[];
}

const send = (command: "play" | "pause" | "mute" | "unMute"): TikTokCommand => ({ kind: "send", command });
const timer = (name: TikTokTimer, ms: number): TikTokCommand => ({ kind: "timer", name, ms });
const cancel = (name: TikTokTimer): TikTokCommand => ({ kind: "cancel", name });
const cancelAll = (): TikTokCommand[] => ALL_TIMERS.map(cancel);
const stay = (state: TikTokState): TikTokStep => ({ state, commands: [] });

/** Les minuteries d'un (re)chargement avec nos commandes : 12 s sans aucune nouvelle → repli ; 10 s → le voile se lève. */
const loadTimers = (): TikTokCommand[] => [timer("noAnswer", PLAYER_TIMINGS.noAnswerMs), timer("primeBackstop", PLAYER_TIMINGS.primeBackstopMs)];

/** L'état de départ et ses commandes (les minuteries de l'ouverture). */
export function tiktokStart(input: { kind: TikTokKind; startAt?: number; photoIndex?: number; hold?: boolean; autoplay?: boolean }): TikTokStep {
  const startAt = typeof input.startAt === "number" && Number.isFinite(input.startAt) ? Math.max(0, input.startAt) : 0;
  const photoIndex = typeof input.photoIndex === "number" && Number.isInteger(input.photoIndex) && input.photoIndex > 0 ? input.photoIndex : 0;
  const state: TikTokState = {
    phase: "loading",
    kind: input.kind,
    params: "official",
    startAt,
    primeStep: null,
    answered: false,
    duration: null,
    currentTime: input.kind === "video" ? startAt : 0,
    seekTarget: null,
    lastSeekAt: null,
    lastPlayAt: null,
    playing: false,
    muted: false,
    mutedByUs: false,
    soundTouched: false,
    playerMuted: null,
    ended: false,
    photoIndex,
    photoCount: null,
    pendingPhoto: null,
    previousPhoto: photoIndex,
    forwardEnd: null,
    countOpenUntil: null,
    reloads: 0,
    retries: 0,
    still: 0,
    music: false,
    musicAtStart: input.autoplay === true,
    // Une recherche rouverte sur sa photo : gardée, la musique ne la fait pas défiler.
    pinned: typeof input.photoIndex === "number" && input.kind === "photos",
    hold: input.hold === true && input.kind === "video",
    autoplay: input.autoplay === true && input.hold === true && input.kind === "video" && startAt <= TIKTOK_PRIME_NEAR_S,
    freezing: null,
    held: false,
    stepping: false,
    stepPlaying: false,
    stepMuted: false,
    soundAwake: false,
    stepAgain: null,
    timeAt: null,
  };
  return { state, commands: loadTimers() };
}

/** Le voile est-il levé (nos commandes visibles) ? */
export const tiktokRevealed = (state: TikTokState) => state.phase === "ready";
/** Nos couches (voile, tracé, toucher) couvrent-elles le lecteur ? Non seulement pendant « tapPlay » : le doigt doit
 * alors atteindre le bouton Lecture de TikTok. */
export const tiktokLayersShown = (state: TikTokState) => state.phase !== "tapPlay";

/** Un rechargement de la page : tout ce qui venait du lecteur est oublié ; la vidéo repart à l'instant montré. */
function reload(state: TikTokState, params: TikTokParams, extra: Partial<TikTokState>): TikTokStep {
  const next: TikTokState = {
    ...state,
    ...extra,
    params,
    phase: params === "native" ? "tapPlay" : "loading",
    primeStep: null,
    answered: false,
    startAt: state.kind === "video" ? state.currentTime : state.startAt,
    seekTarget: null,
    lastSeekAt: null,
    lastPlayAt: null,
    playing: false,
    pendingPhoto: null,
    countOpenUntil: null,
    ended: false,
    // Après un rechargement, la vidéo reprend en pause à l'instant montré : jamais la lecture d'arrivée.
    autoplay: false,
    // Recette du build 12 (point 54) : le choix du son survit au rechargement. Le nouvel amorçage coupe le son (comme à
    // l'ouverture) ; le son ouvert avant lui (par le premier Lecture ou par le membre) est rouvert au Lecture suivant,
    // seul un son coupé par le membre reste coupé. Avant, le premier Lecture d'avant comptait comme un choix : après un
    // rechargement (vue web arrêtée par iOS, écran recouvert), la vidéo repartait muette, l'icône sur « coupé ».
    soundTouched: state.soundTouched && state.muted,
    playerMuted: null,
    music: false,
    freezing: null,
    held: false,
    stepping: false,
    stepPlaying: false,
    stepMuted: false,
    soundAwake: false,
    stepAgain: null,
    timeAt: null,
  };
  const timers = params === "native" ? [timer("tapPlay", PLAYER_TIMINGS.noAnswerMs)] : loadTimers();
  return { state: next, commands: [...cancelAll(), { kind: "reload", params }, ...timers] };
}

function toFallback(state: TikTokState): TikTokStep {
  return { state: { ...state, phase: "fallback", playing: false }, commands: cancelAll() };
}

function onError(state: TikTokState, code: number): TikTokStep {
  // Build 10 (capture du fondateur du 14 décembre 2026 : le guide de capture à la place des photos) : des photos déjà
  // prêtes restent à l'écran quoi que le lecteur annonce ensuite. Les seules lectures demandées sont alors celles de la
  // musique : refusée ou en échec (3001, 3002, ou tout autre code), elle est notée arrêtée et le lecteur remis en pause
  // (sinon il ferait défiler les photos sans le son) ; jamais de rechargement, jamais de repli.
  if (state.kind === "photos" && state.phase === "ready" && code !== 1001) return { state: { ...state, music: false, muted: true }, commands: [send("pause")] };
  // La musique par défaut refusée (3002) ou en échec (3001) avant même que les photos soient prêtes : on y renonce, son
  // coupé et pause (le lecteur ne fera pas défiler les photos sans le son), et les photos s'ouvrent comme sans elle ;
  // jamais de rechargement ni de repli pour une musique.
  if (state.kind === "photos" && state.musicAtStart && (code === 3001 || code === 3002) && (state.phase === "loading" || state.phase === "probing")) {
    return { state: { ...state, musicAtStart: false, muted: true, mutedByUs: true }, commands: [send("mute"), send("pause")] };
  }
  if (code === 1001) return { state: { ...state, phase: "gone", playing: false }, commands: cancelAll() };
  if (code === 2001) return state.retries >= 1 ? toFallback(state) : { state: { ...state, phase: "busy", playing: false }, commands: cancelAll() };
  if (code === 3001) return state.reloads >= 1 ? toFallback(state) : reload(state, "official", { reloads: state.reloads + 1 });
  if (code === 3002) return state.params === "native" ? stay(state) : reload(state, "native", {});
  return toFallback(state);
}

// ---- Build 10 : la pause tenue ----

const freeze = (): TikTokCommand => ({ kind: "freeze" });
const release = (): TikTokCommand => ({ kind: "release", afterMs: HOLD_RELEASE_AFTER_MS, fadeMs: HOLD_RELEASE_FADE_MS });
const seekNow = (seconds: number): TikTokCommand => ({ kind: "seekNow", seconds });

/** L'instant montré à `now` : en lecture, le dernier temps reçu plus le temps écoulé depuis (TikTok n'annonce le temps
 * que toutes les 0,5 s) ; sinon l'instant connu. */
export function shownTime(state: TikTokState, now: number): number {
  if (!state.playing || state.timeAt === null) return state.currentTime;
  const elapsed = Math.min(Math.max(0, now - state.timeAt) / 1000, 1);
  const at = state.currentTime + elapsed;
  return state.duration !== null ? Math.min(at, state.duration) : at;
}

/** Pause tenue : la vidéo est-elle arrêtée par la vue figée (et non par le message « pause ») ? */
const holds = (state: TikTokState) => state.hold && state.kind === "video";

/** Pause tenue, un pas ou un glissé en pause (ou une image à reprendre) : le son coupé, le saut, une courte lecture
 * sous la vue figée ; l'image sera figée quand le lecteur aura annoncé qu'il joue. Une image en train de se figer :
 * le saut attend sa réponse. */
function stepCycle(state: TikTokState, seconds: number, now: number): TikTokStep {
  const target = Math.max(0, seconds);
  const base: TikTokState = { ...state, seekTarget: target, lastSeekAt: now, currentTime: target, ended: false, timeAt: null };
  if (state.freezing !== null) return { state: { ...base, stepAgain: target }, commands: [cancel("still")] };
  const commands: TikTokCommand[] = [cancel("still"), cancel("end"), cancel("stepFreeze")];
  let next: TikTokState = { ...base, stepping: true, stepAgain: null };
  if (!state.muted && !state.stepMuted) {
    commands.push(send("mute"));
    next = { ...next, stepMuted: true };
  }
  commands.push(seekNow(target));
  if (state.stepping && state.stepPlaying) {
    // La courte lecture du pas précédent court encore : le saut suffit, l'image suit.
    commands.push(timer("stepFreeze", HOLD_STEP_SETTLE_MS + 40));
  } else {
    commands.push(send("play"));
    next = { ...next, stepPlaying: false };
  }
  commands.push(timer("stepBackstop", HOLD_STEP_BACKSTOP_MS));
  return { state: next, commands };
}

/** Pause tenue : l'image du pas est demandée au téléphone. */
function stepFreeze(state: TikTokState): TikTokStep {
  if (!holds(state) || state.phase !== "ready" || !state.stepping || state.freezing !== null || state.playing) return stay(state);
  return { state: { ...state, freezing: "step" }, commands: [cancel("stepFreeze"), cancel("stepBackstop"), freeze()] };
}

/** Pause tenue, ouverture : la vidéo joue sous le voile jusqu'à l'instant voulu (saut si besoin), puis l'image est
 * figée. */
function primeHeld(state: TikTokState, now: number): TikTokStep {
  const target = startSeconds(state.startAt, state.duration);
  const next: TikTokState = { ...state, primeStep: "seeking", seekTarget: target, lastSeekAt: now, currentTime: target };
  if (target <= TIKTOK_PRIME_NEAR_S) return { state: next, commands: [cancel("primePause"), timer("primeSeek", HOLD_PRIME_FIRST_MS)] };
  return { state: next, commands: [cancel("primePause"), seekNow(target), timer("primeSeek", TIKTOK_PRIME_SEEK_WAIT_MS)] };
}

/** Pause tenue, ouverture : l'instant voulu est à l'écran, l'image est demandée au téléphone (toujours sous le voile). */
function primeFreeze(state: TikTokState): TikTokStep {
  if (state.freezing !== null) return stay(state);
  return { state: { ...state, freezing: "prime" }, commands: [cancel("primeSeek"), freeze()] };
}

/** Pause tenue, ouverture : l'instant voulu est à l'écran. Lecture d'arrivée : la vidéo continue et le voile se lève
 * sur elle ; sinon, l'image est figée. */
function primeDone(state: TikTokState, now: number): TikTokStep {
  return state.autoplay ? primePlaying(state, now) : primeFreeze(state);
}

/** Build 10, lecture d'arrivée : prête ET en lecture, sans image figée ni vue figée ; le son coupé par l'amorçage
 * s'ouvre comme au premier Lecture (sauf si le membre a déjà choisi). L'instant montré : ce que la vidéo a joué sous
 * le voile. */
function primePlaying(state: TikTokState, now: number): TikTokStep {
  if (state.freezing !== null) return stay(state);
  const commands: TikTokCommand[] = [cancel("primeBackstop"), cancel("primePause"), cancel("primeSeek")];
  const target = state.seekTarget ?? state.currentTime;
  const played = state.lastSeekAt === null ? 0 : Math.min(Math.max(0, (now - state.lastSeekAt) / 1000), 1);
  let next: TikTokState = {
    ...state,
    phase: "ready",
    primeStep: null,
    autoplay: false,
    playing: true,
    lastPlayAt: now,
    ended: false,
    currentTime: Math.round((target + played) * 100) / 100,
    timeAt: now,
  };
  if (state.mutedByUs && !state.soundTouched) {
    commands.push(send("unMute"));
    next = { ...next, muted: false, mutedByUs: false, soundTouched: true };
  }
  return { state: next, commands };
}

/** Pause tenue : la réponse du téléphone. */
function onFrozen(state: TikTokState, ok: boolean, held: boolean, now: number): TikTokStep {
  const why = state.freezing;
  if (why === null) return stay(state);
  const commands: TikTokCommand[] = [cancel("stepFreeze"), cancel("stepBackstop")];
  // `held` sans `ok` : l'app est en retrait, la vue figée est posée mais la vidéo n'a pas été arrêtée par le
  // téléphone ; la pause du build 9 suit, ses vidéos suggérées restent sous la vue figée.
  let next: TikTokState = { ...state, freezing: null, held, stepping: false, stepPlaying: false };
  // Lecture redemandée pendant que l'image se figeait : la vue figée repart aussitôt.
  if (state.playing) {
    if (state.stepMuted) {
      commands.push(send("unMute"));
      next = { ...next, stepMuted: false };
    }
    return { state: { ...next, held: false, stepAgain: null }, commands: [...commands, cancel("holdRelease"), release()] };
  }
  // Un saut est arrivé entre-temps : il part maintenant (le son reste coupé jusqu'à son image).
  if (ok && state.stepAgain !== null && why !== "prime") {
    const again = stepCycle({ ...next, stepAgain: null }, state.stepAgain, now);
    return { state: again.state, commands: [...commands, ...again.commands] };
  }
  if (state.stepMuted) {
    commands.push(send("unMute"));
    next = { ...next, stepMuted: false };
  }
  next = { ...next, stepAgain: null };
  if (why === "prime") {
    if (!ok) {
      // Le téléphone n'a pas pu figer : la fin d'amorçage du build 9 (pause, prête, l'image prise à l'arrêt).
      const done = primed(next);
      return { state: done.state, commands: [...commands, send("pause"), ...done.commands] };
    }
    // L'instant figé : l'instant voulu, plus ce que la vidéo a joué depuis (le saut d'ouverture prend ~0,15 s).
    const target = next.seekTarget ?? next.currentTime;
    const played = next.lastSeekAt === null ? 0 : Math.min(Math.max(0, (now - next.lastSeekAt) / 1000 - (target > TIKTOK_PRIME_NEAR_S ? 0.15 : 0)), 1);
    return {
      state: { ...next, phase: "ready", primeStep: null, playing: false, currentTime: Math.round((target + played) * 100) / 100 },
      commands: [...commands, cancel("primeBackstop"), cancel("primePause"), cancel("primeSeek")],
    };
  }
  // Le téléphone n'a pas pu figer (app en retrait) : la pause du build 9, et son arrêt confirmé.
  if (!ok) return { state: next, commands: [...commands, send("pause"), timer("still", why === "pause" ? TIKTOK_STILL_AFTER_PAUSE_MS : TIKTOK_STILL_AFTER_SEEK_MS)] };
  if (next.held && !next.muted) commands.push(timer("quietPause", HOLD_QUIET_AFTER_MS));
  return { state: next, commands };
}

/** Fin de l'amorçage d'une vidéo : prête, en pause à l'instant voulu ; l'image posée peut être prise. */
function primed(state: TikTokState): TikTokStep {
  const at = state.seekTarget ?? state.currentTime;
  return {
    state: { ...state, phase: "ready", primeStep: null, playing: false, currentTime: at, still: state.still + 1 },
    commands: [cancel("primeBackstop"), cancel("primePause"), cancel("primeSeek")],
  };
}

/** Le saut d'ouverture, borné par la durée connue. */
function primeSeek(state: TikTokState, now: number): TikTokStep {
  const target = startSeconds(state.startAt, state.duration);
  return {
    state: { ...state, primeStep: "seeking", seekTarget: target, lastSeekAt: now, currentTime: target },
    commands: [cancel("primePause"), { kind: "seek", seconds: target }, timer("primeSeek", TIKTOK_PRIME_SEEK_WAIT_MS)],
  };
}

/** Photos : son coupé, musique en pause, puis la question du nombre (navigateTo(99)). La musique par défaut (lien
 * partagé) : ni son coupé ni pause. Terminal du fondateur du 13 décembre 2026 : le lecteur annonçait 3002 juste après
 * notre « pause » d'ouverture, sans avoir jamais annoncé de lecture ; une pause qui tombe sur une lecture en train de
 * démarrer la fait échouer. On laisse donc démarrer la musique que TikTok lance lui-même. */
function startProbe(state: TikTokState): TikTokStep {
  if (state.musicAtStart) {
    return { state: { ...state, phase: "probing" }, commands: [{ kind: "navigate", index: PHOTO_PROBE_INDEX }, timer("probe", PHOTO_PROBE_MS)] };
  }
  return {
    state: { ...state, phase: "probing", muted: true, mutedByUs: true },
    commands: [send("mute"), send("pause"), { kind: "navigate", index: PHOTO_PROBE_INDEX }, timer("probe", PHOTO_PROBE_MS)],
  };
}

/** Photos : le nombre est connu (ou pas) ; la photo voulue est demandée si ce n'est pas celle montrée. */
function photosReady(state: TikTokState, count: number | null, shown: number): TikTokStep {
  const target = count === null ? state.photoIndex : Math.min(state.photoIndex, count - 1);
  // La musique par défaut (lien partagé) : lancée une fois, le son d'abord ; le bouton permet de l'arrêter.
  const music = state.musicAtStart;
  const base: TikTokState = {
    ...state,
    phase: "ready",
    photoCount: count,
    photoIndex: target,
    previousPhoto: target,
    pendingPhoto: null,
    musicAtStart: false,
    ...(music ? { music: true, muted: false, mutedByUs: false, soundTouched: true } : {}),
  };
  const commands: TikTokCommand[] = [cancel("probe"), cancel("primeBackstop"), ...(music ? [send("unMute"), send("play")] : [])];
  if (target !== shown) return { state: { ...base, pendingPhoto: target }, commands: [...commands, { kind: "navigate", index: target }, timer("navigate", PHOTO_PROBE_MS)] };
  return { state: base, commands: [...commands, timer("still", TIKTOK_STILL_AFTER_PHOTO_MS)] };
}

function onMessage(state: TikTokState, message: HostMessage, now: number): TikTokStep {
  if (message.kind === "other" || message.kind === "size") return stay(state);
  const heard = state.answered ? state : { ...state, answered: true };
  if (message.kind === "error") return onError(heard, message.code);
  if (heard.phase === "gone" || heard.phase === "busy" || heard.phase === "fallback") return stay(state);
  // Pause tenue : le son coupé le temps d'un pas n'est pas un choix du membre, son annonce n'est pas montrée.
  // Recette du build 12 dans le simulateur (17 décembre 2026, point 54 : « après « Une autre pièce », l'icône du son est
  // passée à « coupé » sans que je la touche ») : une fois la vidéo prête, nos couches couvrent le lecteur, le membre ne
  // peut changer le son que par notre bouton (événement « sound »). Une annonce du lecteur n'est donc jamais son choix :
  // l'annonce EN RETARD d'un son coupé par nous le temps d'un pas ou d'une reprise (la vue figée, arrivée après que
  // nous l'avons rouvert) ou un son coupé par TikTok lui-même pendant que l'écran était recouvert faisaient passer
  // l'icône à « coupé », et la reprise suivante gardait la vidéo muette. Elle est seulement notée (`playerMuted`) ;
  // le prochain Lecture rend le son voulu. Avant (amorçage) et pendant « tapPlay » (les commandes de TikTok, son bouton
  // du son à portée du doigt), rien ne change.
  if (message.kind === "muted") {
    const noted = heard.playerMuted === message.muted ? heard : { ...heard, playerMuted: message.muted };
    if (heard.phase === "ready") return stay(noted);
    return heard.stepMuted ? stay(noted) : stay({ ...noted, muted: message.muted });
  }
  // La durée, dès qu'elle arrive (jamais 0).
  const timed = message.kind === "time" && message.duration > 0 ? { ...heard, duration: message.duration } : heard;
  // Une adresse de vidéo qui était en fait une publication de photos (le premier onImageChange le dit) : le chemin des
  // photos, sous le même voile (la page n'est pas rechargée : l'essai du 14 décembre 2026 est retiré, le lecteur ne
  // s'ouvrait plus).
  if (message.kind === "image" && timed.kind === "video" && (timed.phase === "loading" || timed.phase === "priming")) {
    const probe = startProbe({ ...timed, kind: "photos", primeStep: null, currentTime: 0, seekTarget: null });
    return { state: probe.state, commands: [cancel("primePause"), cancel("primeSeek"), ...probe.commands] };
  }
  switch (timed.phase) {
    case "loading":
      return onLoading(timed, message, now);
    case "priming":
      return onPriming(timed, message, now);
    case "probing":
      if (message.kind === "image") return photosReady(timed, message.index >= 1 ? message.index + 1 : null, message.index);
      // La musique par défaut démarre : on ne l'arrête pas.
      if (message.kind === "state" && message.state === "playing") return timed.musicAtStart ? stay(timed) : { state: timed, commands: [send("pause")] };
      return stay(timed);
    case "tapPlay":
      return onTapPlay(timed, message, now);
    case "ready":
      return timed.kind === "photos" ? onPhotosReady(timed, message, now) : onVideoReady(timed, message, now);
    default:
      return stay(timed);
  }
}

function onLoading(state: TikTokState, message: HostMessage, now: number): TikTokStep {
  if (state.kind === "photos") {
    if (message.kind === "ready") return startProbe(state);
    // La musique partie avant le « prêt » : coupée et arrêtée tout de suite (sauf la musique par défaut : elle joue).
    if (message.kind === "state" && message.state === "playing") return state.musicAtStart ? stay(state) : { state: { ...state, muted: true, mutedByUs: true }, commands: [send("mute"), send("pause")] };
    return stay(state);
  }
  if (message.kind === "ready") return { state: { ...state, phase: "priming", primeStep: "awaitBuilt", muted: true, mutedByUs: true }, commands: [send("mute")] };
  // Prêt jamais annoncé, mais la vidéo joue déjà (ou a une durée) : le son d'abord, puis la pause.
  if ((message.kind === "state" && message.state === "playing") || (message.kind === "time" && message.duration > 0)) {
    if (holds(state)) {
      // Pause tenue : la vidéo continue de jouer sous le voile jusqu'à l'instant voulu.
      const held = primeHeld({ ...state, phase: "priming", muted: true, mutedByUs: true }, now);
      return { state: held.state, commands: [send("mute"), ...held.commands] };
    }
    return {
      state: { ...state, phase: "priming", primeStep: "pausing", muted: true, mutedByUs: true },
      commands: [send("mute"), send("pause"), timer("primePause", TIKTOK_PRIME_PAUSE_WAIT_MS)],
    };
  }
  return stay(state);
}

function onPriming(state: TikTokState, message: HostMessage, now: number): TikTokStep {
  const playing = message.kind === "state" && message.state === "playing";
  switch (state.primeStep) {
    case "awaitBuilt":
      // La première lecture (ou la première durée) : pause. Pause tenue : la vidéo joue jusqu'à l'instant voulu.
      if (playing || (message.kind === "time" && message.duration > 0)) {
        if (holds(state)) return primeHeld(state, now);
        return { state: { ...state, primeStep: "pausing" }, commands: [send("pause"), timer("primePause", TIKTOK_PRIME_PAUSE_WAIT_MS)] };
      }
      return stay(state);
    case "pausing":
      if (message.kind === "state" && message.state === "paused") return primeSeek(state, now);
      // Une lecture que nous n'avons pas demandée (la fin de la lecture automatique) : remise en pause.
      if (playing) return { state, commands: [send("pause")] };
      return stay(state);
    case "seeking":
      if (holds(state)) {
        // Pause tenue : la lecture est voulue ; l'instant voulu atteint, l'image est figée. Lecture d'arrivée : le voile
        // ne se lève que sur une vidéo qui a vraiment avancé (un temps à 0 ne prouve pas qu'une image est à l'écran).
        if (message.kind === "time" && state.seekTarget !== null && Math.abs(message.currentTime - state.seekTarget) <= TIKTOK_PRIME_NEAR_S) {
          return state.autoplay && message.currentTime <= 0 ? stay(state) : primeDone(state, now);
        }
        return stay(state);
      }
      if (playing) return { state, commands: [send("pause")] };
      if (message.kind === "time" && state.seekTarget !== null && Math.abs(message.currentTime - state.seekTarget) <= TIKTOK_PRIME_NEAR_S) return primed(state);
      return stay(state);
    default:
      return stay(state);
  }
}

function onTapPlay(state: TikTokState, message: HostMessage, now: number): TikTokStep {
  // La page rechargée vit : le membre a 12 s, à partir d'ici, pour toucher Lecture.
  if (message.kind === "ready") return { state, commands: [timer("tapPlay", PLAYER_TIMINGS.noAnswerMs)] };
  if (message.kind === "state" && message.state === "playing") {
    // Des photos : la musique n'est pas voulue ; on revient au chemin des photos (pause, nombre).
    if (state.kind === "photos") return { ...startProbe(state), commands: [cancel("tapPlay"), ...startProbe(state).commands] };
    // Le toucher du membre a lancé la vidéo : notre couche et notre barre reviennent, la vidéo joue (avec le son).
    return { state: { ...state, phase: "ready", playing: true, lastPlayAt: now, soundTouched: true, mutedByUs: false }, commands: [cancel("tapPlay")] };
  }
  if (message.kind === "time") return stay({ ...state, currentTime: message.currentTime });
  return stay(state);
}

function onVideoReady(state: TikTokState, message: HostMessage, now: number): TikTokStep {
  if (message.kind === "state") {
    if (message.state === "playing") {
      if (holds(state)) {
        // Pause tenue. La courte lecture d'un pas : son image est figée dès qu'elle est à l'écran.
        if (!state.playing && state.stepping) return state.freezing === null ? { state: { ...state, stepPlaying: true }, commands: [timer("stepFreeze", HOLD_STEP_SETTLE_MS)] } : stay(state);
        // La reprise : la vidéo joue, la vue figée peut partir.
        if (state.playing && state.held) {
          return { state: { ...state, held: false }, commands: [cancel("holdRelease"), release(), ...(state.stepMuted ? [timer("resumeSound", state.soundAwake ? HOLD_SOUND_AWAKE_MS : HOLD_SOUND_AFTER_MS)] : [])] };
        }
        // Une image se fige : rien à défaire.
        if (!state.playing && state.freezing !== null) return stay(state);
      }
      // Lecture non demandée (fin de l'amorçage, relance de TikTok) : remise en pause ; demandée : rien à faire.
      return state.playing ? stay(state) : { state, commands: [send("pause")] };
    }
    if (message.state === "paused") {
      // Déjà en pause demandée : l'arrêt est compté par sa minuterie (jamais avant que l'image soit peinte).
      if (!state.playing) return stay(state);
      // Juste après notre Lecture : un état de passage. Plus tard : la vidéo s'est arrêtée (appel, arrière-plan).
      if (state.lastPlayAt !== null && now - state.lastPlayAt < TIKTOK_PLAY_SETTLE_MS) return stay(state);
      // Pause tenue : la vidéo s'est arrêtée sans nous (TikTok montre ses vidéos suggérées) ; une image propre est
      // reprise par une courte lecture.
      if (holds(state)) return stepCycle({ ...state, playing: false }, shownTime(state, now), now);
      return { state: { ...state, playing: false }, commands: [timer("still", TIKTOK_STILL_AFTER_PAUSE_MS)] };
    }
    if (message.state === "ended") {
      // La vidéo jouait : elle repart de 0 toute seule, avec le son (la boucle ; en pause tenue, la fin n'est atteinte
      // que si le saut prévu juste avant elle a manqué).
      if (state.playing && state.freezing === null) {
        const restart: TikTokCommand[] = holds(state) ? [cancel("end"), seekNow(0), send("play")] : [{ kind: "seek", seconds: 0 }, send("play")];
        return { state: { ...state, ended: false, currentTime: 0, seekTarget: 0, lastSeekAt: now, lastPlayAt: now, timeAt: null }, commands: restart };
      }
      if (holds(state)) {
        // Pause tenue : la fin a été atteinte pendant la courte lecture d'un pas ; une image propre de la fin est reprise.
        const near = state.duration !== null ? Math.max(0, state.duration - HOLD_END_GAP_S - 0.1) : state.currentTime;
        const again = stepCycle({ ...state, playing: false }, near, now);
        return { state: { ...again.state, ended: true }, commands: again.commands };
      }
      // Fin : la dernière image, en pause (l'écran de fin de TikTok n'apparaît pas) ; Lecture repartira de 0.
      const last = state.duration !== null ? Math.max(0, Math.round((state.duration - END_GAP_S) * 1000) / 1000) : state.currentTime;
      const commands: TikTokCommand[] = state.duration !== null ? [{ kind: "seek", seconds: last }, send("pause")] : [send("pause")];
      return { state: { ...state, playing: false, ended: true, currentTime: last, seekTarget: last, lastSeekAt: now }, commands: [...commands, timer("still", TIKTOK_STILL_AFTER_SEEK_MS)] };
    }
    return stay(state);
  }
  if (message.kind === "time") {
    const fresh = state.lastSeekAt === null || state.seekTarget === null || now - state.lastSeekAt >= SEEK_SETTLE_MS || Math.abs(message.currentTime - state.seekTarget) <= 0.25;
    if (!fresh || !state.playing) return stay(state);
    const next: TikTokState = { ...state, currentTime: message.currentTime, timeAt: now };
    // Pause tenue : la vidéo repart de 0 juste avant sa fin (l'écran de fin de TikTok n'apparaît pas).
    if (holds(state) && state.duration !== null) {
      const left = state.duration - HOLD_END_GAP_S - message.currentTime;
      return left <= 0 ? loopHeld(next, now) : { state: next, commands: [timer("end", Math.round(left * 1000))] };
    }
    return stay(next);
  }
  return stay(state);
}

/** La vidéo tourne en boucle (demande du fondateur du 13 décembre 2026 : « la vidéo recommence de zéro toute seule avec
 * la musique »). Pause tenue : un saut à 0 juste avant la fin, sans aucun arrêt ; la vidéo n'atteint jamais sa fin,
 * l'écran de fin de TikTok et ses vidéos suggérées n'apparaissent pas. Essai du même jour sur le vrai lecteur : il
 * annonce « lecture » 10 ms après ce saut, sans pause ni fin ; sa propre boucle (loop=1) reste, elle, 1 s arrêtée sur
 * la fin. */
function loopHeld(state: TikTokState, now: number): TikTokStep {
  if (!holds(state) || state.phase !== "ready" || !state.playing || state.freezing !== null) return stay(state);
  return { state: { ...state, ended: false, currentTime: 0, seekTarget: 0, lastSeekAt: now, timeAt: null }, commands: [cancel("end"), seekNow(0)] };
}

function onPhotosReady(state: TikTokState, message: HostMessage, now: number): TikTokStep {
  // La musique d'un diaporama ne joue que si elle est voulue (par défaut pour un lien partagé, ou par le bouton) ; sans
  // elle, le lecteur est remis en pause : sinon TikTok ferait défiler les photos tout seul. Un « en pause » n'arrête
  // pas la musique voulue (le lecteur en annonce de passage juste après une lecture).
  if (message.kind === "state" && message.state === "playing") return state.music ? stay(state) : { state, commands: [send("pause")] };
  // La musique voulue tourne en boucle : arrivée à sa fin, elle est relancée (jamais de pause avant : elle ferait
  // échouer la lecture).
  if (message.kind === "state" && message.state === "ended") return state.music ? { state, commands: [send("play")] } : stay(state);
  if (message.kind !== "image") return stay(state);
  const index = message.index;
  // Relecture du build 10 : la réponse tardive à la question du nombre (navigateTo vers la dernière photo) arrive après
  // l'ouverture. Peu après elle (PHOTO_COUNT_LATE_MS), une autre photo annoncée sans être demandée est cette réponse,
  // même la photo suivante (un diaporama de 2 photos) : le nombre est appris et l'écran revient à la photo montrée,
  // musique ou pas. Passé ce temps, ou dès une autre photo annoncée, la question est fermée.
  const until = state.countOpenUntil;
  if (until !== null) {
    const within = now <= until;
    if (within && state.pendingPhoto === null && index > state.photoIndex) {
      return { state: { ...state, countOpenUntil: null, photoCount: index + 1, pendingPhoto: state.photoIndex }, commands: [{ kind: "navigate", index: state.photoIndex }, timer("navigate", PHOTO_PROBE_MS)] };
    }
    const step = onPhotosReady({ ...state, countOpenUntil: null }, message, now);
    // La photo montrée annoncée de nouveau ne répond pas : la question reste ouverte le temps prévu.
    return within && index === state.photoIndex ? { ...step, state: { ...step.state, countOpenUntil: until } } : step;
  }
  const count = state.photoCount !== null && index >= state.photoCount ? index + 1 : state.photoCount;
  if (state.pendingPhoto !== null) {
    // La photo demandée est montrée : arrêt confirmé après son fondu.
    if (index === state.pendingPhoto) return { state: { ...state, photoCount: count, photoIndex: index, pendingPhoto: null }, commands: [cancel("navigate"), timer("still", TIKTOK_STILL_AFTER_PHOTO_MS)] };
    return stay(state);
  }
  // Un changement de photo que nous n'avons pas demandé (défilement de TikTok). La musique joue et personne n'a choisi de
  // photo : c'est le diaporama, l'écran le suit (les points, l'image posée). Sinon : défait.
  if (index !== state.photoIndex) {
    // Une photo gardée (choisie, touchée, entourée) : défait aussi, musique en route.
    if (state.music && !state.pinned) return { state: { ...state, photoCount: count, photoIndex: index, previousPhoto: index }, commands: [timer("still", TIKTOK_STILL_AFTER_PHOTO_MS)] };
    return { state: { ...state, photoCount: count }, commands: [{ kind: "navigate", index: state.photoIndex }] };
  }
  return stay(state);
}

function onTimer(state: TikTokState, name: TikTokTimer, now: number): TikTokStep {
  switch (name) {
    case "noAnswer":
      return !state.answered && (state.phase === "loading" || state.phase === "priming" || state.phase === "probing") ? toFallback(state) : stay(state);
    case "primeBackstop":
      // Le lecteur parle mais l'amorçage n'a pas fini : le voile se lève quand même, en pause demandée.
      if (!state.answered || (state.phase !== "loading" && state.phase !== "priming" && state.phase !== "probing")) return stay(state);
      if (state.kind === "photos") return photosReady({ ...state, muted: true, mutedByUs: true }, null, state.photoIndex);
      {
        // Le saut d'ouverture n'est jamais parti : il part maintenant, avec le son coupé et la pause.
        const target = state.seekTarget ?? startSeconds(state.startAt, state.duration);
        const done = primed({ ...state, seekTarget: target, lastSeekAt: state.seekTarget === null ? now : state.lastSeekAt });
        const seek: TikTokCommand[] = state.seekTarget === null ? [{ kind: "seek", seconds: target }] : [];
        return { state: { ...done.state, muted: true, mutedByUs: true }, commands: [...done.commands, send("mute"), send("pause"), ...seek] };
      }
    case "primePause":
      return state.phase === "priming" && state.primeStep === "pausing" ? primeSeek(state, now) : stay(state);
    case "primeSeek":
      if (state.phase === "priming" && state.primeStep === "seeking" && holds(state)) return primeDone(state, now);
      return state.phase === "priming" && state.primeStep === "seeking" ? primed(state) : stay(state);
    case "probe": {
      if (state.phase !== "probing") return stay(state);
      // Sans réponse à temps : les photos s'ouvrent quand même ; la réponse peut encore arriver (réseau lent).
      const opened = photosReady(state, null, 0);
      return { state: { ...opened.state, countOpenUntil: now + PHOTO_COUNT_LATE_MS }, commands: opened.commands };
    }
    case "navigate": {
      if (state.phase !== "ready" || state.pendingPhoto === null) return stay(state);
      // Sans réponse : nombre inconnu → on reste sur la photo d'avant, « › » éteint au-delà ; nombre connu → on suit.
      if (state.photoCount === null) {
        const back = state.previousPhoto;
        return { state: { ...state, photoIndex: back, pendingPhoto: null, forwardEnd: state.pendingPhoto > back ? back : state.forwardEnd }, commands: [timer("still", TIKTOK_STILL_AFTER_PHOTO_MS)] };
      }
      return { state: { ...state, pendingPhoto: null }, commands: [timer("still", TIKTOK_STILL_AFTER_PHOTO_MS)] };
    }
    case "tapPlay":
      return state.phase === "tapPlay" ? toFallback(state) : stay(state);
    case "still":
      return state.phase === "ready" && !state.playing && state.pendingPhoto === null ? stay({ ...state, still: state.still + 1 }) : stay(state);
    case "stepFreeze":
    case "stepBackstop":
      return stepFreeze(state);
    case "holdRelease":
      // Le lecteur n'a pas annoncé la lecture : la vue figée part quand même.
      return holds(state) && state.held && state.playing
        ? { state: { ...state, held: false, stepMuted: false }, commands: [release(), ...(state.stepMuted ? [send("unMute")] : [])] }
        : stay(state);
    case "end":
      return loopHeld(state, now);
    case "quietPause":
      // La vidéo est toujours arrêtée sous sa vue figée : son coupé maintenant, la reprise n'aura plus qu'à lire. Déjà
      // relancée, ou coupée par le membre : rien (la reprise coupe alors le son elle-même, comme avant).
      return state.phase === "ready" && holds(state) && state.held && !state.playing && !state.stepping && state.freezing === null && !state.muted && !state.stepMuted
        ? { state: { ...state, stepMuted: true }, commands: [send("mute")] }
        : stay(state);
    case "resumeSound":
      // La vue figée s'en va : le son coupé le temps de la reprise revient (sauf si la vidéo n'est plus en lecture : il
      // reviendra avec son image figée ; ou si le membre l'a coupé entre-temps).
      return state.stepMuted && state.playing && state.freezing === null ? { state: { ...state, stepMuted: false }, commands: [send("unMute")] } : stay(state);
  }
}

/** « › » est-il possible ? Nombre connu : jusqu'à la dernière ; inconnu : jusqu'à la photo sans réponse. */
export function canGoForward(state: TikTokState): boolean {
  if (state.photoCount !== null) return state.photoIndex < state.photoCount - 1;
  return state.forwardEnd === null || state.photoIndex < state.forwardEnd;
}

/** Un pas de la machine : le nouvel état et les commandes à envoyer, dans l'ordre. */
export function tiktokStep(state: TikTokState, event: TikTokEvent): TikTokStep {
  if (state.phase === "fallback") return stay(state);
  switch (event.type) {
    case "message":
      return onMessage(state, event.message, event.now);
    case "timer":
      return onTimer(state, event.name, event.now);
    case "retry":
      return state.phase === "busy" ? reload(state, "official", { retries: state.retries + 1 }) : stay(state);
    case "fail":
      return toFallback(state);
    case "crash":
      if (state.phase === "gone" || state.phase === "busy") return stay(state);
      return state.reloads >= 1 ? toFallback(state) : reload(state, state.params, { reloads: state.reloads + 1 });
    case "play": {
      if (state.phase !== "ready" || state.kind !== "video" || state.playing) return stay(state);
      const tenu = holds(state);
      const commands: TikTokCommand[] = tenu ? [cancel("still"), cancel("stepFreeze"), cancel("stepBackstop")] : [cancel("still")];
      let next: TikTokState = { ...state, playing: true, lastPlayAt: event.now, ended: false, stepping: false, stepPlaying: false, stepAgain: null, timeAt: null };
      // Lecture depuis la toute fin : elle repart de 0.
      if (state.ended || (state.duration !== null && state.currentTime >= state.duration - (tenu ? HOLD_END_GAP_S + 0.05 : 0.15))) {
        commands.push(tenu ? seekNow(0) : { kind: "seek", seconds: 0 });
        next = { ...next, currentTime: 0, seekTarget: 0, lastSeekAt: event.now };
      }
      // Pause tenue : la vidéo repart d'où elle s'est arrêtée, sans aucun saut (retour du fondateur, enregistrement du
      // 13 décembre 2026, 23:28 : « quand je mets en pause ce n'est toujours pas assez fluide »). Arrêtée par le
      // téléphone, elle est déjà à l'image figée. Le recul de 0,15 s d'avant la faisait revenir de 0,15 à 0,45 s en
      // arrière sous les yeux du membre (TikTok repart d'une image clé), s'immobiliser, puis rejouer le même passage.
      // Le son, lui, reste coupé sous la vue figée (enregistrement de 23:42 : sans cela, à chaque reprise, le son joue
      // 0,1 s, se coupe 0,25 s — l'iPhone relance la lecture — puis revient) : il revient quand la vue figée a fini de
      // partir, avec l'image qui bouge (minuterie « resumeSound »). Première lecture à l'ouverture et retour au début :
      // le son part avec la lecture (aucune coupure mesurée).
      const opening = state.mutedByUs && !state.soundTouched;
      const quiet = tenu && state.held && !opening && next.currentTime > 0;
      next = { ...next, soundAwake: quiet && state.stepMuted };
      if (state.mutedByUs && !state.soundTouched) {
        // Le son coupé par l'amorçage s'ouvre au premier Lecture, sauf si le membre a déjà choisi.
        if (!quiet) commands.push(send("unMute"));
        next = { ...next, muted: false, mutedByUs: false, soundTouched: true, stepMuted: quiet };
      } else if (state.stepMuted) {
        // Le son coupé le temps d'un pas se rouvre avec la lecture (sous la vue figée : à son départ).
        if (!quiet) {
          commands.push(send("unMute"));
          next = { ...next, stepMuted: false };
        }
      } else if (quiet && !state.muted) {
        commands.push(send("mute"));
        next = { ...next, stepMuted: true };
      } else if (!quiet && !state.muted && state.playerMuted === true) {
        // Recette du build 12 (point 54) : le lecteur a annoncé un son coupé que le membre n'a pas choisi (TikTok
        // lui-même, écran recouvert ; ou une annonce en retard) : la lecture repart avec le son voulu. Sous la vue
        // figée (« quiet »), rien de plus : le son coupé de la reprise est rouvert après elle, comme toujours.
        commands.push(send("unMute"));
      }
      commands.push(send("play"));
      // La vue figée attend l'annonce du lecteur (ou ce délai) pour partir.
      if (tenu && state.held) commands.push(timer("holdRelease", HOLD_RELEASE_BACKSTOP_MS));
      return { state: next, commands };
    }
    case "pause":
      // Des photos : la musique lancée par le membre s'arrête (écran recouvert, app en retrait).
      if (state.phase === "ready" && state.kind === "photos" && state.music) return { state: { ...state, music: false, muted: true }, commands: [send("pause"), send("mute")] };
      if (state.phase !== "ready" || state.kind !== "video" || !state.playing) return stay(state);
      // Pause tenue : jamais le message « pause » (TikTok dessinerait ses vidéos suggérées avant l'image).
      if (holds(state)) {
        // Une image se fige déjà (pause, lecture, pause, coup sur coup) : la vidéo a été relancée entre-temps ; dès
        // la réponse, une nouvelle image est prise à cet instant.
        if (state.freezing !== null) {
          const at = shownTime(state, event.now);
          return stay({ ...state, playing: false, currentTime: at, timeAt: null, stepAgain: at });
        }
        return { state: { ...state, playing: false, currentTime: shownTime(state, event.now), timeAt: null, freezing: "pause" }, commands: [cancel("still"), cancel("end"), cancel("holdRelease"), freeze()] };
      }
      return { state: { ...state, playing: false }, commands: [send("pause"), timer("still", TIKTOK_STILL_AFTER_PAUSE_MS)] };
    case "seek": {
      if (state.phase !== "ready" || state.kind !== "video") return stay(state);
      const seconds = Math.max(0, event.seconds);
      // Pause tenue, en pause : un pas (saut, courte lecture, image figée), jamais un saut sous les vidéos suggérées.
      if (holds(state) && !state.playing) return stepCycle(state, seconds, event.now);
      return { state: { ...state, seekTarget: seconds, lastSeekAt: event.now, ended: false, timeAt: null }, commands: [cancel("still"), cancel("end"), { kind: "seek", seconds }] };
    }
    case "settle":
      if (state.phase !== "ready" || state.kind !== "video") return stay(state);
      // Pause tenue : l'image du dernier saut vient de son pas, pas d'une minuterie.
      if (holds(state) && !state.playing) return stay({ ...state, currentTime: Math.max(0, event.seconds) });
      return { state: { ...state, currentTime: Math.max(0, event.seconds) }, commands: state.playing ? [] : [timer("still", TIKTOK_STILL_AFTER_SEEK_MS)] };
    case "frozen":
      return onFrozen(state, event.ok, event.held, event.now);
    case "music": {
      if (state.phase !== "ready" || state.kind !== "photos") return stay(state);
      // Lancée : le son d'abord, puis la lecture ; arrêtée : la pause, puis le son coupé (comme à l'ouverture). Une photo
      // gardée le reste si l'app a arrêté la musique elle-même (écran recouvert, recherche lancée) ; le bouton, lui, la rend.
      if (!state.music) return { state: { ...state, music: true, muted: false, mutedByUs: false, soundTouched: true }, commands: [send("unMute"), send("play")] };
      return { state: { ...state, music: false, pinned: false, muted: true }, commands: [send("pause"), send("mute")] };
    }
    case "pin":
      return state.phase === "ready" && state.kind === "photos" && state.music && !state.pinned ? stay({ ...state, pinned: true }) : stay(state);
    case "unfreeze":
      // Rien n'a changé sur le lecteur : la vidéo joue, et la vue figée d'avant (si elle est encore là) partira avec
      // l'annonce de la lecture, comme pour toute reprise.
      return state.freezing === null ? stay(state) : stay({ ...state, freezing: null, stepAgain: null });
    case "refresh":
      // L'écran n'a pas d'image pour cet arrêt : une courte lecture en reprend une propre.
      if (!holds(state) || state.phase !== "ready" || state.playing || state.freezing !== null || state.stepping) return stay(state);
      return stepCycle(state, state.currentTime, event.now);
    case "sound": {
      if (state.phase !== "ready") return stay(state);
      const muted = !state.muted;
      // Son choix l'emporte sur le son coupé le temps d'une reprise.
      return { state: { ...state, muted, mutedByUs: false, soundTouched: true, stepMuted: false }, commands: [cancel("resumeSound"), send(muted ? "mute" : "unMute")] };
    }
    case "photo": {
      if (state.phase !== "ready" || state.kind !== "photos" || state.pendingPhoto !== null) return stay(state);
      const index = Math.floor(event.index);
      if (!Number.isFinite(index) || index < 0 || index === state.photoIndex || index > PHOTO_PROBE_INDEX) return stay(state);
      if (state.photoCount !== null && index >= state.photoCount) return stay(state);
      if (state.photoCount === null && index > state.photoIndex && !canGoForward(state)) return stay(state);
      // Retours du fondateur : build 11 (16 décembre 2026, point 26), une photo choisie reste figée, le temps d'entourer ;
      // build 14 (26 décembre 2026), et la musique ne se coupe plus. Le lecteur de TikTok n'a qu'une commande pour la
      // musique et le défilement (lecture, pause) : la musique continue donc, et la photo choisie est GARDÉE (`pinned`),
      // y compris quand la musique est arrêtée à ce moment-là (par l'app ou par son bouton) et revient ensuite.
      return {
        state: { ...state, previousPhoto: state.photoIndex, photoIndex: index, pendingPhoto: index, pinned: true },
        commands: [cancel("still"), { kind: "navigate", index }, timer("navigate", PHOTO_PROBE_MS)],
      };
    }
  }
}

// ---- Les sauts : « le dernier gagne » ----

export interface SeekClock {
  now(): number;
  schedule(run: () => void, ms: number): unknown;
  cancel(handle: unknown): void;
}

/** Un saut au plus toutes les `spacingMs` : le premier part tout de suite ; pendant l'attente, un seul saut attend
 * (le dernier demandé remplace le précédent) et part à la fin de l'espacement. */
export function createSeekScheduler(spacingMs: number, sendSeek: (seconds: number) => void, clock: SeekClock) {
  let lastSentAt = Number.NEGATIVE_INFINITY;
  let pending: number | null = null;
  let handle: unknown = null;
  const flush = () => {
    handle = null;
    if (pending === null) return;
    const seconds = pending;
    pending = null;
    lastSentAt = clock.now();
    sendSeek(seconds);
  };
  return {
    request(seconds: number) {
      const wait = lastSentAt + spacingMs - clock.now();
      if (wait <= 0 && handle === null) {
        lastSentAt = clock.now();
        sendSeek(seconds);
        return;
      }
      pending = seconds;
      if (handle === null) handle = clock.schedule(flush, Math.max(0, wait));
    },
    /** Le saut en attente (null : aucun). */
    waiting(): number | null {
      return pending;
    },
    cancel() {
      if (handle !== null) clock.cancel(handle);
      handle = null;
      pending = null;
    },
  };
}

// ---- Ce qui s'ouvre dans le lecteur officiel ----

export interface OfficialTikTokTarget {
  /** L'identifiant de la publication (des chiffres seulement). */
  videoId: string;
  /** L'adresse publique, sans paramètre de suivi (contexte de la recherche, « Ouvrir dans TikTok »). */
  canonicalUrl: string;
  kind: TikTokKind;
  creatorHandle: string | null;
}

/** Un lien TikTok complet (vidéo ou photos) → ce qu'il faut au lecteur officiel ; null : lien court (il faudrait notre
 * serveur pour le résoudre — l'écran d'avant s'en charge), Instagram, ou lien illisible. Aucun appel réseau. */
export function officialTikTokTarget(url: string): OfficialTikTokTarget | null {
  const link = normalizeVideoLink(url);
  if (!link || link.platform !== "tiktok" || !/^\d{6,25}$/.test(link.videoKey)) return null;
  return { videoId: link.videoKey, canonicalUrl: link.canonicalUrl, kind: /\/photo\/\d+$/.test(link.canonicalUrl) ? "photos" : "video", creatorHandle: link.creatorHandle };
}
