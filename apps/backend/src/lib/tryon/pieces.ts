// Les pièces d'un essai envoyé à un ami ou publié dans le Fil. L'app ne les
// donne jamais : ce sont celles de l'essai (lib/tryon/ownResult.ts), relues
// parmi les résultats des recherches du membre, puis recopiées. La copie garde
// le titre, le prix et la boutique vus ce jour-là, une copie de l'image dans
// le dossier du membre, et le lien DIRECT de la boutique (jamais un lien
// affilié : il se pose à l'envoi de la réponse, lib/affiliation/replyLinks.ts).
import type { FastifyBaseLogger, FastifyInstance } from "fastify";
import { matchCard, type AttachedCard } from "../messaging.js";
import { findOwnMatchRow } from "../ownMatches.js";
import { copyWishImage, deleteWishCopy } from "../wishShare.js";
import type { SharedPiece } from "./shares.js";

/** Une image rangée dans le dossier du membre, en deux tailles. */
export interface ImageCopy {
  url: string;
  thumbUrl: string;
}

export const copyUrls = (copies: readonly ImageCopy[]): string[] => copies.flatMap((copy) => [copy.url, copy.thumbUrl]);

/** Les cartes de ces pièces, dans l'ordre ; null dès qu'une seule n'est plus
 * un résultat d'une recherche de `userId`, ou n'a rien à montrer. */
export async function ownPieceCards(fastify: FastifyInstance, userId: string, itemIds: readonly string[]): Promise<AttachedCard[] | null> {
  const cards: AttachedCard[] = [];
  for (const itemId of itemIds) {
    const match = await findOwnMatchRow(fastify, userId, itemId);
    const card = match ? matchCard(match) : null;
    if (!card) return null;
    cards.push(card);
  }
  return cards;
}

/** Copie l'image de chaque carte dans le dossier de `userId`, dans l'ordre :
 * toutes, ou aucune (les copies déjà faites sont effacées, puis l'erreur
 * repart : WishImageError quand l'image d'une pièce n'est plus lisible). */
export async function copyCardImages(fastify: FastifyInstance, log: FastifyBaseLogger, userId: string, cards: readonly AttachedCard[]): Promise<ImageCopy[]> {
  const copies: ImageCopy[] = [];
  try {
    for (const card of cards) copies.push(await copyWishImage(fastify, log, userId, card.imageSource));
  } catch (error) {
    await deleteWishCopy(fastify, userId, copyUrls(copies));
    throw error;
  }
  return copies;
}

/** Les pièces telles que la base les garde (tryon_shares, post_tryons). */
export function toSharedPieces(cards: readonly AttachedCard[], copies: readonly ImageCopy[]): SharedPiece[] {
  return cards.map(({ columns }, index) => ({
    title: columns.wish_title,
    imageUrl: copies[index]!.url,
    imageThumbUrl: copies[index]!.thumbUrl,
    merchantName: columns.wish_merchant_name,
    merchantUrl: columns.wish_merchant_url,
    productMatchId: columns.wish_product_match_id,
    priceMin: columns.wish_price_min === null ? null : Number(columns.wish_price_min),
    currency: columns.wish_currency,
  }));
}
