// Les images d'essayage rangées par Spotto, à la demande du membre seulement
// (il les a envoyées). Toujours dans le stockage PRIVÉ (« screenshots »,
// migration 0003) : aucune adresse publique, aucune adresse signée ne sort du
// serveur ; l'image se lit par une route qui vérifie qui la demande.
// Chaque usage a son dossier fixe, sans l'identifiant du compte dans le nom :
// l'âge du fichier suffit à le purger, même si sa ligne a disparu de la base.
// L'image n'est jamais réécrite : ce sont les octets rendus par l'essai, avec
// leur bandeau « Image générée par IA » (lib/tryon/band.ts).
import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply } from "fastify";
import { ANALYSIS_BUCKET, removeWithAttempts, type StorageCleanup } from "../storage.js";

/** Le stockage privé des images d'essayage. */
export const RESULT_BUCKET = ANALYSIS_BUCKET;
/** Dossier des images envoyées dans un message (purgé à 30 jours : lib/tryon/shares.ts). */
export const SENT_RESULTS_FOLDER = "essais-envoyes";

type Storage = Pick<FastifyInstance, "supabaseAdmin">;
const bucket = (fastify: Storage) => fastify.supabaseAdmin.storage.from(RESULT_BUCKET);

/** Range l'image sous un nom au hasard dans `folder` ; renvoie son chemin (jamais une adresse). */
export async function storeResultImage(fastify: Storage, folder: string, image: Buffer): Promise<string> {
  const path = `${folder}/${randomUUID()}.jpg`;
  const { error } = await bucket(fastify).upload(path, image, { contentType: "image/jpeg", upsert: false, cacheControl: "0" });
  if (error) throw new Error("Échec de l'enregistrement de l'image d'un essai");
  return path;
}

/** Les octets d'une image rangée ; null si elle n'est plus là. */
export async function readResultImage(fastify: Storage, path: string): Promise<Buffer | null> {
  const { data, error } = await bucket(fastify).download(path);
  if (error || !data) return null;
  return Buffer.from(await data.arrayBuffer());
}

/** Efface des images rangées (STORAGE_ATTEMPTS essais). Bilan pour le journal : des nombres, jamais un chemin. */
export async function removeResultImages(fastify: Storage, paths: readonly string[]): Promise<StorageCleanup> {
  const removed = await removeWithAttempts(bucket(fastify), [...paths]);
  return { bucket: RESULT_BUCKET, removed: removed ? paths.length : 0, failed: removed ? 0 : paths.length, unreadable: false };
}

/** Répond l'image elle-même, à la seule personne qui l'a demandée : ni cache
 * partagé, ni copie gardée par l'appareil ou un intermédiaire. */
export function sendResultImage(reply: FastifyReply, image: Buffer): FastifyReply {
  return reply.header("Cache-Control", "private, no-store").header("X-Content-Type-Options", "nosniff").type("image/jpeg").send(image);
}
