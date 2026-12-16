// Build 9, lot « ig-pilotage » : le script que l'app injecte dans la carte
// d'intégration officielle d'Instagram (vue web du lecteur, tous les cadres,
// react-native-webview), pour que NOS commandes pilotent sa vidéo, comme
// celles de TikTok (décision 1 = B du fondateur, variante A des croquis v3 :
// l'en-tête d'Instagram reste visible, intact). Il remplacera, au lot de
// branchement, l'ancien script des builds 4 à 6 (instagramFrameScript,
// lib/player-host-page.ts), qui reste en place tant que rien n'est branché.
//
// Ce que fait le script, dans la seule page d'intégration d'Instagram placée
// dans un cadre de NOTRE page hôte (il ne fait rien ailleurs) :
// - dès qu'une vidéo paraît, AVANT tout play() : playsInline, les attributs
//   playsinline et webkit-playsinline, controls à faux (sans eux, l'iPhone
//   ouvrirait son lecteur plein écran) ; jamais preload = "auto" (WebKit
//   garderait alors un saut sans jamais montrer l'image : étude Instagram du
//   build 9, § 2.2, la panne « la barre bouge, l'image non » du build 6) ;
// - « adopt » : l'en-tête d'Instagram (photo, @compte, « Voir le profil »,
//   logo) reste à sa place, tel qu'Instagram l'a dessiné ; la vidéo (ou la
//   photo montrée) prend tout le cadre sous l'en-tête, image entière
//   (object-fit: contain) ; le reste de la carte (bas de la carte, ▶ et
//   pictogrammes posés sur la vidéo) est caché : c'est la place de nos couches
//   (tracé, barre, rangée) ; un bouclier transparent prend les touchers sur la
//   vidéo seulement (l'en-tête reste touchable) ;
// - amorçage muet sous le voile de l'app : play() son coupé, pause() à la
//   première image affichée, puis saut à l'instant demandé ; « primed » quand
//   l'image de cet instant est affichée ; lecture refusée (mode Économie
//   d'énergie) → « prime_rejected », et le prochain toucher du bouclier fait
//   l'amorçage dans ce toucher (« Touchez la vidéo pour la préparer ») ;
// - sauts : jamais tant que readyState < 2 ; un seul à la fois, le dernier
//   demandé gagne ; confirmés par « seeked » puis l'image affichée
//   (requestVideoFrameCallback s'il existe, sinon un court délai) ; garde de
//   800 ms, puis une relance muette (lecture d'une image, pause) et le même
//   saut ; deuxième échec → « seek_stuck » ;
// - taille de la vidéo (« found ») et rectangle de l'image affichée sous
//   l'en-tête (« rect ») envoyés à l'app, qui y pose sa couche de tracé ;
// - carrousel : le script presse lui-même les flèches d'Instagram, trouvées
//   par leur position (un clic programmé : c'est un toucher simulé) ;
// - en filet, relecture dans la page de quelques oui/non (« flags » : lisible
//   ou non, sorte, nombre d'éléments, éléments verrouillés, format, durée,
//   son coupé) ; la lecture principale est faite par le téléphone avant
//   d'afficher (lot « ig-prévisible »).
// Il n'envoie JAMAIS une adresse de média, ni rien d'autre de la page que des
// nombres, des oui/non, des valeurs de nos listes fermées et le nom du compte
// affiché dans l'en-tête (vérifié par sa forme). Il n'écrit qu'à notre page
// hôte (origine exacte) et n'obéit qu'à elle. Tout est sous try/catch : aucun
// élément de la page d'Instagram n'est supposé exister ; à chaque étape,
// l'app a une minuterie et revient à la carte telle quelle.
// Logique pure (une chaîne), testée par vitest : imports relatifs.
import { isHostOrigin } from "./player-host-page";

/** Réglages du script (écrits dans le script, partagés avec les tests et l'app). */
export const IG_PILOT_SETTINGS = {
  /** Saut sans « seeked » : une relance muette, puis « seek_stuck ». */
  seekGuardMs: 800,
  /** Après « seeked », l'image affichée (requestVideoFrameCallback) attendue au plus ce délai. */
  frameGraceMs: 250,
  /** Amorçage ou relance : la première image attendue au plus ce délai, puis pause quand même. */
  primeFrameMs: 1_500,
  /** Filet : page chargée et aucune balise vidéo ce délai plus tard (build 6 : 2 s) → « no_video ». */
  noVideoMs: 1_000,
  /** Hauteur admise de l'en-tête d'Instagram (≈ 51 pt) ; hors de ces bornes, pas d'« adopted ». */
  headerMinPx: 30,
  headerMaxPx: 120,
  /** Carrousel : temps laissé à Instagram pour faire glisser l'élément, après chaque flèche. */
  settleMs: 450,
  /** Build 10 (retour du fondateur du 13 décembre 2026 : « des blancs entre chaque photo ») : la photo d'arrivée vient
   * d'un autre hôte et n'est souvent pas chargée 0,45 s après la flèche (vrai réseau) ; elle était alors déclarée
   * perdue et l'app retombait sur la carte d'Instagram telle quelle (blanche, ses propres commandes). Le script
   * l'attend donc, en regardant toutes les `itemPollMs`, jusqu'à `itemWaitMs` ; la copie de la photo d'avant reste à
   * l'écran pendant ce temps. Retour du fondateur du 13 décembre 2026 (« presque une seconde quand je tape un des
   * points ») : le glissement d'Instagram dure ≈ 0,22 s (mesuré sur la vraie carte) ; le script ne l'attend plus
   * `settleMs` mais jusqu'à ce que la photo ne bouge plus d'une vérification à l'autre (`settleMs` reste la borne). */
  itemPollMs: 30,
  itemWaitMs: 10_000,
  /** Build 10 (idée du fondateur du 13 décembre 2026 : « charger ces photos-là directement ») : une publication de
   * photos est parcourue une fois en coulisse juste après l'ouverture (ou dès que le membre laisse la photo un instant,
   * s'il a touché un point tout de suite), une flèche toutes les `warmStepMs`, pour qu'Instagram charge toutes ses
   * photos (il ne charge que la photo montrée et ses voisines) ; puis retour à la photo montrée. Pendant ce temps, sa
   * copie reste à l'écran ; un point touché interrompt le parcours. Ensuite, un saut lointain est servi par la mémoire
   * du téléphone. Jamais pour un carrousel qui contient une vidéo. */
  warmUp: true,
  warmAfterMs: 700,
  warmStepMs: 70,
  /** Le retour du parcours à la photo montrée : attendu au plus ce délai (une photo déjà vue revient de la mémoire). */
  warmBackMs: 2_500,
  /** Build 10 (enregistrement d'écran du fondateur du 13 décembre 2026 : la première photo réapparaissait entre deux
   * photos pendant un glissé rapide) : sur l'iPhone, une copie neuve n'est dessinée qu'une fois son image décodée ;
   * la copie d'avant reste dessous jusque-là (`paintMs` au plus). */
  paintMs: 250,
  /** Build 10 : une photo dont Instagram a remplacé la balise est retrouvée et recalée ; si la nouvelle n'est pas
   * encore chargée, on l'attend ce nombre de contrôles (un toutes les 500 ms) avant de renoncer. */
  lostChecks: 20,
  /** Recherche de la vidéo : toutes les 300 ms, 40 fois au plus (12 s). */
  lookEveryMs: 300,
  lookTries: 40,
  /** « time » au plus toutes les 100 ms pendant la lecture. */
  timeEveryMs: 100,
  /** Éléments d'un carrousel lus au plus. */
  maxItems: 20,
  /** La vidéo ou la photo montrée fait au moins cette part de la largeur du cadre (l'avatar de l'en-tête est écarté). */
  mediaMinShare: 0.4,
  /** Build 10 (retours du fondateur : « marges blanches », « on ne voit pas que c'est Instagram ») : l'élément montré
   * prend TOUT le cadre, comme la vidéo de TikTok ; l'en-tête d'Instagram n'est plus montré dans la vue web (sur
   * l'iPhone, son texte ne paraissait pas : l'avatar seul) : l'app écrit elle-même le compte et « Instagram » sur le
   * cadre (components/official-stage.tsx). */
  fullFrame: true,
  /** Build 10 : la couleur des bandes autour d'une image qui ne remplit pas le cadre (le cadre sombre de l'app,
   * `nuitCadre`) : plus jamais de blanc. */
  background: "#1E1C1A",
  /** Build 10 : après un changement d'élément, la copie de l'élément d'avant reste ce temps sous le nouveau. */
  ghostMs: 120,
  /** Build 10 (demande du fondateur du 13 décembre 2026 : « la vidéo recommence de zéro toute seule avec la
   * musique ») : la vidéo tourne en boucle, par la boucle de la balise vidéo elle-même (aucun arrêt entre deux tours). */
  loop: true,
  /** Build 11 (croquis 20 validé par le fondateur le 15 décembre 2026 : « Photos et vidéo : le même cadre, l'image le
   * remplit toujours ») : une publication mêlée dont l'app a calé le cadre sur son format (la vue web a ce format, à
   * cette part près) : chaque élément remplit tout le cadre (« cover »). Ailleurs, l'image entière (« contain »). */
  fillTolerance: 0.03,
  /** Build 11 (la première photo d'une publication mêlée restait vide jusqu'à un aller-retour d'élément) : une photo
   * adoptée, ou dont le cadre vient d'être étiré, est redessinée ce délai après (le dernier étirement compté). */
  repaintAfterMs: 150,
} as const;

/** Messages du script vers la page hôte, en plus de ceux des builds 4 à 6 (liste fermée, relayée par
 * INSTAGRAM_RELAY). */
export const IG_PILOT_MESSAGES = ["flags", "rect", "primed", "frame", "item"] as const;

