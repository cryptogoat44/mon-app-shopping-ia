// Recherche d'image d'iOS (mission « liens vidéo ») : le lien qui ouvre
// l'app et le nom des fichiers, vérifiés ici. Logique pure, testée ; la
// réception elle-même : visual-search-intake.ts. Imports relatifs : fichier
// testé par vitest (et lu par app/+native-intent.ts).
import { APP_SCHEME } from "../constants/brand";

/** Dossier des captures, dans le groupe d'apps (même nom que dans le Swift). */
export const VISUAL_SEARCH_FOLDER = "recherche-image";
/** Lien d'ouverture en attente, dans le groupe d'apps (même nom que dans le Swift). */
export const PENDING_VISUAL_SEARCH_FILE = "recherche-image-en-attente.txt";
/** Au-delà, une capture du groupe d'apps est effacée par l'app (au lancement
 * et à chaque retour au premier plan, sauf celle qu'elle ouvre), et un lien
 * resté dans le fichier d'attente n'est plus relu. iOS écrit la capture dès
 * qu'il montre le résultat, avant tout choix de la personne (revue de
 * sécurité) : elle ne doit pas rester. */
export const VISUAL_SEARCH_MAX_AGE_MS = 10 * 60_000;

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const CAPTURE_ID = new RegExp(`^${UUID}$`);
const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Adresse exacte écrite par le Swift : rien avant, rien après, identifiant en minuscules.
const OPENING = new RegExp(`^${escapeRegExp(APP_SCHEME)}://recherche-image\\?fichier=(${UUID})$`);

/** Identifiant de la capture, si `url` est exactement un lien d'ouverture de
 * la recherche d'image ; sinon null (autre adresse, identifiant qui n'est pas
 * un UUID, chemin « ../ », caractères encodés, paramètre en trop). */
export function visualSearchCaptureId(url: string): string | null {
  const match = OPENING.exec(url.trim());
  return match ? match[1]! : null;
}

/** L'app s'ouvre par la recherche d'image : l'adresse ne désigne aucun écran. */
export function isVisualSearchOpeningUrl(url: string): boolean {
  return visualSearchCaptureId(url) !== null;
}

/** Lien relu depuis le fichier d'attente, ou null : contenu inattendu, ou capture trop ancienne. Date inconnue : relu. */
export function pendingVisualSearchOpening(content: string, modifiedAt: number | null, now: number): string | null {
  const url = content.trim();
  if (!isVisualSearchOpeningUrl(url)) return null;
  if (modifiedAt !== null && now - modifiedAt > VISUAL_SEARCH_MAX_AGE_MS) return null;
  return url;
}

/** Nom du fichier d'une capture dans le dossier du groupe d'apps. */
export function captureFileName(id: string): string {
  return `${id}.jpg`;
}

/** Build 9 (lot 7a) : nom du petit fichier que le Swift écrit à côté de chaque capture (taille d'origine, appels
 * d'iOS, nombre d'étiquettes, heure : des nombres seulement). */
export function captureInfoFileName(id: string): string {
  return `${id}.json`;
}

/** Fichiers du dossier des captures à effacer : ceux de plus de 10 minutes,
 * sauf les captures en cours d'ouverture (leur image ET leur petit fichier).
 * Date illisible : laissé (il peut s'agir de la capture qu'on va ouvrir) ; la
 * capture suivante l'efface. */
export function staleCaptureNames(entries: readonly { name: string; modifiedAt: number | null }[], opening: Iterable<string>, now: number): string[] {
  const kept = new Set([...opening].flatMap((id) => [captureFileName(id), captureInfoFileName(id)]));
  return entries.filter((entry) => !kept.has(entry.name) && entry.modifiedAt !== null && now - entry.modifiedAt > VISUAL_SEARCH_MAX_AGE_MS).map((entry) => entry.name);
}

/** Build 9 (lot 7a) : ce que le Swift note à côté d'une capture (`<id>.json`) : des nombres, et au plus 5 mots d'iOS
 * (diagnostic LOCAL : jamais envoyés, ni au serveur, ni dans une statistique, ni dans un journal). Jamais l'image.
 * Build 9, recherche précise : une catégorie d'une liste fermée peut en être déduite sur le téléphone
 * (capture-category.ts) et partir seule avec l'image, interrupteur CAPTURE_CATEGORY_SENT allumé ; les mots, jamais. */
