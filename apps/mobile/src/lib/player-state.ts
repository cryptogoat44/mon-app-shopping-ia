// Lecteur intégré (mission « liens vidéo ») : messages de la page hôte,
// commandes du lecteur TikTok, accord préalable, taille du lecteur. Logique
// pure, testée. Imports relatifs : fichier testé par vitest.
import { normalizeVideoLink } from "@monapp/shared-types";
import type { FrameSample } from "./frame-sample";
import { parseIgPilotMessage, type IgPilotMessage } from "./instagram-frame-script";
import { HOST_MESSAGE_SOURCE } from "./player-host-page";
import { PLAYER_PLATFORM_LIST, type PlayerPlatform } from "./player-link";

export const PLAYER_TIMINGS = {
  /** Sans nouvelles du lecteur : écran de secours. */
  noAnswerMs: 12_000,
  /** Amorçage (vidéo en pause à l'ouverture, lot 4b) : au plus 4 s après le chargement de la page (son premier message), le voile se lève quoi qu'il arrive. */
  primeMs: 4_000,
  /** Amorçage : page qui ne dit jamais rien — le voile se lève quand même, avant l'écran de secours des 12 s. */
  primeBackstopMs: 10_000,
  /** Amorçage : après « pause », l'état « en pause » du lecteur ou ce délai, puis « seekTo 0 ». */
  primePauseMs: 400,
  /** Amorçage : après « seekTo 0 », un temps proche de 0 ou ce délai, puis le voile se lève. */
  primeSeekMs: 600,
  /** « Spotter ce moment » : sans image après ce délai, « Encore un instant… » (et la sortie par l'image de l'écran). */
  momentSlowMs: 10_000,
  /** Instagram (lot 4c) : pas de vidéo trouvée (« found ») 6 s après le chargement de son cadre → carte figée. */
  igFoundMs: 6_000,
  /** Instagram : pas de réponse « adopted » 1,5 s après « adopt » → carte figée (rechargée sans script). */
  igAdoptMs: 1_500,
} as const;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const isFiniteNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

// ---- Messages de la page hôte : catalogue fermé ----

/** États du lecteur TikTok (onStateChange) : -1 init, 0 fin, 1 lecture, 2 pause, 3 chargement. */
export type PlayerState = "init" | "ended" | "playing" | "paused" | "buffering";
const TIKTOK_STATES: Record<string, PlayerState> = { "-1": "init", "0": "ended", "1": "playing", "2": "paused", "3": "buffering" };

export type HostMessage =
  | { kind: "ready" }
  | { kind: "state"; state: PlayerState }
  | { kind: "time"; currentTime: number; duration: number }
  | { kind: "muted"; muted: boolean }
  /** onPlayerError : 1001 vidéo invalide, 2001 serveurs TikTok, 3001 lecture, 3002 lecture automatique refusée. */
  | { kind: "error"; code: number; errorType: string | null }
  /** Build 9 : onImageChange, la photo montrée d'une publication de photos TikTok (index entier ≥ 0). */
  | { kind: "image"; index: number }
  /** Code d'intégration Instagram chargé. */
  | { kind: "embedReady" }
  /** Hauteur du code d'intégration, en points. */
  | { kind: "size"; height: number }
  /** Instagram (lot 4c) : le script a trouvé la vidéo (durée, taille en pixels). */
  | { kind: "igFound"; duration: number; width: number; height: number }
  /** Instagram : la vidéo est seule à l'écran, en pause, pilotée par nos commandes. */
  | { kind: "igAdopted"; currentTime: number }
  /** Instagram : toucher sur la vidéo (bouclier du script) = lecture/pause. */
  | { kind: "igTap" }
  /** Instagram : le nom du compte lu dans l'en-tête de la page (reste sur le téléphone). */
  | { kind: "author"; handle: string }
  /** Instagram : lecture refusée deux fois (avec puis sans le son), ou vidéo retirée de la page ; retours du
   * build 5 : « no_video », page d'Instagram chargée sans aucune balise vidéo (lecture réservée à son application). */
  | { kind: "igError"; code: "play_rejected" | "video_lost" | "no_video" }
  /** Instagram, build 9 (script de lib/instagram-frame-script.ts) : oui/non de la page, rectangle de la vidéo,
   * amorçage fini, image confirmée, élément du carrousel, autres erreurs. */
  | IgPilotMessage
  /** Événement non prévu (onVolumeChange…) : journalisé en développement. */
  | { kind: "other"; type: string; origin: string };

/** Instagram : durée admise (secondes, 0 exclu) ; au-delà, la carte figée. */
export const IG_MAX_DURATION = 600;
/** Instagram : largeur et hauteur de la vidéo (pixels entiers). */
const IG_MAX_SIDE = 8_000;
/** Nom d'un compte Instagram (même forme que handleInEmbed, serveur). */
const IG_HANDLE = /^[A-Za-z0-9._]{1,30}$/;
const IG_STATES: Record<string, PlayerState> = { playing: "playing", paused: "paused", buffering: "buffering", ended: "ended" };
const isIgSide = (value: unknown): value is number => isFiniteNumber(value) && Number.isInteger(value) && value >= 1 && value <= IG_MAX_SIDE;
const isIgDuration = (value: unknown): value is number => isFiniteNumber(value) && value > 0 && value <= IG_MAX_DURATION;
const isIgTime = (value: unknown): value is number => isFiniteNumber(value) && value >= 0;

