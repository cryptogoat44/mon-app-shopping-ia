import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { MERCHANT_LINK_CONTEXTS, PRIVACY_LEVELS, type ProductMatchOfferResponse, type ProductMatchPhotosResponse } from "@monapp/shared-types";
import { fetchBlockedUserIds } from "../lib/blocks.js";
import { DatabaseReadError, INVALID_ID, idParamsSchema, parseDbRows, parseInput } from "../lib/validation.js";
import { shownPosts } from "../lib/visibility.js";
import { postVisibleTo, readAudience } from "../lib/audience.js";
import { PRODUCT_MATCH_NOT_FOUND, findOwnMatch, findOwnMatchRow } from "../lib/ownMatches.js";
import { merchantGalleryEnabled, merchantPageFactsEnabled } from "../lib/merchantImage.js";
import { productMatchGallery } from "../lib/merchantGallery.js";
import { linkIssue } from "../lib/resultLinks.js";
import { cardPageFacts, shopOfferFor } from "../lib/shopFacts.js";
import { searchLocaleFor } from "../lib/locale.js";
import { statsCountry } from "../lib/memberCountry.js";
import { affiliateChoice } from "../lib/affiliation/consent.js";
import { affiliateLinkFor } from "../lib/affiliation/programmes.js";
import { namesSensitivePiece } from "../lib/usageStats/neverRecorded.js";
import { recordUsage } from "../lib/usageStats/record.js";
import { consumeRateLimit } from "../plugins/rateLimit.js";
import { env } from "../env.js";

const TAGGING_POST_ROWS = z.array(z.object({ user_id: z.guid(), privacy: z.enum(PRIVACY_LEVELS) }));

const clickBodySchema = z.object({ context: z.enum(MERCHANT_LINK_CONTEXTS).optional() }).optional();

