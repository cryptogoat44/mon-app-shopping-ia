// Build 9, lot 7a : les textes de la capture reçue de la recherche d'image
// d'iOS — la phrase franche de « Entourez la pièce » (iOS a envoyé tout
// l'écran) et la ligne locale de « Votre pièce » (appui
// long, pour que le fondateur la photographie : rien n'est envoyé). Logique
// pure, testée. Imports relatifs : fichier testé par vitest.
import { getActiveLocale, t } from "../i18n";
import type { VisualCaptureFacts, VisualCaptureSent } from "./visual-search-link";

/** La phrase sous « Entourez la pièce » quand toute l'image a été choisie pour une capture d'iOS : « iOS a envoyé tout
 * l'écran… » ; sans cas connu (variante éteinte « capture large » du build 6), la phrase d'alors. */
export function visualCaptureCaption(sent: VisualCaptureSent | null | undefined): string {
  return sent === "full_screen" ? t.targeting.captureFullScreen : t.targeting.captureCaption;
}

/** Un nombre de pixels, groupé par milliers à la façon de la langue (« 1 260 », « 1,260 ») ; insécable en français. */
export function formatPixels(value: number, locale: "fr" | "en" = getActiveLocale()): string {
  const digits = String(Math.max(0, Math.round(value)));
  const separator = locale === "fr" ? "\u00a0" : ",";
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, separator);
}

const sizeText = (size: { width: number; height: number }, locale: "fr" | "en") => `${formatPixels(size.width, locale)} × ${formatPixels(size.height, locale)}`;

/** « Reçu d'iOS : 1 260 × 2 574 px · écran 1 260 × 2 736 · appel 1 sur 2 » (les valeurs réelles : la taille
 * d'origine de l'image de la ligne touchée, l'écran, le rang de son appel d'iOS et le nombre d'appels) ; taille
 * d'origine inconnue (ancien Swift, petit fichier abîmé) : on le dit, avec l'écran. Mots d'iOS connus : une deuxième
 * ligne, « Mots d'iOS : bag, handbag » ou « Mots d'iOS : aucun » — affichée sur le téléphone, jamais envoyée. */
export function visualCaptureDiagnostic(facts: VisualCaptureFacts, locale: "fr" | "en" = getActiveLocale()): string {
  const screen = sizeText(facts.screen, locale);
  const first = facts.original ? t.result.captureReceived(sizeText(facts.original, locale), screen, facts.call, facts.calls) : t.result.captureReceivedUnknown(screen);
  if (!facts.words) return first;
  return `${first}\n${facts.words.length > 0 ? t.result.captureWords(facts.words.join(", ")) : t.result.captureWordsNone}`;
}
