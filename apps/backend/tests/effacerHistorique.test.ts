import { readFileSync } from "node:fs";
import { join } from "node:path";
import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Effacer l'historique de ses recherches (lot « effacer l'historique »,
// migration FACULTATIVE 0059), sur une fausse base en mémoire
// (tests/fakeSupabase.ts, aucun réseau, aucun appel payant). Chaque règle :
// un cas refusé, un cas permis. Pièces et boutiques fictives.
// La voie C est allumée pour ce fichier (seulement pour vérifier que « Que
// cherchez-vous ? » et les boutiques ensuite refusent une recherche effacée ;
// Google Shopping est simulé et ne doit jamais être appelé).
vi.mock("../src/env.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/env.js")>();
  return { env: { ...original.env, VOIE_C_ENABLED: true, VOIE_C_AI_ENABLED: false, ANTHROPIC_PHOTO_ENABLED: false } };
});
vi.mock("../src/services/serpapi.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/services/serpapi.js")>();
  return { ...original, callShopping: vi.fn(), serpApiTextProvider: { name: "serpapi", searchByText: vi.fn() } };
});
vi.mock("../src/lib/searchCapacity.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/lib/searchCapacity.js")>();
  return { ...original, reserveSearch: vi.fn(), releaseReservation: vi.fn(), searchCapacityBeforeComplementAi: vi.fn() };
});

import searchesRoutes, { waitForPrepareCleanups } from "../src/routes/searches.js";
import { serpApiTextProvider } from "../src/services/serpapi.js";
import { reserveSearch } from "../src/lib/searchCapacity.js";
import { RATE_LIMITS } from "../src/lib/rateLimits.js";
import { resetLookPagesProbe } from "../src/lib/lookPages.js";
import { recordVideoSpot } from "../src/lib/videoMemory.js";
import { resetFormulasProbe } from "../src/lib/formulas/formula.js";
import { ERASE_PENDING_GRACE_MS, ERASE_TEXT_RUNNING_MS, eraseSearches, isErasedRow, matchOfErasedSearch, parisMonthStart, purgeErasedSearches, resetSearchEraseProbe } from "../src/lib/searchErase.js";
import { fakeSupabase, type FakeDbOptions, type Row } from "./fakeSupabase.js";

const ALICE = "a0000000-0000-4000-8000-000000000001";
const BOB = "b0000000-0000-4000-8000-000000000002";
const DAY = 24 * 3600 * 1000;
const NOW = Date.now();
/** Toujours dans le mois civil en cours (heure de Paris) : à la minute près, ou au début du mois. */
const thisMonth = () => new Date(Math.max(NOW - 60_000, parisMonthStart(new Date(NOW)).getTime() + 60_000)).toISOString();
/** Toujours dans un mois civil précédent. */
const lastMonth = () => new Date(NOW - 40 * DAY).toISOString();

let counter = 0;
const uuid = (prefix: string) => `${prefix}-0000-4000-8000-${String(++counter).padStart(12, "0")}`;

function searchRow(owner: string, extra: Row = {}): Row {
  return {
    id: uuid(owner.slice(0, 8)),
    user_id: owner,
    source_url: "https://www.tiktok.com/@compte/video/7300000000000000000",
    source_platform: "tiktok",
    method: "manual_screenshot",
    screenshot_url: "analyses/x.jpg",
    thumbnail_url: "https://images.example.test/vignette.jpg",
    status: "completed",
    error_message: null,
    query: "veste en daim",
    created_at: thisMonth(),
    refused_before_call: 0,
    failure_kind: null,
    provider: "serpapi",
    run_started_at: thisMonth(),
    outcome: "found",
    served_from_cache: false,
    ...extra,
  };
}

function matchRow(searchId: string, rank: number): Row {
  return {
    id: uuid("cccccccc"),
    search_id: searchId,
    rank,
    product_name: `Pièce ${rank}`,
    brand: null,
    image_url: `https://images.example.test/${rank}.jpg`,
    image_hd_url: null,
    price_min: null,
    price_max: null,
    currency: null,
    merchant_name: "Boutique Exemple",
    merchant_url: `https://boutique-exemple.test/${searchId}/${rank}`,
    origin: "lens",
  };
}

/** Une recherche et `count` propositions, dans la fausse base. */
function seed(fake: ReturnType<typeof fakeSupabase>, owner: string, extra: Row = {}, count = 3) {
  const search = searchRow(owner, extra);
  fake.table("product_searches").push(search);
  const matches = Array.from({ length: count }, (_, i) => matchRow(search.id as string, i + 1));
  fake.table("product_matches").push(...matches);
  return { id: search.id as string, matchIds: matches.map((m) => m.id as string) };
}

