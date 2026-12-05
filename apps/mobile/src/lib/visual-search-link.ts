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

/** Fichiers du dossier des captures à effacer : ceux de plus de 10 minutes,
 * sauf les captures en cours d'ouverture. Date illisible : laissé (il peut
 * s'agir de la capture qu'on va ouvrir) ; la capture suivante l'efface. */
export function staleCaptureNames(entries: readonly { name: string; modifiedAt: number | null }[], opening: Iterable<string>, now: number): string[] {
  const kept = new Set([...opening].map(captureFileName));
  return entries.filter((entry) => !kept.has(entry.name) && entry.modifiedAt !== null && now - entry.modifiedAt > VISUAL_SEARCH_MAX_AGE_MS).map((entry) => entry.name);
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

/** « search » : une zone entourée (proportions différentes de l'écran) — on
 * cherche tout de suite ; « circle » : l'image a les proportions de l'écran (à
 * 2 % près, dans un sens ou dans l'autre), c'est probablement une capture
 * entière NON entourée, ou sa taille est inconnue — l'écran d'aujourd'hui, où
 * l'on entoure. Une erreur de ce test ne fait que revenir à l'existant. */
export function visualCaptureStart(image: Size, screen: Size): "search" | "circle" {
  const picture = ratioOf(image);
  const display = ratioOf(screen);
  if (picture === null || display === null) return "circle";
  return Math.abs(picture - display) <= display * SCREEN_RATIO_TOLERANCE ? "circle" : "search";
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

/** Comment ouvrir une capture de la recherche d'image d'iOS :
 * - `zone: "none"` : l'écran d'aujourd'hui (rien de choisi : on entoure) ;
 * - `zone: "whole"` : toute l'image est la zone ; `auto` lance la recherche aussitôt.
 * Compteur épuisé ou Spotter en pause (`blocked`) : jamais de lancement, l'écran
 * d'aujourd'hui avec son avis. Constante à faux : jamais de lancement automatique.
 * Retours du build 5 (`wideCheck`, par défaut VISUAL_CAPTURE_WIDE_CHECK) : capture
 * large → `{ zone: "whole", auto: false, wide: true }`, l'écran montre l'image d'abord. */
export function visualCaptureOpening(input: {
  image: Size;
  screen: Size;
  blocked: boolean;
  autoSearch?: boolean;
  /** La taille de l'écran en pixels (Dimensions × PixelRatio), pour la règle « grande part de l'écran ». */
  screenPixels?: Size | null;
  wideCheck?: boolean;
}): { zone: "none" | "whole"; auto: boolean; wide?: true } {
  if (input.blocked || visualCaptureStart(input.image, input.screen) === "circle") return { zone: "none", auto: false };
  if ((input.wideCheck ?? VISUAL_CAPTURE_WIDE_CHECK) && visualCaptureLooksWide(input.image, input.screenPixels)) return { zone: "whole", auto: false, wide: true };
  return { zone: "whole", auto: input.autoSearch ?? VISUAL_CAPTURE_AUTO_SEARCH };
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
