// Collections d'envies (lot collections, migration 0033). Règles, en un
// seul endroit :
// - une collection est privée par défaut ; « Mes amis » la montre aux
//   membres qui suivent son auteur et qu'il suit (les mêmes amis que pour
//   les messages) ;
// - un blocage, dans un sens ou dans l'autre, la cache ; un compte suspendu
//   ne montre plus ses collections ; pour tous ces cas, la même réponse
//   « introuvable » qu'une collection qui n'existe pas ;
// - les amis voient le titre, la copie de l'image faite par notre serveur,
//   le prix et le lien vers la boutique ; jamais l'image du marchand, jamais
//   la référence notée par la personne ;
// - la copie (lib/wishShare.ts, même choix de l'image que pour republier ou
//   envoyer une pièce) est faite quand l'envie devient visible par les amis,
//   et effacée quand elle ne l'est plus par aucune collection. Copie
//   impossible : l'envie est montrée sans image, jamais avec l'adresse
//   d'origine.
// Ici aussi : la sonde du schéma (le serveur fonctionne sans 0033 : routes
// « indisponibles », app sans collections). Le nom d'une collection n'est
// jamais écrit au journal.
// Lot modération des collections (migration 0034) : une collection masquée
// par la modération, ou signalée par la personne qui regarde, n'est plus
// montrée (même réponse « introuvable ») ; la copie d'une image retirée par
// la modération reste en base sans adresse (« Image indisponible », jamais
// recopiée). Sans 0034, rien de tout cela n'existe et tout marche comme avant.
import type { FastifyBaseLogger, FastifyInstance } from "fastify";
import { z } from "zod";
import {
  COLLECTION_ITEMS_MAX,
  COLLECTION_NAME_MAX_LENGTH,
  COLLECTION_VISIBILITIES,
  COLLECTIONS_MAX,
  type CollectionSummary,
  type SharedCollectionItem,
} from "@monapp/shared-types";
import { fetchAffiliateUrls, isAffiliateLink } from "./affiliateLinks.js";
import { chunks, readAll } from "./pagedReads.js";
import { probeError, schemaAbsent, type SchemaState } from "./schemaState.js";
import { extractOwnedStoragePath } from "./storage.js";
import { DatabaseReadError, parseDbRows, webUrlOrNull } from "./validation.js";
import { isFollowing } from "./visibility.js";
import { readAudienceOf } from "./audience.js";
import { showsWishesToFriends } from "./friendShelves.js";
import { WISH_COPY_BUCKET, WishImageError, copyWishImage, deleteWishCopy, wishRowSchema, type WishRow } from "./wishShare.js";

// ---- Réponses ----

export const COLLECTIONS_UNAVAILABLE = { error: "collections_unavailable", message: "Les collections ne sont pas encore disponibles." } as const;
/** Même réponse pour une collection inexistante, d'un autre, privée, ou
 * cachée (pas amis, blocage, compte suspendu) : rien ne dit pourquoi. */
export const COLLECTION_NOT_FOUND = { error: "collection_not_found", message: "Collection introuvable." } as const;
export const INVALID_COLLECTION = { error: "invalid_body", message: "Collection invalide." } as const;
export const COLLECTION_NAME_EMPTY = { error: "invalid_body", message: "Donnez un nom à la collection." } as const;
export const COLLECTION_NAME_TOO_LONG = {
  error: "invalid_body",
  message: `Le nom est trop long (${COLLECTION_NAME_MAX_LENGTH} caractères maximum).`,
} as const;
export const COLLECTION_LIMIT = {
  error: "collection_limit",
  message: `Vous avez déjà ${COLLECTIONS_MAX} collections : supprimez-en une pour en créer une autre.`,
} as const;
export const COLLECTION_FULL = {
  error: "collection_full",
  message: `Cette collection contient déjà ${COLLECTION_ITEMS_MAX} envies : retirez-en une pour en ajouter une autre.`,
} as const;
/** Lot modération des collections : « Mes amis » refusé tant que la
 * modération la masque. */
export const COLLECTION_HIDDEN = {
  error: "collection_hidden",
  message: "Cette collection a été masquée par la modération : vous ne pouvez pas la montrer à vos amis.",
} as const;

