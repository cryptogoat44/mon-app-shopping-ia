// « Avis dans le Fil » (migration 0067, demande du fondateur du 30 décembre
// 2026) : l'image d'un essai publiée, avec les pièces essayées, et l'avis
// demandé (« Oui » ou « Non », ou laquelle des pièces). Ce fichier tient les
// tables post_tryons et post_tryon_votes ; les routes sont dans
// routes/tryonPosts.ts, la lecture d'une page dans hydratePosts (routes/posts.ts).
// Règles :
// - une publication d'essai est une publication « Une photo » ordinaire
//   (visibilité, « j'aime », commentaires, signalement, suppression) ;
// - ses images vivent aussi longtemps qu'elle, dans le dossier public de ses
//   photos (post-media/<compte>/), jamais dans le dossier purgé à 30 jours
//   des messages (lib/tryon/resultFiles.ts) ;
// - elle se dit TOUJOURS un essai, pour que l'app écrive « Image générée par
//   IA » : le nom de son image le dit (publishedImage.ts). Essayage éteint :
//   ses pièces, sans question. Lecture impossible : sans pièces non plus.
//   Une app plus ancienne, qui n'écrirait pas la mention : sans son image ;
// - personne, pas même l'auteur, ne sait qui a répondu quoi.
import { randomUUID } from "node:crypto";
import type { FastifyBaseLogger, FastifyInstance } from "fastify";
import type { PostTryon, PostTryonVote, PostTryonVoteKind, PrivacyLevel } from "@monapp/shared-types";
import { z } from "zod";
import { readByIds } from "../pagedReads.js";
import { PHOTO_SIZES, optimizePhotoWithSize, type SharedCopy } from "../photos.js";
import { functionAbsent, probeError, schemaAbsent, type SchemaState } from "../schemaState.js";
import { parseDbRows } from "../validation.js";
import { WishImageError, deleteWishCopy, storeInOwnFolder } from "../wishShare.js";
import { AI_GENERATED_XMP } from "./band.js";
import { findOwnResult } from "./ownResult.js";
import { copyCardImages, copyUrls, ownPieceCards, toSharedPieces, type ImageCopy } from "./pieces.js";
import { TRYON_FILE_PREFIX, isPublishedTryon } from "./publishedImage.js";
import { PIECES, SHARED_PIECES_MAX, pieceCards, tryonSwitchedOn, type SharedPiece } from "./shares.js";

type Database = Pick<FastifyInstance, "supabaseAdmin" | "log">;

const ID = z.guid();
const VOTE_KIND = z.enum(["yes_no", "which"] satisfies PostTryonVoteKind[]);
const COUNTS = z.array(z.number().int().nonnegative());
const READ_ROWS = z.array(z.object({ post_id: ID, pieces: PIECES, vote: VOTE_KIND.nullable(), counts: COUNTS.nullable(), choice: z.number().int().nullable() }));
const PIECES_ROWS = z.array(z.object({ post_id: ID, pieces: PIECES }));
const OUTCOME_ROWS = z.array(
  z.object({ outcome: z.enum(["ok", "not_found", "own_post", "bad_choice"]), vote: VOTE_KIND.nullable(), counts: COUNTS.nullable(), choice: z.number().int().nullable() })
);

// ---- Disponibilité ----

const SCHEMA_RETRY_MS = 5 * 60_000;
/** Pour la sonde : personne, et aucune publication. */
const NOBODY = "00000000-0000-0000-0000-000000000000";
let readyAt: number | null = null;
let missingAt: number | null = null;
let probe: Promise<SchemaState> | null = null;

async function probePosts(fastify: Database): Promise<SchemaState> {
  let code: string | null = null;
  try {
    const db = fastify.supabaseAdmin;
    const [read, ...tables] = await Promise.all([
      db.rpc("tryon_posts_read", { p_viewer_id: NOBODY, p_post_ids: [] }),
      db.from("post_tryons").select("post_id, pieces, vote").limit(0),
      db.from("post_tryon_votes").select("post_id, voter_id, choice").limit(0),
    ]);
    const error = probeError(tables) ?? read.error;
    if (!error) return "ready";
    code = error.code ?? null;
    if (schemaAbsent(error) || functionAbsent(error)) return "absent";
  } catch {
    // Base injoignable : dit juste après.
  }
  fastify.log.warn({ code }, "Essais publiés : schéma illisible");
  return "unknown";
}

