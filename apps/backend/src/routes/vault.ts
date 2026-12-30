import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { fetchAffiliateUrls } from "../lib/affiliateLinks.js";
import { z } from "zod";
import { PRIVACY_LEVELS, type CreateVaultItemResponse, type VaultCategory, type VaultItem, type VaultItemDetail } from "@monapp/shared-types";
import { isFileTooLargeError } from "../lib/multipartErrors.js";
import { deleteOwnedStorageFile, extractOwnedStoragePath } from "../lib/storage.js";
import { hasOwnFile, withOwnPhotos } from "../lib/moderationFiles.js";
import { fetchHdImageUrls } from "../lib/pieceImages.js";
import { queueMerchantImages, upgradeMerchantImageLater } from "../lib/merchantImage.js";
import { edgeColorField, queueKeptEdgeColors } from "../lib/edgeColor.js";
import { PHOTO_SIZES, optimizePhoto } from "../lib/photos.js";
import { DatabaseReadError, INVALID_CURSOR, INVALID_ID, cursorQuerySchema, idParamsSchema, parseDbRows, parseInput } from "../lib/validation.js";
import { findOwnMatch } from "../lib/ownMatches.js";
import { guessVaultCategory } from "../lib/vaultCategory.js";
import { shownPosts } from "../lib/visibility.js";
import { forgetPurchase, markPurchase } from "../lib/wishAlerts.js";
import { statsCountry } from "../lib/memberCountry.js";
import { recordUsage } from "../lib/usageStats/record.js";

const SHARED_POST_ROWS = z.array(z.object({ id: z.guid(), privacy: z.enum(PRIVACY_LEVELS), created_at: z.string() }));

const VAULT_CATEGORIES: VaultCategory[] = [
  "clothing",
  "watches",
  "accessories",
  "shoes",
  "bags",
  "home",
  "other",
];
// Le Vault est privé (décision 5 du Lot Q) : chaque route ci-dessous filtre
// sur user_id, seul son propriétaire s'en sert. Aucune confidentialité par
// pièce ; un champ « privacy » encore envoyé par un ancien client est
// simplement ignoré. Seule exception : « Montrer mon Vault à mes amis »
// (migration 0058), allumé au départ, que le membre peut éteindre ; rien
// n'est montré avant qu'il ait vu l'information dans l'app. Ses amis le
// voient alors en lecture seule par GET /api/users/:userId/vault
// (routes/users.ts, lib/friendShelves.ts).
// Une pièce ajoutée toute seule (achat signalé, migration 0071) n'est vue que
// de lui tant qu'il ne l'a pas montrée, quel que soit ce réglage (`friendsSee`).
const vaultOptionalFieldsSchema = z.object({
  productMatchId: z.guid().optional(),
});

const updateVaultItemSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  category: z.enum(VAULT_CATEGORIES as [VaultCategory, ...VaultCategory[]]).optional(),
  friendsSee: z.boolean().optional(),
})
  // Un corps vide passait jusqu'à la base et revenait en 404 trompeur.
  .refine((body) => Object.keys(body).length > 0);

interface VaultItemRow {
  id: string;
  title: string;
  image_url: string;
  category: VaultCategory;
  verified: boolean;
  /** Absents sans la migration 0071 ; `friends_see` vide pour une pièce ajoutée à la main. */
  reported?: boolean;
  friends_see?: boolean | null;
  product_match_id: string | null;
  created_at: string;
}

function toVaultItem(row: VaultItemRow, imageHdUrl: string | null = null): VaultItem {
  return {
    id: row.id,
    title: row.title,
    imageUrl: row.image_url,
    imageHdUrl,
    category: row.category,
    verified: row.verified,
    ...(row.reported ? { reported: true } : {}),
    ...(typeof row.friends_see === "boolean" ? { friendsSee: row.friends_see } : {}),
    productMatchId: row.product_match_id,
    createdAt: row.created_at,
  };
}

/** La pièce du Vault de `userId` déjà liée au résultat `matchId`, ou null ;
 * s'il y en a plusieurs (rangées avant cette vérification), la plus ancienne. */