const ids = (fake: ReturnType<typeof fakeSupabase>, table: string) => fake.table(table).map((row) => row.id);
const rowOf = (fake: ReturnType<typeof fakeSupabase>, id: string) => fake.table("product_searches").find((row) => row.id === id);

let app: FastifyInstance | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});
beforeEach(() => {
  resetSearchEraseProbe();
  resetLookPagesProbe();
  vi.mocked(serpApiTextProvider.searchByText).mockReset();
  vi.mocked(reserveSearch).mockReset();
});

async function buildApp(db: unknown, limits: string[] = []): Promise<FastifyInstance> {
  app = Fastify({ logger: false });
  app.decorate("supabaseAdmin", db as FastifyInstance["supabaseAdmin"]);
  app.decorateRequest("user", null);
  app.decorate("requireAuth", async (request: FastifyRequest) => {
    request.user = { id: String(request.headers["x-compte"] ?? ALICE), email: null };
  });
  app.decorate("requireActiveAccount", async () => {});
  app.decorate("rateLimit", (name: string) => async () => void limits.push(name));
  app.decorate("rateLimitCheck", () => async () => {});
  app.decorate("countRateLimitHit", () => {});
  await app.register(searchesRoutes);
  await app.ready();
  return app;
}

const eraseOne = (target: FastifyInstance, id: string, user = ALICE) => target.inject({ method: "DELETE", url: `/api/searches/${id}`, headers: { "x-compte": user } });
const eraseAll = (target: FastifyInstance, payload?: unknown, user = ALICE) =>
  target.inject({ method: "DELETE", url: "/api/searches", headers: { "x-compte": user }, ...(payload === undefined ? {} : { payload: payload as object }) });
const history = async (target: FastifyInstance, url = "/api/searches?limit=20", user = ALICE) => {
  const res = await target.inject({ method: "GET", url, headers: { "x-compte": user } });
  return (res.json() as { id: string }[]).map((search) => search.id);
};

describe("sans la migration 0059 : rien ne change, aucun bouton", () => {
  const without: FakeDbOptions = { missingColumns: { product_searches: ["erased_at"] } };

  it("refusé : statut indisponible, 503 sur les deux routes, aucune écriture ; l'historique est lu comme avant", async () => {
    const fake = fakeSupabase(without);
    const kept = seed(fake, ALICE);
    const target = await buildApp(fake.db);
    const before = JSON.stringify(fake.table("product_searches"));
    const status = await target.inject({ method: "GET", url: "/api/searches/erase-status", headers: { "x-compte": ALICE } });
    expect(status.statusCode).toBe(200);
    expect(status.json()).toEqual({ available: false });
    expect((await eraseOne(target, kept.id)).statusCode).toBe(503);
    expect((await eraseOne(target, kept.id)).json().error).toBe("history_erase_unavailable");
    expect((await eraseAll(target, { scope: "all" })).statusCode).toBe(503);
    expect(JSON.stringify(fake.table("product_searches"))).toBe(before);
    expect(fake.table("product_matches")).toHaveLength(3);
    expect(await history(target)).toEqual([kept.id]);
    expect(await history(target, "/api/searches?limit=20&before=2999-01-01T00:00:00Z")).toEqual([kept.id]);
    expect((await target.inject({ method: "GET", url: `/api/searches/${kept.id}`, headers: { "x-compte": ALICE } })).statusCode).toBe(200);
  });

  it("permis : avec la colonne, le statut dit « disponible »", async () => {
    const target = await buildApp(fakeSupabase().db);
    const status = await target.inject({ method: "GET", url: "/api/searches/erase-status", headers: { "x-compte": ALICE } });
    expect(status.json()).toEqual({ available: true });
    expect(status.headers["cache-control"]).toBe("no-store");
  });
});

