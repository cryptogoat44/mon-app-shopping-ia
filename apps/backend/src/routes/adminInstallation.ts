// L'installation des codes : la première fois, ou pour changer de mot de passe
// ou d'iPhone. Elle ne s'ouvre que derrière la porte, pendant les deux heures au
// plus écrites dans ADMIN_ENROLL_UNTIL, pour le seul compte ADMIN_ACCOUNT_ID ;
// le site lui-même est alors fermé. Elle rend les valeurs à recopier chez Render
// (ADMIN_FACTOR_IDS, ADMIN_PASSWORD_MARK) : aucune n'est un secret.
//
// Si le compte a déjà une application de codes, un code de celle-ci est exigé :
// qui tient la boîte e-mail et le mot de passe n'en installe pas une autre.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { installAlert, sendAdminAlert } from "../lib/admin/alerts.js";
import { countedAttempt } from "../lib/admin/codes.js";
import { alertTarget } from "../lib/admin/config.js";
import { AdminRefusal, adminRoute, attemptRefusal, SESSION_HEADER } from "../lib/admin/guard.js";
import { clearlyRefused, codeFingerprint, IdentityUnavailable, newSessionToken, revoke, sessionTokenHash, signIn, verifyCode } from "../lib/admin/identity.js";
import { checkAccount, codeRight } from "../lib/admin/store.js";

const LIMIT = { hour: 20, day: 40 };
/** Le mot de passe du compte : long, il ne se tape que quelques fois par jour. */
export const PASSWORD_MIN_LENGTH = 16;

/** L'installation en cours : une seule, en mémoire, jamais écrite. */
let current: { tokenHash: string; passHash: string; client: SupabaseClient; until: number } | null = null;

/** Tests seulement. */
export function resetInstallation(): void {
  current = null;
}

function opened(request: FastifyRequest, passHash: string): SupabaseClient {
  const hash = sessionTokenHash(request.headers[SESSION_HEADER]);
  if (!current || !hash || hash !== current.tokenHash || passHash !== current.passHash || Date.now() >= current.until) throw new AdminRefusal(401, "session");
  return current.client;
}

async function factorsOf(client: SupabaseClient) {
  const { data, error } = await client.auth.getUser();
  if (error) {
    if (clearlyRefused(error)) throw new AdminRefusal(401, "session");
    throw new IdentityUnavailable("Applications de codes illisibles");
  }
  return data.user.factors ?? [];
}

/** Ce qu'il faut recopier chez Render. */
async function values(fastify: FastifyInstance, client: SupabaseClient, accountId: string) {
  const [factors, account] = await Promise.all([factorsOf(client), checkAccount(fastify, accountId)]);
  return {
    registered: account !== null,
    passwordMark: account?.passwordMark ?? null,
    factors: factors.filter((factor) => factor.status === "verified").map((factor) => ({ id: factor.id, addedAt: factor.created_at })),
  };
}

function tell(fastify: FastifyInstance, what: Parameters<typeof installAlert>[0]): void {
  const target = alertTarget();
  if (target) void sendAdminAlert(fastify, target, installAlert(what));
}

const JOURNAL_BY_DATABASE = { elsewhere: "un refus : admin_attempt_failed ; une réussite ne change rien" };