/** Messages du script injecté dans le cadre d'Instagram, relayés par la page hôte (`kind: "ig"`) : liste
 * fermée, nombres finis seulement ; tout autre message → null. « hello » : seulement journalisé. Build 9 : les
 * messages propres au nouveau script sont lus par parseIgPilotMessage (lib/instagram-frame-script.ts). */
function parseInstagramMessage(type: unknown, value: unknown): HostMessage | null {
  switch (type) {
    case "hello":
      return { kind: "other", type: "ig:hello", origin: "" };
    case "found":
      return isRecord(value) && isIgDuration(value.duration) && isIgSide(value.width) && isIgSide(value.height)
        ? { kind: "igFound", duration: value.duration, width: value.width, height: value.height }
        : null;
    case "adopted":
      return isRecord(value) && isIgTime(value.currentTime) ? { kind: "igAdopted", currentTime: value.currentTime } : null;
    case "state": {
      const state = typeof value === "string" ? IG_STATES[value] : undefined;
      return state ? { kind: "state", state } : null;
    }
    case "time":
      return isRecord(value) && isIgTime(value.currentTime) && isIgDuration(value.duration) ? { kind: "time", currentTime: value.currentTime, duration: value.duration } : null;
    case "muted":
      return typeof value === "boolean" ? { kind: "muted", muted: value } : null;
    case "tap":
      return { kind: "igTap" };
    case "author":
      return typeof value === "string" && IG_HANDLE.test(value) ? { kind: "author", handle: value } : null;
    case "error":
      return value === "play_rejected" || value === "video_lost" || value === "no_video" ? { kind: "igError", code: value } : parseIgPilotMessage(type, value);
    default:
      return parseIgPilotMessage(type, value);
  }
}

export function parseHostMessage(raw: string): HostMessage | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(data) || data.source !== HOST_MESSAGE_SOURCE) return null;
  if (data.kind === "embed") {
    if (data.type === "embedReady") return { kind: "embedReady" };
    return data.type === "size" && isFiniteNumber(data.value) && data.value > 0 ? { kind: "size", height: Math.min(data.value, 5_000) } : null;
  }
  if (data.kind === "ig") return parseInstagramMessage(data.type, data.value);
  if (data.kind !== "tiktok" || typeof data.type !== "string") return null;
  const value = data.value;
  switch (data.type) {
    case "onPlayerReady":
      return { kind: "ready" };
    case "onStateChange": {
      const state = isFiniteNumber(value) ? TIKTOK_STATES[String(value)] : undefined;
      return state ? { kind: "state", state } : null;
    }
    case "onCurrentTime":
      return isRecord(value) && isFiniteNumber(value.currentTime) && isFiniteNumber(value.duration) && value.currentTime >= 0
        ? { kind: "time", currentTime: value.currentTime, duration: value.duration }
        : null;
    case "onMute":
      return typeof value === "boolean" ? { kind: "muted", muted: value } : null;
    case "onPlayerError":
      return isRecord(value) && isFiniteNumber(value.errorCode)
        ? { kind: "error", code: value.errorCode, errorType: typeof value.errorType === "string" ? value.errorType.slice(0, 60) : null }
        : null;
    // Build 9 : un entier ≥ 0 seulement (1,5, −1 ou "3" sont écartés).
    case "onImageChange":
      return isFiniteNumber(value) && Number.isInteger(value) && value >= 0 ? { kind: "image", index: value } : null;
    default:
      return { kind: "other", type: data.type.slice(0, 40), origin: typeof data.origin === "string" ? data.origin.slice(0, 80) : "" };
  }
}

/** Lecture constatée : le seul signal qui dit que la vidéo joue vraiment (un
 * premier message quelconque ne suffit pas, il peut venir de l'écran
 * d'erreur du lecteur). */
export function isPlaybackSignal(message: HostMessage): boolean {
  return (message.kind === "state" && message.state === "playing") || message.kind === "time";
}

/** Le lecteur a répondu (retours du build 2) : prêt, état, temps, son, code
 * Instagram chargé, ou lecture automatique refusée (3002 : il attend un
 * toucher). Il n'est alors plus remplacé au bout de 12 s. Toute autre erreur,
 * un message non prévu, ou la taille Instagram (envoyée par la page d'accueil
 * avant même que le code d'Instagram soit chargé) : non. */
export function isPlayerAnswer(message: HostMessage): boolean {
  if (message.kind === "error") return tiktokErrorAction(message.code) === "tap_to_play";
  // Build 9 : onImageChange (lu depuis ce lot) compte comme avant, quand il n'était qu'un message non prévu : le
  // lecteur du build 6 ne change pas.
  return message.kind !== "other" && message.kind !== "size" && message.kind !== "image";
}

/** Moment de la vidéo envoyé avec un spot : secondes entières, arrondies vers le bas ; null s'il n'est pas connu. */
export function momentSeconds(currentTime: number | null): number | null {
  return currentTime !== null && Number.isFinite(currentTime) && currentTime >= 0 ? Math.floor(currentTime) : null;
}

// ---- Image noire ou blanche (retours du build 2) ----
// Un CONTRÔLE de l'instantané de « Spotter ce moment », pas une autre méthode
// de capture : une image vide est refusée (snapshot_failed) au lieu d'être
// envoyée. Repris tel quel du contrôle retiré au commit 93ba4d1 (il a déjà
// tourné dans l'app), sur une petite copie de 96 px lue dans l'app.

