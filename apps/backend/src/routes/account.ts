import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { BRAND_FILE_SLUG } from "../lib/brand.js";
import {
  ACCEPTED_CONSENT_VERSIONS,
  CONSENT_TYPES,
  CONSENT_VERSIONS,
  LEGACY_RECORDABLE_CONSENT_VERSIONS,
  MINIMUM_AGE,
  NAMED_PIECE_CONSENT_VERSIONS,
  OPTIONAL_CONSENTS,
  isAccountDeletionWord,
  type ConsentStatus,
  type ConsentType,
  type RecordConsentsResponse,
  type VersionedConsentType,
} from "@monapp/shared-types";
import { env } from "../env.js";
import { collectExport } from "../lib/exportData.js";
import { localDay, resolveTimeZone } from "../lib/exportFormat.js";
import { exportContentSecurityPolicy, renderExportHtml } from "../lib/exportHtml.js";
import { forgetAffiliateChoice } from "../lib/affiliation/consent.js";
import { eraseReferences } from "../lib/affiliation/rewards.js";
import { collectLookups } from "../lib/exportLookups.js";
import { requestLocale } from "../lib/locale.js";
import { isAdmin } from "../lib/moderation.js";
import { readAll } from "../lib/pagedReads.js";
import { EXPORT_LINK_SECONDS, emptyQuarantine } from "../lib/moderationFiles.js";
import { privatePhotosReady, withExportPhotos } from "../lib/photoAddresses.js";
import { deleteUserStorageFiles, removeOwnedFiles, storageLeftovers, type StorageCleanup } from "../lib/storage.js";
import { DatabaseReadError, parseDbRows, parseInput } from "../lib/validation.js";
import { WISH_COPY_BUCKET } from "../lib/wishShare.js";
import { messagesSchemaState, otherMembersMessageCopies } from "../lib/messaging.js";
import { allOwnCopies, collectionsSchemaState } from "../lib/collections.js";
import { removeResultImages } from "../lib/tryon/resultFiles.js";
import { accountShares } from "../lib/tryon/shares.js";
import { deleteAllPushTokens, pushReady } from "../lib/push.js";
import { LOOK_IMAGE_BUCKET, lookImagesOf, lookPagesReady, removeLookImages } from "../lib/lookPages.js";
import { forgetUsageStatsChoice, opensUsageStats } from "../lib/usageStats/consent.js";
import { pieceTrendsOffered } from "../lib/usageStats/offer.js";
import { forgetUsage } from "../lib/usageStats/record.js";
import { usageStatsSchemaState } from "../lib/usageStats/schema.js";
import { usageStatsClosedFor } from "../lib/memberCountry.js";
import { MINIMUM_AGE_REQUIRED, minimumAgeOf } from "../lib/minimumAge.js";
import { memberSeen } from "../lib/memberVisit.js";

/** Corps de DELETE /api/me : le mot tapé par la personne (revérifié ici). */
const deleteAccountSchema = z.object({ confirmation: z.string().max(40).refine((value) => isAccountDeletionWord(value)) });
const DELETION_NOT_CONFIRMED = { error: "deletion_not_confirmed", message: "Pour confirmer la suppression, tapez le mot demandé." } as const;
/** Un administrateur retire d'abord son rôle (dans la base) : sans lui, plus
 * personne ne traiterait les signalements. */
const ADMIN_ACCOUNT_DELETION = {
  error: "admin_account",
  message: "Ce compte est administrateur et ne peut pas être supprimé tant qu'il a ce rôle. Retirez d'abord le rôle d'administrateur, puis recommencez.",
} as const;
const RECEIVED_PIECE_ROWS = z.array(
  z.object({ sender_id: z.guid(), image_url: z.string().nullable(), image_thumb_url: z.string().nullable() })
);

/** Les deux choix sur les statistiques, chacun sa case (avis de l'avocat du 30 décembre 2026, point 13). */
const isStatistics = (type: ConsentType) => type === "analytics" || type === "piece_trends";

const recordConsentsSchema = z.object({
  consents: z
    .array(
      z.object({
        type: z.enum(CONSENT_TYPES),
        version: z.string().trim().min(1).max(40).optional(),
        granted: z.boolean().optional(),
      })
    )
    .min(1)
    .max(CONSENT_TYPES.length),
});

function isVersioned(type: ConsentType): type is VersionedConsentType {
  return type in CONSENT_VERSIONS;
}

