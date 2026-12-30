// Les trois formules vues de l'app (migration 0063), et l'abonnement Apple.
// - GET /api/membership : la formule du membre, ses compteurs, la date où ils
//   repartent et les abonnements en vente. Sans 0063 : 404, comme avant.
// - POST /api/membership/age : la date de naissance, demandée par l'app avant
//   un premier achat (18 ans partout). Elle n'est pas gardée : seul « majeur »
//   ou « mineur » l'est, au même endroit que pour l'essayage, qui ne la
//   redemande donc pas (et inversement).
// - POST /api/membership/apple : l'achat signé par Apple, donné par l'iPhone.
//   Payé sans âge vérifié (ancienne app, achat fait depuis l'App Store) : il
//   est inscrit comme les autres, et signalé (alerte « abonnement_age »).
// - POST /api/apple/notifications : les messages de l'App Store, sans compte
//   (Apple n'en a pas) ; seule la signature d'Apple les fait croire.
// Les trois dernières n'existent pas (404) tant que SUBSCRIPTIONS_ENABLED est
// coupé, ou sans 0063. La limite de la dernière ne compte que les messages
// REFUSÉS : tout arrive par la même adresse (le relais de l'hébergeur), et un
// flot de faux messages ne doit pas faire perdre ceux d'Apple.
// Base injoignable : 503, jamais « aucun abonnement » ;
// l'app et Apple réessaient. Le journal ne dit que la raison d'un refus.
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  APPLE_PURCHASE_INVALID_ERROR,
  APPLE_PURCHASE_OTHER_MEMBER_ERROR,
  SUBSCRIPTION_MINIMUM_AGE,
  type AppleTransactionResponse,
  type FormulaCounter,
  type MembershipOffer,
  type MembershipStatus,
  type SubscriptionAgeResponse,
  type TryonAgeGate,
} from "@monapp/shared-types";
import { env } from "../env.js";
import { handleAppleNotification } from "../lib/apple/notifications.js";
import { raiseAlert } from "../lib/alerts.js";
import { applyPurchase, readPurchase, type ApplePurchase } from "../lib/apple/purchases.js";
import { AppleDataError, SIGNED_DATA_MAX_LENGTH } from "../lib/apple/signedData.js";
import { formulasSchemaState, readMemberFormula, readQuotaDrops } from "../lib/formulas/formula.js";
import { memberSearchCounter } from "../lib/formulas/searches.js";
import { ageStatusFor } from "../lib/tryon/ageGate.js";
import { dayIn, dayKeyAt } from "../lib/tryon/calendar.js";
import { isProductionServer, readTryonConfig, type TryonConfigState } from "../lib/tryon/config.js";
import { featureFlagReader } from "../lib/tryon/featureFlag.js";
import { readLiveConfig, type LiveConfigState } from "../lib/tryon/liveConfig.js";
import { AGE_ALREADY_SET, BIRTH_DATE_INVALID } from "../lib/tryon/replies.js";
import { readTryonProfile, recordAgeStatus } from "../lib/tryon/store.js";
import { tryonClosedFor, videoAndMirrorClosedFor } from "../lib/memberCountry.js";
import { memberSeen } from "../lib/memberVisit.js";
import { activeTryonConfig } from "../lib/tryon/switch.js";
import { parseInput } from "../lib/validation.js";
import { ABONNEMENTS } from "../listes/abonnements.js";
import { AUTH_UNAVAILABLE_MESSAGE } from "../plugins/auth.js";
import { RATE_LIMITED_MESSAGE, retryAfterSeconds, takeRateLimit } from "../plugins/rateLimit.js";

const UNREADABLE = { error: "membership_unreadable", message: AUTH_UNAVAILABLE_MESSAGE };
const PURCHASE_INVALID = { error: APPLE_PURCHASE_INVALID_ERROR, message: "Cet achat n'a pas pu être vérifié." };
const OTHER_MEMBER = {
  error: APPLE_PURCHASE_OTHER_MEMBER_ERROR,
  message: "Cet abonnement est déjà lié à un autre compte. Connectez-vous avec ce compte pour en profiter.",
};

/** Taille d'une demande : la plus longue donnée signée admise, et son enveloppe. */
const BODY_LIMIT = SIGNED_DATA_MAX_LENGTH + 1_000;
const SIGNED = z.string().min(1).max(SIGNED_DATA_MAX_LENGTH);
const PURCHASE_BODY = z.object({ transaction: SIGNED });
const AGE_BODY = z.object({ birthDate: z.string().max(10) }).strict();
const NOTIFICATION_BODY = z.object({ signedPayload: SIGNED });