describe("propriétaire : « pas à vous » = « n'existe pas »", () => {
  it("refusé : la recherche d'un autre membre ne change pas, et la réponse est la même que pour une inexistante", async () => {
    const fake = fakeSupabase();
    const bobs = seed(fake, BOB);
    const target = await buildApp(fake.db);
    const other = await eraseOne(target, bobs.id);
    const missing = await eraseOne(target, "d0000000-0000-4000-8000-000000000099");
    expect(other.statusCode).toBe(204);
    expect(missing.statusCode).toBe(204);
    expect(other.body).toBe(missing.body);
    expect(rowOf(fake, bobs.id)?.erased_at).toBeUndefined();
    expect(rowOf(fake, bobs.id)?.source_url).not.toBeNull();
    expect(fake.table("product_matches")).toHaveLength(3);
  });

  it("permis : sa recherche disparaît de l'historique (deux chemins, recherche dans l'historique comprise) et ne se rouvre plus", async () => {
    const fake = fakeSupabase();
    const mine = seed(fake, ALICE);
    const other = seed(fake, ALICE);
    const target = await buildApp(fake.db);
    expect(await history(target)).toHaveLength(2);
    expect((await eraseOne(target, mine.id)).statusCode).toBe(204);
    expect(await history(target)).toEqual([other.id]);
    expect(await history(target, "/api/searches?limit=20&before=2999-01-01T00:00:00Z")).toEqual([other.id]);
    expect(await history(target, `/api/searches?limit=20&q=${encodeURIComponent("Pièce")}`)).toEqual([other.id]);
    const reopened = await target.inject({ method: "GET", url: `/api/searches/${mine.id}`, headers: { "x-compte": ALICE } });
    expect(reopened.statusCode).toBe(404);
    expect(reopened.json().error).toBe("search_not_found");
  });
});

describe("rien de ce que le membre a gardé n'est perdu", () => {
  it("refusé : une proposition gardée (Envies, Vault, publication, envoi à un ami, message) n'est jamais effacée ; permis : les autres le sont", async () => {
    const fake = fakeSupabase();
    const search = seed(fake, ALICE, {}, 7);
    const [wish, vault, tagged, sent, message, dropA, dropB] = search.matchIds as [string, string, string, string, string, string, string];
    fake.table("wishlist_items").push({ id: uuid("eeeeeeee"), user_id: ALICE, product_match_id: wish, title: "Pièce 1" });
    fake.table("vault_items").push({ id: uuid("eeeeeeee"), user_id: ALICE, product_match_id: vault });
    fake.table("post_tagged_pieces").push({ id: uuid("eeeeeeee"), post_id: uuid("ffffffff"), product_match_id: tagged });
    fake.table("piece_sends").push({ id: uuid("eeeeeeee"), sender_id: ALICE, recipient_id: BOB, product_match_id: sent });
    fake.table("messages").push({ id: uuid("eeeeeeee"), sender_id: ALICE, wish_product_match_id: message });
    const target = await buildApp(fake.db);
    expect((await eraseOne(target, search.id)).statusCode).toBe(204);
    expect(ids(fake, "product_matches").sort()).toEqual([wish, vault, tagged, sent, message].sort());
    expect(ids(fake, "product_matches")).not.toContain(dropA);
    expect(ids(fake, "product_matches")).not.toContain(dropB);
    // L'envie garde son lien vers la pièce (image HD, lien, alertes) ; la recherche reste, effacée, invisible.
    expect(fake.table("wishlist_items")[0]!.product_match_id).toBe(wish);
    expect(rowOf(fake, search.id)?.erased_at).toEqual(expect.any(String));
    expect(await history(target)).toEqual([]);
  });

  it("une recherche d'un mois précédent dont une pièce est gardée reste (effacée), comme sa pièce", async () => {
    const fake = fakeSupabase();
    const old = seed(fake, ALICE, { created_at: lastMonth(), run_started_at: lastMonth() }, 2);
    fake.table("vault_items").push({ id: uuid("eeeeeeee"), user_id: ALICE, product_match_id: old.matchIds[0] });
    const target = await buildApp(fake.db);
    await eraseOne(target, old.id);
    expect(rowOf(fake, old.id)?.erased_at).toEqual(expect.any(String));
    expect(ids(fake, "product_matches")).toEqual([old.matchIds[0]]);
  });

  it("les preuves de propriété d'une pièce gardée ne regardent jamais l'effacement (essayage, envoi à un ami, alerte, tag, clic)", () => {
    for (const file of ["src/lib/ownMatches.ts", "src/routes/productMatches.ts", "src/routes/posts.ts"]) {
      const source = readFileSync(join(__dirname, "..", file), "utf8");
      expect(source, file).not.toMatch(/erased_at|isErasedRow|searchErase/);
    }
  });
});

