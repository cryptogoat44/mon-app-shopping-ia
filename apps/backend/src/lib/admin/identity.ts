// L'identité de l'administrateur, vérifiée chez Supabase.
//
// PIÈGE (vérifié dans la bibliothèque) : le serveur n'a qu'un client Supabase
// commun, avec la clé du serveur (plugins/supabase.ts). Une connexion faite avec
// lui remplacerait cette clé par le jeton de l'administrateur dans TOUS les
// appels suivants, et l'app tomberait pour tous. Chaque connexion et chaque code
// prennent donc un client NEUF, avec la clé publique, jeté ensuite. Un test le
// prouve : après une connexion d'administration, une route de membre répond.
//
// Le jeton de Supabase ne quitte jamais ce fichier : gardé en mémoire seulement
// (`live`), jamais écrit, jamais envoyé à la page, qui ne reçoit qu'un numéro
// tiré au hasard. Un redémarrage du serveur ferme donc la session.
import { createHash, randomBytes } from "node:crypto";
import { createClient, type AuthError, type Factor, type SupabaseClient, type User } from "@supabase/supabase-js";
import type { FastifyInstance } from "fastify";
import { env } from "../../env.js";
import { sessionRejected } from "../../plugins/auth.js";
import type { AdminConfig } from "./config.js";
import { checkAccount } from "./store.js";

/** Supabase n'a pas répondu, ou refuse pour l'instant : rien n'est vérifié. */
export class IdentityUnavailable extends Error {}

/** Ce qui ne ressemble plus au compte réglé chez Render : tout se ferme et l'alerte part. */
export type Anomaly = "autre_compte" | "email_change" | "generateur_inconnu" | "compte_non_inscrit" | "mot_de_passe_change";

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

/** L'empreinte d'un code, pour qu'il ne serve qu'une fois (la base ne garde pas le code). */
export const codeFingerprint = (accountId: string, code: string) => sha256(`${accountId}:${code}`);

/** Un numéro de session : 32 octets au hasard. La base n'en garde que l'empreinte. */
export function newSessionToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: sha256(token) };
}

/** L'empreinte du numéro reçu, ou null s'il n'en a pas la forme. */
export function sessionTokenHash(value: unknown): string | null {
  return typeof value === "string" && /^[\w-]{43}$/.test(value) ? sha256(value) : null;
}

/** Un client neuf, qui ne garde rien et ne se renouvelle pas. */
export function freshClient(anonKey: string): SupabaseClient {
  return createClient(env.SUPABASE_URL, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false, storageKey: `admin-${randomBytes(8).toString("hex")}` },
  });
}

/** Le refus vient-il vraiment de Supabase (mauvais mot de passe, mauvais code) ?
 * Une panne ou un « trop d'essais » n'est pas une réponse : rien n'a été vérifié. */
export function clearlyRefused(error: AuthError): boolean {
  return error.status !== 429 && sessionRejected(error);
}

export interface SignedIn {
  client: SupabaseClient;
  user: User;
}

/** Le mot de passe. null : refusé. */
export async function signIn(email: string, password: string, anonKey: string): Promise<SignedIn | null> {
  const client = freshClient(anonKey);
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error) {
    if (clearlyRefused(error)) return null;
    throw new IdentityUnavailable("Connexion impossible à vérifier");
  }
  return { client, user: data.user };
}

/** Le code, contre l'un des générateurs permis. Vrai : juste, et la session de
 * ce client vaut « aal2 ». */
export async function verifyCode(client: SupabaseClient, factorIds: readonly string[], code: string): Promise<boolean> {
  let unanswered = false;
  for (const factorId of factorIds) {
    const { error } = await client.auth.mfa.challengeAndVerify({ factorId, code });
    if (!error) return (await accessLevel(client)) === "aal2";
    if (!clearlyRefused(error)) unanswered = true;
  }
  if (unanswered) throw new IdentityUnavailable("Code impossible à vérifier");
  return false;
}

/** Le niveau écrit dans un jeton de Supabase (« aal1 » : mot de passe seul,
 * « aal2 » : et un code). À ne lire que dans un jeton que Supabase vient de donner. */
export function tokenLevel(token: string): string | null {
  try {
    const claims = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")) as { aal?: unknown };
    return typeof claims.aal === "string" ? claims.aal : null;
  } catch {
    return null;
  }
}

async function accessLevel(client: SupabaseClient): Promise<string | null> {
  const { data } = await client.auth.getSession();
  return data.session ? tokenLevel(data.session.access_token) : null;
}

