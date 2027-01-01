// « Données », étapes 3 et 4 du site d'administration : lire les données de
// l'app, et décider des signalements. Tous les contrôles sont dans
// lib/admin/guard.ts. Chaque lecture s'inscrit au journal AVANT d'être faite,
// avec le membre visé rangé à part ; jamais un nom, un mot cherché ni un texte.
// Sans la migration 0079 : « Pas encore en service ».
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { REPORT_REASONS } from "@monapp/shared-types";
import { env } from "../env.js";
import { parisNow } from "../lib/admin/clock.js";
import { decide, findAction, findReport, refuseRemoval, removalAsker, takeDown, undo } from "../lib/admin/data/decide.js";
import { IMAGES_PER_CALL, loadImages, offerImage, type ImageSource } from "../lib/admin/data/images.js";
import { costBlocks, emptyText, LIST_VIEWS, listOf, rowOf } from "../lib/admin/data/lists.js";
import { memberRow, memberScreen, PAGE, partScreen } from "../lib/admin/data/member.js";
import { MOTIVES, type Motive } from "../lib/admin/data/motives.js";
import { objectScreen } from "../lib/admin/data/objects.js";
import { emailOf, findMembers, memberByEmail, namedMembers, readCosts, readLines, readLock, readMember, recentMembers, type Cursor } from "../lib/admin/data/store.js";
import { LISTS, OBJECTS, PARTS, type Block, type Row, type Screen } from "../lib/admin/data/view.js";
import * as say from "../lib/admin/data/words.js";
import { adminRoute, AdminRefusal, type AdminContext } from "../lib/admin/guard.js";
import { readNumbers } from "../lib/admin/store.js";

const LISTING = { hour: 60, day: 300 };
const OPENING = { hour: 30, day: 100 };
const READING = { hour: 120, day: 400 };
const DECIDING = { hour: 60, day: 200 };
const RECENT = 3;

const ID = z.guid().transform((id) => id.toLowerCase());
/** Un identifiant de la base, ou le numéro d'un abonnement chez Apple. */
const REF = z.string().regex(/^(?:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|\d{1,40})$/);
const CODE = z.string().optional();
const MOTIVE = z.enum(Object.keys(MOTIVES) as [Motive, ...Motive[]]);
const CURSOR = z.object({ at: z.iso.datetime({ offset: true }), ref: z.string().min(1).max(60) }).strict();
const NAMES = Object.keys(LISTS) as [keyof typeof LISTS, ...(keyof typeof LISTS)[]];

const invalid = () => new AdminRefusal(400, "invalid_body");
const gone = () => new AdminRefusal(404, "not_found");