async function isOwnSearchMatch(fastify: FastifyInstance, searchId: string, userId: string): Promise<boolean> {
  const { data, error } = await fastify.supabaseAdmin
    .from("product_searches")
    .select("id")
    .eq("id", searchId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new DatabaseReadError("Recherche d'un produit : lecture impossible");
  return !!data;
}

const ID_ROWS = z.array(z.object({ id: z.guid() }));
const SENDER_ROWS = z.array(z.object({ sender_id: z.guid() }));

/** Publications qui montrent ce produit : pièce taguée, ou publication
 * « envie » (lot 5) dont l'envie vient de ce résultat. */
async function postsShowingMatch(fastify: FastifyInstance, matchId: string): Promise<string[]> {
  const [{ data: tags }, wishes] = await Promise.all([
    fastify.supabaseAdmin.from("post_tagged_pieces").select("post_id").eq("product_match_id", matchId),
    fastify.supabaseAdmin.from("wishlist_items").select("id").eq("product_match_id", matchId),
  ]);
  const wishIds = parseDbRows(ID_ROWS, wishes, "Envies d'un produit").map((w) => w.id);
  const wishPosts =
    wishIds.length > 0
      ? parseDbRows(ID_ROWS, await fastify.supabaseAdmin.from("posts").select("id").in("wishlist_item_id", wishIds), "Publications « envie » d'un produit")
      : [];
  return [...new Set([...(tags ?? []).map((t) => t.post_id as string), ...wishPosts.map((p) => p.id)])];
}

/** Vrai si `viewerId` a reçu ce produit d'une autre personne (lot 5) : pièce
 * non masquée, d'un compte qui n'est pas en blocage avec lui. */
async function isInReceivedPiece(fastify: FastifyInstance, matchId: string, viewerId: string): Promise<boolean> {
  const senders = parseDbRows(
    SENDER_ROWS,
    await fastify.supabaseAdmin
      .from("piece_sends")
      .select("sender_id")
      .eq("product_match_id", matchId)
      .eq("recipient_id", viewerId)
      .is("hidden_at", null),
    "Pièces reçues d'un produit"
  );
  if (senders.length === 0) return false;
  const blocked = await fetchBlockedUserIds(fastify, viewerId);
  return senders.some((s) => !blocked.has(s.sender_id));
}

/** Vrai si le produit est montré dans au moins une publication visible par
 * `viewerId`, selon les mêmes règles que le fil (lib/audience.ts) : la
 * sienne, ou une publication publique, ou "abonnés" d'un compte qu'il suit —
 * jamais une publication privée d'un autre, jamais en cas de blocage, jamais
 * celle d'un compte privé dont il n'est pas un abonné accepté. */
async function isTaggedInVisiblePost(fastify: FastifyInstance, matchId: string, viewerId: string): Promise<boolean> {
  const postIds = await postsShowingMatch(fastify, matchId);
  if (postIds.length === 0) return false;

  // Jamais une publication masquée par la modération (lib/visibility.ts).
  const candidates = parseDbRows(
    TAGGING_POST_ROWS,
    await shownPosts(fastify, "user_id, privacy").in("id", postIds),
    "Publications d'une pièce taguée"
  );
  if (candidates.some((p) => p.user_id === viewerId)) return true;
  if (candidates.length === 0) return false;

  const audiences = await readAudience(
    fastify,
    viewerId,
    candidates.map((p) => p.user_id),
    { suspended: false, requested: false }
  );
  return candidates.some((p) => {
    const audience = audiences.get(p.user_id);
    return audience !== undefined && postVisibleTo(audience, p.privacy);
  });
}

const HD_IMAGE_ROW = z.object({ image_hd_url: z.string().nullable(), price_min: z.union([z.number(), z.string()]).nullable().optional() });

/** Aucune galerie : la réponse de toutes les difficultés (jamais une erreur visible). */
const NO_PHOTOS: ProductMatchPhotosResponse = { photos: [] };

/** Aucun prix lu : la réponse de toutes les difficultés (retours du build 5). */
const NO_OFFER: ProductMatchOfferResponse = { offer: null };

export default async function productMatchesRoutes(fastify: FastifyInstance) {
  // Galerie d'une pièce (retours du build 4, lib/merchantGallery.ts) : les
  // autres photos d'un résultat d'une recherche de la personne, lues sur la
  // page publique de la boutique. Interrupteur éteint : « aucune photo », sans
  // lire ni la base ni aucune page. Allumé : 404 identique pour un résultat
  // inexistant ou d'une autre personne ; toute autre difficulté (limite du
  // membre, page de Google, page illisible, délai, plafond, base indisponible) :
  // 200 « aucune photo ».
  fastify.get(
    "/api/product-matches/:id/photos",
    { preHandler: fastify.requireAuth, config: { rateLimitName: "productMatchPhotos" as const } },
    async (request, reply) => {
      const params = parseInput(idParamsSchema, request.params, reply, INVALID_ID);
      if (!params) return;
      if (!merchantGalleryEnabled()) return reply.send(NO_PHOTOS);
      if (!consumeRateLimit(request, "productMatchPhotos")) return reply.send(NO_PHOTOS);
      let match: Awaited<ReturnType<typeof findOwnMatch>>;
      let imageHdUrl: string | null = null;
      let priceMin: number | null = null;
      try {
        match = await findOwnMatch(fastify, request.user!.id, params.id);
        if (match) {
          const row = HD_IMAGE_ROW.safeParse(
            (await fastify.supabaseAdmin.from("product_matches").select(merchantPageFactsEnabled() ? "image_hd_url, price_min" : "image_hd_url").eq("id", params.id).maybeSingle()).data
          );
          imageHdUrl = row.success ? row.data.image_hd_url : null;
          // Interrupteur des faits : un prix de Google connu, ou illisible, ne laisse passer aucun prix lu.
          const price = row.success ? (row.data.price_min ?? null) : 0;
          priceMin = price === null ? null : Number(price);
        }
      } catch {
        return reply.send(NO_PHOTOS);
      }
      if (!match) return reply.code(404).send(PRODUCT_MATCH_NOT_FOUND);
      // Lien vérifié et reconnu mauvais (lib/resultLinks.ts) : les photos et le prix de cette page seraient ceux d'une autre pièce.
      if (linkIssue(match.merchantUrl) !== null) return reply.send(NO_PHOTOS);
      const country = searchLocaleFor(request).country;
      const gallery = await productMatchGallery({ merchantUrl: match.merchantUrl, imageUrl: match.imageUrl, imageHdUrl, priceMin }, request.log, country).catch(
        (): ProductMatchPhotosResponse => NO_PHOTOS
      );
      // Retours du build 5 : l'image principale vérifiée devient la grande
      // image du résultat s'il n'en avait pas (même règle qu'après la
      // recherche : colonne vide seulement, jamais la vignette elle-même).
      if (gallery.image && !imageHdUrl && gallery.image.url !== match.imageUrl) {
        const { error } = await fastify.supabaseAdmin
          .from("product_matches")
          .update({ image_hd_url: gallery.image.url })
          .eq("id", params.id)
          .is("image_hd_url", null)
          .neq("image_url", gallery.image.url);
        if (error) request.log.warn({ code: error.code ?? null }, "Grande image de la galerie : écriture impossible");
      }
      return reply.send(gallery satisfies ProductMatchPhotosResponse);
    }
  );

  // Prix lu sur la page de la boutique pour une carte affichée SANS prix
  // (retours du build 5, lib/shopFacts.ts). Interrupteur
  // MERCHANT_PAGE_FACTS_ENABLED éteint : « aucun prix », sans lire ni la base
  // ni aucune page. Allumé : 404 identique pour un résultat inexistant ou
  // d'une autre personne ; toute autre difficulté (limite du membre, résultat
  // qui a déjà un prix, page de Google, page illisible, boutique en pause,
  // devise non montrée, lien reconnu mauvais, prix ambigu, plafonds, base indisponible) : 200
  // « aucun prix ».
  fastify.get(
    "/api/product-matches/:id/offer",
    { preHandler: fastify.requireAuth, config: { rateLimitName: "productMatchOffer" as const } },
    async (request, reply) => {
      const params = parseInput(idParamsSchema, request.params, reply, INVALID_ID);
      if (!params) return;
      if (!merchantPageFactsEnabled()) return reply.send(NO_OFFER);
      if (!consumeRateLimit(request, "productMatchOffer")) return reply.send(NO_OFFER);
      let match: Awaited<ReturnType<typeof findOwnMatchRow>>;
      try {
        match = await findOwnMatchRow(fastify, request.user!.id, params.id);
      } catch {
        return reply.send(NO_OFFER);
      }
      if (!match) return reply.code(404).send(PRODUCT_MATCH_NOT_FOUND);
      const priceMin = match.price_min === null ? null : Number(match.price_min);
      if (priceMin !== null || !match.merchant_url || linkIssue(match.merchant_url) !== null) return reply.send(NO_OFFER);
      const page = await cardPageFacts(match.merchant_url, match.search_id, request.log).catch(() => null);
      const offer = shopOfferFor(page, searchLocaleFor(request).country, { priceMin });
      return reply.send({ offer } satisfies ProductMatchOfferResponse);
    }
  );

  // Renvoie l'adresse de la boutique à ouvrir. Décision du fondateur sur l'avis
  // de l'avocat (30 décembre 2026, points 9 et 10) : ce qui reste écrit dépend
  // des accords du membre, et le type de son téléphone n'est plus jamais lu.
  // - Aucun accord : RIEN dans la base. Le journal garde la route et le code de
  //   la réponse (lib/logPrivacy.ts), et une panne y est notée sans la pièce ni
  //   le membre : de quoi ouvrir le lien et repérer une panne, rien d'autre.
  // - Accord d'affiliation (Réglages → Vos achats), boutique à programme : le
  //   lien, le membre et la date, que lib/affiliation/purchases.ts relit pour
  //   savoir s'il a ouvert une autre pièce de cette boutique. Ni l'écran d'où il
  //   a cliqué, ni l'appareil. Jamais une pièce de listes/piecesJamaisNotees.ts
  //   (point 16) : l'achat, lui, se retrouve par la référence du lien.
  // - Accord « quelles pièces plaisent » : la statistique (lib/usageStats/).
  fastify.post("/api/product-matches/:id/click", { preHandler: fastify.requireAuth }, async (request, reply) => {
    const params = parseInput(idParamsSchema, request.params, reply, INVALID_ID);
    if (!params) return;
    const { id } = params;
    const userId = request.user!.id;
    const parsedBody = clickBodySchema.safeParse(request.body);
    if (!parsedBody.success) {
      return reply.code(400).send({ error: "invalid_body", message: "Contexte de clic invalide." });
    }

    const { data: match, error: matchError } = await fastify.supabaseAdmin
      .from("product_matches")
      .select("id, search_id, product_name, merchant_url")
      .eq("id", id)
      .single();

    if (matchError || !match) {
      return reply.code(404).send({ error: "match_not_found", message: "Produit introuvable." });
    }

    // Deux façons légitimes de cliquer sur ce produit : il vient d'une de
    // SES recherches, ou il est tagué dans une publication qu'il a le droit
    // de voir. Avant, seul le premier cas était accepté : les clics sur les
    // pièces taguées des AUTRES (le cas normal du contexte "post") étaient
    // refusés et jamais enregistrés (audit Lot Q, DON-02). Dans tous les
    // autres cas, 404 : on ne laisse ni tracer un clic, ni découvrir un lien
    // sur une recherche ou une publication invisible.
    // Lot 5 : aussi depuis une publication « envie » visible, ou une pièce reçue.
    const allowed =
      (await isOwnSearchMatch(fastify, match.search_id as string, userId)) ||
      (await isTaggedInVisiblePost(fastify, id, userId)) ||
      (await isInReceivedPiece(fastify, id, userId));

    if (!allowed) {
      return reply.code(404).send({ error: "match_not_found", message: "Produit introuvable." });
    }

    const { data: link, error: linkError } = await fastify.supabaseAdmin
      .from("affiliate_links")
      .select("id, affiliate_url")
      .eq("product_match_id", id)
      .single();

    if (linkError || !link) {
      request.log.error({ linkError }, "Aucun affiliate_link pour ce product_match");
      return reply.code(404).send({ error: "link_not_found", message: "Lien marchand introuvable." });
    }

    const sensitive = namesSensitivePiece(match.product_name as string | null, match.merchant_url as string | null);
    const counted = !sensitive && env.AFFILIATE_ENABLED && affiliateLinkFor(match.merchant_url as string | null) !== null && (await affiliateChoice(fastify, userId)) === "granted";
    if (counted) {
      const { error: clickError } = await fastify.supabaseAdmin.from("affiliate_clicks").insert({ affiliate_link_id: link.id, user_id: userId });
      // Jamais bloquant : la boutique s'ouvre même si le clic n'a pas pu être noté.
      if (clickError) request.log.error({ clickError }, "Échec d'enregistrement du clic affilié");
    }
    // Statistiques d'usage (lib/usageStats/, éteintes par défaut) : jamais attendu.
    recordUsage(fastify, { userId, kind: "clic_boutique", country: statsCountry(request), piece: { matchId: id } });

    return reply.send({ url: link.affiliate_url });
  });
}