describe("contenu : la ligne restante ne dit plus rien du membre", () => {
  it("refusé : ni lien, ni mots, ni image, ni message, ni spot vidéo, ni page look ; permis : la date et les colonnes techniques restent", async () => {
    const fake = fakeSupabase();
    const search = seed(fake, ALICE, { error_message: "Raison" });
    const createdAt = rowOf(fake, search.id)!.created_at;
    fake.table("video_spots").push({ id: uuid("99999999"), user_id: ALICE, search_id: search.id });
    const lookImage = "looks/12345678-1234-4123-8123-123456789abc.jpg";
    fake.table("shared_looks").push({ id: uuid("88888888"), user_id: ALICE, search_id: search.id, match_id: search.matchIds[0], token: "jeton", image_path: lookImage });
    const target = await buildApp(fake.db);
    await eraseOne(target, search.id);
    const row = rowOf(fake, search.id)!;
    for (const column of ["source_url", "query", "error_message", "screenshot_url", "thumbnail_url"]) expect(row[column], column).toBeNull();
    expect(row).toMatchObject({ status: "completed", method: "manual_screenshot", outcome: "found", created_at: createdAt, run_started_at: row.run_started_at, served_from_cache: false });
    expect(fake.table("video_spots")).toHaveLength(0);
    // La page look partagée s'arrête avec la recherche (décision 7) ; la copie de son image est effacée.
    expect(fake.table("shared_looks")).toHaveLength(0);
    expect(fake.removed).toContain(`post-media/${lookImage}`);
  });

  it("sans la table des pages look (0057 facultative) : rien à arrêter, l'effacement marche", async () => {
    const fake = fakeSupabase({ missing: ["shared_looks", "messages"] });
    const search = seed(fake, ALICE);
    const target = await buildApp(fake.db);
    expect((await eraseOne(target, search.id)).statusCode).toBe(204);
    expect(rowOf(fake, search.id)?.erased_at).toEqual(expect.any(String));
  });

  it("isErasedRow : sans la colonne, jamais effacée ; avec une date, effacée", () => {
    expect(isErasedRow({ id: "x" })).toBe(false);
    expect(isErasedRow({ id: "x", erased_at: null })).toBe(false);
    expect(isErasedRow(null)).toBe(false);
    expect(isErasedRow({ id: "x", erased_at: "2026-11-30T10:00:00Z" })).toBe(true);
  });
});

