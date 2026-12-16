// Croquis 44 « Un historique qui raconte » (validé par le fondateur le 16 décembre 2026 ; analyse « expérience » n° 24) :
// chaque case de « Récemment spottées » montre son prix et où elle en est. Rien de nouveau n'est demandé au serveur :
// - « Nouveau » : la recherche a abouti pendant que vous naviguiez (croquis 45, lib/background-search.ts), pas encore ouverte ;
// - « Achetée » : sa pièce est dans Mes achats (l'historique d'un serveur récent le dit, GET /api/searches) ;
// - « −20 % » : une baisse de prix de son Envie, la nouveauté des alertes déjà lue pour les pastilles de la barre du bas
//   (GET /api/alerts/news, lib/use-wish-alert-news.ts) ; l'écart avec VOTRE seuil, comme dans Activité ;
// - « Gardée » : sa pièce est dans vos Envies (l'historique le dit), ou vous venez de la garder depuis la case.
// Une seule mention à la fois, dans cet ordre. Rien de connu (serveur plus ancien) : aucune mention, jamais un faux
// « non ». Le prix : celui de la proposition ; avec une baisse, le prix vu aujourd'hui (celui que dit « −20 % »).
// Logique sans écran, testée (tests/historique-tuiles.test.ts). Imports relatifs : fichier lu par vitest.
import type { WishAlertNews } from "@monapp/shared-types";
import type { Piece } from "../api/types";
import { t } from "../i18n";
import { formatPrice } from "./format";
import type { Locale } from "./preferences";
import { dropPercent } from "./wish-alert-news";

export type RecentTileState =
  | { kind: "new" }
  | { kind: "bought" }
  | { kind: "drop"; percent: number; price: number; currency: string }
  | { kind: "kept" };

/** Ce que l'app sait d'une case. */
export interface RecentTileFacts {
  /** Arrivée pendant la navigation, pas encore ouverte. */
  fresh: boolean;
  kept: boolean;
  bought: boolean;
  /** La nouveauté « baisse de prix » de son Envie, s'il y en a une (priceDropFor). */
  drop: WishAlertNews | null;
}

/** La baisse de prix de la pièce de la case : la nouveauté de son Envie, reconnue par la proposition d'origine
 * (`productMatchId`, donné par un serveur récent ; sans lui, aucune). */
export function priceDropFor(news: readonly WishAlertNews[], matchId: string): WishAlertNews | null {
  return news.find((item) => item.kind === "price_drop" && item.productMatchId === matchId) ?? null;
}

export function recentTileState(facts: RecentTileFacts): RecentTileState | null {
  if (facts.fresh) return { kind: "new" };
  if (facts.bought) return { kind: "bought" };
  const drop = facts.drop;
  const percent = drop ? dropPercent(drop) : null;
  if (drop && percent !== null && drop.price !== null && drop.currency !== null) return { kind: "drop", percent, price: drop.price, currency: drop.currency };
  // Une baisse trop petite pour être dite (moins de 1 %) : l'Envie existe, la case reste « Gardée ».
  if (facts.kept || drop) return { kind: "kept" };
  return null;
}

/** Le libellé écrit sur la pastille de la case. */
export function recentTileBadge(state: RecentTileState): string {
  switch (state.kind) {
    case "new":
      return t.retrouverPieces.tileNew;
    case "bought":
      return t.retrouverPieces.tileBought;
    case "drop":
      return t.retrouverPieces.tileDrop(state.percent);
    case "kept":
      return t.result.kept;
  }
}

/** Ce que VoiceOver lit de la mention (« Baisse de prix de 20 % » plutôt que « moins 20 pour cent »). */
export function recentTileSpoken(state: RecentTileState): string {
  return state.kind === "drop" ? t.retrouverPieces.tileDropSpoken(state.percent) : recentTileBadge(state);
}

/** Le prix écrit sur la case, dans la langue de l'app ; null : aucun prix connu (rien d'écrit). */
export function recentTilePrice(piece: Pick<Piece, "priceFrom" | "currency">, state: RecentTileState | null, locale: Locale): string | null {
  if (state?.kind === "drop") return formatPrice(state.price, state.currency, locale);
  return typeof piece.priceFrom === "number" && piece.priceFrom > 0 ? formatPrice(piece.priceFrom, piece.currency, locale) : null;
}
