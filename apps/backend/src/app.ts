// Sécurité des images, avant tout le reste : sharp ne lit plus que les
// formats JPEG, PNG, WebP, GIF et HEIF/AVIF (lib/imageSafety.ts).
import "./lib/imageSafety.js";
import Fastify, { type FastifyError, type FastifyInstance, type FastifyServerOptions } from "fastify";
import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import supabasePlugin from "./plugins/supabase.js";
import authPlugin from "./plugins/auth.js";
import rateLimitPlugin from "./plugins/rateLimit.js";
import moderationPlugin from "./plugins/moderation.js";
import meRoutes from "./routes/me.js";
import searchesRoutes from "./routes/searches.js";
import productMatchesRoutes from "./routes/productMatches.js";
import matchFeedbackRoutes from "./routes/matchFeedback.js";
import vaultRoutes from "./routes/vault.js";
import wishlistRoutes from "./routes/wishlist.js";
import usersRoutes from "./routes/users.js";
import followsRoutes from "./routes/follows.js";
import postsRoutes from "./routes/posts.js";
import notificationsRoutes from "./routes/notifications.js";
import accountRoutes from "./routes/account.js";
import blocksRoutes from "./routes/blocks.js";
import reportsRoutes from "./routes/reports.js";
import commentsRoutes from "./routes/comments.js";
import videoMomentsRoutes from "./routes/videoMoments.js";
import moderationRoutes from "./routes/moderation.js";
import piecesRoutes from "./routes/pieces.js";
import searchCapacityRoutes from "./routes/searchCapacity.js";
import appVersionRoutes from "./routes/appVersion.js";
import countryRulesRoutes from "./routes/countryRules.js";
import removalsRoutes from "./routes/removals.js";
import supportRoutes from "./routes/support.js";
import conversationsRoutes from "./routes/conversations.js";
import collectionsRoutes from "./routes/collections.js";
import savedPostsRoutes from "./routes/savedPosts.js";
import forYouRoutes from "./routes/forYou.js";
import pushTokensRoutes from "./routes/pushTokens.js";
import wishAlertsRoutes from "./routes/wishAlerts.js";
import tryonRoutes from "./routes/tryon.js";
import tryonLiveRoutes from "./routes/tryonLive.js";
import tryonPostsRoutes from "./routes/tryonPosts.js";
import { hideTryonPicturesFromOlderApps } from "./lib/tryon/publishedImage.js";
import { addSignedPhotosToReplies } from "./lib/photoAddresses.js";
import videoLinksRoutes from "./routes/videoLinks.js";
import videoLinkAnalysisRoutes from "./routes/videoLinkAnalysis.js";
import videoLinkFilmstripRoutes from "./routes/videoLinkFilmstrip.js";
import videoLinkMediaRoutes from "./routes/videoLinkMedia.js";
import looksRoutes from "./routes/looks.js";
import affiliationRoutes from "./routes/affiliation.js";
import awinNotificationsRoutes from "./routes/awinNotifications.js";
import membershipRoutes from "./routes/membership.js";
import reportedPurchasesRoutes from "./routes/reportedPurchases.js";
import adminRoutes from "./routes/admin.js";
import adminRetoursRoutes from "./routes/adminRetours.js";
import adminDonneesRoutes from "./routes/adminDonnees.js";
import adminArretRoutes from "./routes/adminArret.js";
import adminInstallationRoutes from "./routes/adminInstallation.js";
import { watchAdminRoutes } from "./lib/admin/guard.js";
import { waitForAnsweredReplies } from "./lib/answeredReplies.js";
import { addAffiliateLinksToReplies } from "./lib/affiliation/replyLinks.js";
import { flushAfterResponse } from "./lib/wishAlertsSend.js";
import { MULTIPART_LIMITS, isTooManyPartsError } from "./lib/multipartErrors.js";
import { ImageQueueFullError } from "./lib/imageSafety.js";
import { captureServerError, captureServerFailure } from "./lib/sentry.js";
import { GENERIC_CLIENT_ERROR, isErrorBody, localizeMessage } from "./lib/messages.js";
import { requestLocale } from "./lib/locale.js";
import { APP_BUILD_HEADER } from "@monapp/shared-types";
import { env } from "./env.js";
import { buildFromHeader, isBelowMinimum, isVersionGuardExempt, updateRequiredBody } from "./lib/appVersion.js";
import { LOG_REDACT_PATHS, MASKED_DATA, requestLogFields, scrubLogLine, withoutErrorDetails } from "./lib/logPrivacy.js";