/** La migration 0067 : présente (mémorisé), absente (sonde refaite au bout de
 * 5 minutes), ou inconnue (la base n'a pas répondu). */
export async function tryonPostsSchemaState(fastify: Database, now: () => number = Date.now): Promise<SchemaState> {
  if (readyAt !== null) return "ready";
  if (missingAt !== null && now() - missingAt < SCHEMA_RETRY_MS) return "absent";
  probe ??= probePosts(fastify)
    .then((state) => {
      if (state === "ready") readyAt = now();
      else if (state === "absent") missingAt = now();
      return state;
    })
    .finally(() => {
      probe = null;
    });
  return probe;
}

/** La base sait-elle garder un essai publié (0067, qui demande 0047 et 0064) ? */
export async function publishingReady(fastify: Database): Promise<boolean> {
  return (await tryonPostsSchemaState(fastify)) === "ready";
}

/** « Dans mon Fil » est-il ouvert ? L'essayage allumé (ses deux
 * interrupteurs) et la base prête. Éteint : ni publication, ni réponse ; les
 * essais déjà publiés restent, avec leurs pièces, sans question. */
export async function publishingOpen(fastify: Database): Promise<boolean> {
  return (await tryonSwitchedOn(fastify)) && (await publishingReady(fastify));
}

/** Tests seulement : oublie la sonde (l'interrupteur : resetSharing, shares.ts). */
export function resetPublishing(): void {
  readyAt = null;
  missingAt = null;
  probe = null;
}

// ---- La preuve : ces images sont-elles des essais de ce membre ? ----

/** Une image dont on sait, par une preuve, qu'elle est l'essai de ce membre,
 * et les pièces essayées dessus. `publishTryon` ne reçoit que cela : une autre
 * sorte de preuve (une image du miroir) s'ajoute à côté de `provenByResult`,
 * sans rien changer à la publication. */
export interface ProvenImage {
  image: Buffer;
  itemIds: string[];
}

/** La preuve de l'essayage photo : chaque image est, à l'octet près, celle
 * d'un essai réussi de `userId` dans les dernières 24 heures. null dès qu'une
 * seule ne l'est pas, sans dire laquelle. */
export async function provenByResult(fastify: Database, userId: string, images: readonly Buffer[]): Promise<ProvenImage[] | null> {
  const owns = await Promise.all(images.map((image) => findOwnResult(fastify.supabaseAdmin, userId, image)));
  const proven = owns.flatMap((own, index) => (own ? [{ image: images[index]!, itemIds: own.itemIds }] : []));
  return proven.length === images.length ? proven : null;
}

// ---- Publier ----

export interface TryonPostDraft {
  images: ProvenImage[];
  caption: string | null;
  privacy: PrivacyLevel;
  /** Demander l'avis des personnes qui voient la publication. */
  ask: boolean;
}

/** Les pièces d'une publication : une par image quand il y en a plusieurs (la
 * pièce n est celle de l'image n) ; sinon toutes celles de l'image. */
function itemsOf(images: readonly ProvenImage[]): string[] {
  if (images.length > 1) return images.map(({ itemIds }) => itemIds[0]!);
  return [...new Set(images[0]?.itemIds)].slice(0, SHARED_PIECES_MAX);
}

/** Les deux tailles d'une photo publiée (lib/photos.ts). L'image entière, donc
 * son bandeau « Image générée par IA » ; la métadonnée qui le dit est réécrite. */