/** Version à enregistrer pour ce choix : celle en vigueur, ou l'ancienne
 * version qu'envoie une app déjà installée (LEGACY_RECORDABLE_CONSENT_VERSIONS),
 * gardée telle quelle : l'historique montre le texte réellement lu. null :
 * version refusée. */
function versionToRecord(type: VersionedConsentType, sent: string | undefined): string | null {
  if (sent === CONSENT_VERSIONS[type]) return sent;
  if (sent !== undefined && LEGACY_RECORDABLE_CONSENT_VERSIONS[type]?.includes(sent)) return sent;
  return null;
}

// Export : format choisi par la personne à chaque export. « json » (par
// défaut, comme les anciennes versions de l'app) : les lignes brutes ;
// « html » : le fichier lisible, qui contient aussi le JSON complet.
const exportQuerySchema = z.object({ format: z.enum(["json", "html"]).default("json") });

const EXPORT_FILE_BASE = { fr: `${BRAND_FILE_SLUG}-mes-donnees`, en: `${BRAND_FILE_SLUG}-my-data` } as const;

/** Origine de notre stockage (seules images affichées dans le fichier). */
function storageOrigin(): string | null {
  try {
    return new URL(env.SUPABASE_URL).origin;
  } catch {
    return null;
  }
}

export default async function accountRoutes(fastify: FastifyInstance) {
  // Statut de consentement courant (le dernier événement par type) — sert à
  // afficher "CGU acceptées le ..." dans l'écran Compte.
  fastify.get("/api/consents", { preHandler: fastify.requireAuth }, async (request, reply) => {
    const userId = request.user!.id;

    const { data, error } = await fastify.supabaseAdmin
      .from("consents")
      .select("type, granted_at, revoked_at, document_version")
      .eq("user_id", userId)
      .order("created_at", { ascending: false });

    if (error) {
      request.log.error({ error }, "Échec de lecture des consentements");
      return reply.code(500).send({ error: "internal_error", message: "Une erreur est survenue." });
    }

    // Là où les statistiques sont éteintes, un accord donné ailleurs ne vaut pas : l'app n'envoie rien.
    const statsClosed = await usageStatsClosedFor(fastify, request, userId);
    const trendsOffered = await pieceTrendsOffered(fastify, userId, statsClosed);

    // On ne garde que l'événement le plus récent par type (déjà trié par
    // created_at décroissant ci-dessus).
    type Row = { type: ConsentType; granted_at: string | null; revoked_at: string | null; document_version: string | null };
    const latestByType = new Map<ConsentType, Row>();
    // Précision par écrit avec l'IA (lot 7B) : ses lignes (même type
    // « analyse_video_ia », son propre texte) sont lues à part, dans
    // `namedPiece` ; le statut des vidéos ne les voit jamais (deux choix séparés).
    let latestNamedPiece: Row | undefined;
    for (const row of (data as Row[]) ?? []) {
      if (row.type === "analyse_video_ia" && row.document_version !== null && NAMED_PIECE_CONSENT_VERSIONS.includes(row.document_version)) {
        latestNamedPiece ??= row;
        continue;
      }
      if (!latestByType.has(row.type)) latestByType.set(row.type, row);
    }

    // Dernier événement par type : un accord (granted_at) ou, pour un
    // consentement facultatif, un refus / retrait (revoked_at).
    const statuses: ConsentStatus[] = CONSENT_TYPES.map((type) => {
      const latest = latestByType.get(type);
      const grantedAt = isStatistics(type) && statsClosed ? null : (latest?.granted_at ?? null);
      const decidedAt = latest?.granted_at ?? latest?.revoked_at ?? null;
      const version = latest?.document_version ?? null;
      const isCurrent = grantedAt !== null && (!isVersioned(type) || (version !== null && ACCEPTED_CONSENT_VERSIONS[type].includes(version)));
      if (type === "piece_trends") return { type, grantedAt, decidedAt, version, isCurrent, offered: trendsOffered };
      if (type !== "analyse_video_ia" || !latestNamedPiece) return { type, grantedAt, decidedAt, version, isCurrent };
      const namedGrantedAt = latestNamedPiece.granted_at ?? null;
      const namedPiece = { grantedAt: namedGrantedAt, decidedAt: namedGrantedAt ?? latestNamedPiece.revoked_at ?? null, version: latestNamedPiece.document_version };
      return { type, grantedAt, decidedAt, version, isCurrent, namedPiece };
    });

    return reply.send(statuses);
  });

  // Enregistre un événement de consentement par type demandé. On insère
  // toujours une nouvelle ligne (jamais de mise à jour) : le consentement
  // est un historique d'événements, pas un simple statut qu'on écrase — en
  // cas de contrôle, on doit pouvoir montrer quand il a été donné.
  fastify.post("/api/consents", { preHandler: fastify.requireAuth }, async (request, reply) => {
    const parsed = recordConsentsSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "invalid_body", message: "Requête invalide." });
    }

    // Un texte (document juridique, déclaration d'âge) n'est accepté que
    // dans sa version en vigueur : l'historique doit montrer précisément
    // quel texte a été accepté. Exception : l'ancien texte de l'analyse des
    // vidéos, qu'affichent encore les apps installées (enregistré tel quel).
    const outdated = parsed.data.consents.find(
      (consent) => isVersioned(consent.type) && versionToRecord(consent.type, consent.version) === null
    );
    if (outdated) {
      return reply.code(409).send({
        error: "outdated_document",
        message: "Ce document a été mis à jour. Relisez-le, puis acceptez-le à nouveau.",
      });
    }

    // Refuser ou retirer n'a de sens que pour un consentement facultatif :
    // les documents obligatoires ne se « retirent » pas (on supprime son
    // compte pour cela).
    if (parsed.data.consents.some((consent) => consent.granted === false && !OPTIONAL_CONSENTS.includes(consent.type))) {
      return reply.code(400).send({ error: "invalid_body", message: "Seul un consentement facultatif peut être refusé ou retiré." });
    }

    const userId = request.user!.id;
    const now = new Date().toISOString();
    // L'inscription passe ici : le pays du membre est retenu avant sa réponse.
    await memberSeen(fastify, request, userId);
    // La déclaration d'âge vaut pour l'âge minimum de son pays : 18 ans aux États-Unis, 15 ailleurs (MINIMUM_AGE_BY_COUNTRY).
    const age = parsed.data.consents.find((consent) => consent.type === "age_declaration");
    if (age && age.version === CONSENT_VERSIONS.age_declaration && (await minimumAgeOf(fastify, request, userId)) > MINIMUM_AGE) {
      return reply.code(403).send(MINIMUM_AGE_REQUIRED);
    }
    // Statistiques éteintes dans son pays, ou « pièces qui plaisent » non proposée à ce membre (lib/usageStats/offer.ts) :
    // l'accord n'est pas enregistré, même demandé par une ancienne app, et l'app l'apprend. Un refus, si.
    const refused = new Set<ConsentType>();
    const asked = parsed.data.consents.filter((consent) => isStatistics(consent.type) && consent.granted !== false).map((consent) => consent.type);
    if (asked.length > 0) {
      const closed = await usageStatsClosedFor(fastify, request, userId);
      if (closed && asked.includes("analytics")) refused.add("analytics");
      if (asked.includes("piece_trends") && !(await pieceTrendsOffered(fastify, userId, closed))) refused.add("piece_trends");
    }
    // Base sans 0076 : elle ne connaît pas cette case. Rien n'a pu y être accepté, donc rien n'est à retirer.
    const unknownThere = parsed.data.consents.some((consent) => consent.type === "piece_trends") && (await usageStatsSchemaState(fastify)) === "absent";
    const consents = parsed.data.consents.filter((consent) => consent.granted === false ? !(unknownThere && consent.type === "piece_trends") : !refused.has(consent.type));
    const answer = () => (refused.size > 0 ? reply.send({ notRecorded: [...refused] } satisfies RecordConsentsResponse) : reply.code(204).send());
    if (consents.length === 0) return answer();

    // Achats signalés par les boutiques : le retrait efface d'abord ce qui relie les achats au membre. Pas effacé : le
    // retrait n'est pas enregistré, et l'app le redemande.
    if (parsed.data.consents.some((consent) => consent.type === "affiliate_links" && consent.granted === false) && !(await eraseReferences(fastify, userId))) {
      return reply.code(500).send({ error: "internal_error", message: "Une erreur est survenue." });
    }

    const { error } = await fastify.supabaseAdmin.from("consents").insert(
      consents.map((consent) => {
        const granted = consent.granted !== false;
        return {
          user_id: userId,
          type: consent.type,
          granted_at: granted ? now : null,
          revoked_at: granted ? null : now,
          document_version: isVersioned(consent.type) ? versionToRecord(consent.type, consent.version) : null,
        };
      })
    );

    if (error) {
      request.log.error({ error }, "Échec d'enregistrement du consentement");
      return reply.code(500).send({ error: "internal_error", message: "Une erreur est survenue." });
    }
    // Suivi des achats par lien affilié : le nouveau choix vaut dès la réponse suivante.
    if (consents.some((consent) => consent.type === "affiliate_links")) forgetAffiliateChoice(userId);
    // « Pièces qui plaisent » : un refus ou un retrait arrête la collecte et efface le détail déjà noté. Le choix sur les
    // statistiques d'usage (PostHog, côté app) n'y touche pas, ni l'inverse.
    const trends = consents.filter((consent) => consent.type === "piece_trends");
    if (trends.length > 0 && trends.every(opensUsageStats)) forgetUsageStatsChoice(userId);
    else if (trends.length > 0) forgetUsage(fastify, userId);

    return answer();
  });

  // Export RGPD (droit d'accès et de portabilité) : TOUTES les données
  // personnelles de l'utilisateur (lecture : lib/exportData.ts, règle 10 du
  // programme ; le test tests/exportCompleteness.test.ts vérifie chaque
  // section). Si une seule lecture échoue, l'export entier échoue : un export
  // partiel présenté comme complet serait pire qu'une erreur (audit Lot Q,
  // SEC-01). Jamais requireActiveAccount : un compte suspendu peut toujours
  // exporter ses données.
  fastify.get(
    "/api/me/export",
    { preHandler: [fastify.requireAuth, fastify.rateLimit("dataExport")], config: { rateLimitName: "dataExport" } },
    async (request, reply) => {
      const query = parseInput(exportQuerySchema, request.query, reply);
      if (!query) return;
      const userId = request.user!.id;

      const { data: collected, failures } = await collectExport(fastify, userId, request.user!.email);
      if (failures.length > 0) {
        request.log.error({ failures }, "Export RGPD incomplet — échec de lecture");
        return reply.code(500).send({ error: "export_failed", message: "L'export a échoué, réessayez." });
      }
      // Ses photos, par des adresses qui s'ouvrent encore un jour (migration 0074) ; jamais celle
      // qu'une envie désigne : l'image d'une envie n'est pas une photo de membre (routes/wishlist.ts).
      const data = { ...(await withExportPhotos(fastify, { ...collected, wishlistItems: [] }, EXPORT_LINK_SECONDS)), wishlistItems: collected.wishlistItems };

      // Fichier lisible : dans la langue de l'app (Accept-Language), dates dans
      // le fuseau de l'appareil (en-tête X-Time-Zone, jamais dans l'adresse :
      // elle finirait dans les journaux de Render).
      let page: string | null = null;
      const locale = requestLocale(request);
      const timeZone = resolveTimeZone(request.headers["x-time-zone"], locale);
      if (query.format === "html") {
        try {
          const lookups = await collectLookups(fastify, userId, data);
          page = renderExportHtml(data, lookups, {
            locale,
            timeZone,
            storageOrigin: storageOrigin(),
            photosExpire: await privatePhotosReady(fastify),
            // Nom de la section et de la colonne seulement, jamais sa valeur.
            onUnknownColumn: (section, column) => request.log.warn({ section, column }, "Export lisible : colonne inconnue, affichée sous son nom brut"),
          });
        } catch (error) {
          request.log.error({ errorName: error instanceof Error ? error.name : "inconnue" }, "Export RGPD lisible impossible");
          return reply.code(500).send({ error: "export_failed", message: "L'export a échoué, réessayez." });
        }
      }

      const { error: requestLogError } = await fastify.supabaseAdmin.from("data_export_requests").insert({
        user_id: userId,
        status: "ready",
        completed_at: new Date().toISOString(),
      });
      if (requestLogError) {
        request.log.error({ requestLogError }, "Échec d'enregistrement de la demande d'export");
      }
      // Le format va seulement dans le journal (aucune colonne pour lui en base).
      request.log.info({ format: query.format }, "Export RGPD envoyé");

      reply.header("Cache-Control", "no-store");
      if (page === null) return reply.send(data);

      // Téléchargé, jamais affiché sur l'adresse de l'API : pièce jointe,
      // type imposé, et une politique de sécurité « sandbox » au cas où.
      const fileName = `${EXPORT_FILE_BASE[locale]}-${localDay(new Date(), timeZone)}.html`;
      return reply
        .header("Content-Type", "text/html; charset=utf-8")
        .header("Content-Disposition", `attachment; filename="${fileName}"`)
        .header("X-Content-Type-Options", "nosniff")
        .header("Content-Security-Policy", `sandbox; ${exportContentSecurityPolicy(storageOrigin())}`)
        .send(page);
    }
  );

  // Suppression réelle de compte : supprime l'utilisateur Supabase Auth (les
  // clés étrangères "on delete cascade" du schéma nettoient déjà profils,
  // vault, posts, recherches, abonnements, consentements...), puis vide les
  // fichiers de stockage associés pour ne laisser aucune trace orpheline.
  // Garde-fous (lot 5, décisions du fondateur du 2026-10-15) : le mot de
  // confirmation tapé, revérifié ici, et jamais un compte administrateur.
  fastify.delete("/api/me", { preHandler: fastify.requireAuth }, async (request, reply) => {
    const userId = request.user!.id;
    if (!parseInput(deleteAccountSchema, request.body, reply, DELETION_NOT_CONFIRMED)) return reply;
    if (await isAdmin(fastify, userId)) return reply.code(409).send(ADMIN_ACCOUNT_DELETION);

    // Lot 5 : les pièces reçues disparaissent avec le compte (cascade en
    // base) ; la copie de leur image est rangée chez la personne qui les a
    // envoyées, on la supprime ici. Ses propres copies (pièces envoyées,
    // publications « envie ») sont dans son dossier, vidé juste après.
    let received: z.infer<typeof RECEIVED_PIECE_ROWS>;
    try {
      // Page après page, comme les messages et les collections : la base rend
      // au plus 1 000 lignes à la fois, sans le dire.
      const rows = await readAll<unknown>(
        "Pièces reçues avant la suppression du compte",
        () => fastify.supabaseAdmin.from("piece_sends").select("sender_id, image_url, image_thumb_url", { count: "exact" }).eq("recipient_id", userId),
        ["id"]
      );
      received = parseDbRows(RECEIVED_PIECE_ROWS, { data: rows, error: null }, "Pièces reçues avant la suppression du compte");
    } catch {
      request.log.error("Lecture des pièces reçues impossible avant suppression du compte");
      return reply.code(500).send({ error: "internal_error", message: "La suppression a échoué." });
    }
    // Lot messages : ses conversations disparaissent avec le compte (cascade
    // en base), pour les deux membres ; les copies des envies jointes par
    // l'autre membre, rangées chez lui, sont effacées ici. Sans la migration
    // 0032, il n'y a rien à effacer. Base qui n'a pas répondu à la sonde : on
    // ne sait pas s'il y en a, la suppression s'arrête comme pour une lecture
    // impossible (sinon, ces copies resteraient en ligne sans compte).
    let messageCopies: { ownerId: string; url: string }[] = [];
    const messagesSchema = await messagesSchemaState(fastify);
    if (messagesSchema !== "absent") {
      try {
        if (messagesSchema === "unknown") throw new DatabaseReadError("Schéma des messages illisible");
        messageCopies = await otherMembersMessageCopies(fastify, userId);
      } catch {
        request.log.error("Lecture des messages impossible avant suppression du compte");
        return reply.code(500).send({ error: "internal_error", message: "La suppression a échoué." });
      }
    }
    // « Avis » (0064) : les images d'essai qu'il a envoyées et reçues dans des
    // messages (rangées hors de son dossier, sous un nom au hasard), et les
    // copies des pièces envoyées avec par l'autre membre. Même règle : base
    // qui n'a pas répondu, la suppression s'arrête.
    let sharedTries: Awaited<ReturnType<typeof accountShares>>;
    try {
      sharedTries = await accountShares(fastify, userId);
    } catch {
      request.log.error("Lecture des essais envoyés impossible avant suppression du compte");
      return reply.code(500).send({ error: "internal_error", message: "La suppression a échoué." });
    }
    // Lot collections : ses collections partent avec le compte (cascade en
    // base) ; les copies des images montrées à ses amis sont effacées ici
    // (elles sont aussi dans son dossier, vidé juste après). Sans la
    // migration 0033, il n'y a rien à effacer ; base illisible : comme les messages.
    let collectionCopies: { ownerId: string; url: string }[] = [];
    const collectionsSchema = await collectionsSchemaState(fastify);
    if (collectionsSchema !== "absent") {
      try {
        if (collectionsSchema === "unknown") throw new DatabaseReadError("Schéma des collections illisible");
        collectionCopies = await allOwnCopies(fastify, userId);
      } catch {
        request.log.error("Lecture des collections impossible avant suppression du compte");
        return reply.code(500).send({ error: "internal_error", message: "La suppression a échoué." });
      }
    }
    // Page look (migration 0057) : ses pages partent avec le compte (cascade
    // en base), et tout de suite ici, pour qu'aucun visiteur ne les voie
    // pendant la suppression ; les copies de leurs images, rangées hors de
    // son dossier (post-media/looks/, sans son identifiant), sont effacées
    // une à une. Sans 0057, il n'y a rien à effacer. Lecture impossible
    // (arrêt d'urgence de 0057, panne) : le compte est supprimé quand même,
    // les pages partent par la cascade et les copies restent dans le
    // stockage (une image de boutique sous un nom aléatoire, reliée à rien),
    // comptées au journal avec les autres fichiers restés.
    let lookImages: string[] = [];
    let lookCopiesLeft = false;
    try {
      lookImages = await lookImagesOf(fastify, userId);
    } catch {
      lookCopiesLeft = true;
      request.log.warn("Suppression de compte : pages look illisibles, laissées à la cascade (copies d'images restées)");
    }
    if (await lookPagesReady(fastify)) {
      const { error: looksError } = await fastify.supabaseAdmin.from("shared_looks").delete().eq("user_id", userId);
      if (looksError) request.log.warn("Suppression de compte : pages look laissées à la cascade");
    }
    if (!(await removeLookImages(fastify, lookImages))) lookCopiesLeft = true;

    const receivedCopies = await removeOwnedFiles(fastify, WISH_COPY_BUCKET, [
      ...received.flatMap((piece) => [piece.image_url, piece.image_thumb_url].flatMap((url) => (url ? [{ ownerId: piece.sender_id, url }] : []))),
      ...messageCopies,
      ...sharedTries.copies,
      ...collectionCopies,
    ]);
    const sharedImages = await removeResultImages(fastify, sharedTries.imagePaths);

    // Le droit à l'effacement ne dépend pas d'un incident de stockage
    // (décision du fondateur, 2026-10-15) : un fichier qui refuse de
    // s'effacer est compté et signalé au journal — des nombres, jamais un
    // identifiant —, puis le compte est supprimé quand même.
    const lookCopiesUnread: StorageCleanup[] = lookCopiesLeft ? [{ bucket: LOOK_IMAGE_BUCKET, removed: 0, failed: 0, unreadable: true }] : [];
    const leftovers = storageLeftovers([receivedCopies, sharedImages, ...lookCopiesUnread, ...(await deleteUserStorageFiles(fastify, userId)), ...(await emptyQuarantine(fastify, userId))]);
    if (leftovers.length > 0) request.log.warn({ leftovers }, "Suppression de compte : fichiers restés dans le stockage, à nettoyer");

    // Lot notifications : ses appareils sont oubliés tout de suite (la base
    // les efface aussi en cascade avec le compte). Un échec ne bloque pas la
    // suppression : la cascade s'en charge. Sans la migration 0035 : rien.
    if (await pushReady(fastify)) {
      try {
        await deleteAllPushTokens(fastify, userId);
      } catch {
        request.log.warn("Suppression de compte : appareils des notifications laissés à la cascade");
      }
    }

    const { error } = await fastify.supabaseAdmin.auth.admin.deleteUser(userId);
    if (error) {
      request.log.error({ error }, "Échec de suppression du compte");
      return reply.code(500).send({ error: "internal_error", message: "La suppression a échoué." });
    }
    // Une photo masquée rangée pendant la suppression même (0069) : l'espace
    // privé est vidé une seconde fois, maintenant que plus rien n'y arrive.
    const kept = storageLeftovers(await emptyQuarantine(fastify, userId));
    if (kept.length > 0) request.log.warn({ leftovers: kept }, "Suppression de compte : photos masquées restées dans l'espace privé, à nettoyer");

    return reply.code(204).send();
  });
}
