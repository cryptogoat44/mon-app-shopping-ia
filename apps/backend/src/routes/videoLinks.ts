// Liens de vidéos TikTok et Instagram (mission « liens vidéo ») : reconnaître
// un lien partagé, dire ce que la mémoire collective sait de cette vidéo,
// noter un spot, confirmer une pièce, donner à l'app le code d'intégration
// officiel d'Instagram, et (administrateurs) retirer une pièce de la mémoire
// d'une vidéo (/api/admin/moderation/video-memory/remove).
//
// Le serveur principal ne télécharge toujours JAMAIS lui-même une vidéo, une
// image ni une miniature de TikTok ou d'Instagram. Ses deux seuls appels
// sortants vers ces plateformes, ici :
// - suivre la redirection d'un lien court TikTok (lib/videoLinks.ts) ;
// - demander à Meta le code d'intégration d'une publication
//   (lib/instagramEmbed.ts).
// Depuis la décision du fondateur des 14 et 15 novembre 2026, la vidéo
// publique d'un lien peut être récupérée, sans être gardée, mais seulement par
// le service vidéo séparé (apps/video-worker), pour l'analyse automatique d'un
// lien : routes/videoLinkAnalysis.ts, qui ne reçoit de lui que des images.
// Build 9 (lot « Instagram prévisible ») : les pièces déjà trouvées depuis une
// vidéo, la page d'une pièce et l'attestation (lib/videoFoundPieces.ts),
// derrière VIDEO_FOUND_PIECES_ENABLED, éteint par défaut.
// Décision du fondateur du 26 décembre 2026 : lookup et « Garder » montrent
// aussi la première pièce d'une recherche partie de notre lecteur dès le
// premier membre (lib/videoFirstMember.ts), derrière VIDEO_FIRST_MEMBER_ENABLED,
// éteint par défaut (éteint : la règle des deux membres, comme avant).
// Build 11 (croquis 46 et 52, validés par le fondateur le 16 décembre 2026) :
// « Garder » une pièce déjà repérée (POST /api/video-links/keep, relue dans la
// mémoire de la vidéo, jamais dans la requête) et « Les plus spottées cette
// semaine » (GET /api/video-links/most-spotted, lib/mostSpotted.ts, derrière
// MOST_SPOTTED_ENABLED, éteint par défaut). Aucune migration.
// Toutes les routes demandent un compte connecté et ont leur limite de débit ;
// toutes, sauf /status, refusent un compte suspendu (revue de sécurité : un
// compte suspendu ne fait plus partir aucun appel vers TikTok ni Meta).
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  VIDEO_LINK_INPUT_MAX_LENGTH,
  VIDEO_SPOT_SOURCES,
  type InstagramEmbedResponse,
  type KeepSharedItemResponse,
  type MostSpottedResponse,
  type VideoFoundPieceDetail,
  type VideoFoundPiecesResponse,
  type VideoLink,
  type VideoLinksStatus,
  type VideoLookupResponse,
  type VideoPieceAttestResponse,
  type VideoProduct,
} from "@monapp/shared-types";
import { instagramEmbed } from "../lib/instagramEmbed.js";
import { GENERIC_SERVER_ERROR } from "../lib/messages.js";
import { RATE_LIMITED_MESSAGE } from "../plugins/rateLimit.js";
import { DatabaseReadError, parseInput, webUrlOrNull } from "../lib/validation.js";
import { resolveVideoLink, type ResolvedVideoLink } from "../lib/videoLinks.js";
import { confirmVideoProduct, recordVideoSpot, removeVideoProduct, videoMemoryReady } from "../lib/videoMemory.js";
import { readShownProducts, readShownRows } from "../lib/videoFirstMember.js";
import { MOST_SPOTTED_DAYS, mostSpottedEnabled, readMostSpotted } from "../lib/mostSpotted.js";
import { searchLocaleFor } from "../lib/locale.js";
import { trackNewWish } from "../lib/wishAlerts.js";
import { toWishlistItem, WISHLIST_FULL, wishlistFull, type WishlistItemRow } from "./wishlist.js";
import { videoPlayers } from "../lib/videoPlayers.js";
import { attestVideoPiece, readFoundPiece, readFoundPieces, videoFoundPiecesEnabled } from "../lib/videoFoundPieces.js";
import { consumeRateLimit, retryAfterSeconds, takeRateLimit } from "../plugins/rateLimit.js";

