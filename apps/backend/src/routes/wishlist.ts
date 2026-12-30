import type { FastifyInstance } from "fastify";
import { fetchAffiliateUrls } from "../lib/affiliateLinks.js";
import { fetchHdImageUrls } from "../lib/pieceImages.js";
import { queueMerchantImages, upgradeMerchantImageLater } from "../lib/merchantImage.js";
import { edgeColorField, queueKeptEdgeColors } from "../lib/edgeColor.js";
import { z } from "zod";
import { WISHLIST_ITEMS_MAX, type WishlistItem, type WishlistItemDetail } from "@monapp/shared-types";
import { findOwnMatch } from "../lib/ownMatches.js";
import { realPageOfListing } from "../lib/keptLink.js";
import { keptMatchIds } from "../lib/keptPieces.js";
import { DatabaseReadError, INVALID_CURSOR, INVALID_ID, cursorQuerySchema, idParamsSchema, parseInput, webUrlOrNull, webUrlSchema } from "../lib/validation.js";
import { isMemberPhoto } from "../lib/photoAddresses.js";
import { deleteWishCopy, findWishPost } from "../lib/wishShare.js";
import { collectionsReady, readCopy } from "../lib/collections.js";
import { parisDay, trackNewWish } from "../lib/wishAlerts.js";
import { searchLocaleFor } from "../lib/locale.js";
import { statsCountry } from "../lib/memberCountry.js";
import { recordWishUsage } from "../lib/usageStats/record.js";
import { env } from "../env.js";

// Liens d'une envie rangés tels que l'app les envoie : http ou https
// seulement, 2 048 caractères au plus (lib/validation.ts, webUrlSchema).
// Jamais la photo d'un membre (lib/photoAddresses.ts, isMemberPhoto).
const typedLinksSchema = z.object({ imageUrl: webUrlSchema.refine((url) => !isMemberPhoto(url)), merchantUrl: webUrlSchema.nullish() });

const WISH_TITLE_MAX = 120;

const createWishlistItemSchema = z
  .object({
    title: z.string().trim().min(1).max(WISH_TITLE_MAX),
    imageUrl: z.string(),
    reference: z.string().trim().max(120).nullish(),
    priceMin: z.number().nonnegative().nullish(),
    currency: z.string().trim().max(3).nullish(),
    merchantName: z.string().trim().max(120).nullish(),
    merchantUrl: z.string().nullish(),
    productMatchId: z.guid().nullish(),
  })
  // Liens vérifiés quand ce sont eux qui sont rangés : envie sans résultat du
  // Spotter. Avec un résultat, ceux de la base les remplacent (plus bas) et la
  // copie que l'app envoie encore n'est pas lue, comme pour POST /api/vault :
  // la refuser ferait échouer « Garder » pour un lien que personne ne range.
  .refine((body) => Boolean(body.productMatchId) || typedLinksSchema.safeParse(body).success);

const PRODUCT_MATCH_NOT_FOUND = { error: "product_match_not_found", message: "Produit introuvable." } as const;

/** Plafond d'envies par membre atteint (lot « durcissement des alertes »,
 * revue de sécurité : chaque envie a son suivi de prix et de stock ; sans
 * plafond, un script pouvait en créer des dizaines de milliers sur la même
 * pièce et faire travailler la base à chaque recherche). */
export const WISHLIST_FULL = {
  error: "wishlist_full",
  message: `Vous avez déjà ${WISHLIST_ITEMS_MAX} envies : retirez-en une pour en garder une autre.`,
} as const;

/** La personne a-t-elle déjà WISHLIST_ITEMS_MAX envies ? `matchId` : garder
 * une proposition déjà gardée ne crée rien (même envie, mise à jour) : jamais
 * refusé. Lecture impossible : DatabaseReadError (500, rien n'est créé).
 * Course connue : deux créations simultanées peuvent dépasser d'une ou deux. */
export async function wishlistFull(fastify: FastifyInstance, userId: string, matchId: string | null = null): Promise<boolean> {
  const db = fastify.supabaseAdmin;
  const { count, error } = await db.from("wishlist_items").select("id", { count: "exact", head: true }).eq("user_id", userId);
  if (error || typeof count !== "number") throw new DatabaseReadError("Nombre d'envies illisible");
  if (count < WISHLIST_ITEMS_MAX) return false;
  if (!matchId) return true;
  const { data, error: matchError } = await db.from("wishlist_items").select("id").eq("user_id", userId).eq("product_match_id", matchId).limit(1);
  if (matchError || !Array.isArray(data)) throw new DatabaseReadError("Envie déjà gardée illisible");
  return data.length === 0;
}

