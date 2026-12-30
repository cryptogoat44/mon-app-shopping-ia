// La « quarantaine » (30 décembre 2026, étape 0 du site d'administration,
// migration 0069) : une photo masquée par la modération quitte vraiment son
// adresse publique. Avant, un contenu masqué disparaissait de l'app, mais son
// fichier restait lisible par quiconque avait gardé son adresse ; et une image
// retirée était effacée tout de suite, sans rien pour répondre à une
// contestation.
//
// Qui décide quoi : la BASE dit quels fichiers ranger, remettre ou effacer,
// d'après ce qui est masqué maintenant (moderation_files_sync) ; ICI, on les
// déplace. Aucune décision ne dépend donc d'un déplacement réussi, et une
// panne se rattrape toute seule au passage suivant (toutes les 5 minutes).
//
// Déplacer, sans jamais rien perdre : copier, relire la copie, la comparer
// octet par octet, effacer l'original, puis vérifier qu'il n'est plus là. Tant
// que ces cinq étapes ne sont pas faites, le fichier n'est pas dit « rangé » ;
// arrêté au milieu, il est aux deux endroits, et on recommence. (Pas la
// fonction « move » du stockage : un stockage plus ancien ignorerait l'espace
// d'arrivée sans le dire, et laisserait la photo publique.)
//
// L'adresse publique reste écrite telle quelle dans les contenus : une photo
// rétablie retrouve la même. Pendant ce temps, l'administrateur et la personne
// concernée la voient par une adresse signée courte.
//
// ⚠️ Une copie peut rester jusqu'à une heure dans le cache du réseau d'images de
// Supabase (durée demandée à l'envoi de chaque photo) : à mesurer en vrai.
//
// Sans la migration 0069 : rien de tout cela, tout se passe comme avant.
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { raiseAlert } from "./alerts.js";
import { chunks, readAll } from "./pagedReads.js";
import { SCHEMA_UNKNOWN_RETRY_MS, functionAbsent, type SchemaState } from "./schemaState.js";
import { emptyUserFolder, extractOwnedStoragePath, removeWithAttempts, withAttempts, type StorageCleanup } from "./storage.js";
import { DatabaseReadError, parseDbRows } from "./validation.js";

export type FilesDatabase = Pick<FastifyInstance, "supabaseAdmin" | "log">;

/** L'espace PRIVÉ des photos masquées ou retirées. */
export const QUARANTINE_BUCKET = "quarantaine";
/** Une image retirée par la modération est gardée ce temps-là, puis effacée. */
export const REMOVED_IMAGE_DAYS = 30;
/** Les espaces publics d'où une photo peut partir. */
const PUBLIC_BUCKETS = ["post-media", "vault-media", "avatars"] as const;

/** Durée des adresses signées : l'administrateur qui juge ; la personne qui regarde ses propres photos. */
export const ADMIN_LINK_SECONDS = 10 * 60;
export const OWN_LINK_SECONDS = 60 * 60;
/** Dans le fichier « Mes données » : le temps de l'ouvrir et d'enregistrer ses photos. */
export const EXPORT_LINK_SECONDS = 24 * 60 * 60;

/** Le passage qui rattrape tout. */
export const FILES_TICK_MS = 5 * 60_000;
/** Une décision n'attend pas plus longtemps ses fichiers : le reste se finit après la réponse. */
export const FILES_WAIT_MS = 8_000;
/** Fichiers traités à la fois (chacun est relu en mémoire). */
const AT_ONCE = 4;
/** La base réserve un fichier 5 minutes : au bout de 2, on n'efface plus rien (un autre passage va le reprendre). */
const MOVE_MAX_MS = 2 * 60_000;
/** Garde-fou d'un passage : 400 fichiers ; la suite au suivant. */
const MAX_ROUNDS = 100;
/** Au 3e échec d'un même fichier (un quart d'heure environ), le fondateur est prévenu. */
const ALERT_AFTER_ATTEMPTS = 3;

// ---- La migration est-elle là ? ----

const SCHEMA_RETRY_MS = 5 * 60_000;
let known: { state: SchemaState; at: number } | null = null;