describe("limites de recherche : effacer ne rend jamais de recherches gratuites", () => {
  it("refusé : après « tout effacer », les recherches du mois restent comptées (même filtre que serpapi_quota_v2)", async () => {
    const fake = fakeSupabase();
    for (const status of ["completed", "failed", "completed"]) seed(fake, ALICE, { status });
    const counted = () =>
      fake.table("product_searches").filter(
        (row) => row.user_id === ALICE && ["processing", "completed", "failed"].includes(String(row.status)) && String(row.created_at) >= parisMonthStart(new Date()).toISOString() && row.failure_kind === null && row.served_from_cache === false
      ).length;
    expect(counted()).toBe(3);
    const target = await buildApp(fake.db);
    expect((await eraseAll(target, { scope: "all" })).statusCode).toBe(204);
    expect(counted()).toBe(3);
    expect(fake.table("product_matches")).toHaveLength(0);
    expect(await history(target)).toEqual([]);
  });

  it("permis : une recherche d'un mois précédent sans pièce gardée est supprimée tout de suite", async () => {
    const fake = fakeSupabase();
    const old = seed(fake, ALICE, { created_at: lastMonth(), run_started_at: lastMonth() });
    const target = await buildApp(fake.db);
    await eraseOne(target, old.id);
    expect(rowOf(fake, old.id)).toBeUndefined();
    expect(fake.table("product_matches")).toHaveLength(0);
  });

  it("permis : la ligne effacée du mois part à la première recherche du membre faite un mois civil plus tard (pas avant)", async () => {
    const fake = fakeSupabase();
    const search = seed(fake, ALICE);
    const other = seed(fake, BOB, { erased_at: lastMonth(), created_at: lastMonth() }, 0);
    const target = await buildApp(fake.db);
    await eraseOne(target, search.id);
    // Le même mois : gardée (elle compte encore).
    expect(await purgeErasedSearches(target, ALICE, new Date())).toBe(0);
    expect(rowOf(fake, search.id)).toBeDefined();
    // Un mois civil plus tard : supprimée ; jamais celle d'un autre membre.
    expect(await purgeErasedSearches(target, ALICE, new Date(NOW + 40 * DAY))).toBe(1);
    expect(rowOf(fake, search.id)).toBeUndefined();
    expect(rowOf(fake, other.id)).toBeDefined();
  });

  it("avec les formules (0063), le mois du membre est glissant : effacer une recherche de 40 jours ne la rend pas ; elle part après 60 jours", async () => {
    const withFormulas = { rpc: async (fn: string) => (fn === "member_formulas_version" ? { data: 1, error: null } : { data: null, error: { code: "PGRST202", message: "absente" } }) };
    resetFormulasProbe();
    try {
      const fake = fakeSupabase(withFormulas);
      // Encore comptée : début d'une période qu'un délai de grâce d'Apple a prolongée.
      const counted = seed(fake, ALICE, { created_at: lastMonth(), run_started_at: lastMonth() });
      const over = seed(fake, ALICE, { created_at: new Date(NOW - 61 * DAY).toISOString() });
      const target = await buildApp(fake.db);
      await eraseSearches(target, ALICE, { all: true });
      expect(rowOf(fake, counted.id)).toMatchObject({ query: null, source_url: null, erased_at: expect.any(String) });
      expect(rowOf(fake, over.id)).toBeUndefined();
      expect(await purgeErasedSearches(target, ALICE, new Date())).toBe(0);
      expect(await purgeErasedSearches(target, ALICE, new Date(NOW + 21 * DAY))).toBe(1);
      expect(rowOf(fake, counted.id)).toBeUndefined();
    } finally {
      resetFormulasProbe();
    }
  });

  it("permis : préparer une recherche supprime une recherche effacée d'un mois précédent ; refusé : pas si une de ses pièces est gardée", async () => {
    const fake = fakeSupabase();
    const gone = seed(fake, ALICE, { erased_at: lastMonth(), created_at: lastMonth() }, 1);
    const keptOne = seed(fake, ALICE, { erased_at: lastMonth(), created_at: lastMonth() }, 1);
    fake.table("wishlist_items").push({ id: uuid("eeeeeeee"), user_id: ALICE, product_match_id: keptOne.matchIds[0] });
    const target = await buildApp(fake.db);
    // (La réponse elle-même dépend de colonnes que la fausse base ne remplit pas : seul l'effet compte ici.)
    await target.inject({ method: "POST", url: "/api/searches/prepare", headers: { "x-compte": ALICE }, payload: {} });
    // Le nettoyage part juste après la réponse (lot 8.2) : on l'attend.
    await waitForPrepareCleanups();
    expect(rowOf(fake, gone.id)).toBeUndefined();
    expect(rowOf(fake, keptOne.id)).toBeDefined();
    expect(ids(fake, "product_matches")).toContain(keptOne.matchIds[0]);
  });
});

describe("recherche en cours : jamais effacée", () => {
  it("refusé : « en cours » → 409, préparée il y a moins d'une heure → 409, rien n'est changé", async () => {
    const fake = fakeSupabase();
    const running = seed(fake, ALICE, { status: "processing" });
    const fresh = seed(fake, ALICE, { status: "pending", created_at: new Date(NOW - 60_000).toISOString() }, 0);
    const target = await buildApp(fake.db);
    for (const id of [running.id, fresh.id]) {
      const res = await eraseOne(target, id);
      expect(res.statusCode).toBe(409);
      expect(res.json().error).toBe("search_running");
      expect(rowOf(fake, id)?.erased_at).toBeUndefined();
    }
    expect(fake.table("product_matches")).toHaveLength(3);
  });

  it("permis : terminée et échouée sont effacées ; jamais lancée depuis plus d'une heure : supprimée (elle ne comptait pas)", async () => {
    const fake = fakeSupabase();
    const done = seed(fake, ALICE);
    const failed = seed(fake, ALICE, { status: "failed", error_message: "Aucun produit identifié sur cette image." }, 0);
    const stale = seed(fake, ALICE, { status: "pending", created_at: new Date(NOW - ERASE_PENDING_GRACE_MS - 60_000).toISOString() }, 0);
    const target = await buildApp(fake.db);
    for (const id of [done.id, failed.id, stale.id]) expect((await eraseOne(target, id)).statusCode).toBe(204);
    expect(rowOf(fake, done.id)?.erased_at).toEqual(expect.any(String));
    expect(rowOf(fake, failed.id)?.erased_at).toEqual(expect.any(String));
    expect(rowOf(fake, failed.id)?.error_message).toBeNull();
    expect(rowOf(fake, stale.id)).toBeUndefined();
  });
});

