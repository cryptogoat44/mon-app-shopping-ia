import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import { z } from "zod";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import searchesRoutes from "../src/routes/searches.js";
import { requestLogFields, scrubLogLine, withoutErrorDetails } from "../src/lib/logPrivacy.js";
import { chunks, readAll } from "../src/lib/pagedReads.js";
import { isErasedRow, resetSearchEraseProbe, searchEraseReady } from "../src/lib/searchErase.js";
import {
  HISTORY_SCAN_BATCH,
  HISTORY_SCAN_COLUMNS,
  HISTORY_SCAN_MAX,
  MATCH_READS_AT_ONCE,
  matchesHistoryQuery,
  readHistory,
  recentSearchesQuerySchema,
  type HistoryEntry,
} from "../src/lib/searchHistory.js";
import { keptMatchRows, parseMatchRows, parseSearchRows, type MatchRow } from "../src/lib/searchRows.js";
import { DatabaseReadError } from "../src/lib/validation.js";
import { resetWishAlertsProbe } from "../src/lib/wishAlertsSchema.js";
import { fakeSupabase, type FakeDbOptions, type Row } from "./fakeSupabase.js";

// Retours du build 2, lot « historique » : GET /api/searches reçoit `before`
// (la suite de l'historique) et `q` (une recherche dans l'historique),
// FACULTATIFS, sur une fausse base en mémoire (tests/fakeSupabase.ts, aucun
// réseau). Chaque règle : un cas refusé, un cas permis. Pièces, marques et
// boutiques fictives.

const ALICE = "a0000000-0000-4000-8000-000000000001";
const BOB = "b0000000-0000-4000-8000-000000000002";
const BASE = Date.UTC(2026, 10, 24, 12, 0, 0);
/** Date de la recherche n° i (0 : la plus récente), une minute d'écart. */
const at = (i: number) => new Date(BASE - i * 60_000).toISOString();
const searchId = (owner: string, i: number) => `${owner.slice(0, 8)}-0000-4000-8000-${String(i).padStart(12, "0")}`;
const matchId = (owner: string, i: number, rank: number) => `${owner.slice(0, 7)}f-${String(rank).padStart(4, "0")}-4000-8000-${String(i).padStart(12, "0")}`;

function searchRow(owner: string, i: number, extra: Row = {}): Row {
  return {
    id: searchId(owner, i),
    user_id: owner,
    source_url: null,
    source_platform: "photo",
    method: "manual_screenshot",
    screenshot_url: null,
    status: "completed",
    error_message: null,
    query: null,
    created_at: at(i),
    refused_before_call: 0,
    failure_kind: null,
    provider: "serpapi",
    run_started_at: at(i),
    ...extra,
  };
}

function matchRow(owner: string, i: number, rank: number, extra: Row = {}): Row {
  return {
    id: matchId(owner, i, rank),
    search_id: searchId(owner, i),
    rank,
    product_name: `Pièce ${i}-${rank}`,
    brand: null,
    image_url: `https://images.example.test/${i}-${rank}.jpg`,
    image_hd_url: null,
    price_min: null,
    price_max: null,
    currency: null,
    merchant_name: "Boutique Exemple",
    merchant_url: `https://boutique-exemple.test/${i}/${rank}`,
    origin: "lens",
    created_at: at(i),
    ...extra,
  };
}

/** `count` recherches d'Alice, deux propositions chacune. */
function seeded(count: number, options: FakeDbOptions = {}) {
  const fake = fakeSupabase(options);
  for (let i = 0; i < count; i += 1) {
    fake.table("product_searches").push(searchRow(ALICE, i));
    fake.table("product_matches").push(matchRow(ALICE, i, 1), matchRow(ALICE, i, 2));
  }
  return fake;
}

let app: FastifyInstance | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});

async function buildApp(db: unknown, logLines: string[] = []): Promise<FastifyInstance> {
  app = Fastify({
    logger: {
      level: "info",
      stream: { write: (line: string) => void logLines.push(line) },
      serializers: { req: requestLogFields },
      formatters: { log: withoutErrorDetails },
      hooks: { streamWrite: scrubLogLine },
    },
  });
  app.decorate("supabaseAdmin", db as FastifyInstance["supabaseAdmin"]);
  app.decorateRequest("user", null);
  app.decorate("requireAuth", async (request: FastifyRequest) => {
    request.user = { id: String(request.headers["x-compte"] ?? ALICE), email: null };
  });
  app.decorate("requireActiveAccount", async () => {});
  app.decorate("rateLimit", () => async () => {});
  app.decorate("rateLimitCheck", () => async () => {});
  app.decorate("countRateLimitHit", () => {});
  await app.register(searchesRoutes);
  await app.ready();
  return app;
}

type Listed = { id: string; createdAt: string; matches: { id: string; productName: string }[] };
async function list(target: FastifyInstance, url: string, user = ALICE) {
  const res = await target.inject({ method: "GET", url, headers: { "x-compte": user } });
  return { status: res.statusCode, body: res.json() as Listed[] };
}
const qs = (params: Record<string, string>) => `/api/searches?${new URLSearchParams(params).toString()}`;

describe("paramètres : `before` et `q` facultatifs, vérifiés", () => {
  it("refusé : date illisible, `q` d'un caractère ou de plus de 60, caractère de contrôle ; permis : date avec fuseau, `q` sans blancs autour", () => {
    const parse = (value: object) => recentSearchesQuerySchema.safeParse(value);
    expect(parse({ before: "hier" }).success).toBe(false);
    expect(parse({ q: " a " }).success).toBe(false);
    expect(parse({ q: "x".repeat(61) }).success).toBe(false);
    expect(parse({ q: "sac\u0000noir" }).success).toBe(false);
    expect(parse({ before: "2026-11-24T10:00:00.123456+00:00" }).success).toBe(true);
    expect(parse({ before: "2026-11-24T10:00:00Z" }).success).toBe(true);
    expect(parse({ q: "  sac noir " }).data).toEqual({ q: "sac noir" });
    expect(parse({ q: "x".repeat(60) }).success).toBe(true);
  });

  it("refusé par la route : 400, sans rien lire", async () => {
    const target = await buildApp(seeded(3).db);
    for (const url of [qs({ before: "hier" }), qs({ q: "a" }), qs({ q: "x".repeat(61) }), "/api/searches?q=sac&q=noir"]) {
      expect((await list(target, url)).status, url).toBe(400);
    }
  });

  it("recherche exacte, sur notre serveur, sans tenir compte de la casse ; un joker tapé est cherché tel quel", () => {
    const piece = { product_name: "Sac NOIR Exemplor", brand: null, merchant_name: "Boutique (Paris), Lyon" };
    expect(matchesHistoryQuery(piece, "sac noir")).toBe(true);
    expect(matchesHistoryQuery(piece, "(paris), ly")).toBe(true);
    expect(matchesHistoryQuery(piece, "sac rouge")).toBe(false);
    expect(matchesHistoryQuery(piece, "%")).toBe(false);
  });
});