const INVALID_LINK = { error: "invalid_link", message: "Lien invalide." } as const;
const INVALID_BODY = { error: "invalid_body", message: "Requête invalide." } as const;
const SERVER_ERROR = { error: "internal_error", message: GENERIC_SERVER_ERROR } as const;
const NOT_A_VIDEO = { error: "not_a_video_link", message: "Ce lien n'est pas celui d'une vidéo TikTok ou Instagram." } as const;
const LINK_UNREACHABLE = { error: "link_unreachable", message: "Ce lien n'a pas pu être vérifié pour le moment. Réessayez dans un instant." } as const;
const MEMORY_UNAVAILABLE = { error: "video_memory_unavailable", message: "Les pièces déjà repérées ne sont pas encore disponibles." } as const;
const SEARCH_NOT_FOUND = { error: "search_not_found", message: "Recherche introuvable." } as const;
const SEARCH_NOT_FINISHED = { error: "search_not_finished", message: "Cette recherche n'est pas terminée." } as const;
const NO_PRODUCTS = { error: "no_products", message: "Cette recherche n'a donné aucune pièce." } as const;
const PRODUCT_NOT_FOUND = { error: "video_product_not_found", message: "Cette pièce n'a pas été repérée dans cette vidéo." } as const;
const PLAYER_OFF = { error: "player_off", message: "Le lecteur Instagram est désactivé." } as const;
const EMBED_UNAVAILABLE = { error: "embed_unavailable", message: "Cette publication ne peut pas être affichée ici." } as const;
const EMBED_BUSY = { error: "embed_busy", message: "Le lecteur Instagram est momentanément indisponible." } as const;
const SEARCH_TOO_OLD = { error: "search_too_old", message: "Cette recherche est trop ancienne pour être associée à une vidéo." } as const;
const FOUND_PIECES_OFF = { error: "found_pieces_off", message: "Les pièces trouvées depuis une vidéo ne sont pas disponibles." } as const;
const INVALID_PIECE = { error: "invalid_query", message: "Requête invalide." } as const;
const SPOT_NOT_FOUND = { error: "spot_not_found", message: "Cette recherche n'est pas associée à cette vidéo." } as const;
const MOST_SPOTTED_OFF = { error: "most_spotted_off", message: "Les pièces les plus spottées ne sont pas disponibles." } as const;

const urlField = z.string().min(1).max(VIDEO_LINK_INPUT_MAX_LENGTH);
const lookupQuerySchema = z.object({ url: urlField });
const spotSchema = z.strictObject({
  url: urlField,
  searchId: z.guid(),
  source: z.enum(VIDEO_SPOT_SOURCES),
  momentSeconds: z.number().int().min(0).max(86_400).nullish(),
});
const confirmSchema = z.strictObject({ url: urlField, productKey: z.string().regex(/^[0-9a-f]{64}$/) });
const pieceQuerySchema = z.object({ url: urlField, key: z.string().regex(/^[0-9a-f]{64}$/) });
const attestSchema = z.strictObject({ url: urlField, searchId: z.guid() });

