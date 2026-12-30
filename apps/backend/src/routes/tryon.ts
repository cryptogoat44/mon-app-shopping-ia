// Essayage virtuel photo (lot « essayage virtuel », migration 0042), ÉTEINT
// par défaut : le membre envoie une photo de lui, choisit une pièce trouvée
// par l'app, et reçoit une image où il la porte (fournisseur FASHN, modèle
// tryon-v1.6, ou le faux fournisseur en développement).
// Interrupteur double (lib/tryon/switch.ts) : TRYON_ENABLED et le drapeau
// feature_flags.tryon. Éteint, GET /api/tryon/status répond { enabled: false }
// et toutes les autres routes 503 « feature_disabled », sauf la lecture et le
// retrait du consentement, toujours possibles (décision 2 du plan : le droit
// de retrait prime).
// Déroulé d'un essai, dans l'ordre de la mission (§ 5.5) : accès (âge,
// consentement, « cette photo est la mienne »), pièce retrouvée dans la base
// (jamais une adresse venue de l'app), réservation atomique dans la base
// (quota, un essai à la fois, budget), solde de crédits, photo ré-encodée en
// mémoire, appel au fournisseur, bandeau « Image générée par IA », décompte.
// Une pièce qui ne se porte pas sur le corps (chaussure, sac, bijou…) est
// refusée avant la réservation : ni essai du mois, ni budget, ni fournisseur.
// Dès la réservation, un seul délai pour tout l'appel au fournisseur (solde,
// premier envoi, téléchargement de la pièce, second envoi) : 100 s, sous les
// 120 s du site et loin des 3 minutes après lesquelles la base libère un
// essai resté en cours.
// Un échec n'est jamais décompté du quota du membre ; les crédits que le
// fournisseur a pu facturer malgré l'échec comptent dans la dépense du mois.
// La photo et l'image produite ne quittent jamais la mémoire : ni base, ni
// stockage, ni disque, ni journal, ni Sentry ; leurs octets sont effacés dès
// la réponse. Seule l'empreinte de l'image produite est notée (0064,
// lib/tryon/ownResult.ts) : elle permet au membre de l'envoyer ensuite à un
// ami (« Avis », routes/conversations.ts), et à rien d'autre d'entrer par là.
// Quotas par membre (lot quotas) : un compte gratuit a ses essais du mois
// (TRYON_FREE_PER_MONTH, 5), puis ses essais offerts ; un abonné n'a pas de
// limite du mois (lib/memberQuotas.ts), mais garde les limites horaires et
// quotidiennes, le budget du mois du service et un essai à la fois.
// Avec la migration 0063 (30 décembre 2026), ces quotas laissent la place à
// ceux de la formule du membre, sur son mois glissant (lib/tryon/
// photoLedger.ts) ; les maillots et la lingerie sont refusés avant toute
// réservation (lib/tryon/intimateWear.ts), et TRYON_MINIMUM_AGE=15 ne demande
// plus la date de naissance (sauf à un membre déjà refusé). Sans elle, rien de tout cela : exactement comme avant.
// Vidéo et direct : routes/tryonLive.ts ; ici, seulement leur état dans le
// statut et leurs consentements, un par mode (« video », « live »).
import type { FastifyBaseLogger, FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type {
  TryonAgeGateResponse,
  TryonConsentReadResponse,
  TryonConsentResponse,
  TryonReportReason,
  TryonRunResponse,
  TryonStatus,
} from "@monapp/shared-types";
import { z } from "zod";
import { env } from "../env.js";
import { formulasReady } from "../lib/formulas/formula.js";
import { ImageSourceError } from "../lib/imageProcessing.js";
import { ImageQueueFullError } from "../lib/imageSafety.js";
import { requestLocale, type Locale } from "../lib/locale.js";
import { isSubscriber, quotaSettings } from "../lib/memberQuotas.js";
import { isFileTooLargeError, isTooManyPartsError } from "../lib/multipartErrors.js";
import { findOwnMatchWithLinks } from "../lib/ownMatches.js";
import { downloadPublicImage } from "../lib/publicImage.js";
import { ageStatusFor } from "../lib/tryon/ageGate.js";
import { notifyTryonAlert, type TryonAlertKind } from "../lib/tryon/alerts.js";
import { addAiBand } from "../lib/tryon/band.js";
import { dayIn, dayKeyAt, monthKeyAt } from "../lib/tryon/calendar.js";
import { isProductionServer, logTryonConfigState, readTryonConfig, TRYON_CONSENT_NAMES_PICTURE_CHECK, TRYON_CONSENT_VERSION, type TryonConfig, type TryonConfigState } from "../lib/tryon/config.js";
import { ACCESS_REFUSALS, accessRefusal, ageGateOf, consentStateOf, hasStandingConsent, type TryonAccessRefusal } from "../lib/tryon/consent.js";
import { tryonGarmentUrls } from "../lib/tryon/eligibility.js";
import type { TryonFailureCode } from "../lib/tryon/failures.js";
import { featureFlagReader } from "../lib/tryon/featureFlag.js";
import { jpegDataUri, prepareGarmentImage, prepareTryonPhoto, TRYON_PHOTO_MAX_BYTES } from "../lib/tryon/images.js";
import { isIntimatePiece } from "../lib/tryon/intimateWear.js";
import { readLiveConfig, TRYON_LIVE_CONSENT_VERSION, type LiveConfigState } from "../lib/tryon/liveConfig.js";
import { LIVE_FEATURES, profileFor, type LiveFeature } from "../lib/tryon/liveConsent.js";
import { formulaLedger, monthlyLedger, type PhotoCompletion, type PhotoLedger, type PhotoReservation } from "../lib/tryon/photoLedger.js";
import { PICTURE_CHECK_TIMEOUT_MS, readPictureCheck, type PictureCheckState } from "../lib/tryon/pictureCheck.js";
import { releaseProviderJobs, rememberProviderJob } from "../lib/tryon/providerJobs.js";
import { TryonProviderError, type TryOnProvider, type TryonRunOutput } from "../lib/tryon/provider.js";
import { createTryonProvider } from "../lib/tryon/providers/index.js";
import { eraseOwnImages, hasOwnImages } from "../lib/tryon/ownImages.js";
import { rememberOwnResult } from "../lib/tryon/ownResult.js";
import { publishingReady } from "../lib/tryon/posts.js";
import { sharesReady, sharesSchemaState } from "../lib/tryon/shares.js";
import {
  accessRefusalBody,
  AGE_ALREADY_SET,
  ATTEST_REQUIRED,
  BIRTH_DATE_INVALID,
  BUDGET_REACHED,
  BUSY,
  FEATURE_DISABLED,
  FILE_TOO_LARGE,
  IMAGE_UNREADABLE,
  IN_PROGRESS,
  INTERNAL_ERROR,
  INVALID_REPORT,
  INVALID_REQUEST,
  ITEM_INTIMATE,
  ITEM_NOT_ELIGIBLE,
  ITEM_NOT_FOUND,
  ITEM_NOT_WEARABLE,
  PHOTO_INVALID,
  PROVIDER_FAILURES,
  PROVIDER_UNAVAILABLE,
  QUOTA_EXHAUSTED,
  SERVER_BUSY,
  type TryonErrorBody,
} from "../lib/tryon/replies.js";
import { acceptConsent, hasTriedItem, insertReport, readConsentGiven, readTryonProfile, recordAgeStatus, recordAlertOnce, withdrawConsent } from "../lib/tryon/store.js";
import { acceptConsentV2, acceptLiveConsent, readFormulaRemaining, readLiveProfile, recordAgeAtFifteen, withdrawLiveConsent } from "../lib/tryon/storeV2.js";
import { tryonClosedFor, videoAndMirrorClosedFor } from "../lib/memberCountry.js";
import { tryonCountryGuard } from "../lib/tryon/country.js";
import { activeTryonConfig } from "../lib/tryon/switch.js";
import { isWornPiece } from "../lib/tryon/wornPiece.js";

/** Délai commun d'un essai, de sa réservation à la fin de l'appel au
 * fournisseur : solde de crédits, premier envoi, téléchargement de la pièce
 * et second envoi s'il le faut, tout compris. Bien sous les 120 s après
 * lesquelles le site abandonne (envoi de la photo, bandeau et décompte en
 * plus), et loin des 3 minutes après lesquelles la base libère un essai
 * resté en cours (tryon_reserve) : un essai libéré ne peut plus aboutir. */
export const TRYON_TRY_DEADLINE_MS = 100_000;
/** En deçà, le repli sur les octets de la pièce n'est pas tenté (essai
 * échoué « timeout », jamais décompté) : il faut le temps d'un téléchargement
 * (10 s au plus, lib/publicImage.ts) et d'un second essai. */
export const TRYON_FALLBACK_MIN_MS = 25_000;

/** Abonné (lot quotas) : aucune limite du mois. La base (0042) compte les
 * essais gratuits du mois jusqu'à ce nombre, jamais atteint : ses essais
 * sont notés « gratuits », et ses essais offerts restent intacts. */
export const UNLIMITED_TRIES_PER_MONTH = 1_000_000;

/** Les réglages de l'essayage pour ce membre : un abonné n'a pas de limite
 * du mois (monthlyLimit null) ; un compte gratuit a TRYON_FREE_PER_MONTH. */
export function tryonQuotaFor(config: TryonConfig, subscriber: boolean): { config: TryonConfig; monthlyLimit: number | null } {
  return subscriber ? { config: { ...config, freePerMonth: UNLIMITED_TRIES_PER_MONTH }, monthlyLimit: null } : { config, monthlyLimit: config.freePerMonth };
}

/** Motifs d'un signalement (contrat partagé, types seulement côté app). */
export const TRYON_REPORT_REASONS = ["inappropriate", "wrong_piece", "poor_quality", "other"] as const satisfies readonly TryonReportReason[];
// Vérifié à la compilation : chaque motif du contrat est dans la liste.
type MustBeTrue<T extends true> = T;
export type TryonReportReasonsComplete = MustBeTrue<Exclude<TryonReportReason, (typeof TRYON_REPORT_REASONS)[number]> extends never ? true : false>;
/** Précision d'un signalement : 500 caractères au plus. */
export const TRYON_REPORT_COMMENT_MAX_LENGTH = 500;

const AGE_GATE_BODY = z.object({ birthDate: z.string().max(10) }).strict();
// « video », « live » : les consentements propres à la vidéo et au direct (migration 0063).
const CONSENT_MODE = z.enum(["photo", ...LIVE_FEATURES]);
const CONSENT_BODY = z.object({ version: z.string().min(1).max(40), mode: CONSENT_MODE.default("photo") }).strict();
const REPORT_BODY = z
  .object({
    itemId: z.guid(),
    reason: z.enum(TRYON_REPORT_REASONS),
    comment: z.string().max(TRYON_REPORT_COMMENT_MAX_LENGTH).optional(),
  })
  .strict();
const ITEM_ID = z.guid();
/** Formulaire d'un essai : la photo (un fichier) et deux champs courts. */
const UPLOAD_LIMITS = { files: 1, fileSize: TRYON_PHOTO_MAX_BYTES, fields: 2, fieldSize: 256, parts: 3 } as const;

/** Un essai réservé qui n'aboutit pas : son code (gardé dans la base) et la réponse au membre. */
class TryonStepFailure extends Error {
  constructor(
    readonly code: TryonFailureCode,
    readonly status: number,
    readonly body: TryonErrorBody
  ) {
    super(`tryon_${code}`);
    this.name = "TryonStepFailure";
  }
}

/** Ni l'adresse de la pièce, ni ses octets n'ont pu servir. */
class GarmentUnavailableError extends Error {
  constructor() {
    super("tryon_garment_unavailable");
    this.name = "GarmentUnavailableError";
  }
}

interface TryonUpload {
  photo: Buffer;
  itemId: string | null;
  attestSelf: string | null;
}

/** Lit le formulaire d'un essai, en mémoire : la photo (champ « photo »),
 * « itemId » et « attestSelf ». Tout autre champ rend l'envoi invalide. */
async function readTryonUpload(request: FastifyRequest): Promise<TryonUpload | "too_large" | "invalid"> {
  let photo: Buffer | null = null;
  let itemId: string | null = null;
  let attestSelf: string | null = null;
  let unexpected = false;
  try {
    for await (const part of request.parts({ limits: UPLOAD_LIMITS })) {
      if (part.type === "file" && part.fieldname === "photo" && photo === null) photo = await part.toBuffer();
      else if (part.type === "field" && part.fieldname === "itemId") itemId = String(part.value);
      else if (part.type === "field" && part.fieldname === "attestSelf") attestSelf = String(part.value);
      else {
        unexpected = true;
        if (part.type === "file") (await part.toBuffer()).fill(0);
      }
    }
  } catch (error) {
    photo?.fill(0);
    if (isFileTooLargeError(error)) return "too_large";
    if (isTooManyPartsError(error)) return "invalid";
    throw error;
  }
  if (unexpected || photo === null || photo.length === 0) {
    photo?.fill(0);
    return "invalid";
  }
  return { photo, itemId, attestSelf };
}

export interface TryonRoutesOptions {
  /** Réglages déjà vérifiés (tests) ; sinon lus de src/env.ts au démarrage. */
  configState?: TryonConfigState;
  /** Fournisseur (tests : le faux, réglé) ; sinon celui de TRYON_PROVIDER. */
  provider?: TryOnProvider;
  /** Réglages de la vidéo et du direct (tests) ; sinon lus de src/env.ts. */
  liveState?: LiveConfigState;
  /** Contrôle des images (tests) ; sinon lu de src/env.ts. */
  pictureCheck?: PictureCheckState;
  /** Âge minimum (tests) ; sinon TRYON_MINIMUM_AGE. */
  minimumAge?: 15 | 18;
  /** Horloge (tests). */
  now?: () => Date;
}

export default async function tryonRoutes(fastify: FastifyInstance, options: TryonRoutesOptions) {
  // Réglages lus et vérifiés une seule fois, au démarrage (jamais la clé quand l'essayage est coupé).
  const production = isProductionServer(process.env.NODE_ENV, env.SENTRY_ENVIRONMENT);
  const configState = options.configState ?? readTryonConfig(env, production);
  logTryonConfigState(configState, fastify.log);
  const provider = configState.state === "ready" ? (options.provider ?? createTryonProvider(configState.config)) : null;
  const flag = featureFlagReader(fastify, "tryon");
  // Réglages invalides : signalés au journal par routes/tryonLive.ts, une seule fois.
  const liveState = options.liveState ?? readLiveConfig(env, production);
  const minimumAge = options.minimumAge ?? env.TRYON_MINIMUM_AGE;
  const now = options.now ?? (() => new Date());
  const db = fastify.supabaseAdmin;

  const pictureCheck = options.pictureCheck ?? readPictureCheck(env, TRYON_CONSENT_NAMES_PICTURE_CHECK, fastify.log);

  /** Les réglages si les deux interrupteurs sont allumés, sinon null. Le
   * contrôle des images demandé sans tout ce qu'il lui faut : fermé aussi. */
  const active = async () => (pictureCheck.state === "incomplete" ? null : activeTryonConfig(configState, flag));
  const countryOpen = tryonCountryGuard(fastify);

  /** Faut-il être majeur ? Toujours sans 0063 : les fonctions de 0042 l'exigent. */
  const adultsOnly = (formulas: boolean) => !formulas || minimumAge === 18;
  /** À 15 ans, un refus noté ne vaut que selon l'âge demandé ce jour-là. */
  const profileOf = (userId: string, formulas: boolean) => readTryonProfile(db, userId, !adultsOnly(formulas));

  /** Le compte des essais de ce membre : sa formule avec 0063 ; sinon le mois
   * civil, selon qu'il est abonné (lecture impossible : compte gratuit). */
  async function ledgerFor(log: FastifyBaseLogger, userId: string, config: TryonConfig, formulas: boolean): Promise<PhotoLedger> {
    if (formulas) return formulaLedger(db, userId, config, { subscriptions: quotaSettings().subscriptionsEnabled, requireAdult: adultsOnly(formulas) }, now);
    const quota = tryonQuotaFor(config, await isSubscriber(fastify, log, userId, now()));
    return monthlyLedger(db, userId, quota.config, quota.monthlyLimit, now);
  }

  /** Vidéo et direct dans le statut : seulement ceux qui sont allumés, là où ils sont ouverts. */
  async function liveStatus(request: FastifyRequest, userId: string): Promise<Pick<Extract<TryonStatus, { enabled: true }>, "video" | "live">> {
    if (liveState.state !== "ready" || (await videoAndMirrorClosedFor(fastify, request, userId))) return {};
    const [profile, left] = await Promise.all([readLiveProfile(db, userId), readFormulaRemaining(db, userId, quotaSettings().subscriptionsEnabled)]);
    // Majeurs seulement : si la photo ouvre à 15 ans, l'âge n'est plus demandé, et seul un membre connu majeur les voit.
    if (minimumAge !== 18 && ageGateOf(profile) !== "adult") return {};
    const shown = (feature: LiveFeature, quota: { limit: number; left: number }) => ({
      available: quota.limit > 0,
      limit: quota.limit,
      remaining: quota.left,
      consent: consentStateOf(profileFor(profile, feature), TRYON_LIVE_CONSENT_VERSION),
    });
    return { ...(liveState.config.video ? { video: shown("video", left.videos) } : {}), ...(liveState.config.live ? { live: shown("live", left.live) } : {}) };
  }

  /** Une alerte nouvelle (une seule par période) part au point d'accroche. */
  async function raiseAlert(log: FastifyBaseLogger, kind: TryonAlertKind, period: string, details: Record<string, string | number>): Promise<void> {
    try {
      if (await recordAlertOnce(db, kind, period, details)) notifyTryonAlert(log, kind, { periode: period, ...details });
    } catch (error) {
      log.error({ error }, "Essayage : alerte non enregistrée");
    }
  }

  /** Le solde de crédits du fournisseur doit couvrir le minimum réglé. */
  async function ensureProviderCredits(log: FastifyBaseLogger, config: TryonConfig, tryOn: TryOnProvider): Promise<void> {
    let balance: number;
    try {
      balance = await tryOn.getCreditBalance();
    } catch (error) {
      log.warn({ error }, "Essayage : solde de crédits illisible");
      throw new TryonStepFailure("balance_unreadable", 503, PROVIDER_UNAVAILABLE);
    }
    if (balance >= config.minProviderCredits) return;
    await raiseAlert(log, "low_credits", dayKeyAt(now(), config.timeZone), { solde: balance, minimum: config.minProviderCredits });
    throw new TryonStepFailure("low_credits", 503, PROVIDER_UNAVAILABLE);
  }

  /** La photo du membre, vérifiée et ré-encodée en mémoire. */
  async function preparePhoto(raw: Buffer): Promise<Buffer> {
    try {
      return await prepareTryonPhoto(raw);
    } catch (error) {
      if (error instanceof ImageQueueFullError) throw new TryonStepFailure("server_busy", 503, SERVER_BUSY);
      if (error instanceof ImageSourceError) throw new TryonStepFailure("photo_invalid", 415, PHOTO_INVALID);
      throw error;
    }
  }

  /** L'image de la pièce téléchargée par le serveur (https, adresses publiques
   * seulement, 10 s, 8 Mo : lib/publicImage.ts), puis ré-encodée en mémoire :
   * la première adresse qui marche. Plus le temps d'un téléchargement et d'un
   * second essai : abandon, « timeout » (jamais décompté). */
  async function downloadGarment(urls: readonly string[], timeLeft: () => number): Promise<Buffer> {
    for (const url of urls) {
      if (timeLeft() < TRYON_FALLBACK_MIN_MS) throw new TryonStepFailure("timeout", PROVIDER_FAILURES.timeout.status, PROVIDER_FAILURES.timeout.body);
      let raw: Buffer | null = null;
      try {
        raw = await downloadPublicImage(url);
        return await prepareGarmentImage(raw);
      } catch (error) {
        if (error instanceof ImageQueueFullError) throw error;
      } finally {
        raw?.fill(0);
      }
    }
    throw new GarmentUnavailableError();
  }

  /** L'essai chez le fournisseur : l'image de la pièce par son adresse ; s'il
   * n'a pas pu la charger (ImageLoadError, essai non facturé), ses octets.
   * Chaque envoi n'a que le temps qui reste à l'essai (`timeLeft`), jamais un
   * délai neuf. */
  async function runWithGarmentFallback(
    tryOn: TryOnProvider,
    personImage: Buffer,
    garmentUrls: readonly string[],
    locale: Locale,
    timeLeft: () => number,
    onAccepted: (job: string) => void
  ): Promise<{ output: TryonRunOutput; garment: "url" | "data" }> {
    try {
      return { output: await tryOn.run({ personImage, garmentImage: { kind: "url", url: garmentUrls[0]! }, locale, timeLeftMs: timeLeft(), onAccepted }), garment: "url" };
    } catch (error) {
      if (!(error instanceof TryonProviderError) || error.kind !== "image_load") throw error;
    }
    const garment = await downloadGarment(garmentUrls, timeLeft);
    try {
      return { output: await tryOn.run({ personImage, garmentImage: { kind: "data", jpeg: garment }, locale, timeLeftMs: timeLeft(), onAccepted }), garment: "data" };
    } finally {
      garment.fill(0);
    }
  }

  /** Contrôle d'une image (lib/tryon/pictureCheck.ts), s'il est allumé : tout ce qui n'est pas un oui net arrête l'essai. */
  async function checkPicture(log: FastifyBaseLogger, step: "photo" | "result", jpeg: Buffer): Promise<void> {
    if (pictureCheck.state !== "ready") return;
    const verdict = await pictureCheck.check(jpeg);
    if (verdict === "ok") return;
    log.warn({ step, verdict }, "Essayage : image arrêtée par le contrôle");
    const kind = verdict === "refused" ? "moderation_blocked" : "unavailable";
    throw new TryonStepFailure(kind, PROVIDER_FAILURES[kind].status, PROVIDER_FAILURES[kind].body);
  }

  /** L'image produite, avec son bandeau « Image générée par IA » et sa métadonnée IPTC. */
  async function bandResult(image: Buffer, locale: Locale): Promise<Buffer> {
    try {
      return await addAiBand(image, locale);
    } catch (error) {
      if (error instanceof ImageQueueFullError) throw new TryonStepFailure("server_busy", 503, SERVER_BUSY);
      if (error instanceof ImageSourceError) throw new TryonStepFailure("result_unreadable", 503, PROVIDER_UNAVAILABLE);
      throw error;
    }
  }

  /** Le décompte d'un essai réussi (une seconde fois si la base n'a pas répondu). */
  async function recordSuccess(
    log: FastifyBaseLogger,
    ledger: PhotoLedger,
    reservation: Extract<PhotoReservation, { status: "reserved" }>,
    creditsUsed: number,
    durationMs: number
  ): Promise<PhotoCompletion | null> {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        return await ledger.succeed(reservation, creditsUsed, durationMs);
      } catch (error) {
        log.error({ error, attempt }, "Essayage : décompte impossible");
      }
    }
    return null;
  }

  /** Le code et la réponse d'un échec, quel qu'il soit. */
  function failureOf(error: unknown): TryonStepFailure {
    if (error instanceof TryonStepFailure) return error;
    if (error instanceof TryonProviderError) {
      const { status, body } = PROVIDER_FAILURES[error.kind];
      return new TryonStepFailure(error.kind, status, body);
    }
    if (error instanceof GarmentUnavailableError) return new TryonStepFailure("garment_unavailable", 422, IMAGE_UNREADABLE);
    if (error instanceof ImageQueueFullError) return new TryonStepFailure("server_busy", 503, SERVER_BUSY);
    return new TryonStepFailure("internal", 500, INTERNAL_ERROR);
  }

  /** Réponse d'un refus de réservation par la base. */
  async function refusedReservation(request: FastifyRequest, reply: FastifyReply, status: Exclude<PhotoReservation["status"], "reserved">, config: TryonConfig) {
    switch (status) {
      case "not_allowed":
        // Consentement retiré entre-temps (ou âge remis à zéro) : à redemander.
        return reply.code(403).send(ACCESS_REFUSALS.tryon_consent_required);
      case "in_progress":
        return reply.code(409).send(IN_PROGRESS);
      case "quota_exhausted":
      // Formule réglée à 0 photo (formula_settings) : pour le membre, il n'en reste aucune.
      case "not_included":
        return reply.code(429).send(QUOTA_EXHAUSTED);
      // « unreported » ne concerne que le direct : jamais rendu pour une photo.
      case "unreported":
      case "busy":
        return reply.code(503).send(BUSY);
      case "budget_reached":
        await raiseAlert(request.log, "budget_100", monthKeyAt(now(), config.timeZone), { budget_usd: config.monthlyBudgetUsd });
        return reply.code(503).send(BUDGET_REACHED);
    }
  }

  // ---- Statut : l'app ne montre rien tant qu'il ne dit pas enabled: true ----
  fastify.get(
    "/api/tryon/status",
    { preHandler: [fastify.requireAuth, fastify.rateLimit("tryonStatus")], config: { rateLimitName: "tryonStatus" } },
    async (request, reply) => {
      reply.header("Cache-Control", "no-store");
      const off: TryonStatus = { enabled: false };
      const config = await active();
      const userId = request.user!.id;
      // Fermé dans ce pays : l'app ne montre rien, comme si tout était éteint.
      if (!config || (await tryonClosedFor(fastify, request, userId))) return reply.send(off);
      try {
        const formulas = await formulasReady(fastify);
        const ledger = await ledgerFor(request.log, userId, config, formulas);
        const [profile, remaining, live, sharing, publishing] = await Promise.all([
          profileOf(userId, formulas),
          ledger.remaining(),
          formulas ? liveStatus(request, userId) : {},
          sharesReady(fastify),
          publishingReady(fastify),
        ]);
        const status: TryonStatus = {
          enabled: true,
          ageGate: ageGateOf(profile, adultsOnly(formulas)),
          consent: consentStateOf(profile, TRYON_CONSENT_VERSION),
          remaining,
          ...(sharing ? { sharing } : {}),
          ...(publishing ? { publishing } : {}),
          ...live,
        };
        return reply.send(status);
      } catch (error) {
        // Dans le doute, éteint : l'app ne propose rien.
        request.log.error({ error }, "Essayage : statut illisible");
        return reply.send(off);
      }
    }
  );

  // ---- Porte d'âge : la date de naissance n'est ni gardée, ni journalisée ----
  fastify.post(
    "/api/tryon/age-gate",
    { preHandler: [fastify.requireAuth, fastify.requireActiveAccount, countryOpen, fastify.rateLimit("tryonAgeGate")], config: { rateLimitName: "tryonAgeGate" } },
    async (request, reply) => {
      const config = await active();
      if (!config) return reply.code(503).send(FEATURE_DISABLED);
      const userId = request.user!.id;
      const formulas = await formulasReady(fastify);
      const requireAdult = adultsOnly(formulas);
      const body = AGE_GATE_BODY.safeParse(request.body);
      const status = body.success ? ageStatusFor(body.data.birthDate, dayIn(now(), config.timeZone), requireAdult ? 18 : 15) : null;
      if (!status) return reply.code(400).send(BIRTH_DATE_INVALID);
      try {
        // À 15 ans, l'app ne montre plus cette porte, sauf à un membre refusé pour
        // moins de 18 ans. Une date reçue compte quand même : à moins de 15 ans, non.
        if (!requireAdult) {
          if (ageGateOf(await profileOf(userId, formulas), requireAdult) === "minor") return reply.code(409).send(AGE_ALREADY_SET);
          await recordAgeAtFifteen(db, userId, status, now());
        } else if (!(await recordAgeStatus(db, userId, status))) return reply.code(409).send(AGE_ALREADY_SET);
      } catch (error) {
        request.log.error({ error }, "Essayage : statut d'âge non enregistré");
        return reply.code(500).send(INTERNAL_ERROR);
      }
      const response: TryonAgeGateResponse = { ageGate: status };
      return reply.send(response);
    }
  );

  // ---- Consentement versionné : accepter ----
  fastify.post(
    "/api/tryon/consent",
    { preHandler: [fastify.requireAuth, fastify.requireActiveAccount, countryOpen, fastify.rateLimit("tryonConsent")], config: { rateLimitName: "tryonConsent" } },
    async (request, reply) => {
      const config = await active();
      if (!config) return reply.code(503).send(FEATURE_DISABLED);
      const body = CONSENT_BODY.safeParse(request.body);
      if (!body.success) return reply.code(400).send(INVALID_REQUEST);
      const userId = request.user!.id;
      const { mode, version } = body.data;
      const current = mode === "photo" ? TRYON_CONSENT_VERSION : TRYON_LIVE_CONSENT_VERSION;
      try {
        const formulas = await formulasReady(fastify);
        if (mode !== "photo" && (!formulas || liveState.state !== "ready" || !liveState.config[mode] || (await videoAndMirrorClosedFor(fastify, request, userId)))) return reply.code(503).send(FEATURE_DISABLED);
        const requireAdult = mode !== "photo" || adultsOnly(formulas);
        const age = ageGateOf(await profileOf(userId, formulas), requireAdult);
        if (age === "unknown") return reply.code(403).send(ACCESS_REFUSALS.tryon_age_required);
        if (age === "minor") return reply.code(403).send(accessRefusalBody("tryon_minor", requireAdult));
        if (version !== current) return reply.code(409).send(ACCESS_REFUSALS.tryon_consent_outdated);
        if (mode !== "photo") await acceptLiveConsent(db, userId, mode, version, now());
        else if (!requireAdult) await acceptConsentV2(db, userId, version, now());
        else await acceptConsent(db, userId, version, now());
      } catch (error) {
        request.log.error({ error }, "Essayage : consentement non enregistré");
        return reply.code(500).send(INTERNAL_ERROR);
      }
      const response: TryonConsentResponse = { consent: { required: false, version: current } };
      return reply.send(response);
    }
  );

  // ---- Consentement : le lire, toujours possible (même éteint, même suspendu) ----
  // Les Réglages du site montrent la ligne de retrait tant qu'un consentement
  // est donné, fonction allumée ou non : ni les interrupteurs, ni les réglages,
  // ni la clé du fournisseur ne comptent. Ceux de la vidéo et du direct (avec
  // 0063) ne sont ajoutés que s'il y a quelque chose à accepter (allumé) ou à
  // retirer (déjà donné).
  fastify.get(
    "/api/tryon/consent",
    { preHandler: [fastify.requireAuth, fastify.rateLimit("tryonStatus")], config: { rateLimitName: "tryonStatus" } },
    async (request, reply) => {
      reply.header("Cache-Control", "no-store");
      const userId = request.user!.id;
      const formulas = await formulasReady(fastify);
      let response: TryonConsentReadResponse;
      try {
        response = { consent: { given: await readConsentGiven(db, userId), version: TRYON_CONSENT_VERSION } };
        const profile = formulas ? await readLiveProfile(db, userId) : null;
        for (const feature of LIVE_FEATURES) {
          const accepted = hasStandingConsent(profileFor(profile, feature));
          const open = formulas && liveState.state === "ready" && liveState.config[feature];
          if (accepted || open) response[feature] = { given: accepted, version: TRYON_LIVE_CONSENT_VERSION };
        }
      } catch (error) {
        request.log.error({ error }, "Essayage : consentement illisible");
        return reply.code(500).send(INTERNAL_ERROR);
      }
      return reply.send(response);
    }
  );

  // ---- Consentement : retirer, toujours possible (même éteint, même suspendu) ----
  fastify.delete(
    "/api/tryon/consent",
    { preHandler: [fastify.requireAuth, fastify.rateLimit("tryonConsent")], config: { rateLimitName: "tryonConsent" } },
    async (request, reply) => {
      // Dans l'adresse (« ?mode=live ») ou dans le corps ; absent : la photo, comme avant.
      type Asked = { mode?: unknown } | null | undefined;
      const asked = CONSENT_MODE.safeParse((request.query as Asked)?.mode ?? (request.body as Asked)?.mode ?? "photo");
      if (!asked.success) return reply.code(400).send(INVALID_REQUEST);
      const mode = asked.data;
      try {
        if (mode === "photo") {
          await withdrawConsent(db, request.user!.id, now());
          await releaseProviderJobs(db, request.log, "fashn", request.user!.id);
        } else await withdrawLiveConsent(db, request.user!.id, mode, now());
      } catch (error) {
        request.log.error({ error }, "Essayage : retrait du consentement impossible");
        return reply.code(500).send(INTERNAL_ERROR);
      }
      const response: TryonConsentResponse = {
        consent: { required: true, version: mode === "photo" ? TRYON_CONSENT_VERSION : TRYON_LIVE_CONSENT_VERSION },
        // L'app demande alors « Effacer aussi vos images publiées ou envoyées ? » (lib/tryon/ownImages.ts).
        ...(mode === "photo" ? { imagesLeft: await hasOwnImages(fastify, request.log, request.user!.id) } : {}),
      };
      return reply.send(response);
    }
  );

  // ---- Effacer ses images publiées ou envoyées, toujours possible (même éteint, même suspendu) ----
  fastify.delete(
    "/api/tryon/images",
    { preHandler: [fastify.requireAuth, fastify.rateLimit("tryonConsent")], config: { rateLimitName: "tryonConsent" } },
    async (request, reply) => {
      const done = await eraseOwnImages(fastify, request.log, request.user!.id).catch((error: unknown) => {
        request.log.error({ error }, "Images d'essayage illisibles, rien n'est effacé");
        return false;
      });
      return done ? reply.code(204).send() : reply.code(500).send(INTERNAL_ERROR);
    }
  );

  // ---- Un essai ----
  fastify.post(
    "/api/tryon",
    {
      preHandler: [fastify.requireAuth, fastify.requireActiveAccount, countryOpen, fastify.rateLimit("tryonRunUser"), fastify.rateLimit("tryonRunUserDaily"), fastify.rateLimit("tryonRunGlobal")],
      config: { rateLimitName: "tryonRunUser" },
    },
    async (request, reply) => {
      const startedAt = Date.now();
      const config = await active();
      if (!config || !provider) return reply.code(503).send(FEATURE_DISABLED);
      const userId = request.user!.id;
      const locale = requestLocale(request);

      // 1. Accès, avant même de lire la photo : majeur, consentement en vigueur.
      let formulas: boolean;
      let refusal: TryonAccessRefusal | null;
      try {
        formulas = await formulasReady(fastify);
        refusal = accessRefusal(await profileOf(userId, formulas), TRYON_CONSENT_VERSION, adultsOnly(formulas));
      } catch (error) {
        request.log.error({ error }, "Essayage : profil illisible");
        return reply.code(500).send(INTERNAL_ERROR);
      }
      if (refusal) return reply.code(403).send(accessRefusalBody(refusal, adultsOnly(formulas)));
      if (!request.isMultipart()) return reply.code(400).send(INVALID_REQUEST);
      const upload = await readTryonUpload(request);
      if (upload === "too_large") return reply.code(413).send(FILE_TOO_LARGE);
      if (upload === "invalid") return reply.code(400).send(INVALID_REQUEST);

      const buffers: Buffer[] = [upload.photo];
      try {
        // La case « Vous êtes la personne sur cette photo… » : exigée à chaque essai.
        if (upload.attestSelf !== "true") return reply.code(400).send(ATTEST_REQUIRED);
        const itemId = ITEM_ID.safeParse(upload.itemId);
        if (!itemId.success) return reply.code(400).send(INVALID_REQUEST);

        // 2. La pièce : un résultat d'une recherche du membre, retrouvé dans la base.
        const match = await findOwnMatchWithLinks(fastify, userId, itemId.data);
        if (!match) return reply.code(404).send(ITEM_NOT_FOUND);
        const garmentUrls = tryonGarmentUrls(match, config.requireBuyLink);
        if (!garmentUrls) return reply.code(422).send(ITEM_NOT_ELIGIBLE);
        // Garde-fou : une pièce qui ne se porte pas sur le corps (chaussure, sac,
        // bijou…) est refusée ici, avant quota, budget et fournisseur (rien de
        // consommé). Dans le doute, elle passe (lib/tryon/wornPiece.ts).
        if (!isWornPiece(match.productName)) return reply.code(422).send(ITEM_NOT_WEARABLE);
        // Maillots et lingerie, à coup sûr seulement : FASHN modère le reste.
        if (formulas && isIntimatePiece(match.productName)) return reply.code(422).send(ITEM_INTIMATE);

        // 3. Réservation atomique dans la base : quota (celui de la formule ;
        // sans 0063, aucune limite du mois pour un abonné), un essai à la fois, budget.
        const ledger = await ledgerFor(request.log, userId, config, formulas);
        const reservation = await ledger.reserve(itemId.data);
        if (reservation.status !== "reserved") return await refusedReservation(request, reply, reservation.status, config);
        // Un seul délai pour tout l'appel au fournisseur, à partir d'ici.
        const deadline = now().getTime() + TRYON_TRY_DEADLINE_MS;
        // Le contrôle de l'image créée, s'il est allumé, garde son temps.
        const kept = pictureCheck.state === "ready" ? PICTURE_CHECK_TIMEOUT_MS : 0;
        const timeLeft = () => deadline - kept - now().getTime();
        // Crédits du résultat déjà payé chez le fournisseur (un échec du bandeau ensuite les a coûtés).
        let paidCredits = 0;

        try {
          // 4. Solde de crédits ; 5. photo, et son contrôle ; 6-7. pièce et
          // fournisseur ; 8. bandeau, et contrôle de l'image telle qu'elle s'affichera.
          await ensureProviderCredits(request.log, config, provider);
          const personImage = await preparePhoto(upload.photo);
          buffers.push(personImage);
          await checkPicture(request.log, "photo", personImage);
          const { output, garment } = await runWithGarmentFallback(provider, personImage, garmentUrls, locale, timeLeft, (job) => void rememberProviderJob(db, request.log, provider.name, userId, job));
          buffers.push(output.image);
          paidCredits = output.creditsUsed;
          const banded = await bandResult(output.image, locale);
          buffers.push(banded);
          await checkPicture(request.log, "result", banded);

          const durationMs = Date.now() - startedAt;
          const completion = await recordSuccess(request.log, ledger, reservation, output.creditsUsed, durationMs);
          if (completion) {
            for (const kind of completion.newAlerts) {
              notifyTryonAlert(request.log, kind, { periode: monthKeyAt(now(), config.timeZone), budget_usd: config.monthlyBudgetUsd });
            }
          } else {
            // L'image est remise quand même : le membre n'a pas à payer une panne de la base.
            request.log.error({ completed: false }, "Essayage réussi, décompte non confirmé par la base");
          }
          // « Avis » (0064) : l'empreinte de l'image rendue, pour pouvoir l'envoyer à un ami.
          if ((await sharesSchemaState(fastify)) === "ready") await rememberOwnResult(db, request.log, reservation.eventId, userId, banded);
          request.log.info(
            { durationMs, creditsUsed: output.creditsUsed, quotaSource: completion?.quotaSource ?? null, garment },
            "Essayage réussi"
          );
          const response: TryonRunResponse = {
            image: jpegDataUri(banded),
            remaining: completion?.remaining ?? reservation.estimate,
          };
          return reply.header("Cache-Control", "no-store").send(response);
        } catch (error) {
          // 9. Échec : un code court dans la base, rien de décompté du quota, un message clair.
          const failure = failureOf(error);
          // Crédits que le fournisseur a pu facturer malgré l'échec (essai accepté, puis délai
          // dépassé, résultat illisible ou bandeau impossible) : dans la dépense du mois seulement.
          const creditsBilled = error instanceof TryonProviderError ? error.creditsBilled : paidCredits;
          if (failure.code === "internal") request.log.error({ error }, "Essayage : erreur imprévue");
          if (failure.code === "out_of_credits") await raiseAlert(request.log, "low_credits", dayKeyAt(now(), config.timeZone), { solde: 0, minimum: config.minProviderCredits });
          if (failure.code === "unauthorized") request.log.error({ code: failure.code }, "Essayage : clé du fournisseur refusée");
          try {
            for (const kind of await ledger.fail(reservation.eventId, failure.code, Date.now() - startedAt, creditsBilled)) {
              notifyTryonAlert(request.log, kind, { periode: monthKeyAt(now(), config.timeZone), budget_usd: config.monthlyBudgetUsd });
            }
          } catch (failError) {
            request.log.error({ error: failError }, "Essayage : échec non enregistré");
          }
          request.log.warn({ code: failure.code, status: error instanceof TryonProviderError ? error.status : undefined, creditsBilled }, "Essayage échoué");
          return reply.code(failure.status).send(failure.body);
        }
      } catch (error) {
        request.log.error({ error }, "Essayage : préparation impossible");
        return reply.code(500).send(INTERNAL_ERROR);
      } finally {
        // Photo, image envoyée et image produite : effacées dès la réponse.
        for (const buffer of buffers) buffer.fill(0);
      }
    }
  );

  // ---- Signaler un résultat (sans image) ----
  fastify.post(
    "/api/tryon/report",
    { preHandler: [fastify.requireAuth, fastify.requireActiveAccount, fastify.rateLimit("tryonReport")], config: { rateLimitName: "tryonReport" } },
    async (request, reply) => {
      const config = await active();
      if (!config) return reply.code(503).send(FEATURE_DISABLED);
      const body = REPORT_BODY.safeParse(request.body);
      if (!body.success) return reply.code(400).send(INVALID_REPORT);
      const userId = request.user!.id;
      const comment = body.data.comment?.trim() || null;
      try {
        if (!(await hasTriedItem(db, userId, body.data.itemId))) return reply.code(404).send(ITEM_NOT_FOUND);
        await insertReport(db, userId, body.data.itemId, body.data.reason, comment);
      } catch (error) {
        request.log.error({ error }, "Essayage : signalement non enregistré");
        return reply.code(500).send(INTERNAL_ERROR);
      }
      request.log.info({ reason: body.data.reason }, "Essayage signalé");
      return reply.code(204).send();
    }
  );
}