describe("ancien chemin : une app qui n'envoie que `limit` reçoit la réponse d'aujourd'hui", () => {
  it("permis : 6 par défaut, 20 au plus, la meilleure proposition de chaque recherche, des plus récentes aux plus anciennes", async () => {
    const target = await buildApp(seeded(25).db);
    const byDefault = await list(target, "/api/searches");
    expect(byDefault.status).toBe(200);
    expect(byDefault.body.map((search) => search.id)).toEqual([0, 1, 2, 3, 4, 5].map((i) => searchId(ALICE, i)));
    expect(byDefault.body.every((search) => search.matches.length === 1 && search.matches[0]!.id.endsWith(search.id.slice(-12)))).toBe(true);
    expect(byDefault.body[0]!.matches[0]!.productName).toBe("Pièce 0-1");
    const max = await list(target, "/api/searches?limit=50");
    expect(max.body).toHaveLength(20);
  });
});

// Croquis 44 « Un historique qui raconte » (validé par le fondateur le 16 décembre 2026) : chaque case dit si SA
// proposition (la seule montrée) est gardée (Envies) ou achetée (Mes achats). Ajout compatible : une case sans rien
// garde exactement la forme d'avant ; jamais ce qu'une autre personne a rangé.
// Retour du fondateur sur le build 15 (29 décembre 2026 : « la pièce qui est affichée dans l'historique est en réalité pas
// la bonne quand je clique dessus ») : la case montre la pièce rangée, celle sur laquelle la page s'ouvre, et dit si son
// alerte est allumée (la petite cloche). Avant : toujours la première proposition, jamais dite gardée quand une autre l'était.
describe("les mentions « Gardée » et « Achetée » des cases", () => {
  type Owned = Listed & { wishlistMatchIds?: string[]; alertMatchIds?: string[]; vaultMatchIds?: string[] };
  const URLS = ["/api/searches?limit=20", qs({ limit: "20", before: new Date(BASE + 60_000).toISOString() }), qs({ limit: "20", q: "pièce" })];
  async function tiles(target: FastifyInstance, url: string) {
    const res = await target.inject({ method: "GET", url, headers: { "x-compte": ALICE } });
    expect(res.statusCode, url).toBe(200);
    const body = res.json() as Owned[];
    return (i: number) => body.find((search) => search.id === searchId(ALICE, i))!;
  }
  function owned(fake: ReturnType<typeof seeded>) {
    fake.table("wishlist_items").push(
      { id: "e0000000-0000-4000-8000-000000000001", user_id: ALICE, product_match_id: matchId(ALICE, 0, 1) },
      // La deuxième proposition de la recherche 1 : c'est elle que la case montre.
      { id: "e0000000-0000-4000-8000-000000000002", user_id: ALICE, product_match_id: matchId(ALICE, 1, 2) },
      // Rangée par une autre personne : jamais dite.
      { id: "e0000000-0000-4000-8000-000000000003", user_id: BOB, product_match_id: matchId(ALICE, 2, 1) },
    );
    fake.table("vault_items").push({ id: "f1000000-0000-4000-8000-000000000001", user_id: ALICE, product_match_id: matchId(ALICE, 3, 1) });
    return fake;
  }

  it("les trois chemins (`limit` seul, `before`, `q`) : la proposition montrée, gardée ou achetée ; rien d'autre", async () => {
    const target = await buildApp(owned(seeded(5)).db);
    for (const url of URLS) {
      const entry = await tiles(target, url);
      expect(entry(0).wishlistMatchIds, url).toEqual([matchId(ALICE, 0, 1)]);
      expect(entry(0), url).not.toHaveProperty("vaultMatchIds");
      expect(entry(1).matches.map((match) => match.id), url).toEqual([matchId(ALICE, 1, 2)]);
      expect(entry(1).wishlistMatchIds, url).toEqual([matchId(ALICE, 1, 2)]);
      expect(entry(3).vaultMatchIds, url).toEqual([matchId(ALICE, 3, 1)]);
      for (const i of [2, 4]) {
        expect(entry(i).matches.map((match) => match.id), `${url} ${i}`).toEqual([matchId(ALICE, i, 1)]);
        expect(entry(i), `${url} ${i}`).not.toHaveProperty("wishlistMatchIds");
        expect(entry(i), `${url} ${i}`).not.toHaveProperty("vaultMatchIds");
      }
    }
  });

  /** Une base avec les alertes (0036, 0040, 0041) ; `keep` : la proposition `rank` de la recherche `i` dans les Envies. */
  function withAlerts(count: number, { version = 3 as number | null, ranks = 3 } = {}) {
    resetWishAlertsProbe();
    const fake = seeded(count, {
      rpc: async (fn) => (fn === "wish_alerts_version" && version !== null ? { data: version, error: null } : { data: null, error: { code: "PGRST202", message: "absente" } }),
    });
    for (let i = 0; i < count; i += 1) for (let rank = 3; rank <= ranks; rank += 1) fake.table("product_matches").push(matchRow(ALICE, i, rank));
    let n = 0;
    const keep = (i: number, rank: number, { owner = ALICE, watch, boughtOn = null, keptAt = at(0) }: { owner?: string; watch?: Row; boughtOn?: string | null; keptAt?: string } = {}) => {
      const id = `e1000000-0000-4000-8000-${String((n += 1)).padStart(12, "0")}`;
      fake.table("wishlist_items").push({ id, user_id: owner, product_match_id: matchId(ALICE, i, rank), created_at: keptAt });
      fake.table("wish_tracking").push({ wishlist_item_id: id, user_id: owner, bought_on: boughtOn });
      if (watch) fake.table("wish_watches").push({ wishlist_item_id: id, user_id: owner, notify_price_drop: false, notify_restock: false, notify_sold_out: false, ...watch });
    };
    const buy = (i: number, rank: number) => fake.table("vault_items").push({ id: `f2000000-0000-4000-8000-${String((n += 1)).padStart(12, "0")}`, user_id: ALICE, product_match_id: matchId(ALICE, i, rank), created_at: at(0) });
    return { fake, keep, buy };
  }

  // 1er janvier 2027 (essai du build 16 : « ce n'était pas la pièce que j'ai gardée qui était présentée avec la petite cloche ») : la
  // DERNIÈRE gardée, et non plus d'abord celle dont l'alerte est allumée (tests/derniereGardee.test.ts).
  it("l'ordre : la dernière pièce gardée, puis une achetée, puis la première ; la cloche seulement pour une alerte qui peut partir", async () => {
    const { fake, keep, buy } = withAlerts(9);
    // 0 : gardée 2, puis 3 avec son alerte. 1 : gardée 3 avec son alerte, puis 2 sans. 2 : la 1 achetée, la 3 gardée. 3 : la 2 achetée.
    const [before, after] = ["2026-11-20T10:00:00.000Z", "2026-11-20T11:00:00.000Z"];
    keep(0, 2, { keptAt: before });
    keep(0, 3, { keptAt: after, watch: { notify_price_drop: true } });
    keep(1, 3, { keptAt: before, watch: { notify_price_drop: true } });
    keep(1, 2, { keptAt: after });
    buy(2, 1);
    keep(2, 3, { watch: { notify_restock: true } });
    buy(3, 2);
    // 4 : gardée puis achetée. 5 : la même pièce achetée depuis un autre résultat. 6 : « Épuisé » seul, caché dans l'app.
    keep(4, 2, { watch: { notify_price_drop: true } });
    buy(4, 2);
    keep(5, 2, { watch: { notify_price_drop: true }, boughtOn: "2026-11-20" });
    keep(6, 2, { watch: { notify_sold_out: true } });
    // 7 : l'alerte d'une autre personne sur la même proposition. 8 : rien.
    keep(7, 2, { owner: BOB, watch: { notify_price_drop: true } });
    const target = await buildApp(fake.db);
    for (const url of URLS) {
      const entry = await tiles(target, url);
      const shown = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => entry(i).matches.map((match) => match.id));
      expect(shown, url).toEqual([[0, 3], [1, 2], [2, 3], [3, 2], [4, 2], [5, 2], [6, 2], [7, 1], [8, 1]].map(([i, rank]) => [matchId(ALICE, i!, rank!)]));
      expect([0, 1, 2, 3, 4, 5, 6, 7, 8].filter((i) => entry(i).alertMatchIds !== undefined), url).toEqual([0, 2]);
      expect(entry(0).alertMatchIds, url).toEqual([matchId(ALICE, 0, 3)]);
      expect([0, 1, 2, 3, 4, 5, 6, 7, 8].filter((i) => entry(i).wishlistMatchIds !== undefined), url).toEqual([0, 1, 2, 4, 5, 6]);
      expect([0, 1, 2, 3, 4, 5, 6, 7, 8].filter((i) => entry(i).vaultMatchIds !== undefined), url).toEqual([3, 4]);
    }
  });

  it("refusé : une pièce gardée chez une boutique masquée depuis, ou qui ne correspond pas aux mots cherchés ; base sans les alertes : gardée, sans cloche", async () => {
    const hidden = withAlerts(2);
    hidden.keep(0, 2, { watch: { notify_price_drop: true } });
    hidden.keep(1, 2, { watch: { notify_price_drop: true } });
    hidden.fake.table("product_matches").find((row) => row.id === matchId(ALICE, 0, 2))!.merchant_url = "https://replica-exemple.test/0";
    const entry = await tiles(await buildApp(hidden.fake.db), URLS[0]!);
    expect(entry(0).matches[0]!.id).toBe(matchId(ALICE, 0, 1));
    expect(entry(0)).not.toHaveProperty("alertMatchIds");
    // « Pièce 1-3 » : la proposition gardée (1-2) ne porte pas ces mots, la case reste celle qui les porte.
    const words = await tiles(await buildApp(hidden.fake.db), qs({ limit: "20", q: "pièce 1-3" }));
    expect(words(1).matches[0]!.id).toBe(matchId(ALICE, 1, 3));
    expect(words(1)).not.toHaveProperty("wishlistMatchIds");

    const without = withAlerts(1, { version: null });
    without.keep(0, 2, { watch: { notify_price_drop: true } });
    const old = await tiles(await buildApp(without.fake.db), URLS[0]!);
    expect(old(0).wishlistMatchIds).toEqual([matchId(ALICE, 0, 2)]);
    expect(old(0)).not.toHaveProperty("alertMatchIds");
  });

  it("alertes illisibles : la pièce gardée reste sur la case, sans cloche ; le journal ne dit ni compte ni pièce", async () => {
    const { fake, keep } = withAlerts(1);
    keep(0, 2, { watch: { notify_price_drop: "oui" } });
    const lines: string[] = [];
    const entry = await tiles(await buildApp(fake.db, lines), URLS[0]!);
    expect(entry(0).wishlistMatchIds).toEqual([matchId(ALICE, 0, 2)]);
    expect(entry(0)).not.toHaveProperty("alertMatchIds");
    const failures = lines.filter((line) => line.includes("Échec de lecture des pièces déjà gardées"));
    expect(failures).toHaveLength(1);
    expect(failures[0]).not.toMatch(new RegExp(`${ALICE}|Pièce`));
  });

  it("lecture des Envies impossible : l'historique s'affiche quand même, sans mention", async () => {
    const target = await buildApp(seeded(3, { missing: ["wishlist_items", "vault_items"] }).db);
    const res = await target.inject({ method: "GET", url: "/api/searches?limit=20", headers: { "x-compte": ALICE } });
    expect(res.statusCode).toBe(200);
    const body = res.json() as Owned[];
    expect(body).toHaveLength(3);
    expect(body.some((search) => "wishlistMatchIds" in search || "vaultMatchIds" in search)).toBe(false);
  });
});

