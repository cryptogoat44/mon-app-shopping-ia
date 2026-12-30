// La porte : le laissez-passer signé que Cloudflare Access donne après Face ID.
// Le serveur est joignable sans passer par la page (le dépôt est public) : il
// vérifie donc lui-même la signature, à chaque appel, et ne croit JAMAIS un
// « c'est bon » écrit par le relais. Le relais recopie le laissez-passer entier
// dans PASS_HEADER, au cas où l'en-tête de Cloudflare serait retiré en route
// (Render est lui-même servi par Cloudflare).
//
// Vérifié : algorithme RS256 et rien d'autre, signature par une clé publique de
// l'équipe, émetteur, application, dates, e-mail, et une heure au plus depuis
// l'entrée, même si la porte a été réglée plus longue par erreur. Avec le module
// crypto de Node : aucune bibliothèque de plus.
import { createHash, createPublicKey, verify, type KeyObject } from "node:crypto";
import { z } from "zod";
import { safeFetch } from "../safeFetch.js";
import type { GateConfig } from "./config.js";

/** L'en-tête à nous, puis celui de Cloudflare. */
export const PASS_HEADER = "x-admin-gate";
const CLOUDFLARE_HEADER = "cf-access-jwt-assertion";

/** Un laissez-passer vaut une heure, comme la session. */
export const PASS_MAX_AGE_SECONDS = 60 * 60;
/** Écart toléré entre l'horloge de Cloudflare et la nôtre. */
const CLOCK_SKEW_SECONDS = 30;
const MAX_PASS_LENGTH = 8_192;

/** Les clés publiques sont relues au bout d'une heure, et gardées six heures au
 * plus si Cloudflare ne répond pas. Une clé inconnue les fait relire, au plus
 * une fois par minute : un faux laissez-passer ne fait pas travailler Cloudflare. */
const KEYS_FRESH_MS = 60 * 60_000;
const KEYS_MAX_AGE_MS = 6 * 60 * 60_000;
const KEYS_RETRY_MS = 60_000;
const KEYS_TIMEOUT_MS = 5_000;
const KEYS_MAX_BYTES = 64 * 1024;

export interface Pass {
  /** L'empreinte du laissez-passer entier : la session y est liée. */
  hash: string;
  /** Pays signé par Cloudflare (« FR »), ou null. */
  country: string | null;
  /** Fin de validité, en millisecondes. */
  endsAt: number;
}

export type GateAnswer =
  | { ok: true; pass: Pass }
  /** refused : pas de laissez-passer, ou faux. too_old : vrai, mais plus d'une
   * heure. unavailable : les clés publiques sont illisibles, donc rien n'est vérifié. */
  | { ok: false; why: "refused" | "too_old" | "unavailable" };

const HEADER = z.object({ alg: z.literal("RS256"), kid: z.string().min(1).max(200) });
const CLAIMS = z.object({
  iss: z.string(),
  aud: z.union([z.string(), z.array(z.string())]),
  exp: z.number().int(),
  iat: z.number().int(),
  nbf: z.number().int().optional(),
  email: z.string(),
  type: z.string().optional(),
  country: z.string().optional(),
});
const KEYS = z.object({ keys: z.array(z.object({ kid: z.string(), kty: z.literal("RSA"), n: z.string(), e: z.string() }).passthrough()).max(20) });

type KeyFetch = (url: string, host: string) => Promise<unknown>;

async function fetchKeys(url: string, host: string): Promise<unknown> {
  const response = await safeFetch(url, { allowedHosts: [host], signal: AbortSignal.timeout(KEYS_TIMEOUT_MS), headers: { accept: "application/json" } });
  const text = response.ok ? await response.text() : "";
  if (!text || text.length > KEYS_MAX_BYTES) throw new Error("Clés de la porte illisibles");
  return JSON.parse(text);
}

let cache: { team: string; keys: Map<string, KeyObject>; readAt: number } | null = null;
let lastTryAt = 0;
let reading: Promise<void> | null = null;

/** Tests seulement : oublie les clés publiques. */
export function resetGateKeys(): void {
  cache = null;
  lastTryAt = 0;
  reading = null;
}