export default async function adminInstallationRoutes(fastify: FastifyInstance) {
  adminRoute(fastify, {
    path: "/installation/ouvrir",
    action: "installation",
    access: "enroll",
    level: 0,
    limit: LIMIT,
    journal: JOURNAL_BY_DATABASE,
    // Code absent : la toute première fois seulement. S'il en fallait un, la
    // réponse est la même que pour un mauvais mot de passe.
    body: z.object({ password: z.string().min(1).max(200), code: z.string().regex(/^\d{6}$/).nullish() }).strict(),
    handler: async ({ reply, body, pass, actor, site }) => {
      const { config } = site;
      const state: { client: SupabaseClient | null } = { client: null };
      const attempt = await countedAttempt(fastify, {
        action: "installation",
        actor,
        codeHash: body.code ? codeFingerprint(config.accountId, body.code) : null,
        evenStopped: true,
        check: async () => {
          const signed = await signIn(config.email, body.password, config.anonKey);
          if (!signed) return false;
          state.client = signed.client;
          if (signed.user.id !== config.accountId) return false;
          const verified = (signed.user.factors ?? []).filter((factor) => factor.status === "verified").map((factor) => factor.id);
          return verified.length === 0 || (body.code ? verifyCode(signed.client, verified, body.code) : false);
        },
      });
      const { client } = state;
      if (attempt.kind !== "right" || !client) {
        if (client) revoke(fastify, "local", (await client.auth.getSession()).data.session?.access_token);
        throw attempt.kind === "right" ? new IdentityUnavailable("Connexion sans compte") : attemptRefusal(attempt);
      }
      await codeRight(fastify, null, false);
      const session = newSessionToken();
      current = { tokenHash: session.hash, passHash: pass.hash, client, until: site.until };
      return reply.send({ token: session.token, ...(await values(fastify, client, config.accountId)) });
    },
  });

  // Prépare une application de codes : son secret s'affiche une seule fois. Elle
  // ne compte qu'une fois confirmée par un premier code.
  adminRoute(fastify, {
    path: "/installation/preparer",
    action: "installation_preparer",
    access: "enroll",
    level: 0,
    limit: LIMIT,
    journal: { none: "rien n'est encore ajouté au compte" },
    body: z.object({}).strict(),
    handler: async ({ request, reply, pass }) => {
      const client = opened(request, pass.hash);
      // Un essai abandonné laisserait un générateur inconnu, qui fermerait le site.
      for (const factor of await factorsOf(client)) if (factor.status !== "verified") await client.auth.mfa.unenroll({ factorId: factor.id });
      const { data, error } = await client.auth.mfa.enroll({ factorType: "totp", issuer: "Administration", friendlyName: `Codes ${new Date().toISOString()}` });
      if (error) {
        if (clearlyRefused(error)) throw new AdminRefusal(409, "enroll_refused");
        throw new IdentityUnavailable("Application de codes impossible à préparer");
      }
      return reply.send({ factorId: data.id, secret: data.totp.secret, uri: data.totp.uri });
    },
  });

  adminRoute(fastify, {
    path: "/installation/confirmer",
    action: "generateur_ajoute",
    access: "enroll",
    level: 0,
    limit: LIMIT,
    journal: true,
    body: z.object({ factorId: z.guid(), code: z.string().regex(/^\d{6}$/) }).strict(),
    handler: async ({ request, reply, body, pass, actor, site }) => {
      const client = opened(request, pass.hash);
      const attempt = await countedAttempt(fastify, {
        action: "installation",
        actor,
        codeHash: codeFingerprint(site.config.accountId, body.code),
        evenStopped: true,
        check: () => verifyCode(client, [body.factorId], body.code),
      });
      if (attempt.kind !== "right") throw attemptRefusal(attempt);
      await codeRight(fastify, null, false);
      tell(fastify, "generateur_ajoute");
      return reply.send(await values(fastify, client, site.config.accountId));
    },
  });

  // L'ancien iPhone : son application ne doit plus ouvrir. Jamais la dernière.
  adminRoute(fastify, {
    path: "/installation/retirer",
    action: "generateur_retire",
    access: "enroll",
    level: 0,
    limit: LIMIT,
    journal: true,
    body: z.object({ factorId: z.guid() }).strict(),
    handler: async ({ request, reply, body, pass, site }) => {
      const client = opened(request, pass.hash);
      const others = (await factorsOf(client)).filter((factor) => factor.status === "verified" && factor.id !== body.factorId);
      if (others.length === 0) throw new AdminRefusal(409, "last_factor");
      const { error } = await client.auth.mfa.unenroll({ factorId: body.factorId });
      if (error) {
        if (clearlyRefused(error)) throw new AdminRefusal(409, "enroll_refused");
        throw new IdentityUnavailable("Application de codes impossible à retirer");
      }
      tell(fastify, "generateur_retire");
      return reply.send(await values(fastify, client, site.config.accountId));
    },
  });

  adminRoute(fastify, {
    path: "/installation/mot-de-passe",
    action: "mot_de_passe_change",
    access: "enroll",
    level: 0,
    limit: { hour: 5, day: 10 },
    journal: true,
    body: z.object({ password: z.string().min(PASSWORD_MIN_LENGTH).max(72) }).strict(),
    handler: async ({ request, reply, body, pass, site }) => {
      const client = opened(request, pass.hash);
      const { error } = await client.auth.updateUser({ password: body.password });
      if (error) {
        if (clearlyRefused(error)) throw new AdminRefusal(409, "password_refused");
        throw new IdentityUnavailable("Mot de passe impossible à changer");
      }
      tell(fastify, "mot_de_passe_change");
      return reply.send(await values(fastify, client, site.config.accountId));
    },
  });
}