const COUNT = z.number().int().min(0);
const TRYON_LEFT = z
  .array(z.object({ photos_limit: COUNT, photos_left: COUNT, videos_limit: COUNT, videos_left: COUNT, live_limit: COUNT, live_left: COUNT }))
  .length(1);
const OFFER_ROWS = z.array(z.object({ formula: z.enum(["video", "miroir"]), searches: COUNT, photos: COUNT, videos: COUNT, live_minutes: COUNT }));

type TryonCounters = Pick<MembershipStatus, "photos" | "videos" | "live">;
const NO_TRYON: TryonCounters = { photos: null, videos: null, live: null };

export interface MembershipRoutesOptions {
  /** Tests seulement : la racine admise à la place de celle d'Apple. */
  trustedRoot?: string;
  /** Réglages de l'essayage déjà vérifiés (tests) ; sinon lus de src/env.ts au démarrage. */
  tryonConfig?: TryonConfigState;
  /** De même pour la vidéo et le direct. */
  liveConfig?: LiveConfigState;
}

export default async function membershipRoutes(fastify: FastifyInstance, options: MembershipRoutesOptions) {
  const db = fastify.supabaseAdmin;
  // Les mêmes interrupteurs que les routes de l'essayage, qui notent au journal un
  // réglage invalide : ici, l'essai concerné n'a simplement aucun compteur.
  const production = isProductionServer(process.env.NODE_ENV, env.SENTRY_ENVIRONMENT);
  const tryonConfig = options.tryonConfig ?? readTryonConfig(env, production);
  const liveConfig = options.liveConfig ?? readLiveConfig(env, production);
  const modes = liveConfig.state === "ready" ? liveConfig.config : { video: false, live: false };
  /** La durée la plus longue d'une séance de miroir : l'app la dit avant l'achat (règle demandée par l'avocat, 30 décembre 2026). */
  const session = liveConfig.state === "ready" && modes.live ? { liveSessionSeconds: liveConfig.config.sessionMaxSeconds } : {};
  const tryonFlag = featureFlagReader(fastify, "tryon");

  /** Sans 0063, la route n'existe pas : la réponse d'une adresse inconnue. */
  async function requireFormulas(_request: FastifyRequest, reply: FastifyReply) {
    const state = await formulasSchemaState(fastify);
    if (state === "absent") return reply.callNotFound();
    if (state === "unknown") return reply.code(503).send(UNREADABLE);
  }
  async function requireSubscriptions(request: FastifyRequest, reply: FastifyReply) {
    return env.SUBSCRIPTIONS_ENABLED ? requireFormulas(request, reply) : reply.callNotFound();
  }

  /** Le compte écrit dans l'achat existe-t-il encore ? Supprimé, il ne revient
   * jamais : le lire avant d'inscrire l'achat suffit. Base en panne : une erreur. */
  async function accountExists(id: string): Promise<boolean> {
    const { data, error } = await db.from("profiles").select("id").eq("id", id).maybeSingle();
    if (error) throw new Error("Compte de l'achat illisible");
    return data !== null;
  }

  /** Le membre a-t-il l'âge d'un abonnement ? Le statut de l'essayage (0042) : « adult » y veut toujours dire 18 ans ou plus. */
  const subscriptionAge = async (userId: string): Promise<TryonAgeGate> => (await readTryonProfile(db, userId))?.age_status ?? "unknown";

  /** Payé chez Apple sans ses 18 ans : l'argent est pris, la formule s'ouvre, et le fondateur est prévenu (ALERTES.md dit
   * comment retrouver le membre et le rembourser). Âge illisible : l'achat compte plus, rien n'est arrêté. */
  async function flagUnverifiedAge(request: FastifyRequest, userId: string): Promise<void> {
    try {
      const age = await subscriptionAge(userId);
      if (age === "adult") return;
      const state = age === "minor" ? "mineur" : "inconnu";
      raiseAlert(request.log, { kind: "abonnement_age", message: `Abonnement payé, âge ${state}`, tags: { age: state }, onceKey: `abonnement_age:${state}` });
    } catch (error) {
      request.log.error({ error }, "Abonnement : âge du membre illisible");
    }
  }

  /** Les essais qui restent ; rien tant que l'essayage est éteint, ou fermé dans le pays du membre. Vidéo et direct ont chacun leur interrupteur, et moins de pays ouverts. */
  async function tryonCounters(request: FastifyRequest, userId: string): Promise<TryonCounters> {
    if (!(await activeTryonConfig(tryonConfig, tryonFlag)) || (await tryonClosedFor(fastify, request, userId))) return NO_TRYON;
    const { data, error } = await db.rpc("tryon_remaining_v2", { p_user_id: userId, p_subscriptions: env.SUBSCRIPTIONS_ENABLED });
    const rows = TRYON_LEFT.safeParse(data);
    if (error || !rows.success) throw new Error("Essais restants illisibles");
    const row = rows.data[0]!;
    const liveOpen = (modes.video || modes.live) && !(await videoAndMirrorClosedFor(fastify, request, userId));
    // Une limite à zéro : pas dans cette formule, donc aucun compteur.
    const counter = (on: boolean, limit: number, remaining: number): FormulaCounter | null => (on && limit > 0 ? { limit, remaining } : null);
    return {
      photos: counter(true, row.photos_limit, row.photos_left),
      videos: counter(liveOpen && modes.video, row.videos_limit, row.videos_left),
      live: counter(liveOpen && modes.live, row.live_limit, row.live_left),
    };
  }

  /** Les abonnements en vente, avec les nombres réglés dans la base. Aucun là où la vidéo et le miroir sont fermés : ces formules les promettent. */
  async function offers(request: FastifyRequest, userId: string): Promise<MembershipOffer[]> {
    if (!env.SUBSCRIPTIONS_ENABLED || (await videoAndMirrorClosedFor(fastify, request, userId))) return [];
    const { data, error } = await db.from("formula_settings").select("formula, searches, photos, videos, live_minutes").in("formula", ["video", "miroir"]);
    const rows = OFFER_ROWS.safeParse(data);
    if (error || !rows.success) throw new Error("Réglages des formules illisibles");
    return (["video", "miroir"] as const).flatMap((formula) => {
      const settings = rows.data.find((row) => row.formula === formula);
      const product = ABONNEMENTS.find((entry) => entry.formule === formula);
      if (!settings || !product) return [];
      const { searches, photos, videos, live_minutes } = settings;
      return [{ formula, productId: product.produit, photos, videos, liveMinutes: live_minutes, fairUseSearches: searches, ...(live_minutes > 0 ? session : {}) }];
    });
  }

  // La sonde (mémorisée) avant le compte : sans 0063, 404 même sans jeton, comme avant.
  fastify.get("/api/membership", { preHandler: [requireFormulas, fastify.requireAuth] }, async (request, reply) => {
    reply.header("Cache-Control", "no-store");
    const userId = request.user!.id;
    // Lue juste après l'ouverture : cet appel porte aussi le pays de l'App Store.
    void memberSeen(fastify, request, userId);
    try {
      const [member, searches, tryon, onSale, age] = await Promise.all([
        readMemberFormula(fastify, userId),
        memberSearchCounter(fastify, request.log, userId),
        tryonCounters(request, userId),
        offers(request, userId),
        env.SUBSCRIPTIONS_ENABLED ? subscriptionAge(userId) : null,
      ]);
      // Rien d'un essai qui n'a pas de compteur (essayage, vidéo ou miroir éteints).
      const drops = member.paid ? (await readQuotaDrops(fastify, userId)).filter(({ kind }) => kind === "searches" || tryon[kind] !== null) : [];
      return await reply.send({
        formula: member.formula,
        periodEnd: member.periodEnd.toISOString(),
        resetsOn: dayKeyAt(member.periodEnd, "Europe/Paris"),
        willRenew: member.willRenew,
        nextFormula: member.nextFormula,
        paidWithApple: member.paid,
        fairUseSearches: member.searchesShown ? null : member.searches,
        searches,
        ...tryon,
        // Les achats ne rapportent rien tant qu'aucun réseau ne les signale, ou que la récompense est éteinte.
        purchaseBonus: env.AFFILIATE_ENABLED && env.PURCHASE_REWARDS_ENABLED ? member.gain : null,
        ...(age ? { subscriptionAge: age } : {}),
        offers: onSale,
        ...(drops.length > 0 ? { quotaDrops: drops } : {}),
      } satisfies MembershipStatus);
    } catch (error) {
      request.log.error({ error }, "Formule du membre illisible");
      return reply.code(503).send(UNREADABLE);
    }
  });

  fastify.post(
    "/api/membership/age",
    {
      preHandler: [requireSubscriptions, fastify.requireAuth, fastify.rateLimit("subscriptionAge")],
      config: { rateLimitName: "subscriptionAge" as const },
    },
    async (request, reply) => {
      const body = AGE_BODY.safeParse(request.body);
      const status = body.success ? ageStatusFor(body.data.birthDate, dayIn(new Date(), "Europe/Paris"), SUBSCRIPTION_MINIMUM_AGE) : null;
      if (!status) return reply.code(400).send(BIRTH_DATE_INVALID);
      try {
        // Une seule fois : une seconde date ne corrige pas la première.
        if (!(await recordAgeStatus(db, request.user!.id, status))) return await reply.code(409).send(AGE_ALREADY_SET);
      } catch (error) {
        request.log.error({ error }, "Abonnement : statut d'âge non enregistré");
        return reply.code(503).send(UNREADABLE);
      }
      return reply.send({ subscriptionAge: status } satisfies SubscriptionAgeResponse);
    }
  );

  fastify.post(
    "/api/membership/apple",
    {
      bodyLimit: BODY_LIMIT,
      preHandler: [requireSubscriptions, fastify.requireAuth, fastify.rateLimit("applePurchase")],
      config: { rateLimitName: "applePurchase" as const },
    },
    async (request, reply) => {
      const body = parseInput(PURCHASE_BODY, request.body, reply);
      if (!body) return;
      const userId = request.user!.id;
      let purchase: ApplePurchase;
      try {
        purchase = readPurchase(body.transaction, options.trustedRoot);
        if (purchase.environment === "Sandbox" && !env.SUBSCRIPTIONS_SANDBOX_ENABLED) throw new AppleDataError("environment");
      } catch (error) {
        if (!(error instanceof AppleDataError)) throw error;
        request.log.warn({ reason: error.reason }, "Achat Apple refusé");
        return reply.code(422).send(PURCHASE_INVALID);
      }
      const running = !purchase.revokedAt && !purchase.upgraded && purchase.expiresAt.getTime() > Date.now();
      try {
        // Payé depuis un autre compte Spotto, sur le même iPhone. Ce compte supprimé
        // depuis, Apple prélève toujours : qui présente l'achat reprend l'abonnement.
        const owner = purchase.ownerId;
        if (owner !== null && owner !== userId.toLowerCase() && (await accountExists(owner))) return await reply.code(409).send(OTHER_MEMBER);
        if (running) {
          const result = await applyPurchase(fastify, userId, purchase, null);
          if (result === "other_member") return await reply.code(409).send(OTHER_MEMBER);
          if (result === "unknown") throw new Error("Membre introuvable");
          if (result === "applied") await flagUnverifiedAge(request, userId);
        }
        // Un achat remboursé depuis (la base le sait, l'iPhone pas encore) laisse la formule gratuite.
        const { formula } = await readMemberFormula(fastify, userId);
        return await reply.send({ result: running && formula !== "gratuit" ? "applied" : "not_active", formula } satisfies AppleTransactionResponse);
      } catch (error) {
        request.log.error({ error }, "Achat Apple non inscrit");
        return reply.code(503).send(UNREADABLE);
      }
    }
  );

  fastify.post(
    "/api/apple/notifications",
    {
      bodyLimit: BODY_LIMIT,
      preHandler: [requireSubscriptions],
      config: { rateLimitName: "appleNotification" as const },
    },
    async (request, reply) => {
      const body = parseInput(NOTIFICATION_BODY, request.body, reply);
      if (!body) return;
      try {
        await handleAppleNotification(fastify, request.log, body.signedPayload, { sandbox: env.SUBSCRIPTIONS_SANDBOX_ENABLED, trustedRoot: options.trustedRoot });
        return await reply.send({ received: true });
      } catch (error) {
        if (error instanceof AppleDataError) {
          const limit = takeRateLimit(request, "appleNotification");
          if (!limit.allowed) return reply.header("Retry-After", retryAfterSeconds(limit.retryAfterMs)).code(429).send({ error: "rate_limited", message: RATE_LIMITED_MESSAGE });
          request.log.warn({ reason: error.reason }, "Message de l'App Store refusé");
          return reply.code(400).send(PURCHASE_INVALID);
        }
        // Rien n'est noté : Apple renverra ce message.
        request.log.error({ error }, "Message de l'App Store non appliqué");
        return reply.code(503).send(UNREADABLE);
      }
    }
  );
}