// ---- Lignes de la base ----

const ID = z.guid();
const TIMESTAMP = z.string().min(1);

// Toutes les colonnes : `hidden_at` n'existe qu'après la migration 0034, et
// les collections doivent se lire avec ou sans elle (comme le journal de la
// modération avant 0030).
export const COLLECTION_COLUMNS = "*";
export const COLLECTION_ROWS = z.array(
  z.object({
    id: ID,
    user_id: ID,
    name: z.string(),
    visibility: z.enum(COLLECTION_VISIBILITIES),
    visibility_changed_at: TIMESTAMP.nullable(),
    created_at: TIMESTAMP,
    updated_at: TIMESTAMP,
    // Masquée par la modération (migration 0034) ; absente avant : jamais masquée.
    hidden_at: TIMESTAMP.nullable().default(null),
  })
);
export type CollectionRow = z.infer<typeof COLLECTION_ROWS>[number];

export const ITEM_COLUMNS = "id, collection_id, wishlist_item_id, user_id, created_at";
export const ITEM_ROWS = z.array(z.object({ id: ID, collection_id: ID, wishlist_item_id: ID, user_id: ID, created_at: TIMESTAMP }));
export type ItemRow = z.infer<typeof ITEM_ROWS>[number];

// Adresses vides : copie retirée par la modération (migration 0034). La ligne
// reste, pour que l'image ne soit jamais recopiée.
const COPY_ROWS = z.array(z.object({ wishlist_item_id: ID, image_url: z.string().nullable(), image_thumb_url: z.string().nullable() }));
export type CopyRow = z.infer<typeof COPY_ROWS>[number];

/** La copie a été retirée par la modération (fichier effacé, ligne gardée). */
export function isRemovedCopy(copy: CopyRow): boolean {
  return copy.image_url === null || copy.image_thumb_url === null;
}

// Ce que les amis peuvent lire d'une envie : jamais image_url (l'adresse du
// marchand) ni reference (une note de la personne).
const SHARED_WISH_COLUMNS = "id, title, price_min, currency, merchant_name, merchant_url, product_match_id";
const SHARED_WISH_ROWS = z.array(
  z.object({
    id: ID,
    title: z.string(),
    price_min: z.union([z.string(), z.number()]).nullable(),
    currency: z.string().nullable(),
    merchant_name: z.string().nullable(),
    merchant_url: z.string().nullable(),
    product_match_id: ID.nullable(),
  })
);

/** Nom d'une collection : espaces de début et de fin retirés, suites
 * d'espaces (retours à la ligne compris) réduites à une seule. */
export function normalizeCollectionName(raw: string): string {
  return raw.replace(/\s+/gu, " ").trim();
}

/** Longueur comptée comme la base (char_length : un emoji vaut 1). */
export function nameLength(name: string): number {
  return [...name].length;
}

function priceOf(value: string | number | null): number | null {
  return value === null ? null : Number(value);
}

export function toCollectionSummary(row: CollectionRow, itemCount: number): CollectionSummary {
  return { id: row.id, name: row.name, visibility: row.visibility, itemCount, createdAt: row.created_at, hidden: row.hidden_at !== null };
}

// ---- Qui voit quoi ----

/** `viewerId` voit-il les collections « Mes amis » de `ownerId` ? Lui-même
 * toujours ; sinon seulement entre amis (chacun suit l'autre), sans blocage
 * dans un sens ou dans l'autre, et jamais celles d'un compte suspendu. Lot
 * « étagères des amis » (contre-lecture) : la règle passe par readAudience
 * (lib/audience.ts) ; une lecture impossible (blocages, abonnements,
 * suspension) relève DatabaseReadError, jamais « visible » par défaut. */
export async function canSeeFriendCollections(fastify: FastifyInstance, viewerId: string, ownerId: string): Promise<boolean> {
  if (viewerId === ownerId) return true;
  const [audience, ownerFollows] = await Promise.all([
    readAudienceOf(fastify, viewerId, ownerId, { suspended: true, requested: false }),
    isFollowing(fastify, ownerId, viewerId),
  ]);
  return !audience.blocked && !audience.suspended && audience.follows && ownerFollows;
}

