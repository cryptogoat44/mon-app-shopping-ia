// « Photos vraiment privées » (30 décembre 2026, migration 0074, relecture de
// l'avocat : « utilise des adresses qui expirent, et ferme l'accès dès le
// passage en privé »). Avant, l'espace des publications (post-media) et celui
// des achats (vault-media) étaient PUBLICS : une photo réservée à ses amis, ou à
// soi, s'ouvrait pour quiconque connaissait son adresse web.
//
// Ce qui change :
// - les deux espaces deviennent privés (scripts/fermer-photos.ts, lancé à la
//   main) : plus aucune photo ne s'ouvre par son adresse d'origine ;
// - l'adresse d'origine reste écrite telle quelle dans la base. Elle ne sert
//   plus qu'à dire QUEL fichier c'est, comme pour la quarantaine (0069) ;
// - chaque réponse du serveur, déjà filtrée selon qui regarde, remplace cette
//   adresse par une adresse signée qui expire (addSignedPhotosToReplies). La
//   même est redonnée tant qu'il lui reste une heure : l'app ne recharge pas
//   ses images à chaque écran ;
// - réduire la visibilité d'une publication donne à ses fichiers un nouveau nom
//   (closeOldAddresses) : les adresses déjà données s'éteignent aussitôt.
//
// Restent publiques : les photos de profil (tout membre les voit).
// Sans la migration 0074 : rien de tout cela, tout se passe comme avant.
import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { env } from "../env.js";
import { SCHEMA_UNKNOWN_RETRY_MS, functionAbsent, type SchemaState } from "./schemaState.js";
import { extractOwnedStoragePath, removeWithAttempts, signPaths, withAttempts } from "./storage.js";

type PhotosDatabase = Pick<FastifyInstance, "supabaseAdmin" | "log">;

/** Les espaces dont les photos ne s'ouvrent que par une adresse signée. */
export const PRIVATE_BUCKETS = ["post-media", "vault-media"] as const;
/** Une adresse donnée s'ouvre 2 heures au plus… */
export const PHOTO_LINK_SECONDS = 2 * 60 * 60;
/** … et reste la même tant qu'il lui en reste une : un écran ouvert garde ses images. */
export const PHOTO_LINK_RENEW_MS = 60 * 60_000;
/** Une réponse n'attend pas plus longtemps ses adresses (sans elles, l'image ne s'affiche pas, le reste oui). */
const SIGN_WAIT_MS = 3_000;
/** Changer la visibilité n'attend pas plus longtemps ses fichiers : le reste se finit après la réponse. */
const RENAME_WAIT_MS = 8_000;
/** Adresses gardées en mémoire (environ 10 Mo) ; au-delà, les plus anciennes sont oubliées. */
const LINKS_MAX = 20_000;

// ---- La migration est-elle là ? ----

const SCHEMA_RETRY_MS = 5 * 60_000;
let known: { state: SchemaState; at: number } | null = null;

/** La base a-t-elle 0074 ? Présente : mémorisé ; absente : relu au bout de 5 minutes ; illisible : de 30 secondes. */
export async function privatePhotosReady(fastify: Pick<FastifyInstance, "supabaseAdmin">, now: () => number = Date.now): Promise<boolean> {
  if (!known || (known.state !== "ready" && now() - known.at >= (known.state === "absent" ? SCHEMA_RETRY_MS : SCHEMA_UNKNOWN_RETRY_MS))) {
    let state: SchemaState = "unknown";
    try {
      const { data, error } = await fastify.supabaseAdmin.rpc("private_photos_version");
      state = !error && typeof data === "number" && data >= 1 ? "ready" : functionAbsent(error) ? "absent" : "unknown";
    } catch {
      // Base injoignable : inconnue.
    }
    known = { state, at: now() };
  }
  return known.state === "ready";
}

// ---- Reconnaître une photo de notre stockage ----

