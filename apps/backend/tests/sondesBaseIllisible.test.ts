import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import rateLimitPlugin from "../src/plugins/rateLimit.js";
import moderationPlugin from "../src/plugins/moderation.js";
import accountRoutes from "../src/routes/account.js";
import conversationsRoutes from "../src/routes/conversations.js";
import { brandShopColumnReady, resetBrandShopColumnProbe } from "../src/lib/brandShopColumn.js";
import { collectionModerationReady, resetCollectionModerationProbe } from "../src/lib/collectionModeration.js";
import { collectionsReady, resetCollectionsProbe } from "../src/lib/collections.js";
import { deferredComplementReady, resetDeferredSchemaProbe } from "../src/lib/deferredComplement.js";
import { collectExport } from "../src/lib/exportData.js";
import { formulasReady, resetFormulasProbe } from "../src/lib/formulas/formula.js";
import { lookPagesReady, resetLookPagesProbe } from "../src/lib/lookPages.js";
import { memberQuotasReady, resetMemberQuotasProbe } from "../src/lib/memberQuotas.js";
import {
  messageActionsReady,
  messageReactionEmojisReady,
  messageReactionKindsReady,
  messagesReady,
  resetMessageActionsProbe,
  resetMessageReactionKindsProbe,
  resetMessagesProbe,
} from "../src/lib/messaging.js";
import { profileModerationReady, resetProfileModerationProbe } from "../src/lib/profileModeration.js";
import { pushReady, resetPushProbe } from "../src/lib/push.js";
import { readReceiptsReady, resetReadReceiptsProbe } from "../src/lib/readReceipts.js";
import { resetSearchEraseProbe, searchEraseReady } from "../src/lib/searchErase.js";
import { resetStockColumnProbe, stockColumnReady } from "../src/lib/stockColumn.js";
import { resetTryonSchemaProbe } from "../src/lib/tryon/schema.js";
import { resetUsageStatsProbe } from "../src/lib/usageStats/schema.js";
import { resetVerdictColumnProbe, verdictColumnReady } from "../src/lib/verdictColumn.js";
import { resetVideoMemoryProbe } from "../src/lib/videoMemory.js";
import { resetVoieCSchemaProbe, voieCSchemaReady } from "../src/lib/voieC.js";
import { resetWishAlertsProbe } from "../src/lib/wishAlertsSchema.js";
import { STORAGE_ORIGIN, fakeSupabase } from "./fakeSupabase.js";

// Ménage avant le build 16 (point serveur-1), SANS base ni réseau. Au premier
// appel, le serveur regarde si chaque migration est là. Une base qui ne répond
// pas pendant ce regard ne veut PAS dire « la migration manque » : avant ce
// lot, la messagerie, les collections… restaient alors « absentes » 5 minutes,
// et l'export des données partait incomplet sans le dire.

type Probe = (fastify: FastifyInstance, now: () => number) => Promise<boolean>;

const TABLE_ABSENT = "42P01";
const FUNCTION_ABSENT = "PGRST202";
/** Délai dépassé : la base est là, elle n'a pas répondu à temps. */
const TIMEOUT = { code: "57014", message: "canceling statement due to statement timeout" };

/** Sondes d'une recherche ou de l'historique : base illisible, une seule
 * lecture par 30 secondes (jamais une attente à chaque recherche). */
const DURING_SEARCH: [string, Probe, string][] = [
  ["verdict (0055)", verdictColumnReady, TABLE_ABSENT],
  ["stock (0056)", stockColumnReady, TABLE_ABSENT],
  ["boutique de la marque (0054)", brandShopColumnReady, TABLE_ABSENT],
  ["boutiques ensuite (0031)", deferredComplementReady, TABLE_ABSENT],
  ["voie C (0028)", voieCSchemaReady, TABLE_ABSENT],
  ["effacement de l'historique (0059)", searchEraseReady, TABLE_ABSENT],
  ["quotas par membre (0053)", memberQuotasReady, FUNCTION_ABSENT],
  ["les trois formules (0063)", formulasReady, FUNCTION_ABSENT],
];