/** La collection `id`, ou null. */
export async function readCollection(fastify: FastifyInstance, id: string): Promise<CollectionRow | null> {
  const rows = parseDbRows(COLLECTION_ROWS, await fastify.supabaseAdmin.from("collections").select(COLLECTION_COLUMNS).eq("id", id).limit(1), "Collection");
  return rows[0] ?? null;
}

/** La collection `id` de `userId` (jamais celle d'un autre), ou null. */
export async function readOwnCollection(fastify: FastifyInstance, userId: string, id: string): Promise<CollectionRow | null> {
  const row = await readCollection(fastify, id);
  return row && row.user_id === userId ? row : null;
}

/** La collection `id` si elle est montrée aux amis, pas masquée par la
 * modération, et visible par `viewerId` (son auteur compris) ; sinon null.
 * C'est la règle pour la signaler (lib/collectionModeration.ts). */
export async function readVisibleCollection(fastify: FastifyInstance, viewerId: string, id: string): Promise<CollectionRow | null> {
  const row = await readCollection(fastify, id);
  if (!row || row.visibility !== "friends" || row.hidden_at !== null) return null;
  return (await canSeeFriendCollections(fastify, viewerId, row.user_id)) ? row : null;
}

/** `viewerId` a-t-il signalé la collection `id` ? Lecture impossible : non
 * (elle reste montrée, comme lib/reportedByViewer.ts), code au journal. */
async function reportedBy(fastify: FastifyInstance, viewerId: string, id: string): Promise<boolean> {
  const { data, error } = await fastify.supabaseAdmin
    .from("reports")
    .select("target_id")
    .eq("reporter_id", viewerId)
    .eq("target_type", "collection")
    .eq("target_id", id)
    .limit(1);
  if (error) {
    fastify.log.error({ code: error.code ?? null }, "Collections : signalements illisibles, rien n'est retiré");
    return false;
  }
  return Array.isArray(data) && data.length > 0;
}

/** La collection `id` telle qu'un ami la voit : montrée aux amis, pas
 * masquée par la modération, visible par `viewerId` (son auteur compris), et
 * jamais une collection qu'il a signalée (elle disparaît aussitôt de ce
 * qu'il voit) ; sinon null, quelle que soit la raison. */
export async function readSharedCollection(fastify: FastifyInstance, viewerId: string, id: string): Promise<CollectionRow | null> {
  const row = await readVisibleCollection(fastify, viewerId, id);
  if (!row) return null;
  if (row.user_id !== viewerId && (await reportedBy(fastify, viewerId, row.id))) return null;
  return row;
}

/** Une envie d'une collection montrée aux amis, visible par `viewerId`, ou null. */
export async function readSharedItem(fastify: FastifyInstance, viewerId: string, itemId: string): Promise<{ item: ItemRow; collection: CollectionRow } | null> {
  const [item] = parseDbRows(ITEM_ROWS, await fastify.supabaseAdmin.from("collection_items").select(ITEM_COLUMNS).eq("id", itemId).limit(1), "Envie d'une collection");
  if (!item) return null;
  const collection = await readSharedCollection(fastify, viewerId, item.collection_id);
  return collection ? { item, collection } : null;
}

/** L'envie complète derrière une envie de collection (pour « Garder » et
 * « En parler » : lue par le serveur, jamais renvoyée telle quelle). */
export async function readItemWish(fastify: FastifyInstance, item: ItemRow): Promise<WishRow | null> {
  const { data, error } = await fastify.supabaseAdmin.from("wishlist_items").select("*").eq("id", item.wishlist_item_id).eq("user_id", item.user_id).maybeSingle();
  if (error) throw new DatabaseReadError("Lecture d'une envie impossible");
  if (data === null) return null;
  const parsed = wishRowSchema.safeParse(data);
  if (!parsed.success) throw new DatabaseReadError("Envie illisible");
  return parsed.data;
}

/** Copie montrée aux amis : seulement une adresse de notre stockage, dans le
 * dossier de l'auteur de l'envie (jamais une autre adresse, même rangée par
 * erreur). Copie retirée par la modération (adresse vide) : null. */