async function findVaultItemForMatch(fastify: FastifyInstance, userId: string, matchId: string): Promise<VaultItemRow | null> {
  const { data, error } = await fastify.supabaseAdmin
    .from("vault_items")
    .select("*")
    .eq("user_id", userId)
    .eq("product_match_id", matchId)
    .order("created_at", { ascending: true })
    .limit(1);
  // Lecture impossible : l'ajout s'arrête (500) plutôt que de risquer un doublon.
  if (error) throw new DatabaseReadError("Lecture du Vault impossible");
  return ((data as VaultItemRow[] | null) ?? [])[0] ?? null;
}

const VAULT_PAGE_SIZE = 24;

export default async function vaultRoutes(fastify: FastifyInstance) {
  // Pagination par curseur (created_at du dernier objet reçu), comme le
  // fil — reste correct même si de nouveaux objets sont ajoutés entre deux
  // pages. `count: "exact"` compte les lignes qui passent TOUS les filtres
  // de la requête, curseur inclus — demandé uniquement sur la première page
  // (sans curseur), sinon il ne compterait que les objets restants, pas le
  // vrai total. Utilisé pour le compteur "Vault" du profil.
  fastify.get("/api/vault", { preHandler: fastify.requireAuth }, async (request, reply) => {
    const userId = request.user!.id;
    const pageQuery = parseInput(cursorQuerySchema, request.query, reply, INVALID_CURSOR);
    if (!pageQuery) return;
    const cursorDate = pageQuery.cursor;

    let query = fastify.supabaseAdmin
      .from("vault_items")
      .select("*", cursorDate ? undefined : { count: "exact" })
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(VAULT_PAGE_SIZE + 1);

    if (cursorDate) {
      query = query.lt("created_at", cursorDate);
    }

    const { data, error, count } = await query;

    if (error) {
      request.log.error({ error }, "Échec de lecture du vault");
      return reply.code(500).send({ error: "internal_error", message: "Une erreur est survenue." });
    }

    const rows = (data as VaultItemRow[]) ?? [];
    const hasMore = rows.length > VAULT_PAGE_SIZE;
    const pageRows = hasMore ? rows.slice(0, VAULT_PAGE_SIZE) : rows;
    const nextCursor = hasMore ? (pageRows.at(-1)?.created_at ?? null) : null;

    const totalCount = cursorDate ? null : (count ?? pageRows.length);
    const hdUrls = await fetchHdImageUrls(fastify, pageRows);
    // Couleur des bords de la vignette, si elle est déjà mesurée (lib/edgeColor.ts, éteint par défaut).
    const items = pageRows.map((row, index) => ({ ...toVaultItem(row, hdUrls[index]), ...edgeColorField(row.image_url) }));
    // Grandes images des pièces de la page qui n'en ont pas, mises en file
    // après la réponse (lib/merchantImage.ts, éteint par défaut ; jamais
    // d'attente ni d'échec de la liste).
    queueMerchantImages(fastify, request.log, pageRows, hdUrls);
    // Couleur des bords des vignettes pas encore mesurées, après la réponse (même règle).
    queueKeptEdgeColors(fastify, request.log, pageRows);
    return reply.send({ items: await ownPhotos(userId, items), nextCursor, totalCount });
  });

  fastify.get("/api/vault/:id", { preHandler: fastify.requireAuth }, async (request, reply) => {
    const params = parseInput(idParamsSchema, request.params, reply, INVALID_ID);
    if (!params) return;
    const { id } = params;
    const userId = request.user!.id;

    const { data, error } = await fastify.supabaseAdmin
      .from("vault_items")
      .select("*")
      .eq("id", id)
      .eq("user_id", userId)
      .single();

    if (error || !data) {
      return reply.code(404).send({ error: "vault_item_not_found", message: "Pièce introuvable." });
    }

    // Publications "achat" qui montrent cet objet : le retirer les
    // supprimerait aussi (cascade, migration 0014) — le mobile s'en sert
    // pour avertir avant confirmation.
    // Hors publications masquées par la modération, invisibles pour l'auteur aussi (lib/visibility.ts).
    const { count, error: countError } = await shownPosts(fastify, "id", { count: "exact", head: true })
      .eq("vault_item_id", id)
      .eq("user_id", userId);

    if (countError) {
      request.log.error({ countError }, "Échec du comptage des publications d'un objet du vault");
      return reply.code(500).send({ error: "internal_error", message: "Une erreur est survenue." });
    }

    // Lien marchand : celui de la pièce identifiée d'origine (Spotter),
    // jamais pour une pièce ajoutée à la main.
    const [imageHdUrl] = await fetchHdImageUrls(fastify, [data as VaultItemRow]);
    const item = { ...toVaultItem(data as VaultItemRow, imageHdUrl ?? null), ...edgeColorField((data as VaultItemRow).image_url) };
    // Pas d'image HD : la grande image de la boutique, cherchée après la
    // réponse (lib/merchantImage.ts, éteint par défaut ; jamais un échec).
    upgradeMerchantImageLater(fastify, request.log, data as VaultItemRow, imageHdUrl ?? null);
    // Couleur des bords de la vignette (lib/edgeColor.ts, éteint par défaut), après la réponse.
    queueKeptEdgeColors(fastify, request.log, [data as VaultItemRow]);
    let merchant: { merchantName: string | null; merchantUrl: string | null; affiliateUrl: string | null } = {
      merchantName: null,
      merchantUrl: null,
      affiliateUrl: null,
    };
    if (item.productMatchId) {
      const { data: match } = await fastify.supabaseAdmin
        .from("product_matches")
        .select("merchant_name, merchant_url")
        .eq("id", item.productMatchId)
        .maybeSingle();
      if (match?.merchant_url) {
        const affiliateUrls = await fetchAffiliateUrls(fastify, [item.productMatchId]);
        merchant = {
          merchantName: match.merchant_name ?? null,
          merchantUrl: match.merchant_url,
          affiliateUrl: affiliateUrls.get(item.productMatchId) ?? null,
        };
      }
    }

    // État du partage (Lot F) : la publication « achat » la plus récente qui
    // montre cette pièce, pour afficher « Partagée dans votre fil · … ».
    const sharedRows = await shownPosts(fastify, "id, privacy, created_at")
      .eq("user_id", userId)
      .eq("type", "purchase")
      .eq("vault_item_id", id)
      .order("created_at", { ascending: false })
      .limit(1);
    const shared = parseDbRows(SHARED_POST_ROWS, sharedRows, "Partage d'une pièce")[0];

    const detail: VaultItemDetail = {
      ...item,
      purchasePostCount: count ?? 0,
      ...merchant,
      sharedPost: shared ? { id: shared.id, privacy: shared.privacy, createdAt: shared.created_at } : null,
    };
    return reply.send(await ownPhotos(userId, detail));
  });

  /** La photo d'une pièce dont la publication est masquée (0069) reste visible
   * de son propriétaire. Rien n'est lu si aucune n'est de lui (images de boutiques). */
  async function ownPhotos<T extends VaultItem | VaultItem[]>(userId: string, value: T): Promise<T> {
    const items: VaultItem[] = Array.isArray(value) ? value : [value];
    return hasOwnFile(items.map((item) => item.imageUrl), userId) ? withOwnPhotos(fastify, userId, value) : value;
  }

  // multipart toujours : soit un fichier (ajout manuel, photo importée
  // depuis l'appareil), soit un champ imageUrl (ajout depuis un produit
  // identifié — l'image vient déjà de la recherche visuelle).
  fastify.post("/api/vault", { preHandler: fastify.requireAuth }, async (request, reply) => {
    const userId = request.user!.id;

    const fields: Record<string, string> = {};
    let fileBuffer: Buffer | null = null;
    let fileMimetype: string | null = null;

    try {
      for await (const part of request.parts()) {
        if (part.type === "file") {
          fileBuffer = await part.toBuffer();
          fileMimetype = part.mimetype;
        } else {
          fields[part.fieldname] = String(part.value);
        }
      }
    } catch (error) {
      if (isFileTooLargeError(error)) {
        return reply.code(413).send({ error: "file_too_large", message: "Le fichier est trop volumineux (10 Mo maximum)." });
      }
      throw error;
    }

    const title = fields.title?.trim();
    // 30 décembre 2026 (demande du fondateur) : une pièce venue d'une recherche se range toute seule
    // (lib/vaultCategory.ts), l'app n'envoie plus de catégorie. Une app plus ancienne l'envoie encore : elle est suivie.
    // À la main (photo du membre) : toujours obligatoire.
    const sentCategory = fields.category as VaultCategory | undefined;
    const knownCategory = sentCategory !== undefined && VAULT_CATEGORIES.includes(sentCategory) ? sentCategory : null;

    if (!title || (knownCategory === null && (sentCategory !== undefined || !fields.productMatchId))) {
      return reply.code(400).send({ error: "invalid_body", message: "Titre et catégorie sont obligatoires." });
    }
    if (title.length > 120) {
      return reply.code(400).send({ error: "invalid_body", message: "Le titre est trop long (120 caractères maximum)." });
    }

    // Champs facultatifs, validés eux aussi (audit Lot Q, SEC-03) : un
    // identifiant ou une confidentialité fantaisistes sont refusés au lieu
    // d'être transmis tels quels à la base.
    const optionalFields = parseInput(
      vaultOptionalFieldsSchema,
      { productMatchId: fields.productMatchId },
      reply,
      { error: "invalid_body", message: "Données invalides." }
    );
    if (!optionalFields) return;

    // Pièce venue d'un résultat du Spotter, avec ou sans photo envoyée : ce
    // résultat doit venir d'une recherche de cet utilisateur (lib/ownMatches.ts,
    // même contrôle que POST /api/wishlist). Vérifié avant tout envoi de
    // photo ; sinon 404 et rien n'est rangé.
    const match = optionalFields.productMatchId ? await findOwnMatch(fastify, userId, optionalFields.productMatchId) : null;
    if (optionalFields.productMatchId && !match) {
      return reply.code(404).send({ error: "product_match_not_found", message: "Produit introuvable." });
    }

    // Une même proposition ne se range qu'une fois par personne : un second
    // « Je l'ai achetée » (résultat rouvert, envie) renvoie la pièce déjà là,
    // avec alreadyInVault, sans rien créer ni envoyer de photo. Course connue,
    // faute d'index unique en base (ce serait une migration) : deux demandes
    // simultanées (double toucher, deux appareils) peuvent passer toutes les
    // deux cette vérification avant l'insertion de l'autre ; le doublon,
    // rare, se retire alors du Vault comme n'importe quelle pièce.
    if (match) {
      const existing = await findVaultItemForMatch(fastify, userId, match.id);
      if (existing) {
        const [existingHdUrl] = await fetchHdImageUrls(fastify, [existing]);
        const already: CreateVaultItemResponse = { ...toVaultItem(existing, existingHdUrl ?? null), alreadyInVault: true };
        return reply.send(already);
      }
    }

    let imageUrl: string;

    if (fileBuffer) {
      if (!fileMimetype?.startsWith("image/")) {
        return reply.code(400).send({ error: "invalid_file", message: "Le fichier doit être une image." });
      }
      let optimized: Buffer;
      try {
        optimized = await optimizePhoto(fileBuffer, PHOTO_SIZES.display);
      } catch {
        return reply.code(400).send({ error: "invalid_file", message: "Cette photo n'a pas pu être lue." });
      }
      const path = `${userId}/${randomUUID()}.jpg`;

      const { error: uploadError } = await fastify.supabaseAdmin.storage
        .from("vault-media")
        .upload(path, optimized, { contentType: "image/jpeg", upsert: false });

      if (uploadError) {
        request.log.error({ uploadError }, "Échec d'upload de la photo du vault");
        return reply.code(500).send({ error: "upload_failed", message: "L'envoi de la photo a échoué." });
      }

      imageUrl = fastify.supabaseAdmin.storage.from("vault-media").getPublicUrl(path).data.publicUrl;
    } else if (match) {
      // Ajout depuis un produit identifié : l'image vient de la recherche
      // visuelle, potentiellement hébergée par le marchand (donc jamais
      // dans notre propre bucket) — impossible de la limiter au préfixe de
      // l'utilisateur. On la prend donc en base (résultat vérifié ci-dessus)
      // plutôt que de faire confiance à l'URL envoyée par le client.
      imageUrl = match.imageUrl;
    } else if (fields.imageUrl) {
      // `imageUrl` n'est lue (et donc vérifiée) QUE dans ce cas : lors d'un
      // ajout depuis un produit identifié, l'app l'envoie encore mais le
      // serveur l'ignore — la refuser là casserait « Je l'ai achetée » pour
      // une adresse que personne n'utilise.
      // Ni fichier envoyé ni produit identifié : la seule URL qu'on accepte
      // est celle d'un fichier qui nous appartient déjà, dans le dossier de
      // cet utilisateur — une vraie analyse de l'URL (origine + chemin),
      // jamais une recherche de texte. Toute autre valeur est refusée.
      const path = extractOwnedStoragePath(fields.imageUrl, "vault-media", userId);
      if (!path) {
        return reply.code(400).send({ error: "invalid_body", message: "Cette image n'est pas autorisée." });
      }
      imageUrl = fields.imageUrl;
    } else {
      return reply.code(400).send({ error: "invalid_body", message: "Une photo est obligatoire." });
    }

    const category: VaultCategory = knownCategory ?? (match ? await guessVaultCategory(fastify, request.log, match.id) : "other");
    const { data: inserted, error: insertError } = await fastify.supabaseAdmin
      .from("vault_items")
      .insert({
        user_id: userId,
        title,
        image_url: imageUrl,
        category,
        // Seulement un résultat vérifié ci-dessus.
        product_match_id: match?.id ?? null,
        // Dit par le membre, donc jamais « vérifié » : la mention ne vient que
        // d'un achat signalé par la boutique (lib/affiliation/purchases.ts).
        verified: false,
      })
      .select("*")
      .single();

    if (insertError || !inserted) {
      request.log.error({ insertError }, "Échec de création du vault_item");
      return reply.code(500).send({ error: "internal_error", message: "Une erreur est survenue." });
    }

    const [imageHdUrl] = await fetchHdImageUrls(fastify, [inserted as VaultItemRow]);
    upgradeMerchantImageLater(fastify, request.log, inserted as VaultItemRow, imageHdUrl ?? null);
    const created: CreateVaultItemResponse = { ...toVaultItem(inserted as VaultItemRow, imageHdUrl ?? null), alreadyInVault: false };
    // Alertes prix et stock (0040) : toutes les envies de l'acheteur de la
    // même pièce (même depuis un autre résultat) sont notées achetées AVANT la
    // réponse : plus aucune alerte pour elles, cloche cachée. Ne fait jamais
    // échouer l'achat. Nouvelle version (0041) : c'est tout — un achat ne
    // compare rien avec les envies des autres membres (aucune observation).
    if (match) await markPurchase(fastify, request.log, userId, { merchantUrl: match.merchantUrl, merchantName: match.merchantName });
    // Statistiques d'usage (lib/usageStats/, éteintes par défaut) : « Je l'ai achetée » seulement. Un ajout à la main
    // n'est pas noté : son titre et sa photo sont ceux du membre.
    if (match) recordUsage(fastify, { userId, kind: "achat", country: statsCountry(request), piece: { matchId: match.id }, source: "membre" });
    return reply.send(created);
  });

  fastify.patch("/api/vault/:id", { preHandler: fastify.requireAuth }, async (request, reply) => {
    const params = parseInput(idParamsSchema, request.params, reply, INVALID_ID);
    if (!params) return;
    const { id } = params;
    const userId = request.user!.id;

    const parsed = updateVaultItemSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "invalid_body", message: "Requête invalide." });
    }

    const { title, category, friendsSee } = parsed.data;
    const updates: Record<string, string | boolean> = {};
    if (title !== undefined) updates.title = title;
    if (category !== undefined) updates.category = category;
    if (friendsSee !== undefined) updates.friends_see = friendsSee;

    let update = fastify.supabaseAdmin.from("vault_items").update(updates).eq("id", id).eq("user_id", userId);
    // Pièce par pièce, seulement pour celles ajoutées toutes seules : les autres suivent le réglage du compte.
    if (friendsSee !== undefined) update = update.not("friends_see", "is", null);
    const { data: updated, error } = await update.select("*").single();

    if (error || !updated) {
      return reply.code(404).send({ error: "vault_item_not_found", message: "Pièce introuvable." });
    }

    const [imageHdUrl] = await fetchHdImageUrls(fastify, [updated as VaultItemRow]);
    return reply.send(await ownPhotos(userId, toVaultItem(updated as VaultItemRow, imageHdUrl ?? null)));
  });

  // « Changer la photo » (Lot S2) : la nouvelle photo va dans le dossier de
  // l'utilisateur (vault-media/<userId>/…). L'ancienne n'est supprimée que
  // si c'était une photo personnelle à lui (deleteOwnedStorageFile) — une
  // image de marchand n'est jamais concernée. Les publications « achat »
  // qui montraient l'ancienne photo passent à la nouvelle, pour ne jamais
  // pointer vers un fichier supprimé.
  fastify.post("/api/vault/:id/photo", { preHandler: fastify.requireAuth }, async (request, reply) => {
    const params = parseInput(idParamsSchema, request.params, reply, INVALID_ID);
    if (!params) return;
    const { id } = params;
    const userId = request.user!.id;

    const { data: existing } = await fastify.supabaseAdmin
      .from("vault_items")
      .select("*")
      .eq("id", id)
      .eq("user_id", userId)
      .maybeSingle();
    if (!existing) {
      return reply.code(404).send({ error: "vault_item_not_found", message: "Pièce introuvable." });
    }

    let fileBuffer: Buffer;
    let fileMimetype: string;
    try {
      const file = await request.file();
      if (!file || !file.mimetype.startsWith("image/")) {
        return reply.code(400).send({ error: "invalid_file", message: "Le fichier doit être une image." });
      }
      fileBuffer = await file.toBuffer();
      fileMimetype = file.mimetype;
    } catch (error) {
      if (isFileTooLargeError(error)) {
        return reply.code(413).send({ error: "file_too_large", message: "Le fichier est trop volumineux (10 Mo maximum)." });
      }
      throw error;
    }

    let optimized: Buffer;
    try {
      optimized = await optimizePhoto(fileBuffer, PHOTO_SIZES.display);
    } catch {
      return reply.code(400).send({ error: "invalid_file", message: "Cette photo n'a pas pu être lue." });
    }
    const path = `${userId}/${randomUUID()}.jpg`;
    const { error: uploadError } = await fastify.supabaseAdmin.storage
      .from("vault-media")
      .upload(path, optimized, { contentType: "image/jpeg", upsert: false });
    if (uploadError) {
      request.log.error({ uploadError }, "Échec d'upload de la nouvelle photo du vault");
      return reply.code(500).send({ error: "upload_failed", message: "L'envoi de la photo a échoué." });
    }
    const newUrl = fastify.supabaseAdmin.storage.from("vault-media").getPublicUrl(path).data.publicUrl;
    const oldUrl = (existing as VaultItemRow).image_url;

    const { data: updated, error: updateError } = await fastify.supabaseAdmin
      .from("vault_items")
      .update({ image_url: newUrl })
      .eq("id", id)
      .eq("user_id", userId)
      .select("*")
      .single();
    if (updateError || !updated) {
      request.log.error({ updateError }, "Échec du changement de photo du vault");
      await fastify.supabaseAdmin.storage.from("vault-media").remove([path]);
      return reply.code(500).send({ error: "internal_error", message: "Une erreur est survenue." });
    }

    const { error: postsError } = await fastify.supabaseAdmin
      .from("posts")
      .update({ media_url: newUrl })
      .eq("vault_item_id", id)
      .eq("user_id", userId)
      .eq("media_url", oldUrl);

    // Ancienne photo : supprimée seulement si elle était à lui, dans son
    // dossier (sinon, image de marchand : rien à supprimer, sans alerte), et
    // si ses publications ont bien reçu la nouvelle : sinon elles montrent
    // encore l'ancienne, qui reste (au pire, un fichier gardé pour rien).
    if (postsError) {
      request.log.error({ error: postsError }, "Photo du vault changée, mais pas dans ses publications : ancienne photo gardée");
    } else if (extractOwnedStoragePath(oldUrl, "vault-media", userId)) {
      await deleteOwnedStorageFile(fastify, "vault-media", userId, oldUrl);
    }

    return reply.send(toVaultItem(updated as VaultItemRow));
  });

  fastify.delete("/api/vault/:id", { preHandler: fastify.requireAuth }, async (request, reply) => {
    const params = parseInput(idParamsSchema, request.params, reply, INVALID_ID);
    if (!params) return;
    const { id } = params;
    const userId = request.user!.id;

    const { data: existing } = await fastify.supabaseAdmin
      .from("vault_items")
      .select("image_url, product_match_id")
      .eq("id", id)
      .eq("user_id", userId)
      .single();

    if (!existing) {
      return reply.code(404).send({ error: "vault_item_not_found", message: "Pièce introuvable." });
    }

    // Publications "achat" qui montrent cet objet : supprimées avec lui par
    // la base (cascade, migration 0014 — avec leurs pièces taguées, j'aime
    // et notifications), en une seule instruction atomique. On relève
    // leurs fichiers avant, pour pouvoir les nettoyer du stockage après.
    const { data: purchasePosts, error: postsError } = await fastify.supabaseAdmin
      .from("posts")
      .select("media_url")
      .eq("vault_item_id", id)
      .eq("user_id", userId);

    if (postsError) {
      request.log.error({ postsError }, "Échec de lecture des publications liées à un objet du vault");
      return reply.code(500).send({ error: "internal_error", message: "Une erreur est survenue." });
    }

    const { error } = await fastify.supabaseAdmin.from("vault_items").delete().eq("id", id).eq("user_id", userId);

    if (error) {
      request.log.error({ error }, "Échec de suppression du vault_item");
      return reply.code(500).send({ error: "internal_error", message: "Une erreur est survenue." });
    }

    // Alertes prix et stock (0040) : la pièce quitte le Vault, ses envies de
    // la même pièce ne sont plus « achetées » (sauf si une autre pièce du
    // Vault est la même). Ne fait jamais échouer la suppression.
    const removedMatchId = (existing as { product_match_id?: string | null }).product_match_id;
    if (removedMatchId) await forgetPurchase(fastify, request.log, userId, removedMatchId);

    // Best-effort : si la photo était hébergée par nous (ajout manuel), on
    // la supprime aussi — mais seulement si son URL prouve qu'elle nous
    // appartient bien, dans le dossier de CET utilisateur (voir
    // extractOwnedStoragePath). Une image externe (venue d'un produit
    // identifié), une URL inattendue, ou un chemin qui n'est pas le sien
    // n'entraîne aucune suppression.
    await deleteOwnedStorageFile(fastify, "vault-media", userId, existing.image_url as string);

    // Une publication "achat" réutilise la photo de l'objet (déjà supprimée
    // ci-dessus) : on ne touche qu'à un éventuel fichier distinct, et
    // seulement s'il est dans le dossier de l'utilisateur (post-media).
    for (const post of (purchasePosts as { media_url: string | null }[]) ?? []) {
      if (post.media_url && post.media_url !== existing.image_url) {
        await deleteOwnedStorageFile(fastify, "post-media", userId, post.media_url);
      }
    }

    return reply.code(204).send();
  });
}
