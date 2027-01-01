// « Avis » (migration 0064, décision du fondateur du 30 décembre 2026) :
// l'image d'un essai envoyée à un ami Spotto, dans un message, avec les pièces
// essayées. Ce fichier tient la table tryon_shares ; l'envoi lui-même passe
// par le chemin des messages (routes/conversations.ts), le fichier par
// lib/tryon/resultFiles.ts, et la vérification de l'image par
// lib/tryon/ownResult.ts.
// Règles :
// - l'image n'est gardée que 30 jours, et part aussi avec le message ou avec
//   le compte de l'un des deux membres ;
// - essayage éteint, ou base sans 0064 ou sans 0044 : rien n'apparaît, un tel
//   message est lu comme une pièce envoyée (sa carte) ;
// - une lecture impossible ne fait jamais échouer la conversation : elle vaut
//   « une pièce envoyée ».
// La pièce essayée gardée par la base (SharedPiece) et l'interrupteur
// (tryonSwitchedOn) servent aussi aux essais publiés dans le Fil (posts.ts).
import type { FastifyBaseLogger, FastifyInstance } from "fastify";
import type { MessageTryonCard, MessageWishCard } from "@monapp/shared-types";
import { z } from "zod";
import { env } from "../../env.js";
import { messageActionsReady } from "../messaging.js";
import { readAll } from "../pagedReads.js";
import { probeError, schemaAbsent, type SchemaState } from "../schemaState.js";
import { purgeOldFiles } from "../storage.js";
import { parseDbRows, webUrlOrNull } from "../validation.js";
import { isProductionServer, readTryonConfig, type TryonConfigState } from "./config.js";
import { featureFlagReader, type FeatureFlagReader } from "./featureFlag.js";
import { forgetOldFingerprints } from "./ownResult.js";
import { RESULT_BUCKET, SENT_RESULTS_FOLDER } from "./resultFiles.js";
import { activeTryonConfig } from "./switch.js";

type Database = Pick<FastifyInstance, "supabaseAdmin" | "log">;

/** Une image envoyée est gardée 30 jours au plus (la base écrit la même date : 0064). */
export const SHARED_RESULT_DAYS = 30;
const SHARED_RESULT_MAX_AGE_MS = SHARED_RESULT_DAYS * 24 * 60 * 60 * 1000;
/** Pièces d'un même essai (l'essayage photo : une ; le miroir : jusqu'à cinq). */
export const SHARED_PIECES_MAX = 5;

const ID = z.guid();
/** Une pièce essayée, telle que la base la garde : la carte d'une envie dans
 * un message, avec le lien DIRECT de la boutique (jamais un lien affilié). */
const PIECE = z.object({
  title: z.string(),
  imageUrl: z.string(),
  imageThumbUrl: z.string(),
  merchantName: z.string().nullable(),
  merchantUrl: z.string().nullable(),
  productMatchId: ID.nullable(),
  priceMin: z.number().nullable(),
  currency: z.string().nullable(),
});
export type SharedPiece = z.infer<typeof PIECE>;
export const PIECES = z.array(PIECE).min(1).max(SHARED_PIECES_MAX);
const SHARE_ROWS = z.array(
  z.object({ message_id: ID, sender_id: ID, image_path: z.string(), image_width: z.number().int(), image_height: z.number().int(), pieces: PIECES, expires_at: z.string() })
);
type ShareRow = z.infer<typeof SHARE_ROWS>[number];
const SHARE_COLUMNS = "message_id, sender_id, image_path, image_width, image_height, pieces, expires_at";

// ---- Disponibilité ----

const SCHEMA_RETRY_MS = 5 * 60_000;
let readyAt: number | null = null;
let missingAt: number | null = null;
let probe: Promise<SchemaState> | null = null;

async function probeShares(fastify: Database): Promise<SchemaState> {
  let code: string | null = null;
  try {
    const db = fastify.supabaseAdmin;
    const error = probeError(await Promise.all([db.from("tryon_shares").select(SHARE_COLUMNS).limit(0), db.from("tryon_events").select("result_sha256").limit(0)]));
    if (!error) return "ready";
    code = error.code ?? null;
    if (schemaAbsent(error)) return "absent";
  } catch {
    // Base injoignable : dit juste après.
  }
  fastify.log.warn({ code }, "Essais envoyés à un ami : schéma illisible");
  return "unknown";
}

/** La migration 0064 : présente (mémorisé), absente (sonde refaite au bout de
 * 5 minutes), ou inconnue (la base n'a pas répondu). */
