// « Coller » sur l'accueil (lot « simplicité », retours du build 4) : le
// fondateur a confirmé le 30 novembre qu'iOS lui demande « Autoriser le
// collage » à chaque toucher. Sur iPhone (iOS 16 et suivants), le bouton
// « Coller » d'Apple (`ClipboardPasteButton` d'expo-clipboard, UIPasteControl)
// colle sans cette question ; partout ailleurs, le bouton d'aujourd'hui.
// Logique pure, testée. Imports relatifs : fichier testé par vitest.
import { detectLink } from "./link-detection";
import { ACCESSIBILITY_TEXT_SCALE_FROM } from "./text-fit";

/** Le bouton « Coller » d'Apple sur iPhone. À `false` : le bouton d'aujourd'hui, partout
 * (à éteindre ici si le bouton d'Apple déçoit sur le téléphone du fondateur). */
export const PASTE_BUTTON_APPLE = true;

/** Types que le bouton d'Apple accepte : un lien copié comme texte ou comme URL. */
export const APPLE_PASTE_TYPES: ("plain-text" | "url")[] = ["plain-text", "url"];

/** Le bouton d'Apple seulement sur l'app iPhone, quand le module dit qu'il existe
 * (`Clipboard.isPasteButtonAvailable`) et que la constante l'autorise.
 * Jamais aux tailles d'accessibilité du texte (recette au simulateur du 24 décembre 2026, dès AX1 : un rectangle bleu
 * vide, qui ne répond pas). Son mot grandit avec le texte de l'iPhone, sans plafond possible ; quand il ne tient plus dans
 * ses 112 points, iOS vide le bouton et le bloque. Le nôtre prend sa place : iOS demande alors « Autoriser le collage ». */
export function showApplePasteButton(os: string, available: boolean, fontScale: number, enabled: boolean = PASTE_BUTTON_APPLE): boolean {
  return enabled && os === "ios" && available === true && !(fontScale >= ACCESSIBILITY_TEXT_SCALE_FROM);
}

/** Ce que le bouton d'Apple a collé : le texte d'un événement « text » ; rien pour une image. */
export function applePastedText(data: { type: string; text?: unknown }): string {
  return data.type === "text" && typeof data.text === "string" ? data.text : "";
}

/** Pourquoi le texte collé n'ouvre rien : « refused » quand la lecture du
 * presse-papiers par le bouton d'aujourd'hui rend un texte vide sur iPhone
 * (le membre n'a pas touché « Autoriser ») ; « empty » quand il n'y a pas de
 * lien ; null quand il y a un lien. `iosMayAsk` : lu par l'app elle-même sur
 * iPhone (iOS peut avoir posé sa question) — jamais pour le bouton d'Apple. */
export function pasteProblem(text: string, iosMayAsk: boolean): "refused" | "empty" | null {
  if (!text) return iosMayAsk ? "refused" : "empty";
  return detectLink(text).kind === "not_a_link" ? "empty" : null;
}