export default async function videoLinksRoutes(fastify: FastifyInstance) {
  /** Reconnaît le lien reçu ; un lien court TikTok fait partir un appel
   * (compté : par membre et pour tout le service), sauf réponse en mémoire. */
  function resolve(request: FastifyRequest, input: string): Promise<ResolvedVideoLink> {
    return resolveVideoLink(input, {
      beforeFetch: () => consumeRateLimit(request, "videoShortLink") && consumeRateLimit(request, "videoShortLinkGlobal"),
    });
  }

  /** La vidéo désignée par `input`, ou null après avoir répondu (lien non reconnu, ou invérifiable pour l'instant). */
  async function videoOf(request: FastifyRequest, reply: FastifyReply, input: string): Promise<VideoLink | null> {
    const resolved = await resolve(request, input);
    if (resolved.link) return resolved.link;
    const transient = resolved.issue === "unreachable" || resolved.issue === "rate_limited";
    void reply.code(transient ? 503 : 422).send(transient ? LINK_UNREACHABLE : NOT_A_VIDEO);
    return null;
  }

  // Ce qui est allumé : les deux interrupteurs des lecteurs (ils ne peuvent
  // que couper : l'app retombe alors sur l'écran de secours) et la mémoire.
  fastify.get("/api/video-links/status", { preHandler: fastify.requireAuth }, async (_request, reply) => {
    const status: VideoLinksStatus = { players: videoPlayers(), memory: await videoMemoryReady(fastify) };
    return reply.send(status);
  });

  // Un lien partagé ou collé : la vidéo reconnue, et les pièces déjà repérées
  // par d'autres membres, sans jamais dire lesquels (une pièce n'est montrée
  // qu'une fois trouvée par VIDEO_MEMORY_MIN_MEMBERS membres, ou dès le premier
  // selon lib/videoFirstMember.ts). Un lien non reconnu n'est pas une erreur :
  // `link` est null, l'app propose la capture.
  fastify.get(
    "/api/video-links/lookup",
    { preHandler: [fastify.requireAuth, fastify.requireActiveAccount, fastify.rateLimit("videoLookup")], config: { rateLimitName: "videoLookup" as const } },
    async (request, reply) => {
      const query = parseInput(lookupQuerySchema, request.query, reply, INVALID_LINK);
      if (!query) return;
      const resolved = await resolve(request, query.url);
      const players = videoPlayers();
      const memory = await videoMemoryReady(fastify);
      let products: VideoProduct[] = [];
      let memoryAvailable = memory;
      if (resolved.link && memory) {
        try {
          products = await readShownProducts(fastify, resolved.link, request.user!.id);
        } catch (error) {
          if (!(error instanceof DatabaseReadError)) throw error;
          // La mémoire illisible ne doit jamais empêcher de spotter la vidéo.
          request.log.error({ error }, "Liens vidéo : pièces déjà repérées illisibles");
          memoryAvailable = false;
        }
      }
      const response: VideoLookupResponse = { link: resolved.link, linkIssue: resolved.link ? null : resolved.issue, players, memoryAvailable, products };
      return reply.send(response);
    }
  );

  // Le code d'intégration officiel d'une publication Instagram, pour le
  // lecteur de l'app. Lecteur coupé : 404 « player_off », aucun appel à Meta.
  // Une demande qui part vraiment vers Meta (vidéo absente de la mémoire)
  // compte en plus pour videoEmbedFetch ; au-delà : 429, aucun appel.
  // Build 11 (décision du fondateur du 15 décembre 2026) : ce 429 dit aussi
  // quand réessayer (Retry-After, comme les autres limites) : l'app affiche
  // « Réessayez dans N min » et « Réessayer ». Une réponse de Meta en échec
  // est journalisée : statut HTTP et code d'erreur, jamais l'adresse.
  fastify.get(
    "/api/video-links/instagram-embed",
    { preHandler: [fastify.requireAuth, fastify.requireActiveAccount, fastify.rateLimit("videoEmbed")], config: { rateLimitName: "videoEmbed" as const } },
    async (request, reply) => {
      const query = parseInput(lookupQuerySchema, request.query, reply, INVALID_LINK);
      if (!query) return;
      if (!videoPlayers().instagram) return reply.code(404).send(PLAYER_OFF);
      const link = await videoOf(request, reply, query.url);
      if (!link) return;
      if (link.platform !== "instagram") return reply.code(422).send(NOT_A_VIDEO);
      let waitMs = 0;
      const embed = await instagramEmbed(link, Date.now, {
        beforeFetch: () => {
          const hit = takeRateLimit(request, "videoEmbedFetch");
          waitMs = hit.retryAfterMs;
          return hit.allowed;
        },
        onMetaFailure: (failure) => request.log.warn(failure, "Liens vidéo : Meta (oEmbed) a répondu en échec"),
      });
      if (!embed.ok) {
        request.log.info({ issue: embed.issue }, "Liens vidéo : code d'intégration Instagram indisponible");
        if (embed.issue === "rate_limited") return reply.code(429).header("Retry-After", retryAfterSeconds(waitMs)).send({ error: "rate_limited", message: RATE_LIMITED_MESSAGE });
        return embed.issue === "unavailable" ? reply.code(404).send(EMBED_UNAVAILABLE) : reply.code(503).send(EMBED_BUSY);
      }
      const response: InstagramEmbedResponse = { html: embed.html, creatorHandle: embed.creatorHandle };
      return reply.send(response);
    }
  );

  // Après une recherche réussie sur une image de cette vidéo : le spot est
  // noté (une fois par recherche, une fois par membre et par vidéo, et
  // seulement pour une recherche de moins de 30 minutes : migration 0039).
  // Refusé à un compte suspendu : il change ce que les autres membres voient.
  fastify.post(
    "/api/video-links/spots",
    { preHandler: [fastify.requireAuth, fastify.requireActiveAccount, fastify.rateLimit("videoSpot")], config: { rateLimitName: "videoSpot" as const } },
    async (request, reply) => {
      const body = parseInput(spotSchema, request.body, reply, INVALID_BODY);
      if (!body) return;
      if (!(await videoMemoryReady(fastify))) return reply.code(404).send(MEMORY_UNAVAILABLE);
      const link = await videoOf(request, reply, body.url);
      if (!link) return;
      try {
        const outcome = await recordVideoSpot(fastify, {
          userId: request.user!.id,
          link,
          searchId: body.searchId,
          source: body.source,
          momentSeconds: body.momentSeconds ?? null,
        });
        if (outcome === "search_not_found") return reply.code(404).send(SEARCH_NOT_FOUND);
        if (outcome === "search_not_finished") return reply.code(409).send(SEARCH_NOT_FINISHED);
        if (outcome === "search_too_old") return reply.code(409).send(SEARCH_TOO_OLD);
        if (outcome === "no_products") return reply.code(422).send(NO_PRODUCTS);
        request.log.info({ outcome, platform: link.platform, source: body.source }, "Liens vidéo : spot noté");
        return reply.send({ recorded: true });
      } catch (error) {
        if (!(error instanceof DatabaseReadError)) throw error;
        request.log.error({ error }, "Liens vidéo : spot non enregistré");
        return reply.code(500).send(SERVER_ERROR);
      }
    }
  );

  // « C'est bien cette pièce » : une fois par membre, par vidéo et par pièce.
  fastify.post(
    "/api/video-links/confirm",
    { preHandler: [fastify.requireAuth, fastify.requireActiveAccount, fastify.rateLimit("videoConfirm")], config: { rateLimitName: "videoConfirm" as const } },
    async (request, reply) => {
      const body = parseInput(confirmSchema, request.body, reply, INVALID_BODY);
      if (!body) return;
      if (!(await videoMemoryReady(fastify))) return reply.code(404).send(MEMORY_UNAVAILABLE);
      const link = await videoOf(request, reply, body.url);
      if (!link) return;
      try {
        const outcome = await confirmVideoProduct(fastify, request.user!.id, link, body.productKey);
        if (outcome === "unknown_video" || outcome === "unknown_product") return reply.code(404).send(PRODUCT_NOT_FOUND);
        return reply.send({ confirmed: true });
      } catch (error) {
        if (!(error instanceof DatabaseReadError)) throw error;
        request.log.error({ error }, "Liens vidéo : confirmation non enregistrée");
        return reply.code(500).send(SERVER_ERROR);
      }
    }
  );

  // Build 9, lot « Instagram prévisible » : les pièces déjà trouvées depuis
  // une vidéo (carte « À voir dans Instagram »), sans aucun identifiant ni
  // nom, selon les règles de certitude de lib/videoFoundPieces.ts. Trois
  // routes ADDITIVES (sans effet sur lookup), derrière VIDEO_FOUND_PIECES_ENABLED,
  // éteint par défaut : 404 « found_pieces_off », rien n'est lu.
  // Un lien non reconnu n'est pas une erreur : `link` null, liste vide.
  fastify.get(
    "/api/video-links/pieces",
    { preHandler: [fastify.requireAuth, fastify.requireActiveAccount, fastify.rateLimit("videoPieces")], config: { rateLimitName: "videoPieces" as const } },
    async (request, reply) => {
      if (!videoFoundPiecesEnabled()) return reply.code(404).send(FOUND_PIECES_OFF);
      const query = parseInput(lookupQuerySchema, request.query, reply, INVALID_LINK);
      if (!query) return;
      if (!(await videoMemoryReady(fastify))) return reply.code(404).send(MEMORY_UNAVAILABLE);
      const resolved = await resolve(request, query.url);
      if (!resolved.link) return reply.send({ link: null, pieces: [] } satisfies VideoFoundPiecesResponse);
      try {
        const response: VideoFoundPiecesResponse = { link: resolved.link, pieces: await readFoundPieces(fastify, resolved.link) };
        return reply.send(response);
      } catch (error) {
        if (!(error instanceof DatabaseReadError)) throw error;
        request.log.error({ error }, "Liens vidéo : pièces trouvées illisibles");
        return reply.code(500).send(SERVER_ERROR);
      }
    }
  );

  // La page d'une pièce : tous les résultats déjà trouvés pour elle (aucune
  // nouvelle recherche, aucun crédit), sans ceux trouvés avec des mots tapés.
  fastify.get(
    "/api/video-links/piece",
    { preHandler: [fastify.requireAuth, fastify.requireActiveAccount, fastify.rateLimit("videoPieces")], config: { rateLimitName: "videoPieces" as const } },
    async (request, reply) => {
      if (!videoFoundPiecesEnabled()) return reply.code(404).send(FOUND_PIECES_OFF);
      const query = parseInput(pieceQuerySchema, request.query, reply, INVALID_PIECE);
      if (!query) return;
      if (!(await videoMemoryReady(fastify))) return reply.code(404).send(MEMORY_UNAVAILABLE);
      const link = await videoOf(request, reply, query.url);
      if (!link) return;
      try {
        const detail: VideoFoundPieceDetail | null = await readFoundPiece(fastify, link, query.key);
        if (!detail) return reply.code(404).send(PRODUCT_NOT_FOUND);
        return reply.send(detail);
      } catch (error) {
        if (!(error instanceof DatabaseReadError)) throw error;
        request.log.error({ error }, "Liens vidéo : page d'une pièce trouvée illisible");
        return reply.code(500).send(SERVER_ERROR);
      }
    }
  );

  // « C'est bien cette pièce » sur SES propres résultats (recherche associée
  // à la vidéo par une capture : lien probable) : la pièce pourra être
  // montrée, sans nom. Recherche lancée depuis notre lecteur : rien à écrire.
  // Refusé à un compte suspendu : il change ce que les autres membres voient.
  fastify.post(
    "/api/video-links/attest",
    { preHandler: [fastify.requireAuth, fastify.requireActiveAccount, fastify.rateLimit("videoConfirm")], config: { rateLimitName: "videoConfirm" as const } },
    async (request, reply) => {
      if (!videoFoundPiecesEnabled()) return reply.code(404).send(FOUND_PIECES_OFF);
      const body = parseInput(attestSchema, request.body, reply, INVALID_BODY);
      if (!body) return;
      if (!(await videoMemoryReady(fastify))) return reply.code(404).send(MEMORY_UNAVAILABLE);
      const link = await videoOf(request, reply, body.url);
      if (!link) return;
      try {
        const outcome = await attestVideoPiece(fastify, request.user!.id, link, body.searchId);
        if (outcome === "spot_not_found") return reply.code(404).send(SPOT_NOT_FOUND);
        const response: VideoPieceAttestResponse = outcome === "attested" ? { attested: true } : { attested: false, reason: "not_needed" };
        return reply.send(response);
      } catch (error) {
        if (!(error instanceof DatabaseReadError)) throw error;
        request.log.error({ error }, "Liens vidéo : attestation non enregistrée");
        return reply.code(500).send(SERVER_ERROR);
      }
    }
  );

  // Build 11, croquis 46 « Déjà trouvée » : « Garder » une pièce déjà repérée
  // dans cette vidéo, depuis la feuille ouverte sous le lecteur. Aucune
  // nouvelle recherche, aucun crédit. Comme « Garder » une envie d'un ami
  // (POST /api/collection-items/:id/keep) : tout est relu dans la mémoire de
  // la vidéo, rien de la requête n'est rangé tel quel — le nom, l'image, le
  // prix, le nom de SA boutique et le lien de SA boutique (jamais un lien
  // affilié), sans la proposition d'origine (elle vient de la recherche d'un
  // autre membre : jamais rattachée à vos Envies). Déjà gardée (même page de
  // boutique) : rien n'est ajouté. Plafond d'envies et suivi des prix comme
  // POST /api/wishlist. Refusé à un compte suspendu, comme les autres routes.
  fastify.post(
    "/api/video-links/keep",
    { preHandler: [fastify.requireAuth, fastify.requireActiveAccount, fastify.rateLimit("videoConfirm")], config: { rateLimitName: "videoConfirm" as const } },
    async (request, reply) => {
      const body = parseInput(confirmSchema, request.body, reply, INVALID_BODY);
      if (!body) return;
      if (!(await videoMemoryReady(fastify))) return reply.code(404).send(MEMORY_UNAVAILABLE);
      const link = await videoOf(request, reply, body.url);
      if (!link) return;
      const userId = request.user!.id;
      try {
        const row = (await readShownRows(fastify, link, userId)).find((candidate) => candidate.product_key === body.productKey);
        const merchantUrl = row ? webUrlOrNull(row.merchant_url) : null;
        const imageUrl = row ? (webUrlOrNull(row.image_hd_url) ?? webUrlOrNull(row.image_url)) : null;
        if (!row || !merchantUrl || !imageUrl) return reply.code(404).send(PRODUCT_NOT_FOUND);

        // Déjà gardée (même lien de boutique, depuis un résultat ou depuis une vidéo) : rien n'est ajouté.
        const { data: existing, error: existingError } = await fastify.supabaseAdmin.from("wishlist_items").select("*").eq("user_id", userId).eq("merchant_url", merchantUrl).limit(1);
        if (existingError) throw new DatabaseReadError("Envies illisibles avant « Garder » une pièce d'une vidéo");
        const already = (existing as WishlistItemRow[] | null)?.[0];
        if (already) return reply.send({ item: toWishlistItem(already), alreadyKept: true } satisfies KeepSharedItemResponse);
        if (await wishlistFull(fastify, userId)) return reply.code(409).send(WISHLIST_FULL);

        const price = row.price_min === null ? null : Number(row.price_min);
        const { data, error } = await fastify.supabaseAdmin
          .from("wishlist_items")
          .insert({
            user_id: userId,
            title: row.product_name.trim().slice(0, 120),
            image_url: imageUrl,
            reference: null,
            price_min: price !== null && Number.isFinite(price) ? price : null,
            currency: row.currency?.trim() || "EUR",
            merchant_name: row.merchant_name,
            merchant_url: merchantUrl,
            product_match_id: null,
          })
          .select("*")
          .single();
        if (error || !data) {
          request.log.error({ code: (error as { code?: string } | null)?.code ?? null }, "Liens vidéo : « Garder » une pièce non enregistré");
          return reply.code(500).send(SERVER_ERROR);
        }
        // Alertes prix et stock (lot 2, 0036) : le suivi de l'envie, comme
        // « Garder » une envie d'un ami. Ne fait jamais échouer « Garder ».
        const kept = data as WishlistItemRow;
        await trackNewWish(
          fastify,
          request.log,
          { id: kept.id, userId, merchantUrl: kept.merchant_url, merchantName: kept.merchant_name, productMatchId: kept.product_match_id },
          searchLocaleFor(request).country
        );
        request.log.info({ platform: link.platform }, "Liens vidéo : pièce déjà repérée gardée");
        return reply.code(201).send({ item: toWishlistItem(kept), alreadyKept: false } satisfies KeepSharedItemResponse);
      } catch (error) {
        if (!(error instanceof DatabaseReadError)) throw error;
        request.log.error({ error }, "Liens vidéo : « Garder » une pièce impossible");
        return reply.code(500).send(SERVER_ERROR);
      }
    }
  );

  // Build 11, croquis 52 « Les plus spottées cette semaine » (lib/mostSpotted.ts) :
  // le même classement pour tous les membres, sans aucun nom ni identifiant,
  // recalculé au plus toutes les 15 minutes. Interrupteur éteint (ou pièces
  // trouvées éteintes) : 404 « most_spotted_off », rien n'est lu, et l'app
  // cache la section. Mémoire absente : 404 « video_memory_unavailable ».
  fastify.get(
    "/api/video-links/most-spotted",
    { preHandler: [fastify.requireAuth, fastify.requireActiveAccount, fastify.rateLimit("videoPieces")], config: { rateLimitName: "videoPieces" as const } },
    async (request, reply) => {
      if (!mostSpottedEnabled()) return reply.code(404).send(MOST_SPOTTED_OFF);
      if (!(await videoMemoryReady(fastify))) return reply.code(404).send(MEMORY_UNAVAILABLE);
      try {
        const response: MostSpottedResponse = { days: MOST_SPOTTED_DAYS, pieces: await readMostSpotted(fastify) };
        return reply.send(response);
      } catch (error) {
        if (!(error instanceof DatabaseReadError)) throw error;
        request.log.error({ error }, "Liens vidéo : les plus spottées illisibles");
        return reply.code(500).send(SERVER_ERROR);
      }
    }
  );

  // Modération (revue de sécurité) : un administrateur retire une pièce d'une
  // vidéo — ses rattachements à tous les spots de cette vidéo et ses
  // confirmations (fonction video_memory_remove, migration 0039). Les
  // recherches des membres ne sont pas touchées. Limite par défaut, comme
  // les autres routes de la modération.
  fastify.post("/api/admin/moderation/video-memory/remove", { preHandler: [fastify.requireAuth, fastify.requireAdmin] }, async (request, reply) => {
    const body = parseInput(confirmSchema, request.body, reply, INVALID_BODY);
    if (!body) return;
    if (!(await videoMemoryReady(fastify))) return reply.code(404).send(MEMORY_UNAVAILABLE);
    const link = await videoOf(request, reply, body.url);
    if (!link) return;
    try {
      const removal = await removeVideoProduct(fastify, link, body.productKey);
      if (removal.outcome !== "ok") return reply.code(404).send(PRODUCT_NOT_FOUND);
      request.log.info({ platform: link.platform, items: removal.items, confirmations: removal.confirmations }, "Modération : pièce retirée de la mémoire d'une vidéo");
      return reply.send({ removed: true, items: removal.items, confirmations: removal.confirmations });
    } catch (error) {
      if (!(error instanceof DatabaseReadError)) throw error;
      request.log.error({ error }, "Modération : retrait d'une pièce d'une vidéo impossible");
      return reply.code(500).send(SERVER_ERROR);
    }
  });
}
