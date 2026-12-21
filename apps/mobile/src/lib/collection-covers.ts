// Les vignettes d'une carte de la rangée « Mes collections » (components/wishlist-collections-row.tsx ; croquis 57
// « Les Collections dans Envies », validé par le fondateur le 16 décembre 2026) : les images des premières envies de la
// collection, dans son ordre, en 2 × 2. Logique pure, testée (tests/envies-collections.test.ts) ; aucun import de
// React Native ni de l'app.

/** Les cases de la carte (2 × 2). */
export const COLLECTION_COVER_CELLS = 4;
/** Les collections dont les vignettes sont lues (une première page chacune) : les premières de la rangée ; au-delà, des
 * cases unies (la rangée en montre quatre à l'écran ; jamais des dizaines d'appels d'un coup). */
export const COLLECTION_COVERS_READ_MAX = 12;

/** Les adresses des vignettes : les images des premières envies (une envie sans image est sautée), quatre au plus. */
export function collectionCoverUrls(items: readonly { imageUrl?: string | null }[]): string[] {
  const urls: string[] = [];
  for (const item of items) {
    const url = typeof item.imageUrl === "string" ? item.imageUrl.trim() : "";
    if (url) urls.push(url);
    if (urls.length === COLLECTION_COVER_CELLS) break;
  }
  return urls;
}
