// « Avis dans le Fil » : l'image d'un essai publiée dit elle-même ce qu'elle
// est, par le nom de son fichier, que le serveur seul choisit. La mention
// « Image générée par IA » n'est gravée qu'au bas de l'image (lib/tryon/band.ts),
// là où un cadre carré la rogne : l'app l'écrit donc aussi, et doit toujours
// savoir quand. Le savoir ne dépend ainsi ni de l'interrupteur de l'essayage,
// ni d'une lecture de plus (migration 0067), et une photo ordinaire n'est
// jamais concernée.
import type { FastifyInstance } from "fastify";
import { speaksV3 } from "../clientLevel.js";

/** Le début du nom d'une image d'essai publiée : post-media/<compte>/essai-<au hasard>.jpg. */
export const TRYON_FILE_PREFIX = "essai-";
const TRYON_FILE = new RegExp(`/${TRYON_FILE_PREFIX}[^/]+\\.jpg$`);

/** Cette image de publication est-elle celle d'un essai ? */
export function isPublishedTryon(mediaUrl: string | null): boolean {
  return mediaUrl !== null && TRYON_FILE.test(mediaUrl);
}

/** La même réponse, pour une app qui ne sait pas écrire la mention : un essai
 * publié y garde son texte et ses pièces, jamais son image, que cette app
 * montrerait comme une vraie photo du membre (elle dit « Image indisponible »).
 * Reconnu à ses champs : une publication (`mediaUrl`) ou sa carte dans un
 * message (`thumbUrl`), avec `tryon`. Rien n'est modifié sur place ; sans
 * essai, le même objet. */
export function withoutTryonPictures(value: unknown): unknown {
  if (Array.isArray(value)) {
    const entries = value.map(withoutTryonPictures);
    return entries.every((entry, index) => entry === value[index]) ? value : entries;
  }
  if (!value || typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype) return value;
  const fields = value as Record<string, unknown>;
  const changed = Object.entries(fields).flatMap(([key, entry]) => {
    const next = withoutTryonPictures(entry);
    return next === entry ? [] : [[key, next] as const];
  });
  const source = changed.length > 0 ? { ...fields, ...Object.fromEntries(changed) } : fields;
  if (!source.tryon) return source;
  if ("mediaUrl" in source) {
    const { media, ...post } = source;
    return { ...post, mediaUrl: null, mediaHdUrl: null, mediaThumbUrl: null };
  }
  return "thumbUrl" in source ? { ...source, thumbUrl: null } : source;
}

/** Branché sur toutes les réponses (app.ts) : une publication sort par une
 * dizaine de routes, aucune ne doit être oubliée. */
export function hideTryonPicturesFromOlderApps(fastify: FastifyInstance): void {
  fastify.addHook("preSerialization", async (request, reply, payload) => (reply.statusCode >= 400 || speaksV3(request) ? payload : withoutTryonPictures(payload)));
}