export interface FrameRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Zone examinée (fractions de l'image) : presque toute l'image, sans le
 * bord droit (colonne de boutons de TikTok) ni le haut et le bas (en-tête de
 * l'auteur, commandes). */
export const BLANK_ZONE: FrameRect = { left: 0.06, top: 0.15, right: 0.8, bottom: 0.85 };
/** Retiré de la zone : le bouton lecture central, dessiné en pause. */
export const BLANK_HOLE: FrameRect = { left: 0.4, top: 0.42, right: 0.6, bottom: 0.58 };

/** Les signatures d'échec connues : image noire (99ᵉ centile ≤ 24/255), rectangle blanc (1ᵉʳ centile ≥ 245, WebKit
 * 161450), et — build 10, enregistrement d'écran du fondateur du 13 décembre 2026 (le cadre devenait sombre à chaque
 * pause d'une vidéo Instagram) — le FOND SOMBRE DU LECTEUR seul (#1E1C1A, luminance ≈ 28 : tous les points entre 16
 * et 40) : la prise de la page ne contient jamais la vidéo, et ce fond, qui a remplacé le blanc de la carte, passait le
 * contrôle « noire ». Un mur uni ou un fond de studio sombre avec une personne restent des images. */
export const BLANK_LIMITS = { blackP99Max: 24, whiteP1Min: 245, backdropP1Min: 16, backdropP99Max: 40 } as const;

const inside = (x: number, y: number, rect: FrameRect) => x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom;

export function isBlankFrame(sample: FrameSample): boolean {
  if (sample.width < 3 || sample.height < 3) return true;
  const histogram = new Array<number>(256).fill(0);
  let count = 0;
  for (let y = 0; y < sample.height; y += 1) {
    const fy = (y + 0.5) / sample.height;
    for (let x = 0; x < sample.width; x += 1) {
      const fx = (x + 0.5) / sample.width;
      if (!inside(fx, fy, BLANK_ZONE) || inside(fx, fy, BLANK_HOLE)) continue;
      histogram[sample.gray[y * sample.width + x] ?? 0]! += 1;
      count += 1;
    }
  }
  if (count === 0) return true;
  const percentile = (fraction: number) => {
    const target = Math.max(1, Math.ceil(fraction * count));
    let seen = 0;
    for (let value = 0; value < 256; value += 1) {
      seen += histogram[value]!;
      if (seen >= target) return value;
    }
    return 255;
  };
  const low = percentile(0.01);
  const high = percentile(0.99);
  if (high <= BLANK_LIMITS.blackP99Max || low >= BLANK_LIMITS.whiteP1Min) return true;
  return low >= BLANK_LIMITS.backdropP1Min && high <= BLANK_LIMITS.backdropP99Max;
}

/** La luminance moyenne (0-255) de la zone jugée (la vidéo, sans la colonne de boutons, l'en-tête, le bas ni le bouton
 * central) ; null : rien à juger. */
export function frameLuma(sample: FrameSample): number | null {
  let sum = 0;
  let count = 0;
  for (let y = 0; y < sample.height; y += 1) {
    const fy = (y + 0.5) / sample.height;
    for (let x = 0; x < sample.width; x += 1) {
      const fx = (x + 0.5) / sample.width;
      if (!inside(fx, fy, BLANK_ZONE) || inside(fx, fy, BLANK_HOLE)) continue;
      sum += sample.gray[y * sample.width + x] ?? 0;
      count += 1;
    }
  }
  return count === 0 ? null : sum / count;
}

/** Build 10 : le redessin de la page de TikTok en pause porte-t-il ses vidéos suggérées ? TikTok assombrit alors toute
 * la vidéo (mesures du 12 décembre 2026 sur l'iPhone : luminosité × 0,29 à 0,40 ; sans elles : × 0,99 à 1,00). Le
 * témoin est l'image de l'ÉCRAN, prise au même moment et toujours sans elles. Vrai aussi quand on ne peut pas juger
 * (image très sombre, zone vide) : le doute écarte le redessin. */
export const OVERLAY_LIMITS = { minLumaRatio: 0.8, minWitnessLuma: 16 } as const;
export function redrawCarriesOverlay(screen: FrameSample, redraw: FrameSample): boolean {
  const witness = frameLuma(screen);
  const luma = frameLuma(redraw);
  if (witness === null || luma === null || witness < OVERLAY_LIMITS.minWitnessLuma) return true;
  return luma < witness * OVERLAY_LIMITS.minLumaRatio;
}

/** Build 10, photos TikTok : le lecteur a-t-il fini de BOUGER ? Sur un téléphone, TikTok fait glisser ses photos
 * (≈ 0,9 s par changement, mesuré le 13 décembre 2026) et annonce la nouvelle dès le DÉPART du glissement : une image
 * prise à ce moment montre deux photos à cheval. Deux prises de suite sont comparées sur leur petite copie de 96 px :
 * identiques (au repos, aucun pixel ne diffère ; en glissement, des centaines), le lecteur est arrêté. */
export const SETTLE_LIMITS = { lumaStep: 12, maxMovedShare: 0.0025 } as const;
export function framesMatch(before: FrameSample, after: FrameSample): boolean {
  if (before.width !== after.width || before.height !== after.height || before.gray.length !== after.gray.length) return false;
  const total = before.gray.length;
  if (total === 0) return false;
  let moved = 0;
  for (let i = 0; i < total; i += 1) {
    if (Math.abs((before.gray[i] ?? 0) - (after.gray[i] ?? 0)) > SETTLE_LIMITS.lumaStep) moved += 1;
  }
  return moved <= total * SETTLE_LIMITS.maxMovedShare;
}

// ---- Image floue (retours du build 3) ----
// Second CONTRÔLE de l'instantané, sur la même petite copie de 96 px : une
// image floue (capture 06 du fondateur : la vidéo floue, les pictogrammes de
// TikTok nets) est refusée au lieu d'être envoyée. Mesurée dans la zone de
// isBlankFrame seulement : sans la colonne de boutons de TikTok, l'en-tête et
// le bas (nets même quand la vidéo est floue), ni le bouton central.
// Netteté des BORDS : sur les 5 % de pixels au plus fort gradient de la zone,
// moyenne du carré du laplacien divisée par la moyenne du carré du gradient.
// Un bord franc est étroit (laplacien fort pour son gradient) ; un bord flou
// est large (laplacien faible). La mesure ne dépend ni de la luminosité (les
// deux termes croissent comme le carré du contraste) ni de la QUANTITÉ de
// bords : un gros plan net d'un manteau uni, qui n'a que quelques bords,
// mesure autant qu'une rue chargée. (L'ancienne mesure, variance du laplacien
// sur variance des gris, refusait ces gros plans nets : ≈ 0,07.)
// Mesure faite par tuile (3 × 3) et sans les bandes noires du haut et du
// bas (le bord franc d'une bande noire ne fait plus passer une vidéo floue :
// 06 entre bandes noires ≈ 0,3). L'image est jugée sur sa tuile la PLUS
// NETTE : un sujet net sur un fond flou (silhouette en pied au milieu, mode
// portrait) n'occupe souvent qu'une colonne de tuiles, et la tuile médiane le
// refusait. Le doute profite au membre : un refus à tort (plus de spot depuis
// une image nette) est pire qu'une acceptation à tort (ce que donnait le
// build 3). Limite assumée : 06 avec une ligne de sous-titre nette passe.
// Aucune tuile avec un vrai bord (gros plan d'un tissu uni ou très fin, que
// la copie de 96 px rend lisse) : rien à juger, l'image n'est PAS refusée.
// Limite connue de la mesure : un tissu uni à plis doux (satin, maille) d'un
// contraste ordinaire, net, mesure comme une image floue (≈ 0,02 à 0,37,
// autant que 06), et aucun seuil ne les sépare. Le refus pour flou n'est donc
// appliqué qu'à l'instantané de TikTok, où le fond flou (06) a été vu
// (player-snapshot.ts, blurCheckApplies) ; pour Instagram, seul le contrôle
// noir ou blanc. Sur TikTok, quand l'image du serveur manque, un tel gros
// plan sans aucun bord peut encore être refusé à tort (limite de la mesure,
// pas une décision du fondateur) : ce refus ne retire donc jamais le lecteur
// (player-decision.ts, playerStaysOffered), la personne peut revenir à la
// vidéo et spotter un autre moment.

/** Seuil de départ, À CALIBRER sur l'iPhone (journal « [player] netteté » en
 * développement) ; repères mesurés sur des copies de 96 px : capture 06 floue
 * ≈ 0,37 ; 05 nette ≈ 3,2, et autant assombrie ; sujets nets (manteau
 * uni, silhouette étroite sur fond flou, logo) ≥ 2 ; les mêmes floutés ≤ 0,3
 * (un flou gaussien d'un pixel ≈ 0,25 : refusé ; 05 floutée σ 0,8 ≈ 0,4). */
export const BLUR_LIMITS = { minSharpness: 0.5 } as const;

/** Part des pixels au plus fort gradient sur laquelle on juge les bords. */
const SHARPNESS_TOP_FRACTION = 0.05;
/** Gradient minimal (niveaux de gris par pixel) des bords jugés ; repères :
 * capture 05 assombrie à 15 % ≈ 10, 06 floue assombrie à 15 % ≈ 4,6. */
const SHARPNESS_MIN_EDGE = 3;

/** Bandes noires retirées des bords de la zone (vidéo en paysage dans la
 * boîte 9:16, fond noir de la page TikTok) : lignes du haut et du bas dont
 * tous les gris sont ≤ BLANK_LIMITS.blackP99Max, plus cette marge (px), pour
 * que le bord franc de la bande ne soit pas jugé comme un bord de la vidéo.
 * Les lignes seulement, pas les colonnes : un vêtement sombre sur le côté
 * d'un plan sombre (net) n'est pas une bande. */
const SHARPNESS_BAND_MARGIN = 2;
/** La zone (sans les bandes noires) est coupée en 3 × 3 tuiles : l'image est
 * jugée sur la tuile la PLUS NETTE parmi celles qui ont des bords (un sujet
 * net sur une seule colonne de tuiles, fond flou, suffit). */
const SHARPNESS_TILES = 3;

/** Netteté des bords de la zone examinée (rectangle BLANK_ZONE sans
 * BLANK_HOLE, sans les bandes noires du bord) : score de la tuile la plus
 * nette parmi celles qui ont des bords. Seuls comptent les pixels dont le pixel et ses quatre voisins
 * sont dans la zone et hors du trou (aucun bord inventé au bord du trou ni
 * lu dans la colonne de TikTok). Aucune tuile avec un vrai bord, image trop
 * petite, ou trop peu de lignes une fois les bandes noires retirées : null
 * (rien à juger, pas refusée). Exportée pour le journal de
 * développement (calibrage). */
export function frameSharpness(sample: FrameSample): number | null {
  const { width, height, gray } = sample;
  if (width < 3 || height < 3) return null;
  let left = Math.floor(BLANK_ZONE.left * width);
  let right = Math.ceil(BLANK_ZONE.right * width);
  let top = Math.floor(BLANK_ZONE.top * height);
  let bottom = Math.ceil(BLANK_ZONE.bottom * height);
  const value = (x: number, y: number) => gray[y * width + x] ?? 0;
  const black = BLANK_LIMITS.blackP99Max;
  const rowBlack = (y: number) => {
    for (let x = left; x < right; x += 1) if (value(x, y) > black) return false;
    return true;
  };
  const zoneTop = top;
  const zoneBottom = bottom;
  while (top < bottom && rowBlack(top)) top += 1;
  while (top < bottom && rowBlack(bottom - 1)) bottom -= 1;
  if (top > zoneTop) top += SHARPNESS_BAND_MARGIN;
  if (bottom < zoneBottom) bottom -= SHARPNESS_BAND_MARGIN;
  // Plan sombre dont seule une mince bande est claire (fenêtres éclairées) : rien à juger, pas flou.
  if (right - left < 3 || bottom - top < 3) return null;
  const isHole = (x: number, y: number) => inside((x + 0.5) / width, (y + 0.5) / height, BLANK_HOLE);
  const tileScores: number[] = [];
  for (let ty = 0; ty < SHARPNESS_TILES; ty += 1) {
    for (let tx = 0; tx < SHARPNESS_TILES; tx += 1) {
      const tileLeft = left + Math.floor(((right - left) * tx) / SHARPNESS_TILES);
      const tileRight = left + Math.floor(((right - left) * (tx + 1)) / SHARPNESS_TILES);
      const tileTop = top + Math.floor(((bottom - top) * ty) / SHARPNESS_TILES);
      const tileBottom = top + Math.floor(((bottom - top) * (ty + 1)) / SHARPNESS_TILES);
      const score = edgeScore(tileLeft, tileRight, tileTop, tileBottom);
      if (score !== null) tileScores.push(score);
    }
  }
  if (tileScores.length === 0) return null;
  tileScores.sort((a, b) => a - b);
  return tileScores[tileScores.length - 1]!;

  /** Score des bords d'une tuile, ou null si la tuile n'a aucun vrai bord. Les
   * voisins restent dans la zone (sans bandes) : x de left+1 à right-2. */
  function edgeScore(x0: number, x1: number, y0: number, y1: number): number | null {
    const gradients: number[] = [];
    const laplacians: number[] = [];
    for (let y = Math.max(y0, top + 1); y < Math.min(y1, bottom - 1); y += 1) {
      for (let x = Math.max(x0, left + 1); x < Math.min(x1, right - 1); x += 1) {
        if (isHole(x, y) || isHole(x - 1, y) || isHole(x + 1, y) || isHole(x, y - 1) || isHole(x, y + 1)) continue;
        const center = value(x, y);
        const west = value(x - 1, y);
        const east = value(x + 1, y);
        const north = value(x, y - 1);
        const south = value(x, y + 1);
        const gx = (east - west) / 2;
        const gy = (south - north) / 2;
        const laplacian = 4 * center - west - east - north - south;
        gradients.push(gx * gx + gy * gy);
        laplacians.push(laplacian * laplacian);
      }
    }
    if (gradients.length === 0) return null;
    const sorted = Float64Array.from(gradients).sort();
    const threshold = Math.max(sorted[Math.min(sorted.length - 1, Math.floor((1 - SHARPNESS_TOP_FRACTION) * sorted.length))]!, Number.MIN_VALUE);
    let gradientSum = 0;
    let laplacianSum = 0;
    let count = 0;
    for (let k = 0; k < gradients.length; k += 1) {
      if (gradients[k]! < threshold) continue;
      gradientSum += gradients[k]!;
      laplacianSum += laplacians[k]!;
      count += 1;
    }
    // Bords les plus forts sous 3 niveaux de gris par pixel : aucun vrai bord,
    // seulement les marches d'arrondi d'un dégradé (tuile floue ou unie).
    if (count === 0 || gradientSum / count < SHARPNESS_MIN_EDGE ** 2) return null;
    return laplacianSum / gradientSum;
  }
}

/** Image floue : netteté des bords de la zone sous BLUR_LIMITS.minSharpness.
 * Rien à juger (null) : pas floue, le doute profite au membre. */
export function isBlurryFrame(sample: FrameSample): boolean {
  const score = frameSharpness(sample);
  return score !== null && score < BLUR_LIMITS.minSharpness;
}

/** Le refus pour flou ne vaut que pour l'instantané du lecteur TikTok (fond
 * flou de la capture 06) ; Instagram : seul le contrôle noir ou blanc (un
 * gros plan net d'un tissu uni à plis doux y mesurerait comme flou). */
export function blurCheckApplies(platform: PlayerPlatform): boolean {
  return platform === "tiktok";
}

// ---- Commandes au lecteur TikTok (relayées par la page hôte) ----

/** « adopt » : Instagram seulement (lot 4c), la page hôte d'Instagram la traduit pour le script ; celle de TikTok l'ignore. */
export type PlayerCommand = "play" | "pause" | "mute" | "unMute" | "adopt";

export function playerCommand(type: PlayerCommand): string {
  return JSON.stringify({ type });
}

export function seekCommand(seconds: number): string {
  return JSON.stringify({ type: "seekTo", value: Math.max(0, seconds) });
}

/** Build 9 : la photo à montrer dans une publication de photos TikTok (le relais n'envoie qu'un entier de 0 à 99). */
export function navigateCommand(index: number): string {
  return JSON.stringify({ type: "navigateTo", value: index });
}

/** Erreur du lecteur TikTok → ce que fait l'écran. 3002 : lecture
 * automatique refusée, la personne touche la vidéo ; toute autre erreur
 * (vidéo invalide ou privée, serveurs TikTok, lecture) : écran de secours. */
export function tiktokErrorAction(code: number): "tap_to_play" | "fallback" {
  return code === 3002 ? "tap_to_play" : "fallback";
}

// ---- Accord préalable (CNIL : traceurs des lecteurs officiels) ----

export const PLAYER_CONSENT_KEY = "spotto.lecteur-accord";
export type PlayerConsent = Record<PlayerPlatform, boolean>;

export function parsePlayerConsent(raw: string | null): PlayerConsent {
  const consent: PlayerConsent = { tiktok: false, instagram: false };
  if (!raw) return consent;
  try {
    const data: unknown = JSON.parse(raw);
    if (isRecord(data)) for (const platform of PLAYER_PLATFORM_LIST) consent[platform] = data[platform] === true;
  } catch {
    // Illisible : aucun accord.
  }
  return consent;
}

// ---- Taille du lecteur (retours du build 3) ----
// La vidéo prend la place qui reste après la zone d'actions MESURÉE (barre de
// lecture, ligne « Vidéo … de @… », « Spotter ce moment », « Trouver la pièce
// automatiquement ») : les deux actions sont visibles sans défiler, grand
// texte compris. Les commandes de TikTok étant cachées, son ancien minimum
// (325 × 578, sans lequel il ne les dessinait pas) n'a plus lieu d'être.

/** Plancher de lisibilité : en dessous seulement, l'écran défile. */
export const PLAYER_MIN_HEIGHT = 240;
const SIDE_GUTTER = 16;
/** Barre « ‹ Retour / Fermer ». */
const NAV_HEIGHT = 47;
const GAP = 8;

/** Avant la première mesure de la zone d'actions (lot 4b) : ligne @pseudo 36 + Spotter 56 + 2 × 8 ; notre
 * barre et sa rangée 56 + 52 + 4 (4 pt seulement jusqu'à la ligne @pseudo, maquettes) ; (+ Trouver 48 + 8 si l'analyse est allumée ; + phrase d'accord 44 + 8 la
 * première fois). La hauteur MESURÉE fait foi : ceci n'est que l'estimation d'avant la mesure. */
export function estimatedActionsHeight(input: { analysis: boolean; firstPlay: boolean; controls: boolean }): number {
  let height = 36 + 56 + 2 * GAP;
  if (input.controls) height += CONTROLS_HEIGHT + GAP / 2;
  if (input.analysis) height += 48 + GAP;
  if (input.firstPlay) height += 44 + GAP;
  return height;
}

/** Lecteur 9:16 le plus grand possible au-dessus de la zone d'actions
 * (`actionsHeight`, mesurée) ; jamais sous 240 de haut quand la largeur le
 * permet (l'écran défile alors). Arrondis vers le bas. */
export function playerLayout(safeWidth: number, safeHeight: number, actionsHeight: number, aspect: number = PORTRAIT_ASPECT): { width: number; height: number } {
  const ratio = videoAspect(aspect);
  const maxByWidth = Math.max(0, (safeWidth - 2 * SIDE_GUTTER) / ratio);
  const wanted = Math.min(Math.max(0, safeHeight - NAV_HEIGHT - Math.max(0, actionsHeight) - 2 * GAP), maxByWidth);
  const height = Math.floor(Math.max(Math.min(PLAYER_MIN_HEIGHT, maxByWidth), wanted, 0));
  return { width: Math.floor(height * ratio), height };
}

/** Format (largeur ÷ hauteur) du lecteur : 9:16 par défaut (TikTok) ; Instagram (lot 4c) : celui de la vidéo,
 * borné entre 9:16 et 1:1 (une vidéo plus large garde des bandes en haut et en bas, rien n'est coupé). */
export const PORTRAIT_ASPECT = 9 / 16;
export function videoAspect(aspect: number): number {
  return Number.isFinite(aspect) && aspect > 0 ? Math.min(1, Math.max(PORTRAIT_ASPECT, aspect)) : PORTRAIT_ASPECT;
}

// ---- Barre de lecture (retours du build 3 ; grande barre précise, lot 4b) ----

/** Zone tactile de la barre (56) + rangée des commandes (52) : la carte du moment prend exactement cette place. */
export const SCRUB_ZONE_HEIGHT = 56;
export const CONTROLS_ROW_HEIGHT = 52;
export const CONTROLS_HEIGHT = SCRUB_ZONE_HEIGHT + CONTROLS_ROW_HEIGHT;

/** Part lue, de 0 à 1 ; null tant que la durée est inconnue ou nulle (la barre reste éteinte). */
export function progressFraction(currentTime: number | null, duration: number | null): number | null {
  if (duration === null || !Number.isFinite(duration) || duration <= 0) return null;
  if (currentTime === null || !Number.isFinite(currentTime)) return 0;
  return Math.min(1, Math.max(0, currentTime / duration));
}

/** Arrondi à la milliseconde : jamais de « 0,19999… » qui s'afficherait 0,1 au lieu de 0,2. */
const toMs = (seconds: number) => Math.round(seconds * 1000) / 1000;

/** Bornes de toute position demandée : [0, durée − 0,1] (jamais la toute fin, où le lecteur s'arrête). */
function clampSeconds(seconds: number, duration: number): number {
  return toMs(Math.min(Math.max(0, duration - 0.1), Math.max(0, seconds)));
}

/** Position demandée (fraction de la barre) → secondes, bornées à [0, durée − 0,1]. */
export function seekSeconds(fraction: number, duration: number): number {
  if (!Number.isFinite(duration) || duration <= 0) return 0;
  const safe = Number.isFinite(fraction) ? Math.min(1, Math.max(0, fraction)) : 0;
  return clampSeconds(safe * duration, duration);
}

/** Glissé RELATIF (lot 4b) : le rond suit le déplacement du doigt depuis où il a été pris, il ne saute pas
 * sous le doigt. `dx` en points, `trackWidth` = course du centre du rond. Borné à [0, durée − 0,1]. */
export function dragSeconds(startSeconds: number, dx: number, trackWidth: number, duration: number): number {
  if (!Number.isFinite(duration) || duration <= 0) return 0;
  const start = Number.isFinite(startSeconds) ? startSeconds : 0;
  const moved = Number.isFinite(dx) && trackWidth > 0 ? (dx / trackWidth) * duration : 0;
  return clampSeconds(start + moved, duration);
}

/** Pas « ‹ » « › » (lot 4b) : `delta` secondes (± 0,1), borné à [0, durée − 0,1] ; durée inconnue : aucun pas (null). */
export function stepSeconds(current: number | null, delta: number, duration: number | null): number | null {
  if (duration === null || !Number.isFinite(duration) || duration <= 0 || !Number.isFinite(delta)) return null;
  const from = current !== null && Number.isFinite(current) ? current : 0;
  return clampSeconds(from + delta, duration);
}

/** Après un saut demandé, un temps du lecteur est-il à prendre ? Oui, sauf pendant SEEK_SETTLE_MS s'il est
 * loin de la position demandée (un temps d'avant le saut, qui ferait revenir le rond en arrière). */
export const SEEK_SETTLE_MS = 400;
export function acceptPlayerTime(input: { now: number; lastSeekAt: number | null; target: number | null; currentTime: number }): boolean {
  if (input.lastSeekAt === null || input.target === null || input.now - input.lastSeekAt >= SEEK_SETTLE_MS) return true;
  return Math.abs(input.currentTime - input.target) <= 0.25;
}

/** Recette du build 12 dans le simulateur (17 décembre 2026, point 56 : « Instagram, en pause en fin de vidéo, le
 * compteur affiche 0:13,30 / 0:13 ») : l'instant montré sous un lecteur n'est jamais après la durée (le lecteur peut
 * annoncer, en fin de vidéo, un temps un rien plus long qu'elle), ni avant 0. Durée inconnue : borné à 0 seulement. */
export function timeWithinDuration(seconds: number, duration: number | null): number {
  const at = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  return duration !== null && Number.isFinite(duration) && duration > 0 ? Math.min(at, duration) : at;
}

/** « 0:05 », « 1:02 » : minutes et secondes entières, jamais négatif. */
export function formatPlayerTime(seconds: number): string {
  const whole = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  const minutes = Math.floor(whole / 60);
  return `${minutes}:${String(whole % 60).padStart(2, "0")}`;
}

/** Temps au dixième dans le lecteur (lot 4b) : « 0:07,4 » en français, « 0:07.4 » en anglais. Arrondi vers
 * le BAS (le temps montré n'est jamais après le temps réel), jamais négatif. */
export function formatPreciseTime(seconds: number, locale: "fr" | "en"): string {
  const tenths = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds * 10 + 1e-6)) : 0;
  const whole = Math.floor(tenths / 10);
  const minutes = Math.floor(whole / 60);
  return `${minutes}:${String(whole % 60).padStart(2, "0")}${locale === "fr" ? "," : "."}${tenths % 10}`;
}

