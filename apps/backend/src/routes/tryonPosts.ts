// « Avis dans le Fil » (migration 0067) : publier l'image d'un essai avec ses
// pièces, et y répondre. Éteint avec l'essayage (ses deux interrupteurs) : les
// deux routes répondent alors « indisponible », et l'app ne propose rien
// (GET /api/tryon/status, `publishing`).
// Le reste d'une publication d'essai (lecture, visibilité, suppression,
// signalement) passe par les routes de toute publication (routes/posts.ts).
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { PRIVACY_LEVELS } from "@monapp/shared-types";
import { CONTENT_NOT_ALLOWED, containsBannedWords } from "../lib/contentFilter.js";
import { PRODUCT_MATCH_NOT_FOUND } from "../lib/ownMatches.js";
import { ACCESS_REFUSALS } from "../lib/tryon/consent.js";
import { resultFingerprint } from "../lib/tryon/ownResult.js";
import { answerTryon, provenByResult, publishTryon, publishingOpen } from "../lib/tryon/posts.js";
import { SHARED_PIECES_MAX } from "../lib/tryon/shares.js";
import { readAccessRefusal } from "../lib/tryon/store.js";
import { readTryonImages } from "../lib/tryon/upload.js";
import { INVALID_ID, idParamsSchema, parseDbRows, parseInput } from "../lib/validation.js";
import { findViewablePost, readDefaultPrivacy } from "../lib/visibility.js";
import { CAPTION_MAX_LENGTH, CAPTION_TOO_LONG, POST_NOT_FOUND, POST_ROWS, hydratePosts } from "./posts.js";

/** Le formulaire d'un essai publié : une à cinq images, champ « images », dans
 * l'ordre, et trois champs courts. Les pièces ne viennent jamais de l'app. */
const TRYON_POST_FORM = { fileField: "images", files: SHARED_PIECES_MAX, fields: 3, fieldSize: CAPTION_MAX_LENGTH * 16 } as const;
const tryonPostSchema = z
  .object({ caption: z.string().optional(), privacy: z.enum(PRIVACY_LEVELS).optional(), ask: z.enum(["0", "1"]).default("0") })
  .strict();
const tryonVoteSchema = z.object({ choice: z.number().int().min(0).max(SHARED_PIECES_MAX - 1) }).strict();

const INVALID_BODY = { error: "invalid_body", message: "Données invalides." } as const;
const TRYON_POST_UNAVAILABLE = { error: "tryon_share_unavailable", message: "L'essayage virtuel n'est pas disponible." } as const;
// Le même refus que pour un ami (routes/conversations.ts) : même code, même phrase.
const TRYON_IMAGE_UNKNOWN = {
  error: "tryon_image_unknown",
  message: "Seule l'image d'un essai fait dans les dernières 24 heures peut être envoyée. Refaites un essai, puis envoyez-le.",
} as const;
const PIECE_IMAGE_UNAVAILABLE = {
  error: "wish_image_unavailable",
  message: "L'image de cette pièce n'a pas pu être récupérée. Réessayez plus tard.",
} as const;
const OWN_POST = { error: "invalid_body", message: "Vous ne pouvez pas répondre à votre propre publication." } as const;

