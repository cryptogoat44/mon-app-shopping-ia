// L'attente qui se remplit (build 8, lot « attente », temps 2 et 3 ; étude etude-attente-progressive.md § 4, planche
// validée par le fondateur). La page de résultats paraît dès la réponse de Google (temps 2) ; quelques secondes plus
// tard, les autres boutiques arrivent (temps 3). Pendant le temps 2, rien de ce qu'elles pourraient démentir n'est
// écrit : ni « N offres · à partir de … », ni « Le moins cher » (ni « Le plus cher »). La ligne grise, sous les
// pastilles, dit « Recherche dans d'autres boutiques… » et garde la hauteur de deux lignes, comme le squelette de
// l'attente : la page ne remonte plus sous le calque d'entrée (fin de l'écart 2 du build 7), et rien ne saute quand
// la ligne passe, en un seul fondu, au verdict ou au résumé des prix désormais juste.
// Logique pure, testée (tests/attente-progressive.test.ts). Imports relatifs : vitest.
import type { SpotResult } from "../api/types";
import { shopsPending } from "./spot-shops";

/** Ce que dit la ligne grise : les boutiques attendues, le verdict, le résumé des prix, ou rien. */
export type InfoLineContent = "awaited" | "verdict" | "summary" | "empty";

/** La ligne grise garde au moins deux lignes (comme le squelette : RESERVED_INFO de components/results-skeleton.tsx). */
export const INFO_LINE_MIN_LINES = 2;
/** Hauteur d'une ligne de la ligne grise (style `summary` de components/result-sort-bar.tsx, 13/18). */
export const INFO_LINE_HEIGHT = 18;
/** Le passage des boutiques attendues au verdict (ou au résumé) : un seul fondu (150 ms sous « Réduire les animations »). */
export const INFO_FADE_MS = 240;

export function infoLineContent(state: { awaited: boolean; verdict: boolean; summary: string | null }): InfoLineContent {
  if (state.awaited) return "awaited";
  if (state.verdict) return "verdict";
  return state.summary ? "summary" : "empty";
}

/** « N offres · à partir de … », « Le moins cher » et « Le plus cher » : tenus tant que les boutiques sont attendues
 * (elles peuvent faire grandir le nombre et baisser le prix). Ancien serveur, sans boutiques attendues : tout de suite. */
export function priceMarksHeld(result: Pick<SpotResult, "searchId" | "complement"> | null): boolean {
  return shopsPending(result);
}

/** Hauteur minimale de la ligne grise : deux lignes au moins (à la taille du texte de l'appareil), et jamais moins que
 * la plus haute déjà montrée pendant la visite (elle peut grandir une fois, vers le bas, jamais remonter). */
export function reservedInfoHeight(fontScale: number, tallestSeen: number): number {
  const scale = Number.isFinite(fontScale) && fontScale > 0 ? fontScale : 1;
  const seen = Number.isFinite(tallestSeen) && tallestSeen > 0 ? tallestSeen : 0;
  return Math.max(INFO_LINE_MIN_LINES * INFO_LINE_HEIGHT * scale, seen);
}

/** Le fondu de la ligne grise ne joue qu'à l'arrivée des boutiques : la clé ne change qu'à ce moment-là (les autres
 * changements de la ligne, un filtre par exemple, restent immédiats, comme avant). */
export function infoLineFadeKey(awaited: boolean): "awaited" | "arrived" {
  return awaited ? "awaited" : "arrived";
}

/** Temps 3 : à l'arrivée des boutiques, UNE annonce de VoiceOver, en file d'attente. La phrase du verdict s'annonce
 * elle-même en paraissant (components/verdict-line.tsx) ; sans verdict, le nouveau nombre de propositions est dit ici.
 * Rien quand l'écran n'est pas devant, ni sans proposition, ni hors de ce passage. */
export function shopsArrivalAnnouncement(state: { wasAwaited: boolean; awaited: boolean; verdictShown: boolean; count: number; focused: boolean }): "count" | null {
  if (!state.wasAwaited || state.awaited || state.verdictShown || !state.focused) return null;
  return state.count > 0 ? "count" : null;
}
