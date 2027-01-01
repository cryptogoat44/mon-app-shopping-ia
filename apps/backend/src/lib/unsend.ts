// « Retirer » un message (1er janvier 2027, demande du fondateur : « la
// possibilité de retirer le message avant que le destinataire le reçoive, que
// le message disparaisse sans trace, sinon ensuite on peut le supprimer »).
// DELETE /api/messages/:id passe par ce fichier, qui décide de ce qu'il en reste :
// - l'autre membre ne l'a pas encore ouvert, dans une conversation ouverte aux
//   deux : sa ligne part d'un coup. Ni « Message supprimé », ni conversation
//   remontée, ni pastille de non-lu chez lui ;
// - sinon : « Message supprimé » reste chez l'autre membre, comme avant
//   (lib/ownErase.ts).
// Essai du Mac du 1er janvier 2027 (fc6f9ebc) : la date de suppression était écrite d'abord, et la ligne ne partait
// qu'ensuite, 0,9 à 1,3 s plus tard (11,7 s un jour de base lente). Entre les deux, sa liste montrait « Message supprimé » et un
// non-lu. Maintenant, sa liste reprend d'abord sa place d'avant, puis la ligne part : à aucun instant il n'y a de trace à lire.
// Jamais pour une invitation qui attend sa réponse : la personne qui la reçoit
// garde de quoi refuser, signaler ou bloquer, et celle qui l'a envoyée
// n'apprend pas si elle a été regardée. Jamais pour un message signalé.
// Chez son auteur, dans tous les cas, la conversation reprend la place de son
// dernier message encore montré : rien n'y dit si le message avait été ouvert.
// Limite connue : une notification déjà affichée sur le téléphone ne se
// reprend pas ; elle dit qui écrit, jamais le texte (lib/push.ts).
import type { FastifyBaseLogger, FastifyInstance } from "fastify";
import { z } from "zod";
import { readSide, type MessageRow, type Side } from "./messaging.js";
import { eraseMessage, removeMessageFiles } from "./ownErase.js";
import { openBothWays } from "./readReceipts.js";
import { peekShare } from "./tryon/shares.js";
import { parseDbRows } from "./validation.js";

const TAIL_ROWS = z.array(z.object({ id: z.guid(), sender_id: z.guid(), created_at: z.string() }));
const ID_ROWS = z.array(z.object({ id: z.guid() }));
type ShareFiles = Awaited<ReturnType<typeof peekShare>>;

/** Ce membre n'a pas encore ouvert un message envoyé à `createdAt` : il a du non-lu, et sa dernière lecture est d'avant. Les
 * dates sont comparées à la milliseconde, comme « Vu » (lib/readReceipts.ts) ; illisible : ouvert, dans le doute. */
export function unopenedBy(theirs: Pick<Side, "unread" | "last_read_at">, createdAt: string): boolean {
  if (!theirs.unread) return false;
  if (theirs.last_read_at === null) return true;
  const read = Date.parse(theirs.last_read_at);
  const sent = Date.parse(createdAt);
  return Number.isFinite(read) && Number.isFinite(sent) && read < sent;
}

/** Le dernier message de la conversation, celui-ci (`gone`) mis à part ; `reader` : tel que ce membre la voit (ses propres
 * messages supprimés n'y sont plus). */
async function newestBut(fastify: FastifyInstance, gone: MessageRow, reader: Pick<Side, "other_user_id"> | null): Promise<z.infer<typeof TAIL_ROWS>[number] | null> {
  let builder = fastify.supabaseAdmin.from("messages").select("id, sender_id, created_at").eq("conversation_id", gone.conversation_id).neq("id", gone.id);
  if (reader) builder = builder.or(`deleted_at.is.null,sender_id.eq.${reader.other_user_id}`);
  return parseDbRows(TAIL_ROWS, await builder.order("created_at", { ascending: false }).limit(1), "Message précédent")[0] ?? null;
}

/** L'autre membre n'a rien ouvert : ce message n'a jamais existé pour lui. Faux : il vient d'ouvrir la conversation, ou un
 * autre message vient d'arriver ; rien n'est changé. Les conditions de l'écriture font foi, pas la lecture d'avant. */
