// Le site d'administration, étape 1 : la porte, « Aujourd'hui », « Sécurité ».
// Éteint par défaut (ADMIN_SITE_ENABLED) : ses adresses répondent « introuvable ».
// Tous les contrôles sont dans lib/admin/guard.ts ; ici, seulement ce que fait
// chaque route une fois la porte passée. Aucune réponse ne contient un jeton de
// Supabase, ni un e-mail, ni le nom d'un membre.
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { env } from "../env.js";
import { absenceActive } from "../lib/admin/absence.js";
import { absenceAlert, journalAlert, sendAdminAlert, sessionAlert } from "../lib/admin/alerts.js";
import { addDays, parisNow } from "../lib/admin/clock.js";
import { countedAttempt } from "../lib/admin/codes.js";
import { ADMIN_API_PREFIX } from "../lib/admin/config.js";
import { journalSentence } from "../lib/admin/data/journal.js";
import { monthCosts } from "../lib/admin/data/store.js";
import { countryName } from "../lib/admin/device.js";
import { ADMIN_PREFLIGHT, adminRoute, attemptRefusal, closeForAnomaly, refuse, type AdminContext } from "../lib/admin/guard.js";
import { codeFingerprint, findAnomaly, forgetLive, IdentityUnavailable, keepLive, newSessionToken, revoke, signIn, verifyCode, type Anomaly, type SignedIn } from "../lib/admin/identity.js";
import { removalHoursLeft, reportHoursLeft, searchClosesInDays, searchState, waitingView } from "../lib/admin/numbers.js";
import { PAGE_FINGERPRINT } from "../lib/admin/pageFingerprint.js";
import { isStoppedInMemory } from "../lib/admin/stopFlag.js";
import { checkJournal, closeSessions, openSession, readJournal, readJournalMembers, readLastVisit, readNumbers, sessionIsOpen, setAbsence, type AdminNumbers } from "../lib/admin/store.js";
import { BRAND } from "../lib/brand.js";
import { GENERIC_CLIENT_ERROR } from "../lib/messages.js";

const NOTHING = z.object({}).loose();
const JOURNAL_PAGE = 50;
/** Deux mois d'absence au plus, comme dans la base. */
const ABSENCE_MAX_DAYS = 62;

let journalAlertedOn = "";

/** Ce que la page montre de la session ouverte. */
function sessionView({ session, actor }: Pick<AdminContext<unknown, "session">, "session" | "actor">) {
  return { openedAt: session.openedAt, expiresAt: session.expiresAt, readOnly: session.readOnly, device: actor.device, country: countryName(actor.country) };
}