/** La base répond-elle en 3 secondes ? Une lecture sans ligne (limit 0). */
async function databaseResponds(fastify: FastifyInstance): Promise<boolean> {
  try {
    const { error } = await fastify.supabaseAdmin.from("serpapi_calls").select("id").limit(0).abortSignal(AbortSignal.timeout(3_000));
    return !error;
  } catch {
    return false;
  }
}

type LoggerOption = FastifyServerOptions["logger"];

/** Journal de Fastify, sans donnée personnelle (lib/logPrivacy.ts) : route
 * déclarée au lieu de l'adresse, erreurs réduites à leur nom et leur code,
 * corps, images et dates de naissance masqués (essayage virtuel).
 * Les options d'un test (niveau, flux) s'y ajoutent ; « false » le coupe. */
function loggerOptions(logger: LoggerOption): LoggerOption {
  if (logger === false) return false;
  const custom = typeof logger === "object" && logger !== null ? logger : {};
  return {
    ...custom,
    redact: { paths: LOG_REDACT_PATHS, censor: MASKED_DATA },
    serializers: { req: requestLogFields, ...custom.serializers },
    formatters: { log: withoutErrorDetails, ...custom.formatters },
    hooks: { streamWrite: scrubLogLine, ...custom.hooks },
  };
}

// Requêtes dont l'erreur a déjà été transmise à Sentry (évite un doublon).
const reportedToSentry = new Set<string>();