describe("`before` : la suite de l'historique", () => {
  it("permis : seulement les recherches plus anciennes, par pages de 20, sans doublon, jusqu'au bout ; refusé : celles d'un autre membre", async () => {
    const fake = seeded(45);
    fake.table("product_searches").push(searchRow(BOB, 100, { created_at: at(30) }));
    fake.table("product_matches").push(matchRow(BOB, 100, 1));
    const target = await buildApp(fake.db);
    const first = await list(target, "/api/searches?limit=20");
    const second = await list(target, qs({ limit: "20", before: first.body.at(-1)!.createdAt }));
    const third = await list(target, qs({ limit: "20", before: second.body.at(-1)!.createdAt }));
    const fourth = await list(target, qs({ limit: "20", before: third.body.at(-1)!.createdAt }));
    expect([first, second, third, fourth].map((page) => page.body.length)).toEqual([20, 20, 5, 0]);
    const ids = [first, second, third].flatMap((page) => page.body.map((search) => search.id));
    expect(new Set(ids).size).toBe(45);
    expect(ids).toEqual(Array.from({ length: 45 }, (_, i) => searchId(ALICE, i)));
    expect(ids).not.toContain(searchId(BOB, 100));
  });

  it("permis : une recherche sans proposition encore montrée est sautée, la page se remplit avec les suivantes", async () => {
    const fake = seeded(60);
    // Recherches 20 à 24 : leurs propositions viennent toutes d'une boutique masquée.
    for (const row of fake.table("product_matches")) {
      const i = Number(String(row.search_id).slice(-12));
      if (i >= 20 && i < 25) row.merchant_url = `https://replica-exemple.test/${i}`;
    }
    expect(keptMatchRows([{ merchant_url: "https://replica-exemple.test/1", price_min: null, currency: null }])).toHaveLength(0);
    const target = await buildApp(fake.db);
    const next = await list(target, qs({ limit: "20", before: at(19) }));
    expect(next.body.map((search) => search.id)).toEqual(Array.from({ length: 20 }, (_, k) => searchId(ALICE, 25 + k)));
  });
});