export default async function tryonPostsRoutes(fastify: FastifyInstance) {
  // Publier un essai qu'on vient de faire. L'app renvoie les octets reçus, tels
  // quels ; chaque image doit être exactement celle d'un essai réussi de CE
  // membre dans les dernières 24 heures (lib/tryon/posts.ts, provenByResult) :
  // aucune photo libre n'entre par ici. Même budget qu'une publication.
  fastify.post(
    "/api/tryon/posts",
    { preHandler: [fastify.requireAuth, fastify.requireActiveAccount, fastify.rateLimit("pieceTag")], config: { rateLimitName: "pieceTag" } },
    async (request, reply) => {
      const userId = request.user!.id;
      if (!(await publishingOpen(fastify))) return reply.code(404).send(TRYON_POST_UNAVAILABLE);
      // Accord retiré depuis l'essai : l'image ne va nulle part.
      const refusal = await readAccessRefusal(fastify.supabaseAdmin, userId);
      if (refusal) return reply.code(403).send(ACCESS_REFUSALS[refusal]);
      if (!request.isMultipart()) return reply.code(400).send(INVALID_BODY);
      const upload = await readTryonImages(request, TRYON_POST_FORM);
      if (upload === "too_large") return reply.code(413).send(TRYON_IMAGE_UNKNOWN);
      if (upload === "invalid") return reply.code(400).send(INVALID_BODY);
      const { images } = upload;
      try {
        const fields = parseInput(tryonPostSchema, upload.fields, reply, INVALID_BODY);
        if (!fields) return;
        const caption = fields.caption?.trim() || null;
        if (caption && caption.length > CAPTION_MAX_LENGTH) return reply.code(400).send(CAPTION_TOO_LONG);
        if (containsBannedWords(caption)) return reply.code(400).send(CONTENT_NOT_ALLOWED);
        // Deux fois la même image : rien à comparer.
        if (new Set(images.map(resultFingerprint)).size !== images.length) return reply.code(400).send(INVALID_BODY);

        const proven = await provenByResult(fastify, userId, images);
        if (!proven) return reply.code(403).send(TRYON_IMAGE_UNKNOWN);
        const privacy = fields.privacy ?? (await readDefaultPrivacy(fastify, userId));
        const ask = fields.ask === "1";
        const published = await publishTryon(fastify, request.log, userId, { images: proven, caption, privacy, ask });
        if (published === "piece_not_found") return reply.code(404).send(PRODUCT_MATCH_NOT_FOUND);
        if (published === "piece_image_unavailable") return reply.code(422).send(PIECE_IMAGE_UNAVAILABLE);

        // Jamais le texte, ni les pièces : ce qui a été fait seulement.
        request.log.info({ images: images.length, ask }, "Essai publié");
        const rows = parseDbRows(POST_ROWS, { data: [published.post], error: null }, "Essai publié");
        // Publication toute neuve : ni « j'aime », ni blocage à lire (hydratePosts).
        const [post] = await hydratePosts(fastify, rows, userId, new Set());
        return reply.code(201).send(post);
      } finally {
        // Comme après un essai : les images ne restent pas en mémoire.
        for (const image of images) image.fill(0);
      }
    }
  );

  // Répondre à un essai publié, ou changer sa réponse : par qui voit la
  // publication, jamais par son auteur. La réponse rend les nombres : ils ne
  // se montrent qu'après avoir répondu. Personne n'est prévenu, et personne
  // ne saura qui a répondu quoi.
  fastify.post(
    "/api/posts/:id/tryon-vote",
    { preHandler: [fastify.requireAuth, fastify.requireActiveAccount, fastify.rateLimit("postVote")], config: { rateLimitName: "postVote" } },
    async (request, reply) => {
      const params = parseInput(idParamsSchema, request.params, reply, INVALID_ID);
      if (!params) return;
      const body = parseInput(tryonVoteSchema, request.body, reply, INVALID_BODY);
      if (!body) return;
      const userId = request.user!.id;
      if (!(await publishingOpen(fastify))) return reply.code(404).send(TRYON_POST_UNAVAILABLE);
      // Masquée, en blocage, hors de sa confidentialité, ou sans question : 404, sans dire pourquoi.
      if (!(await findViewablePost(fastify, userId, params.id))) return reply.code(404).send(POST_NOT_FOUND);
      const answered = await answerTryon(fastify, params.id, userId, body.choice);
      if (answered === "not_found") return reply.code(404).send(POST_NOT_FOUND);
      if (answered === "own_post") return reply.code(400).send(OWN_POST);
      if (answered === "bad_choice") return reply.code(400).send(INVALID_BODY);
      return reply.send(answered);
    }
  );
}