/** La base a-t-elle 0069 ? Présente : mémorisé ; absente : relu au bout de 5 minutes ; illisible : de 30 secondes. */
export async function moderationFilesSchemaState(fastify: FilesDatabase, now: () => number = Date.now): Promise<SchemaState> {
  if (known && (known.state === "ready" || now() - known.at < (known.state === "absent" ? SCHEMA_RETRY_MS : SCHEMA_UNKNOWN_RETRY_MS))) return known.state;
  let state: SchemaState = "unknown";
  try {
    const { data, error } = await fastify.supabaseAdmin.rpc("moderation_files_version");
    state = !error && typeof data === "number" && data >= 1 ? "ready" : functionAbsent(error) ? "absent" : "unknown";
  } catch {
    // Base injoignable : inconnue.
  }
  known = { state, at: now() };
  return state;
}

// ---- Déplacer un fichier ----

interface Place {
  bucket: string;
  path: string;
}

/** Où est ce fichier, et où il se range. null : pas un fichier de notre stockage public, dans le dossier de cette personne. */
function placesOf(url: string, ownerId: string): { live: Place; kept: Place } | null {
  for (const bucket of PUBLIC_BUCKETS) {
    const path = extractOwnedStoragePath(url, bucket, ownerId);
    // Le nom rangé dit d'où il vient : deux fichiers de même nom ne se remplacent jamais.
    if (path) return { live: { bucket, path }, kept: { bucket: QUARANTINE_BUCKET, path: `${ownerId}/${bucket}__${path.slice(ownerId.length + 1)}` } };
  }
  return null;
}

const LIST_LIMIT = 100;

/** Le fichier est-il là ? Par la liste du dossier (jamais servie par un cache) ; null : le stockage ne répond pas,
 * ou sa liste est pleine sans lui (la recherche par nom n'a pas joué) : on ne sait pas, jamais « il n'y est plus ». */
async function isThere(fastify: FilesDatabase, place: Place): Promise<boolean | null> {
  const slash = place.path.lastIndexOf("/");
  const name = place.path.slice(slash + 1);
  const listing = await withAttempts(
    () => fastify.supabaseAdmin.storage.from(place.bucket).list(place.path.slice(0, slash), { limit: LIST_LIMIT, search: name }),
    (result) => !result.error && result.data !== null
  );
  if (!listing?.data) return null;
  if (listing.data.some((entry) => entry.name === name && entry.id !== null)) return true;
  return listing.data.length < LIST_LIMIT ? false : null;
}

async function read(fastify: FilesDatabase, place: Place): Promise<{ bytes: Buffer; type: string } | null> {
  const file = await withAttempts(() => fastify.supabaseAdmin.storage.from(place.bucket).download(place.path), (result) => !result.error && result.data !== null);
  if (!file?.data) return null;
  return { bytes: Buffer.from(await file.data.arrayBuffer()), type: file.data.type.startsWith("image/") ? file.data.type : "image/jpeg" };
}

/** done : c'est fait, vérifié ; missing : le fichier n'est nulle part ; failed : rien n'est sûr, à recommencer. */
type Outcome = "done" | "missing" | "failed";

async function move(fastify: FilesDatabase, from: Place, to: Place): Promise<Outcome> {
  const startedAt = Date.now();
  const there = await isThere(fastify, from);
  if (there === null) return "failed";
  if (!there) {
    // Déjà parti (un passage précédent, arrêté juste avant de le dire) ?
    const arrived = await isThere(fastify, to);
    return arrived === null ? "failed" : arrived ? "done" : "missing";
  }
  const original = await read(fastify, from);
  if (!original) return "failed";
  const target = fastify.supabaseAdmin.storage.from(to.bucket);
  const sent = await withAttempts(() => target.upload(to.path, original.bytes, { contentType: original.type, upsert: true }), (result) => !result.error);
  if (!sent) return "failed";
  const copy = await read(fastify, to);
  if (!copy || !copy.bytes.equals(original.bytes)) return "failed";
  if (Date.now() - startedAt > MOVE_MAX_MS) return "failed";
  // Un seul essai : le passage suivant recommence, avec une nouvelle vérification de la copie.
  const removed = await fastify.supabaseAdmin.storage.from(from.bucket).remove([from.path]);
  if (removed.error) return "failed";
  return (await isThere(fastify, from)) === false ? "done" : "failed";
}

