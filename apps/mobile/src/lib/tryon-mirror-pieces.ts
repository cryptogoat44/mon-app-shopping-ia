// Les pièces du miroir de l'essayage (croquis « miroir » et « preselection », validés par le fondateur le 30 décembre 2026) :
// « des pièces qu'on a présélectionnées pour l'essayage virtuel et qu'on peut switcher ». Celle d'où la cabine s'est ouverte
// d'abord, puis celles qu'on ajoute, 5 au plus, depuis la recherche ouverte et depuis les Envies.
// Une pièce n'est proposée que si le serveur peut la poser : il lui faut la proposition du Spotter d'où elle vient (une Envie
// reçue d'un ami n'en a pas), une image et un lien d'achat, et qu'elle se porte (lib/tryon-read.ts, tryonItemId). Le serveur
// décide en dernier : une pièce qu'il a refusée n'est plus proposée tant que l'app est ouverte.
// Le choix est retenu tant que l'app est ouverte, pour ce membre ; rien n'est écrit sur l'iPhone.
// Logique pure, testée (tests/tryon-mirror-pieces.test.ts). Imports relatifs : fichier lu par vitest.
import type { Piece, SpotResult, WishlistItem } from "../api/types";
import { formatPrice } from "./format";
import type { Locale } from "./preferences";
import { pieceToTry, type TryonPiece } from "./tryon-cabin";
import { tryonItemId } from "./tryon-read";

export const TRAY_MAX = 5;

export interface TrayPiece {
  /** La proposition du Spotter : ce que le serveur essaie. */
  itemId: string;
  piece: TryonPiece;
  /** D'où elle vient : `here`, la fiche d'où la cabine s'est ouverte. */
  from: "here" | "wish" | "result";
  /** La pièce de sa liste, pour « Garder » et « Voir chez … ». null : inconnue (fiche ouverte sans passer par une liste). */
  raw: Piece | null;
}

function trayPiece(raw: Piece, matchId: string | null, from: "wish" | "result", locale: Locale): TrayPiece | null {
  const itemId = tryonItemId({ matchId, imageUrls: [raw.imageHdUrl, raw.imageUrl], buyUrl: raw.affiliateUrl ?? raw.merchantUrl, title: raw.name });
  if (!itemId) return null;
  const price = raw.priceFrom === null ? null : formatPrice(raw.priceFrom, raw.currency, locale);
  return { itemId, from, raw, piece: pieceToTry({ name: raw.name, imageHdUrl: raw.imageHdUrl, imageUrl: raw.imageUrl, price, shop: raw.merchantName }, raw) };
}

/** Chaque proposition une seule fois, sans celles déjà vues ni celles que le serveur a refusées. */
function once(pieces: readonly (TrayPiece | null)[], seen: Set<string>): TrayPiece[] {
  return pieces.filter((piece): piece is TrayPiece => {
    if (!piece || seen.has(piece.itemId) || refused.has(piece.itemId)) return false;
    seen.add(piece.itemId);
    return true;
  });
}

const allOf = (result: SpotResult): Piece[] => [...result.pieces, ...result.similarPieces, ...(result.complement?.shopping ?? []), ...(result.complement?.words ?? [])];

/** Cette proposition est-elle de cette recherche ? */
export const inSearch = (result: SpotResult, itemId: string): boolean => allOf(result).some((piece) => piece.id === itemId);

/** La pièce de la fiche ouverte, retrouvée dans ce que l'app a déjà en mémoire. */
export function knownPiece(itemId: string, result: SpotResult | null, wishes: readonly WishlistItem[]): Pick<TrayPiece, "from" | "raw"> {
  const wish = wishes.find(({ productMatchId }) => productMatchId === itemId);
  if (wish) return { from: "wish", raw: wish };
  const found = result ? allOf(result).find((piece) => piece.real && piece.id === itemId) : undefined;
  return found ? { from: "result", raw: found } : { from: "here", raw: null };
}

export interface TrayChoices {
  /** La recherche ouverte, dans l'ordre de sa page. */
  results: TrayPiece[];
  wishes: TrayPiece[];
}

/** Ce qu'on peut mettre dans la cabine. Une pièce de la recherche déjà gardée ne paraît qu'une fois, dans la recherche ; une
 * proposition que le membre a signalée comme sans rapport n'y est pas. */
export function trayChoices(result: SpotResult | null, wishes: readonly WishlistItem[], locale: Locale): TrayChoices {
  const seen = new Set<string>();
  const found = result ? allOf(result) : [];
  return {
    results: once(
      found.filter((piece) => !piece.feedbackReason).map((piece) => trayPiece(piece, piece.real ? piece.id : null, "result", locale)),
      seen
    ),
    wishes: once(
      wishes.map((wish) => trayPiece(wish, wish.productMatchId, "wish", locale)),
      seen
    ),
  };
}

/** La cabine avec cette pièce en plus, ou en moins ; null : elle est pleine, ou c'est sa dernière pièce. */
export function toggled(tray: readonly TrayPiece[], piece: TrayPiece): TrayPiece[] | null {
  if (tray.some(({ itemId }) => itemId === piece.itemId)) return tray.length > 1 ? tray.filter(({ itemId }) => itemId !== piece.itemId) : null;
  return tray.length < TRAY_MAX ? [...tray, piece] : null;
}

// ---- Le temps que l'app est ouverte ----

let kept: { userId: string | null; tray: readonly TrayPiece[] } | null = null;
const refused = new Set<string>();

/** La cabine à l'ouverture : la pièce d'où l'on vient d'abord, puis celles choisies la fois d'avant. */
export function openTray(userId: string | null, first: TrayPiece): TrayPiece[] {
  const before = kept?.userId === userId ? kept.tray : [];
  return [first, ...before.filter((other) => other.itemId !== first.itemId && !refused.has(other.itemId))].slice(0, TRAY_MAX);
}

export function keepTray(userId: string | null, tray: readonly TrayPiece[]): void {
  kept = { userId, tray };
}

/** Le serveur ne peut pas poser cette pièce : elle quitte la cabine et n'est plus proposée. */
export function refusePiece(itemId: string): void {
  refused.add(itemId);
}