describe("étape payante en vol (recherche par mots, boutiques ensuite) : jamais effacée pendant l'appel", () => {
  const ago = (ms: number) => new Date(NOW - ms).toISOString();

  it("refusé : mots verrouillés sans issue depuis moins de 2 minutes, boutiques ensuite « running » depuis moins d'une minute → 409, rien n'est changé (même dans « tout effacer »)", async () => {
    const fake = fakeSupabase();
    const words = seed(fake, ALICE, { text_requested_at: ago(30_000), text_status: null });
    const shops = seed(fake, ALICE, { complement_deferred: "running", complement_deferred_at: ago(10_000) });
    const target = await buildApp(fake.db);
    for (const id of [words.id, shops.id]) {
      const res = await eraseOne(target, id);
      expect(res.statusCode).toBe(409);
      expect(res.json().error).toBe("search_running");
    }
    expect((await eraseAll(target, { scope: "all" })).statusCode).toBe(204);
    for (const id of [words.id, shops.id]) expect(rowOf(fake, id)?.erased_at).toBeUndefined();
    expect(fake.table("product_matches")).toHaveLength(6);
  });

  it("permis : mots terminés, mots bloqués depuis plus de 2 minutes, boutiques ensuite closes ou bloquées depuis plus d'une minute → effacées", async () => {
    const fake = fakeSupabase();
    const searches = [
      seed(fake, ALICE, { text_requested_at: ago(30_000), text_status: "shown" }),
      seed(fake, ALICE, { text_requested_at: ago(ERASE_TEXT_RUNNING_MS + 1_000), text_status: null }),
      seed(fake, ALICE, { complement_deferred: "done", complement_deferred_at: ago(10_000) }),
      seed(fake, ALICE, { complement_deferred: "running", complement_deferred_at: ago(61_000) }),
    ];
    const target = await buildApp(fake.db);
    for (const { id } of searches) expect((await eraseOne(target, id)).statusCode).toBe(204);
    for (const { id } of searches) expect(rowOf(fake, id)?.erased_at).toEqual(expect.any(String));
  });

  it("refusé : le verrou de la recherche par mots et celui des boutiques ensuite ne se posent jamais sur une recherche effacée (aucun appel payant) ; permis : sans 0059, verrous d'avant", () => {
    const searches = readFileSync(join(__dirname, "../src/routes/searches.ts"), "utf8");
    expect(searches).toMatch(/async function lockTextSearch[\s\S]*?if \(await searchEraseReady\(fastify\)\) lock = lock\.is\("erased_at", null\);/);
    expect(searches).toMatch(/async function claimDeferred[\s\S]*?if \(await searchEraseReady\(fastify\)\) claim = claim\.is\("erased_at", null\);/);
  });
});

describe("« Résultat incohérent » : jamais sur une recherche effacée", () => {
  it("refusé : la proposition (gardée) d'une recherche effacée → effacée ; permis : celle d'une recherche non effacée, et sans 0059 aucune lecture de plus", async () => {
    const fake = fakeSupabase();
    const erased = seed(fake, ALICE);
    const live = seed(fake, ALICE);
    fake.table("wishlist_items").push({ id: uuid("dddddddd"), user_id: ALICE, product_match_id: erased.matchIds[0] });
    const target = await buildApp(fake.db);
    await eraseOne(target, erased.id);
    expect(await matchOfErasedSearch(target, erased.matchIds[0]!)).toBe(true);
    expect(await matchOfErasedSearch(target, live.matchIds[0]!)).toBe(false);

    resetSearchEraseProbe();
    const without = fakeSupabase({ missingColumns: { product_searches: ["erased_at"] } });
    const other = seed(without, ALICE);
    expect(await matchOfErasedSearch(await buildApp(without.db), other.matchIds[0]!)).toBe(false);
    const route = readFileSync(join(__dirname, "../src/routes/matchFeedback.ts"), "utf8");
    expect(route).toMatch(/const erased = await matchOfErasedSearch\(fastify, params\.id\);\n\s+if \(erased === null\) return reply\.code\(500\)[^\n]*\n\s+if \(erased\) return reply\.code\(404\)\.send\(MATCH_NOT_FOUND\);/);
  });
});