async function erase(fastify: FilesDatabase, places: { live: Place; kept: Place }): Promise<Outcome> {
  const erased = await Promise.all([places.live, places.kept].map((place) => removeWithAttempts(fastify.supabaseAdmin.storage.from(place.bucket), [place.path])));
  return erased.every(Boolean) ? "done" : "failed";
}

/** La ligne a disparu pendant le déplacement. Compte supprimé : plus aucune
 * copie nulle part. Sinon, un autre passage a déjà fini ce fichier : on n'y
 * touche pas (l'effacer ferait perdre une photo tout juste rétablie). */
async function eraseIfAccountGone(fastify: FilesDatabase, userId: string, places: { live: Place; kept: Place }): Promise<void> {
  const { data, error } = await fastify.supabaseAdmin.from("profiles").select("id").eq("id", userId).limit(1);
  if (!error && Array.isArray(data) && data.length === 0) await erase(fastify, places);
}

// ---- Un passage ----

const CLAIMED = z.array(z.object({ id: z.guid(), user_id: z.guid(), url: z.string(), state: z.enum(["pending", "restoring", "purging"]), attempts: z.number() }));
type Claimed = z.infer<typeof CLAIMED>[number];

const STEP = { pending: "masquage", restoring: "retour", purging: "effacement" } as const;

async function settleOne(fastify: FilesDatabase, row: Claimed): Promise<void> {
  const places = placesOf(row.url, row.user_id);
  let outcome: Outcome = "failed";
  try {
    if (!places) outcome = "missing";
    else if (row.state === "pending") outcome = await move(fastify, places.live, places.kept);
    else if (row.state === "restoring") outcome = await move(fastify, places.kept, places.live);
    else outcome = await erase(fastify, places);
  } catch {
    // Panne : à recommencer.
  }
  const { data, error } = await fastify.supabaseAdmin.rpc("moderation_files_done", { p_id: row.id, p_worked: row.state, p_result: outcome });
  // La base n'a pas noté : la réservation tombe au bout de 5 minutes, puis on recommence (sans danger).
  if (error) throw new DatabaseReadError("Photos masquées : résultat non noté");
  if (data === "gone" && places) await eraseIfAccountGone(fastify, row.user_id, places);
  if (outcome !== "failed") return;
  // Des nombres et l'étape, jamais une adresse ni un compte.
  fastify.log.warn({ step: STEP[row.state], attempts: row.attempts }, "Photos masquées : le stockage refuse, nouvel essai plus tard");
  if (row.attempts >= ALERT_AFTER_ATTEMPTS) {
    raiseAlert(fastify.log, {
      kind: "fichier_masque",
      message:
        row.state === "pending"
          ? "Une photo masquée est encore à son adresse publique : le stockage refuse de la ranger"
          : row.state === "restoring"
            ? "Une photo rétablie n'est pas encore revenue : le stockage refuse de la remettre"
            : "Une photo à effacer est encore là : le stockage refuse de l'effacer",
      tags: { etape: STEP[row.state] },
      onceKey: `fichier_masque:${row.state}`,
    });
  }
}

/** Un passage : ce que la base demande, jusqu'à ce qu'il ne reste rien à faire
 * maintenant. Ne lève jamais d'erreur : ce qui manque sera repris. */
export async function settleModerationFiles(fastify: FilesDatabase): Promise<void> {
  try {
    if ((await moderationFilesSchemaState(fastify)) !== "ready") return;
    const synced = await fastify.supabaseAdmin.rpc("moderation_files_sync");
    if (synced.error) throw new DatabaseReadError("Photos masquées : état illisible");
    if (synced.data === 0) return;
    for (let round = 0; round < MAX_ROUNDS; round += 1) {
      const rows = parseDbRows(CLAIMED, await fastify.supabaseAdmin.rpc("moderation_files_claim", { p_limit: AT_ONCE }), "Photos masquées");
      if (rows.length === 0) return;
      await Promise.all(rows.map((row) => settleOne(fastify, row)));
    }
  } catch (error) {
    fastify.log.error({ errorName: error instanceof Error ? error.name : "inconnue" }, "Photos masquées : passage interrompu, repris plus tard");
  }
}