/** Codes d'erreur du script, en plus de ceux des builds 4 à 6 (play_rejected, video_lost, no_video). */
export const IG_PILOT_ERRORS = ["prime_rejected", "seek_stuck", "video_error", "item_lost"] as const;
export type IgPilotError = (typeof IG_PILOT_ERRORS)[number];

/** Les oui/non relus dans la page (même forme que le contrat de la pré-lecture du téléphone, previsibilite.md
 * § 4.1, avec la sorte de chaque élément). Jamais une chaîne venue de la page. */
export type IgFrameFlags =
  | {
      playable: true;
      kind: "video" | "photos" | "mixed";
      items: number;
      itemKinds: ("photo" | "video")[];
      aspect: number | null;
      durationSeconds: number | null;
      lockedItems: number[];
      muted: boolean;
    }
  | { playable: false; reason: "music_locked" | "copyright_blocked" | "no_video_url" }
  | { playable: "unknown"; reason: "page_changed" };

export interface IgRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Messages propres au script du build 9, lus par lib/player-state.ts (parseHostMessage). */
export type IgPilotMessage =
  /** Les oui/non de la page, une fois (filet). */
  | { kind: "igFlags"; flags: IgFrameFlags }
  /** La hauteur de l'en-tête et le rectangle de l'image affichée sous lui, en points de la vue web. */
  | { kind: "igRect"; header: number; rect: IgRect; view: { width: number; height: number } }
  /** Amorçage fini : en pause, son coupé, l'image de cet instant affichée. */
  | { kind: "igPrimed"; time: number }
  /** Une image affichée et confirmée : après un saut (`target` = l'instant demandé), ou après une pause (`target` nul).
   * `exact` : signalée par requestVideoFrameCallback ; `queued` : un autre saut part juste après. */
  | { kind: "igFrame"; time: number; target: number | null; exact: boolean; queued: boolean }
  /** L'élément montré d'un carrousel (après une flèche, ou à l'adoption). */
  | { kind: "igItem"; index: number; media: "photo" | "video" }
  | { kind: "igTrouble"; code: IgPilotError };

/** Commandes de l'app au script, traduites par la page hôte (INSTAGRAM_RELAY). */
export type IgCommandType = "adopt" | "play" | "pause" | "seekTo" | "mute" | "unMute" | "item";

/** Une commande pour la page hôte (webRef.postMessage) : « adopt » porte l'instant d'ouverture, « seekTo » l'instant
 * voulu, « item » le numéro de l'élément du carrousel. */
export function igCommand(type: IgCommandType, value?: number): string {
  return JSON.stringify(value === undefined ? { type } : { type, value });
}

// ---- Lecture des messages du script (liste fermée, nombres finis seulement) ----

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isFiniteNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
/** Un instant de la vidéo, en secondes (même borne que IG_MAX_DURATION, lib/player-state.ts). */
const isTime = (value: unknown): value is number => isFiniteNumber(value) && value >= 0 && value <= 600;
/** Une longueur dans la vue web, en points. */
const isLength = (value: unknown): value is number => isFiniteNumber(value) && value >= 0 && value <= 10_000;
const isPosition = (value: unknown): value is number => isFiniteNumber(value) && value >= -10_000 && value <= 10_000;
const isIndex = (value: unknown): value is number => isFiniteNumber(value) && Number.isInteger(value) && value >= 0 && value < IG_PILOT_SETTINGS.maxItems;
const FLAG_REASONS = ["music_locked", "copyright_blocked", "no_video_url"] as const;
const KINDS = ["video", "photos", "mixed"] as const;

function parseFlags(value: unknown): IgFrameFlags | null {
  if (!isRecord(value)) return null;
  if (value.playable === "unknown") return value.reason === "page_changed" ? { playable: "unknown", reason: "page_changed" } : null;
  if (value.playable === false) {
    const reason = FLAG_REASONS.find((candidate) => candidate === value.reason);
    return reason ? { playable: false, reason } : null;
  }
  if (value.playable !== true) return null;
  const kind = KINDS.find((candidate) => candidate === value.kind);
  const items = value.items;
  if (!kind || !isFiniteNumber(items) || !Number.isInteger(items) || items < 1 || items > IG_PILOT_SETTINGS.maxItems) return null;
  if (!Array.isArray(value.itemKinds) || value.itemKinds.length !== items) return null;
  const itemKinds: ("photo" | "video")[] = [];
  for (const entry of value.itemKinds) {
    if (entry !== "photo" && entry !== "video") return null;
    itemKinds.push(entry);
  }
  if (!Array.isArray(value.lockedItems) || value.lockedItems.length > items) return null;
  const lockedItems: number[] = [];
  for (const entry of value.lockedItems) {
    if (!isIndex(entry) || entry >= items) return null;
    lockedItems.push(entry);
  }
  const aspect = value.aspect === null ? null : isFiniteNumber(value.aspect) && value.aspect > 0.1 && value.aspect < 10 ? value.aspect : undefined;
  const durationSeconds = value.durationSeconds === null ? null : isTime(value.durationSeconds) && value.durationSeconds > 0 ? value.durationSeconds : undefined;
  if (aspect === undefined || durationSeconds === undefined || typeof value.muted !== "boolean") return null;
  return { playable: true, kind, items, itemKinds, aspect, durationSeconds, lockedItems, muted: value.muted };
}

/** Un message du script du build 9 (type de IG_PILOT_MESSAGES, ou une erreur de IG_PILOT_ERRORS) ; sinon null. */
export function parseIgPilotMessage(type: unknown, value: unknown): IgPilotMessage | null {
  switch (type) {
    case "flags": {
      const flags = parseFlags(value);
      return flags ? { kind: "igFlags", flags } : null;
    }
    case "rect":
      return isRecord(value) &&
        isLength(value.header) &&
        isPosition(value.x) &&
        isPosition(value.y) &&
        isLength(value.width) &&
        isLength(value.height) &&
        value.width > 0 &&
        value.height > 0 &&
        isLength(value.viewWidth) &&
        isLength(value.viewHeight)
        ? { kind: "igRect", header: value.header, rect: { x: value.x, y: value.y, width: value.width, height: value.height }, view: { width: value.viewWidth, height: value.viewHeight } }
        : null;
    case "primed":
      return isRecord(value) && isTime(value.time) ? { kind: "igPrimed", time: value.time } : null;
    case "frame":
      return isRecord(value) && isTime(value.time) && (value.target === null || isTime(value.target)) && typeof value.exact === "boolean" && typeof value.queued === "boolean"
        ? { kind: "igFrame", time: value.time, target: value.target, exact: value.exact, queued: value.queued }
        : null;
    case "item":
      return isRecord(value) && isIndex(value.index) && (value.media === "photo" || value.media === "video") ? { kind: "igItem", index: value.index, media: value.media } : null;
    case "error": {
      const code = IG_PILOT_ERRORS.find((candidate) => candidate === value);
      return code ? { kind: "igTrouble", code } : null;
    }
    default:
      return null;
  }
}

