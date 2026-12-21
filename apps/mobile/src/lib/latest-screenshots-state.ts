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
// Retours du fondateur sur le build 11 (16 décembre 2026, point 1 : « impossible de retirer une capture de la rangée,
// ni de masquer la rangée ») : l'appui long sur une capture propose « Masquer cette capture » — elle quitte la rangée
// sur CET appareil seulement, pour ce compte (la liste des captures masquées est gardée sur l'appareil, comme la
// réponse) ; rien n'est supprimé de la photothèque. La capture suivante prend sa place (10 au plus, toujours).
// « Réafficher les captures masquées » (le « ••• » de la rangée) vide cette liste.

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
  /** `hiddenCount` : captures masquées parmi les images relues (« Réafficher les captures masquées » n'est proposé
   * que s'il y en a). */
  | { kind: "ready"; shots: LatestScreenshot[]; hiddenCount: number };

/** Le croquis : les 10 dernières captures. */
export const SCREENSHOTS_SHOWN = 10;
/** Images récentes relues au plus pour les trouver (les photos de l'appareil s'y mêlent) : la lecture reste courte. */
export const SCREENSHOTS_SCANNED = 60;
/** « Plus tard » : la question revient une semaine après. */
export const SCREENSHOTS_LATER_MS = 7 * 24 * 60 * 60 * 1000;
/** « À l'instant » sur l'aperçu d'une capture de moins de 5 minutes (celle faite pendant un lien refusé). */
export const SCREENSHOT_JUST_NOW_MS = 5 * 60 * 1000;

/** Captures masquées gardées au plus (les plus récemment masquées) : bien plus que les images relues, la liste reste
 * courte sur l'appareil. */
export const SCREENSHOTS_HIDDEN_MAX = 100;

export function screenshotsChoiceKey(userId: string): string {
  return `spotto.latest-screenshots-choice.${userId}`;
}

/** Les captures masquées de ce compte, sur cet appareil (identifiants de la photothèque, jamais envoyés). */
export function screenshotsHiddenKey(userId: string): string {
  return `spotto.latest-screenshots-hidden.${userId}`;
}

/** La liste gardée (JSON, des identifiants) ; absente ou illisible : aucune capture masquée. */
export function parseHiddenScreenshots(value: string | null): string[] {
  if (value === null) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string" && id.length > 0) : [];
  } catch {
    return [];
  }
}

/** La liste après « Masquer cette capture » : une seule fois chacune, la dernière masquée à la fin, les plus anciennes
 * oubliées au-delà de SCREENSHOTS_HIDDEN_MAX. */
export function withHiddenScreenshot(hidden: readonly string[], id: string): string[] {
  return [...hidden.filter((other) => other !== id), id].slice(-SCREENSHOTS_HIDDEN_MAX);
}

/** Les images relues, sans les captures masquées, et combien l'étaient. */
export function withoutHiddenScreenshots<T extends { id: string }>(images: readonly T[], hidden: readonly string[]): { visible: T[]; hiddenCount: number } {
  const masked = new Set(hidden);
  const visible = images.filter((image) => !masked.has(image.id));
  return { visible, hiddenCount: images.length - visible.length };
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