async function publishedCopy(image: Buffer): Promise<Pick<SharedCopy, "display" | "thumb">> {
  const xmp = AI_GENERATED_XMP;
  // L'une après l'autre : la file des images (lib/imageSafety.ts) sert à tout le serveur.
  const display = await optimizePhotoWithSize(image, PHOTO_SIZES.display, 85, { xmp });
  const thumb = await optimizePhotoWithSize(image, PHOTO_SIZES.thumb, 78, { xmp });
  return { display: display.data, thumb: thumb.data };
}

/** Publie ces images, avec leurs pièces recopiées. Tout ou rien : la base écrit
 * en une fois (tryon_post_publish), et tout échec efface les fichiers rangés.
 * Rend la ligne de `posts`, à relire par l'appelant, ou le motif du refus. */
export async function publishTryon(
  fastify: FastifyInstance,
  log: FastifyBaseLogger,
  userId: string,
  { images, caption, privacy, ask }: TryonPostDraft
): Promise<{ post: unknown } | "piece_not_found" | "piece_image_unavailable"> {
  const cards = await ownPieceCards(fastify, userId, itemsOf(images));
  if (!cards || cards.length === 0) return "piece_not_found";
  const photos: Pick<SharedCopy, "display" | "thumb">[] = [];
  for (const { image } of images) photos.push(await publishedCopy(image));

  // Choisi ici : une réponse de la base perdue en route n'empêche pas de défaire.
  const postId = randomUUID();
  const stored: ImageCopy[] = [];
  let sent = false;
  try {
    const copies = await copyCardImages(fastify, log, userId, cards);
    stored.push(...copies);
    const media: ImageCopy[] = [];
    for (const photo of photos) {
      const file = await storeInOwnFolder(fastify, userId, photo, TRYON_FILE_PREFIX);
      stored.push(file);
      media.push(file);
    }
    const pieces = PIECES.parse(toSharedPieces(cards, copies));
    sent = true;
    const { data, error } = await fastify.supabaseAdmin.rpc("tryon_post_publish", {
      p_post_id: postId,
      p_user_id: userId,
      p_caption: caption,
      p_privacy: privacy,
      p_media: media,
      p_pieces: pieces,
      p_vote: ask ? (images.length > 1 ? "which" : "yes_no") : null,
      // Pour les apps qui ne connaissent pas les essais publiés : les mêmes pièces, taguées.
      p_match_ids: pieces.flatMap((piece) => piece.productMatchId ?? []),
    });
    if (error || !Array.isArray(data) || data.length !== 1) {
      log.error({ code: error?.code ?? null }, "Essai non publié : écriture refusée");
      throw new Error("Échec de la publication d'un essai");
    }
    return { post: data[0] };
  } catch (error) {
    await undo(fastify, log, userId, sent ? postId : null, copyUrls(stored));
    if (error instanceof WishImageError) return "piece_image_unavailable";
    throw error;
  }
}

/** Défait une publication manquée. La ligne d'abord (la base a pu l'écrire sans
 * que sa réponse arrive), puis les fichiers, quoi qu'il arrive : jamais une
 * image en ligne derrière une publication annoncée comme manquée. */
async function undo(fastify: FastifyInstance, log: FastifyBaseLogger, userId: string, postId: string | null, urls: string[]): Promise<void> {
  if (postId) {
    try {
      const { error } = await fastify.supabaseAdmin.from("posts").delete().eq("id", postId).eq("user_id", userId);
      if (error) log.error({ code: error.code ?? null }, "Essai non publié : ligne peut-être restée");
    } catch {
      log.error({ code: null }, "Essai non publié : ligne peut-être restée");
    }
  }
  await deleteWishCopy(fastify, userId, urls);
}

// ---- Lire ----

/** L'avis, tel que ce lecteur le voit : les nombres seulement après avoir
 * répondu (l'auteur, toujours) ; jamais avant, pour ne pas l'influencer. */
function voteFor(row: { vote: PostTryonVoteKind | null; counts: number[] | null; choice: number | null }, isAuthor: boolean): PostTryonVote | null {
  if (row.vote === null || row.counts === null) return null;
  return { kind: row.vote, counts: isAuthor || row.choice !== null ? row.counts : null, choice: row.choice };
}