export async function sharesSchemaState(fastify: Database, now: () => number = Date.now): Promise<SchemaState> {
  if (readyAt !== null) return "ready";
  if (missingAt !== null && now() - missingAt < SCHEMA_RETRY_MS) return "absent";
  probe ??= probeShares(fastify)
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

/** La base sait-elle garder un essai envoyé (0064), et relire un message changé (0044) ? */
export async function sharesReady(fastify: Database): Promise<boolean> {
  return (await sharesSchemaState(fastify)) === "ready" && (await messageActionsReady(fastify));
}

let configState: TryonConfigState | null = null;
let flags = new WeakMap<object, FeatureFlagReader>();

/** L'essayage est-il allumé ? Ses deux interrupteurs (lib/tryon/switch.ts). */
export async function tryonSwitchedOn(fastify: Database): Promise<boolean> {
  configState ??= readTryonConfig(env, isProductionServer(process.env.NODE_ENV, env.SENTRY_ENVIRONMENT));
  if (configState.state !== "ready") return false;
  let flag = flags.get(fastify.supabaseAdmin);
  if (!flag) flags.set(fastify.supabaseAdmin, (flag = featureFlagReader(fastify, "tryon")));
  return (await activeTryonConfig(configState, flag)) !== null;
}

/** « Envoyer à un ami » est-il ouvert ? L'essayage allumé et la base prête.
 * Éteint : ni envoi, ni image montrée. */
export async function sharingOpen(fastify: Database): Promise<boolean> {
  return (await tryonSwitchedOn(fastify)) && (await sharesReady(fastify));
}

/** Tests seulement : oublie la sonde et le drapeau, et pose des réglages déjà lus. */
export function resetSharing(state: TryonConfigState | null = null): void {
  readyAt = null;
  missingAt = null;
  probe = null;
  configState = state;
  flags = new WeakMap();
}

// ---- Écrire, lire, effacer ----

/** Note l'image envoyée dans ce message et ses pièces ; la base écrit l'expiration. */
export async function saveShare(
  fastify: Database,
  share: { messageId: string; senderId: string; recipientId: string; imagePath: string; width: number; height: number; pieces: SharedPiece[] }
): Promise<boolean> {
  const { error } = await fastify.supabaseAdmin.from("tryon_shares").insert({
    message_id: share.messageId,
    sender_id: share.senderId,
    recipient_id: share.recipientId,
    image_path: share.imagePath,
    image_width: share.width,
    image_height: share.height,
    pieces: PIECES.parse(share.pieces),
  });
  if (error) fastify.log.error({ error }, "Échec de l'enregistrement d'un essai envoyé");
  return !error;
}

/** Les pièces gardées, telles que l'app les montre. Le lien direct ; affilié ou
 * non se décide à l'envoi de la réponse, comme partout (lib/affiliation/replyLinks.ts). */
export function pieceCards(pieces: readonly SharedPiece[]): MessageWishCard[] {
  return pieces.map((piece) => ({ ...piece, merchantUrl: webUrlOrNull(piece.merchantUrl), isAffiliate: false }));
}

const live = (row: Pick<ShareRow, "expires_at">, now: number) => Date.parse(row.expires_at) > now;

/** Les essais envoyés dans ces messages, par message, tels que l'app les
 * montre. Lecture impossible : une erreur (la modération ne juge jamais un
 * message sans savoir qu'il porte une image). */
export async function shareCards(fastify: Database, messageIds: readonly string[], now: number = Date.now()): Promise<Map<string, MessageTryonCard>> {
  if (messageIds.length === 0) return new Map();
  const rows = parseDbRows(SHARE_ROWS, await fastify.supabaseAdmin.from("tryon_shares").select(SHARE_COLUMNS).in("message_id", [...new Set(messageIds)]), "Essais envoyés");
  return new Map(
    rows.map((row) => [
      row.message_id,
      {
        image: live(row, now) ? { width: row.image_width, height: row.image_height, expiresAt: row.expires_at } : null,
        pieces: pieceCards(row.pieces),
      },
    ])
  );
}

/** Comme shareCards, dans une conversation : une lecture impossible ne la fait
 * jamais échouer (chaque message montre alors sa carte de pièce). */
export async function readShareCards(fastify: Database, log: FastifyBaseLogger, messageIds: readonly string[]): Promise<Map<string, MessageTryonCard>> {
  try {
    return await shareCards(fastify, messageIds);
  } catch {
    log.warn("Essais envoyés illisibles : montrés comme une pièce envoyée");
    return new Map();
  }
}

/** Le chemin de l'image de ce message, si elle est encore gardée ; sinon null.
 * QUI a le droit de la lire se vérifie avant (route des messages, modération). */
export async function sharedImagePath(fastify: Database, messageId: string, now: number = Date.now()): Promise<string | null> {
  const [row] = parseDbRows(SHARE_ROWS, await fastify.supabaseAdmin.from("tryon_shares").select(SHARE_COLUMNS).eq("message_id", messageId).limit(1), "Essai envoyé");
  return row && live(row, now) ? row.image_path : null;
}

/** Les fichiers de l'essai d'un message qui va partir avec sa ligne (« Retirer », lib/unsend.ts) : lus AVANT, la base efface la
 * ligne de l'essai avec celle du message. Rien n'est écrit. Base qui n'a pas répondu : une erreur, jamais « aucun essai » (ses
 * fichiers resteraient en ligne, sans rien pour les retrouver). */
export async function peekShare(fastify: Database, messageId: string): Promise<{ imagePath: string; pieceUrls: string[] } | null> {
  const state = await sharesSchemaState(fastify);
  if (state === "unknown") throw new Error("Essais envoyés : schéma illisible");
  if (state !== "ready") return null;
  const [row] = parseDbRows(SHARE_ROWS, await fastify.supabaseAdmin.from("tryon_shares").select(SHARE_COLUMNS).eq("message_id", messageId).limit(1), "Essai envoyé, à retirer");
  return row ? { imagePath: row.image_path, pieceUrls: pieceUrls(row.pieces) } : null;
}

/** Ce qu'un message supprimé doit effacer du stockage : l'image de l'essai, et
 * les copies des images des pièces. La ligne est supprimée ici. Rien sans 0064. */
export async function takeShare(fastify: Database, messageId: string): Promise<{ imagePath: string; pieceUrls: string[] } | null> {
  if ((await sharesSchemaState(fastify)) !== "ready") return null;
  const { data, error } = await fastify.supabaseAdmin.from("tryon_shares").delete().eq("message_id", messageId).select(SHARE_COLUMNS);
  const [row] = parseDbRows(SHARE_ROWS, { data, error }, "Essai envoyé, à effacer");
  return row ? { imagePath: row.image_path, pieceUrls: pieceUrls(row.pieces) } : null;
}

/** Les adresses des copies d'images de ces pièces (deux tailles chacune). */
export function pieceUrls(pieces: readonly SharedPiece[]): string[] {
  return pieces.flatMap((piece) => [piece.imageUrl, piece.imageThumbUrl]);
}

/** Suppression d'un compte : les images envoyées ET reçues (les conversations
 * partent avec le compte), et les copies des pièces envoyées par les AUTRES
 * membres (les siennes sont dans son dossier). Rien sans 0064 ; base qui n'a
 * pas répondu : erreur, la suppression s'arrête, comme pour les messages. */
export async function accountShares(fastify: Database, userId: string): Promise<{ imagePaths: string[]; copies: { ownerId: string; url: string }[] }> {
  const state = await sharesSchemaState(fastify);
  if (state === "absent") return { imagePaths: [], copies: [] };
  if (state === "unknown") throw new Error("Schéma des essais envoyés illisible");
  const db = fastify.supabaseAdmin;
  const rows: ShareRow[] = [];
  for (const side of ["sender_id", "recipient_id"] as const) {
    const read = await readAll<unknown>("Essais envoyés et reçus (suppression)", () => db.from("tryon_shares").select(SHARE_COLUMNS, { count: "exact" }).eq(side, userId), ["message_id"]);
    rows.push(...parseDbRows(SHARE_ROWS, { data: read, error: null }, "Essais envoyés et reçus"));
  }
  return {
    imagePaths: rows.map((row) => row.image_path),
    copies: rows.filter((row) => row.sender_id !== userId).flatMap((row) => pieceUrls(row.pieces).map((url) => ({ ownerId: row.sender_id, url }))),
  };
}

/** La purge, au passage des recherches (routes/searches.ts), QUEL QUE SOIT
 * l'interrupteur : les images envoyées depuis plus de 30 jours (d'après l'âge
 * du fichier : rien n'y échappe, même sans sa ligne), et les empreintes des
 * essais de plus de 24 heures. Sans 0064 : rien. Ne lève jamais d'erreur. */
export async function purgeShares(fastify: Database, log: FastifyBaseLogger): Promise<void> {
  try {
    if ((await sharesSchemaState(fastify)) !== "ready") return;
    await purgeOldFiles(
      fastify.supabaseAdmin.storage.from(RESULT_BUCKET),
      { folder: SENT_RESULTS_FOLDER, maxAgeMs: SHARED_RESULT_MAX_AGE_MS, label: "Essais envoyés passés", done: `Essais envoyés depuis plus de ${SHARED_RESULT_DAYS} jours : images effacées` },
      log
    );
    await forgetOldFingerprints(fastify.supabaseAdmin);
  } catch {
    log.warn({ code: null }, "Essais envoyés : purge impossible");
  }
}
