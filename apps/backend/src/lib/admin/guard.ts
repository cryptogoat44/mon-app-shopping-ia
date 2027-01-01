// Le seul point de contrôle du site d'administration. Toute route sous
// ADMIN_API_PREFIX passe par `adminRoute`, qui applique, dans cet ordre
// (annexe A.4 du plan) :
//   1. site allumé chez Render ;
//   2. laissez-passer vrai, sans toucher la base ;
//   3. origine exacte ;
//   4. limites, 5. frein, 6. session vivante et liée au laissez-passer (la base) ;
//   7. jeton encore valable chez Supabase, niveau « aal2 » ;
//   8. compte inscrit deux fois, générateurs, e-mail et mot de passe connus ;
//   9. niveau du geste et code ;
//   puis la ligne au journal, PUIS le geste.
// Une vérification impossible est un refus. Une route sans niveau, sans limite
// ou sans ligne de journal empêche le serveur de démarrer (assertAdminRoute,
// watchAdminRoutes).
//
// Les réponses ne portent qu'un mot (`error`) : les phrases sont dans la page.
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { GENERIC_CLIENT_ERROR } from "../messages.js";
import { anomalyAlert, sendAdminAlert } from "./alerts.js";
import { countedAttempt, type AttemptAnswer } from "./codes.js";
import { ADMIN_API_PREFIX, siteState, type AdminConfig, type SiteState } from "./config.js";
import { deviceOf } from "./device.js";
import { receivedPass, verifyPass, type Pass } from "./gate.js";
import { checkLive, codeFingerprint, dropLive, forgetLive, IdentityUnavailable, revoke, sessionTokenHash, verifyGestureCode } from "./identity.js";
import { isStoppedInMemory } from "./stopFlag.js";
import { AdminDbError, closeSessions, codeRight, enter, writeJournal, type Actor, type EnterAnswer } from "./store.js";

export const SESSION_HEADER = "x-admin-session";
/** Aucune demande de ce site n'est plus longue : une réponse de 2 000 caractères,
 * dont chacun prend trois octets au plus, et le reste de la demande. */
const BODY_LIMIT = 8_192;

/** 0 : lire des nombres ; 1 : se défait d'un geste ; 2 : un code de moins de dix
 * minutes, jamais celui de la connexion ; each_time : un code par geste. Le
 * niveau 3 (irréversible) n'existe pas sur ce site. */
export type AdminLevel = 0 | 1 | 2 | "each_time";

export interface AdminSession {
  id: number;
  tokenHash: string;
  openedAt: string;
  expiresAt: string;
  readOnly: boolean;
}

export interface AdminContext<Body, Access extends AdminAccess> {
  request: FastifyRequest;
  reply: FastifyReply;
  body: Body;
  pass: Pass;
  actor: Actor;
  site: Access extends "session" | "login" ? Extract<SiteState, { kind: "on" }> : Access extends "enroll" ? Extract<SiteState, { kind: "enroll" }> : Exclude<SiteState, { kind: "off" | "gate_missing" }>;
  session: Access extends "session" ? AdminSession : null;
  /** L'état du site dans la base ; null : elle n'a pas répondu (« status » seulement). */
  entered: EnterAnswer | null;
  databaseError: AdminDbError["why"] | null;
  /** Le numéro de la ligne du journal, écrite avant le geste ; null : ce geste n'en écrit pas ici. */
  line: number | null;
}

/** session : porte et session. login : porte, pour ouvrir une session. status :
 * porte seule, et répond même fermé, pour dire pourquoi. enroll : porte, pendant
 * les deux heures d'installation des codes. */
export type AdminAccess = "session" | "login" | "status" | "enroll";