/** Temps au centième sous les lecteurs officiels (retours du fondateur sur le build 11, 16 décembre 2026, point 16 : des
 * pas de 0,05 s ; au dixième, un pas sur deux ne changeait pas le temps montré) : « 0:07,45 » en français, « 0:07.45 »
 * en anglais. Arrondi vers le BAS comme le dixième, jamais négatif. */
export function formatFineTime(seconds: number, locale: "fr" | "en"): string {
  const hundredths = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds * 100 + 1e-6)) : 0;
  const whole = Math.floor(hundredths / 100);
  const minutes = Math.floor(whole / 60);
  return `${minutes}:${String(whole % 60).padStart(2, "0")}${locale === "fr" ? "," : "."}${String(hundredths % 100).padStart(2, "0")}`;
}

// ---- Amorçage : la vidéo TikTok s'ouvre en pause sur sa première image (lot 4b) ----
// Le lecteur ne construit sa vidéo qu'au premier lancement (avant, durée 0 et
// seekTo ignoré) : on garde la lecture automatique, on coupe le son dès qu'il
// est prêt, on met en pause dès qu'une durée arrive, on revient à 0, puis le
// voile de l'app se lève. Jamais de « play ». Chaque attente a sa minuterie ;
// au pire (gaveUp) le voile se lève sur le lecteur tel qu'il est (build 4).
// « primed » et non « ready » : `ready`, dans l'écran, veut dire « le lecteur
// a répondu ».