describe("`q` : chercher dans ses recherches passées", () => {
  function catalogue() {
    const fake = seeded(8);
    const set = (i: number, rank: number, fields: Row) => Object.assign(fake.table("product_matches").find((row) => row.id === matchId(ALICE, i, rank))!, fields);
    set(2, 2, { product_name: "Veste en daim marron" });
    set(5, 1, { brand: "Exemplor" });
    set(6, 2, { merchant_name: "Atelier Nuage" });
    // Une veste en daim chez une boutique masquée : jamais montrée.
    set(7, 1, { product_name: "Veste en daim noire", merchant_url: "https://replica-exemple.test/veste" });
    // Recherche d'avant le 27 octobre : son texte tapé n'est jamais fouillé.
    Object.assign(fake.table("product_searches").find((row) => row.id === searchId(ALICE, 4))!, { query: "veste en daim pour Léa" });
    // Bob a aussi une veste en daim.
    fake.table("product_searches").push(searchRow(BOB, 50, { created_at: at(1) }));
    fake.table("product_matches").push(matchRow(BOB, 50, 1, { product_name: "Veste en daim de Bob" }));
    return fake;
  }

  it("permis : la proposition qui correspond (pas la meilleure), dans le nom, la marque ou la boutique, sans tenir compte de la casse", async () => {
    const target = await buildApp(catalogue().db);
    const veste = await list(target, qs({ q: "VESTE EN DAIM", limit: "20" }));
    expect(veste.status).toBe(200);
    expect(veste.body.map((search) => search.id)).toEqual([searchId(ALICE, 2)]);
    expect(veste.body[0]!.matches).toHaveLength(1);
    expect(veste.body[0]!.matches[0]!.id).toBe(matchId(ALICE, 2, 2));
    expect(veste.body[0]!.matches[0]!.productName).toBe("Veste en daim marron");
    expect((await list(target, qs({ q: "exemplor", limit: "20" }))).body.map((search) => search.matches[0]!.id)).toEqual([matchId(ALICE, 5, 1)]);
    expect((await list(target, qs({ q: "nuage", limit: "20" }))).body.map((search) => search.matches[0]!.id)).toEqual([matchId(ALICE, 6, 2)]);
  });

  it("refusé : la recherche d'un autre membre, une boutique masquée, le texte tapé d'une ancienne recherche", async () => {
    const target = await buildApp(catalogue().db);
    const ids = (await list(target, qs({ q: "daim", limit: "20" }))).body.map((search) => search.id);
    expect(ids).toEqual([searchId(ALICE, 2)]);
    expect((await list(target, qs({ q: "Léa", limit: "20" }))).body).toEqual([]);
    // Bob, lui, retrouve la sienne.
    expect((await list(target, qs({ q: "daim", limit: "20" }), BOB)).body.map((search) => search.id)).toEqual([searchId(BOB, 50)]);
  });

  it("refusé : virgules, parenthèses et jokers tapés ne cassent ni n'élargissent le filtre ; permis : ils sont cherchés tels quels", async () => {
    const fake = catalogue();
    Object.assign(fake.table("product_matches").find((row) => row.id === matchId(ALICE, 3, 1))!, { product_name: "Sac (édition 100%), cuir" });
    const target = await buildApp(fake.db);
    for (const q of ["%%", "__", "**", "a,b(c)", "),product_name.ilike.*"]) {
      const res = await list(target, qs({ q, limit: "20" }));
      expect(res.status, q).toBe(200);
      expect(res.body, q).toEqual([]);
    }
    expect((await list(target, qs({ q: "100%), cu", limit: "20" }))).body.map((search) => search.matches[0]!.id)).toEqual([matchId(ALICE, 3, 1)]);
  });

  it("permis : `q` et `before` ensemble, par pages, au-delà des premières recherches parcourues", async () => {
    const count = HISTORY_SCAN_BATCH * 2 + 30;
    const fake = seeded(count);
    // Une recherche sur dix a une écharpe en 2e proposition.
    for (let i = 0; i < count; i += 10) Object.assign(fake.table("product_matches").find((row) => row.id === matchId(ALICE, i, 2))!, { product_name: `Écharpe ${i}` });
    const target = await buildApp(fake.db);
    const first = await list(target, qs({ q: "écharpe", limit: "20" }));
    const second = await list(target, qs({ q: "écharpe", limit: "20", before: first.body.at(-1)!.createdAt }));
    const third = await list(target, qs({ q: "écharpe", limit: "20", before: second.body.at(-1)!.createdAt }));
    expect([first, second, third].map((page) => page.body.length)).toEqual([20, 3, 0]);
    const found = [...first.body, ...second.body].map((search) => search.id);
    expect(found).toEqual(Array.from({ length: 23 }, (_, k) => searchId(ALICE, k * 10)));
  });

  it("permis : « Max rows » de Supabase plus petit qu'une page, rien n'est perdu", async () => {
    const fake = seeded(30, { maxRows: 7 });
    Object.assign(fake.table("product_matches").find((row) => row.id === matchId(ALICE, 29, 2))!, { product_name: "Ceinture tressée" });
    const target = await buildApp(fake.db);
    expect((await list(target, qs({ q: "ceinture", limit: "20" }))).body.map((search) => search.id)).toEqual([searchId(ALICE, 29)]);
  });
});