export interface AdminRouteDefinition<Body, Access extends AdminAccess, Prepared = undefined> {
  /** Sous ADMIN_API_PREFIX : « /session/ouvrir ». */
  path: string;
  /** Nom du geste, dans les limites et le journal. */
  action: string;
  access: Access;
  level: AdminLevel;
  /** Passages permis, comptés dans la base. */
  limit: { hour: number; day: number };
  /** true : la ligne est écrite ici, AVANT le geste. Sinon, pourquoi elle ne l'est pas. */
  journal: true | { elsewhere: string } | { none: string };
  /** Une lecture des données d'un membre : rangée à part au journal (« Consultations »). */
  reads?: boolean;
  /** Permis dans une session en lecture seule (aucune alerte confirmée). Lectures
   * et fermetures seulement. */
  whenReadOnly?: boolean;
  /** Ce geste ne fait que fermer : la session vérifiée dans la base suffit, même
   * si Supabase Auth ne répond pas. Refuser laisserait ouvert ce qu'on veut fermer. */
  closesOnly?: boolean;
  body: z.ZodType<Body>;
  /** Ce que le geste vise, cherché après tous les contrôles et avant le code :
   * introuvable (AdminRefusal), rien n'est demandé ni inscrit. */
  prepare?: (context: AdminContext<Body, Access>) => Promise<Prepared>;
  /** Vrai : ce geste de niveau 1 demande cette fois un code (niveau 2). */
  raise?: (context: AdminContext<Body, Access>, prepared: Prepared) => boolean;
  /** Ce que garde la ligne du journal : un réglage, avant et après ; le membre visé. */
  note?: (context: AdminContext<Body, Access>, prepared: Prepared) => { oldValue?: string | null; newValue?: string | null; reason?: string | null; targetUserId?: string | null };
  handler: (context: AdminContext<Body, Access>, prepared: Prepared) => Promise<unknown>;
}

declare module "fastify" {
  interface FastifyContextConfig {
    adminRoute?: object;
    /** @fastify/cors : aucun en-tête d'origine sur cette route. */
    cors?: false;
  }
}

/** Les définitions passées par `adminRoute` : une route qui n'y est pas est refusée. */
const known = new WeakSet<object>();

/** La seule route qui ne passe pas par `adminRoute` : le refus des autres
 * origines (OPTIONS), qui ne fait rien (routes/admin.ts). */
export const ADMIN_PREFLIGHT = Object.freeze({});
known.add(ADMIN_PREFLIGHT);

export function assertAdminRoute(route: Partial<AdminRouteDefinition<never, AdminAccess>>): void {
  const name = route.path ?? "sans adresse";
  const fail = (what: string) => {
    throw new Error(`Route d'administration ${name} : ${what}`);
  };
  if (!/^\/[a-z-]+(\/[a-z-]+)?$/.test(route.path ?? "")) fail("adresse invalide");
  if (!/^[a-z_]{2,40}$/.test(route.action ?? "")) fail("sans nom de geste");
  if (!["session", "login", "status", "enroll"].includes(route.access ?? "")) fail("sans accès");
  if (route.level !== 0 && route.level !== 1 && route.level !== 2 && route.level !== "each_time") fail("sans niveau");
  const { hour, day } = route.limit ?? {};
  if (!Number.isInteger(hour) || !Number.isInteger(day) || hour! < 1 || day! < hour!) fail("sans limite");
  const journal = route.journal;
  if (journal !== true && !(journal && ("none" in journal ? journal.none : journal.elsewhere))) fail("sans ligne de journal");
  if (typeof journal === "object" && "none" in journal && route.level !== 0) fail("un geste sans ligne de journal");
  if (route.level !== 0 && route.access !== "session") fail("un geste sans session");
  if (route.raise && route.level !== 1) fail("ne se relève que du niveau 1");
  if (route.reads && (journal !== true || route.level === 0)) fail("une lecture sans ligne de journal");
  if (!route.body || typeof route.handler !== "function") fail("incomplète");
}

/** À poser avant toute route : une adresse sous ADMIN_API_PREFIX déclarée sans
 * passer par `adminRoute` empêche le serveur de démarrer. */
export function watchAdminRoutes(fastify: FastifyInstance): void {
  fastify.addHook("onRoute", (route) => {
    if (route.url !== ADMIN_API_PREFIX && !route.url.startsWith(`${ADMIN_API_PREFIX}/`)) return;
    const definition = route.config?.adminRoute;
    if (!definition || !known.has(definition) || (definition === ADMIN_PREFLIGHT && route.method !== "OPTIONS")) throw new Error(`Route d'administration hors du point de contrôle : ${route.url}`);
  });
}