// ---- Le script ----
// Écrit en String.raw : les barres obliques inversées des expressions régulières restent telles quelles. Aucun
// « ${ » ni accent grave dedans. __HOST_ORIGIN__ et __SETTINGS__ sont remplacés par instagramPilotScript.
const SCRIPT = String.raw`(function () {
  try {
    var HOST = __HOST_ORIGIN__;
    var S = __SETTINGS__;
    var IG = "https://www.instagram.com";
    var MARK = "x-ig-frame";
    var PATH = /^\/(?:[A-Za-z0-9._]{1,30}\/)?(?:p|reel|reels|tv)\/[A-Za-z0-9_-]{5,64}\/embed(?:\/captioned)?\/?$/;
    if (window.top === window || window.__igPilot) return;
    if (location.origin !== IG || !PATH.test(location.pathname)) return;
    var ancestors = location.ancestorOrigins;
    if (!ancestors || ancestors.length < 1 || ancestors[0] !== HOST) return;
    window.__igPilot = true;
    var host = window.parent;
    var doc = document;
    var video = null;
    var target = null;
    var found = false;
    var adopted = false;
    var adoptPending = false;
    var adoptAt = 0;
    var wantPlay = false;
    var priming = false;
    var nudging = false;
    // Le son demandé par le membre (« unmute ») ; seul notre script le recoupe tant qu'il est demandé.
    var soundWanted = false;
    var ourMute = false;
    var primed = false;
    var needTap = null;
    var startAt = 0;
    var itemIndex = 0;
    var navigating = false;
    var lostChecks = 0;
    var heads = [];
    var top = 0;
    var gap = 0;
    var styled = [];
    var shield = null;
    var backdrop = null;
    var preview = null;
    var layers = [];
    var queued = null;
    var announced = null;
    var copiesTimer = null;
    var nav = 0;
    var navList = null;
    // La case visée (la dernière photo demandée), et celle vers laquelle nos flèches ont envoyé le carrousel d'Instagram.
    var goal = null;
    var heading = 0;
    var settling = false;
    var ghost = null;
    var keepPending = false;
    var flags = null;
    var flagsSent = false;
    var noVideoSent = false;
    var authorSent = false;
    var seekBusy = false;
    var seekTarget = null;
    var seekQueued = null;
    var seekAttempts = 0;
    var seekPrime = false;
    var seekStuck = false;
    var waitingData = false;
    var guardTimer = null;
    var graceTimer = null;
    var frameCall = null;
    var frameToken = 0;
    var firstToken = 0;
    var cancelFirst = null;
    var lastSent = 0;
    var tries = 0;
    var watcher = null;
    var lookPending = false;
    var lostTimer = null;

    var finite = function (value) { return typeof value === "number" && isFinite(value); };
    var round = function (value) { return Math.round(value * 100) / 100; };
    var isObject = function (value) { return value !== null && typeof value === "object" && !Array.isArray(value); };
    var send = function (type, value) {
      try {
        var message = {};
        message[MARK] = 1;
        message.type = type;
        message.value = value === undefined ? null : value;
        host.postMessage(message, HOST);
      } catch (error) {}
    };

    // ---- Styles : posés un par un (« important », jamais de balise <style>), notés pour être défaits ----
    var put = function (element, styles, group) {
      for (var name in styles) {
        if (!Object.prototype.hasOwnProperty.call(styles, name)) continue;
        var value = element.style.getPropertyValue(name);
        var priority = element.style.getPropertyPriority(name);
        var known = null;
        for (var k = 0; k < styled.length; k += 1) {
          if (styled[k].element === element && styled[k].name === name && styled[k].group === group) { known = styled[k]; break; }
        }
        // Déjà posé par nous (un recalage) : rien de plus à défaire ; si Instagram a écrit par-dessus entre-temps, c'est
        // SA dernière valeur qui sera rendue.
        if (!known) styled.push({ element: element, name: name, value: value, priority: priority, group: group });
        else if (!(value === styles[name] && priority === "important")) { known.value = value; known.priority = priority; }
        element.style.setProperty(name, styles[name], "important");
      }
    };
    // Les transitions sont rendues en dernier, après un calcul de la page : un carrousel retrouve sa place d'un coup,
    // sans glisser.
    var undo = function (group) {
      var later = [];
      for (var i = styled.length - 1; i >= 0; i -= 1) {
        var entry = styled[i];
        if (group && entry.group !== group) continue;
        styled.splice(i, 1);
        if (entry.name === "transition") later.push(entry);
        else restore(entry);
      }
      if (later.length === 0) return;
      try { doc.documentElement.getBoundingClientRect(); } catch (error) {}
      for (var j = 0; j < later.length; j += 1) restore(later[j]);
    };
    var restore = function (entry) {
      try {
        if (entry.value) entry.element.style.setProperty(entry.name, entry.value, entry.priority);
        else entry.element.style.removeProperty(entry.name);
      } catch (error) {}
    };

    // ---- Les vidéos : en ligne, sans commandes, AVANT toute lecture ----
    var inline = function (element) {
      try { element.playsInline = true; } catch (error) {}
      element.setAttribute("playsinline", "");
      element.setAttribute("webkit-playsinline", "");
      try { element.controls = false; } catch (error) {}
      element.removeAttribute("controls");
    };
    var onAnyPlay = function (event) {
      try {
        // Instagram qui lance une vidéo de lui-même, après l'adoption : elle ne joue que sur notre commande.
        if (!adopted) return;
        if (event.target !== video || (!wantPlay && !priming && !nudging)) event.target.pause();
      } catch (error) {}
    };
    // Le son : toujours par setMuted. Instagram recoupe le son des vidéos d'un carrousel dès qu'on le rend (vu sur la
    // vraie page le 9 décembre) : tant que le membre a demandé le son, la vidéo montrée ignore les coupures venues
    // d'Instagram. Le réglage natif est gardé tel quel (lecture et écriture), seule la coupure d'Instagram est ignorée.
    var setMuted = function (element, value) {
      if (!element) return;
      ourMute = true;
      try { element.muted = value; } catch (error) {}
      ourMute = false;
    };
    var guardMute = function (element) {
      try {
        var owner = Object.getPrototypeOf(element);
        var native = null;
        while (owner && !native) {
          native = Object.getOwnPropertyDescriptor(owner, "muted") || null;
          owner = Object.getPrototypeOf(owner);
        }
        if (!native || typeof native.get !== "function" || typeof native.set !== "function") return;
        Object.defineProperty(element, "muted", {
          configurable: true,
          enumerable: true,
          get: function () { return native.get.call(this); },
          set: function (value) {
            if (value && soundWanted && !ourMute && this === video) return;
            native.set.call(this, value);
          }
        });
      } catch (error) {}
    };
    var arm = function (element) {
      try {
        if (element.__igArmed) return;
        element.__igArmed = true;
        guardMute(element);
        inline(element);
        // Jamais « auto » : seulement « metadata » quand la page n'en demande aucune (pour la durée et la taille).
        if (element.readyState < 1 && element.preload === "none") element.preload = "metadata";
        element.addEventListener("play", onAnyPlay);
      } catch (error) {}
    };
    var startPlay = function () {
      inline(video);
      return video.play();
    };

    // ---- Ce qui est montré dans le cadre ----
    // Partie visible dans le cadre ; un élément voisin d'un carrousel, qui dépasse d'un point, ne compte pas.
    var visibleArea = function (element) {
      var rect = element.getBoundingClientRect();
      var width = Math.min(rect.right, window.innerWidth) - Math.max(rect.left, 0);
      var height = Math.min(rect.bottom, window.innerHeight) - Math.max(rect.top, 0);
      return width >= window.innerWidth * S.mediaMinShare && height > 0 ? width * height : 0;
    };
    var shown = function (tag) {
      var list = doc.getElementsByTagName(tag);
      var best = null;
      var bestArea = 0;
      for (var i = 0; i < list.length; i += 1) {
        // Nos copies (le temps d'un changement de photo) ne sont jamais l'élément montré.
        if (list[i].__igCopy) continue;
        var area = visibleArea(list[i]);
        if (area > bestArea) { best = list[i]; bestArea = area; }
      }
      return best;
    };
    var currentMedia = function () {
      var movie = shown("video");
      var photo = shown("img");
      if (photo && !(photo.naturalWidth > 0 && photo.naturalHeight > 0)) photo = null;
      if (movie && photo) return visibleArea(movie) >= visibleArea(photo) ? movie : photo;
      return movie || photo;
    };
    // L'élément à la place montrée, chargé ou non (une photo encore en route compte) : il dit si le carrousel a avancé.
    var shownAny = function () {
      var movie = shown("video");
      var photo = shown("img");
      if (movie && photo) return visibleArea(movie) >= visibleArea(photo) ? movie : photo;
      return movie || photo;
    };
    // Une photo est-elle arrivée (ses dimensions connues) ? Jamais son adresse : le script ne la lit pas.
    var loaded = function (element) {
      if (!element) return false;
      if (element.tagName === "VIDEO") return true;
      return element.naturalWidth > 0 && element.naturalHeight > 0;
    };
    // Le nom du compte affiché dans l'en-tête (un lien vers son profil dont le texte est ce nom), une fois.
    var sendAuthor = function () {
      if (authorSent) return;
      var links = doc.getElementsByTagName("a");
      for (var i = 0; i < links.length && i < 60; i += 1) {
        try {
          var url = new URL(links[i].href);
          var match = /^\/([A-Za-z0-9._]{1,30})\/?$/.exec(url.pathname);
          var text = String(links[i].textContent || "").trim();
          if (url.origin === IG && match && text === match[1]) {
            authorSent = true;
            return send("author", text);
          }
        } catch (error) {}
      }
    };
    var look = function () {
      try {
        lookPending = false;
        var list = doc.getElementsByTagName("video");
        for (var i = 0; i < list.length; i += 1) arm(list[i]);
        if (adoptPending && !adopted) adopt(adoptAt);
        if (found || adopted) return;
        var candidate = shown("video");
        if (!candidate) return;
        if (!(finite(candidate.duration) && candidate.duration > 0 && candidate.videoWidth > 0 && candidate.videoHeight > 0)) {
          if (!candidate.__igWaits) {
            candidate.__igWaits = true;
            candidate.addEventListener("loadedmetadata", look);
          }
          return;
        }
        found = true;
        video = candidate;
        send("found", { duration: candidate.duration, width: candidate.videoWidth, height: candidate.videoHeight });
        sendAuthor();
      } catch (error) {}
    };
    var scheduleLook = function () {
      if (lookPending) return;
      lookPending = true;
      setTimeout(look, 50);
    };

    // ---- Les oui/non de la page (filet ; jamais une adresse, jamais un texte de la page) ----
    var stringEnd = function (text, start) {
      for (var i = start + 1; i < text.length; i += 1) {
        var code = text.charCodeAt(i);
        if (code === 92) i += 1;
        else if (code === 34) return i;
      }
      return -1;
    };
    var blockAt = function (text, index) {
      var head = /^"\s*:\s*"/.exec(text.slice(index + 11, index + 27));
      if (!head) return null;
      var open = index + 11 + head[0].length - 1;
      var close = stringEnd(text, open);
      if (close < 0) return null;
      var decoded = JSON.parse(text.slice(open, close + 1));
      if (typeof decoded === "string") decoded = JSON.parse(decoded);
      if (typeof decoded === "string") decoded = JSON.parse(decoded);
      return isObject(decoded) ? decoded : null;
    };
    var hasFile = function (node) { return typeof node.video_url === "string" && node.video_url !== ""; };
    var isVideoNode = function (node) { return node.is_video === true || (typeof node.__typename === "string" && /Video$/.test(node.__typename)); };
    var flagsOf = function (block) {
      var context = isObject(block.context) ? block.context : {};
      if (context.copyright_blocked === true) return { playable: false, reason: "copyright_blocked" };
      var gql = isObject(block.gql_data) ? block.gql_data : null;
      var media = gql && isObject(gql.shortcode_media) ? gql.shortcode_media : null;
      if (!media) return { playable: "unknown", reason: "page_changed" };
      var music = isObject(media.clips_music_attribution_info) ? media.clips_music_attribution_info : {};
      var sidecar = isObject(media.edge_sidecar_to_children) ? media.edge_sidecar_to_children : null;
      var edges = sidecar && Array.isArray(sidecar.edges) && sidecar.edges.length > 0 ? sidecar.edges : null;
      var nodes = [];
      if (edges) {
        if (edges.length > S.maxItems) return { playable: "unknown", reason: "page_changed" };
        for (var i = 0; i < edges.length; i += 1) nodes.push(isObject(edges[i]) && isObject(edges[i].node) ? edges[i].node : {});
      } else nodes.push(media);
      var kinds = [];
      var locked = [];
      var videos = 0;
      for (var j = 0; j < nodes.length; j += 1) {
        if (isVideoNode(nodes[j])) {
          videos += 1;
          kinds.push("video");
          if (!hasFile(nodes[j])) locked.push(j);
        } else kinds.push("photo");
      }
      if (nodes.length === 1 && videos === 1 && locked.length === 1) return { playable: false, reason: music.uses_original_audio === false ? "music_locked" : "no_video_url" };
      if (locked.length === nodes.length) return { playable: false, reason: "no_video_url" };
      var first = nodes[0];
      var dims = isObject(first.dimensions) ? first.dimensions : {};
      var aspect = finite(dims.width) && finite(dims.height) && dims.width > 0 && dims.height > 0 ? Math.round((dims.width / dims.height) * 10000) / 10000 : null;
      var duration = nodes.length === 1 && videos === 1 && finite(first.video_duration) && first.video_duration > 0 && first.video_duration <= 600 ? round(first.video_duration) : null;
      return {
        playable: true,
        kind: nodes.length === 1 ? (videos === 1 ? "video" : "photos") : videos === 0 ? "photos" : "mixed",
        items: nodes.length,
        itemKinds: kinds,
        aspect: aspect,
        durationSeconds: duration,
        lockedItems: locked,
        muted: music.should_mute_audio === true,
      };
    };
    var readFlags = function () {
      try {
        var scripts = doc.getElementsByTagName("script");
        for (var i = 0; i < scripts.length && i < 300; i += 1) {
          var text = String(scripts[i].textContent || "");
          var index = text.indexOf("contextJSON");
          for (var attempt = 0; index >= 0 && attempt < 4; attempt += 1) {
            var block = null;
            try { block = blockAt(text, index); } catch (error) { block = null; }
            if (block) return flagsOf(block);
            index = text.indexOf("contextJSON", index + 1);
          }
        }
      } catch (error) {}
      return { playable: "unknown", reason: "page_changed" };
    };
    var sendFlags = function (final) {
      try {
        if (flagsSent) return;
        var read = readFlags();
        if (read.playable === "unknown" && !final) return;
        flags = read;
        flagsSent = true;
        send("flags", read);
      } catch (error) {}
    };
    var checkNoVideo = function () {
      try {
        if (found || noVideoSent) return;
        if (doc.getElementsByTagName("video").length > 0) return;
        // Une publication de photos n'a pas de vidéo : rien à dire.
        if (flags && flags.playable === true && flags.kind !== "video") return;
        noVideoSent = true;
        // Une seule photo : sa page d'intégration n'a pas le bloc de la publication (vraies pages, 9 décembre), seulement
        // la photo montrée. Aucune vidéo une seconde après le chargement et une grande photo chargée : c'est une photo.
        var photo = flags && flags.playable === "unknown" ? shown("img") : null;
        if (photo && photo.naturalWidth > 0 && photo.naturalHeight > 0) {
          var ratio = Math.round((photo.naturalWidth / photo.naturalHeight) * 10000) / 10000;
          flags = { playable: true, kind: "photos", items: 1, itemKinds: ["photo"], aspect: ratio > 0.1 && ratio < 10 ? ratio : null, durationSeconds: null, lockedItems: [], muted: true };
          return send("flags", flags);
        }
        send("error", "no_video");
      } catch (error) {}
    };
    var onLoaded = function () {
      sendFlags(true);
      try { setTimeout(checkNoVideo, S.noVideoMs); } catch (error) {}
    };

    // ---- L'adoption : l'en-tête d'Instagram intact, l'élément montré dessous, le reste caché ----
    // Les éléments entièrement au-dessus de l'élément montré (l'en-tête) restent visibles, tels quels ; ceux qui
    // chevauchent la limite sont parcourus ; ceux qui sont dessous restent cachés (visibility hérite).
    var collect = function (node, limit, out, depth) {
      var children = node.children || [];
      for (var i = 0; i < children.length; i += 1) {
        var child = children[i];
        if (child === shield || child === backdrop || child === target) continue;
        var rect = child.getBoundingClientRect();
        if (rect.height > 0 && rect.bottom <= limit + 0.5) {
          if (rect.top >= -0.5) out.push(child);
          continue;
        }
        if ((rect.height <= 0 || rect.top < limit - 0.5) && depth < 40) collect(child, limit, out, depth + 1);
      }
    };
    var headBottom = function () {
      var bottom = 0;
      for (var i = 0; i < heads.length; i += 1) bottom = Math.max(bottom, heads[i].getBoundingClientRect().bottom);
      return bottom;
    };
    // Build 10 : l'élément montré commence tout en haut du cadre (plus sous l'en-tête d'Instagram, qui n'est plus montré).
    var offset = function () { return S.fullFrame ? 0 : top; };
    // Build 11 (croquis 20, « l'image le remplit toujours ») : une publication mêlée (lue dans la page) dont la vue web a
    // le format, à S.fillTolerance près (l'app a calé le cadre sur lui, avant de monter la vue web) : chaque élément
    // remplit le cadre. Une photo du carrousel a ce format (Instagram les y met toutes) : au plus un point rogné ; une
    // vidéo d'un autre format est rognée comme dans le carrousel d'Instagram. Ailleurs : l'image entière, comme avant.
    var fit = function () {
      try {
        if (!flags || flags.playable !== true || flags.kind !== "mixed" || !finite(flags.aspect) || !(flags.aspect > 0)) return "contain";
        var width = window.innerWidth;
        var height = window.innerHeight - offset();
        if (!(width > 0 && height > 0)) return "contain";
        return Math.abs(width / height - flags.aspect) <= flags.aspect * S.fillTolerance ? "cover" : "contain";
      } catch (error) { return "contain"; }
    };
    var place = function () {
      put(target, {
        visibility: "visible", position: "fixed", top: offset() + "px", left: "0", right: "auto", bottom: "auto", width: "100%",
        height: "calc(100% - " + offset() + "px)", "max-width": "none", "max-height": "none", "min-width": "0", "min-height": "0",
        margin: "0", padding: "0", border: "0", transform: "none", opacity: "1", display: "block", "object-fit": fit(),
        "object-position": "50% 50%", background: "transparent", "z-index": "2147483646"
      }, "media");
    };
    var landed = function () {
      var rect = target.getBoundingClientRect();
      return Math.abs(rect.top - offset()) <= 1 && Math.abs(rect.left) <= 1 && Math.abs(rect.width - window.innerWidth) <= 1 && Math.abs(rect.height - (window.innerHeight - offset())) <= 1;
    };
    var placeChecked = function () {
      place();
      if (landed()) return true;
      // Un ancêtre transformé fait du cadre sa référence : on le neutralise tout de suite, sans transition (défait avec
      // l'élément montré).
      for (var node = target.parentElement; node && node !== doc.documentElement; node = node.parentElement) put(node, { transition: "none", transform: "none", filter: "none", perspective: "none", contain: "none", "will-change": "auto" }, "media");
      return landed();
    };
    var sendRect = function (element) {
      try {
        var node = element || target;
        if (!node) return;
        var rect = node.getBoundingClientRect();
        var naturalWidth = node.tagName === "VIDEO" ? node.videoWidth : node.naturalWidth;
        var naturalHeight = node.tagName === "VIDEO" ? node.videoHeight : node.naturalHeight;
        var x = rect.left, y = rect.top, width = rect.width, height = rect.height;
        // Build 11 : un élément qui remplit le cadre (« cover ») : l'image montrée est tout le cadre.
        var covering = node.style.getPropertyValue("object-fit") === "cover";
        if (!covering && naturalWidth > 0 && naturalHeight > 0 && width > 0 && height > 0) {
          var scale = Math.min(width / naturalWidth, height / naturalHeight);
          x += (width - naturalWidth * scale) / 2;
          y += (height - naturalHeight * scale) / 2;
          width = naturalWidth * scale;
          height = naturalHeight * scale;
        }
        if (width > 0 && height > 0) send("rect", { header: offset(), x: round(x), y: round(y), width: round(width), height: round(height), viewWidth: window.innerWidth, viewHeight: window.innerHeight });
      } catch (error) {}
    };
    var layout = function (element) {
      try { window.scrollTo(0, 0); } catch (error) {}
      var limit = element.getBoundingClientRect().top;
      if (!(limit >= S.headerMinPx && limit <= S.headerMaxPx)) return false;
      var list = [];
      target = element;
      collect(doc.body || doc.documentElement, limit, list, 0);
      if (list.length === 0) { target = null; return false; }
      heads = list;
      top = Math.round(limit);
      gap = Math.max(0, top - headBottom());
      var root = doc.documentElement;
      var body = doc.body || root;
      put(root, { visibility: "hidden", overflow: "hidden", background: S.background }, "page");
      if (body !== root) put(body, { overflow: "hidden", background: S.background }, "page");
      // Tout le cadre à l'élément montré : l'en-tête d'Instagram reste caché avec la page.
      if (!S.fullFrame) { for (var i = 0; i < heads.length; i += 1) put(heads[i], { visibility: "visible" }, "page"); }
      if (!placeChecked()) {
        undo(null);
        target = null;
        heads = [];
        return false;
      }
      shield = doc.createElement("div");
      put(shield, { visibility: "visible", position: "fixed", top: offset() + "px", left: "0", right: "0", bottom: "0", background: "transparent", cursor: "pointer", "z-index": "2147483647" }, "shield");
      shield.addEventListener("click", onTap, true);
      body.appendChild(shield);
      // Build 10 (enregistrement d'écran du fondateur du 13 décembre 2026 : « des blancs entre chaque photo ») : un fond
      // sombre VISIBLE sur tout le cadre, sous l'élément montré et sous la copie d'un changement. Sur l'iPhone, la page
      // cachée ne peint pas son propre fond : on voyait au travers le fond blanc que la carte d'Instagram pose sur son
      // cadre, autour de la photo et pendant chaque changement.
      backdrop = doc.createElement("div");
      put(backdrop, { visibility: "visible", position: "fixed", top: "0", left: "0", right: "0", bottom: "0", margin: "0", padding: "0", border: "0", background: S.background, "pointer-events": "none", "z-index": "2147483642" }, "shield");
      body.appendChild(backdrop);
      return true;
    };
    var relayout = function () {
      try {
        if (!adopted || !target || navigating) return;
        // La page hôte étire le cadre : l'en-tête peut se remettre en page d'un point ; l'élément montré le suit.
        var next = Math.round(headBottom() + gap);
        if (next !== top && next >= S.headerMinPx && next <= S.headerMaxPx) {
          top = next;
          target.style.setProperty("top", offset() + "px", "important");
          target.style.setProperty("height", "calc(100% - " + offset() + "px)", "important");
          if (shield) shield.style.setProperty("top", offset() + "px", "important");
        }
        // Build 11 : le cadre a pris sa taille (la page hôte l'étire dès l'adoption) : la façon de remplir suit.
        var filling = fit();
        if (target.style.getPropertyValue("object-fit") !== filling) target.style.setProperty("object-fit", filling, "important");
        // Le cadre vient d'être étiré : Instagram a pu remettre le décalage de son carrousel.
        if (!landed()) placeChecked();
        sendRect();
        // Build 11 : une photo étirée avec le cadre est redessinée (l'iPhone peut la laisser vide).
        if (!video) scheduleRepaint();
      } catch (error) {}
    };
    // Build 10 (le « grand blanc » des photos sur l'iPhone, reproduit sur la vraie carte le 13 décembre 2026) : quand le
    // cadre est étiré, ou quand il le veut, Instagram récrit le décalage (transform) de son carrousel par-dessus notre
    // « aucun » ; l'élément montré, calé sur le cadre, se cale alors sur cet ancêtre : il rétrécit, ou sort du cadre.
    // Il est recalé dès qu'un style de la page change, et au pire à la demi-seconde (checkLost).
    var keepPlaced = function () {
      try {
        keepPending = false;
        if (!adopted || !target || navigating) return;
        // Le fond sombre retiré par la page : remis.
        if (backdrop && backdrop.isConnected === false) (doc.body || doc.documentElement).appendChild(backdrop);
        if (landed()) return;
        // Le cadre de l'élément est le même qu'avant (tout le cadre) : aucun rectangle à renvoyer à l'app.
        placeChecked();
      } catch (error) {}
    };
    var scheduleKeep = function () {
      if (keepPending || !adopted || navigating) return;
      keepPending = true;
      setTimeout(keepPlaced, 0);
    };
    // ---- La copie de l'élément d'avant, le temps d'un changement d'élément (plus de blanc entre deux photos) ----
    // Un canevas, jamais une image ni une vidéo : la recherche de l'élément montré ne doit pas le trouver.
    var dropGhost = function () {
      try { if (ghost && ghost.parentNode) ghost.parentNode.removeChild(ghost); } catch (error) {}
      ghost = null;
    };
    // Build 10 (retour du fondateur du 13 décembre 2026 : « je veux que ce soit instantané ») : une COPIE d'une photo
    // chargée (la même balise, clonée hors du carrousel : aucune adresse lue), posée sur tout le cadre comme l'élément
    // montré, au-dessus du fond et sous l'élément montré. Elle s'affiche comme la photo elle-même, sans attendre.
    var copyOf = function (element, layer) {
      try {
        if (!element || element.tagName !== "IMG" || !loaded(element) || typeof element.cloneNode !== "function") return null;
        var copy = element.cloneNode(false);
        copy.__igCopy = true;
        copy.removeAttribute("id");
        copy.setAttribute("loading", "eager");
        copy.setAttribute("aria-hidden", "true");
        var styles = {
          visibility: "visible", position: "fixed", top: offset() + "px", left: "0", right: "auto", bottom: "auto", width: "100%",
          height: "calc(100% - " + offset() + "px)", "max-width": "none", "max-height": "none", "min-width": "0", "min-height": "0",
          margin: "0", padding: "0", border: "0", transform: "none", opacity: "1", display: "block", "object-fit": fit(),
          "object-position": "50% 50%", background: "transparent", "pointer-events": "none", "z-index": layer
        };
        for (var name in styles) { if (Object.prototype.hasOwnProperty.call(styles, name)) copy.style.setProperty(name, styles[name], "important"); }
        (doc.body || doc.documentElement).appendChild(copy);
        return copy;
      } catch (error) { return null; }
    };
    var dropPreview = function () {
      for (var i = 0; i < layers.length; i += 1) {
        try { if (layers[i].parentNode) layers[i].parentNode.removeChild(layers[i]); } catch (error) {}
      }
      layers = [];
      preview = null;
    };
    // Une fois l'image de la copie décodée (dessinée à la prochaine image), ou au plus tard après paintMs.
    var whenPainted = function (copy, then) {
      var done = false;
      var once = function () {
        if (done) return;
        done = true;
        then();
      };
      try {
        if (copy && typeof copy.decode === "function") {
          copy.decode().then(once, once);
          setTimeout(once, S.paintMs);
          return;
        }
      } catch (error) {}
      once();
    };
    var dropCopies = function () {
      dropGhost();
      dropPreview();
    };
    var raiseGhost = function () {
      try {
        dropGhost();
        if (!target) return;
        // Une photo : sa copie clonée (sûre sur l'iPhone) ; une vidéo : l'image du canevas.
        if (target.tagName === "IMG") {
          ghost = copyOf(target, "2147483643");
          if (ghost) return;
        }
        var width = target === video ? target.videoWidth : target.naturalWidth;
        var height = target === video ? target.videoHeight : target.naturalHeight;
        if (!(width > 0 && height > 0)) return;
        var scale = Math.min(1, 1600 / Math.max(width, height));
        var copy = doc.createElement("canvas");
        copy.width = Math.max(1, Math.round(width * scale));
        copy.height = Math.max(1, Math.round(height * scale));
        copy.getContext("2d").drawImage(target, 0, 0, copy.width, copy.height);
        var styles = {
          visibility: "visible", position: "fixed", top: offset() + "px", left: "0", width: "100%", height: "calc(100% - " + offset() + "px)",
          margin: "0", padding: "0", border: "0", display: "block", "object-fit": fit(), "object-position": "50% 50%",
          background: S.background, "pointer-events": "none", "z-index": "2147483643"
        };
        for (var name in styles) { if (Object.prototype.hasOwnProperty.call(styles, name)) copy.style.setProperty(name, styles[name], "important"); }
        (doc.body || doc.documentElement).appendChild(copy);
        ghost = copy;
      } catch (error) { dropGhost(); }
    };

    // ---- Les sauts : jamais sans données, un seul à la fois, le dernier gagne, confirmés par l'image ----
    var afterFirstFrame = function (done) {
      var token = ++firstToken;
      var over = false;
      var timer = null;
      var onTime = function () { if (video.currentTime > 0) fire(); };
      var stop = function () {
        over = true;
        clearTimeout(timer);
        try { video.removeEventListener("timeupdate", onTime); } catch (error) {}
      };
      var fire = function () {
        if (over || token !== firstToken) return;
        stop();
        done();
      };
      if (typeof video.requestVideoFrameCallback === "function") {
        try { video.requestVideoFrameCallback(function () { fire(); }); } catch (error) {}
      }
      video.addEventListener("timeupdate", onTime);
      timer = setTimeout(fire, S.primeFrameMs);
      return stop;
    };
    var waitFrame = function (done) {
      var token = ++frameToken;
      var over = false;
      var fire = function (time, exact) {
        if (over || token !== frameToken) return;
        over = true;
        clearTimeout(graceTimer);
        if (frameCall !== null && typeof video.cancelVideoFrameCallback === "function") {
          try { video.cancelVideoFrameCallback(frameCall); } catch (error) {}
        }
        frameCall = null;
        done(time, exact);
      };
      if (typeof video.requestVideoFrameCallback === "function") {
        try {
          frameCall = video.requestVideoFrameCallback(function (now, meta) {
            frameCall = null;
            fire(meta && finite(meta.mediaTime) ? meta.mediaTime : video.currentTime, true);
          });
        } catch (error) { frameCall = null; }
      }
      clearTimeout(graceTimer);
      graceTimer = setTimeout(function () { fire(video.currentTime, false); }, S.frameGraceMs);
    };
    var armGuard = function () {
      clearTimeout(guardTimer);
      guardTimer = setTimeout(onGuard, S.seekGuardMs);
    };
    var applySeek = function () {
      waitingData = false;
      try { video.currentTime = seekTarget; } catch (error) {}
    };
    var startSeek = function (value) {
      seekBusy = true;
      seekStuck = false;
      seekTarget = value;
      seekAttempts = 0;
      armGuard();
      // Pas de saut tant que l'image n'est pas chargée : il partirait vers un lecteur qui n'existe pas encore.
      if (video.readyState < 2) {
        waitingData = true;
        return;
      }
      applySeek();
    };
    var seekTo = function (value, fromPrime) {
      if (!video) return;
      var duration = video.duration;
      var wanted = Math.max(0, finite(duration) && duration > 0 ? Math.min(value, duration) : value);
      if (fromPrime) seekPrime = true;
      if (seekBusy) {
        seekQueued = wanted;
        return;
      }
      startSeek(wanted);
    };
    var resetSeek = function () {
      clearTimeout(guardTimer);
      clearTimeout(graceTimer);
      frameToken += 1;
      seekBusy = false;
      seekStuck = false;
      seekQueued = null;
      seekTarget = null;
      seekPrime = false;
      waitingData = false;
    };
    var finishPrime = function (time) {
      if (!seekPrime) return;
      seekPrime = false;
      primed = true;
      send("primed", { time: round(time) });
    };
    var confirmSeek = function (time, exact) {
      var wanted = seekTarget;
      seekBusy = false;
      seekStuck = false;
      clearTimeout(guardTimer);
      if (seekQueued !== null) {
        var next = seekQueued;
        seekQueued = null;
        send("frame", { time: round(time), target: wanted, exact: exact, queued: true });
        startSeek(next);
        return;
      }
      send("frame", { time: round(time), target: wanted, exact: exact, queued: false });
      finishPrime(time);
    };
    var onSeeked = function () {
      if (!seekBusy && !seekStuck) return sendTime(true);
      if (waitingData) return;
      clearTimeout(guardTimer);
      waitFrame(confirmSeek);
    };
    var onData = function () {
      if (seekBusy && waitingData && video.readyState >= 2) applySeek();
    };
    // Relance muette d'une image : lecture son coupé, pause à la première image, son rendu, puis « then ».
    var nudge = function (then) {
      var wasMuted = video.muted;
      nudging = true;
      setMuted(video, true);
      var over = false;
      var finish = function () {
        if (over) return;
        over = true;
        try { video.pause(); } catch (error) {}
        setMuted(video, wasMuted);
        nudging = false;
        then();
      };
      var stop = afterFirstFrame(finish);
      var result;
      try { result = startPlay(); } catch (error) { stop(); return finish(); }
      if (result && typeof result.then === "function") result.then(null, function (error) {
        if (error && error.name === "AbortError") return;
        stop();
        finish();
      });
    };
    var onGuard = function () {
      if (!seekBusy) return;
      if (seekAttempts === 0) {
        seekAttempts = 1;
        return nudge(function () {
          if (!seekBusy) return;
          armGuard();
          applySeek();
        });
      }
      seekBusy = false;
      seekStuck = true;
      send("error", "seek_stuck");
      if (seekQueued !== null) {
        var next = seekQueued;
        seekQueued = null;
        startSeek(next);
      }
    };
    var settle = function () {
      waitFrame(function (time, exact) { send("frame", { time: round(time), target: null, exact: exact, queued: false }); });
    };
    var sendTime = function (force) {
      var now = Date.now();
      if (!force && now - lastSent < S.timeEveryMs) return;
      if (!(finite(video.currentTime) && finite(video.duration) && video.duration > 0)) return;
      lastSent = now;
      send("time", { currentTime: video.currentTime, duration: video.duration });
    };

    // ---- Lecture : l'amorçage, puis seulement sur nos commandes ----
    var primeRefused = function (error) {
      if (error && error.name === "AbortError") return;
      if (!priming) return;
      if (cancelFirst) { cancelFirst(); cancelFirst = null; }
      priming = false;
      needTap = "prime";
      send("error", "prime_rejected");
    };
    var prime = function () {
      if (!video) return;
      priming = true;
      primed = false;
      needTap = null;
      wantPlay = false;
      soundWanted = false;
      setMuted(video, true);
      if (cancelFirst) cancelFirst();
      cancelFirst = afterFirstFrame(function () {
        cancelFirst = null;
        try { video.pause(); } catch (error) {}
        priming = false;
        seekTo(startAt, true);
      });
      var result;
      try { result = startPlay(); } catch (error) { return primeRefused(error); }
      if (result && typeof result.then === "function") result.then(null, primeRefused);
    };
    var refused = function (error, retried) {
      if (error && error.name === "AbortError") return;
      if (!wantPlay) return;
      // Lecture refusée : le son coupé, puis un second essai ; refusée encore : le toucher du membre la lancera.
      if (!retried && !video.muted) {
        soundWanted = false;
        setMuted(video, true);
        return attempt(true);
      }
      wantPlay = false;
      needTap = "play";
      send("error", "play_rejected");
    };
    var attempt = function (retried) {
      var result;
      try { result = startPlay(); } catch (error) { return refused(error, retried); }
      if (result && typeof result.then === "function") result.then(null, function (error) { refused(error, retried); });
    };
    var onTap = function (event) {
      try {
        event.preventDefault();
        event.stopPropagation();
      } catch (error) {}
      // Après un refus, le toucher du membre (dans la page) permet la lecture : l'amorçage ou la lecture, dans ce toucher.
      if (needTap === "prime") {
        needTap = null;
        return prime();
      }
      if (needTap === "play") {
        needTap = null;
        wantPlay = true;
        return attempt(true);
      }
      send("tap", null);
    };
    var onEvent = function (event) {
      try {
        if (event.target !== video) return;
        var type = event.type;
        if (type === "playing") { if (wantPlay) send("state", "playing"); }
        else if (type === "pause") {
          if (priming || nudging || navigating) return;
          send("state", "paused");
          if (!seekBusy) settle();
        } else if (type === "waiting") { if (wantPlay) send("state", "buffering"); }
        else if (type === "ended") {
          // La boucle de la balise n'a pas joué (la page l'a retirée) : la vidéo qui jouait repart de 0, avec le son.
          if (S.loop && wantPlay) {
            video.currentTime = 0;
            var again = startPlay();
            if (again && typeof again.then === "function") again.then(null, function () {});
            return;
          }
          wantPlay = false;
          send("state", "ended");
          sendTime(true);
        } else if (type === "volumechange") { if (!nudging) send("muted", Boolean(video.muted)); }
        else if (type === "timeupdate") { if (wantPlay) sendTime(false); }
        else if (type === "durationchange") sendTime(true);
        else if (type === "seeked") onSeeked();
        else if (type === "loadeddata" || type === "canplay") onData();
        else if (type === "error") send("error", "video_error");
      } catch (error) {}
    };
    var watch = function (element) {
      if (element.__igWatched) return;
      element.__igWatched = true;
      element.loop = S.loop === true;
      if (!S.loop) element.removeAttribute("loop");
      var events = ["playing", "pause", "waiting", "ended", "volumechange", "timeupdate", "durationchange", "seeked", "loadeddata", "canplay", "error"];
      for (var i = 0; i < events.length; i += 1) element.addEventListener(events[i], onEvent);
    };
    var checkLost = function () {
      try {
        if (navigating || !target) return;
        if (target.isConnected === false || !doc.documentElement.contains(target)) {
          // Une photo : Instagram a remplacé sa balise (image rechargée, carrousel redessiné). La nouvelle est
          // retrouvée et calée à sa place ; pas encore chargée, elle est attendue avant de renoncer.
          if (!video && lostChecks < S.lostChecks) {
            lostChecks += 1;
            var again = currentMedia();
            if (!again || again.tagName === "VIDEO") return;
            target = again;
            if (!placeChecked()) return;
            lostChecks = 0;
            sendRect();
            return;
          }
          clearInterval(lostTimer);
          send("error", "video_lost");
          return;
        }
        lostChecks = 0;
        keepPlaced();
      } catch (error) {}
    };
    var adopt = function (at) {
      if (adopted) return;
      var element = video || currentMedia();
      // Rien de prêt (une photo pas encore chargée : elle vient d'un autre hôte) : l'adoption est retentée à chaque
      // recherche (changement de la page, toutes les 300 ms) et au chargement d'une image ; l'app a sa minuterie.
      if (!element) {
        adoptPending = true;
        adoptAt = at;
        return;
      }
      adoptPending = false;
      if (element.tagName === "VIDEO" && element !== video) return;
      startAt = finite(at) && at >= 0 ? at : 0;
      if (!layout(element)) return;
      adopted = true;
      if (video) watch(video);
      lostTimer = setInterval(checkLost, 500);
      send("adopted", { paused: true, currentTime: video && finite(video.currentTime) && video.currentTime >= 0 ? video.currentTime : 0 });
      send("item", { index: itemIndex, media: video ? "video" : "photo" });
      send("muted", video ? Boolean(video.muted) : true);
      sendAuthor();
      sendRect();
      if (video) prime();
      else {
        primed = true;
        setTimeout(warmUp, S.warmAfterMs);
        // Build 11 : toujours redessinée après l'adoption (et après l'étirement du cadre qui la suit).
        scheduleRepaint();
      }
    };

    // ---- Carrousel : les flèches d'Instagram, trouvées par leur position, pressées par le script ----
    var arrow = function (direction, box) {
      var list = doc.querySelectorAll ? doc.querySelectorAll("button,[role=button]") : [];
      var width = box.right - box.left;
      var height = box.bottom - box.top;
      var best = null;
      var bestDistance = Infinity;
      for (var i = 0; i < list.length; i += 1) {
        var element = list[i];
        if (element.disabled || element.getAttribute("aria-disabled") === "true") continue;
        var rect = element.getBoundingClientRect();
        if (rect.width < 8 || rect.height < 8 || rect.width > 96 || rect.height > 96) continue;
        var middle = rect.top + rect.height / 2;
        if (middle < box.top + height * 0.2 || middle > box.bottom - height * 0.2) continue;
        var center = rect.left + rect.width / 2;
        var distance = direction > 0 ? box.right - center : center - box.left;
        if (distance < 0 || distance > width * 0.3) continue;
        if (distance < bestDistance) { best = element; bestDistance = distance; }
      }
      return best;
    };
    var arrive = function () {
      var element = currentMedia();
      if (!element) {
        navigating = false;
        dropCopies();
        return send("error", "item_lost");
      }
      target = element;
      video = element.tagName === "VIDEO" ? element : null;
      if (video) { arm(video); watch(video); }
      if (!placeChecked()) {
        navigating = false;
        dropCopies();
        return send("error", "item_lost");
      }
      navigating = false;
      // Le nouvel élément est calé par-dessus les copies : elles partent un instant plus tard (son premier dessin). Un
      // seul minuteur : un changement qui part entre-temps garde ses propres copies.
      clearTimeout(copiesTimer);
      copiesTimer = setTimeout(dropCopies, S.ghostMs);
      primed = !video;
      startAt = 0;
      // Déjà annoncée par sa copie, et une autre photo attend : l'app suit déjà celle-là, rien à redire.
      var already = announced === itemIndex && !video;
      announced = null;
      if (!(already && queued !== null)) send("item", { index: itemIndex, media: video ? "video" : "photo" });
      if (video && finite(video.duration) && video.duration > 0 && video.videoWidth > 0) send("found", { duration: video.duration, width: video.videoWidth, height: video.videoHeight });
      sendRect();
      if (video) prime();
      // Une autre photo demandée pendant ce changement : elle part maintenant (la dernière demandée gagne). Sinon, le
      // parcours en coulisse, s'il n'a pas encore pu avoir lieu.
      if (queued !== null) {
        var next = queued;
        queued = null;
        if (next !== itemIndex) setTimeout(function () { go(next); }, 0);
      } else if (!warmed && !video) setTimeout(warmUp, S.warmAfterMs);
    };
    // Build 10 (retour du fondateur du 13 décembre 2026 : « je veux que ce soit instantané ») : la liste des cases du
    // carrousel (une par élément de la publication, dans l'ordre). La photo demandée y est retrouvée par sa place ;
    // Instagram charge d'avance la voisine : sa copie est montrée dès le toucher, pendant que son carrousel suit en
    // coulisse (les flèches pressées d'un coup : il les suit, mesuré sur la vraie carte). Sans cette liste : la marche
    // flèche par flèche d'avant.
    // Build 10 (enregistrement d'écran du fondateur du 13 décembre 2026 : la deuxième photo d'une publication de DEUX
    // photos ne s'affichait pas) : un conteneur intérieur d'Instagram (la photo et un calque par-dessus) a lui aussi deux
    // enfants ; la liste du carrousel est celle dont les cases sont POSÉES CÔTE À CÔTE, d'une largeur chacune.
    var sideBySide = function (parent) {
      var kids = parent.children;
      var lastLeft = null;
      for (var i = 0; i < kids.length; i += 1) {
        var rect = kids[i].getBoundingClientRect();
        if (!(rect.width > 0)) return false;
        if (lastLeft !== null && rect.left - lastLeft < rect.width * 0.5) return false;
        lastLeft = rect.left;
      }
      return true;
    };
    var slideList = function (element) {
      var count = flags && flags.playable === true ? flags.items : 0;
      if (!(count >= 2) || !element) return null;
      for (var node = element, depth = 0; node && node.parentElement && depth < 14; node = node.parentElement, depth += 1) {
        if (node.parentElement.children.length === count && sideBySide(node.parentElement)) return node.parentElement;
      }
      return null;
    };
    var slideOf = function (list, element) {
      for (var node = element; node && node.parentElement; node = node.parentElement) {
        if (node.parentElement !== list) continue;
        for (var i = 0; i < list.children.length; i += 1) { if (list.children[i] === node) return i; }
        return -1;
      }
      return -1;
    };
    var mediaOf = function (slide) {
      if (!slide) return null;
      if (slide.tagName === "IMG" || slide.tagName === "VIDEO") return slide;
      if (typeof slide.getElementsByTagName !== "function") return null;
      var movie = slide.getElementsByTagName("video")[0];
      if (movie) return movie;
      return slide.getElementsByTagName("img")[0] || null;
    };
    var shownSlide = function (list) {
      var best = -1;
      var bestWidth = 0;
      for (var i = 0; i < list.children.length; i += 1) {
        var rect = list.children[i].getBoundingClientRect();
        var width = Math.min(rect.left + rect.width, window.innerWidth) - Math.max(rect.left, 0);
        if (width > bestWidth) { best = i; bestWidth = width; }
      }
      return best;
    };
    // La copie de la photo demandée est à l'écran : l'app l'apprend tout de suite (« item »), sans attendre la fin du
    // glissement d'Instagram ; l'élément lui-même la remplace à l'arrivée (même image, même place).
    var showPreview = function (element, index) {
      if ((preview && announced === index) || !element || element.tagName !== "IMG") return false;
      var copy = copyOf(element, "2147483645");
      if (!copy) return false;
      // La nouvelle copie par-dessus ; les précédentes ne partent qu'une fois elle dessinée : jamais de trou, jamais la
      // photo d'avant entre deux photos.
      preview = copy;
      layers.push(copy);
      whenPainted(copy, function () {
        var at = layers.indexOf(copy);
        if (at <= 0) return;
        var older = layers.splice(0, at);
        for (var i = 0; i < older.length; i += 1) {
          try { if (older[i].parentNode) older[i].parentNode.removeChild(older[i]); } catch (error) {}
        }
      });
      announced = index;
      send("item", { index: index, media: "photo" });
      sendRect(copy);
      return true;
    };
    // Build 10 (retour du fondateur du 13 décembre 2026 : « quand je défile vite, je ne vois pas les images qui
    // défilent ») : une photo demandée pendant un changement est MONTRÉE tout de suite par sa copie (toutes les photos
    // sont chargées après le parcours en coulisse) ; le carrousel d'Instagram ne rejoint que la dernière demandée.
    var peek = function (index) {
      if (!navList) return false;
      var media = mediaOf(navList.children[index]);
      return media && loaded(media) ? showPreview(media, index) : false;
    };
    // Les flèches d'Instagram, pressées d'un coup, de la case de départ vers la case voulue.
    var pressTowards = function (list, from, to) {
      heading = from;
      try {
        // La bande des flèches : celle du carrousel lui-même (une photo éloignée n'est pas dans la page).
        var rect = list.getBoundingClientRect();
        var box = { top: rect.top, bottom: rect.bottom, left: 0, right: window.innerWidth };
        var direction = to > from ? 1 : -1;
        for (var k = 0; k < Math.abs(to - from); k += 1) {
          var button = arrow(direction, box);
          if (!button) break;
          press(button);
          heading += direction;
        }
      } catch (error) {}
    };
    // Toucher simulé : un clic programmé sur une flèche d'Instagram.
    var press = function (button) {
      try { button.click(); } catch (error) {}
    };
    var goByList = function (list, index) {
      var from = slideOf(list, target);
      if (from < 0 || from !== itemIndex) return false;
      navList = list;
      goal = index;
      showPreview(mediaOf(list.children[index]), index);
      // La flèche d'Instagram, pressée autant de fois qu'il faut, d'un coup.
      pressTowards(list, from, index);
      settleAt(list);
      return true;
    };
    // Le carrousel d'Instagram glisse vers la case demandée : la copie de sa photo est montrée dès qu'elle est chargée ;
    // l'arrivée, quand plus rien ne bouge (≈ 0,2 s par case traversée) et que la photo est chargée (itemWaitMs au plus).
    var settleAt = function (list, limit) {
      var most = limit || S.itemWaitMs;
      var mine = nav;
      var waited = 0;
      var lastLeft = null;
      var aimed = goal;
      settling = true;
      var poll = function () {
        try {
          // Un autre changement a pris la suite : cette attente s'arrête.
          if (mine !== nav) return;
          var want = goal;
          // Une autre photo demandée entre-temps (le doigt glisse) : l'attente repart pour elle.
          if (want !== aimed) {
            aimed = want;
            waited = 0;
            lastLeft = null;
            most = S.itemWaitMs;
          }
          waited += S.itemPollMs;
          var media = mediaOf(list.children[want]);
          if (media && loaded(media)) showPreview(media, want);
          var at = shownSlide(list);
          var settledAt = mediaOf(list.children[at]);
          var left = settledAt ? settledAt.getBoundingClientRect().left : null;
          var still = left !== null && lastLeft !== null && Math.abs(left - lastLeft) < 0.5;
          lastLeft = left;
          if (!still && waited < most) return setTimeout(poll, S.itemPollMs);
          if (at === want && !loaded(settledAt) && waited < most) return setTimeout(poll, S.itemPollMs);
          // Arrêté ailleurs (flèche absente) : on suit ce que montre Instagram.
          settling = false;
          goal = null;
          if (at >= 0) itemIndex = at;
          if (preview && at !== want) dropPreview();
          arrive();
        } catch (error) {
          settling = false;
          goal = null;
          arrive();
        }
      };
      setTimeout(poll, S.itemPollMs);
    };
    // Le parcours en coulisse (S.warmUp) : une seule fois, seulement une publication de photos, la première montrée.
    var warmed = false;
    var warmUp = function () {
      try {
        if (warmed || !S.warmUp || !adopted || navigating || video || !target) return;
        if (!flags || flags.playable !== true || flags.items < 3 || flags.itemKinds.indexOf("video") >= 0) return;
        var list = slideList(target);
        var origin = list ? slideOf(list, target) : -1;
        if (origin < 0 || origin !== itemIndex) return;
        warmed = true;
        navigating = true;
        nav += 1;
        var mine = nav;
        navList = list;
        clearTimeout(copiesTimer);
        // La copie de la photo montrée d'abord, dessinée ; alors seulement la photo elle-même retourne au carrousel, qui
        // avance seul : jusqu'à la première photo, puis jusqu'à la dernière, puis retour. Pas de copie : pas de parcours.
        raiseGhost();
        if (!ghost) {
          navigating = false;
          return;
        }
        whenPainted(ghost, function () {
          if (mine !== nav) return;
          walk(list, origin);
        });
      } catch (error) {
        // Rien n'a encore quitté sa place : le parcours n'a pas lieu.
        if (navigating && styled.length > 0) navigating = false;
      }
    };
    var walk = function (list, origin) {
      try {
        undo("media");
        dropPreview();
        var rect = target.getBoundingClientRect();
        var box = { top: rect.top, bottom: rect.bottom, left: 0, right: window.innerWidth };
        var last = flags.items - 1;
        var pos = origin;
        var towards = origin > 0 ? -1 : 1;
        // Fin du parcours, ou une photo demandée par le membre entre-temps (elle passe tout de suite, depuis la case où
        // en est le carrousel) : les flèches qu'il faut, d'un coup, puis l'arrivée comme pour tout changement.
        var finish = function () {
          var asked = queued !== null;
          goal = asked ? queued : origin;
          queued = null;
          pressTowards(list, pos, goal);
          settleAt(list, asked ? S.itemWaitMs : S.warmBackMs);
        };
        var step = function () {
          try {
            if (queued !== null) return finish();
            if (towards < 0 && pos <= 0) towards = 1;
            if (towards > 0 && pos >= last) return finish();
            var button = arrow(towards, box);
            if (!button) return finish();
            press(button);
            pos += towards;
            setTimeout(step, S.warmStepMs);
          } catch (error) { finish(); }
        };
        step();
      } catch (error) {
        // La photo est peut-être déjà rendue au carrousel : elle est recalée, comme à toute arrivée.
        arrive();
      }
    };
    var go = function (index) {
      if (!target || !finite(index) || index !== Math.floor(index) || index < 0 || index >= S.maxItems) return;
      if (flags && flags.playable === true && index >= flags.items) return;
      // Un changement en cours : la photo demandée est montrée tout de suite par sa copie si elle est chargée, et le
      // carrousel la rejoindra (la dernière demandée gagne).
      if (navigating) {
        // Le carrousel d'Instagram est envoyé vers elle tout de suite : il remet sa photo dans la page (déjà chargée), et
        // sa copie s'affiche dès la vérification suivante. Pendant un pas du parcours en coulisse : au pas suivant.
        if (settling && navList) {
          goal = index;
          pressTowards(navList, heading, index);
          peek(index);
        } else queued = index;
        return;
      }
      if (index === itemIndex) return send("item", { index: itemIndex, media: video ? "video" : "photo" });
      navigating = true;
      nav += 1;
      clearTimeout(copiesTimer);
      wantPlay = false;
      priming = false;
      if (cancelFirst) { cancelFirst(); cancelFirst = null; }
      resetSeek();
      if (video) { try { video.pause(); } catch (error) {} }
      // Le carrousel retrouve sa géométrie (l'élément montré revient à sa place), sous la page toujours cachée ; sa copie
      // reste à l'écran jusqu'à l'élément suivant.
      raiseGhost();
      undo("media");
      dropPreview();
      announced = null;
      var list = slideList(target);
      if (list && goByList(list, index)) return;
      var direction = index > itemIndex ? 1 : -1;
      var step = function () {
        var before = shownAny() || target;
        var rect = before.getBoundingClientRect();
        var button = arrow(direction, { top: rect.top, bottom: rect.bottom, left: 0, right: window.innerWidth });
        if (!button) return arrive();
        press(button);
        var waited = 0;
        var lastLeft = null;
        var poll = function () {
          try {
            waited += S.itemPollMs;
            var now = shownAny();
            if (!now || now === before) {
              // Rien n'a encore changé : le glissement commence (≈ 0,07 s pour que l'élément suivant soit le plus
              // visible) ; au bout de settleMs, la flèche n'a rien fait (dernier élément) : on en reste là.
              if (waited < S.settleMs) return setTimeout(poll, S.itemPollMs);
              return arrive();
            }
            // Le carrousel avance : on attend la fin de son glissement (la photo ne bouge plus d'une vérification à
            // l'autre), settleMs au plus.
            var left = now.getBoundingClientRect().left;
            var still = lastLeft !== null && Math.abs(left - lastLeft) < 0.5;
            lastLeft = left;
            if (!still && waited < S.settleMs) return setTimeout(poll, S.itemPollMs);
            // L'élément d'arrivée attend son image (la copie de l'ancien reste à l'écran) ; un élément traversé en
            // chemin n'a pas besoin de la sienne.
            var last = itemIndex + direction === index;
            if (last && !loaded(now) && waited < S.itemWaitMs) return setTimeout(poll, S.itemPollMs);
            itemIndex += direction;
            if (itemIndex !== index) step();
            else arrive();
          } catch (error) { arrive(); }
        };
        setTimeout(poll, S.itemPollMs);
      };
      step();
    };

    // ---- Build 11 : la photo adoptée, toujours redessinée ----
    // La première photo d'une publication mêlée restait vide tant qu'on n'allait pas à un autre élément pour revenir
    // (croquis 20 validé par le fondateur le 15 décembre 2026) : sur l'iPhone, une photo calée puis étirée avec le cadre
    // (la page hôte l'étire dès l'adoption) peut ne pas être redessinée. Le parcours en coulisse la redessinait pour une
    // publication de photos ; il n'a jamais lieu pour une publication mêlée (ni pour une ou deux photos). Une fois son
    // image décodée : le même aller-retour qu'un changement d'élément, sans toucher au carrousel — sa copie posée et
    // dessinée, la photo rendue à sa place le temps d'une image peinte, puis recalée par-dessus ; la copie part ensuite.
    // Rien n'est annoncé à l'app (l'élément n'a pas changé) ; rien n'est lu de la photo, rien n'est chargé (la copie est
    // la même balise, déjà chargée). Un changement d'élément demandé pendant ce temps part juste après.
    var repaintTimer = null;
    var scheduleRepaint = function () {
      clearTimeout(repaintTimer);
      repaintTimer = setTimeout(repaint, S.repaintAfterMs);
    };
    // Deux images peintes (ou, au plus tard, 100 ms) : la page a été dessinée une fois dans l'état intermédiaire.
    var afterPaint = function (then) {
      var done = false;
      var once = function () {
        if (done) return;
        done = true;
        then();
      };
      try {
        if (typeof window.requestAnimationFrame === "function") window.requestAnimationFrame(function () { window.requestAnimationFrame(once); });
      } catch (error) {}
      setTimeout(once, 100);
    };
    var repaint = function () {
      try {
        var element = target;
        if (!adopted || navigating || video || !element || element.tagName !== "IMG" || !loaded(element) || element.isConnected === false) return;
        whenPainted(element, function () {
          try {
            if (!adopted || navigating || video || element !== target || element.isConnected === false) return;
            navigating = true;
            clearTimeout(copiesTimer);
            raiseGhost();
            if (!ghost) return repainted(element);
            whenPainted(ghost, function () {
              try { undo("media"); } catch (error) {}
              afterPaint(function () { repainted(element); });
            });
          } catch (error) {
            if (navigating) repainted(element);
          }
        });
      } catch (error) {}
    };
    var repainted = function (element) {
      try {
        // La même photo ; si Instagram a remplacé sa balise entre-temps, celle qui est montrée (chargée).
        var now = element.isConnected === false ? currentMedia() : null;
        target = now && now.tagName === "IMG" ? now : element;
        navigating = false;
        // Recalée par-dessus sa copie, qui part un instant plus tard. Sinon (rien de prévu) : la copie reste à l'écran,
        // et le recalage de la demi-seconde réessaie.
        if (placeChecked()) {
          clearTimeout(copiesTimer);
          copiesTimer = setTimeout(dropCopies, S.ghostMs);
          sendRect();
        }
        if (queued !== null) {
          var next = queued;
          queued = null;
          setTimeout(function () { go(next); }, 0);
        } else if (!warmed) setTimeout(warmUp, S.warmAfterMs);
      } catch (error) {
        navigating = false;
      }
    };

    // ---- Commandes de notre page hôte (et d'elle seule) ----
    window.addEventListener("message", function (event) {
      try {
        if (event.source !== host || event.origin !== HOST) return;
        var data = event.data;
        if (!data || typeof data !== "object" || data[MARK] !== 1) return;
        var type = data.type;
        if (type === "adopt") return adopt(data.value);
        if (!adopted) return;
        if (type === "item") return go(data.value);
        if (!video || navigating) return;
        if (type === "play") {
          if (!primed) return;
          wantPlay = true;
          needTap = null;
          attempt(false);
        } else if (type === "pause") {
          wantPlay = false;
          video.pause();
        } else if (type === "seek") {
          if (!finite(data.value)) return;
          // Pendant l'amorçage, l'instant demandé devient celui de l'amorçage.
          if (!primed) startAt = Math.max(0, data.value);
          else seekTo(data.value, false);
        } else if (type === "mute") {
          soundWanted = false;
          setMuted(video, true);
        } else if (type === "unmute") {
          soundWanted = true;
          setMuted(video, false);
        }
      } catch (error) {}
    });
    window.addEventListener("resize", relayout);

    send("hello", { v: 2 });
    look();
    if (window.MutationObserver) {
      // Au tout début de la page, l'élément racine peut ne pas encore exister : on observe le document lui-même.
      var observer = new window.MutationObserver(scheduleLook);
      observer.observe(doc, { childList: true, subtree: true });
      // Build 10 : un style récrit par Instagram (le décalage de son carrousel) → l'élément montré est recalé.
      var keeper = new window.MutationObserver(scheduleKeep);
      keeper.observe(doc, { attributes: true, attributeFilter: ["style", "class"], subtree: true });
    }
    // Une image chargée ne change pas la page : la recherche est relancée (une photo attendue pour l'adoption).
    doc.addEventListener("load", function (event) {
      try {
        if (!event || !event.target || event.target.tagName !== "IMG") return;
        scheduleLook();
        // La photo montrée dont la balise a été remplacée : recalée dès que la nouvelle est chargée.
        if (adopted && !video) checkLost();
      } catch (error) {}
    }, true);
    watcher = setInterval(function () {
      tries += 1;
      look();
      if (tries >= S.lookTries) clearInterval(watcher);
    }, S.lookEveryMs);
    if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", function () { sendFlags(false); });
    else sendFlags(false);
    if (doc.readyState === "complete") onLoaded();
    else window.addEventListener("load", onLoaded);
  } catch (error) {}
})();`;

/** Le script à injecter dans la carte d'Instagram, avec l'origine de notre page hôte (seul destinataire de ses
 * messages et seul expéditeur admis de ses commandes) ; null si l'origine est illisible : pas de script, la carte
 * d'Instagram telle quelle. */
export function instagramPilotScript(origin: string | null): string | null {
  if (!origin || !isHostOrigin(origin)) return null;
  return SCRIPT.replace("__HOST_ORIGIN__", JSON.stringify(origin)).replace("__SETTINGS__", JSON.stringify(IG_PILOT_SETTINGS));
}