// Séparé de server.ts pour que les tests puissent construire l'app et
// l'interroger via `.inject()` sans jamais ouvrir de vrai port réseau. Les
// tests peuvent aussi lire les journaux (ex. : jamais de contenu journalisé).
export async function buildApp(options: { logger?: LoggerOption } = {}): Promise<FastifyInstance> {
  const fastify = Fastify({ logger: loggerOptions(options.logger ?? true) });

  // Avant toute route : une route d'administration sans niveau, sans limite ou
  // sans ligne de journal empêche le serveur de démarrer (lib/admin/guard.ts).
  watchAdminRoutes(fastify);

  // Toutes les origines : l'app iPhone n'en a pas, et les adresses du site web
  // ne sont pas dans le dépôt. Sans risque ici, aucun cookie : une session de
  // membre voyage dans un en-tête que la page d'un autre site n'a pas. Les
  // routes d'administration, elles, refusent toute autre origine que la leur.
  await fastify.register(cors, { origin: true });
  // Formulaires avec fichier : 10 Mo par fichier, et (revue de sécurité du
  // 12 novembre 2026) des plafonds pour tout le reste. Sans eux, la
  // bibliothèque gardait en mémoire jusqu'à 1 000 champs texte de 1 Mo par
  // requête. L'app envoie au plus un fichier et une poignée de champs courts ;
  // la route des vidéos pose ses propres plafonds (routes/videoMoments.ts).
  await fastify.register(multipart, { limits: MULTIPART_LIMITS });
  // Déclaré AVANT l'enregistrement des routes : Fastify ne transmet un
  // gestionnaire d'erreurs qu'aux routes enregistrées après lui. Déclaré
  // en fin de fichier (comme avant), il ne s'appliquait à AUCUNE route et
  // les erreurs imprévues renvoyaient leur message interne en anglais
  // (audit Lot Q, SEC-02).
  //
  // Filet de sécurité : sans ça, une erreur non anticipée (fichier trop
  // volumineux, JSON malformé, exception inattendue...) renvoie le format
  // d'erreur par défaut de Fastify — en anglais, et sans respecter le contrat
  // { error, message } que le mobile attend pour afficher un message en français
  // cohérent. Ici on ramène systématiquement vers ce contrat.
  fastify.setErrorHandler((error: FastifyError, request, reply) => {
    if (error.code === "FST_REQ_FILE_TOO_LARGE") {
      return reply.code(413).send({ error: "file_too_large", message: "Le fichier est trop volumineux (10 Mo maximum)." });
    }

    // Trop d'images à traiter en même temps (lib/imageSafety.ts) : à réessayer.
    if (error instanceof ImageQueueFullError) {
      return reply.code(503).send({ error: "server_busy", message: "Le service est très demandé en ce moment. Réessayez dans un instant." });
    }

    // Trop de fichiers, de champs ou de parties, ou envoi coupé en route :
    // un envoi refusé, jamais une erreur du serveur.
    if (isTooManyPartsError(error)) {
      return reply.code(413).send({ error: "invalid_request", message: "Requête invalide." });
    }

    if (error.validation || (error.statusCode && error.statusCode < 500)) {
      return reply
        .code(error.statusCode ?? 400)
        .send({ error: "invalid_request", message: "Requête invalide." });
    }

    request.log.error({ error }, "Erreur non gérée");
    captureServerError(error, request.user?.id);
    reportedToSentry.add(request.id);
    return reply.code(500).send({ error: "internal_error", message: "Une erreur est survenue, réessayez." });
  });

  // Toute autre réponse 500 (renvoyée par une route après avoir géré
  // l'erreur elle-même) est aussi signalée à Sentry, sans doublon.
  fastify.addHook("onResponse", async (request, reply) => {
    if (reportedToSentry.delete(request.id)) return;
    if (reply.statusCode >= 500) {
      captureServerFailure(request.method, request.routeOptions.url ?? "route inconnue", reply.statusCode, request.user?.id);
    }
  });

  // Alertes prix et stock (lot 2) : après la réponse d'une route fréquente
  // d'un membre connecté, un passage d'envoi des alertes dues, au plus une
  // fois par minute (lib/wishAlertsSend.ts). Jamais attendu, jamais en erreur.
  fastify.addHook("onResponse", async (request, reply) => flushAfterResponse(fastify, request, reply));

  // Un refus déjà envoyé part avec son message, même quand la route se termine
  // par « return; ». Avant tout autre « preSerialization », et avant les routes
  // (lib/answeredReplies.ts).
  waitForAnsweredReplies(fastify);

  // Messages d'erreur dans la langue de l'utilisateur (lot 3) — voir lib/messages.ts.
  fastify.addHook("preSerialization", async (request, reply, payload) => {
    if (reply.statusCode < 400 || !isErrorBody(payload)) return payload;
    return { ...payload, message: localizeMessage(payload.message, reply.statusCode, requestLocale(request)) };
  });

  // Affiliation (AFFILIATE_ENABLED, éteinte par défaut) : le lien affilié est
  // posé dans la réponse, jamais dans la base (lib/affiliation/replyLinks.ts).
  if (env.AFFILIATE_ENABLED) addAffiliateLinksToReplies(fastify);

  // L'image d'un essai publié ne part qu'à une app qui écrit « Image générée
  // par IA » dessus (lib/tryon/publishedImage.ts).
  hideTryonPicturesFromOlderApps(fastify);

  // Les photos des membres (migration 0074) : une adresse signée qui expire, à
  // la place de l'adresse d'origine. En dernier (lib/photoAddresses.ts).
  addSignedPhotosToReplies(fastify);

  // Mise à jour obligatoire de l'app iPhone (lot « app iPhone prête »,
  // lib/appVersion.ts) : un build sous le minimum réglé chez Render reçoit
  // 426 sur tout appel, avant toute vérification de compte. Sans minimum
  // (par défaut), ou sans numéro de build (le site), rien ne change.
  fastify.addHook("onRequest", async (request, reply) => {
    if (isVersionGuardExempt(request.url)) return;
    if (!isBelowMinimum(buildFromHeader(request.headers[APP_BUILD_HEADER]), env.APP_MIN_IOS_BUILD)) return;
    return reply.code(426).send(updateRequiredBody(env.APP_STORE_URL));
  });

  await fastify.register(supabasePlugin);
  await fastify.register(authPlugin);
  await fastify.register(rateLimitPlugin);
  await fastify.register(moderationPlugin);
  await fastify.register(meRoutes);
  await fastify.register(searchesRoutes);
  await fastify.register(productMatchesRoutes);
  await fastify.register(matchFeedbackRoutes);
  await fastify.register(vaultRoutes);
  await fastify.register(wishlistRoutes);
  await fastify.register(usersRoutes);
  await fastify.register(followsRoutes);
  await fastify.register(postsRoutes);
  await fastify.register(notificationsRoutes);
  await fastify.register(accountRoutes);
  await fastify.register(blocksRoutes);
  await fastify.register(reportsRoutes);
  await fastify.register(commentsRoutes);
  await fastify.register(videoMomentsRoutes);
  await fastify.register(moderationRoutes);
  await fastify.register(piecesRoutes);
  await fastify.register(searchCapacityRoutes);
  await fastify.register(appVersionRoutes);
  await fastify.register(countryRulesRoutes);
  await fastify.register(removalsRoutes);
  await fastify.register(supportRoutes);
  await fastify.register(conversationsRoutes);
  await fastify.register(collectionsRoutes);
  await fastify.register(savedPostsRoutes);
  await fastify.register(forYouRoutes);
  await fastify.register(pushTokensRoutes);
  await fastify.register(wishAlertsRoutes);
  // Essayage virtuel photo (lot « essayage virtuel »), éteint par défaut :
  // TRYON_ENABLED et le drapeau feature_flags.tryon (routes/tryon.ts).
  await fastify.register(tryonRoutes);
  // Essayage vidéo et direct (Decart), éteints par défaut : en plus,
  // TRYON_VIDEO_ENABLED, TRYON_LIVE_ENABLED et la migration 0063.
  await fastify.register(tryonLiveRoutes);
  // « Avis dans le Fil » (migration 0067) : éteint avec lui (routes/tryonPosts.ts).
  await fastify.register(tryonPostsRoutes);
  await fastify.register(videoLinksRoutes);
  // Analyse automatique d'un lien TikTok ou Instagram (lot « vidéo auto »),
  // coupée par défaut : VIDEO_LINK_ANALYSIS_ENABLED et les réglages du
  // service vidéo séparé (routes/videoLinkAnalysis.ts, lib/videoWorker.ts).
  await fastify.register(videoLinkAnalysisRoutes);
  // La pellicule (retours du build 5, lot « lecteur Instagram »), coupée par
  // défaut : VIDEO_LINK_FILMSTRIP_ENABLED (routes/videoLinkFilmstrip.ts).
  await fastify.register(videoLinkFilmstripRoutes);
  // Le relais vers le lecteur de l'app (build 7, voie B), coupé par défaut,
  // plateforme par plateforme : VIDEO_LINK_MEDIA_ENABLED et
  // VIDEO_LINK_MEDIA_INSTAGRAM_ENABLED (routes/videoLinkMedia.ts).
  await fastify.register(videoLinkMediaRoutes);
  // La page look (lot « page look », migration 0057) : création coupée par
  // défaut (LOOK_PAGES_ENABLED) ; la seule route sans compte d'un visiteur
  // est GET /api/looks/public/:token (routes/looks.ts).
  await fastify.register(looksRoutes);
  // Affiliation : la question de l'accord et le lien d'une boutique. Éteinte : « rien à demander », liens directs.
  await fastify.register(affiliationRoutes);
  // Awin prévient d'un achat : 404 sans AWIN_NOTIFY_SECRET ou affiliation éteinte.
  await fastify.register(awinNotificationsRoutes);
  // Les trois formules et l'abonnement Apple (migration 0063) : 404 sans elle ;
  // les achats aussi tant que SUBSCRIPTIONS_ENABLED est coupé.
  await fastify.register(membershipRoutes);
  // L'achat signalé par une boutique partenaire (migrations 0068 et 0071) : sans elles ou affiliation éteinte, aucun.
  await fastify.register(reportedPurchasesRoutes);
  // Le site d'administration (migration 0070), éteint par défaut : ADMIN_SITE_ENABLED.
  // L'adresse de la fiche rouge n'existe qu'avec ADMIN_STOP_HASH.
  await fastify.register(adminRoutes);
  await fastify.register(adminRetoursRoutes);
  await fastify.register(adminDonneesRoutes);
  await fastify.register(adminInstallationRoutes);
  await fastify.register(adminArretRoutes);

  // Exclue du filet anti-abus "default" : les sondes de disponibilité de
  // Render l'appellent très régulièrement, ça n'a rien à voir avec un abus.
  // Elle ne dit que « le serveur répond » : Render s'en sert pour savoir si
  // une mise en ligne a démarré ; une panne de la base ne doit pas la faire échouer.
  // « version » (lot « filets de sécurité ») : les 7 premiers caractères du
  // commit en service, ou null hors de Render (lib/serverVersion.ts). Rien
  // d'autre : ni réglage, ni adresse, ni nom de service.
  fastify.get("/health", { config: { skipDefaultRateLimit: true } }, async (_request, reply) => {
    reply.header("Cache-Control", "no-store");
    return { status: "ok", version: env.RENDER_GIT_COMMIT };
  });

  // Adresse inconnue : même réponse qu'avec Fastify (404, message général,
  // traduit par preSerialization), mais sans sa ligne « Route GET:/… not
  // found », qui recopiait l'adresse entière dans le journal (lot « filets
  // de sécurité », lib/logPrivacy.ts).
  fastify.setNotFoundHandler(async (_request, reply) => reply.code(404).send({ error: "Not Found", message: GENERIC_CLIENT_ERROR, statusCode: 404 }));

  // Sonde complète (lot garde-fous), pour une surveillance extérieure toutes
  // les 5 minutes : le serveur répond ET la base aussi. 503 si la base ne
  // répond pas en 3 secondes. Rien de personnel : une lecture vide d'une
  // table sans données personnelles. Garde le filet anti-abus par défaut.
  fastify.get("/health/deep", async (request, reply) => {
    const database = await databaseResponds(fastify);
    if (!database) request.log.error("Sonde complète : la base ne répond pas");
    return reply
      .code(database ? 200 : 503)
      .header("Cache-Control", "no-store")
      .send({ status: database ? "ok" : "degraded", database: database ? "ok" : "unreachable" });
  });

  return fastify;
}