describe("tout effacer : le corps { scope: \"all\" } est obligatoire", () => {
  it("refusé : sans corps, corps vide ou autre valeur → 400, rien n'est effacé", async () => {
    const fake = fakeSupabase();
    seed(fake, ALICE);
    const target = await buildApp(fake.db);
    for (const payload of [undefined, {}, { scope: "one" }, { scope: "all", extra: true }]) {
      const res = await eraseAll(target, payload);
      expect(res.statusCode, JSON.stringify(payload)).toBe(400);
    }
    expect(fake.table("product_searches")[0]!.erased_at).toBeUndefined();
    expect(fake.table("product_matches")).toHaveLength(3);
  });

  it("permis : avec, toutes ses recherches sont effacées (une recherche en cours exceptée), aucune d'un autre membre", async () => {
    const fake = fakeSupabase();
    const a1 = seed(fake, ALICE);
    const a2 = seed(fake, ALICE, { status: "failed" }, 0);
    const running = seed(fake, ALICE, { status: "processing" }, 0);
    const bobs = seed(fake, BOB);
    const target = await buildApp(fake.db);
    expect((await eraseAll(target, { scope: "all" })).statusCode).toBe(204);
    expect(rowOf(fake, a1.id)?.erased_at).toEqual(expect.any(String));
    expect(rowOf(fake, a2.id)?.erased_at).toEqual(expect.any(String));
    expect(rowOf(fake, running.id)?.erased_at).toBeUndefined();
    expect(rowOf(fake, bobs.id)?.erased_at).toBeUndefined();
    expect(fake.table("product_matches").every((match) => match.search_id === bobs.id)).toBe(true);
    expect(await history(target, "/api/searches?limit=20", BOB)).toEqual([bobs.id]);
  });
});

describe("idempotence et limite de débit", () => {
  it("un second appel répond 204, sans erreur ni changement de la date d'effacement", async () => {
    const fake = fakeSupabase();
    const search = seed(fake, ALICE);
    const target = await buildApp(fake.db);
    expect((await eraseOne(target, search.id)).statusCode).toBe(204);
    const first = rowOf(fake, search.id)!.erased_at;
    expect((await eraseOne(target, search.id)).statusCode).toBe(204);
    expect((await eraseAll(target, { scope: "all" })).statusCode).toBe(204);
    expect(rowOf(fake, search.id)!.erased_at).toBe(first);
  });

  it("30 demandes par heure et par membre, sur les deux routes d'effacement (pas sur le statut)", async () => {
    expect(RATE_LIMITS.historyErase).toMatchObject({ max: 30, windowMs: 3_600_000 });
    expect("scope" in RATE_LIMITS.historyErase).toBe(false);
    const limits: string[] = [];
    const target = await buildApp(fakeSupabase().db, limits);
    await target.inject({ method: "GET", url: "/api/searches/erase-status", headers: { "x-compte": ALICE } });
    expect(limits).toEqual([]);
    await eraseOne(target, "d0000000-0000-4000-8000-000000000099");
    await eraseAll(target, { scope: "all" });
    expect(limits).toEqual(["historyErase", "historyErase"]);
  });

  it("une panne de lecture : 500, sans rien dire du contenu ; rien n'est effacé sans savoir ce qui est gardé", async () => {
    const fake = fakeSupabase({ missing: ["piece_sends"] });
    const search = seed(fake, ALICE);
    const target = await buildApp(fake.db);
    const res = await eraseOne(target, search.id);
    expect(res.statusCode).toBe(500);
    expect(res.body).not.toContain(search.id);
    expect(fake.table("product_matches")).toHaveLength(3);
    // Déjà invisible (la marque passe d'abord) : un nouvel appel terminera.
    expect(await history(target)).toEqual([]);
  });
});