async function readKeys(team: string, now: number, fetcher: KeyFetch): Promise<void> {
  const host = `${team}.cloudflareaccess.com`;
  const { keys } = KEYS.parse(await fetcher(`https://${host}/cdn-cgi/access/certs`, host));
  const usable = new Map<string, KeyObject>();
  for (const { kid, kty, n, e } of keys) {
    const key = createPublicKey({ key: { kty, n, e }, format: "jwk" });
    if ((key.asymmetricKeyDetails?.modulusLength ?? 0) >= 2048) usable.set(kid, key);
  }
  if (usable.size === 0) throw new Error("Aucune clé de la porte utilisable");
  cache = { team, keys: usable, readAt: now };
}

/** La clé publique `kid`, « unknown » si Cloudflare ne la donne pas, ou
 * « unavailable » quand on n'a aucune clé récente. */
async function publicKey(team: string, kid: string, now: number, fetcher: KeyFetch): Promise<KeyObject | "unknown" | "unavailable"> {
  const usable = () => (cache && cache.team === team && now - cache.readAt < KEYS_MAX_AGE_MS ? cache : null);
  const known = usable();
  const stale = !known || now - known.readAt >= KEYS_FRESH_MS || !known.keys.has(kid);
  if (stale && (reading || now - lastTryAt >= KEYS_RETRY_MS)) {
    if (!reading) {
      lastTryAt = now;
      reading = readKeys(team, now, fetcher).finally(() => {
        reading = null;
      });
    }
    await reading.catch(() => undefined);
  }
  const current = usable();
  return current ? (current.keys.get(kid) ?? "unknown") : "unavailable";
}

function decode(part: string): unknown {
  return JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
}

const refused = { ok: false, why: "refused" } as const;

export async function verifyPass(token: string | undefined, gate: GateConfig, now = Date.now(), fetcher: KeyFetch = fetchKeys): Promise<GateAnswer> {
  if (!token || token.length > MAX_PASS_LENGTH || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) return refused;
  const [head, body, signature] = token.split(".") as [string, string, string];
  let kid: string;
  try {
    kid = HEADER.parse(decode(head)).kid;
  } catch {
    return refused;
  }
  const key = await publicKey(gate.team, kid, now, fetcher);
  if (key === "unavailable") return { ok: false, why: "unavailable" };
  if (key === "unknown") return refused;
  if (!verify("RSA-SHA256", Buffer.from(`${head}.${body}`), key, Buffer.from(signature, "base64url"))) return refused;

  let claims: z.infer<typeof CLAIMS>;
  try {
    claims = CLAIMS.parse(decode(body));
  } catch {
    return refused;
  }
  const seconds = Math.floor(now / 1000);
  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (claims.iss !== `https://${gate.team}.cloudflareaccess.com` || !audiences.includes(gate.audience)) return refused;
  // « app » : l'entrée d'une personne dans une application, pas un jeton d'équipe.
  if (claims.type !== undefined && claims.type !== "app") return refused;
  if (claims.email.trim().toLowerCase() !== gate.email) return refused;
  if (claims.exp <= seconds || claims.iat > seconds + CLOCK_SKEW_SECONDS || (claims.nbf ?? 0) > seconds + CLOCK_SKEW_SECONDS) return refused;
  if (seconds - claims.iat > PASS_MAX_AGE_SECONDS) return { ok: false, why: "too_old" };

  return {
    ok: true,
    pass: {
      hash: createHash("sha256").update(token).digest("hex"),
      country: /^[A-Z]{2}$/.test(claims.country ?? "") ? claims.country! : null,
      endsAt: Math.min(claims.exp, claims.iat + PASS_MAX_AGE_SECONDS) * 1000,
    },
  };
}

/** Le laissez-passer reçu : notre en-tête d'abord, sinon celui de Cloudflare. */
export function receivedPass(headers: Record<string, string | string[] | undefined>): string | undefined {
  const value = headers[PASS_HEADER] ?? headers[CLOUDFLARE_HEADER];
  return typeof value === "string" ? value : undefined;
}
