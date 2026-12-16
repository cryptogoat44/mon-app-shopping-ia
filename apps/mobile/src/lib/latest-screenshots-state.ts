// « Vos dernières captures » (croquis 32, validé par le fondateur le 16 décembre 2026) : app iPhone seulement, sur
// accord. L'app conseille elle-même la capture d'écran (« Le plus simple : une capture d'écran ») : Spotter propose
// d'afficher les 10 dernières captures de la galerie en une rangée ; un toucher ouvre « Entourez la pièce » avec elle.
// Comme « Proposer ma dernière vidéo » (latest-video-state.ts) : une OPTION, demandée une fois sur Spotter (carte
// « Vos dernières captures, ici ? » : « Afficher » ou « Plus tard »), qui se change dans Réglages. L'accès aux photos
// n'est demandé à iOS qu'après « Afficher », et il faut l'accès COMPLET (accès limité ou refus : on le dit, avec le
// chemin vers les Réglages de l'iPhone, charte R29). Rien ne part de l'iPhone tant qu'une capture n'est pas choisie :
// les aperçus sont lus sur l'appareil (« ph://… »). Après un lien Instagram refusé, la capture faite entre-temps est
// la plus récente : elle arrive en premier, marquée « À l'instant ».
// Logique pure ici (testée) ; lecture de la galerie : latest-screenshots.ts. Imports relatifs : vitest.

/** Une capture d'écran de la galerie (métadonnées lues sur l'appareil, jamais envoyées). */
export interface LatestScreenshot {
  /** Identifiant dans la photothèque (« ph://… ») ; il sert aussi d'aperçu (expo-image). */
  id: string;
  width: number | null;
  height: number | null;
  /** Date de la capture (millisecondes), ou null. */
  createdAt: number | null;
}

/** Réponse à « Vos dernières captures, ici ? », gardée sur l'appareil, par compte. « Plus tard » garde son heure :
 * la question revient une semaine après. */
export type ScreenshotsChoice = { kind: "yes" } | { kind: "no" } | { kind: "later"; at: number };

/** Ce que Spotter montre. */
export type LatestScreenshotsState =
  /** Site, « Non » (Réglages), « Plus tard » de moins d'une semaine, ou galerie illisible : rien. */
  | { kind: "off" }
  /** Pas encore de réponse (ou « Plus tard » d'il y a une semaine) : la carte de la question. */
  | { kind: "ask" }
  /** « Afficher », mais sans l'accès complet : on dit pourquoi rien n'apparaît. */
  | { kind: "no_access"; access: "limited" | "denied" }
  /** Accès complet, mais aucune capture parmi les images récentes. */
  | { kind: "none" }
  | { kind: "ready"; shots: LatestScreenshot[] };

/** Le croquis : les 10 dernières captures. */
export const SCREENSHOTS_SHOWN = 10;
/** Images récentes relues au plus pour les trouver (les photos de l'appareil s'y mêlent) : la lecture reste courte. */
export const SCREENSHOTS_SCANNED = 60;
/** « Plus tard » : la question revient une semaine après. */
export const SCREENSHOTS_LATER_MS = 7 * 24 * 60 * 60 * 1000;
/** « À l'instant » sur l'aperçu d'une capture de moins de 5 minutes (celle faite pendant un lien refusé). */
export const SCREENSHOT_JUST_NOW_MS = 5 * 60 * 1000;

export function screenshotsChoiceKey(userId: string): string {
  return `spotto.latest-screenshots-choice.${userId}`;
}

/** « yes », « no » ou « later:<heure> » ; toute autre valeur (absente, illisible) : pas de réponse. */
export function parseScreenshotsChoice(value: string | null): ScreenshotsChoice | null {
  if (value === "yes" || value === "no") return { kind: value };
  const later = /^later:(\d{1,15})$/.exec(value ?? "");
  return later ? { kind: "later", at: Number(later[1]) } : null;
}

export function formatScreenshotsChoice(choice: ScreenshotsChoice): string {
  return choice.kind === "later" ? `later:${Math.round(choice.at)}` : choice.kind;
}

/** La question est-elle à poser ? Pas de réponse : oui ; « Plus tard » : une semaine après (une heure à venir, par
 * une horloge changée : maintenant) ; « Afficher » ou « Non » : jamais. */
export function screenshotsAskDue(choice: ScreenshotsChoice | null, now: number): boolean {
  if (choice === null) return true;
  if (choice.kind !== "later") return false;
  return choice.at > now || now - choice.at >= SCREENSHOTS_LATER_MS;
}

/** Les captures à montrer, dans l'ordre des images relues (la plus récente d'abord) : celles qu'iOS dit
 * « capture d'écran » (sous-type « screenshot »), 10 au plus. */
export function pickScreenshots<T>(images: readonly T[], subtypes: readonly (readonly string[])[]): T[] {
  return images.filter((_, index) => subtypes[index]?.includes("screenshot") ?? false).slice(0, SCREENSHOTS_SHOWN);
}

/** « À l'instant » : une capture de moins de 5 minutes. */
export function screenshotJustNow(shot: Pick<LatestScreenshot, "createdAt">, now: number): boolean {
  return shot.createdAt !== null && now >= shot.createdAt && now - shot.createdAt < SCREENSHOT_JUST_NOW_MS;
}