/** Les autres : rien n'est retenu, la demande suivante regarde de nouveau. */
const ELSEWHERE: [string, Probe, string][] = [
  ["messages (0032)", messagesReady, TABLE_ABSENT],
  ["messages, plus de confort (0044)", messageActionsReady, TABLE_ABSENT],
  ["réactions (0060)", messageReactionKindsReady, TABLE_ABSENT],
  ["autres émojis (0061)", messageReactionEmojisReady, TABLE_ABSENT],
  ["collections (0033)", collectionsReady, TABLE_ABSENT],
  ["modération des collections (0034)", collectionModerationReady, TABLE_ABSENT],
  ["confirmations de lecture (0043)", readReceiptsReady, TABLE_ABSENT],
  ["notifications (0035)", pushReady, TABLE_ABSENT],
  ["pages look (0057)", lookPagesReady, TABLE_ABSENT],
  ["modération des profils (0037)", profileModerationReady, FUNCTION_ABSENT],
];

function resetProbes(): void {
  resetVerdictColumnProbe();
  resetStockColumnProbe();
  resetBrandShopColumnProbe();
  resetDeferredSchemaProbe();
  resetVoieCSchemaProbe();
  resetSearchEraseProbe();
  resetMemberQuotasProbe();
  resetFormulasProbe();
  resetMessagesProbe();
  resetMessageActionsProbe();
  resetMessageReactionKindsProbe();
  resetCollectionsProbe();
  resetCollectionModerationProbe();
  resetReadReceiptsProbe();
  resetPushProbe();
  resetLookPagesProbe();
  resetProfileModerationProbe();
  resetWishAlertsProbe();
  resetTryonSchemaProbe();
  resetVideoMemoryProbe();
  resetUsageStatsProbe();
}

type Answer = { code: string; message?: string } | "injoignable" | null;

/** Une base réduite aux sondes : chaque lecture reçoit la même réponse. */
function probeBase(first: Answer) {
  let answer = first;
  let reads = 0;
  const reply = async (data: unknown) => {
    reads += 1;
    if (answer === "injoignable") throw new TypeError("fetch failed");
    return answer === null ? { data, error: null } : { data: null, error: answer };
  };
  const quiet = () => undefined;
  const fastify = {
    log: { warn: quiet, error: quiet, info: quiet },
    supabaseAdmin: {
      from: () => ({ select: () => ({ limit: () => reply([]) }) }),
      rpc: (fn: string) => reply(fn === "member_quotas_version" || fn === "member_formulas_version" ? 1 : []),
    },
  } as unknown as FastifyInstance;
  return { fastify, reads: () => reads, becomes: (next: Answer) => void (answer = next) };
}

beforeEach(resetProbes);

describe("sonde d'une migration : une base qui ne répond pas n'est jamais « absente » 5 minutes", () => {
  for (const [name, ready] of [...DURING_SEARCH, ...ELSEWHERE]) {
    for (const outage of [TIMEOUT, "injoignable"] as const) {
      it(`${name}, ${outage === "injoignable" ? "base injoignable" : "délai dépassé"} : non tout de suite, jamais une erreur ; oui 30 secondes après au plus`, async () => {
        const base = probeBase(outage);
        let now = 1_000_000;
        expect(await ready(base.fastify, () => now)).toBe(false);
        base.becomes(null);
        now += 30_000;
        expect(await ready(base.fastify, () => now)).toBe(true);
        // Une fois vue, la migration est mémorisée.
        base.becomes({ code: TABLE_ABSENT });
        expect(await ready(base.fastify, () => now)).toBe(true);
      });
    }
  }

  for (const [name, ready] of DURING_SEARCH) {
    it(`${name} : pendant la panne, une seule lecture par 30 secondes`, async () => {
      const base = probeBase(TIMEOUT);
      let now = 1_000_000;
      await ready(base.fastify, () => now);
      const perProbe = base.reads();
      now += 29_000;
      expect(await ready(base.fastify, () => now)).toBe(false);
      expect(base.reads()).toBe(perProbe);
      now += 1_000;
      expect(await ready(base.fastify, () => now)).toBe(false);
      expect(base.reads()).toBe(perProbe * 2);
    });
  }

  for (const [name, ready] of ELSEWHERE) {
    it(`${name} : la base revient, la demande suivante la voit tout de suite`, async () => {
      const base = probeBase(TIMEOUT);
      expect(await ready(base.fastify, () => 1_000_000)).toBe(false);
      base.becomes(null);
      expect(await ready(base.fastify, () => 1_000_000)).toBe(true);
    });
  }

  for (const [name, ready, code] of [...DURING_SEARCH, ...ELSEWHERE]) {
    it(`${name}, vraiment absente : comme avant, rien n'est relu pendant 5 minutes`, async () => {
      const base = probeBase({ code });
      let now = 1_000_000;
      expect(await ready(base.fastify, () => now)).toBe(false);
      const perProbe = base.reads();
      base.becomes(null);
      now += 5 * 60_000 - 1;
      expect(await ready(base.fastify, () => now)).toBe(false);
      expect(base.reads()).toBe(perProbe);
      now += 1;
      expect(await ready(base.fastify, () => now)).toBe(true);
    });
  }
});