describe("vie privée : les mots tapés ne sont ni gardés ni écrits dans le journal", () => {
  const WORDS = "Robe zéphyrine";

  it("permis : réponse normale, le journal ne note que la route ; rien d'écrit dans la base", async () => {
    const lines: string[] = [];
    const fake = seeded(5);
    const before = JSON.stringify([...fake.tables]);
    const target = await buildApp(fake.db, lines);
    expect((await list(target, qs({ q: WORDS, limit: "20" }))).status).toBe(200);
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join("\n")).not.toMatch(/zéphyrine|z%C3%A9phyrine|Robe/i);
    expect(lines.join("\n")).toContain("/api/searches");
    // Les Envies et les achats, lus en même temps (29 décembre 2026), restent vides : seules les tables remplies comptent.
    expect(JSON.stringify([...fake.tables].filter(([, rows]) => rows.length > 0))).toBe(before);
  });

  it("refusé : aucun mot tapé ne part vers la base (ni `ilike`, ni dans une valeur de filtre) ; permis : la recherche trouve quand même", async () => {
    const fake = seeded(5);
    Object.assign(fake.table("product_matches").find((row) => row.id === matchId(ALICE, 3, 2))!, { product_name: "Robe zéphyrine longue" });
    // Chaque appel fait au client de la base est noté, avec ses arguments.
    const sent: string[] = [];
    const spy = (target: unknown): unknown =>
      typeof target === "function" || (typeof target === "object" && target !== null)
        ? new Proxy(target as object, {
            get(obj, key, receiver) {
              const value = Reflect.get(obj, key, receiver);
              if (typeof value !== "function") return key === "then" ? value : spy(value);
              return (...args: unknown[]) => {
                sent.push(`${String(key)}(${JSON.stringify(args)})`);
                const result = (value as (...a: unknown[]) => unknown).apply(obj, args);
                return result instanceof Promise ? result : spy(result);
              };
            },
          })
        : target;
    const target = await buildApp(spy(fake.db));
    const res = await list(target, qs({ q: WORDS, limit: "20" }));
    expect(res.status).toBe(200);
    expect(res.body.map((search) => search.matches[0]!.id)).toEqual([matchId(ALICE, 3, 2)]);
    expect(sent.some((call) => call.startsWith("from("))).toBe(true);
    expect(sent.join("\n")).not.toMatch(/ilike|zéphyrine|z%C3%A9phyrine|Robe/i);
  });

  it("refusé : lecture impossible — 500, et toujours aucun mot dans le journal", async () => {
    const lines: string[] = [];
    const target = await buildApp(seeded(5, { missing: ["product_matches"] }).db, lines);
    expect((await list(target, qs({ q: WORDS, limit: "20" }))).status).toBe(500);
    expect(lines.join("\n")).toContain("Échec de lecture de la suite de l'historique des recherches");
    expect(lines.join("\n")).not.toMatch(/zéphyrine|z%C3%A9phyrine|Robe/i);
  });
});