export default async function adminRoutes(fastify: FastifyInstance) {
  // Aucune autre origine que la page : la demande d'autorisation d'un navigateur
  // (« preflight ») reçoit la même réponse qu'une adresse inconnue.
  fastify.route({
    method: "OPTIONS",
    url: `${ADMIN_API_PREFIX}/*`,
    config: { cors: false, adminRoute: ADMIN_PREFLIGHT },
    handler: async (_request, reply) => reply.code(404).send({ error: "Not Found", message: GENERIC_CLIENT_ERROR, statusCode: 404 }),
  });

  // ---- Ce que montre la porte seule : des nombres, et pourquoi c'est fermé ----
  adminRoute(fastify, {
    path: "/etat",
    action: "etat",
    access: "status",
    level: 0,
    limit: { hour: 240, day: 1_500 },
    journal: { none: "des nombres, sans membre ni contenu" },
    body: NOTHING,
    handler: async ({ reply, site, entered, databaseError, pass }) => {
      const now = Date.now();
      const base = { brand: BRAND, now: new Date(now).toISOString(), passEndsAt: new Date(pass.endsAt).toISOString(), numbers: null, search: null };
      if (databaseError) return { ...base, mode: databaseError === "absent" ? "not_ready" : "database_down" };
      if (site.kind === "missing") return { ...base, mode: "settings", missing: site.missing };
      if (site.kind === "enroll") return { ...base, mode: "enroll", until: new Date(site.until).toISOString() };
      if (isStoppedInMemory() || entered?.verdict === "stopped") return { ...base, mode: "stopped" };
      const locked = entered?.verdict === "locked";
      let numbers: AdminNumbers;
      try {
        numbers = await readNumbers(fastify, env.SERPAPI_RENEWAL_DAY);
      } catch {
        return { ...base, mode: "database_down" };
      }
      return reply.send({
        ...base,
        mode: locked ? "locked" : "open",
        until: locked ? entered.locked_until : null,
        numbers: {
          reports: numbers.reports,
          reportHoursLeft: reportHoursLeft(numbers.oldest_report, now),
          removals: numbers.removals,
          removalHoursLeft: removalHoursLeft(numbers.removal_due, now),
          ...waitingView(numbers, now),
          searchClosesInDays: searchClosesInDays(numbers, env.SERPAPI_MONTHLY_CAP, now),
        },
        search: await searchState(fastify, numbers, now),
      });
    },
  });

  // ---- Ouvrir une session : mot de passe et code ----
  adminRoute(fastify, {
    path: "/session/ouvrir",
    action: "connexion",
    access: "login",
    level: 0,
    limit: { hour: 15, day: 50 },
    journal: { elsewhere: "admin_open_session, et admin_attempt_failed pour un refus" },
    body: z.object({ password: z.string().min(1).max(200), code: z.string().regex(/^\d{6}$/) }).strict(),
    handler: async ({ reply, body, pass, actor, site }) => {
      const { config } = site;
      const state: { signed: SignedIn | null; anomaly: Anomaly | null } = { signed: null, anomaly: null };
      const attempt = await countedAttempt(fastify, {
        action: "connexion",
        actor,
        codeHash: codeFingerprint(config.accountId, body.code),
        check: async () => {
          state.signed = await signIn(config.email, body.password, config.anonKey);
          if (!state.signed) return false;
          state.anomaly = await findAnomaly(fastify, state.signed.user, config);
          return state.anomaly === null && (await verifyCode(state.signed.client, config.factorIds, body.code));
        },
      });
      const { signed, anomaly } = state;
      const token = signed ? (await signed.client.auth.getSession()).data.session?.access_token : undefined;
      if (anomaly) await closeForAnomaly(fastify, config, anomaly, token);
      if (attempt.kind !== "right") {
        // Mot de passe juste, code faux : la connexion commencée chez Supabase se
        // ferme, elle seule. Une session déjà ouverte n'en souffre pas.
        if (!anomaly) revoke(fastify, "local", token);
        throw attemptRefusal(attempt);
      }
      if (!signed) throw new IdentityUnavailable("Connexion sans compte");

      // L'alerte part AVANT l'ouverture : sans alerte confirmée, lecture seule.
      const alerted = await sendAdminAlert(fastify, config, sessionAlert(actor.device, actor.country, await sessionIsOpen(fastify, Date.now())));
      const session = newSessionToken();
      if (!(await keepLive(signed.client, session.hash))) throw new IdentityUnavailable("Session sans niveau aal2");
      let opened: Awaited<ReturnType<typeof openSession>> = null;
      try {
        opened = await openSession(fastify, session.hash, pass.hash, config.accountId, actor, !alerted);
      } finally {
        // Fermé entre-temps, ou base muette : rien ne reste ouvert chez Supabase.
        if (!opened) {
          revoke(fastify, "global");
          forgetLive();
        }
      }
      if (!opened) return refuse(reply, 423, "stopped");
      revoke(fastify, "others");
      return reply.send({
        token: session.token,
        session: { openedAt: opened.openedAt, expiresAt: opened.expiresAt, readOnly: !alerted, device: actor.device, country: countryName(actor.country) },
      });
    },
  });

  // ---- « Aujourd'hui », session ouverte ----
  adminRoute(fastify, {
    path: "/aujourdhui",
    action: "aujourdhui",
    access: "session",
    level: 0,
    limit: { hour: 240, day: 1_500 },
    journal: { none: "des nombres et des dates, sans membre ni contenu" },
    body: NOTHING,
    handler: async (context) => {
      const now = Date.now();
      const [numbers, visit, costs] = await Promise.all([readNumbers(fastify, env.SERPAPI_RENEWAL_DAY), readLastVisit(fastify, context.session.id, now), monthCosts(fastify, now)]);
      const closes = searchClosesInDays(numbers, env.SERPAPI_MONTHLY_CAP, now);
      const { previous, refusals } = visit;
      return context.reply.send({
        now: new Date(now).toISOString(),
        session: sessionView(context),
        version: env.RENDER_GIT_COMMIT,
        reports: { count: numbers.reports, oldest: numbers.oldest_report, hoursLeft: reportHoursLeft(numbers.oldest_report, now) },
        removals: { count: numbers.removals, hoursLeft: removalHoursLeft(numbers.removal_due, now) },
        ...waitingView(numbers, now),
        search: {
          state: await searchState(fastify, numbers, now),
          closesInDays: closes,
          closesOn: closes === null ? null : addDays(parisNow(now).day, closes),
          used: numbers.month_calls,
          cap: env.SERPAPI_MONTHLY_CAP,
          perDay: Math.round(numbers.week_calls / Math.max(numbers.week_days, 1)),
          usedToday: numbers.day_calls,
          dailyCap: env.SERPAPI_DAILY_CAP,
          renewsOn: numbers.next_renewal,
        },
        // « Données » (migration 0079) ; null : pas encore en service.
        service: costs && { failuresToday: costs.failures_today, tryonUsd: costs.tryon_usd },
        lastVisit: {
          session: previous ? { openedAt: previous.opened_at, closedAt: previous.closed_at, device: previous.device, country: countryName(previous.country) } : null,
          refusedSince: refusals.filter((at) => !previous || at > previous.opened_at).length,
          refusedThisWeek: refusals,
        },
      });
    },
  });

  // ---- « Sécurité » : la session, le mode absence et le journal ----
  adminRoute(fastify, {
    path: "/journal",
    action: "journal",
    access: "session",
    level: 0,
    limit: { hour: 240, day: 1_500 },
    journal: { none: "des gestes et des lectures déjà inscrits, avec le pseudo du membre visé, rien d'autre de lui" },
    body: z.object({ kind: z.enum(["g", "c", "l"]).nullish(), before: z.number().int().positive().nullish() }).strict(),
    handler: async (context) => {
      const { body, entered } = context;
      const [rows, check] = await Promise.all([
        readJournal(fastify, { before: body.before ?? null, kind: body.kind ?? null, limit: JOURNAL_PAGE + 1 }),
        checkJournal(fastify),
      ]);
      const shown = rows.slice(0, JOURNAL_PAGE);
      // Session en lecture seule (aucune alerte confirmée) : aucun pseudo.
      const members = context.session.readOnly ? null : await readJournalMembers(fastify, shown.map((row) => row.n));
      const today = parisNow(Date.now()).day;
      if (!check.complete && journalAlertedOn !== today) {
        journalAlertedOn = today;
        void sendAdminAlert(fastify, context.site.config, journalAlert());
      }
      return context.reply.send({
        now: new Date().toISOString(),
        session: sessionView(context),
        version: env.RENDER_GIT_COMMIT,
        pageFingerprint: PAGE_FINGERPRINT,
        absence: { active: absenceActive(entered!.absence_since, entered!.absence_until), until: entered!.absence_until },
        complete: check.complete,
        first: check.first_n,
        last: check.last_n,
        lines: shown.map((row) => ({
          n: row.n,
          text: journalSentence(row, members ? (members.has(row.n) ? (members.get(row.n) ?? "Sans pseudo") : null) : undefined),
          at: row.at,
          kind: row.kind,
          action: row.action,
          outcome: row.outcome,
          reason: row.reason,
          newValue: row.new_value,
          codeAsked: row.code_asked,
          device: row.device,
          country: countryName(row.country),
          about: row.about,
        })),
        more: rows.length > JOURNAL_PAGE,
      });
    },
  });

  // ---- « Fermer toutes mes sessions » ----
  adminRoute(fastify, {
    path: "/session/fermer-tout",
    action: "fermer_tout",
    access: "session",
    level: 1,
    limit: { hour: 30, day: 100 },
    journal: { elsewhere: "admin_close_sessions écrit la ligne dans la même transaction" },
    whenReadOnly: true,
    closesOnly: true,
    body: NOTHING,
    handler: async ({ reply }) => {
      await closeSessions(fastify, "par_vous", true);
      revoke(fastify, "global");
      forgetLive();
      return reply.send({ closed: true });
    },
  });

  // ---- Le mode absence : un code à chaque fois ----
  adminRoute(fastify, {
    path: "/absence",
    action: "mode_absence",
    access: "session",
    level: "each_time",
    // Deux gestes par heure et cinq par jour, plus autant de codes mal tapés : ils
    // comptent aussi.
    limit: { hour: 4, day: 10 },
    journal: true,
    body: z
      .object({ until: z.iso.date().nullable(), code: z.string().optional() })
      .strict()
      .refine(({ until }) => {
        const today = parisNow(Date.now()).day;
        return until === null || (until > today && until <= addDays(today, ABSENCE_MAX_DAYS));
      }),
    note: ({ body, entered }) => ({
      oldValue: absenceActive(entered!.absence_since, entered!.absence_until) ? (entered!.absence_until ?? "allume") : "eteint",
      newValue: body.until ?? "eteint",
    }),
    handler: async ({ reply, body, site }) => {
      await setAbsence(fastify, body.until);
      void sendAdminAlert(fastify, site.config, absenceAlert(body.until));
      return reply.send({ until: body.until });
    },
  });
}