export function ownCopyUrl(url: string | null, ownerId: string): string | null {
  return url !== null && extractOwnedStoragePath(url, WISH_COPY_BUCKET, ownerId) ? url : null;
}

/** Les copies (retirées comprises) des envies `wishIds` de `ownerId`. */
export async function readCopies(fastify: FastifyInstance, ownerId: string, wishIds: string[]): Promise<Map<string, CopyRow>> {
  const copies = new Map<string, CopyRow>();
  for (const part of chunks([...new Set(wishIds)])) {
    const rows = parseDbRows(
      COPY_ROWS,
      await fastify.supabaseAdmin.from("collection_image_copies").select("wishlist_item_id, image_url, image_thumb_url").eq("user_id", ownerId).in("wishlist_item_id", part),
      "Copies des images des collections"
    );
    for (const row of rows) copies.set(row.wishlist_item_id, row);
  }
  return copies;
}

/** Les envies d'une collection telles que les amis les voient (dans l'ordre
 * de `items`). L'image est la copie de notre stockage, ou null. */
export async function toSharedItems(fastify: FastifyInstance, ownerId: string, items: ItemRow[]): Promise<SharedCollectionItem[]> {
  if (items.length === 0) return [];
  const wishIds = items.map((item) => item.wishlist_item_id);
  const [wishes, copies] = await Promise.all([
    fastify.supabaseAdmin
      .from("wishlist_items")
      .select(SHARED_WISH_COLUMNS)
      .eq("user_id", ownerId)
      .in("id", wishIds)
      .then((result) => parseDbRows(SHARED_WISH_ROWS, result, "Envies d'une collection")),
    readCopies(fastify, ownerId, wishIds),
  ]);
  const wishById = new Map(wishes.map((wish) => [wish.id, wish]));
  const affiliateUrls = await fetchAffiliateUrls(fastify, [...new Set(wishes.map((wish) => wish.product_match_id).filter((id): id is string => id !== null))]);
  return items.flatMap((item) => {
    const wish = wishById.get(item.wishlist_item_id);
    if (!wish) return [];
    const copy = copies.get(item.wishlist_item_id);
    const imageUrl = copy ? ownCopyUrl(copy.image_url, ownerId) : null;
    const imageThumbUrl = copy ? ownCopyUrl(copy.image_thumb_url, ownerId) : null;
    const affiliateUrl = wish.product_match_id ? (affiliateUrls.get(wish.product_match_id) ?? null) : null;
    return [
      {
        id: item.id,
        title: wish.title,
        // Les deux tailles ou aucune : jamais une image à moitié.
        imageUrl: imageUrl && imageThumbUrl ? imageUrl : null,
        imageThumbUrl: imageUrl && imageThumbUrl ? imageThumbUrl : null,
        merchantName: wish.merchant_name,
        merchantUrl: webUrlOrNull(affiliateUrl ?? wish.merchant_url),
        isAffiliate: isAffiliateLink(affiliateUrl, wish.merchant_url),
        productMatchId: wish.product_match_id,
        priceMin: priceOf(wish.price_min),
        currency: wish.currency,
        addedAt: item.created_at,
      },
    ];
  });
}

/** Nombre d'envies et couverture (la copie de la première envie qui en a
 * une, dans l'ordre des envies les plus récemment ajoutées) de chaque
 * collection de `ownerId` listée. */
export async function collectionStats(
  fastify: FastifyInstance,
  ownerId: string,
  collectionIds: string[],
  withCovers: boolean
): Promise<Map<string, { itemCount: number; coverUrl: string | null }>> {
  const stats = new Map(collectionIds.map((id) => [id, { itemCount: 0, coverUrl: null as string | null }]));
  if (collectionIds.length === 0) return stats;
  const db = fastify.supabaseAdmin;
  const items: { collection_id: string; wishlist_item_id: string; created_at: string; id: string }[] = [];
  for (const part of chunks(collectionIds)) {
    items.push(
      ...(await readAll<{ collection_id: string; wishlist_item_id: string; created_at: string; id: string }>(
        "Envies des collections",
        () => db.from("collection_items").select("id, collection_id, wishlist_item_id, created_at", { count: "exact" }).eq("user_id", ownerId).in("collection_id", part),
        ["created_at", "id"]
      ))
    );
  }
  for (const item of items) {
    const entry = stats.get(item.collection_id);
    if (entry) entry.itemCount += 1;
  }
  if (!withCovers) return stats;
  const copies = await readCopies(fastify, ownerId, items.map((item) => item.wishlist_item_id));
  // Les plus récemment ajoutées d'abord, comme dans la collection.
  for (const item of [...items].reverse()) {
    const entry = stats.get(item.collection_id);
    const copy = copies.get(item.wishlist_item_id);
    if (entry && entry.coverUrl === null && copy && !isRemovedCopy(copy)) entry.coverUrl = ownCopyUrl(copy.image_thumb_url, ownerId);
  }
  return stats;
}