/** L'adresse n'existe pas : la même réponse que pour n'importe quelle adresse inconnue. */
function notFound(reply: FastifyReply) {
  return reply.code(404).send({ error: "Not Found", message: GENERIC_CLIENT_ERROR, statusCode: 404 });
}

export function refuse(reply: FastifyReply, status: number, error: string, extra: Record<string, unknown> = {}) {
  return reply.code(status).send({ error, ...extra });
}

/** Un refus qui arrive APRÈS la ligne du journal : le geste est alors noté « raté ». */
export class AdminRefusal extends Error {
  constructor(
    readonly status: number,
    readonly answer: string,
    readonly extra: Record<string, unknown> = {}
  ) {
    super("Geste refusé");
  }
}

/** Le compte n'est plus celui réglé chez Render : tout se ferme, et l'alerte part. */
export async function closeForAnomaly(fastify: FastifyInstance, config: AdminConfig, anomaly: Parameters<typeof anomalyAlert>[0], accessToken?: string): Promise<void> {
  revoke(fastify, "global", accessToken);
  forgetLive();
  void sendAdminAlert(fastify, config, anomalyAlert(anomaly));
  await closeSessions(fastify, anomaly, true);
}

/** Le refus à répondre après un code qui n'est pas juste. */
export function attemptRefusal(attempt: Exclude<AttemptAnswer, { kind: "right" }>): AdminRefusal {
  if (!("left" in attempt)) return new AdminRefusal(423, attempt.kind);
  return new AdminRefusal(403, attempt.kind === "used" ? "code_used" : "code_wrong", { left: attempt.left });
}

const CODE = z.object({ code: z.string().regex(/^\d{6}$/).optional() });

function originMatches(request: FastifyRequest, origin: string): boolean {
  return request.headers.origin === origin;
}