/** Contrôle 8 : le compte est inscrit des DEUX côtés (table admins et
 * ADMIN_ACCOUNT_ID), avec l'e-mail, les générateurs et le mot de passe réglés
 * chez Render. Un générateur de plus, même pas encore confirmé, suffit : c'est
 * ainsi que quelqu'un qui tient la boîte e-mail s'installerait. */
export async function findAnomaly(fastify: Pick<FastifyInstance, "supabaseAdmin">, user: User, config: AdminConfig): Promise<Anomaly | null> {
  if (user.id !== config.accountId) return "autre_compte";
  if (user.email?.toLowerCase() !== config.email) return "email_change";
  const factors: Factor[] = user.factors ?? [];
  if (factors.some((factor) => !config.factorIds.includes(factor.id))) return "generateur_inconnu";
  const account = await checkAccount(fastify, user.id);
  if (!account) return "compte_non_inscrit";
  if (account.passwordMark !== config.passwordMark) return "mot_de_passe_change";
  return null;
}

// ---- La session vivante, en mémoire ----

interface Live {
  tokenHash: string;
  accessToken: string;
  refreshToken: string;
}
let live: Live | null = null;

/** Garde le jeton de ce client pour la session `tokenHash`. Faux sans jeton « aal2 ». */
export async function keepLive(client: SupabaseClient, tokenHash: string): Promise<boolean> {
  const { data } = await client.auth.getSession();
  if (!data.session || tokenLevel(data.session.access_token) !== "aal2") return false;
  live = { tokenHash, accessToken: data.session.access_token, refreshToken: data.session.refresh_token };
  return true;
}

/** Ferme chez Supabase aussi : `global`, toutes les sessions du compte ; `others`,
 * toutes sauf celle-ci ; `local`, celle-ci seule. Lancé puis oublié : le site,
 * lui, est déjà fermé. */
export function revoke(fastify: Pick<FastifyInstance, "supabaseAdmin" | "log">, scope: "global" | "others" | "local", accessToken = live?.accessToken): void {
  if (!accessToken) return;
  // admin.signOut ne change pas le client commun : il ne fait qu'un appel, avec ce jeton.
  void fastify.supabaseAdmin.auth.admin.signOut(accessToken, scope).then(
    ({ error }) => {
      if (error) fastify.log.warn({ error }, "Administration : session non fermée chez Supabase");
    },
    () => fastify.log.warn("Administration : session non fermée chez Supabase")
  );
}

export function forgetLive(): void {
  live = null;
}

/** Une session que la base vient de fermer (une heure, inactivité, autre
 * laissez-passer) : son jeton est oublié et fermé chez Supabase. Rien si le
 * jeton gardé est celui d'une autre session, ouverte depuis. */
export function dropLive(fastify: Pick<FastifyInstance, "supabaseAdmin" | "log">, tokenHash: string): void {
  if (live?.tokenHash !== tokenHash) return;
  revoke(fastify, "global");
  live = null;
}

export type LiveCheck = { kind: "ok" } | { kind: "gone" } | { kind: "anomaly"; anomaly: Anomaly };

/** Contrôles 7 et 8 : le jeton gardé en mémoire est encore valable chez
 * Supabase, au niveau « aal2 », et le compte est toujours celui réglé. */
export async function checkLive(fastify: Pick<FastifyInstance, "supabaseAdmin">, tokenHash: string, config: AdminConfig): Promise<LiveCheck> {
  if (!live || live.tokenHash !== tokenHash || tokenLevel(live.accessToken) !== "aal2") return { kind: "gone" };
  const { data, error } = await fastify.supabaseAdmin.auth.getUser(live.accessToken);
  if (error) {
    if (clearlyRefused(error)) return { kind: "gone" };
    throw new IdentityUnavailable("Session impossible à vérifier");
  }
  const anomaly = await findAnomaly(fastify, data.user, config);
  return anomaly ? { kind: "anomaly", anomaly } : { kind: "ok" };
}

/** Un code pour un geste : un client neuf reprend la session, vérifie, et disparaît. */
export async function verifyGestureCode(tokenHash: string, config: AdminConfig, code: string): Promise<boolean> {
  if (!live || live.tokenHash !== tokenHash) return false;
  const client = freshClient(config.anonKey);
  const { error } = await client.auth.setSession({ access_token: live.accessToken, refresh_token: live.refreshToken });
  if (error) throw new IdentityUnavailable("Session impossible à reprendre");
  return verifyCode(client, config.factorIds, code);
}

