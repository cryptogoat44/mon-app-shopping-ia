// Essayage vidéo (10 secondes) et direct (« miroir »), 30 décembre 2026,
// migration 0063, fournisseur Decart. ÉTEINTS par défaut : il faut les
// interrupteurs de l'essayage (TRYON_ENABLED et le drapeau de la base), celui
// de chaque fonction (TRYON_VIDEO_ENABLED, TRYON_LIVE_ENABLED), des réglages
// valides (lib/tryon/liveConfig.ts) et 0063 ; sinon, 503 « feature_disabled ».
// Un essai déjà lancé se termine même si le drapeau est éteint entre-temps.
// - Vidéo : le membre envoie un clip ; le serveur en lit lui-même la durée,
//   réserve (quota, budget), en retire tout sauf l'image (lieu, appareil,
//   date, son), l'envoie à Decart avec l'image de la pièce, et l'efface
//   aussitôt. La vidéo produite est relayée à son seul propriétaire, sans
//   jamais être rangée chez nous (lib/tryon/videoJobs.ts pour la suite).
// - Direct : les images vont du téléphone à Decart sans passer par ici. Le
//   serveur réserve une durée et donne un jeton d'une minute, limité à ce
//   modèle et à cette durée ; la clé permanente ne sort jamais. Le temps est
//   compté par l'horloge de la base, jamais par celle de l'app. Le serveur ne
//   voit pas ce qui est diffusé : chaque jeton donné compte donc en entier
//   dans la dépense, même si l'app annonce une fin plus tôt.
// Nous supposons que Decart n'a aucune modération : maillots et lingerie sont refusés avant toute
// réservation, et le doute aussi (lib/tryon/intimateWear.ts). Pour la vidéo,
// c'est le serveur qui envoie l'image : le refus tient. Pour le direct, il ne
// tient que dans NOTRE app : le jeton de Decart n'est lié ni à l'image de la
// pièce ni à la consigne, et une app modifiée pourrait en envoyer d'autres. À
// régler avec Decart avant d'allumer TRYON_LIVE_ENABLED (SETUP.md, section 7).
// Consentement à part de celui de la photo (un autre prestataire), et un par
// mode : lib/tryon/liveConsent.ts.
import { pipeline, Transform, type TransformCallback } from "node:stream";
import type { FastifyBaseLogger, FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { TryonLiveBeatResponse, TryonLiveEndResponse, TryonLivePieceResponse, TryonLiveStartResponse, TryonVideoJobResponse, TryonVideoStartResponse } from "@monapp/shared-types";
import { z } from "zod";
import { env } from "../env.js";
import { formulasReady } from "../lib/formulas/formula.js";
import { requestLocale } from "../lib/locale.js";
import { quotaSettings } from "../lib/memberQuotas.js";
import { localizeMessage } from "../lib/messages.js";
import { isFileTooLargeError, isTooManyPartsError } from "../lib/multipartErrors.js";
import { findOwnMatchWithLinks } from "../lib/ownMatches.js";
import { downloadPublicImage } from "../lib/publicImage.js";
import { notifyTryonAlert } from "../lib/tryon/alerts.js";
import { monthKeyAt } from "../lib/tryon/calendar.js";
import { CLIP_MAX_BYTES, prepareClip } from "../lib/tryon/clip.js";
import { isProductionServer, readTryonConfig, type TryonConfig, type TryonConfigState } from "../lib/tryon/config.js";
import { ACCESS_REFUSALS, accessRefusal } from "../lib/tryon/consent.js";
import { tryonGarmentUrls } from "../lib/tryon/eligibility.js";
import { featureFlagReader } from "../lib/tryon/featureFlag.js";
import { jpegDataUri, prepareGarmentImage } from "../lib/tryon/images.js";
import { livePieceRefusal } from "../lib/tryon/intimateWear.js";
import { profileFor, standingLiveConsent, storedLiveConsent, type LiveFeature } from "../lib/tryon/liveConsent.js";
import { LiveProviderError, type LiveToken, type LiveTryonProvider } from "../lib/tryon/live.js";
import { logLiveConfigState, readLiveConfig, TRYON_LIVE_CONSENT_VERSION, type LiveConfig, type LiveConfigState } from "../lib/tryon/liveConfig.js";
import { garmentPrompt } from "../lib/tryon/prompt.js";
import { createLiveProvider } from "../lib/tryon/providers/live.js";
import {
  accessRefusalBody,
  BUDGET_REACHED,
  BUSY,
  ESSAYAGE_NOT_FOUND,
  FEATURE_DISABLED,
  GARMENT_UNREADABLE,
  IN_PROGRESS,
  INTERNAL_ERROR,
  INVALID_REQUEST,
  ITEM_INTIMATE,
  ITEM_NOT_ELIGIBLE,
  ITEM_NOT_FOUND,
  ITEM_NOT_WEARABLE,
  LIVE_ATTEST_REQUIRED,
  LIVE_ENDED,
  LIVE_UNREPORTED,
  NOT_INCLUDED,
  PROVIDER_FAILURES,
  PROVIDER_UNAVAILABLE,
  QUOTA_EXHAUSTED,
  SERVER_BUSY,
  VIDEO_ATTEST_REQUIRED,
  VIDEO_DURATION,
  VIDEO_FAILED,
  VIDEO_INVALID,
  VIDEO_TOO_LARGE,
  VIDEO_UNREADABLE,
  type TryonErrorBody,
} from "../lib/tryon/replies.js";
import {
  beatLive,
  markVideoDelivered,
  moveLivePiece,
  readFormulaRemaining,
  readLiveProfile,
  readPendingVideos,
  readTryonEvent,
  recordLiveAlertOnce,
  reserveV2,
  roundCost,
  saveProviderJob,
  uncountLostVideo,
  type TryonEventRow,
  type V2Refusal,
  type V2Reservation,
} from "../lib/tryon/storeV2.js";
import { tryonCountryGuard } from "../lib/tryon/country.js";
import { activeTryonConfig } from "../lib/tryon/switch.js";
import { UploadSlots } from "../lib/tryon/uploadSlots.js";
import { finishLiveTry, settleVideo } from "../lib/tryon/videoJobs.js";
import { isWornPiece } from "../lib/tryon/wornPiece.js";

/** Vidéos en préparation au plus, sur tout le service (limite de Decart à confirmer). */
const MAX_VIDEOS_IN_FLIGHT = 6;
/** Directs en même temps au plus (limite de Decart à confirmer). */
const MAX_LIVES_IN_FLIGHT = 5;
/** Clips gardés en mémoire en même temps. */
const MAX_UPLOADS = 2;
const UPLOAD_TIMEOUT_MS = 2 * 60_000;
const SUBMIT_TIMEOUT_MS = 90_000;
/** Une vidéo en cours au-delà est refermée par la base (elle dure 10 minutes au plus chez Decart). */
const VIDEO_HOLD_SECONDS = 3600;
/** Direct accordé et jamais commencé : refermé au bout de 2 minutes (le jeton n'en dure qu'une). */
const LIVE_HOLD_SECONDS = 120;
/** Image de la pièce en direct : boutique trop lente, son adresse suffit (le téléphone la charge). */
const LIVE_GARMENT_TIMEOUT_MS = 8_000;
/** Vidéo produite relayée au plus (10 s en 720p pèsent quelques Mo). */
const RESULT_MAX_BYTES = 100 * 1024 * 1024;
/** Vidéos que personne ne vient lire (app fermée, serveur redémarré) : terminées par un passage régulier. */
const SWEEP_EVERY_MS = 5 * 60_000;
const SWEEP_AFTER_MS = 11 * 60_000;
const SWEEP_LIMIT = 10;
/** Vidéos relues au plus avant de confirmer un refus de réservation. */
const SETTLE_BEFORE_REFUSAL = 6;

const UPLOAD_LIMITS = { files: 1, fileSize: CLIP_MAX_BYTES, fields: 2, fieldSize: 256, parts: 3 } as const;
const EVENT_PARAMS = z.object({ eventId: z.guid() });
const ITEM_ID = z.guid();
const LIVE_START_BODY = z.object({ itemId: ITEM_ID, attestSelf: z.boolean().optional() }).strict();
const LIVE_PIECE_BODY = z.object({ itemId: ITEM_ID }).strict();

interface Refusal {
  status: number;
  body: TryonErrorBody;
}

const RESERVATION_REFUSALS: Record<V2Refusal, Refusal> = {
  // Consentement retiré entre-temps : à redemander.
  not_allowed: { status: 403, body: ACCESS_REFUSALS.tryon_consent_required },
  in_progress: { status: 409, body: IN_PROGRESS },
  not_included: { status: 403, body: NOT_INCLUDED },
  quota_exhausted: { status: 429, body: QUOTA_EXHAUSTED },
  unreported: { status: 429, body: LIVE_UNREPORTED },
  busy: { status: 503, body: BUSY },
  budget_reached: { status: 503, body: BUDGET_REACHED },
};

interface VideoUpload {
  clip: Buffer;
  itemId: string | null;
  attestSelf: string | null;
}

/** Lit le formulaire en mémoire : « video », « itemId », « attestSelf » ;
 * tout autre champ le rend invalide. Un envoi trop lent est coupé. */
async function readUpload(request: FastifyRequest): Promise<VideoUpload | "too_large" | "invalid"> {
  let clip: Buffer | null = null;
  let itemId: string | null = null;
  let attestSelf: string | null = null;
  let unexpected = false;
  const timer = setTimeout(() => request.raw.destroy(), UPLOAD_TIMEOUT_MS);
  try {
    for await (const part of request.parts({ limits: UPLOAD_LIMITS })) {
      if (part.type === "file" && part.fieldname === "video" && clip === null) clip = await part.toBuffer();
      else if (part.type === "field" && part.fieldname === "itemId") itemId = String(part.value);
      else if (part.type === "field" && part.fieldname === "attestSelf") attestSelf = String(part.value);
      else {
        unexpected = true;
        if (part.type === "file") (await part.toBuffer()).fill(0);
      }
    }
  } catch (error) {
    clip?.fill(0);
    if (isFileTooLargeError(error)) return "too_large";
    if (isTooManyPartsError(error)) return "invalid";
    throw error;
  } finally {
    clearTimeout(timer);
  }
  if (unexpected || clip === null || clip.length === 0) {
    clip?.fill(0);
    return "invalid";
  }
  return { clip, itemId, attestSelf };
}

/** Coupe un relais qui dépasse le poids permis. */
class ByteLimit extends Transform {
  private left = RESULT_MAX_BYTES;

  override _transform(chunk: Buffer, _encoding: BufferEncoding, done: TransformCallback): void {
    this.left -= chunk.length;
    if (this.left < 0) done(new Error("Vidéo trop volumineuse"));
    else done(null, chunk);
  }
}

export interface TryonLiveRoutesOptions {
  /** Réglages déjà vérifiés (tests) ; sinon lus de src/env.ts au démarrage. */
  configState?: TryonConfigState;
  liveState?: LiveConfigState;
  /** Fournisseur (tests : le faux, réglé) ; sinon celui de TRYON_LIVE_PROVIDER. */
  provider?: LiveTryonProvider;
  /** Âge minimum (tests) ; sinon TRYON_MINIMUM_AGE. */
  minimumAge?: 15 | 18;
  /** Horloge (tests). */
  now?: () => Date;
}

export default async function tryonLiveRoutes(fastify: FastifyInstance, options: TryonLiveRoutesOptions) {
  // La clé de Decart n'est lue que si l'un des deux interrupteurs est allumé.
  const production = isProductionServer(process.env.NODE_ENV, env.SENTRY_ENVIRONMENT);
  const configState = options.configState ?? readTryonConfig(env, production);
  const liveState = options.liveState ?? readLiveConfig(env, production);
  logLiveConfigState(liveState, fastify.log);
  const now = options.now ?? (() => new Date());
  const requireAdult = (options.minimumAge ?? env.TRYON_MINIMUM_AGE) === 18;
  const db = fastify.supabaseAdmin;
  const flag = featureFlagReader(fastify, "tryon");
  const slots = new UploadSlots(MAX_UPLOADS);

  /** Réglages et fournisseur ; null si l'essayage, ou ces deux fonctions, sont éteints au démarrage. */
  const context =
    configState.state === "ready" && liveState.state === "ready"
      ? { db, config: configState.config, live: liveState.config, provider: options.provider ?? createLiveProvider(liveState.config), now }
      : null;
  type Context = NonNullable<typeof context>;

  const countryOpen = tryonCountryGuard(fastify);

  /** Pour suivre et terminer un essai : même si le drapeau vient d'être éteint. */
  const prepared = async (): Promise<Context | null> => (context && (await formulasReady(fastify)) ? context : null);

  /** Pour en lancer un : tous les interrupteurs, et 0063. */
  async function active(feature: LiveFeature): Promise<Context | null> {
    if (!context?.live[feature] || !(await activeTryonConfig(configState, flag))) return null;
    return prepared();
  }

  /** Âge et consentement (celui de Decart pour ce mode). Lève si la base ne répond pas. */
  async function accessProblem(userId: string, feature: LiveFeature): Promise<Refusal | null> {
    const refusal = accessRefusal(profileFor(await readLiveProfile(db, userId), feature), TRYON_LIVE_CONSENT_VERSION, requireAdult);
    return refusal && { status: 403, body: accessRefusalBody(refusal, requireAdult) };
  }

  /** L'accord de ce mode tel que la base le garde en ce moment : elle compare ce
   * texte entier avant de réserver. Retiré, ou d'un autre texte : l'accord
   * attendu, que la base ne trouvera pas (« not_allowed »). */
  async function consentToMatch(userId: string, feature: LiveFeature): Promise<string> {
    const standing = standingLiveConsent(await readLiveProfile(db, userId));
    return standing?.version === TRYON_LIVE_CONSENT_VERSION && standing.features.includes(feature) ? standing.stored : storedLiveConsent(TRYON_LIVE_CONSENT_VERSION, [feature]);
  }

  /** La formule du membre permet-elle encore une vidéo ? Demandé avant de
   * recevoir le clip, pour ne pas occuper une place d'envoi pour rien ; la base
   * tranche de toute façon à la réservation. */
  async function videoQuotaProblem(userId: string): Promise<Refusal | null> {
    const { videos } = await readFormulaRemaining(db, userId, quotaSettings().subscriptionsEnabled);
    if (videos.limit === 0) return RESERVATION_REFUSALS.not_included;
    return videos.left === 0 ? RESERVATION_REFUSALS.quota_exhausted : null;
  }

  /** La pièce : un résultat d'une recherche du membre, avec une image, qui se
   * porte sur le corps, et dont on est sûr qu'elle n'est ni maillot ni lingerie. */
  async function pieceFor(userId: string, itemId: string, config: TryonConfig): Promise<{ name: string | null; urls: string[] } | Refusal> {
    const match = await findOwnMatchWithLinks(fastify, userId, itemId);
    if (!match) return { status: 404, body: ITEM_NOT_FOUND };
    const urls = tryonGarmentUrls(match, config.requireBuyLink);
    if (!urls) return { status: 422, body: ITEM_NOT_ELIGIBLE };
    if (!isWornPiece(match.productName)) return { status: 422, body: ITEM_NOT_WEARABLE };
    const refusal = livePieceRefusal(match.productName, match.merchantUrl);
    if (refusal) return { status: 422, body: refusal === "intimate" ? ITEM_INTIMATE : ITEM_NOT_ELIGIBLE };
    return { name: match.productName ?? null, urls };
  }

  /** L'image de la pièce téléchargée par le serveur et ré-encodée ; null si
   * aucune adresse ne marche. `onTry` : l'adresse essayée à cet instant. */
  async function garmentJpeg(urls: readonly string[], onTry: (url: string) => void = () => {}): Promise<Buffer | null> {
    for (const url of urls) {
      onTry(url);
      let raw: Buffer | null = null;
      try {
        raw = await downloadPublicImage(url);
        return await prepareGarmentImage(raw);
      } catch {
        // Adresse suivante.
      } finally {
        raw?.fill(0);
      }
    }
    return null;
  }

  /** L'image de la pièce pour le téléphone : ses octets, ou l'adresse en cours
   * de lecture si la boutique tarde ; null si toutes ont été refusées (adresse
   * interdite, fichier qui n'est pas une image) : jamais une adresse refusée. */
  async function garmentForPhone(urls: readonly string[]): Promise<string | null> {
    let trying = urls[0]!;
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<"late">((resolve) => {
      timer = setTimeout(() => resolve("late"), LIVE_GARMENT_TIMEOUT_MS);
    });
    const jpeg = await Promise.race([garmentJpeg(urls, (url) => (trying = url)), late]);
    clearTimeout(timer);
    if (jpeg === "late") return trying;
    return jpeg && jpegDataUri(jpeg);
  }

  /** Refus de la base : sa réponse, et l'alerte du budget atteint (une par mois). */
  async function refuseReservation(request: FastifyRequest, reply: FastifyReply, refusal: V2Refusal, { config, live }: Context) {
    if (refusal === "budget_reached") {
      const period = monthKeyAt(now(), config.timeZone);
      const details = { budget_usd: live.monthlyBudgetUsd };
      try {
        if (await recordLiveAlertOnce(db, "live_budget_100", period, details)) notifyTryonAlert(request.log, "live_budget_100", { periode: period, ...details });
      } catch (error) {
        request.log.error({ error }, "Essayage : alerte non enregistrée");
      }
    }
    const { status, body } = RESERVATION_REFUSALS[refusal];
    return reply.code(status).send(body);
  }

  async function reserve(ctx: Context, userId: string, itemId: string, mode: "video" | "direct", seconds: number): Promise<V2Reservation> {
    const { config, live } = ctx;
    const video = mode === "video";
    return reserveV2(db, {
      userId,
      itemId,
      mode,
      subscriptions: quotaSettings().subscriptionsEnabled,
      requireAdult,
      consentVersion: await consentToMatch(userId, video ? "video" : "live"),
      seconds,
      priceUsd: video ? live.videoPricePerSecondUsd : live.livePricePerSecondUsd,
      budgetUsd: live.monthlyBudgetUsd,
      maxInFlight: video ? MAX_VIDEOS_IN_FLIGHT : MAX_LIVES_IN_FLIGHT,
      holdSeconds: video ? VIDEO_HOLD_SECONDS : LIVE_HOLD_SECONDS,
      timeZone: config.timeZone,
    });
  }

  /** Le membre a-t-il déjà une vidéo en préparation ? (vérifié avant de lui en
   * faire envoyer une autre pour rien ; la base tranche de toute façon). */
  async function videoRunning(ctx: Context, log: FastifyBaseLogger, userId: string): Promise<boolean> {
    const [running] = await readPendingVideos(db, 1, { userId });
    return running !== undefined && (await settleVideo(ctx, log, running)).state === "pending";
  }

  /** Réserve une vidéo. Refusée à cause de celles des autres (nombre ou
   * budget) : certaines sont peut-être prêtes sans que personne soit venu les
   * lire ; on les termine, puis on redemande une fois. */
  async function reserveVideo(ctx: Context, log: FastifyBaseLogger, userId: string, itemId: string, seconds: number): Promise<V2Reservation> {
    const first = await reserve(ctx, userId, itemId, "video", seconds);
    if (first.status !== "busy" && first.status !== "budget_reached") return first;
    const pending = await readPendingVideos(db, SETTLE_BEFORE_REFUSAL);
    const outcomes = await Promise.all(pending.map((event) => settleVideo(ctx, log, event)));
    return outcomes.some(({ state }) => state !== "pending") ? reserve(ctx, userId, itemId, "video", seconds) : first;
  }

  // Vidéos que personne n'est venu lire : terminées ici, serveur redémarré ou non.
  if (context?.live.video) {
    const sweep = async () => {
      try {
        if (!(await prepared())) return;
        const old = await readPendingVideos(db, SWEEP_LIMIT, { before: new Date(now().getTime() - SWEEP_AFTER_MS) });
        for (const event of old) await settleVideo(context, fastify.log, event);
      } catch (error) {
        fastify.log.error({ error }, "Essayage vidéo : passage régulier impossible");
      }
    };
    const timer = setInterval(() => void sweep(), SWEEP_EVERY_MS).unref();
    fastify.addHook("onClose", async () => clearInterval(timer));
  }

  // ---- Vidéo : l'envoyer ----
  fastify.post(
    "/api/tryon/video",
    {
      preHandler: [fastify.requireAuth, fastify.requireActiveAccount, countryOpen, fastify.rateLimit("tryonVideoUser"), fastify.rateLimit("tryonVideoUserDaily"), fastify.rateLimitCheck("tryonLiveGlobal")],
      config: { rateLimitName: "tryonVideoUser" },
    },
    async (request, reply) => {
      const ctx = await active("video");
      if (!ctx) return reply.code(503).send(FEATURE_DISABLED);
      const userId = request.user!.id;
      try {
        const problem = await accessProblem(userId, "video");
        if (problem) return reply.code(problem.status).send(problem.body);
        if (await videoRunning(ctx, request.log, userId)) return reply.code(409).send(IN_PROGRESS);
        const quota = await videoQuotaProblem(userId);
        if (quota) return reply.code(quota.status).send(quota.body);
      } catch (error) {
        request.log.error({ error }, "Essayage vidéo : accès illisible");
        return reply.code(500).send(INTERNAL_ERROR);
      }
      if (!request.isMultipart()) return reply.code(400).send(INVALID_REQUEST);
      const release = slots.take(userId);
      if (release === "member") return reply.code(409).send(IN_PROGRESS);
      if (release === "full") return reply.code(503).send(SERVER_BUSY);

      let clip: Buffer | null = null;
      let garment: Buffer | null = null;
      try {
        const upload = await readUpload(request);
        if (upload === "too_large") return reply.code(413).send(VIDEO_TOO_LARGE);
        if (upload === "invalid") return reply.code(400).send(INVALID_REQUEST);
        clip = upload.clip;
        if (upload.attestSelf !== "true") return reply.code(400).send(VIDEO_ATTEST_REQUIRED);
        const itemId = ITEM_ID.safeParse(upload.itemId);
        if (!itemId.success) return reply.code(400).send(INVALID_REQUEST);
        // La durée vient du fichier, jamais de l'app : c'est elle qui fixe le prix.
        // Et ni le lieu, ni l'appareil, ni la date, ni le son ne partiront chez Decart.
        const reading = prepareClip(clip);
        if (!reading.ok) return reading.problem === "duration" ? reply.code(422).send(VIDEO_DURATION) : reply.code(415).send(VIDEO_INVALID);

        const piece = await pieceFor(userId, itemId.data, ctx.config);
        if ("status" in piece) return reply.code(piece.status).send(piece.body);
        garment = await garmentJpeg(piece.urls);
        if (!garment) return reply.code(422).send(GARMENT_UNREADABLE);

        const seconds = reading.billedSeconds;
        const reservation = await reserveVideo(ctx, request.log, userId, itemId.data, seconds);
        if (reservation.status !== "reserved") return await refuseReservation(request, reply, reservation.status, ctx);
        // Seulement maintenant : une demande refusée n'use pas la limite commune à tous.
        fastify.countRateLimitHit(request, "tryonLiveGlobal");
        const event = { id: reservation.eventId, userId, seconds, startedAt: now() };
        const price = seconds * ctx.live.videoPricePerSecondUsd;

        /** Envoi manqué : jamais décompté ; son prix compte s'il a pu être facturé. */
        const fail = async (kind: LiveProviderError["kind"] | "internal", billed: boolean) => {
          request.log.warn({ code: kind, facture: billed }, "Essayage vidéo : envoi échoué");
          await finishLiveTry(ctx, request.log, event, kind, billed ? price : 0).catch((error: unknown) => request.log.error({ error }, "Essayage : échec non enregistré"));
        };
        let job: string;
        try {
          job = await ctx.provider.submitVideo({ clip, clipType: reading.type, garment, prompt: garmentPrompt(piece.name), timeLeftMs: SUBMIT_TIMEOUT_MS });
        } catch (error) {
          if (!(error instanceof LiveProviderError)) {
            request.log.error({ error }, "Essayage vidéo : erreur imprévue");
            await fail("internal", true);
            return reply.code(500).send(INTERNAL_ERROR);
          }
          if (error.kind === "unauthorized") request.log.error({ code: error.kind }, "Essayage vidéo : clé du fournisseur refusée");
          await fail(error.kind, error.billed);
          if (error.kind === "invalid_input") return reply.code(422).send(VIDEO_UNREADABLE);
          const { status, body } = PROVIDER_FAILURES[error.kind];
          return reply.code(status).send(body);
        }
        try {
          // Sans ce numéro rangé, la vidéo serait perdue : une seconde tentative, puis échec.
          await saveProviderJob(db, event.id, userId, job).catch(() => saveProviderJob(db, event.id, userId, job));
        } catch (error) {
          request.log.error({ error }, "Essayage vidéo : numéro non enregistré");
          await fail("internal", true);
          return reply.code(500).send(INTERNAL_ERROR);
        }
        request.log.info({ secondes: seconds, cout_usd: roundCost(price) }, "Essayage vidéo envoyé");
        const response: TryonVideoStartResponse = { eventId: event.id };
        return reply.header("Cache-Control", "no-store").code(202).send(response);
      } catch (error) {
        request.log.error({ error }, "Essayage vidéo : préparation impossible");
        return reply.code(500).send(INTERNAL_ERROR);
      } finally {
        // Le clip et l'image de la pièce : effacés de la mémoire dès l'envoi fini.
        clip?.fill(0);
        garment?.fill(0);
        release();
      }
    }
  );

  /** L'essai `mode` de CE membre désigné par l'adresse ; répond et rend null sinon. */
  async function ownEvent(request: FastifyRequest, reply: FastifyReply, mode: "video" | "direct"): Promise<TryonEventRow | null> {
    reply.header("Cache-Control", "no-store");
    const params = EVENT_PARAMS.safeParse(request.params);
    try {
      const event = params.success ? await readTryonEvent(db, params.data.eventId, request.user!.id, mode) : null;
      if (event) return event;
      reply.code(404).send(ESSAYAGE_NOT_FOUND);
    } catch (error) {
      request.log.error({ error }, "Essayage : essai illisible");
      reply.code(500).send(INTERNAL_ERROR);
    }
    return null;
  }

  // ---- Vidéo : où en est-elle ? ----
  fastify.get(
    "/api/tryon/video/:eventId",
    { preHandler: [fastify.requireAuth, fastify.rateLimit("tryonFollow")], config: { rateLimitName: "tryonFollow" } },
    async (request, reply) => {
      const ctx = await prepared();
      if (!ctx) return reply.code(503).send(FEATURE_DISABLED);
      const event = await ownEvent(request, reply, "video");
      if (!event) return reply;
      const outcome = await settleVideo(ctx, request.log, event);
      const response: TryonVideoJobResponse =
        outcome.state === "failed"
          ? { status: "failed", error: VIDEO_FAILED.error as "tryon_video_failed", message: localizeMessage(VIDEO_FAILED.message, 503, requestLocale(request)) }
          : { status: outcome.state };
      return reply.send(response);
    }
  );

  // ---- Vidéo : la recevoir, relayée au fil de l'eau, jamais rangée ----
  fastify.get(
    "/api/tryon/video/:eventId/content",
    { preHandler: [fastify.requireAuth, fastify.rateLimit("tryonVideoContent")], config: { rateLimitName: "tryonVideoContent" } },
    async (request, reply) => {
      const ctx = await prepared();
      if (!ctx) return reply.code(503).send(FEATURE_DISABLED);
      const event = await ownEvent(request, reply, "video");
      if (!event) return reply;
      if (event.status === "pending") return reply.code(409).send(IN_PROGRESS);
      if (event.status === "failed" || event.provider_job === null) return reply.code(404).send(ESSAYAGE_NOT_FOUND);
      const userId = event.user_id;
      try {
        const { stream, length } = await ctx.provider.videoContent(event.provider_job);
        if (length !== null && length > RESULT_MAX_BYTES) {
          stream.destroy();
          return reply.code(503).send(PROVIDER_UNAVAILABLE);
        }
        if (length !== null) reply.header("Content-Length", length);
        const relay = pipeline(stream, new ByteLimit(), (error) => {
          // Lecture coupée par le membre comprise : rien à réparer, la vidéo se redemande.
          if (error) request.log.warn({ code: "relay_cut" }, "Essayage vidéo : relais interrompu");
        });
        // Notée reçue dès qu'elle part : elle reste décomptée, même perdue ensuite chez le fournisseur.
        await markVideoDelivered(db, event.id, userId, now()).catch((error: unknown) => request.log.warn({ error }, "Essayage vidéo : réception non notée"));
        return reply.type("video/mp4").send(relay);
      } catch (error) {
        const kind = error instanceof LiveProviderError ? error.kind : "internal";
        request.log.warn({ code: kind }, "Essayage vidéo : vidéo non relayée");
        if (kind !== "not_found") return reply.code(503).send(PROVIDER_UNAVAILABLE);
        // Effacée chez le fournisseur avant que le membre l'ait reçue : elle n'est plus décomptée.
        const uncounted = await uncountLostVideo(db, event.id, userId).catch((uncountError: unknown) => {
          request.log.error({ error: uncountError }, "Essayage vidéo : décompte non annulé");
          return false;
        });
        return reply.code(404).send(uncounted ? VIDEO_FAILED : ESSAYAGE_NOT_FOUND);
      }
    }
  );

  // ---- Direct : le commencer ----
  fastify.post(
    "/api/tryon/live",
    {
      preHandler: [fastify.requireAuth, fastify.requireActiveAccount, countryOpen, fastify.rateLimit("tryonLiveUser"), fastify.rateLimit("tryonLiveUserDaily"), fastify.rateLimitCheck("tryonLiveGlobal")],
      config: { rateLimitName: "tryonLiveUser" },
    },
    async (request, reply) => {
      reply.header("Cache-Control", "no-store");
      const ctx = await active("live");
      if (!ctx) return reply.code(503).send(FEATURE_DISABLED);
      const userId = request.user!.id;
      try {
        const problem = await accessProblem(userId, "live");
        if (problem) return reply.code(problem.status).send(problem.body);
        const body = LIVE_START_BODY.safeParse(request.body);
        if (!body.success) return reply.code(400).send(INVALID_REQUEST);
        if (body.data.attestSelf !== true) return reply.code(400).send(LIVE_ATTEST_REQUIRED);
        const piece = await pieceFor(userId, body.data.itemId, ctx.config);
        if ("status" in piece) return reply.code(piece.status).send(piece.body);
        // Avant la réservation : la minute du jeton ne sert qu'à se connecter.
        const garmentImage = await garmentForPhone(piece.urls);
        if (garmentImage === null) return reply.code(422).send(GARMENT_UNREADABLE);

        const reservation = await reserve(ctx, userId, body.data.itemId, "direct", ctx.live.sessionMaxSeconds);
        if (reservation.status !== "reserved") return await refuseReservation(request, reply, reservation.status, ctx);
        fastify.countRateLimitHit(request, "tryonLiveGlobal");
        const maxSeconds = reservation.grantedSeconds!;
        let token: LiveToken;
        try {
          token = await ctx.provider.createToken(maxSeconds);
        } catch (error) {
          const kind = error instanceof LiveProviderError ? error.kind : null;
          if (kind === null) request.log.error({ error }, "Essayage en direct : erreur imprévue");
          else if (kind === "unauthorized") request.log.error({ code: kind }, "Essayage en direct : clé du fournisseur refusée");
          else request.log.warn({ code: kind }, "Essayage en direct : jeton refusé");
          // Aucun jeton n'est parti : ni décompte, ni dépense.
          await finishLiveTry(ctx, request.log, { id: reservation.eventId, userId, seconds: null, startedAt: null }, "token_failed", 0).catch((releaseError: unknown) =>
            request.log.error({ error: releaseError }, "Essayage en direct : annulation non enregistrée")
          );
          const failure = kind === null ? { status: 500, body: INTERNAL_ERROR } : { status: 503, body: kind === "rate_limited" ? BUSY : PROVIDER_UNAVAILABLE };
          return reply.code(failure.status).send(failure.body);
        }
        request.log.info({ secondes: maxSeconds }, "Essayage en direct accordé");
        const response: TryonLiveStartResponse = { eventId: reservation.eventId, token: token.token, expiresAt: token.expiresAt, maxSeconds, garmentImage, prompt: garmentPrompt(piece.name) };
        return reply.send(response);
      } catch (error) {
        request.log.error({ error }, "Essayage en direct : préparation impossible");
        return reply.code(500).send(INTERNAL_ERROR);
      }
    }
  );

  // ---- Direct : signe de vie (le premier lance le compteur) ----
  fastify.post(
    "/api/tryon/live/:eventId/beat",
    { preHandler: [fastify.requireAuth, fastify.rateLimit("tryonFollow")], config: { rateLimitName: "tryonFollow" } },
    async (request, reply) => {
      const ctx = await prepared();
      if (!ctx) return reply.code(503).send(FEATURE_DISABLED);
      const event = await ownEvent(request, reply, "direct");
      if (!event) return reply;
      try {
        const beat = await beatLive(db, event.id, event.user_id);
        if (!beat) return reply.code(409).send(LIVE_ENDED);
        const response: TryonLiveBeatResponse = beat;
        return reply.send(response);
      } catch (error) {
        request.log.error({ error }, "Essayage en direct : signe de vie non enregistré");
        return reply.code(500).send(INTERNAL_ERROR);
      }
    }
  );

  // ---- Direct : l'arrêter (sans effet s'il l'est déjà) ----
  fastify.post(
    "/api/tryon/live/:eventId/end",
    { preHandler: [fastify.requireAuth, fastify.rateLimit("tryonFollow")], config: { rateLimitName: "tryonFollow" } },
    async (request, reply) => {
      const ctx = await prepared();
      if (!ctx) return reply.code(503).send(FEATURE_DISABLED);
      const event = await ownEvent(request, reply, "direct");
      if (!event) return reply;
      const userId = event.user_id;
      let seconds: number;
      try {
        // La base compte elle-même les secondes, et la dépense qui va avec.
        const finished = await finishLiveTry(ctx, request.log, { id: event.id, userId, seconds: null, startedAt: null }, null, 0);
        const known = finished.status === "not_found" ? await readTryonEvent(db, event.id, userId, "direct") : finished;
        seconds = known?.seconds ?? 0;
        if (finished.status !== "not_found") request.log.info({ secondes: seconds, decompte: finished.counted }, "Essayage en direct terminé");
      } catch (error) {
        request.log.error({ error }, "Essayage en direct : fin non enregistrée");
        return reply.code(500).send(INTERNAL_ERROR);
      }
      const left = await readFormulaRemaining(db, userId, quotaSettings().subscriptionsEnabled).catch(() => null);
      const response: TryonLiveEndResponse = { seconds, remainingSeconds: left?.live.left ?? null };
      return reply.send(response);
    }
  );

  // ---- Direct : changer de pièce, sans rien décompter de plus ----
  fastify.post(
    "/api/tryon/live/:eventId/piece",
    { preHandler: [fastify.requireAuth, fastify.requireActiveAccount, countryOpen, fastify.rateLimit("tryonLivePiece")], config: { rateLimitName: "tryonLivePiece" } },
    async (request, reply) => {
      const ctx = await active("live");
      if (!ctx) return reply.code(503).send(FEATURE_DISABLED);
      const event = await ownEvent(request, reply, "direct");
      if (!event) return reply;
      if (event.status !== "pending") return reply.code(409).send(LIVE_ENDED);
      const body = LIVE_PIECE_BODY.safeParse(request.body);
      if (!body.success) return reply.code(400).send(INVALID_REQUEST);
      const userId = event.user_id;
      try {
        const problem = await accessProblem(userId, "live");
        if (problem) return reply.code(problem.status).send(problem.body);
        const piece = await pieceFor(userId, body.data.itemId, ctx.config);
        if ("status" in piece) return reply.code(piece.status).send(piece.body);
        const garmentImage = await garmentForPhone(piece.urls);
        if (garmentImage === null) return reply.code(422).send(GARMENT_UNREADABLE);
        if (!(await moveLivePiece(db, event.id, userId, body.data.itemId))) return reply.code(409).send(LIVE_ENDED);
        const response: TryonLivePieceResponse = { garmentImage, prompt: garmentPrompt(piece.name) };
        return reply.send(response);
      } catch (error) {
        request.log.error({ error }, "Essayage en direct : changement de pièce impossible");
        return reply.code(500).send(INTERNAL_ERROR);
      }
    }
  );
}