describe("une recherche effacée ne peut plus rien déclencher", () => {
  async function erasedAndLive() {
    const fake = fakeSupabase();
    const erased = seed(fake, ALICE, { text_suggested: false });
    // Déjà utilisée : la route répond « déjà lancée » (409) avant toute réservation.
    const live = seed(fake, ALICE, { text_suggested: false, text_requested_at: thisMonth() });
    const target = await buildApp(fake.db);
    await eraseOne(target, erased.id);
    return { fake, target, erased, live };
  }

  it("« Que cherchez-vous ? » : refusé — 404 sur une recherche effacée, sans réservation ni appel ; permis — une recherche non effacée passe ce contrôle", async () => {
    const { target, erased, live } = await erasedAndLive();
    const words = { words: "veste en daim" };
    const refused = await target.inject({ method: "POST", url: `/api/searches/${erased.id}/text`, headers: { "x-compte": ALICE }, payload: words });
    expect(refused.statusCode).toBe(404);
    expect(refused.json().error).toBe("search_not_found");
    const allowed = await target.inject({ method: "POST", url: `/api/searches/${live.id}/text`, headers: { "x-compte": ALICE }, payload: words });
    expect(allowed.statusCode).toBe(409);
    expect(vi.mocked(reserveSearch)).not.toHaveBeenCalled();
    expect(vi.mocked(serpApiTextProvider.searchByText)).not.toHaveBeenCalled();
  });

  it("boutiques ensuite : refusé — 404 sur une recherche effacée ; permis — une recherche non effacée est lue (409 : rien à compléter)", async () => {
    const { target, erased, live } = await erasedAndLive();
    const refused = await target.inject({ method: "POST", url: `/api/searches/${erased.id}/complement`, headers: { "x-compte": ALICE } });
    expect(refused.statusCode).toBe(404);
    expect(refused.json().error).toBe("search_not_found");
    const allowed = await target.inject({ method: "POST", url: `/api/searches/${live.id}/complement`, headers: { "x-compte": ALICE } });
    expect(allowed.statusCode).toBe(409);
  });

  it("spot vidéo : refusé — une recherche effacée ne donne jamais de spot ; permis — une recherche non effacée est lue", async () => {
    const { target, erased, live } = await erasedAndLive();
    const link = { platform: "tiktok", videoKey: "7300000000000000000", canonicalUrl: "https://www.tiktok.com/@compte/video/7300000000000000000" } as Parameters<typeof recordVideoSpot>[1]["link"];
    expect(await recordVideoSpot(target, { userId: ALICE, link, searchId: erased.id, source: "app", momentSeconds: null })).toBe("search_not_found");
    // La suite (fonction de la base) n'existe pas dans la fausse base : seul compte que la recherche soit trouvée.
    const found = await recordVideoSpot(target, { userId: ALICE, link, searchId: live.id, source: "app", momentSeconds: null }).catch(() => "lue");
    expect(found).not.toBe("search_not_found");
  });

  it("relance et page look : la même garde est posée dans le source (lancement, page look, lectures « recherche à soi »)", () => {
    const searches = readFileSync(join(__dirname, "../src/routes/searches.ts"), "utf8");
    // readSearchForReply, readOwnSearch, readPendingSearch (relance), « Que cherchez-vous ? », GET /api/searches/:id,
    // et l'historique (ancien chemin, ligne par ligne même si la sonde de 0059 a échoué).
    expect(searches.match(/isErasedRow\(/g)?.length).toBe(6);
    expect(searches).toMatch(/if \(!search \|\| isErasedRow\(search\)\) \{\n\s+void reply\.code\(404\)/);
    const looks = readFileSync(join(__dirname, "../src/routes/looks.ts"), "utf8");
    expect(looks).toContain("const row = searchError || isErasedRow(searchData) ? null : parseSearchRow(searchData);");
  });

  it("eraseSearches seule, sans 0059 : une erreur, jamais une écriture", async () => {
    const fake = fakeSupabase({ missingColumns: { product_searches: ["erased_at"] } });
    const search = seed(fake, ALICE);
    const target = await buildApp(fake.db);
    await expect(eraseSearches(target, ALICE, { ids: [search.id] })).rejects.toThrow();
    expect(fake.table("product_matches")).toHaveLength(3);
  });
});

describe("sonde de 0059 en panne passagère : une recherche effacée ne revient jamais dans l'historique", () => {
  /** La fausse base, dont la sonde de la colonne erased_at échoue (délai dépassé) : la réponse reste « non » 30 secondes (5 minutes avant le build 16). */
  function probeFails(db: ReturnType<typeof fakeSupabase>["db"]) {
    const real = db as unknown as { from: (table: string) => { select: (columns: string, ...rest: unknown[]) => unknown } };
    return {
      ...real,
      from(table: string) {
        const builder = real.from(table);
        if (table !== "product_searches") return builder;
        return new Proxy(builder, {
          get(target, key, receiver) {
            if (key !== "select") return Reflect.get(target, key, receiver);
            return (columns: string, ...rest: unknown[]) =>
              columns === "erased_at" ? { limit: async () => ({ data: null, error: { code: "57014", message: "timeout" } }) } : target.select(columns, ...rest);
          },
        });
      },
    };
  }

  it("refusé : effacée (une pièce gardée), elle reste absente des deux chemins de l'historique ; permis : la recherche non effacée est montrée", async () => {
    const fake = fakeSupabase();
    const erased = seed(fake, ALICE);
    const shown = seed(fake, ALICE);
    rowOf(fake, erased.id)!.erased_at = thisMonth();
    const target = await buildApp(probeFails(fake.db));
    expect(await history(target)).toEqual([shown.id]);
    expect(await history(target, "/api/searches?limit=20&before=2999-01-01T00:00:00Z")).toEqual([shown.id]);
  });
});
