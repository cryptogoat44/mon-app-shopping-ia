import fp from "fastify-plugin";
import type { FastifyInstance, FastifyReply, FastifyRequest, RouteOptions } from "fastify";
import { RATE_LIMITS, type RateLimitName, type RateLimitRule } from "../lib/rateLimits.js";

type PreHandler = (request: FastifyRequest, reply: FastifyReply) => Promise<void>;

declare module "fastify" {
  interface FastifyInstance {
    /** Renvoie un preHandler qui applique la limite nommée `name` (voir
     * src/lib/rateLimits.ts). À placer APRÈS `requireAuth` dans le tableau
     * `preHandler` de la route, pour que la limite soit comptée par
     * utilisateur plutôt que par IP dès qu'il est connu. */
    rateLimit: (name: RateLimitName) => PreHandler;
    /** Variante pour une action qui ne doit compter QUE si elle coûte
     * vraiment (un appel SerpApi payant) : ce preHandler refuse seulement
     * quand la limite est déjà atteinte, sans rien compter. La route appelle
     * ensuite `countRateLimitHit` juste avant l'action coûteuse. */
    rateLimitCheck: (name: RateLimitName) => PreHandler;
    /** Compte une action pour la limite `name` (à appeler juste avant
     * l'action coûteuse, voir `rateLimitCheck`). */
    countRateLimitHit: (request: FastifyRequest, name: RateLimitName) => void;
  }
  interface FastifyContextConfig {
    /** Cette route gère déjà sa propre limite nommée (posée explicitement
     * dans son propre preHandler) — ne pas lui ajouter la limite "default"
     * par-dessus. */
    rateLimitName?: RateLimitName;
    /** Exclut complètement une route du filet "default" (ex. /health, pour
     * ne jamais faire échouer les sondes de disponibilité de Render). */
    skipDefaultRateLimit?: boolean;
  }
}

// Compteurs uniquement en mémoire — jamais écrits en base, jamais liés à
// une IP stockée durablement (voir la règle sur les IP dans CLAUDE.md). Un
// redémarrage du service (fréquent sur l'offre gratuite de Render, qui se
// met en veille) réinitialise tout : acceptable pour un simple garde-fou
// anti-abus, pas un dispositif de sécurité critique.
const hits = new Map<string, { count: number; resetAt: number }>();

/** Au-delà, les entrées échues sont retirées (mémoire bornée, comme dans
 * lib/push.ts), une fois par minute au plus. Une entrée échue est déjà
 * traitée comme absente : aucune limite ne change. */
const HITS_PRUNE_AT = 5_000;
const HITS_PRUNE_EVERY_MS = 60_000;
let lastPruneAt = 0;

function pruneExpiredHits(now: number): void {
  if (hits.size < HITS_PRUNE_AT || now - lastPruneAt < HITS_PRUNE_EVERY_MS) return;
  lastPruneAt = now;
  for (const [key, entry] of hits) if (entry.resetAt <= now) hits.delete(key);
}

/** Tests seulement : le nombre de compteurs en mémoire. */
export function rateLimitEntries(): number {
  return hits.size;
}

function ruleFor(name: RateLimitName): RateLimitRule {
  return RATE_LIMITS[name];
}

// Plafond commun (scope "global") : un seul compteur pour tout le service.
function keyFor(request: FastifyRequest, name: RateLimitName): string {
  if (ruleFor(name).scope === "global") return `${name}:global`;
  const identity = request.user?.id ?? request.ip;
  return `${name}:${identity}`;
}

// Exportée pour un test unitaire rapide de la logique de fenêtre, sans
// passer par une vraie route (voir tests/rateLimit.test.ts).
export function registerHit(
  key: string,
  rule: { max: number; windowMs: number }
): { allowed: boolean; retryAfterMs: number } {
  const now = Date.now();
  const entry = hits.get(key);

  if (!entry || entry.resetAt <= now) {
    pruneExpiredHits(now);
    hits.set(key, { count: 1, resetAt: now + rule.windowMs });
    return { allowed: true, retryAfterMs: 0 };
  }
  if (entry.count >= rule.max) {
    return { allowed: false, retryAfterMs: entry.resetAt - now };
  }
  entry.count += 1;
  return { allowed: true, retryAfterMs: 0 };
}

// Limite déjà atteinte ? Ne compte rien (voir `rateLimitCheck`).
export function limitReached(
  key: string,
  rule: { max: number; windowMs: number }
): { reached: boolean; retryAfterMs: number } {
  const now = Date.now();
  const entry = hits.get(key);
  if (!entry || entry.resetAt <= now || entry.count < rule.max) return { reached: false, retryAfterMs: 0 };
  return { reached: true, retryAfterMs: entry.resetAt - now };
}