export type PrimeState = "waitingReady" | "waitingBuilt" | "pausing" | "seeking" | "primed" | "gaveUp";
export type PrimeEvent =
  | { kind: "ready" }
  | { kind: "time"; currentTime: number; duration: number }
  | { kind: "state"; state: PlayerState }
  | { kind: "error"; code: number }
  | { kind: "pauseTimeout" }
  | { kind: "seekTimeout" }
  | { kind: "primeTimeout" };
export type PrimeCommand = "mute" | "pause" | "seekStart";

/** Fin de l'amorçage (voile levé) ? */
export function primeOver(state: PrimeState | null): boolean {
  return state === null || state === "primed" || state === "gaveUp";
}

/** Un pas de l'amorçage : nouvel état et commandes à envoyer (dans l'ordre). Un état final ne bouge plus. */
export function primeStep(state: PrimeState, event: PrimeEvent): { state: PrimeState; commands: PrimeCommand[] } {
  const stay = { state, commands: [] as PrimeCommand[] };
  if (primeOver(state)) return stay;
  // Lecture automatique refusée (3002) : le membre touchera la vidéo ; minuterie générale : on n'attend plus.
  if (event.kind === "error") return event.code === 3002 ? { state: "gaveUp", commands: [] } : stay;
  if (event.kind === "primeTimeout") return { state: "gaveUp", commands: [] };
  switch (state) {
    case "waitingReady":
      if (event.kind === "ready") return { state: "waitingBuilt", commands: ["mute"] };
      // Prêt jamais annoncé mais vidéo déjà construite : le son d'abord, puis la pause.
      if (event.kind === "time" && event.duration > 0) return { state: "pausing", commands: ["mute", "pause"] };
      return stay;
    case "waitingBuilt":
      return event.kind === "time" && event.duration > 0 ? { state: "pausing", commands: ["pause"] } : stay;
    case "pausing":
      return (event.kind === "state" && event.state === "paused") || event.kind === "pauseTimeout" ? { state: "seeking", commands: ["seekStart"] } : stay;
    case "seeking":
      return (event.kind === "time" && event.currentTime <= 0.3) || event.kind === "seekTimeout" ? { state: "primed", commands: [] } : stay;
    default:
      return stay;
  }
}