const ORIGINAL_ADDRESS = /^\/storage\/v1\/object\/public\/(post-media|vault-media)\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\/[^/?#]+)$/;

const ORIGIN = new URL(env.SUPABASE_URL).origin;

/** Le fichier que cette adresse d'origine désigne (« espace/compte/nom ») ; null : ni chez nous, ni d'un membre. */
function fileOf(url: string): string | null {
  const found = url.startsWith(`${ORIGIN}/`) ? ORIGINAL_ADDRESS.exec(url.slice(ORIGIN.length)) : null;
  return found ? `${found[1]}/${found[2]}` : null;
}

/** Une adresse que le serveur signerait. Un membre ne peut pas la donner comme
 * image d'une pièce : elle lui ouvrirait la photo de quelqu'un d'autre. */
export function isMemberPhoto(url: string): boolean {
  return fileOf(url) !== null;
}

/** Les champs des réponses où le SERVEUR écrit l'adresse d'une photo. Liste
 * fermée : jamais un texte écrit par un membre (message, légende, lien), où
 * coller l'adresse d'une photo la ferait signer. */
const PHOTO_FIELDS = new Set(["imageUrl", "imageThumbUrl", "mediaUrl", "mediaThumbUrl", "thumbUrl", "coverUrl"]);
/** Les mêmes, dans « Mes données » (les colonnes de la base). */
const EXPORT_FIELDS = new Set(["image_url", "image_thumb_url", "media_url", "media_thumb_url", "wish_image_url", "wish_image_thumb_url", "friends_image_url", "friends_image_thumb_url"]);

/** La même valeur, où chaque photo de ces champs passe par `swap` ; le même objet si rien ne change. */
function eachPhoto(value: unknown, fields: ReadonlySet<string>, swap: (url: string) => string): unknown {
  if (Array.isArray(value)) {
    let changed: unknown[] | null = null;
    value.forEach((entry, index) => {
      const next = eachPhoto(entry, fields, swap);
      if (next !== entry) (changed ??= [...value])[index] = next;
    });
    return changed ?? value;
  }
  if (!value || typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype) return value;
  const source = value as Record<string, unknown>;
  let changed: Record<string, unknown> | null = null;
  for (const [key, entry] of Object.entries(source)) {
    let next: unknown = entry;
    if (typeof entry === "string") {
      // « url » n'est une photo que dans { url, thumbUrl } (les photos d'une publication).
      if (fields.has(key) || (key === "url" && typeof source.thumbUrl === "string")) next = swap(entry);
    } else if (key === "images" && Array.isArray(entry)) {
      // Les photos d'une publication signalée : une liste d'adresses.
      const swapped = entry.map((item: unknown) => (typeof item === "string" ? swap(item) : eachPhoto(item, fields, swap)));
      if (swapped.some((item, index) => item !== entry[index])) next = swapped;
    } else {
      next = eachPhoto(entry, fields, swap);
    }
    if (next !== entry) (changed ??= { ...source })[key] = next;
  }
  return changed ?? value;
}

// ---- Signer ----

const links = new Map<string, { url: string; until: number }>();

/** Oublie tout (tests seulement). */
export function resetPhotoAddresses(): void {
  known = null;
  links.clear();
}

const freshLink = (file: string): string | null => {
  const link = links.get(file);
  return link !== undefined && link.until - Date.now() >= PHOTO_LINK_RENEW_MS ? link.url : null;
};

function byBucket(files: Iterable<string>): Map<string, string[]> {
  const paths = new Map<string, string[]>();
  for (const file of files) {
    const slash = file.indexOf("/");
    const bucket = file.slice(0, slash);
    paths.set(bucket, [...(paths.get(bucket) ?? []), file.slice(slash + 1)]);
  }
  return paths;
}

/** Signe ces fichiers (« espace/chemin »), sans la mémoire commune. */
async function signFiles(fastify: PhotosDatabase, files: Iterable<string>, seconds: number): Promise<Map<string, string>> {
  const signed = new Map<string, string>();
  await Promise.all(
    [...byBucket(files)].map(async ([bucket, paths]) => {
      const found = await signPaths(fastify, bucket, paths, seconds);
      if (!found) fastify.log.warn({ bucket, count: paths.length }, "Photos : adresses signées impossibles");
      for (const [path, url] of found ?? []) signed.set(`${bucket}/${path}`, url);
    })
  );
  return signed;
}

async function refreshLinks(fastify: PhotosDatabase, files: string[]): Promise<void> {
  // L'heure d'AVANT l'appel : une adresse n'est jamais crue plus longue qu'elle n'est.
  const until = Date.now() + PHOTO_LINK_SECONDS * 1000;
  for (const [file, url] of await signFiles(fastify, files, PHOTO_LINK_SECONDS)) {
    // Signée entre-temps pour une autre réponse : la première reste, la même pour tous.
    if (freshLink(file) !== null) continue;
    links.delete(file);
    links.set(file, { url, until });
  }
  for (const oldest of links.keys()) {
    if (links.size <= LINKS_MAX) break;
    links.delete(oldest);
  }
}

/** `work`, mais pas plus de `ms` ; il se finit alors tout seul. */
async function atMost(work: Promise<void>, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([work, new Promise<void>((resolve) => (timer = setTimeout(resolve, ms)))]);
  clearTimeout(timer);
}

/** La même réponse, où chaque photo a son adresse signée. Le stockage ne répond
 * pas, ou le fichier manque : l'adresse d'origine reste, jamais une erreur. */
export async function withShownPhotos<T>(fastify: PhotosDatabase, value: T): Promise<T> {
  const files = new Set<string>();
  eachPhoto(value, PHOTO_FIELDS, (url) => {
    const file = fileOf(url);
    if (file !== null) files.add(file);
    return url;
  });
  if (files.size === 0) return value;
  const missing = [...files].filter((file) => freshLink(file) === null);
  if (missing.length > 0) await atMost(refreshLinks(fastify, missing), SIGN_WAIT_MS);
  return eachPhoto(value, PHOTO_FIELDS, (url) => {
    const file = fileOf(url);
    return (file !== null && freshLink(file)) || url;
  }) as T;
}

/** L'adresse à montrer d'un fichier que le serveur a lui-même choisi (l'image
 * d'une page look) : signée, ou l'adresse d'origine sans la migration 0074. */
export async function shownAddress(fastify: PhotosDatabase, bucket: (typeof PRIVATE_BUCKETS)[number], path: string): Promise<string> {
  const original = fastify.supabaseAdmin.storage.from(bucket).getPublicUrl(path).data.publicUrl;
  if (!(await privatePhotosReady(fastify))) return original;
  const file = `${bucket}/${path}`;
  if (freshLink(file) === null) await atMost(refreshLinks(fastify, [file]), SIGN_WAIT_MS);
  return freshLink(file) ?? original;
}

/** « Mes données » : ses photos, avec des adresses qui s'ouvrent encore `seconds`. */
export async function withExportPhotos<T>(fastify: PhotosDatabase, value: T, seconds: number): Promise<T> {
  if (!(await privatePhotosReady(fastify))) return value;
  // Les pages look rangent leur image hors du dossier du compte.
  const looks = `${ORIGIN}/storage/v1/object/public/post-media/looks/`;
  const exported = (url: string): string | null => fileOf(url) ?? (url.startsWith(looks) && !/[?#]/.test(url) ? `post-media/looks/${url.slice(looks.length)}` : null);
  const files = new Set<string>();
  eachPhoto(value, EXPORT_FIELDS, (url) => {
    const file = exported(url);
    if (file !== null) files.add(file);
    return url;
  });
  const signed = await signFiles(fastify, files, seconds);
  return eachPhoto(value, EXPORT_FIELDS, (url) => signed.get(exported(url) ?? "") ?? url) as T;
}

/** Branché sur toutes les réponses (app.ts), en dernier : une photo sort par une
 * dizaine de routes, aucune ne doit être oubliée. */
export function addSignedPhotosToReplies(fastify: FastifyInstance): void {
  fastify.addHook("preSerialization", async (_request, reply, payload) => {
    if (reply.statusCode >= 400 || !(await privatePhotosReady(fastify))) return payload;
    return withShownPhotos(fastify, payload);
  });
}

// ---- Éteindre les adresses déjà données ----

const UUID = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/;
const IN_USE = z.array(z.string());

/** Donne un nouveau nom à ces photos de `userId` : leurs anciennes adresses,
 * signées ou non, n'ouvrent plus rien. Copier, changer la base (d'un coup :
 * photo_files_renamed, 0074), puis effacer : arrêté n'importe où, aucune photo
 * n'est perdue. Un échec laisse tout en place : les adresses déjà données
 * s'éteignent alors seules, en 2 heures au plus. */
async function renameFiles(fastify: PhotosDatabase, userId: string, urls: readonly string[]): Promise<void> {
  const renewed = new Map<string, string>();
  const moves = [...new Set(urls)].flatMap((url) => {
    for (const bucket of PRIVATE_BUCKETS) {
      const from = extractOwnedStoragePath(url, bucket, userId);
      if (from === null) continue;
      const name = from.slice(userId.length + 1);
      // Une photo et sa miniature gardent un nom commun ; « essai- » et « -mini » restent.
      const id = UUID.exec(name)?.[0];
      if (id !== undefined && !renewed.has(id)) renewed.set(id, randomUUID());
      const to = `${userId}/${id === undefined ? `${randomUUID()}-${name}` : name.replace(id, renewed.get(id)!)}`;
      const files = fastify.supabaseAdmin.storage.from(bucket);
      return [{ url, bucket, files, from, to, newUrl: files.getPublicUrl(to).data.publicUrl }];
    }
    return [];
  });
  if (moves.length === 0) return;

  const erase = async (kept: typeof moves, side: "from" | "to") => {
    const done = await Promise.all(PRIVATE_BUCKETS.map((bucket) => removeWithAttempts(fastify.supabaseAdmin.storage.from(bucket), kept.filter((move) => move.bucket === bucket).map((move) => move[side]))));
    if (done.includes(false)) fastify.log.error({ count: kept.length }, "Visibilité réduite : fichiers restés dans le stockage");
  };

  const copies = await Promise.all(moves.map((move) => withAttempts(() => move.files.copy(move.from, move.to), (result) => !result.error)));
  if (copies.includes(null)) {
    fastify.log.error({ count: moves.length }, "Visibilité réduite : photos non renommées, leurs adresses s'éteignent seules");
    return erase(moves, "to");
  }
  const answer = await withAttempts(
    async () => fastify.supabaseAdmin.rpc("photo_files_renamed", { p_user_id: userId, p_from: moves.map((move) => move.url), p_to: moves.map((move) => move.newUrl) }),
    (result) => !result.error && IN_USE.safeParse(result.data).success
  );
  if (!answer) {
    // On ne sait pas lequel des deux noms la base garde : les deux fichiers restent.
    fastify.log.error({ count: moves.length }, "Visibilité réduite : nouveaux noms peut-être non enregistrés, rien n'est effacé");
    return;
  }
  const inUse = new Set(answer.data as string[]);
  const moved = moves.filter((move) => inUse.has(move.newUrl));
  for (const move of moved) links.delete(`${move.bucket}/${move.from}`);
  // Photo changée ou effacée entre-temps : la copie ne sert à personne.
  await Promise.all([erase(moved, "from"), erase(moves.filter((move) => !inUse.has(move.newUrl)), "to")]);
}

/** Moins de monde peut voir ces photos de `userId` : les adresses déjà données
 * s'éteignent. 8 secondes au plus ; jamais une erreur. Sans 0074 : rien. */
export async function closeOldAddresses(fastify: PhotosDatabase, userId: string, urls: readonly (string | null)[]): Promise<void> {
  if (!(await privatePhotosReady(fastify))) return;
  const work = renameFiles(fastify, userId, urls.flatMap((url) => (url === null ? [] : [url]))).catch(() => {
    fastify.log.error("Visibilité réduite : photos non renommées, leurs adresses s'éteignent seules");
  });
  await atMost(work, RENAME_WAIT_MS);
}