// ---- Copies des images montrées aux amis ----

/** Copies faites en même temps, au plus (téléchargement, ré-encodage, envoi). */
const COPY_CONCURRENCY = 4;

async function eachLimited<T>(items: readonly T[], limit: number, run: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next]!;
      next += 1;
      await run(item);
    }
  });
  await Promise.all(workers);
}

/** Lot « étagères des amis » (refonte) : ce que les collections de `userId`
 * changent à son étagère des Envies, en deux lectures complètes (jamais
 * tronquées : au plus COLLECTIONS_MAX collections de COLLECTION_ITEMS_MAX
 * envies). Toutes les colonnes des collections, comme readCollection
 * (hidden_at n'existe qu'après 0034).
 * - `offShelf` : les envies rangées dans au moins une collection « Privée »
 *   (« Privée » reste privée, décision du fondateur) ou masquée par la
 *   modération. Elles ne sont jamais sur l'étagère des amis ; une collection
 *   « Mes amis » non masquée les montre encore par elle-même (la règle des
 *   collections, inchangée).
 * - `friendNames` : pour chaque envie, le nom de ses collections « Mes amis »
 *   non masquées (celles qu'un ami voit déjà sur le profil), dans l'ordre de
 *   leur création ; jamais le nom d'une collection privée ou masquée.
 * Lecture impossible : DatabaseReadError, jamais « aucune ». */
export async function readShelfCollections(fastify: FastifyInstance, userId: string): Promise<{ offShelf: Set<string>; friendNames: Map<string, string[]> }> {
  const db = fastify.supabaseAdmin;
  const collections = parseDbRows(COLLECTION_ROWS, await db.from("collections").select(COLLECTION_COLUMNS).eq("user_id", userId), "Collections d'une étagère").sort(
    (a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id)
  );
  const offShelf = new Set<string>();
  const friendNames = new Map<string, string[]>();
  if (collections.length === 0) return { offShelf, friendNames };
  let rows: unknown[];
  try {
    rows = await readAll<unknown>(
      "Envies rangées dans les collections",
      () => db.from("collection_items").select("id, collection_id, wishlist_item_id", { count: "exact" }).eq("user_id", userId),
      ["id"]
    );
  } catch {
    throw new DatabaseReadError("Envies rangées dans les collections illisibles");
  }
  const items = parseDbRows(z.array(z.object({ id: ID, collection_id: ID, wishlist_item_id: ID })), { data: rows, error: null }, "Envies rangées dans les collections");
  const byCollection = new Map<string, string[]>();
  for (const item of items) byCollection.set(item.collection_id, [...(byCollection.get(item.collection_id) ?? []), item.wishlist_item_id]);
  for (const collection of collections) {
    const wishIds = byCollection.get(collection.id) ?? [];
    const shown = collection.visibility === "friends" && collection.hidden_at === null;
    for (const wishId of wishIds) {
      if (!shown) offShelf.add(wishId);
      else friendNames.set(wishId, [...(friendNames.get(wishId) ?? []), collection.name]);
    }
  }
  return { offShelf, friendNames };
}

/** Les envies de `userId` qui ne sont jamais sur l'étagère de ses amis
 * (rangées dans une collection « Privée » ou masquée par la modération ; voir
 * readShelfCollections). Lecture impossible : DatabaseReadError. */
export async function wishesOffFriendShelf(fastify: FastifyInstance, userId: string): Promise<Set<string>> {
  return (await readShelfCollections(fastify, userId)).offShelf;
}

