// « Effacer aussi vos images publiées ou envoyées ? » (relecture de l'avocat, 30
// décembre 2026) : ce que l'app demande quand un membre retire son accord
// d'essayage photo. Retirer son accord n'efface rien : ces images-là sont dans
// son Fil, ou chez un ami. Rien ne part sans son oui (DELETE /api/tryon/images).
// Une image publiée part avec sa publication, une image envoyée avec son
// message : exactement comme s'il les supprimait un par un (lib/ownErase.ts).
// Le miroir et la vidéo n'ont rien ici : leurs images ne se publient pas.
import type { FastifyBaseLogger, FastifyInstance } from "fastify";
import { z } from "zod";
import { MESSAGE_ROWS, messageColumns, type MessageRow } from "../messaging.js";
import { eraseMessage, erasePost } from "../ownErase.js";
import { chunks, readAll } from "../pagedReads.js";
import { parseDbRows } from "../validation.js";
import { TRYON_FILE_PREFIX, isPublishedTryon } from "./publishedImage.js";
import { sharesSchemaState } from "./shares.js";

const POSTS = z.array(z.object({ id: z.guid(), media_url: z.string().nullable(), media_thumb_url: z.string().nullable() }));
const SHARES = z.array(z.object({ message_id: z.guid() }));

interface OwnImages {
  posts: z.infer<typeof POSTS>;
  messages: MessageRow[];
}

/** Ses essais publiés, et ses messages qui en portent un encore. Un message déjà
 * supprimé n'y est pas : son image, s'il a été signalé, est gardée pour la
 * modération, 30 jours au plus. Lecture impossible : une erreur. */
async function ownImages(fastify: FastifyInstance, userId: string): Promise<OwnImages> {
  const db = fastify.supabaseAdmin;
  const posts = POSTS.parse(
    await readAll<unknown>("Essais publiés", () => db.from("posts").select("id, media_url, media_thumb_url", { count: "exact" }).eq("user_id", userId).ilike("media_url", `%/${TRYON_FILE_PREFIX}%`), ["id"])
  ).filter((post) => isPublishedTryon(post.media_url));
  const messages: MessageRow[] = [];
  const state = await sharesSchemaState(fastify);
  if (state === "unknown") throw new Error("Schéma des essais envoyés illisible");
  if (state === "ready") {
    const shares = SHARES.parse(await readAll<unknown>("Essais envoyés", () => db.from("tryon_shares").select("message_id", { count: "exact" }).eq("sender_id", userId), ["message_id"]));
    for (const ids of chunks(shares.map((share) => share.message_id))) {
      const rows = await db.from("messages").select(messageColumns(true)).in("id", ids).eq("sender_id", userId).is("deleted_at", null);
      messages.push(...parseDbRows(MESSAGE_ROWS, rows, "Messages avec un essai"));
    }
  }
  return { posts, messages };
}

/** Reste-t-il une image publiée ou envoyée ? Lecture impossible : oui, la question
 * se pose quand même (l'accord, lui, est déjà retiré). */
export async function hasOwnImages(fastify: FastifyInstance, log: FastifyBaseLogger, userId: string): Promise<boolean> {
  try {
    const { posts, messages } = await ownImages(fastify, userId);
    return posts.length + messages.length > 0;
  } catch {
    log.warn("Accord d'essayage retiré : images publiées ou envoyées illisibles");
    return true;
  }
}

/** Les efface toutes, une par une. Faux : il en reste, à redemander (ce qui est parti ne revient pas). */
export async function eraseOwnImages(fastify: FastifyInstance, log: FastifyBaseLogger, userId: string): Promise<boolean> {
  const { posts, messages } = await ownImages(fastify, userId);
  let done = true;
  for (const erase of [...posts.map((post) => () => erasePost(fastify, log, userId, post)), ...messages.map((message) => () => eraseMessage(fastify, log, userId, message))]) {
    done = (await erase().catch(() => false)) && done;
  }
  log.info({ posts: posts.length, messages: messages.length, done }, "Images d'essayage effacées à la demande du membre");
  return done;
}
