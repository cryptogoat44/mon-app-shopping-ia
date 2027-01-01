// « Données » : les images. La page du site n'a le droit de charger aucune autre
// adresse que la sienne : une photo de membre ou l'image d'une boutique passe
// donc par ce serveur, réduite, sans ses métadonnées. L'écran ne reçoit qu'un
// jeton tiré au hasard, valable dix minutes pour la session qui l'a demandé :
// jamais l'adresse d'une photo.
import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { env } from "../../../env.js";
import { QUARANTINE_BUCKET } from "../../moderationFiles.js";
import { optimizePhoto } from "../../photos.js";
import { downloadPublicImage } from "../../publicImage.js";
import { readResultImage } from "../../tryon/resultFiles.js";
import { sharedImagePath } from "../../tryon/shares.js";

/** Une adresse de la base, ou l'essai joint à un message signalé. */
export type ImageSource = { url: string; large?: boolean } | { tryonMessage: string; large?: boolean };

const TOKEN_MS = 10 * 60_000;
const TOKENS_MAX = 5_000;
/** Par demande, et en même temps. */
export const IMAGES_PER_CALL = 12;
const AT_ONCE = 4;
const SMALL_SIDE = 176;
const LARGE_SIDE = 1_000;
const QUALITY = 76;

type Storage = Pick<FastifyInstance, "supabaseAdmin">;

const offered = new Map<string, { session: number; source: ImageSource; until: number }>();

/** Un jeton pour cette image, pour cette session. */
export function offerImage(session: number, source: ImageSource, now: number = Date.now()): string {
  for (const [token, entry] of offered) {
    if (entry.until > now && offered.size < TOKENS_MAX) break;
    offered.delete(token);
  }
  const token = randomUUID();
  offered.set(token, { session, source, until: now + TOKEN_MS });
  return token;
}

/** Tests seulement. */
export function forgetImages(): void {
  offered.clear();
}

const ORIGIN = new URL(env.SUPABASE_URL).origin;
const OURS = /^\/storage\/v1\/object\/public\/(post-media|vault-media|avatars)\/([0-9a-f-]{36})\/([^/?#]+)$/;

/** Une photo d'un membre se lit dans notre stockage, même privée ou masquée. */
async function readOurs(fastify: Storage, url: string): Promise<Buffer | null | undefined> {
  const found = url.startsWith(`${ORIGIN}/`) ? OURS.exec(url.slice(ORIGIN.length)) : null;
  if (!found) return undefined;
  const [, bucket, folder, name] = found as unknown as [string, string, string, string];
  for (const place of [
    { bucket, path: `${folder}/${name}` },
    { bucket: QUARANTINE_BUCKET, path: `${folder}/${bucket}__${name}` },
  ]) {
    const { data, error } = await fastify.supabaseAdmin.storage.from(place.bucket).download(place.path);
    if (!error && data) return Buffer.from(await data.arrayBuffer());
  }
  return null;
}

async function readSource(fastify: FastifyInstance, source: ImageSource): Promise<Buffer | null> {
  if ("tryonMessage" in source) {
    const path = await sharedImagePath(fastify, source.tryonMessage);
    return path ? readResultImage(fastify, path) : null;
  }
  const ours = await readOurs(fastify, source.url);
  return ours === undefined ? downloadPublicImage(source.url) : ours;
}

/** Jeton → l'image en base64 ; null : jeton fini, image partie ou illisible. */
export async function loadImages(fastify: FastifyInstance, session: number, tokens: readonly string[], now: number = Date.now()): Promise<Record<string, string | null>> {
  const images: Record<string, string | null> = {};
  const waiting = [...new Set(tokens)];
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (let token = waiting.shift(); token !== undefined; token = waiting.shift()) {
        const entry = offered.get(token);
        images[token] = null;
        if (!entry || entry.session !== session || entry.until <= now) continue;
        try {
          const bytes = await readSource(fastify, entry.source);
          if (bytes) images[token] = (await optimizePhoto(bytes, entry.source.large ? LARGE_SIDE : SMALL_SIDE, QUALITY)).toString("base64");
        } catch {
          // Une image absente n'empêche pas de lire l'écran : la page montre un cadre vide.
        }
      }
    })
  );
  return images;
}