/** Envies de `userId` visibles par ses amis (dans au moins une de ses
 * collections « Mes amis »), parmi `wishIds`. Lot « étagères des amis »
 * (migration 0058) : s'il montre ses Envies à ses amis (réglage allumé et
 * information vue), toutes celles qui ne sont ni dans une collection
 * « Privée » ni dans une collection masquée par la modération (celles-là ne
 * sont pas sur l'étagère : seule une collection « Mes amis » les garde, comme
 * avant ce lot). Lecture impossible : DatabaseReadError (rien n'est effacé). */
async function friendVisibleWishes(fastify: FastifyInstance, userId: string, wishIds: string[]): Promise<Set<string>> {
  const db = fastify.supabaseAdmin;
  const visible = new Set<string>();
  let candidates = wishIds;
  if (await showsWishesToFriends(fastify, userId)) {
    const hidden = await wishesOffFriendShelf(fastify, userId);
    for (const id of wishIds) if (!hidden.has(id)) visible.add(id);
    candidates = wishIds.filter((id) => hidden.has(id));
    if (candidates.length === 0) return visible;
  }
  const shared = parseDbRows(
    z.array(z.object({ id: ID })),
    await db.from("collections").select("id").eq("user_id", userId).eq("visibility", "friends"),
    "Collections montrées aux amis"
  ).map((row) => row.id);
  if (shared.length === 0) return visible;
  for (const part of chunks(candidates)) {
    const rows = parseDbRows(
      z.array(z.object({ wishlist_item_id: ID })),
      await db.from("collection_items").select("wishlist_item_id").eq("user_id", userId).in("wishlist_item_id", part).in("collection_id", shared),
      "Envies montrées aux amis"
    );
    for (const row of rows) visible.add(row.wishlist_item_id);
  }
  return visible;
}

/** Fait la copie d'une envie et l'enregistre. Copie impossible : rien n'est
 * enregistré, l'envie est montrée sans image (jamais avec l'adresse du marchand). */
async function makeCopy(fastify: FastifyInstance, log: FastifyBaseLogger, userId: string, wish: WishRow): Promise<boolean> {
  let copy: { url: string; thumbUrl: string };
  try {
    copy = await copyWishImage(fastify, log, userId, wish);
  } catch (error) {
    // Ni l'envie, ni la personne, ni la collection : le motif seulement.
    log.warn({ reason: error instanceof WishImageError ? "image_irrecuperable" : "erreur" }, "Collections : image d'une envie non copiée, montrée sans image");
    return false;
  }
  const { error } = await fastify.supabaseAdmin
    .from("collection_image_copies")
    .insert({ wishlist_item_id: wish.id, user_id: userId, image_url: copy.url, image_thumb_url: copy.thumbUrl });
  if (error) {
    // 23505 : une autre demande a fait la copie en même temps (la sienne reste).
    await deleteWishCopy(fastify, userId, [copy.url, copy.thumbUrl]);
    if (error.code !== "23505") log.error({ error }, "Collections : copie d'une image non enregistrée");
    return false;
  }
  return true;
}

/** Remet les copies en accord avec les collections, pour ces envies de
 * `userId` : une copie pour chaque envie visible par les amis (faite si elle
 * manque, réessayée si elle avait échoué), aucune pour les autres (fichier
 * effacé). À appeler après chaque changement : ajout ou retrait d'une envie,
 * changement de visibilité, collection supprimée. `noNewCopies` : efface
 * seulement, ne copie rien (la vérification d'après les copies). */