/** Déclare une route du site : le seul moyen d'en ajouter une. */
export function adminRoute<Body, Access extends AdminAccess, Prepared = undefined>(fastify: FastifyInstance, route: AdminRouteDefinition<Body, Access, Prepared>): void {
  assertAdminRoute(route as unknown as Partial<AdminRouteDefinition<never, AdminAccess>>);
  known.add(route);

  fastify.route({
    method: "POST",
    url: `${ADMIN_API_PREFIX}${route.path}`,
    bodyLimit: BODY_LIMIT,
    // Limites comptées dans la base, pas par le filet commun (en mémoire).
    config: { adminRoute: route, cors: false, skipDefaultRateLimit: true },
    handler: async (request, reply) => {
      try {
        return await pass(request, reply);
      } catch (error) {
        // Une base ou un Supabase muets ne sont jamais un « oui ».
        if (error instanceof AdminDbError) return refuse(reply, 503, error.why === "absent" ? "not_ready" : "unverifiable");
        if (error instanceof IdentityUnavailable) return refuse(reply, 503, "unverifiable");
        if (error instanceof AdminRefusal) return refuse(reply, error.status, error.answer, error.extra);
        throw error;
      }
    },
  });

  async function pass(request: FastifyRequest, reply: FastifyReply): Promise<unknown> {
    // 1. Allumé ?
    const site = siteState();
    if (site.kind === "off") return notFound(reply);
    reply.header("Cache-Control", "no-store").header("X-Content-Type-Options", "nosniff");
    if (site.kind === "gate_missing") return refuse(reply, 503, "settings", { missing: site.missing });

    // 2. Le laissez-passer.
    const gate = await verifyPass(receivedPass(request.headers), site.gate);
    if (!gate.ok) return gate.why === "unavailable" ? refuse(reply, 503, "unverifiable") : refuse(reply, 403, gate.why === "too_old" ? "pass_too_old" : "pass");

    // 3. L'origine : la page, et elle seule.
    if (!originMatches(request, site.gate.origin)) return refuse(reply, 403, "origin");

    if (route.access !== "status") {
      if (site.kind === "missing") return refuse(reply, 503, "settings", { missing: site.missing });
      if (site.kind !== (route.access === "enroll" ? "enroll" : "on")) return refuse(reply, 409, site.kind === "enroll" ? "enrolling" : "not_enrolling");
      if (isStoppedInMemory() && route.access !== "enroll") return refuse(reply, 423, "stopped");
    }

    const parsed = route.body.safeParse(request.body ?? {});
    if (!parsed.success) return refuse(reply, 400, "invalid");

    // 4, 5, 6. Limites, frein, session : un seul passage dans la base.
    const tokenHash = route.access === "session" ? sessionTokenHash(request.headers[SESSION_HEADER]) : null;
    if (route.access === "session" && !tokenHash) return refuse(reply, 401, "session");
    let entered: EnterAnswer | null = null;
    let databaseError: AdminDbError["why"] | null = null;
    try {
      entered = await enter(fastify, route.action, route.limit, tokenHash, gate.pass.hash);
    } catch (error) {
      if (route.access !== "status" || !(error instanceof AdminDbError)) throw error;
      databaseError = error.why;
    }
    if (entered?.verdict === "limited") return refuse(reply, 429, "limited");
    if (entered && route.access !== "status") {
      if (entered.verdict === "stopped" && route.access !== "enroll") return refuse(reply, 423, "stopped");
      if (entered.verdict === "locked") return refuse(reply, 423, "locked", { until: entered.locked_until });
      if (entered.verdict === "session_none") return refuse(reply, 401, "session");
      if (entered.verdict === "session_closed") {
        dropLive(fastify, tokenHash!);
        return refuse(reply, 401, "session");
      }
    }

    const actor: Actor = { sessionId: null, device: deviceOf(request.headers["user-agent"]), country: gate.pass.country };
    let session: AdminSession | null = null;
    if (route.access === "session" && site.kind === "on") {
      session = { id: entered!.session_id!, tokenHash: tokenHash!, openedAt: entered!.opened_at!, expiresAt: entered!.expires_at!, readOnly: entered!.read_only !== false };
      actor.sessionId = session.id;

      // 7, 8. Supabase dit encore oui, et le compte n'a pas changé.
      const live = await checkLive(fastify, session.tokenHash, site.config).catch((error: unknown) => {
        if (route.closesOnly && error instanceof IdentityUnavailable) return { kind: "ok" as const };
        throw error;
      });
      if (live.kind === "gone") {
        dropLive(fastify, session.tokenHash);
        await closeSessions(fastify, "jeton_perdu");
        return refuse(reply, 401, "session");
      }
      if (live.kind === "anomaly") {
        await closeForAnomaly(fastify, site.config, live.anomaly);
        return refuse(reply, 401, "session");
      }
    }

    const context = { request, reply, body: parsed.data, pass: gate.pass, actor, site, session, entered, databaseError, line: null } as unknown as AdminContext<Body, Access>;

    // 9. Le niveau, et le code.
    if (session?.readOnly && route.level !== 0 && !route.whenReadOnly) return refuse(reply, 403, "read_only");
    const prepared = (await route.prepare?.(context)) as Prepared;
    const level: AdminLevel = route.raise?.(context, prepared) ? 2 : route.level;
    let codeAsked = false;
    if (session && site.kind === "on") {
      if (level === "each_time" || (level === 2 && !entered!.code_fresh)) {
        const { data } = CODE.safeParse(request.body ?? {});
        const code = data?.code;
        if (!code) return refuse(reply, 403, "code_needed");
        const { config } = site;
        const hash = session.tokenHash;
        const attempt = await countedAttempt(fastify, {
          action: route.action,
          actor,
          codeHash: codeFingerprint(config.accountId, code),
          check: () => verifyGestureCode(hash, config, code),
        });
        if (attempt.kind !== "right") throw attemptRefusal(attempt);
        await codeRight(fastify, session.id, level === 2);
        codeAsked = true;
      }
    }

    // La ligne d'abord : si elle ne s'écrit pas, le geste n'a pas lieu.
    if (route.journal !== true) return route.handler(context, prepared);
    const line = {
      ...actor,
      kind: route.reads ? ("l" as const) : ("g" as const),
      action: route.action,
      accountId: site.kind === "on" || site.kind === "enroll" ? site.config.accountId : null,
      codeAsked: codeAsked || level === 2,
      ...route.note?.(context, prepared),
    };
    const n = await writeJournal(fastify, { ...line, outcome: "done" });
    context.line = n;
    try {
      return await route.handler(context, prepared);
    } catch (error) {
      await writeJournal(fastify, { ...line, outcome: "failed", about: n }).catch(() => undefined);
      throw error;
    }
  }
}