export interface VisualCaptureInfo {
  /** Taille de l'image reçue d'iOS, en pixels, AVANT sa réduction à 1 600 px. */
  width: number;
  height: number;
  /** Rang de l'appel d'iOS qui a donné cette capture, parmi ceux des 2 dernières minutes (1 au premier). */
  call: number;
  /** Nombre d'appels d'iOS connus au toucher de la ligne (au moins `call`). */
  calls: number;
  /** Nombre d'étiquettes reçues d'iOS. */
  labels: number;
  /** Au plus 5 mots d'iOS (40 caractères chacun) ; null : petit fichier sans mots (Swift plus ancien). */
  words: string[] | null;
  /** Heure de l'appel d'iOS (millisecondes depuis 1970). */
  at: number;
}

/** Mots d'iOS gardés au plus, et leur longueur maximale (les mêmes que dans le Swift). */
export const CAPTURE_WORDS_MAX = 5;
export const CAPTURE_WORD_MAX_LENGTH = 40;

/** Les mots d'iOS du petit fichier, relus prudemment : textes seulement, espaces resserrés, 5 au plus, 40 caractères
 * chacun ; absents ou illisibles : null. */
function captureWords(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  return value
    .filter((word): word is string => typeof word === "string")
    .map((word) => word.replace(/\s+/g, " ").trim().slice(0, CAPTURE_WORD_MAX_LENGTH))
    .filter((word) => word !== "")
    .slice(0, CAPTURE_WORDS_MAX);
}

/** Plus grand côté plausible, en pixels (une image d'iPhone ou de Mac). */
const CAPTURE_INFO_MAX_SIDE = 100_000;

const integerIn = (value: unknown, min: number, max: number): number | null =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max ? value : null;

/** Le petit fichier du Swift, lu prudemment : null s'il est absent, abîmé, incomplet ou invraisemblable (la capture
 * s'ouvre alors comme avant, taille d'origine inconnue). Les clés inconnues sont ignorées. */
export function parseVisualCaptureInfo(text: string | null | undefined): VisualCaptureInfo | null {
  if (typeof text !== "string" || text.length === 0 || text.length > 2_000) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const value = raw as Record<string, unknown>;
  const width = integerIn(value.width, 1, CAPTURE_INFO_MAX_SIDE);
  const height = integerIn(value.height, 1, CAPTURE_INFO_MAX_SIDE);
  const call = integerIn(value.call, 1, 1_000);
  const calls = integerIn(value.calls, 1, 1_000);
  const labels = integerIn(value.labelsCount, 0, 10_000);
  const at = integerIn(value.at, 0, Number.MAX_SAFE_INTEGER);
  if (width === null || height === null || call === null || calls === null || labels === null || at === null) return null;
  return { width, height, call, calls: Math.max(calls, call), labels, words: captureWords(value.labels), at };
}

/** Un identifiant de capture : un UUID en minuscules, rien d'autre (jamais un chemin). */
export function isCaptureId(id: string): boolean {
  return CAPTURE_ID.test(id);
}

/** La recherche d'image d'iOS existe : iPhone sous iOS 26 ou suivant (Platform.Version : « 26.1 »). */
export function supportsVisualSearch(os: string, version: string | number): boolean {
  if (os !== "ios") return false;
  const major = Number.parseInt(String(version), 10);
  return Number.isFinite(major) && major >= 26;
}

/** Carte « Astuce » de la recherche d'image : montrée une seule fois (clé de rangement sur l'appareil). */
export const VISUAL_SEARCH_TIP_KEY = "spotto.astuce-recherche-image";

// ---- Retours du build 4, point 8 (captures 10 et 11) : « qu'il n'entoure qu'une seule fois la pièce » ----
// iOS remet à l'app les pixels de la zone entourée dans sa feuille (vu sur la
// capture 10 : une image haute et étroite, sans barre d'état). L'app lance donc
// la recherche sur toute l'image reçue, sans repasser par « Entourez la pièce ».

/** À `true`, toucher « Trouver cette pièce avec Spotto » lance la recherche
 * (un crédit) sans second bouton. À `false` (variante A') : l'écran
 * « Entourez la pièce » s'ouvre avec toute l'image déjà choisie, il reste à
 * toucher « Chercher cette pièce ». Le fondateur a répondu oui le 29 novembre
 * (la capture entourée dans iOS lance la recherche dès le toucher) ; la
 * variante à faux reste en état de marche et testée. */
export const VISUAL_CAPTURE_AUTO_SEARCH = true;

/** Écart toléré entre les proportions de l'image reçue et celles de l'écran. */
export const SCREEN_RATIO_TOLERANCE = 0.02;