const TARGET_ROWS = z.array(z.object({ target_user_id: z.guid().nullable() }));
const STATE_ROWS = z.array(z.object({ state: z.string() }));

/** Après une décision : déplace les fichiers (FILES_WAIT_MS au plus ; la suite
 * après la réponse), puis dit s'il en reste un de cette personne à sa place
 * d'avant. Base muette : vrai, jamais « c'est fait » sans le savoir. */
export async function settleAfterDecision(fastify: FilesDatabase, actionId: string, waitMs: number = FILES_WAIT_MS): Promise<{ filesPending: boolean }> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    settleModerationFiles(fastify),
    new Promise<void>((resolve) => {
      timeout = setTimeout(resolve, waitMs);
    }),
  ]);
  clearTimeout(timeout);
  try {
    const db = fastify.supabaseAdmin;
    const [action] = parseDbRows(TARGET_ROWS, await db.from("moderation_actions").select("target_user_id").eq("id", actionId).limit(1), "Décision de modération");
    if (!action?.target_user_id) return { filesPending: false };
    const left = parseDbRows(
      STATE_ROWS,
      await db.from("moderation_files").select("state").eq("user_id", action.target_user_id).in("state", ["pending", "restoring"]).limit(1),
      "Photos masquées restantes"
    );
    return { filesPending: left.length > 0 };
  } catch {
    return { filesPending: true };
  }
}

/** Les fichiers de cette image retirée ont-ils tous quitté leur adresse publique ? */
export async function removedFilesAway(fastify: FilesDatabase, actionId: string): Promise<boolean> {
  const rows = await fastify.supabaseAdmin.from("moderation_files").select("state").eq("moderation_action_id", actionId);
  const parsed = STATE_ROWS.safeParse(rows.data);
  return !rows.error && parsed.success && parsed.data.every((row) => row.state !== "pending");
}

// ---- Voir une photo rangée ----

const HELD_ROWS = z.array(z.object({ user_id: z.guid(), url: z.string() }));

/** Les photos rangées de ces personnes : adresse publique → chemin rangé.
 * Lecture impossible : DatabaseReadError. */
export async function keptFiles(fastify: FilesDatabase, ownerIds: readonly string[]): Promise<Map<string, string>> {
  const kept = new Map<string, string>();
  const ids = [...new Set(ownerIds)];
  if (ids.length === 0) return kept;
  const state = await moderationFilesSchemaState(fastify);
  if (state === "unknown") throw new DatabaseReadError("Photos masquées : schéma illisible");
  if (state === "absent") return kept;
  for (const part of chunks(ids)) {
    const rows = await readAll<unknown>(
      "Photos masquées",
      () => fastify.supabaseAdmin.from("moderation_files").select("user_id, url", { count: "exact" }).in("user_id", part).in("state", ["held", "restoring"]),
      ["id"]
    );
    for (const row of parseDbRows(HELD_ROWS, { data: rows, error: null }, "Photos masquées")) {
      const places = placesOf(row.url, row.user_id);
      if (places) kept.set(row.url, places.kept.path);
    }
  }
  return kept;
}

function stringsOf(value: unknown, found: Set<string>): Set<string> {
  if (typeof value === "string") found.add(value);
  else if (Array.isArray(value)) for (const entry of value) stringsOf(entry, found);
  else if (value !== null && typeof value === "object") for (const entry of Object.values(value)) stringsOf(entry, found);
  return found;
}

function replaced(value: unknown, links: ReadonlyMap<string, string>): unknown {
  if (typeof value === "string") return links.get(value) ?? value;
  if (Array.isArray(value)) return value.map((entry) => replaced(entry, links));
  if (value !== null && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, replaced(entry, links)]));
  return value;
}

/** Adresse publique → adresse signée, valable `seconds`. Le stockage ne
 * répond pas : aucune, jamais une erreur. */