export default async function adminDonneesRoutes(fastify: FastifyInstance) {
  type Here = Pick<AdminContext<unknown, "session">, "session" | "line">;

  // ---- Ce qui part vers la page : des jetons, jamais l'adresse d'une image ----
  const token = ({ session }: Here, source: ImageSource | null | undefined) => (source ? offerImage(session.id, source) : null);
  const rowsView = (here: Here, rows: Row[]) => rows.map((row) => ({ ...row, ...(row.image === undefined ? {} : { image: token(here, row.image) }) }));
  const blocksView = (here: Here, blocks: Block[]) =>
    blocks.map((block) => {
      if (block.type === "rows") return { ...block, rows: rowsView(here, block.rows) };
      if (block.type === "image") return { type: block.type, round: block.round === true, image: token(here, block.source) };
      return block;
    });
  const screenView = (here: Here, screen: Screen, next: Cursor | null = null) => ({ ...screen, portrait: token(here, screen.portrait), blocks: blocksView(here, screen.blocks), next, line: here.line });
  const today = () => parisNow(Date.now()).day;

  // ---- L'accueil : trois noms déjà lus, et des nombres ----
  adminRoute(fastify, {
    path: "/donnees/accueil",
    action: "donnees",
    access: "session",
    level: 0,
    limit: { hour: 240, day: 1_500 },
    journal: { none: "des nombres, et les trois dernières fiches ouvertes, déjà inscrites" },
    body: z.object({}).strict(),
    handler: async (context) => {
      // Sans la migration 0079, cette lecture à vide le dit : « Pas encore en service ».
      const [, numbers, recent] = await Promise.all([readLock(fastify, "removal", "0"), readNumbers(fastify, env.SERPAPI_RENEWAL_DAY), context.session.readOnly ? [] : recentMembers(fastify, RECENT)]);
      return context.reply.send({
        readOnly: context.session.readOnly,
        recent: rowsView(context, recent.map((member) => ({ ...memberRow(member, Date.now()), image: member.avatar_url ? { url: member.avatar_url } : null }))),
        lists: LIST_VIEWS,
        reports: numbers.reports,
        removals: numbers.removals,
        motives: MOTIVES,
      });
    },
  });

  // ---- Chercher un membre : jamais le mot cherché au journal ----
  const found = async (context: Here & Pick<AdminContext<unknown, "session">, "reply">, members: Awaited<ReturnType<typeof findMembers>>) =>
    context.reply.send({ rows: rowsView(context, members.map((member) => ({ ...memberRow(member, Date.now()), image: member.avatar_url ? { url: member.avatar_url } : null }))), line: context.line });

  adminRoute(fastify, {
    path: "/donnees/chercher",
    action: "recherche_pseudo",
    access: "session",
    level: 1,
    limit: READING,
    journal: true,
    reads: true,
    body: z.object({ start: z.string().trim().toLowerCase().regex(/^[a-z0-9_]{3,20}$/) }).strict(),
    handler: async (context) => found(context, await findMembers(fastify, context.body.start)),
  });

  adminRoute(fastify, {
    path: "/donnees/chercher-email",
    action: "recherche_email",
    access: "session",
    level: 2,
    limit: { hour: 10, day: 30 },
    journal: true,
    reads: true,
    body: z.object({ email: z.string().trim().toLowerCase().max(320).pipe(z.email()), motive: MOTIVE, code: CODE }).strict(),
    // Le membre se cherche avant le code, pour l'inscrire au journal ; la réponse, elle, ne part qu'après.
    prepare: ({ body }) => memberByEmail(fastify, body.email),
    note: ({ body }, member) => ({ reason: body.motive, newValue: member ? "trouve" : "aucun", targetUserId: member }),
    handler: async (context, member) => found(context, member ? await namedMembers(fastify, [member]) : []),
  });

  // ---- Une page d'une liste ----
  adminRoute(fastify, {
    path: "/donnees/liste",
    action: "liste_ouverte",
    access: "session",
    level: 1,
    limit: LISTING,
    journal: true,
    reads: true,
    body: z
      .object({ list: z.enum(NAMES), filter: z.string(), before: CURSOR.nullish() })
      .strict()
      .refine(({ list, filter }) => (LISTS[list] as readonly string[]).includes(filter)),
    note: ({ body }) => ({ oldValue: body.list, newValue: body.filter }),
    handler: async (context) => {
      const { list, filter, before } = context.body;
      const now = Date.now();
      if (list === "costs") {
        const day = filter === "this" ? today() : new Date(Date.parse(`${today().slice(0, 7)}-01T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
        return context.reply.send({ blocks: blocksView(context, costBlocks(await readCosts(fastify, day))), month: say.month(new Date(`${day}T12:00:00Z`)), next: null, line: context.line });
      }
      const asked = listOf(list, filter);
      const lines = await readLines(fastify, asked.list, { filter: asked.filter, before: before ?? null, limit: PAGE + 1 });
      const shown = lines.slice(0, PAGE);
      const last = shown.at(-1);
      return context.reply.send({
        rows: rowsView(context, shown.map((line) => rowOf(asked.list, line, false, now))),
        empty: emptyText(list, filter),
        next: lines.length > PAGE && last ? { at: last.at, ref: last.ref } : null,
        line: context.line,
      });
    },
  });

  // ---- La fiche d'un membre, puis ses parties ----
  const known = async (member: string): Promise<string> => {
    if ((await namedMembers(fastify, [member])).length === 0) throw gone();
    return member;
  };

  adminRoute(fastify, {
    path: "/donnees/fiche",
    action: "fiche_ouverte",
    access: "session",
    level: 1,
    limit: OPENING,
    journal: true,
    reads: true,
    body: z.object({ member: ID }).strict(),
    prepare: ({ body }) => known(body.member),
    note: (_context, member) => ({ targetUserId: member }),
    handler: async (context, id) => {
      const member = await readMember(fastify, id);
      if (!member) throw gone();
      return context.reply.send(screenView(context, memberScreen(member, Date.now())));
    },
  });

  adminRoute(fastify, {
    path: "/donnees/partie",
    action: "partie_ouverte",
    access: "session",
    level: 1,
    limit: READING,
    journal: true,
    reads: true,
    body: z
      .object({ member: ID, part: z.enum(PARTS), about: z.string().regex(/^[a-z_]{2,40}$/).optional(), before: CURSOR.nullish(), motive: MOTIVE.optional(), code: CODE })
      .strict()
      .refine(({ part, motive }) => part !== "tryons" || motive !== undefined),
    prepare: ({ body }) => known(body.member),
    // Les essayages disent quelque chose du corps d'une personne : un motif et un code.
    raise: ({ body }) => body.part === "tryons",
    note: ({ body }, member) => ({ oldValue: body.part, newValue: body.about ?? null, reason: body.motive ?? null, targetUserId: member }),
    handler: async (context, id) => {
      const { part, about, before } = context.body;
      const member = await readMember(fastify, id);
      if (!member) throw gone();
      const { screen, next } = await partScreen(fastify, member, part, { ...(about ? { about } : {}), before: before ?? null, today: today() }, Date.now());
      return context.reply.send(screenView(context, screen, next));
    },
  });

  // ---- Une chose : sous clé, seule son enveloppe s'affiche ----
  adminRoute(fastify, {
    path: "/donnees/objet",
    action: "objet_ouvert",
    access: "session",
    level: 1,
    limit: READING,
    journal: true,
    reads: true,
    body: z.object({ kind: z.enum(OBJECTS), ref: REF, unlock: z.boolean().optional(), motive: MOTIVE.optional(), code: CODE }).strict(),
    prepare: async ({ body }) => {
      const lock = await readLock(fastify, body.kind, body.ref);
      if (!lock) throw gone();
      if (lock.locked === "private" && body.unlock && !body.motive) throw invalid();
      return lock;
    },
    raise: ({ body }, { locked }) => locked !== null && body.unlock === true,
    note: ({ body }, { member, locked }) => ({
      oldValue: locked && !body.unlock ? `${body.kind}_enveloppe` : body.kind,
      newValue: body.ref,
      reason: locked && body.unlock ? (body.motive ?? "signalement") : null,
      targetUserId: member,
    }),
    handler: async (context, { locked }) => {
      const { kind, ref, unlock } = context.body;
      const screen = await objectScreen(fastify, kind, ref, locked !== null && !unlock, Date.now());
      if (!screen) throw gone();
      return context.reply.send(screenView(context, screen));
    },
  });

  // ---- Une adresse e-mail, une à la fois ----
  adminRoute(fastify, {
    path: "/donnees/email",
    action: "email_affiche",
    access: "session",
    level: 2,
    limit: { hour: 10, day: 30 },
    journal: true,
    reads: true,
    body: z
      .object({ of: z.enum(["member", "removal"]), ref: ID, motive: MOTIVE.optional(), code: CODE })
      .strict()
      .refine(({ of, motive }) => of === "removal" || motive !== undefined),
    prepare: async ({ body }) => {
      if (body.of === "member") return known(body.ref);
      if (!(await readLock(fastify, "removal", body.ref))) throw gone();
      return null;
    },
    note: ({ body }, member) => ({ oldValue: body.of, newValue: member ? null : body.ref, reason: body.motive ?? "demande_retrait", targetUserId: member }),
    handler: async (context, member) => {
      const shown = member ? { name: null, email: await emailOf(fastify, member) } : await removalAsker(fastify, context.body.ref);
      return context.reply.send({ ...shown, line: context.line });
    },
  });

  // ---- Les images d'un écran déjà inscrit au journal ----
  adminRoute(fastify, {
    path: "/donnees/images",
    action: "images",
    access: "session",
    level: 0,
    limit: { hour: 900, day: 5_000 },
    journal: { none: "les images d'un écran ou d'une liste déjà inscrits ; le jeton ne vaut que pour cette session" },
    body: z.object({ images: z.array(z.guid()).min(1).max(IMAGES_PER_CALL) }).strict(),
    handler: async ({ reply, body, session }) => reply.send({ images: await loadImages(fastify, session.id, body.images) }),
  });

  // ---- Décider ----
  /** Ce que vise ce signalement, lu dans la base : jamais ce que la page dirait. */
  const reported = async ({ body }: { body: { report: string } }) => {
    const [lock, target] = await Promise.all([readLock(fastify, "report", body.report), findReport(fastify, body.report)]);
    if (!lock || !target) throw gone();
    return { ...target, member: lock.member };
  };

  adminRoute(fastify, {
    path: "/moderation/decider",
    action: "decision",
    access: "session",
    level: 2,
    limit: DECIDING,
    journal: true,
    body: z
      .object({ report: ID, action: z.enum(["dismiss", "hide"]), reason: z.enum(REPORT_REASONS).optional(), code: CODE })
      .strict()
      .refine(({ action, reason }) => action === "dismiss" || reason !== undefined),
    prepare: reported,
    note: ({ body }, target) => ({ oldValue: `${body.action}_${target.type}`, newValue: body.report, reason: body.reason ?? null, targetUserId: target.member }),
    handler: async ({ reply, body, site, line }, { type, ref }) =>
      reply.send({ filesPending: await decide(fastify, site.config.accountId, { action: body.action, type, ref, reason: body.action === "hide" ? body.reason! : null }), line }),
  });

  adminRoute(fastify, {
    path: "/moderation/suspendre",
    action: "suspension",
    access: "session",
    level: "each_time",
    limit: { hour: 20, day: 60 },
    journal: true,
    body: z.object({ report: ID, reason: z.enum(REPORT_REASONS), code: CODE }).strict(),
    prepare: reported,
    note: ({ body }, target) => ({ oldValue: target.type, newValue: body.report, reason: body.reason, targetUserId: target.member }),
    handler: async ({ reply, body, site, line }, { type, ref }) => reply.send({ filesPending: await decide(fastify, site.config.accountId, { action: "suspend", type, ref, reason: body.reason }), line }),
  });

  adminRoute(fastify, {
    path: "/moderation/annuler",
    action: "decision_annulee",
    access: "session",
    level: 2,
    limit: DECIDING,
    journal: true,
    body: z.object({ action: ID, code: CODE }).strict(),
    prepare: async ({ body }) => {
      const action = await findAction(fastify, body.action);
      if (!action) throw gone();
      return action;
    },
    note: (_context, action) => ({ oldValue: `${action.action}_${action.target_type}`, newValue: action.id, targetUserId: action.target_user_id }),
    handler: async ({ reply, site, line }, action) => reply.send({ filesPending: await undo(fastify, site.config.accountId, action.id), line }),
  });

  // ---- Les demandes de retrait d'une image ----
  const asked = async ({ body }: { body: { request: string } }) => {
    if (!(await readLock(fastify, "removal", body.request))) throw gone();
  };

  adminRoute(fastify, {
    path: "/moderation/retrait",
    action: "photo_retiree",
    access: "session",
    level: 2,
    limit: DECIDING,
    journal: true,
    body: z.object({ request: ID, type: z.enum(["post", "piece", "message", "collection", "user"]), ref: ID, code: CODE }).strict(),
    prepare: asked,
    note: ({ body }) => ({ oldValue: body.type, newValue: body.request, reason: "demande_retrait" }),
    handler: async ({ reply, body, site, line }) => reply.send({ filesPending: await takeDown(fastify, site.config.accountId, body.request, { type: body.type, ref: body.ref }), line }),
  });

  adminRoute(fastify, {
    path: "/moderation/refus",
    action: "retrait_refuse",
    access: "session",
    level: 2,
    limit: DECIDING,
    journal: true,
    body: z.object({ request: ID, answer: z.string().trim().min(1).max(1_000), code: CODE }).strict(),
    prepare: asked,
    note: ({ body }) => ({ newValue: body.request, reason: "demande_retrait" }),
    handler: async ({ reply, body, site, line }) => {
      await refuseRemoval(fastify, site.config.accountId, body.request, body.answer);
      return reply.send({ filesPending: false, line });
    },
  });
}