export async function syncFriendCopies(
  fastify: FastifyInstance,
  log: FastifyBaseLogger,
  userId: string,
  wishIds: string[],
  options: { noNewCopies?: boolean } = {}
): Promise<void> {
  const ids = [...new Set(wishIds)];
  if (ids.length === 0) return;
  const db = fastify.supabaseAdmin;
  const [visible, copies] = await Promise.all([friendVisibleWishes(fastify, userId, ids), readCopies(fastify, userId, ids)]);

  // Une copie retirée par la modération reste (sans fichier) : l'image n'est
  // jamais recopiée, même si l'envie est montrée de nouveau plus tard.
  const stale = [...copies.values()].filter((copy) => !visible.has(copy.wishlist_item_id) && !isRemovedCopy(copy));
  for (const part of chunks(stale)) {
    const { error } = await db
      .from("collection_image_copies")
      .delete()
      .eq("user_id", userId)
      .in(
        "wishlist_item_id",
        part.map((copy) => copy.wishlist_item_id)
      );
    if (error) {
      log.error({ error }, "Collections : copies d'images non retirées");
      continue;
    }
    for (const copy of part) await deleteWishCopy(fastify, userId, [copy.image_url, copy.image_thumb_url]);
  }

  if (options.noNewCopies) return;
  const missing = ids.filter((id) => visible.has(id) && !copies.has(id));
  if (missing.length === 0) return;
  const wishes: WishRow[] = [];
  for (const part of chunks(missing)) {
    wishes.push(...parseDbRows(z.array(wishRowSchema), await db.from("wishlist_items").select("*").eq("user_id", userId).in("id", part), "Envies à copier"));
  }
  const copied: string[] = [];
  await eachLimited(wishes, COPY_CONCURRENCY, async (wish) => {
    if (await makeCopy(fastify, log, userId, wish)) copied.push(wish.id);
  });
  if (wishes.length > 0) log.info({ copies: copied.length, failed: wishes.length - copied.length }, "Collections : images copiées pour les amis");
  // Les copies prennent du temps (parfois en arrière-plan, routes/users.ts) :
  // si, entre-temps, le membre a éteint « Montrer mes Envies à mes amis » ou
  // retiré l'envie d'une collection montrée, la remise en ordre faite alors
  // n'a pas vu ces nouvelles copies. On vérifie donc de nouveau, après coup,
  // et on efface celles qui ne sont plus visibles.
  if (copied.length > 0) await syncFriendCopies(fastify, log, userId, copied, { noNewCopies: true });
}

/** Comme syncFriendCopies, sans jamais faire échouer la demande : le
 * changement de la collection est déjà enregistré. Un échec laisse au pire
 * une envie sans image (jamais l'adresse du marchand) ou une copie à effacer
 * plus tard (elle part avec le compte). */
export async function syncFriendCopiesQuietly(fastify: FastifyInstance, log: FastifyBaseLogger, userId: string, wishIds: string[]): Promise<void> {
  try {
    await syncFriendCopies(fastify, log, userId, wishIds);
  } catch (error) {
    log.error({ errorName: error instanceof Error ? error.name : "inconnue" }, "Collections : copies des images non mises à jour");
  }
}

/** Lot « étagères des amis » : remet en ordre TOUTES les copies déjà faites de
 * `userId` (après « Montrer mes Envies à mes amis » éteint : celles qui ne
 * servent plus à aucune collection montrée aux amis sont effacées). Ne fait
 * aucune nouvelle copie au-delà de celles déjà là. Jamais un échec de la
 * demande : au pire une copie à effacer plus tard (elle part avec le compte). */
export async function resyncAllFriendCopiesQuietly(fastify: FastifyInstance, log: FastifyBaseLogger, userId: string): Promise<void> {
  try {
    const rows = await readAll<{ wishlist_item_id: string }>(
      "Copies des images montrées aux amis",
      () => fastify.supabaseAdmin.from("collection_image_copies").select("wishlist_item_id", { count: "exact" }).eq("user_id", userId),
      ["wishlist_item_id"]
    );
    await syncFriendCopies(fastify, log, userId, rows.map((row) => row.wishlist_item_id));
  } catch (error) {
    log.error({ errorName: error instanceof Error ? error.name : "inconnue" }, "Étagères des amis : copies des images non remises en ordre");
  }
}

/** La copie d'une envie (pour l'effacer avec elle), ou null. */
export async function readCopy(fastify: FastifyInstance, userId: string, wishId: string): Promise<CopyRow | null> {
  return (await readCopies(fastify, userId, [wishId])).get(wishId) ?? null;
}

/** Toutes les copies de `userId` (suppression du compte). Lecture
 * impossible : erreur (la suppression s'arrête, comme pour les messages). */