/** Les pièces gardées avec ces publications, QUEL QUE SOIT l'interrupteur ;
 * aucune sur une base sans 0067. Lecture impossible : une erreur. */
async function readPieces(fastify: Database, postIds: readonly string[]): Promise<Map<string, SharedPiece[]>> {
  const result = await readByIds(postIds, (part) => fastify.supabaseAdmin.from("post_tryons").select("post_id, pieces").in("post_id", part));
  if (schemaAbsent(result.error)) return new Map();
  return new Map(parseDbRows(PIECES_ROWS, result, "Pièces d'essais publiés").map((row) => [row.post_id, row.pieces]));
}

/** Ce qu'une publication doit être pour porter un essai : son image, encore là
 * (retirée par la modération : jamais un avis demandé sous une image absente). */
type PostSource = { id: string; user_id: string; media_url: string | null; media_removed_at: string | null };

/** Les essais d'une page de publications, par publication : UNE lecture par
 * page, avec les nombres exacts comptés par la base (tous : ils ne disent
 * jamais qui a répondu). Une page sans essai ne lit rien. Jamais d'erreur, et
 * jamais un essai rendu comme une photo ordinaire : à défaut de l'avis, ses
 * pièces ; à défaut de ses pièces, le seul fait que c'est un essai. */
export async function readPostTryons(fastify: Database, posts: readonly PostSource[], viewerId: string): Promise<Map<string, PostTryon>> {
  const authors = new Map(posts.filter((post) => isPublishedTryon(post.media_url) && post.media_removed_at === null).map((post) => [post.id, post.user_id]));
  const ids = [...authors.keys()];
  const tryons = new Map<string, PostTryon>(ids.map((id) => [id, { pieces: [], vote: null }]));
  if (ids.length === 0) return tryons;
  try {
    if (await publishingOpen(fastify)) {
      const rows = parseDbRows(READ_ROWS, await fastify.supabaseAdmin.rpc("tryon_posts_read", { p_viewer_id: viewerId, p_post_ids: ids }), "Essais publiés");
      for (const row of rows) tryons.set(row.post_id, { pieces: pieceCards(row.pieces), vote: voteFor(row, authors.get(row.post_id) === viewerId) });
      return tryons;
    }
  } catch {
    fastify.log.warn("Essais publiés : avis illisibles, montrés sans leur question");
  }
  try {
    for (const [id, pieces] of await readPieces(fastify, ids)) tryons.set(id, { pieces: pieceCards(pieces), vote: null });
  } catch {
    fastify.log.warn("Essais publiés : pièces illisibles, montrés sans elles");
  }
  return tryons;
}

/** Les pièces gardées avec cette publication, pour effacer leurs images avec
 * elle. Une photo ordinaire : aucune, sans rien lire (une panne de 0067 ne
 * doit jamais empêcher de la supprimer). Lecture impossible pour un essai :
 * une erreur, à réessayer ; jamais des images laissées en ligne. */
export async function storedPieces(fastify: Database, post: Pick<PostSource, "id" | "media_url">): Promise<SharedPiece[]> {
  if (!isPublishedTryon(post.media_url)) return [];
  return (await readPieces(fastify, [post.id])).get(post.id) ?? [];
}

// ---- Répondre ----

/** Note la réponse de `voterId`, ou change celle qu'il a déjà donnée. La base
 * vérifie le choix et l'auteur, en une fois (tryon_vote). QUI voit la
 * publication se vérifie avant (lib/visibility.ts). */
export async function answerTryon(fastify: Database, postId: string, voterId: string, choice: number): Promise<PostTryonVote | "not_found" | "own_post" | "bad_choice"> {
  const [row] = parseDbRows(OUTCOME_ROWS, await fastify.supabaseAdmin.rpc("tryon_vote", { p_post_id: postId, p_voter_id: voterId, p_choice: choice }), "Réponse à un essai publié");
  if (!row) throw new Error("Réponse à un essai publié : aucune ligne");
  if (row.outcome !== "ok") return row.outcome;
  return voteFor(row, false) ?? "not_found";
}