async function forget(fastify: FastifyInstance, row: MessageRow, theirs: Side): Promise<boolean> {
  const db = fastify.supabaseAdmin;
  let waiting = db.from("messages").select("id").eq("conversation_id", row.conversation_id).eq("sender_id", row.sender_id).neq("id", row.id).is("deleted_at", null).is("hidden_at", null);
  if (theirs.last_read_at !== null) waiting = waiting.gte("created_at", new Date(Date.parse(theirs.last_read_at) + 1).toISOString());
  const [shown, last, others] = await Promise.all([newestBut(fastify, row, theirs), newestBut(fastify, row, null), waiting.limit(1).then((result) => parseDbRows(ID_ROWS, result, "Autres messages non lus"))]);
  const side = await db
    .from("conversation_participants")
    .update({ unread: others.length > 0, ...(shown ? { last_message_at: shown.created_at } : {}) })
    .eq("conversation_id", row.conversation_id)
    .eq("user_id", theirs.user_id)
    .eq("unread", true)
    .eq("last_message_at", theirs.last_message_at)
    .select("user_id");
  if (side.error) throw new Error("Côté de l'autre membre : écriture refusée");
  if (((side.data as unknown[] | null) ?? []).length === 0) return false;
  // Aucun autre message : la base vide elle-même l'aperçu en effaçant la ligne.
  if (last) {
    const preview = await db.from("conversations").update({ last_message_id: last.id, last_sender_id: last.sender_id, last_message_at: last.created_at }).eq("id", row.conversation_id).eq("last_message_id", row.id);
    if (preview.error) throw new Error("Aperçu de la conversation : écriture refusée");
  }
  const erased = await db.from("messages").delete().eq("id", row.id).eq("sender_id", row.sender_id);
  if (erased.error) throw new Error("Ligne du message : effacement refusé");
  return true;
}

/** Ses propres réponses à ce message ne le citent plus, ouvert ou non : la citation qui s'en allait dans un cas et restait
 * dans l'autre disait si l'autre membre l'avait lu. Les réponses de l'autre membre gardent « Message indisponible ». */
async function dropOwnQuotes(fastify: FastifyInstance, log: FastifyBaseLogger, row: MessageRow): Promise<void> {
  try {
    const quotes = await fastify.supabaseAdmin.from("messages").update({ reply_to_id: null, updated_at: new Date().toISOString() }).eq("reply_to_id", row.id).eq("sender_id", row.sender_id);
    if (quotes.error) log.warn({ code: quotes.error.code ?? null }, "Message effacé, ses propres réponses le citent encore");
  } catch {
    log.warn("Message effacé, ses propres réponses le citent encore");
  }
}

/** Pas encore ouvert par l'autre membre : le message part d'un coup, avec ses fichiers. Faux : il l'a ouvert, c'est une
 * invitation, il est signalé, ou la base a refusé ; il reste alors à l'effacer comme les autres. Ne relève jamais d'erreur. */
async function withdrawUnopened(fastify: FastifyInstance, log: FastifyBaseLogger, mine: Side, row: MessageRow): Promise<boolean> {
  let share: ShareFiles = null;
  let gone = false;
  try {
    // Deux essais : un message envoyé au même instant change la place de la conversation.
    for (let attempt = 0; attempt < 2 && !gone; attempt += 1) {
      const theirs = await readSide(fastify, row.conversation_id, mine.other_user_id);
      if (!theirs || !openBothWays(mine, theirs) || !unopenedBy(theirs, row.created_at)) return false;
      if (attempt === 0) {
        // Tout ce qui peut se faire avant l'est : une fois sa liste remise en place, il ne reste que la ligne à effacer.
        const [reports, files] = await Promise.all([
          fastify.supabaseAdmin.from("reports").select("id").eq("target_type", "message").eq("target_id", row.id).limit(1).then((result) => parseDbRows(ID_ROWS, result, "Signalements du message retiré")),
          peekShare(fastify, row.id),
        ]);
        if (reports.length > 0) return false;
        share = files;
        await dropOwnQuotes(fastify, log, row);
      }
      gone = await forget(fastify, row, theirs);
    }
  } catch (error) {
    log.warn({ reason: error instanceof Error ? error.message : null }, "Message pas encore ouvert, effacé comme les autres : sa trace reste chez l'autre membre");
    return false;
  }
  if (!gone) return false;
  try {
    await removeMessageFiles(fastify, log, mine.user_id, row, share);
  } catch (error) {
    log.error({ reason: error instanceof Error ? error.message : null }, "Message retiré, fichiers restés dans le stockage");
  }
  // Jamais le texte : seulement ce qui a été fait.
  log.info({ kept: false }, "Message supprimé par son auteur");
  return true;
}

/** Supprimer un de ses messages (`mine` : son côté, lu avant) : sans trace s'il n'a pas été ouvert, « Message supprimé » chez
 * l'autre membre sinon. Faux : rien n'a changé, à réessayer. */
export async function eraseOwnMessage(fastify: FastifyInstance, log: FastifyBaseLogger, mine: Side, row: MessageRow): Promise<boolean> {
  if (!(await withdrawUnopened(fastify, log, mine, row))) {
    if (!(await eraseMessage(fastify, log, mine.user_id, row))) return false;
    await dropOwnQuotes(fastify, log, row);
  }
  try {
    const shown = await newestBut(fastify, row, mine);
    if (shown && shown.created_at !== mine.last_message_at) {
      await fastify.supabaseAdmin.from("conversation_participants").update({ last_message_at: shown.created_at }).eq("conversation_id", row.conversation_id).eq("user_id", mine.user_id).eq("last_message_at", mine.last_message_at);
    }
  } catch {
    log.warn("Message effacé, place de la conversation inchangée");
  }
  return true;
}