export async function allOwnCopies(fastify: FastifyInstance, userId: string): Promise<{ ownerId: string; url: string }[]> {
  const rows = await readAll<unknown>(
    "Copies des images des collections (suppression)",
    () => fastify.supabaseAdmin.from("collection_image_copies").select("wishlist_item_id, image_url, image_thumb_url", { count: "exact" }).eq("user_id", userId),
    ["wishlist_item_id"]
  );
  return parseDbRows(COPY_ROWS, { data: rows, error: null }, "Copies des images des collections").flatMap((row) =>
    [row.image_url, row.image_thumb_url].flatMap((url) => (url ? [{ ownerId: userId, url }] : []))
  );
}

// ---- Schéma de la base (migration 0033) ----

/** Sonde refaite au plus toutes les 5 minutes tant que 0033 manque. */
const SCHEMA_RETRY_MS = 5 * 60_000;

let schemaReadyAt: number | null = null;
let schemaMissingAt: number | null = null;
let schemaProbe: Promise<SchemaState> | null = null;

async function probeSchema(fastify: Pick<FastifyInstance, "supabaseAdmin" | "log">): Promise<SchemaState> {
  let code: string | null = null;
  try {
    const db = fastify.supabaseAdmin;
    const checks = await Promise.all([
      db.from("collections").select("id, visibility").limit(0),
      db.from("collection_items").select("id, wishlist_item_id").limit(0),
      db.from("collection_image_copies").select("wishlist_item_id, image_url").limit(0),
    ]);
    const error = probeError(checks);
    if (!error) return "ready";
    code = error.code ?? null;
    if (schemaAbsent(error)) {
      fastify.log.warn({ code }, "Collections coupées : migration 0033 absente");
      return "absent";
    }
  } catch {
    // Base injoignable : dit juste après.
  }
  fastify.log.warn({ code }, "Collections coupées : schéma illisible");
  return "unknown";
}

/** La base a-t-elle la migration 0033 ? Mémorisé une fois vu ; absente, un
 * avertissement, puis la sonde n'est refaite qu'au bout de 5 minutes ; base
 * illisible : non aussi, mais rien n'est retenu, la demande suivante regarde
 * de nouveau. Sans elle : routes des collections « indisponibles », export et
 * suppression de compte sans collections. */
export async function collectionsReady(fastify: Pick<FastifyInstance, "supabaseAdmin" | "log">, now: () => number = Date.now): Promise<boolean> {
  return (await collectionsSchemaState(fastify, now)) === "ready";
}

/** Comme collectionsReady, mais dit aussi « inconnue » quand la base n'a pas
 * répondu : l'export et la suppression du compte répondent alors une erreur,
 * jamais « aucune collection ». */
export async function collectionsSchemaState(fastify: Pick<FastifyInstance, "supabaseAdmin" | "log">, now: () => number = Date.now): Promise<SchemaState> {
  if (schemaReadyAt !== null) return "ready";
  if (schemaMissingAt !== null && now() - schemaMissingAt < SCHEMA_RETRY_MS) return "absent";
  schemaProbe ??= probeSchema(fastify)
    .then((state) => {
      if (state === "ready") schemaReadyAt = now();
      else if (state === "absent") schemaMissingAt = now();
      return state;
    })
    .finally(() => {
      schemaProbe = null;
    });
  return schemaProbe;
}

/** Tests seulement : oublie la sonde. */
export function resetCollectionsProbe(): void {
  schemaReadyAt = null;
  schemaMissingAt = null;
  schemaProbe = null;
}

// ---- « En parler » (messages) ----

/** L'envie de collection `itemId` à joindre à un message pour `recipientId` :
 * elle doit être dans une collection de cette personne, montrée à ses amis
 * et visible par l'expéditeur. Sinon null (même réponse dans tous les cas). */
export async function sharedWishForMessage(fastify: FastifyInstance, senderId: string, recipientId: string, itemId: string): Promise<WishRow | null> {
  if (!(await collectionsReady(fastify))) return null;
  const shared = await readSharedItem(fastify, senderId, itemId);
  if (!shared || shared.collection.user_id !== recipientId) return null;
  return readItemWish(fastify, shared.item);
}