/** Nom de domaine d'un lien web, sans « www. » (« boutique.example ») : le
 * nom montré pour un lien dont la boutique n'est pas connue du serveur. */
export function siteNameOf(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, "").slice(0, 120) || null;
  } catch {
    return null;
  }
}

export interface WishlistItemRow {
  id: string;
  title: string;
  image_url: string;
  reference: string | null;
  price_min: string | null;
  currency: string | null;
  merchant_name: string | null;
  merchant_url: string | null;
  product_match_id: string | null;
  created_at: string;
}

export function toWishlistItem(
  row: WishlistItemRow,
  affiliateUrls: Map<string, string> = new Map(),
  imageHdUrl: string | null = null
): WishlistItem {
  return {
    id: row.id,
    title: row.title,
    // Rangée avant que ce soit refusé : la photo d'un membre n'est pas l'image d'une envie.
    imageUrl: isMemberPhoto(row.image_url) ? "" : row.image_url,
    imageHdUrl,
    reference: row.reference,
    priceMin: row.price_min !== null ? Number(row.price_min) : null,
    currency: row.currency,
    merchantName: row.merchant_name,
    // Seulement un lien web ordinaire, même pour une envie rangée plus tôt.
    merchantUrl: webUrlOrNull(row.merchant_url),
    affiliateUrl: row.product_match_id ? (affiliateUrls.get(row.product_match_id) ?? null) : null,
    productMatchId: row.product_match_id,
    createdAt: row.created_at,
  };
}

const WISHLIST_PAGE_SIZE = 24;