export const RATE_LIMITED_MESSAGE = "Trop de tentatives en peu de temps. Réessayez dans quelques instants.";

async function sendRateLimited(reply: FastifyReply, retryAfterMs: number, rule: RateLimitRule): Promise<void> {
  reply.header("Retry-After", retryAfterSeconds(retryAfterMs));
  await reply.code(429).send({ error: rule.error ?? "rate_limited", message: rule.message ?? RATE_LIMITED_MESSAGE });
}

// Vitest fixe NODE_ENV="test" automatiquement, sans configuration
// nécessaire — la suite crée beaucoup de comptes jetables très vite, ce
// qui déclencherait de faux 429 sans ce garde-fou.
function isDisabled(): boolean {
  return process.env.NODE_ENV === "test";
}

function buildPreHandler(name: RateLimitName): PreHandler {
  return async function rateLimitPreHandler(request, reply) {
    if (isDisabled()) return;

    const rule = ruleFor(name);
    const { allowed, retryAfterMs } = registerHit(keyFor(request, name), rule);

    if (!allowed) await sendRateLimited(reply, retryAfterMs, rule);
  };
}

function buildCheckPreHandler(name: RateLimitName): PreHandler {
  return async function rateLimitCheckPreHandler(request, reply) {
    if (isDisabled()) return;
    const rule = ruleFor(name);
    const { reached, retryAfterMs } = limitReached(keyFor(request, name), rule);
    if (reached) await sendRateLimited(reply, retryAfterMs, rule);
  };
}

function countRateLimitHit(request: FastifyRequest, name: RateLimitName): void {
  if (isDisabled()) return;
  registerHit(keyFor(request, name), ruleFor(name));
}

/** Compte une action pour la limite `name` et dit si elle était permise, sans
 * rien répondre : la route décide (voie C : sauter l'IA, ou refuser un
 * lancement servi par le cache). Toujours permise quand les limites sont
 * coupées (tests). */
export function consumeRateLimit(request: FastifyRequest, name: RateLimitName): boolean {
  return takeRateLimit(request, name).allowed;
}

/** Comme consumeRateLimit, et rend aussi le délai avant de réessayer : pour
 * une route qui répond elle-même son 429, avec l'en-tête Retry-After (build
 * 11 : l'app en tire « Réessayez dans N min »). */
export function takeRateLimit(request: FastifyRequest, name: RateLimitName): { allowed: boolean; retryAfterMs: number } {
  if (isDisabled()) return { allowed: true, retryAfterMs: 0 };
  return registerHit(keyFor(request, name), ruleFor(name));
}

/** La valeur de l'en-tête Retry-After (en secondes, au moins 1). */
export function retryAfterSeconds(retryAfterMs: number): string {
  return Math.max(1, Math.ceil(retryAfterMs / 1000)).toString();
}

/** Comme consumeRateLimit, mais compté sous une clé choisie par la route (par
 * exemple l'empreinte d'un jeton d'appareil, quand aucune session ne dit qui
 * appelle et que l'adresse IP peut être commune à tous : celle du relais de
 * l'hébergeur). Rend aussi le délai avant de réessayer. */
export function consumeRateLimitFor(key: string, name: RateLimitName): { allowed: boolean; retryAfterMs: number } {
  if (isDisabled()) return { allowed: true, retryAfterMs: 0 };
  return registerHit(`${name}:${key}`, ruleFor(name));
}

export default fp(async function rateLimitPlugin(fastify: FastifyInstance) {
  fastify.decorate("rateLimit", buildPreHandler);
  fastify.decorate("rateLimitCheck", buildCheckPreHandler);
  fastify.decorate("countRateLimitHit", countRateLimitHit);

  const defaultHandler = buildPreHandler("default");

  // Applique automatiquement la limite "default" à toute route qui ne
  // déclare pas sa propre limite nommée — pour qu'une route ajoutée plus
  // tard ne puisse pas être oubliée, sans avoir à l'ajouter manuellement
  // partout. Ajouté APRÈS les preHandler déjà déclarés par la route (donc
  // après `requireAuth` s'il y en a un), pour pouvoir compter par
  // utilisateur, pas seulement par IP.
  fastify.addHook("onRoute", (routeOptions: RouteOptions) => {
    if (routeOptions.config?.rateLimitName || routeOptions.config?.skipDefaultRateLimit) return;

    const existing = routeOptions.preHandler;
    const merged = Array.isArray(existing) ? [...existing, defaultHandler] : existing ? [existing, defaultHandler] : [defaultHandler];
    routeOptions.preHandler = merged as unknown as RouteOptions["preHandler"];
  });
});