/** Après un amorçage abandonné (minuterie, 3002), un « prêt » tardif du lecteur : le son est coupé quand même
 * (au pire le build 4, son coupé). Rien dans les autres cas (amorçage en cours, réussi, ou absent). */
export function primeLateCommands(state: PrimeState | null, event: PrimeEvent): "mute"[] {
  return state === "gaveUp" && event.kind === "ready" ? ["mute"] : [];
}

/** Hauteur d'un code d'intégration : celle qu'il annonce, dans la place disponible. */
export function embedHeight(reported: number | null, maxHeight: number): { height: number; scroll: boolean } {
  if (reported === null) return { height: maxHeight, scroll: false };
  return { height: Math.min(maxHeight, Math.max(200, Math.ceil(reported))), scroll: reported > maxHeight };
}

// ---- Build 7, lot 4 : le repli d'Instagram (sa carte officielle) ----

/** La place laissée à la carte d'Instagram, fixée une fois sa taille connue, pour une taille d'écran. */
export interface CardRoom {
  room: number;
  screen: string;
}

/** Captures 01-02 : un avis sous la carte rétrécissait la carte et coupait ses points. La place de la carte
 * est donc fixée dès que la carte a dit sa taille et que la zone d'actions est mesurée ; ensuite, la zone
 * d'actions ne la recalcule plus (seul un autre écran, rotation ou fenêtre, la refait). Rend la nouvelle
 * valeur à garder, ou `frozen` telle quelle. */
export function freezeCardRoom(frozen: CardRoom | null, input: { screen: string; available: number; reported: number | null; measured: boolean }): CardRoom | null {
  if (frozen !== null && frozen.screen === input.screen) return frozen;
  if (input.reported === null || !input.measured) return null;
  return { room: input.available, screen: input.screen };
}

/** La place de la carte : celle fixée pour cet écran, sinon la place disponible. */
export function cardRoomFor(frozen: CardRoom | null, screen: string, available: number): number {
  return frozen !== null && frozen.screen === screen ? frozen.room : available;
}

/** Un lien Instagram « /p/ » : photo, carrousel ou vidéo, on ne sait pas → textes neutres (« Publication
 * Instagram ») ; « /reel/ » et « /tv/ » restent des vidéos. */
export function isInstagramPost(url: string | null | undefined): boolean {
  const link = normalizeVideoLink(url);
  return link !== null && link.platform === "instagram" && link.canonicalUrl.startsWith("https://www.instagram.com/p/");
}

/** L'avis « Ce lien s'ouvre dans Instagram », posé sur le bas de la carte, s'efface seul après ce délai. */
export const LEAVE_NOTICE_MS = 4_000;