export default async function wishlistRoutes(fastify: FastifyInstance) {
  // Pagination par curseur (created_at du dernier objet reçu), même
  // logique que le fil et le vault.
  fastify.get("/api/wishlist", { preHandler: fastify.requireAuth }, async (request, reply) => {
    const userId = request.user!.id;
    const pageQuery = parseInput(cursorQuerySchema, request.query, reply, INVALID_CURSOR);
    if (!pageQuery) return;
    const cursorDate = pageQuery.cursor;

    let query = fastify.supabaseAdmin
      .from("wishlist_items")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(WISHLIST_PAGE_SIZE + 1);

    if (cursorDate) {
      query = query.lt("created_at", cursorDate);
    }

    const { data, error } = await query;

    if (error) {
      request.log.error({ error }, "Échec de lecture de wishlist_items");
      return reply.code(500).send({ error: "internal_error", message: "Une erreur est survenue." });
    }

    const rows = (data as WishlistItemRow[]) ?? [];
    const hasMore = rows.length > WISHLIST_PAGE_SIZE;
    const pageRows = hasMore ? rows.slice(0, WISHLIST_PAGE_SIZE) : rows;
    const nextCursor = hasMore ? (pageRows.at(-1)?.created_at ?? null) : null;

    const affiliateUrls = await fetchAffiliateUrls(
      fastify,
      pageRows.map((row) => row.product_match_id).filter((id): id is string => id !== null)
    );
    const hdUrls = await fetchHdImageUrls(fastify, pageRows);
    // Couleur des bords de la vignette, si elle est déjà mesurée (lib/edgeColor.ts, éteint par défaut).
    const items = pageRows.map((row, index) => ({ ...toWishlistItem(row, affiliateUrls, hdUrls[index]), ...edgeColorField(row.image_url) }));
    // Grandes images des pièces de la page qui n'en ont pas, mises en file
    // après la réponse (lib/merchantImage.ts, éteint par défaut ; jamais
    // d'attente ni d'échec de la liste).
    queueMerchantImages(fastify, request.log, pageRows, hdUrls);
    // Couleur des bords des vignettes pas encore mesurées, après la réponse (même règle).
    queueKeptEdgeColors(fastify, request.log, pageRows);
    return reply.send({ items, nextCursor });
  });

  fastify.post("/api/wishlist", { preHandler: fastify.requireAuth }, async (request, reply) => {
    const userId = request.user!.id;
    const parsed = createWishlistItemSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "invalid_body", message: "Données invalides." });
    }

    // Envie venue d'un résultat du Spotter : ce résultat doit venir d'une
    // recherche de cette personne (même règle que POST /api/vault), et ses
    // liens (image, marchand) sont repris de la base, jamais de la requête.
    // L'app envoie exactement ceux du résultat : rien ne change pour elle.
    // Sans résultat : les liens envoyés, vérifiés par typedLinksSchema.
    // Revue de sécurité du 12 novembre 2026 : le nom de la boutique ne vient
    // plus jamais de la requête quand un lien est rangé. Avant, un appel
    // direct pouvait ranger « Zara » avec un lien vers n'importe quel site,
    // et le bouton « Voir chez Zara » montré aux autres membres (publication,
    // message, pièce envoyée, collection) y menait. Avec un résultat : le nom
    // rangé avec ce résultat. Sans résultat (l'app n'en crée jamais) : le nom
    // de domaine du lien, pour que le bouton dise où il mène.
    // Plafond de WISHLIST_ITEMS_MAX envies par membre (garder de nouveau une
    // proposition déjà gardée reste permis : rien n'est créé).
    try {
      if (await wishlistFull(fastify, userId, parsed.data.productMatchId ?? null)) return reply.code(409).send(WISHLIST_FULL);
    } catch (error) {
      request.log.error({ error }, "Échec de lecture du nombre d'envies");
      return reply.code(500).send({ error: "internal_error", message: "Une erreur est survenue." });
    }

    let imageUrl = parsed.data.imageUrl;
    let merchantUrl = parsed.data.merchantUrl ?? null;
    let merchantName = merchantUrl === null ? (parsed.data.merchantName ?? null) : siteNameOf(merchantUrl);
    let productMatchId = parsed.data.productMatchId ?? null;
    let title = parsed.data.title;
    let priceMin = parsed.data.priceMin ?? null;
    let currency = parsed.data.currency ?? "EUR";
    if (parsed.data.productMatchId) {
      const match = await findOwnMatch(fastify, userId, parsed.data.productMatchId);
      if (!match) return reply.code(404).send(PRODUCT_MATCH_NOT_FOUND);
      imageUrl = match.imageUrl;
      merchantUrl = webUrlOrNull(match.merchantUrl);
      merchantName = match.merchantName ?? parsed.data.merchantName ?? null;
      // 30 décembre 2026 (« le lien qu'on a retenu ne renvoie pas vers la pièce ») : la carte gardée mène à une page de
      // liste reconnue à coup sûr, et la même recherche a la vraie page de la même pièce (lib/keptLink.ts) : c'est elle
      // qui est gardée, entière (photo, nom, prix, boutique et lien vont ensemble). Sinon, rien ne change ; une lecture
      // impossible ne fait jamais échouer « Garder ».
      const real = await realPageOfListing(fastify, request.log, userId, match);
      if (real) {
        productMatchId = real.id;
        title = real.product_name.trim().slice(0, WISH_TITLE_MAX);
        imageUrl = real.image_url;
        merchantUrl = webUrlOrNull(real.merchant_url);
        merchantName = real.merchant_name ?? (merchantUrl === null ? null : siteNameOf(merchantUrl));
        priceMin = real.price_min === null ? null : Number(real.price_min);
        currency = real.currency?.trim() || "EUR";
      }
    }

    const { data: inserted, error: insertError } = await fastify.supabaseAdmin
      .from("wishlist_items")
      .upsert(
        {
          user_id: userId,
          title,
          image_url: imageUrl,
          reference: parsed.data.reference ?? null,
          price_min: priceMin,
          currency,
          merchant_name: merchantName,
          merchant_url: merchantUrl,
          product_match_id: productMatchId,
        },
        { onConflict: "user_id,product_match_id" }
      )
      .select("*")
      .single();

    if (insertError || !inserted) {
      request.log.error({ insertError }, "Échec de création de wishlist_items");
      return reply.code(500).send({ error: "internal_error", message: "Une erreur est survenue." });
    }

    // Alertes prix et stock (lot 2, 0036) : le suivi de l'envie (clé « même
    // pièce », prix de référence relu dans la base). Ne fait jamais échouer
    // « Garder » ; sans 0036, rien.
    const row = inserted as WishlistItemRow;
    await trackNewWish(
      fastify,
      request.log,
      { id: row.id, userId, merchantUrl: row.merchant_url, merchantName: row.merchant_name, productMatchId: row.product_match_id },
      searchLocaleFor(request).country
    );
    // Statistiques d'usage (lib/usageStats/, éteintes par défaut) : une envie gardée de nouveau n'en est pas une nouvelle.
    if (parisDay(row.created_at) === parisDay(new Date())) recordWishUsage(fastify, userId, "envie_ajoutee", statsCountry(request), row);
    // Retours du build 2 : l'image HD du résultat d'origine dans la réponse
    // (champ déjà dans le type, ajouté : rien ne change pour une app plus
    // ancienne), relue comme pour la liste et la fiche (lib/pieceImages.ts).
    // Jamais un échec de « Garder » : sans elle, null, comme avant.
    let imageHdUrl: string | null = null;
    try {
      [imageHdUrl = null] = await fetchHdImageUrls(fastify, [row]);
    } catch (error) {
      request.log.error({ error }, "Échec de lecture de l'image HD d'une envie créée");
    }
    // Pas d'image HD : la grande image de la boutique, cherchée après la
    // réponse (lib/merchantImage.ts, éteint par défaut ; jamais un échec).
    upgradeMerchantImageLater(fastify, request.log, row, imageHdUrl);
    return reply.send(toWishlistItem(row, undefined, imageHdUrl));
  });

  // Détail d'une Envie (Lot Q, bloc 3, UX-04) — seulement la sienne. Lot 5 :
  // avec sa publication « envie » si elle a été republiée (jamais une
  // publication masquée par la modération, invisible pour son auteur aussi).
  fastify.get("/api/wishlist/:id", { preHandler: fastify.requireAuth }, async (request, reply) => {
    const params = parseInput(idParamsSchema, request.params, reply, INVALID_ID);
    if (!params) return;
    const userId = request.user!.id;

    const { data } = await fastify.supabaseAdmin
      .from("wishlist_items")
      .select("*")
      .eq("id", params.id)
      .eq("user_id", userId)
      .maybeSingle();
    if (!data) {
      return reply.code(404).send({ error: "wishlist_item_not_found", message: "Envie introuvable." });
    }
    const row = data as WishlistItemRow;
    const matchIds = row.product_match_id ? [row.product_match_id] : [];
    const [affiliateUrls, hdUrls, wishPost, inVault] = await Promise.all([
      fetchAffiliateUrls(fastify, matchIds),
      fetchHdImageUrls(fastify, [row]),
      findWishPost(fastify, row.id),
      // « Je l'ai achetée » déjà fait (depuis le résultat ou cette fiche) : « Ajoutée au Vault ».
      keptMatchIds(fastify, "vault_items", userId, matchIds),
    ]);
    const detail: WishlistItemDetail = {
      ...toWishlistItem(row, affiliateUrls, hdUrls[0] ?? null),
      ...edgeColorField(row.image_url),
      sharedPost:
        wishPost && !wishPost.hidden_at ? { id: wishPost.id, privacy: wishPost.privacy, createdAt: wishPost.created_at } : null,
      inVault: inVault.length > 0,
    };
    // Envie plus ancienne sans image HD : même recherche, après la réponse.
    upgradeMerchantImageLater(fastify, request.log, row, hdUrls[0] ?? null);
    queueKeptEdgeColors(fastify, request.log, [row]);
    return reply.send(detail);
  });

  fastify.delete("/api/wishlist/:id", { preHandler: fastify.requireAuth }, async (request, reply) => {
    const params = parseInput(idParamsSchema, request.params, reply, INVALID_ID);
    if (!params) return;
    const { id } = params;
    const userId = request.user!.id;

    // Lot 5 : sa publication « envie » est supprimée avec elle (cascade en
    // base) ; la copie de son image, rangée dans le dossier de l'auteur, aussi.
    // Lecture impossible : rien n'est supprimé, à réessayer (sinon la copie
    // publique de l'image resterait en ligne, sans plus rien pour la retrouver).
    const { data: wishPosts, error: wishPostsError } = await fastify.supabaseAdmin
      .from("posts")
      .select("media_url, media_thumb_url")
      .eq("wishlist_item_id", id)
      .eq("user_id", userId);
    if (wishPostsError) {
      request.log.error({ error: wishPostsError }, "Retrait d'une envie : sa publication est illisible");
      return reply.code(500).send({ error: "internal_error", message: "Une erreur est survenue." });
    }
    // Lot collections : l'envie quitte ses collections (cascade en base) ; la
    // copie de son image montrée aux amis, rangée chez son auteur, est effacée.
    const friendsCopy = (await collectionsReady(fastify)) ? await readCopy(fastify, userId, id) : null;

    const removal = fastify.supabaseAdmin.from("wishlist_items").delete().eq("id", id).eq("user_id", userId);
    // Statistiques d'usage allumées : la même suppression dit aussi ce qu'elle a retiré.
    const { data: removed, error } = await (env.USAGE_STATS_ENABLED ? removal.select("product_match_id, title, merchant_url, price_min, currency") : removal);
    if (error) {
      request.log.error({ error }, "Échec du retrait d'une envie");
      return reply.code(500).send({ error: "internal_error", message: "Une erreur est survenue." });
    }
    for (const post of (wishPosts as { media_url: string | null; media_thumb_url: string | null }[] | null) ?? []) {
      await deleteWishCopy(fastify, userId, [post.media_url, post.media_thumb_url]);
    }
    if (friendsCopy) await deleteWishCopy(fastify, userId, [friendsCopy.image_url, friendsCopy.image_thumb_url]);
    const [gone] = removed ?? [];
    if (gone) recordWishUsage(fastify, userId, "envie_retiree", statsCountry(request), gone);

    return reply.code(204).send();
  });
}
