// Affiliation : le lien affilié est posé ICI, au moment d'envoyer la réponse,
// et nulle part ailleurs. La base, les caches communs à tous les membres et
// les pages partagées ne voient donc jamais que le lien direct de la boutique :
// aucun lien ne casse le jour où un programme s'arrête, et une envie gardée
// garde sa vraie adresse (alertes de prix comprises).
//
// Deux formes de pièces dans les réponses de l'app, reconnues à leurs champs :
// - `merchantUrl` et `affiliateUrl` (Résultat, Envies, Mes achats) : seul
//   `affiliateUrl` change ;
// - `merchantUrl` et `isAffiliate: false` (publications, messages,
//   collections, vidéos) : le lien à ouvrir change, `isAffiliate` devient vrai
//   (la mention « Lien affilié » suit, sur toutes les versions de l'app) et
//   `directUrl` garde le lien de la boutique, pour le partage.
// Tout le reste passe sans être touché ; rien n'est modifié sur place.
//
// Conditions : interrupteur allumé (sinon ce fichier n'est même pas branché),
// membre connecté qui a accepté, programme actif pour ce site (programmes.ts).
// Un visiteur sans compte (page look) reçoit toujours le lien direct.
// Les liens portent la référence des récompenses du membre (rewards.ts) et
// celle de la pièce (pieceReference.ts, avec la migration 0068) : elles ne vont
// que dans SA réponse, jamais dans la base ni dans un cache commun.
import type { FastifyInstance } from "fastify";
import { affiliateChoice } from "./consent.js";
import { activeProgrammes, affiliateLinkFor } from "./programmes.js";
import { pieceReference } from "./pieceReference.js";
import { purchasesReady } from "./purchases.js";
import { rewardReference } from "./rewards.js";

/** `matchId` : la proposition à qui est ce lien, quand la réponse la dit. */
type LinkFor = (merchantUrl: string, matchId: string | null) => string | null;
type Fields = Record<string, unknown>;

/** La proposition d'une pièce : son `productMatchId`, ou son propre numéro sur l'écran Résultat (les deux liens, sans `productMatchId`). */
function matchOf(piece: Fields): string | null {
  const id = "productMatchId" in piece ? piece.productMatchId : "affiliateUrl" in piece ? piece.id : null;
  return typeof id === "string" ? id : null;
}

/** La même réponse, avec les liens affiliés possibles ; le même objet s'il n'y en a aucun. */
export function withAffiliateLinks<T>(payload: T, linkFor: LinkFor = (shop) => affiliateLinkFor(shop)): T {
  return walk(payload, linkFor) as T;
}

function walk(value: unknown, linkFor: LinkFor): unknown {
  if (Array.isArray(value)) {
    let changed: unknown[] | null = null;
    value.forEach((entry, index) => {
      const next = walk(entry, linkFor);
      if (next !== entry) (changed ??= [...value])[index] = next;
    });
    return changed ?? value;
  }
  if (!value || typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype) return value;
  const source = value as Fields;
  let changed: Fields | null = null;
  for (const [key, entry] of Object.entries(source)) {
    if (!entry || typeof entry !== "object") continue;
    const next = walk(entry, linkFor);
    if (next !== entry) (changed ??= { ...source })[key] = next;
  }
  const shop = source.merchantUrl;
  if (typeof shop !== "string") return changed ?? value;
  // Un lien déjà différent de celui de la boutique n'est jamais remplacé.
  const direct = "affiliateUrl" in source ? source.affiliateUrl === null || source.affiliateUrl === shop : source.isAffiliate === false;
  const link = direct ? linkFor(shop, matchOf(source)) : null;
  if (link === null) return changed ?? value;
  return "affiliateUrl" in source ? { ...source, ...changed, affiliateUrl: link } : { ...source, ...changed, merchantUrl: link, isAffiliate: true, directUrl: shop };
}

/** Branche la pose des liens sur toutes les réponses (app.ts, seulement si AFFILIATE_ENABLED). */
export function addAffiliateLinksToReplies(fastify: FastifyInstance): void {
  fastify.addHook("preSerialization", async (request, reply, payload) => {
    if (!request.user || reply.statusCode >= 400 || activeProgrammes().length === 0) return payload;
    const linked = withAffiliateLinks(payload);
    // Aucune boutique affiliée dans cette réponse : rien à lire dans la base.
    if (linked === payload) return payload;
    try {
      if ((await affiliateChoice(fastify, request.user.id)) !== "granted") return payload;
      const reference = await rewardReference(fastify, request.user.id);
      if (reference === null) return linked;
      const withPiece = await purchasesReady(fastify);
      return withAffiliateLinks(payload, (shop, matchId) => affiliateLinkFor(shop, undefined, reference, withPiece && matchId ? pieceReference(matchId, reference) : null));
    } catch {
      return payload;
    }
  });
}