describe("ce qui dit une panne au lieu de « rien » : état des messages, export, suppression du compte", () => {
  const ALICE = "a0000000-0000-4000-8000-000000000001";
  const BOB = "b0000000-0000-4000-8000-000000000002";
  const CONVERSATION = "c0000000-0000-4000-8000-000000000003";
  const WISH = "e0000000-0000-4000-8000-000000000005";
  const BOB_COPY = `${STORAGE_ORIGIN}/storage/v1/object/public/post-media/${BOB}/envie.jpg`;
  const ALICE_COPY = `${STORAGE_ORIGIN}/storage/v1/object/public/post-media/${ALICE}/amis.jpg`;

  let app: FastifyInstance | null = null;
  afterEach(async () => {
    await app?.close();
    app = null;
  });

  /** Tout est là (0032, 0033… et les fonctions des versions) ; `down` nomme
   * les tables et les fonctions dont la sonde n'obtient pas de réponse. */
  async function world() {
    const versions: Record<string, number> = { wish_alerts_version: 3, tryon_version: 1, video_memory_version: 2, member_quotas_version: 1, member_formulas_version: 1, usage_stats_version: 2 };
    const down = new Set<string>();
    const fake = fakeSupabase({
      rpc: async (fn) => {
        if (down.has(fn)) return { data: null, error: TIMEOUT };
        return fn in versions ? { data: versions[fn], error: null } : { data: null, error: { code: FUNCTION_ABSENT, message: "absente" } };
      },
    });
    const db = {
      ...fake.db,
      from(table: string) {
        const builder = fake.db.from(table);
        const limit = builder.limit;
        // Seules les sondes lisent « aucune ligne » (limit 0).
        builder.limit = ((count: number) => (count === 0 && down.has(table) ? Promise.resolve({ data: null, error: TIMEOUT }) : limit(count))) as typeof limit;
        return builder;
      },
    };
    fake.table("profiles").push({ id: ALICE, username: "alice", display_name: "Alice", avatar_url: null }, { id: BOB, username: "bob", display_name: "Bob", avatar_url: null });
    fake.table("conversations").push({ id: CONVERSATION, user_low: ALICE, user_high: BOB, last_message_id: null, created_at: "2026-12-01T00:00:00+00:00" });
    for (const [mine, other] of [
      [ALICE, BOB],
      [BOB, ALICE],
    ]) {
      fake.table("conversation_participants").push({ conversation_id: CONVERSATION, user_id: mine, other_user_id: other, invitation: "none", unread: mine === ALICE, created_at: "2026-12-01T00:00:00+00:00" });
    }
    fake.table("messages").push({ id: "d0000000-0000-4000-8000-000000000004", conversation_id: CONVERSATION, sender_id: BOB, body: "Regarde", wish_image_url: BOB_COPY, wish_image_thumb_url: null, created_at: "2026-12-01T00:00:00+00:00", deleted_at: null });
    fake.table("wishlist_items").push({ id: WISH, user_id: ALICE, title: "Sac", created_at: "2026-12-01T00:00:00+00:00" });
    fake.table("collections").push({ id: "f0000000-0000-4000-8000-000000000006", user_id: ALICE, name: "Sacs", visibility: "friends", created_at: "2026-12-01T00:00:00+00:00" });
    fake.table("collection_image_copies").push({ wishlist_item_id: WISH, user_id: ALICE, image_url: ALICE_COPY, image_thumb_url: null, created_at: "2026-12-01T00:00:00+00:00" });

    app = Fastify({ logger: false });
    app.decorate("supabaseAdmin", db as unknown as FastifyInstance["supabaseAdmin"]);
    app.decorateRequest("user", null);
    app.decorate("requireAuth", async (request: FastifyRequest, _reply: FastifyReply) => {
      request.user = { id: ALICE, email: "alice@example.com" };
    });
    await app.register(rateLimitPlugin);
    await app.register(moderationPlugin);
    await app.register(conversationsRoutes);
    await app.register(accountRoutes);
    await app.ready();
    return { app, fake, down };
  }

  it("état des messages : base illisible, une erreur (l'app garde l'onglet), jamais enabled:false ; la demande suivante répond", async () => {
    const { app, down } = await world();
    down.add("conversations");
    const during = await app.inject({ method: "GET", url: "/api/messages/status" });
    expect(during.statusCode).toBe(500);
    expect(during.json()).toEqual({ error: "internal_error", message: "Une erreur est survenue." });
    down.clear();
    const after = await app.inject({ method: "GET", url: "/api/messages/status" });
    expect(after.statusCode).toBe(200);
    expect(after.json()).toMatchObject({ enabled: true, unreadCount: 1 });
  });

  it("export : base normale, la conversation et la collection y sont, aucun échec", async () => {
    const { app } = await world();
    const { data, failures } = await collectExport(app, ALICE, null);
    expect(failures).toEqual([]);
    expect(data.conversations).toHaveLength(1);
    expect(data.collections).toHaveLength(1);
  });

  for (const [what, section] of [
    ["conversations", "messages"],
    ["collections", "collections"],
    ["collection_image_copies", "collections"],
    ["message_reactions", "messageReactions"],
    ["push_tokens", "pushDevices"],
    ["shared_looks", "sharedLooks"],
    ["member_quotas_version", "memberEntitlements"],
    ["member_formulas_version", "formulas"],
    ["wish_alerts_version", "wishAlerts"],
    ["tryon_version", "tryon"],
    ["video_memory_version", "videoMemory"],
    ["usage_stats_version", "usageEvents"],
    ["member_country", "memberCountry"],
  ] as const) {
    it(`export : sonde sans réponse (${what}), l'export entier échoue au lieu d'une section vide`, async () => {
      const { app, down } = await world();
      down.add(what);
      expect((await collectExport(app, ALICE, null)).failures).toContain(section);
      const res = await app.inject({ method: "GET", url: "/api/me/export" });
      expect(res.statusCode).toBe(500);
      expect(res.json()).toEqual({ error: "export_failed", message: "L'export a échoué, réessayez." });
    });
  }

  for (const table of ["conversations", "collections"]) {
    it(`suppression du compte : base illisible (${table}), rien n'est effacé ; au nouvel essai, le compte et les copies partent`, async () => {
      const { app, fake, down } = await world();
      down.add(table);
      const refused = await app.inject({ method: "DELETE", url: "/api/me", payload: { confirmation: "SUPPRIMER" } });
      expect(refused.statusCode).toBe(500);
      expect(refused.json()).toEqual({ error: "internal_error", message: "La suppression a échoué." });
      expect(fake.deletedUsers).toEqual([]);
      expect(fake.removed).toEqual([]);
      down.clear();
      expect((await app.inject({ method: "DELETE", url: "/api/me", payload: { confirmation: "SUPPRIMER" } })).statusCode).toBe(204);
      expect(fake.deletedUsers).toEqual([ALICE]);
      expect(fake.removed).toEqual(expect.arrayContaining([`post-media/${BOB}/envie.jpg`, `post-media/${ALICE}/amis.jpg`]));
    });
  }

  it("suppression du compte : pages look et notifications illisibles, le compte est supprimé quand même (comme avant)", async () => {
    const { app, fake, down } = await world();
    down.add("shared_looks");
    down.add("push_tokens");
    expect((await app.inject({ method: "DELETE", url: "/api/me", payload: { confirmation: "SUPPRIMER" } })).statusCode).toBe(204);
    expect(fake.deletedUsers).toEqual([ALICE]);
  });
});