/** Attente maximale de la lecture du compteur de recherches avant de décider (au-delà : on lance, le serveur reste le garde-fou). */
export const CAPACITY_WAIT_MS = 5_000;

type Size = { width?: number | null; height?: number | null };

const ratioOf = (size: Size): number | null => {
  const { width, height } = size;
  if (typeof width !== "number" || typeof height !== "number" || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;
  // Petit côté sur grand côté : un écran tenu en large compte comme en haut.
  return Math.min(width, height) / Math.max(width, height);
};

/** La règle des 2 % (builds 4 à 8) : « search » pour une zone entourée
 * (proportions différentes de l'écran) ; « circle » quand l'image a les
 * proportions de l'écran (à 2 % près, dans un sens ou dans l'autre), c'est
 * probablement une capture entière NON entourée, ou quand sa taille est
 * inconnue. Build 9 : visualCaptureShape (plus bas) la reprend telle quelle,
 * en séparant `full_screen` et `unknown`. */
export function visualCaptureStart(image: Size, screen: Size): "search" | "circle" {
  const shape = visualCaptureShape(image, screen);
  return shape === "full_screen" || shape === "unknown" ? "circle" : "search";
}

// ---- Retours du build 5 (2 décembre 2026, demande 3) : « il y a plus que la pièce que j'ai entourée » ----
// iOS ne remet que le rectangle autour du tracé : sur une personne, il contient
// souvent plus que la pièce. Le build 6 ouvrait « Entourez la pièce » sur un
// rectangle LARGE (silhouette en pied, ou grande part de l'écran), toute l'image
// déjà choisie, au lieu de chercher aussitôt.
// ---- Retours du build 6 (5 décembre 2026) : « on doit réentourer une seconde fois, mais ça ne le fait que de temps
// en temps » ---- C'était cette règle : une grande zone ou une silhouette basculait, une petite partait. Décision : la
// recherche part TOUJOURS directement sur ce qui a été entouré dans la feuille d'iOS, comme au build 5.

/** ÉTEINT au build 7 (retours du build 6) : toute capture entourée part aussitôt, quelle que soit sa taille (si la
 * limite de recherches le permet ; une image aux proportions exactes de l'écran, sans doute non entourée, ouvre
 * toujours « Entourez la pièce »). Retour minimal par la constante : la règle « capture large montrée d'abord » et
 * ses seuils restent ci-dessous comme variante testée (`wideCheck`), inerte. La phrase de la politique de
 * confidentialité qui décrit la capture large montrée d'abord (src/legal/confidentialite.ts et .en.ts) est
 * désormais fausse : le lot « textes juridiques » la remplace. */
export const VISUAL_CAPTURE_WIDE_CHECK = false;
/** Hauteur ÷ largeur à partir de laquelle l'image reçue est une silhouette debout (même seuil que la zone large). */
export const CAPTURE_SILHOUETTE_RATIO = 2.4;
/** Part des pixels de l'écran à partir de laquelle l'image reçue est large (repère : une veste seule ≈ 12 %, une
 * personne entière ≈ 30 % sur 1 260 × 2 736). À régler après l'essai sur l'iPhone. */
export const CAPTURE_WIDE_SCREEN_SHARE = 0.2;

const sizeOf = (size: Size | null | undefined): { width: number; height: number } | null => {
  if (!size) return null;
  const { width, height } = size;
  if (typeof width !== "number" || typeof height !== "number" || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;
  return { width, height };
};

/** L'image reçue d'iOS est-elle LARGE ? Silhouette (hauteur ÷ largeur ≥ 2,4), ou au moins 20 % des pixels de l'écran.
 * Taille de l'image inconnue : jamais large. Taille de l'écran (en pixels) inconnue : seule la silhouette compte. */
export function visualCaptureLooksWide(image: Size, screenPixels?: Size | null): boolean {
  const picture = sizeOf(image);
  if (!picture) return false;
  if (picture.height / picture.width >= CAPTURE_SILHOUETTE_RATIO) return true;
  const screen = sizeOf(screenPixels);
  return screen !== null && picture.width * picture.height >= CAPTURE_WIDE_SCREEN_SHARE * screen.width * screen.height;
}

// ---- Build 9, lot 7a (retours du build 8 : « cherche toute l'image ») ----
// Décision du fondateur : la personne ne doit JAMAIS avoir à entourer deux fois. Le correctif est dans le Swift : l'app
// ouvre exactement l'image de la ligne touchée dans la feuille d'iOS (les captures récentes ne s'effacent plus entre
// deux appels d'iOS). Ici, une seule règle, celle d'avant : seule une image aux proportions exactes de l'écran (à 2 %
// près : personne n'a entouré) ouvre « Entourez la pièce » — désormais toute l'image déjà choisie, « Chercher cette
// pièce » actif, avec une phrase franche. Toute autre image part directement, même grande (lot 7b : la règle de taille,
// d'après les mesures du fondateur).

/** Ce qu'iOS a envoyé : `full_screen` (les proportions de l'écran, à 2 % près, et — taille d'origine connue — au moins
 * 90 % de chacun de ses côtés : personne n'a entouré), `part` (le reste : une zone entourée, quelle que soit sa
 * taille), `unknown` (taille illisible). */
export type VisualCaptureShape = "full_screen" | "part" | "unknown";
/** Le cas où « Entourez la pièce » s'ouvre avec la phrase franche. */
export type VisualCaptureSent = Extract<VisualCaptureShape, "full_screen">;

/** Part de chaque côté de l'écran (en pixels, orientation comprise) que la taille d'origine notée par le Swift doit
 * couvrir pour compter comme « tout l'écran » : un manteau en pied entouré (600 × 1 300 sur 1 260 × 2 736) a presque
 * les proportions de l'écran, pas sa taille — il part directement. */
export const FULL_SCREEN_MIN_SIDE_SHARE = 0.9;

/** Classe l'image reçue (sa taille d'origine si le Swift l'a notée, sinon l'image elle-même : mêmes proportions). Un
 * écran tenu en large compte comme en haut. `measured` : la taille d'origine (petit fichier du Swift) et l'écran en
 * pixels ; tous deux connus, « tout l'écran » exige aussi 90 % de chaque côté ; sinon, les proportions seules. */
export function visualCaptureShape(image: Size, screen: Size, measured?: { original?: Size | null; screenPixels?: Size | null }): VisualCaptureShape {
  const picture = ratioOf(image);
  const display = ratioOf(screen);
  if (picture === null || display === null) return "unknown";
  if (Math.abs(picture - display) > display * SCREEN_RATIO_TOLERANCE) return "part";
  const original = sizeOf(measured?.original);
  const pixels = sizeOf(measured?.screenPixels);
  if (!original || !pixels) return "full_screen";
  const short = Math.min(original.width, original.height) >= FULL_SCREEN_MIN_SIDE_SHARE * Math.min(pixels.width, pixels.height);
  const long = Math.max(original.width, original.height) >= FULL_SCREEN_MIN_SIDE_SHARE * Math.max(pixels.width, pixels.height);
  return short && long ? "full_screen" : "part";
}

/** Comment ouvrir une capture de la recherche d'image d'iOS :
 * - `zone: "none"` : rien de choisi, on entoure — seulement pour une taille illisible ;
 * - `zone: "whole"` : toute l'image est la zone ; `auto` lance la recherche aussitôt.
 * Build 9 (lot 7a) : tout l'écran (`sent`) → `{ zone: "whole", auto: false, wide: true, sent }`, jamais de
 * lancement, quel que soit le compteur (l'écran le lit lui-même et grise « Chercher cette pièce » s'il est épuisé).
 * Une zone entourée (`part`) : compteur épuisé ou Spotter en pause (`blocked`) → `{ zone: "whole", auto: false }`,
 * toute l'image reste choisie (jamais à réentourer plus tard ; l'écran grise « Chercher cette pièce » avec son avis) ;
 * constante à faux → jamais de lancement automatique. Retours du build 5 (`wideCheck`, par défaut
 * VISUAL_CAPTURE_WIDE_CHECK) : capture large → `{ zone: "whole", auto: false, wide: true }`. `original` : la taille
 * d'origine notée par le Swift (inconnue : l'image elle-même). */
export function visualCaptureOpening(input: {
  image: Size;
  screen: Size;
  blocked: boolean;
  autoSearch?: boolean;
  /** La taille de l'écran en pixels (Dimensions × PixelRatio), pour la règle « grande part de l'écran ». */
  screenPixels?: Size | null;
  wideCheck?: boolean;
  original?: Size | null;
}): { zone: "none" | "whole"; auto: boolean; wide?: true; sent?: VisualCaptureSent } {
  const shape = visualCaptureShape(sizeOf(input.original) ?? input.image, input.screen, { original: input.original, screenPixels: input.screenPixels });
  if (shape === "unknown") return { zone: "none", auto: false };
  if (shape === "full_screen") return { zone: "whole", auto: false, wide: true, sent: shape };
  if (input.blocked) return { zone: "whole", auto: false };
  if ((input.wideCheck ?? VISUAL_CAPTURE_WIDE_CHECK) && visualCaptureLooksWide(input.image, input.screenPixels)) return { zone: "whole", auto: false, wide: true };
  return { zone: "whole", auto: input.autoSearch ?? VISUAL_CAPTURE_AUTO_SEARCH };
}

/** Ce qu'iOS a envoyé, gardé avec le brouillon le temps du parcours (jamais envoyé, jamais enregistré) : la phrase de
 * « Entourez la pièce » et la ligne locale de « Votre pièce » (appui long) ; recherche précise (build 9) : la
 * catégorie de la liste fermée tirée des mots (capture-category.ts), seule envoyée, interrupteur allumé. */
export interface VisualCaptureFacts {
  /** Tout l'écran (phrase franche) ; null : une zone entourée, ou taille inconnue. */
  sent: VisualCaptureSent | null;
  /** Taille d'origine de l'image reçue (petit fichier du Swift) ; null : inconnue (ancien Swift, fichier abîmé). */
  original: { width: number; height: number } | null;
  /** L'écran, en pixels. */
  screen: { width: number; height: number };
  /** Rang de l'appel d'iOS qui a donné cette capture, et nombre d'appels connus au toucher (petit fichier du Swift) ;
   * null : inconnus. */
  call: number | null;
  calls: number | null;
  /** Les mots d'iOS (au plus 5), pour la ligne locale de « Votre pièce » et, sur le téléphone, la catégorie de la
   * liste fermée (capture-category.ts) ; jamais envoyés eux-mêmes ; null : inconnus. */
  words: string[] | null;
}

/** Ce que l'app a fait d'une capture d'iOS (statistique visual_capture_opened) : `searched` (partie seule),
 * `circle_screen` (tout l'écran : « Entourez la pièce », toute l'image choisie, phrase franche), `circle_whole` (toute l'image
 * choisie sans phrase : variantes éteintes, capture large ou départ automatique coupé), `circle_unknown` (taille
 * illisible : rien de choisi), `blocked` (compteur épuisé ou Spotter en pause), `missing` (capture introuvable),
 * `unreadable` (copie ou image illisible). */
export const VISUAL_CAPTURE_OUTCOMES = ["searched", "circle_screen", "circle_whole", "circle_unknown", "blocked", "missing", "unreadable"] as const;
export type VisualCaptureOutcome = (typeof VISUAL_CAPTURE_OUTCOMES)[number];
export const VISUAL_CAPTURE_SHAPES: readonly VisualCaptureShape[] = ["full_screen", "part", "unknown"];

/** Plafond des appels et du nombre d'étiquettes envoyés (au-delà : 20). */
export const VISUAL_CAPTURE_COUNT_MAX = 20;

const percentOf = (part: number, whole: number) => Math.round((part / whole) * 20) * 5;

/** Propriétés de visual_capture_opened : des listes et des nombres seulement — pourcentages de l'écran arrondis à 5,
 * appels et nombre d'étiquettes plafonnés à 20, temps depuis le dernier appel d'iOS. Jamais l'image, une étiquette, un
 * nom de fichier ni une taille en pixels. Sans petit fichier : l'issue et la forme seules. */
export function visualCaptureOpenedProps(input: {
  outcome: VisualCaptureOutcome;
  shape: VisualCaptureShape;
  info: VisualCaptureInfo | null;
  screenPixels: Size | null;
  now: number;
}): Record<string, string | number> {
  const props: Record<string, string | number> = { outcome: input.outcome, shape: input.shape };
  const info = input.info;
  if (!info) return props;
  props.calls = Math.min(info.calls, VISUAL_CAPTURE_COUNT_MAX);
  props.labels_count = Math.min(info.labels, VISUAL_CAPTURE_COUNT_MAX);
  props.since_call_ms = Math.max(0, input.now - info.at);
  const screen = sizeOf(input.screenPixels);
  if (screen) {
    props.width_pct = percentOf(info.width, screen.width);
    props.height_pct = percentOf(info.height, screen.height);
  }
  return props;
}

/** La valeur de `promise`, ou `fallback` si elle échoue ou tarde plus de `ms`. */
export function settleWithin<T, F>(promise: Promise<T>, ms: number, fallback: F): Promise<T | F> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(fallback);
      }
    );
  });
}