// Lot 7 « fluidité » (audit du 18 décembre 2026, cause n° 2 : une recherche dans l'historique prenait 4,5 s, 12 à 20
// lectures de la base l'une après l'autre). Les lectures d'un même tour partent ensemble ; les réponses, elles, ne
// changent pas d'un octet.
describe("lot 7 : mêmes réponses qu'avant, lectures en même temps", () => {
  beforeEach(() => resetSearchEraseProbe());
  afterEach(() => resetSearchEraseProbe());

  /** La lecture d'AVANT le lot 7 (3035ea7), recopiée telle quelle : une lecture après l'autre, propositions en
   * entier (« * »). Sert de référence : la nouvelle doit rendre exactement la même chose. */
  const ancienne = (() => {
    const MATCH_READ_CHUNK = 20;
    const SEARCH_REFS = z.array(z.object({ id: z.string(), created_at: z.string() }));
    async function allMatches(fastify: FastifyInstance, searchIds: readonly string[]): Promise<Map<string, MatchRow[]>> {
      const bySearch = new Map<string, MatchRow[]>();
      for (const part of chunks(searchIds, MATCH_READ_CHUNK)) {
        const rows = await readAll(
          "Historique : propositions",
          () => fastify.supabaseAdmin.from("product_matches").select("*", { count: "exact" }).in("search_id", part),
          ["search_id", "rank", "id"]
        );
        const matches = parseMatchRows(rows);
        if (!matches) throw new DatabaseReadError("Historique : propositions illisibles");
        for (const match of matches) bySearch.set(match.search_id, [...(bySearch.get(match.search_id) ?? []), match]);
      }
      for (const list of bySearch.values()) list.sort((a, b) => a.rank - b.rank);
      return bySearch;
    }
    function completedSearches(fastify: FastifyInstance, userId: string, columns: string, before: string | undefined, limit: number, hideErased: boolean) {
      let query = fastify.supabaseAdmin.from("product_searches").select(columns).eq("user_id", userId).eq("status", "completed");
      if (hideErased) query = query.is("erased_at", null);
      if (before) query = query.lt("created_at", before);
      return query.order("created_at", { ascending: false }).limit(limit);
    }
    async function historyPage(fastify: FastifyInstance, userId: string, limit: number, before: string | undefined): Promise<HistoryEntry[]> {
      const entries: HistoryEntry[] = [];
      let cursor = before;
      const hideErased = await searchEraseReady(fastify);
      for (let round = 0; round < 5 && entries.length < limit; round += 1) {
        const { data, error } = await completedSearches(fastify, userId, "*", cursor, limit, hideErased);
        if (error) throw new DatabaseReadError("Historique : recherches illisibles");
        const rows = parseSearchRows(Array.isArray(data) ? data.filter((row) => !isErasedRow(row)) : data);
        if (!rows) throw new DatabaseReadError("Historique : recherches illisibles");
        const matches = await allMatches(
          fastify,
          rows.map((row) => row.id)
        );
        for (const row of rows) {
          const top = keptMatchRows(matches.get(row.id) ?? [])[0];
          if (top && entries.length < limit) entries.push({ row, match: top });
        }
        const last: unknown = Array.isArray(data) ? data[data.length - 1] : undefined;
        const lastCreatedAt = typeof last === "object" && last !== null ? (last as { created_at?: unknown }).created_at : undefined;
        if (typeof lastCreatedAt !== "string") break;
        cursor = lastCreatedAt;
      }
      return entries;
    }
    async function historySearch(fastify: FastifyInstance, userId: string, limit: number, before: string | undefined, q: string): Promise<HistoryEntry[]> {
      const entries: HistoryEntry[] = [];
      let cursor = before;
      const hideErased = await searchEraseReady(fastify);
      for (let scanned = 0; scanned < HISTORY_SCAN_MAX && entries.length < limit; ) {
        const { data, error } = await completedSearches(fastify, userId, "id, created_at", cursor, HISTORY_SCAN_BATCH, hideErased);
        if (error) throw new DatabaseReadError("Historique : recherches illisibles");
        const parsed = SEARCH_REFS.safeParse(data ?? []);
        if (!parsed.success) throw new DatabaseReadError("Historique : recherches illisibles");
        const batch = parsed.data;
        scanned += batch.length;
        if (batch.length === 0) break;
        const ids = batch.map((ref) => ref.id);
        const matches = await allMatches(fastify, ids);
        const hits = new Map<string, MatchRow>();
        for (const id of ids) {
          const hit = keptMatchRows(matches.get(id) ?? []).find((match) => matchesHistoryQuery(match, q));
          if (hit) hits.set(id, hit);
        }
        const candidates = ids.filter((id) => hits.has(id));
        for (const part of chunks(candidates, MATCH_READ_CHUNK)) {
          if (entries.length >= limit) break;
          const { data: searchData, error: searchError } = await fastify.supabaseAdmin.from("product_searches").select("*").in("id", part).eq("user_id", userId);
          if (searchError) throw new DatabaseReadError("Historique : recherches illisibles");
          const rows = parseSearchRows(Array.isArray(searchData) ? searchData.filter((row) => !isErasedRow(row)) : searchData);
          if (!rows) throw new DatabaseReadError("Historique : recherches illisibles");
          const rowById = new Map(rows.map((row) => [row.id, row]));
          for (const id of part) {
            const row = rowById.get(id);
            const hit = hits.get(id);
            if (row && hit && entries.length < limit) entries.push({ row, match: hit });
          }
        }
        cursor = batch[batch.length - 1]!.created_at;
      }
      return entries;
    }
    return (fastify: FastifyInstance, userId: string, options: { limit: number; before?: string; q?: string }) =>
      options.q !== undefined ? historySearch(fastify, userId, options.limit, options.before, options.q) : historyPage(fastify, userId, options.limit, options.before);
  })();

  /** Un historique varié et fixe (tirage pseudo-aléatoire, graine donnée) : recherches réussies ou non, effacées (avec
   * leurs propositions encore là), propositions de 0 à 6 aux rangs non suivis, boutiques masquées, prix, origines,
   * colonnes facultatives ; Bob aussi. Pièces, marques et boutiques fictives. */
  function varied(count: number, options: FakeDbOptions = {}) {
    let seed = 20261218;
    const rnd = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const pick = <T,>(list: readonly T[]) => list[Math.floor(rnd() * list.length)]!;
    const fake = fakeSupabase(options);
    for (const [owner, total] of [
      [ALICE, count],
      [BOB, 30],
    ] as const) {
      for (let i = 0; i < total; i += 1) {
        fake.table("product_searches").push(
          searchRow(owner, i, {
            created_at: at(owner === BOB ? i * 3 + 1 : i),
            status: rnd() < 0.08 ? pick(["failed", "processing"]) : "completed",
            ...(rnd() < 0.05 ? { erased_at: at(0) } : {}),
          })
        );
        const ranks = Array.from({ length: 12 }, (_, k) => k + 1)
          .sort(() => rnd() - 0.5)
          .slice(0, Math.floor(rnd() * 7));
        for (const rank of ranks) {
          const price = rnd() < 0.5 ? null : rnd() < 0.1 ? 1.5 : Math.round(rnd() * 30000) / 100;
          fake.table("product_matches").push(
            matchRow(owner, i, rank, {
              product_name: `${pick(["Veste en daim", "Sac cuir noir", "Ceinture tressée", "Robe longue", "Écharpe laine"])} ${i}-${rank}`,
              brand: pick([null, "Exemplor", "Nuage"]),
              merchant_name: pick(["Boutique Exemple", "Atelier Nuage", null]),
              merchant_url: rnd() < 0.12 ? `https://replica-exemple.test/${i}/${rank}` : `https://boutique-exemple.test/${i}/${rank}`,
              image_hd_url: rnd() < 0.3 ? `https://images.example.test/hd/${i}-${rank}.jpg` : null,
              price_min: price,
              price_max: price === null ? null : price + 10,
              currency: price === null ? null : pick(["EUR", "USD"]),
              origin: pick(["lens", "lens", "shopping", "words"]),
              lens_rank: rnd() < 0.3 ? rank : null,
              brand_shop: rnd() < 0.1 ? true : null,
              title_tier: rnd() < 0.3 ? Math.floor(rnd() * 3) : null,
              in_stock: rnd() < 0.3 ? rnd() < 0.5 : null,
              // Colonnes que la réponse n'utilise pas (« Voir les boutiques », 0027).
              provider_page_token: "jeton-exemple",
              stores: null,
            })
          );
        }
      }
    }
    return fake;
  }

  const serverOn = (db: unknown) => ({ supabaseAdmin: db, log: { warn: () => {}, error: () => {}, info: () => {} } }) as unknown as FastifyInstance;

  /** Toutes les pages, `before` après `before`, jusqu'à une page vide (ou une erreur). */
  async function allPages(read: typeof readHistory, fastify: FastifyInstance, user: string, options: { limit: number; q?: string; before?: string }) {
    const pages: (HistoryEntry[] | string)[] = [];
    let before = options.before;
    for (let page = 0; page < 40; page += 1) {
      const entries = await read(fastify, user, { ...options, before }).catch((error: unknown) => `${(error as Error).constructor.name} : ${(error as Error).message}`);
      pages.push(entries);
      if (typeof entries === "string" || entries.length === 0) break;
      before = entries.at(-1)!.row.created_at;
    }
    return pages;
  }

  it("permis : sur un historique varié, chaque page (avec ou sans `q`, toutes les suites) est EXACTEMENT celle d'avant, « Max rows » petit, base sans 0059 ou propositions illisibles compris", async () => {
    const variants: [string, FakeDbOptions][] = [
      ["base normale", {}],
      ["« Max rows » à 7", { maxRows: 7 }],
      ["base sans 0059", { missingColumns: { product_searches: ["erased_at"] } }],
      ["propositions illisibles", { missing: ["product_matches"] }],
    ];
    let compared = 0;
    for (const [label, options] of variants) {
      resetSearchEraseProbe();
      const fastify = serverOn(varied(230, options).db);
      for (const user of [ALICE, BOB]) {
        for (const read of [{ limit: 20 }, { limit: 6 }, { limit: 20, before: at(150) }, ...["veste", "EXEMPLOR", "ceinture tressée", "zz-rien", "12-"].flatMap((q) => [{ q, limit: 20 }, { q, limit: 3 }])]) {
          const now = await allPages(readHistory, fastify, user, read);
          const before = await allPages(ancienne, fastify, user, read);
          expect(now, `${label} ${user} ${JSON.stringify(read)}`).toEqual(before);
          compared += now.length;
        }
      }
    }
    // Assez de pages comparées pour que l'égalité veuille dire quelque chose (des pleines, des vides, des erreurs).
    expect(compared).toBeGreaterThan(200);
  });

  /** La fausse base, dont les lectures des tables `watched` prennent un peu de temps (une vraie base répond en 50 à
   * 200 ms) : chaque lecture est notée (table, colonnes, filtre .in(), début et fin), et le nombre de lectures en
   * cours en même temps est compté. */
  function slowReads(db: unknown, watched: readonly string[]) {
    const reads: { table: string; columns: string; inColumn: string | null; ids: number }[] = [];
    const events: string[] = [];
    const stats = { inFlight: 0, max: 0, reads, events };
    const real = db as { from: (table: string) => object } & Record<string, unknown>;
    const timed = <T,>(table: string, read: { table: string; columns: string; inColumn: string | null; ids: number }, run: () => PromiseLike<T>): Promise<T> => {
      reads.push(read);
      events.push(`début ${table}`);
      stats.inFlight += 1;
      stats.max = Math.max(stats.max, stats.inFlight);
      return new Promise<void>((resolve) => setTimeout(resolve, 5))
        .then(run)
        .finally(() => {
          stats.inFlight -= 1;
          events.push(`fin ${table}`);
        });
    };
    const from = (table: string) => {
      const chain = real.from(table) as Record<string | symbol, unknown>;
      if (!watched.includes(table)) return chain;
      const read = { table, columns: "*", inColumn: null as string | null, ids: 0 };
      const proxy: object = new Proxy(chain, {
        get(target, key) {
          const value = Reflect.get(target, key) as unknown;
          if (typeof value !== "function") return value;
          const call = value as (...args: unknown[]) => unknown;
          if (key === "range") return (from: number, to: number) => timed(table, read, () => call.call(target, from, to) as PromiseLike<unknown>);
          if (key === "then")
            return (resolve: (v: unknown) => unknown, reject?: (r: unknown) => unknown) =>
              timed(table, read, () => new Promise((ok, ko) => void call.call(target, ok, ko))).then(resolve, reject);
          return (...args: unknown[]) => {
            if (key === "select") read.columns = String(args[0] ?? "*");
            if (key === "in") {
              read.inColumn = String(args[0]);
              read.ids = (args[1] as unknown[]).length;
            }
            const result = call.apply(target, args);
            return result === target ? proxy : result;
          };
        },
      });
      return proxy;
    };
    return { db: { ...real, from }, stats };
  }

  it("permis : les 5 paquets de propositions d'un tour de 100 recherches partent ensemble, sans attendre la réponse du premier", async () => {
    const { db, stats } = slowReads(seeded(HISTORY_SCAN_BATCH).db, ["product_matches"]);
    const target = await buildApp(db);
    const res = await list(target, qs({ q: "introuvable", limit: "20" }));
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
    expect(MATCH_READS_AT_ONCE).toBe(HISTORY_SCAN_BATCH / 20);
    // Avant le lot 7 : 1 (chaque paquet attendait le précédent). Maintenant : les 5 en même temps.
    expect(stats.max).toBe(MATCH_READS_AT_ONCE);
    expect(stats.events.slice(0, 5)).toEqual(Array.from({ length: 5 }, () => "début product_matches"));
    expect(stats.reads).toHaveLength(5);
  });

  it("refusé : jamais plus de 5 lectures à la fois, même sur un long historique ; permis : chaque recherche lue une fois, tour après tour", async () => {
    const count = HISTORY_SCAN_BATCH * 2 + 50;
    const { db, stats } = slowReads(seeded(count).db, ["product_matches", "product_searches"]);
    const target = await buildApp(db);
    expect((await list(target, qs({ q: "introuvable", limit: "20" }))).body).toEqual([]);
    expect(stats.max).toBe(MATCH_READS_AT_ONCE);
    const matchReads = stats.reads.filter((read) => read.table === "product_matches");
    // 3 tours (100, 100, 50 recherches) : 5 + 5 + 3 paquets de 20 au plus, rien de lu deux fois.
    expect(matchReads.map((read) => read.ids)).toEqual([...Array(10).fill(20), 20, 20, 10]);
    // Les tours (identifiants des recherches, 100 à la fois) : 3 pleins ou partiels, puis un vide qui arrête la lecture.
    // Le tour suivant attend la fin des paquets du précédent (la suite de l'historique en dépend).
    const refs = stats.reads.filter((read) => read.table === "product_searches" && read.columns === "id, created_at");
    expect(refs).toHaveLength(4);
    let tour = 0;
    let open = 0;
    for (const event of stats.events) {
      if (event === "début product_searches") tour += 1;
      if (event === "début product_matches") open += 1;
      if (event === "fin product_matches") open -= 1;
      // Jamais un tour lancé pendant que des paquets du précédent sont en cours.
      if (event === "début product_searches") expect(open, `tour ${tour}`).toBe(0);
    }
  });

  it("permis : le parcours ne lit que les colonnes qui servent à trouver ; la ligne entière seulement pour les propositions trouvées, avec leurs recherches", async () => {
    const fake = seeded(60);
    for (const i of [3, 17, 44]) Object.assign(fake.table("product_matches").find((row) => row.id === matchId(ALICE, i, 2))!, { product_name: `Écharpe ${i}` });
    const { db, stats } = slowReads(fake.db, ["product_matches", "product_searches"]);
    const target = await buildApp(db);
    const found = await list(target, qs({ q: "écharpe", limit: "20" }));
    expect(found.body.map((search) => search.matches[0]!.id)).toEqual([3, 17, 44].map((i) => matchId(ALICE, i, 2)));
    const matchReads = stats.reads.filter((read) => read.table === "product_matches");
    const scan = matchReads.filter((read) => read.inColumn === "search_id");
    expect(scan.length).toBeGreaterThan(0);
    expect(scan.every((read) => read.columns === HISTORY_SCAN_COLUMNS)).toBe(true);
    expect(HISTORY_SCAN_COLUMNS).toBe("id, search_id, rank, product_name, brand, merchant_name, merchant_url, price_min, currency");
    // Seules les 3 propositions trouvées sont relues en entier, par identifiant…
    expect(matchReads.filter((read) => read.columns === "*")).toEqual([{ table: "product_matches", columns: "*", inColumn: "id", ids: 3 }]);
    // … en même temps que leurs recherches (lecture « * » par identifiant).
    const shown = stats.events.lastIndexOf("début product_matches");
    expect(stats.events.slice(shown, shown + 2)).toEqual(["début product_matches", "début product_searches"]);
    // La réponse garde toutes les colonnes de la proposition (image, prix, origine…), comme avant.
    expect(found.body[0]!.matches[0]).toMatchObject({ productName: "Écharpe 3", imageUrl: "https://images.example.test/3-2.jpg" });
  });

  it("refusé : un seul paquet illisible parmi ceux qui partent ensemble — 500 comme avant, aucun mot dans le journal, aucune page partielle", async () => {
    const lines: string[] = [];
    const fake = seeded(HISTORY_SCAN_BATCH);
    let reads = 0;
    const real = fake.db as unknown as { from: (table: string) => Record<string, unknown> };
    const db = {
      ...real,
      from(table: string) {
        const chain = real.from(table);
        if (table !== "product_matches") return chain;
        reads += 1;
        // Le 3ᵉ paquet échoue (panne passagère) ; les autres répondent normalement.
        if (reads !== 3) return chain;
        const failing: object = new Proxy(chain, {
          get(target, key) {
            if (key === "range") return async () => ({ data: null, error: { message: "délai dépassé" }, count: null });
            const value = Reflect.get(target, key) as unknown;
            if (typeof value !== "function") return value;
            return (...args: unknown[]) => {
              const result = (value as (...a: unknown[]) => unknown).apply(target, args);
              return result === target ? failing : result;
            };
          },
        });
        return failing;
      },
    };
    const target = await buildApp(db, lines);
    const res = await list(target, qs({ q: "Robe zéphyrine", limit: "20" }));
    expect(reads).toBe(5);
    expect(res.status).toBe(500);
    expect(lines.join("\n")).toContain("Échec de lecture de la suite de l'historique des recherches");
    expect(lines.join("\n")).not.toMatch(/zéphyrine|z%C3%A9phyrine|Robe/i);
  });

  it("permis : « Gardée » et « Achetée » lues dès le début, avec les recherches ; liens affiliés et signalements ensemble à la fin, sur les deux chemins de l'historique, mêmes cases", async () => {
    const fake = seeded(5);
    fake.table("affiliate_links").push({ id: "c1000000-0000-4000-8000-000000000001", product_match_id: matchId(ALICE, 1, 1), affiliate_url: "https://lien-affilie.example.test/1" });
    fake.table("match_feedback").push({ id: "c2000000-0000-4000-8000-000000000001", user_id: ALICE, match_id: matchId(ALICE, 2, 1), reason: "wrong_item" });
    fake.table("wishlist_items").push({ id: "c3000000-0000-4000-8000-000000000001", user_id: ALICE, product_match_id: matchId(ALICE, 3, 1) });
    fake.table("vault_items").push({ id: "c4000000-0000-4000-8000-000000000001", user_id: ALICE, product_match_id: matchId(ALICE, 4, 1) });
    const extras = ["affiliate_links", "match_feedback", "wishlist_items", "vault_items", "product_searches"];
    for (const url of ["/api/searches?limit=20", qs({ limit: "20", before: new Date(BASE + 60_000).toISOString() }), qs({ q: "pièce", limit: "20" })]) {
      const { db, stats } = slowReads(fake.db, extras);
      const target = await buildApp(db);
      const res = await target.inject({ method: "GET", url, headers: { "x-compte": ALICE } });
      expect(res.statusCode, url).toBe(200);
      // Choisir la case demande de savoir ce qui est rangé (29 décembre 2026) : lu sans rien attendre, avant même la réponse
      // des recherches ; aucune attente de plus.
      const at = (event: string) => stats.events.indexOf(event);
      for (const table of ["wishlist_items", "vault_items"]) expect(at(`début ${table}`), `${url} ${table}`).toBeLessThan(at("fin product_searches"));
      const end = Math.max(at("début affiliate_links"), at("début match_feedback"));
      expect(end, url).toBeLessThan(Math.min(at("fin affiliate_links"), at("fin match_feedback")));
      const body = res.json() as (Listed & { matches: { affiliateUrl: string; feedbackReason: string | null }[]; wishlistMatchIds?: string[]; vaultMatchIds?: string[] })[];
      const entry = (i: number) => body.find((search) => search.id === searchId(ALICE, i))!;
      expect(entry(1).matches[0]!.affiliateUrl, url).toBe("https://lien-affilie.example.test/1");
      expect(entry(2).matches[0]!.feedbackReason, url).toBe("wrong_item");
      expect(entry(3).wishlistMatchIds, url).toEqual([matchId(ALICE, 3, 1)]);
      expect(entry(4).vaultMatchIds, url).toEqual([matchId(ALICE, 4, 1)]);
      expect(entry(0), url).not.toHaveProperty("wishlistMatchIds");
      await app?.close();
      app = null;
    }
  });

  it("permis : un résultat rouvert lit ensemble ses liens affiliés, ses signalements et ce qui est rangé (ménage avant le build 16 : l'un après l'autre avant), même réponse", async () => {
    const fake = seeded(1);
    fake.table("affiliate_links").push({ id: "c1000000-0000-4000-8000-000000000001", product_match_id: matchId(ALICE, 0, 1), affiliate_url: "https://lien-affilie.example.test/1" });
    fake.table("match_feedback").push({ id: "c2000000-0000-4000-8000-000000000001", user_id: ALICE, match_id: matchId(ALICE, 0, 2), reason: "wrong_item" });
    fake.table("vault_items").push({ id: "c4000000-0000-4000-8000-000000000001", user_id: ALICE, product_match_id: matchId(ALICE, 0, 1) });
    const extras = ["affiliate_links", "match_feedback", "wishlist_items", "vault_items"];
    const { db, stats } = slowReads(fake.db, extras);
    const target = await buildApp(db);
    const res = await target.inject({ method: "GET", url: `/api/searches/${searchId(ALICE, 0)}`, headers: { "x-compte": ALICE } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      wishlistMatchIds: [],
      vaultMatchIds: [matchId(ALICE, 0, 1)],
      matches: [{ id: matchId(ALICE, 0, 1), affiliateUrl: "https://lien-affilie.example.test/1" }, { id: matchId(ALICE, 0, 2), feedbackReason: "wrong_item" }],
    });
    expect(stats.max).toBe(extras.length);
    expect(stats.reads).toHaveLength(extras.length);
  });
});
