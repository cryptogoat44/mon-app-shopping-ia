// Effacer ce qu'un membre a publié ou envoyé : une publication, un message.
// La même suite pour le geste d'un seul (DELETE /api/posts/:id, DELETE
// /api/messages/:id) et pour le retrait de l'accord d'essayage, qui peut les
// effacer tous (lib/tryon/ownImages.ts). QUI demande se vérifie avant.
import type { FastifyBaseLogger, FastifyInstance } from "fastify";
import { isDeleted } from "./messageActions.js";
import type { MessageRow } from "./messaging.js";
import { closeOldAddresses } from "./photoAddresses.js";
import { extraPhotoUrls } from "./postExtras.js";
import { extractOwnedStoragePath, removeOwnedFiles, storageLeftovers } from "./storage.js";
import { removeResultImages } from "./tryon/resultFiles.js";
import { storedPieces } from "./tryon/posts.js";
import { pieceUrls, takeShare } from "./tryon/shares.js";
import { deleteWishCopy } from "./wishShare.js";

/** Supprime cette publication de `userId`, avec ses photos. Faux : la base a
 * refusé, rien n'est parti. Lecture impossible : une erreur, avant toute
 * suppression ; jamais une photo laissée derrière une publication supprimée. */
export async function erasePost(fastify: FastifyInstance, log: FastifyBaseLogger, userId: string, post: { id: string; media_url: string | null; media_thumb_url: string | null }): Promise<boolean> {
  // Photos 2 à 5 (migration 0047) : lues AVANT la suppression (la base les
  // efface en cascade), pour effacer aussi leurs fichiers.
  const extraFiles = await extraPhotoUrls(fastify, userId, post.id);
  // Essai publié (migration 0067) : les copies des images de ses pièces, de même.
  extraFiles.push(...pieceUrls(await storedPieces(fastify, post)));

  const { error } = await fastify.supabaseAdmin.from("posts").delete().eq("id", post.id).eq("user_id", userId);
  if (error) {
    log.error({ error }, "Échec de suppression d'une publication");
    return false;
  }

  // Plusieurs essais : la publication n'est plus là, personne ne reviendrait effacer une photo restée en ligne.
  const urls = [post.media_url, post.media_thumb_url, ...extraFiles];
  const leftovers = storageLeftovers([await removeOwnedFiles(fastify, "post-media", urls.flatMap((url) => (url ? [{ ownerId: userId, url }] : [])))]);
  if (leftovers.length > 0) log.error({ leftovers }, "Publication supprimée : fichiers restés dans le stockage");
  // Un achat garde sa photo dans « Mes achats » : ceux qui ne la voyaient que par la publication en perdent l'adresse.
  if (post.media_url && extractOwnedStoragePath(post.media_url, "vault-media", userId) !== null) await closeOldAddresses(fastify, userId, [post.media_url]);
  return true;
}

/** Les fichiers d'un message qui n'est plus : la copie de l'image de l'envie jointe, l'image de l'essai et les copies de ses pièces. */
export async function removeMessageFiles(fastify: FastifyInstance, log: FastifyBaseLogger, userId: string, row: MessageRow, share: { imagePath: string; pieceUrls: string[] } | null): Promise<void> {
  await deleteWishCopy(fastify, userId, [...new Set([row.wish_image_url, row.wish_image_thumb_url, ...(share?.pieceUrls ?? [])])]);
  if (share && (await removeResultImages(fastify, [share.imagePath])).failed > 0) log.error("Message supprimé, image de l'essai restée (purge à 30 jours)");
}

/** Supprime ce message de `userId` pour les deux membres (migration 0044) :
 * vrai aussi s'il l'était déjà. Un contenu signalé est gardé pour la
 * modération, jamais montré. Faux : rien n'a changé, à réessayer. */
export async function eraseMessage(fastify: FastifyInstance, log: FastifyBaseLogger, userId: string, row: MessageRow): Promise<boolean> {
  if (isDeleted(row)) return true;
  const db = fastify.supabaseAdmin;
  const reports = await db.from("reports").select("id").eq("target_type", "message").eq("target_id", row.id).limit(1);
  if (reports.error) {
    // Dans le doute, rien n'est effacé.
    log.error({ error: reports.error }, "Échec de lecture des signalements d'un message à supprimer");
    return false;
  }
  const kept = ((reports.data as unknown[] | null) ?? []).length > 0;
  const now = new Date().toISOString();
  const erased = {
    body: null,
    wish_title: null,
    wish_image_url: null,
    wish_image_thumb_url: null,
    wish_merchant_name: null,
    wish_merchant_url: null,
    wish_product_match_id: null,
    wish_price_min: null,
    wish_currency: null,
    post_id: null,
    shared_post: false,
    reply_to_id: null,
  };
  const { error } = await db
    .from("messages")
    .update({ deleted_at: now, updated_at: now, ...(kept ? {} : erased) })
    .eq("id", row.id)
    .eq("sender_id", userId)
    .is("deleted_at", null);
  if (error) {
    log.error({ error }, "Échec de la suppression d'un message");
    return false;
  }
  // Ses « j'aime » partent avec lui ; les réponses qui le citaient sont
  // relues par l'app de l'autre membre (elles montrent « Message indisponible »).
  const [reactions, quoting] = await Promise.all([
    db.from("message_reactions").delete().eq("message_id", row.id),
    db.from("messages").update({ updated_at: now }).eq("reply_to_id", row.id),
  ]);
  if (reactions.error || quoting.error) log.warn({ code: (reactions.error ?? quoting.error)?.code ?? null }, "Message supprimé, suites incomplètes");
  // La copie de l'image de l'envie jointe : effacée du stockage, sauf contenu
  // conservé. « Avis » : l'image de l'essai et les copies de ses pièces aussi
  // (conservée pour la modération, elle part quand même au bout de 30 jours).
  if (!kept) {
    let share: Awaited<ReturnType<typeof takeShare>> = null;
    try {
      share = await takeShare(fastify, row.id);
    } catch (shareError) {
      log.error({ error: shareError }, "Message supprimé, essai envoyé non effacé (purge à 30 jours)");
    }
    await removeMessageFiles(fastify, log, userId, row, share);
  }
  // Jamais le texte : seulement ce qui a été fait.
  log.info({ kept }, "Message supprimé par son auteur");
  return true;
}