async function signedLinks(fastify: FilesDatabase, urls: readonly string[], kept: ReadonlyMap<string, string>, seconds: number): Promise<Map<string, string>> {
  const links = new Map<string, string>();
  const urlOf = new Map(urls.flatMap((url) => (kept.has(url) ? [[kept.get(url)!, url] as const] : [])));
  if (urlOf.size === 0) return links;
  try {
    const { data, error } = await fastify.supabaseAdmin.storage.from(QUARANTINE_BUCKET).createSignedUrls([...urlOf.keys()], seconds);
    if (error || !data) throw new Error("signature refusée");
    for (const link of data) {
      const url = link.path ? urlOf.get(link.path) : undefined;
      if (url && link.signedUrl && !link.error) links.set(url, link.signedUrl);
    }
  } catch {
    fastify.log.warn({ count: urls.length }, "Photos masquées : adresses signées impossibles");
  }
  return links;
}

/** La même réponse, où chaque photo rangée est remplacée par une adresse
 * signée. Sans adresse signée, celle d'avant reste (l'image ne s'affiche pas).
 * À ne donner qu'à l'administrateur, ou à la personne à qui sont ces photos. */
export async function withSignedPhotos<T>(fastify: FilesDatabase, value: T, kept: ReadonlyMap<string, string>, seconds: number): Promise<T> {
  if (kept.size === 0) return value;
  const links = await signedLinks(fastify, [...stringsOf(value, new Set())], kept, seconds);
  return links.size === 0 ? value : (replaced(value, links) as T);
}

/** « Mes données » : chaque photo masquée ou retirée, avec une adresse qui
 * s'ouvre encore un jour (null : pas encore rangée, ou le stockage ne répond pas). */
export async function withTemporaryLinks<T extends Record<string, unknown>>(fastify: FilesDatabase, userId: string, rows: T[]): Promise<(T & { temporary_link: string | null })[]> {
  if (rows.length === 0) return [];
  const links = await signedLinks(fastify, rows.map((row) => String(row.url)), await keptFiles(fastify, [userId]), EXPORT_LINK_SECONDS);
  return rows.map((row) => ({ ...row, temporary_link: links.get(String(row.url)) ?? null }));
}

/** Pour la personne elle-même : sa photo de profil et ses achats, même rangés.
 * Lecture impossible : la réponse d'avant (ces photos-là ne s'affichent pas). */
export async function withOwnPhotos<T>(fastify: FilesDatabase, userId: string, value: T, kept: Promise<Map<string, string>> = keptFiles(fastify, [userId])): Promise<T> {
  try {
    return await withSignedPhotos(fastify, value, await kept, OWN_LINK_SECONDS);
  } catch {
    fastify.log.warn("Photos masquées : illisibles, réponse sans elles");
    return value;
  }
}

/** Une de ces adresses est-elle un fichier de cette personne, sur notre stockage ? (Sinon, rien à chercher.) */
export function hasOwnFile(urls: readonly (string | null | undefined)[], userId: string): boolean {
  return urls.some((url) => typeof url === "string" && placesOf(url, userId) !== null);
}

// ---- Suppression du compte ----

/** Vide le dossier rangé d'un compte supprimé. Sans la migration 0069 : rien. */
export async function emptyQuarantine(fastify: FilesDatabase, userId: string): Promise<StorageCleanup[]> {
  if ((await moderationFilesSchemaState(fastify)) === "absent") return [];
  return [await emptyUserFolder(fastify.supabaseAdmin.storage.from(QUARANTINE_BUCKET), QUARANTINE_BUCKET, userId)];
}

// ---- Le passage régulier ----

let timer: ReturnType<typeof setInterval> | null = null;
let running: Promise<void> | null = null;

/** Un passage à la fois ; le suivant attend son tour. */
export function filesTick(fastify: FilesDatabase): Promise<void> {
  running ??= settleModerationFiles(fastify).finally(() => {
    running = null;
  });
  return running;
}

/** Rattrape les pannes, range ce qui était masqué avant 0069, et efface les
 * images retirées depuis plus de 30 jours. Sans 0069 : une sonde, rien d'autre. */
export function startModerationFiles(fastify: FilesDatabase, everyMs: number = FILES_TICK_MS): boolean {
  if (timer) return false;
  timer = setInterval(() => void filesTick(fastify), everyMs);
  timer.unref?.();
  return true;
}

/** Tests seulement : arrête l'horloge et oublie la sonde. */
export async function resetModerationFiles(): Promise<void> {
  if (timer) clearInterval(timer);
  timer = null;
  if (running) await running;
  known = null;
}
