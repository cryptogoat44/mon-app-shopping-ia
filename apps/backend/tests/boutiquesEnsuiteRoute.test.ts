import { randomUUID } from "node:crypto";
import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import multipart from "@fastify/multipart";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SEARCH_CHRONO_STEPS } from "@monapp/shared-types";

// Boutiques ensuite (2026-11-08, migration 0031), partie sans base (aucun
// réseau) : le lancement POST /api/searches/:id/run et la nouvelle route
// POST /api/searches/:id/complement, sur une fausse base EN MÉMOIRE (chaque
// instruction est appliquée d'un bloc, comme une instruction de Postgres).
// Google Lens, l'IA et Google Shopping sont simulés ; le plafond des
// recherches, la limite de l'IA, le disjoncteur et le cache aussi (leurs
// fonctions réelles ont leurs propres tests). Le même verrou sur la vraie base
// de développement : boutiquesEnsuite.test.ts (à lancer sur le Mac).
// Marques, boutiques et mots fictifs.
vi.mock("../src/env.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/env.js")>();
  return { env: { ...original.env, VOIE_C_ENABLED: true, VOIE_C_AI_ENABLED: true, ANTHROPIC_API_KEY: "faux-anthropic", ANTHROPIC_PHOTO_ENABLED: false } };
});
vi.mock("../src/services/visualSearch.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/services/visualSearch.js")>();
  return { ...original, searchProductsByImageUrl: vi.fn() };
});
vi.mock("../src/services/serpapi.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/services/serpapi.js")>();
  return { ...original, serpApiTextProvider: { name: "serpapi", searchByText: vi.fn() } };
});
vi.mock("../src/services/shoppingQueryAi.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/services/shoppingQueryAi.js")>();
  return { ...original, askShoppingQuery: vi.fn() };
});
vi.mock("../src/lib/searchCapacity.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/lib/searchCapacity.js")>();
  return { ...original, reserveSearch: vi.fn(), releaseReservation: vi.fn(), searchCapacityBeforeComplementAi: vi.fn() };
});
vi.mock("../src/lib/aiQuota.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/lib/aiQuota.js")>();
  return { ...original, aiQuotaFor: vi.fn() };
});
vi.mock("../src/lib/searchBreaker.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/lib/searchBreaker.js")>();
  return { ...original, breakerPause: vi.fn(async () => null), observeBreakerAfter: vi.fn(async () => undefined) };
});
vi.mock("../src/lib/searchCache.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/lib/searchCache.js")>();
  return { ...original, readCache: vi.fn(async () => null), writeCache: vi.fn(async () => undefined), purgeExpiredCache: vi.fn(async () => undefined) };
});

import { env } from "../src/env.js";
import searchesRoutes from "../src/routes/searches.js";
import { searchProductsByImageUrl, type VisualMatch } from "../src/services/visualSearch.js";
import { serpApiTextProvider } from "../src/services/serpapi.js";
import { askShoppingQuery } from "../src/services/shoppingQueryAi.js";
import { reserveSearch, releaseReservation, searchCapacityBeforeComplementAi } from "../src/lib/searchCapacity.js";
import { aiQuotaFor } from "../src/lib/aiQuota.js";
import { assertNoUserImage } from "../src/lib/aiSwitches.js";
import { LENS_CACHE_PAYLOAD, resetVoieCSchemaProbe, type LensAnswer } from "../src/lib/voieC.js";
import { readCache, writeCache } from "../src/lib/searchCache.js";
import { COMPLEMENT_PENDING_MAX_MS, COMPLEMENT_RUNNING_MAX_MS, resetDeferredSchemaProbe } from "../src/lib/deferredComplement.js";
import { brandShopColumnReady, resetBrandShopColumnProbe } from "../src/lib/brandShopColumn.js";
import { resetStockColumnProbe, stockColumnReady } from "../src/lib/stockColumn.js";
import { resetVerdictColumnProbe, verdictColumnReady } from "../src/lib/verdictColumn.js";
import type { LensMeasure } from "../src/services/lensMeasure.js";
import type { TextSearchResponse } from "../src/services/searchProvider.js";
import { breakerPause, observeBreakerAfter } from "../src/lib/searchBreaker.js";
import { resetEarlyJobs, waitForEarlyJobs } from "../src/lib/earlyComplement.js";
import { CHRONO_LOG_MESSAGE, flushParkedChronos, resetSearchChronos } from "../src/lib/searchChrono.js";
import { inWaves } from "./vagues.js";

const lensMock = vi.mocked(searchProductsByImageUrl);
const shoppingMock = vi.mocked(serpApiTextProvider.searchByText);
const aiMock = vi.mocked(askShoppingQuery);
const reserveMock = vi.mocked(reserveSearch);
const releaseMock = vi.mocked(releaseReservation);
const capacityMock = vi.mocked(searchCapacityBeforeComplementAi);
const aiQuotaMock = vi.mocked(aiQuotaFor);

const USER = "11111111-1111-4111-8111-111111111111";
const STRANGER = "22222222-2222-4222-8222-222222222222";
const QUERY = "Exemplor veste Nuage 07";
// Les mots tapés sous la photo : « rouge » trie (il est dans le titre de la 3ᵉ
// proposition Lens), « zéphyrine » n'est dans aucun titre. Ni l'un ni
// l'autre ne doivent partir vers l'IA ou Google Shopping en dehors des titres.
const WORDS = "rouge zéphyrine";

// ---- Fausse base en mémoire ----

type Row = Record<string, unknown>;
type Result = { data: unknown; error: { code: string; message: string } | null };

function compare(value: unknown, other: unknown): number {
  const a = typeof value === "string" ? Date.parse(value) : Number(value);
  const b = typeof other === "string" ? Date.parse(other) : Number(other);
  return a - b;
}

const DEFAULTS: Record<string, () => Row> = {
  product_matches: () => ({ id: randomUUID(), origin: "lens", brand: null, lens_rank: null, created_at: new Date().toISOString() }),
  affiliate_links: () => ({ id: randomUUID() }),
};

class FakeDb {
  readonly tables = new Map<string, Row[]>();
  /** Colonnes absentes (base sans 0031) : une lecture qui les nomme échoue. */
  missingColumns = new Set<string>();
  /** Insertions refusées par la base (contrainte, panne) : `true` pour les refuser. */
  refuseInsert: ((table: string, rows: Row[]) => boolean) | null = null;
  /** Mises à jour refusées de la même façon. */
  refuseUpdate: ((table: string, values: Row) => boolean) | null = null;
  /** Chaque insertion tentée dans product_matches (lignes envoyées). */
  readonly matchInserts: Row[][] = [];

  rows(table: string): Row[] {
    if (!this.tables.has(table)) this.tables.set(table, []);
    return this.tables.get(table)!;
  }

  from(table: string) {
    return new FakeQuery(this, table);
  }

  readonly storage = {
    from: () => ({
      upload: async () => ({ error: null }),
      createSignedUrl: async () => ({ data: { signedUrl: "https://stockage.example/analyse-signee.jpg" }, error: null }),
      remove: async () => ({ error: null }),
    }),
  };
}

class FakeQuery implements PromiseLike<Result> {
  private action: "select" | "insert" | "update" | "delete" = "select";
  private values: unknown = null;
  private columns = "*";
  private returning = false;
  private readonly filters: ((row: Row) => boolean)[] = [];
  private sort: { column: string; ascending: boolean } | null = null;
  private max: number | null = null;
  private mode: "many" | "single" | "maybeSingle" = "many";

  constructor(
    private readonly db: FakeDb,
    private readonly table: string
  ) {}

  select(columns = "*") {
    if (this.action === "select") this.columns = columns;
    else this.returning = true;
    return this;
  }
  insert(values: unknown) {
    this.action = "insert";
    this.values = values;
    return this;
  }
  update(values: unknown) {
    this.action = "update";
    this.values = values;
    return this;
  }
  delete() {
    this.action = "delete";
    return this;
  }
  eq(column: string, value: unknown) {
    this.filters.push((row) => row[column] === value);
    return this;
  }
  is(column: string, value: unknown) {
    this.filters.push((row) => (row[column] ?? null) === value);
    return this;
  }
  in(column: string, values: unknown[]) {
    this.filters.push((row) => values.includes(row[column]));
    return this;
  }
  gte(column: string, value: unknown) {
    this.filters.push((row) => row[column] != null && compare(row[column], value) >= 0);
    return this;
  }
  gt(column: string, value: unknown) {
    this.filters.push((row) => row[column] != null && compare(row[column], value) > 0);
    return this;
  }
  lt(column: string, value: unknown) {
    this.filters.push((row) => row[column] != null && compare(row[column], value) < 0);
    return this;
  }
  order(column: string, options?: { ascending?: boolean }) {
    this.sort = { column, ascending: options?.ascending !== false };
    return this;
  }
  limit(count: number) {
    this.max = count;
    return this;
  }
  single() {
    this.mode = "single";
    return this;
  }
  maybeSingle() {
    this.mode = "maybeSingle";
    return this;
  }

  then<A = Result, B = never>(resolve?: ((value: Result) => A | PromiseLike<A>) | null, reject?: ((reason: unknown) => B | PromiseLike<B>) | null): PromiseLike<A | B> {
    return Promise.resolve()
      .then(() => this.run())
      .then(resolve, reject);
  }

  /** Une instruction, appliquée d'un bloc. */
  private run(): Result {
    const missing = [...this.db.missingColumns].find((column) => this.columns.includes(column));
    if (this.action === "select" && missing) return { data: null, error: { code: "42703", message: "colonne absente" } };
    const table = this.db.rows(this.table);
    let affected: Row[];
    if (this.action === "insert") {
      const list = (Array.isArray(this.values) ? this.values : [this.values]) as Row[];
      if (this.table === "product_matches") this.db.matchInserts.push(list.map((values) => ({ ...values })));
      if (this.db.refuseInsert?.(this.table, list)) return { data: null, error: { code: "23514", message: "insertion refusée" } };
      // Comme PostgREST : une colonne absente fait refuser toute l'insertion.
      if (list.some((values) => Object.keys(values).some((column) => this.db.missingColumns.has(column)))) return { data: null, error: { code: "PGRST204", message: "colonne absente" } };
      affected = list.map((values) => ({ ...(DEFAULTS[this.table]?.() ?? {}), ...values }));
      table.push(...affected);
      if (!this.returning) return { data: null, error: null };
    } else {
      affected = table.filter((row) => this.filters.every((keep) => keep(row)));
      if (this.action === "update" && this.db.refuseUpdate?.(this.table, this.values as Row)) return { data: null, error: { code: "57014", message: "mise à jour refusée" } };
      if (this.action === "update") for (const row of affected) Object.assign(row, this.values);
      if (this.action === "delete") for (const row of affected) table.splice(table.indexOf(row), 1);
      if (this.action !== "select" && !this.returning) return { data: null, error: null };
    }
    let rows = affected.map((row) => structuredClone(row));
    if (this.sort) {
      const { column, ascending } = this.sort;
      rows.sort((a, b) => compare(a[column], b[column]) * (ascending ? 1 : -1));
    }
    if (this.max !== null) rows = rows.slice(0, this.max);
    if (this.mode === "many") return { data: rows, error: null };
    if (rows.length === 1) return { data: rows[0], error: null };
    if (this.mode === "maybeSingle" && rows.length === 0) return { data: null, error: null };
    return { data: null, error: { code: "PGRST116", message: "pas exactement une ligne" } };
  }
}

// ---- Réponses simulées ----

const lensMatch = (rank: number, productName: string, merchantUrl: string): VisualMatch => ({
  rank,
  productName,
  imageUrl: `https://images.lens.example/${rank}.jpg`,
  imageHdUrl: null,
  merchantName: "Marchand Exemple",
  merchantUrl,
  priceValue: 59 + rank,
  currency: "€",
});

/** L'ordre de Google. Le tri par les mots met la 3ᵉ en tête. */
const LENS: VisualMatch[] = [
  lensMatch(1, "Exemplor veste Nuage 07 bleue", "https://www.lens-exemple.fr/a"),
  lensMatch(2, "Veste Exemplor Nuage 07", "https://autre-lens.fr/b"),
  lensMatch(3, "Veste rouge brodée", "https://troisieme-lens.fr/c"),
];

const LENS_MEASURE: LensMeasure = {
  removedIncomplete: 0,
  removedSocial: 0,
  removedProfessional: 0,
  removedDuplicates: 0,
  received: 3,
  kept: 3,
  keptWithPrice: 3,
  keptOtherCurrency: 0,
  distinctSites: 3,
  sections: ["visual_matches"],
  googleState: null,
};

const shoppingItem = (position: number, title: string, link: string) => ({
  position,
  title,
  link,
  product_link: `https://www.google.fr/shopping/product/${position}`,
  source: "Boutique Exemple",
  price: "49,99 €",
  extracted_price: 49.99,
  thumbnail: `https://images.boutique.example/${position}.jpg`,
});

const SHOPPING: TextSearchResponse = {
  items: [shoppingItem(1, "Exemplor veste Nuage 07", "https://boutique-a.fr/1"), shoppingItem(2, "Veste bleue sans marque", "https://boutique-b.fr/2")],
  received: 2,
  statusCode: 200,
};

// ---- L'app réduite aux routes des recherches ----

let app: FastifyInstance | null = null;
let db: FakeDb;
let logs: string[];
let rateHits: string[];

afterEach(async () => {
  await app?.close();
  app = null;
});

beforeEach(() => {
  Object.assign(env, { VOIE_C_ENABLED: true, VOIE_C_AI_ENABLED: true });
  resetVoieCSchemaProbe();
  resetDeferredSchemaProbe();
  resetBrandShopColumnProbe();
  db = new FakeDb();
  logs = [];
  rateHits = [];
  lensMock.mockReset();
  lensMock.mockResolvedValue({ matches: structuredClone(LENS), measure: LENS_MEASURE, addedRanks: [], statusCode: 200 });
  shoppingMock.mockReset();
  shoppingMock.mockResolvedValue(SHOPPING);
  aiMock.mockReset();
  aiMock.mockResolvedValue({ kind: "query", value: { query: QUERY, brand: "Exemplor", model: "Nuage 07" }, usage: { inputTokens: 900, outputTokens: 40 } });
  let reservation = 100;
  reserveMock.mockReset();
  reserveMock.mockImplementation(async () => ({ allowed: true, reservationId: (reservation += 1) }));
  releaseMock.mockReset();
  releaseMock.mockResolvedValue(true);
  capacityMock.mockReset();
  capacityMock.mockResolvedValue({ allowed: true });
  aiQuotaMock.mockReset();
  aiQuotaMock.mockResolvedValue({ allowed: true });
});

async function buildApp(): Promise<FastifyInstance> {
  app = Fastify({ logger: { level: "info", stream: { write: (line: string) => void logs.push(line) } } });
  await app.register(multipart, { limits: { fileSize: 10 * 1024 * 1024 } });
  app.decorate("supabaseAdmin", db as unknown as FastifyInstance["supabaseAdmin"]);
  app.decorateRequest("user", null);
  // La personne connectée : l'en-tête « x-compte » des tests (le titulaire par défaut).
  app.decorate("requireAuth", async (request: FastifyRequest) => {
    request.user = { id: String(request.headers["x-compte"] ?? USER), email: null };
  });
  app.decorate("requireActiveAccount", async () => {});
  app.decorate("rateLimit", () => async () => {});
  app.decorate("rateLimitCheck", () => async () => {});
  app.decorate("countRateLimitHit", (_request: FastifyRequest, name: string) => void rateHits.push(name));
  await app.register(searchesRoutes);
  await app.ready();
  return app;
}

/** Une recherche préparée, en attente de son lancement. */
function preparedSearch(): string {
  const id = randomUUID();
  db.rows("product_searches").push({
    id,
    user_id: USER,
    source_url: null,
    source_platform: "photo",
    method: "manual_screenshot",
    thumbnail_url: null,
    screenshot_url: null,
    status: "pending",
    error_message: null,
    query: null,
    created_at: new Date().toISOString(),
    refused_before_call: 0,
    failure_kind: null,
    provider: null,
    run_started_at: null,
    complement_status: null,
    shopping_calls: 0,
    lens_from_cache: false,
    served_from_cache: false,
    text_suggested: false,
    text_requested_at: null,
    text_status: null,
    total_seconds: null,
    complement_deferred: null,
    complement_deferred_at: null,
  });
  return id;
}

const PHOTO = await sharp({ create: { width: 64, height: 64, channels: 3, background: "#806040" } }).jpeg().toBuffer();

/** Formulaire multipart du lancement : des champs, puis la photo. */
function form(fields: Record<string, string>) {
  const boundary = "limiteDeTest";
  const parts: Buffer[] = Object.entries(fields).map(([name, value]) => Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`));
  parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="photo.jpg"\r\nContent-Type: image/jpeg\r\n\r\n`), PHOTO, Buffer.from("\r\n"));
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  return { payload: Buffer.concat(parts), headers: { "content-type": `multipart/form-data; boundary=${boundary}`, "accept-language": "fr-FR" } };
}

function launch(target: FastifyInstance, id: string, fields: Record<string, string> = {}) {
  return target.inject({ method: "POST", url: `/api/searches/${id}/run`, ...form(fields) });
}

function complement(target: FastifyInstance, id: string, account = USER) {
  return target.inject({ method: "POST", url: `/api/searches/${id}/complement`, headers: { "x-compte": account, "accept-language": "fr-FR" } });
}

const searchRow = (id: string) => db.rows("product_searches").find((row) => row.id === id)!;
const matchRows = (id: string) => db.rows("product_matches").filter((row) => row.search_id === id);
const logLines = (message: string) => logs.map((line) => JSON.parse(line) as Record<string, unknown>).filter((line) => line.msg === message);
const paidCalls = () => ({ ai: aiMock.mock.calls.length, shopping: shoppingMock.mock.calls.length, shoppingReservations: reserveMock.mock.calls.filter((call) => call[4] === "shopping").length });

/** Un lancement « boutiques ensuite » réussi : la recherche, en attente de ses boutiques. */
async function deferredLaunch(target: FastifyInstance, fields: Record<string, string> = {}): Promise<string> {
  const id = preparedSearch();
  const res = await launch(target, id, { complement: "deferred", ...fields });
  expect(res.statusCode).toBe(200);
  return id;
}

describe("les apps déjà installées (sans le champ) : tout en une fois, comme avant", () => {
  it("Lens, l'IA puis Google Shopping dans le lancement ; la réponse a les boutiques et leur requête ; rien n'attend", async () => {
    const target = await buildApp();
    const id = preparedSearch();
    const res = await launch(target, id);
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(paidCalls()).toEqual({ ai: 1, shopping: 1, shoppingReservations: 1 });
    expect(body.complement).toEqual({ status: "shown", query: QUERY, suggestText: false, textStatus: null });
    expect(body.matches.filter((match: { origin?: string }) => match.origin === "shopping").length).toBeGreaterThan(0);
    expect(searchRow(id)).toMatchObject({ status: "completed", complement_status: "shown", shopping_calls: 1, complement_deferred: null });
    // Aucun rang de Google gardé, aucune ligne d'attente.
    expect(matchRows(id).every((row) => row.lens_rank === null)).toBe(true);
    expect(logLines("Mesure complément")).toEqual([expect.objectContaining({ source: "ai", status: "shown", deferred: false, calls: 1 })]);
    // Une seconde demande des boutiques : refusée, sans rien payer.
    const again = await complement(target, id);
    expect(again.statusCode).toBe(409);
    expect(again.json()).toMatchObject({ error: "complement_not_deferred" });
    expect(paidCalls()).toEqual({ ai: 1, shopping: 1, shoppingReservations: 1 });
  });

  it("voie C coupée : le champ est ignoré, Lens seul comme avant, et la route des boutiques répond 404", async () => {
    env.VOIE_C_ENABLED = false;
    const target = await buildApp();
    const id = preparedSearch();
    const res = await launch(target, id, { complement: "deferred" });
    expect(res.statusCode).toBe(200);
    expect(res.json().complement).toBeUndefined();
    expect(searchRow(id).complement_deferred).toBeNull();
    expect(paidCalls()).toEqual({ ai: 0, shopping: 0, shoppingReservations: 0 });
    const shops = await complement(target, id);
    expect(shops.statusCode).toBe(404);
    expect(shops.json()).toMatchObject({ error: "complement_unavailable" });
  });

  it("base sans 0031 : le champ est ignoré, tout se fait au lancement, comme avant", async () => {
    db.missingColumns.add("lens_rank");
    const target = await buildApp();
    const id = preparedSearch();
    const res = await launch(target, id, { complement: "deferred" });
    expect(res.statusCode).toBe(200);
    expect(res.json().complement).toEqual({ status: "shown", query: QUERY, suggestText: false, textStatus: null });
    expect(paidCalls()).toEqual({ ai: 1, shopping: 1, shoppingReservations: 1 });
  });

  it("une autre valeur du champ est refusée avant tout appel", async () => {
    const target = await buildApp();
    const id = preparedSearch();
    const res = await launch(target, id, { complement: "maintenant" });
    expect(res.statusCode).toBe(400);
    expect(lensMock).not.toHaveBeenCalled();
    expect(searchRow(id).status).toBe("pending");
  });
});

describe("boutiques ensuite : le lancement répond dès Lens", () => {
  it("aucun appel du complément (ni IA, ni Google Shopping, ni place réservée) ; la réponse dit « pending »", async () => {
    const target = await buildApp();
    const id = preparedSearch();
    const res = await launch(target, id, { complement: "deferred" });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(lensMock).toHaveBeenCalledTimes(1);
    expect(paidCalls()).toEqual({ ai: 0, shopping: 0, shoppingReservations: 0 });
    expect(capacityMock).not.toHaveBeenCalled();
    expect(aiQuotaMock).not.toHaveBeenCalled();
    expect(body.complement).toEqual({ status: null, suggestText: false, textStatus: null, pending: true });
    expect(body.status).toBe("completed");
    expect(body.matches.map((match: { productName: string }) => match.productName)).toEqual(LENS.map((match) => match.productName));
    expect(searchRow(id)).toMatchObject({ complement_deferred: "pending", complement_status: null, shopping_calls: 0, text_suggested: false });
    // Sans mots, l'ordre des rangs est celui de Google : rien de plus n'est gardé.
    expect(matchRows(id).every((row) => row.lens_rank === null)).toBe(true);
    // « Mesure recherche » tout de suite ; « Mesure complément » viendra avec les boutiques.
    expect(logLines("Mesure recherche")).toHaveLength(1);
    expect(logLines("Mesure complément")).toEqual([]);
  });

  it("relue (GET), la recherche annonce les boutiques en attente ; plus après 5 minutes", async () => {
    const target = await buildApp();
    const id = await deferredLaunch(target);
    const read = await target.inject({ method: "GET", url: `/api/searches/${id}` });
    expect(read.json().complement).toEqual({ status: null, suggestText: false, textStatus: null, pending: true });
    searchRow(id).complement_deferred_at = new Date(Date.now() - COMPLEMENT_PENDING_MAX_MS - 1_000).toISOString();
    const later = await target.inject({ method: "GET", url: `/api/searches/${id}` });
    expect(later.json().complement).toEqual({ status: null, suggestText: false, textStatus: null });
    expect(paidCalls()).toEqual({ ai: 0, shopping: 0, shoppingReservations: 0 });
  });

  it("rien à chercher (IA coupée) : l'issue est enregistrée au lancement, comme avant, sans attente", async () => {
    env.VOIE_C_AI_ENABLED = false;
    const target = await buildApp();
    const id = preparedSearch();
    const res = await launch(target, id, { complement: "deferred" });
    expect(res.json().complement).toEqual({ status: "skipped", suggestText: false, textStatus: null });
    expect(searchRow(id)).toMatchObject({ complement_status: "skipped", complement_deferred: null });
    expect(logLines("Mesure complément")).toEqual([expect.objectContaining({ status: "skipped", deferred: false })]);
  });

  it("Lens sans proposition : « Que cherchez-vous ? » proposé au lancement, comme avant, sans attente", async () => {
    lensMock.mockResolvedValue({ matches: [], measure: { ...LENS_MEASURE, kept: 0, keptWithPrice: 0, received: 0, distinctSites: 0 }, addedRanks: [], statusCode: 200 });
    const target = await buildApp();
    const id = preparedSearch();
    const res = await launch(target, id, { complement: "deferred" });
    expect(res.json().complement).toEqual({ status: "no_query", suggestText: true, textStatus: null });
    expect(searchRow(id).complement_deferred).toBeNull();
  });
});

describe("POST /api/searches/:id/complement : l'étape payante une seule fois", () => {
  it("la première demande fait l'étape : boutiques rangées après Lens, colonnes, mesure, requête dans la réponse seulement", async () => {
    const target = await buildApp();
    const id = await deferredLaunch(target);
    const res = await complement(target, id);
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(paidCalls()).toEqual({ ai: 1, shopping: 1, shoppingReservations: 1 });
    expect(body.complement).toEqual({ status: "shown", query: QUERY, suggestText: false, textStatus: null });
    const shops = body.matches.filter((match: { origin?: string }) => match.origin === "shopping");
    expect(shops.length).toBeGreaterThan(0);
    // Les propositions Lens gardent leurs rangs ; les boutiques viennent après.
    expect(body.matches.slice(0, 3).map((match: { rank: number; origin?: string }) => [match.rank, match.origin])).toEqual([
      [1, undefined],
      [2, undefined],
      [3, undefined],
    ]);
    expect(Math.min(...shops.map((match: { rank: number }) => match.rank))).toBe(4);
    expect(searchRow(id)).toMatchObject({ complement_deferred: "done", complement_status: "shown", shopping_calls: 1, served_from_cache: false });
    // Mêmes ports qu'au lancement : la garde des images, la limite de l'IA, le plafond.
    expect(aiMock.mock.calls[0]![2]).toMatchObject({ apiKey: "faux-anthropic", assertNoImage: assertNoUserImage });
    expect(aiQuotaMock).toHaveBeenCalledTimes(1);
    expect(capacityMock).toHaveBeenCalledTimes(1);
    expect(logLines("Mesure complément")).toEqual([expect.objectContaining({ source: "ai", status: "shown", deferred: true, calls: 1, lensFromCache: false })]);
    // La requête de l'IA n'est ni enregistrée ni journalisée.
    expect(JSON.stringify(db.rows("product_searches"))).not.toContain(QUERY);
    expect(logs.join("\n")).not.toContain(QUERY);
  });

  it("une seconde demande renvoie l'issue enregistrée, sans aucun appel payant (et sans la requête)", async () => {
    const target = await buildApp();
    const id = await deferredLaunch(target);
    await complement(target, id);
    const again = await complement(target, id);
    expect(again.statusCode).toBe(200);
    expect(paidCalls()).toEqual({ ai: 1, shopping: 1, shoppingReservations: 1 });
    expect(again.json().complement).toEqual({ status: "shown", suggestText: false, textStatus: null });
    expect(again.json().matches.filter((match: { origin?: string }) => match.origin === "shopping").length).toBeGreaterThan(0);
    expect(logLines("Mesure complément")).toHaveLength(1);
  });

  it("trois demandes simultanées : une seule étape payante, toutes reçoivent les boutiques", async () => {
    // L'IA met un peu de temps : les trois demandes arrivent pendant l'étape.
    aiMock.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 80));
      return { kind: "query", value: { query: QUERY, brand: "Exemplor", model: "Nuage 07" }, usage: { inputTokens: 900, outputTokens: 40 } };
    });
    const target = await buildApp();
    const id = await deferredLaunch(target);
    const replies = await Promise.all([complement(target, id), complement(target, id), complement(target, id)]);
    expect(replies.map((res) => res.statusCode)).toEqual([200, 200, 200]);
    expect(paidCalls()).toEqual({ ai: 1, shopping: 1, shoppingReservations: 1 });
    for (const res of replies) {
      expect(res.json().complement.status).toBe("shown");
      expect(res.json().matches.filter((match: { origin?: string }) => match.origin === "shopping").length).toBeGreaterThan(0);
    }
    expect(replies.filter((res) => res.json().complement.query === QUERY)).toHaveLength(1);
    expect(matchRows(id).filter((row) => row.origin === "shopping").length).toBe(replies[0]!.json().matches.length - 3);
  });

  it("la recherche d'une autre personne : 404, comme une recherche inexistante, sans rien payer ni changer", async () => {
    const target = await buildApp();
    const id = await deferredLaunch(target);
    const res = await complement(target, id, STRANGER);
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: "search_not_found", message: "Recherche introuvable." });
    const unknown = await complement(target, randomUUID());
    expect(unknown.statusCode).toBe(404);
    expect(unknown.json()).toEqual(res.json());
    expect(paidCalls()).toEqual({ ai: 0, shopping: 0, shoppingReservations: 0 });
    expect(searchRow(id).complement_deferred).toBe("pending");
  });

  it("voie C coupée depuis le lancement : refusée (404), sans rien payer ni changer", async () => {
    const target = await buildApp();
    const id = await deferredLaunch(target);
    env.VOIE_C_ENABLED = false;
    const res = await complement(target, id);
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ error: "complement_unavailable" });
    expect(paidCalls()).toEqual({ ai: 0, shopping: 0, shoppingReservations: 0 });
    expect(searchRow(id).complement_deferred).toBe("pending");
  });

  it("étape en attente depuis plus de 5 minutes : expirée, aucun appel payant, issue « no_time »", async () => {
    const target = await buildApp();
    const id = await deferredLaunch(target, { query: WORDS });
    expect(matchRows(id).some((row) => row.lens_rank !== null)).toBe(true);
    searchRow(id).complement_deferred_at = new Date(Date.now() - COMPLEMENT_PENDING_MAX_MS - 1_000).toISOString();
    const res = await complement(target, id);
    expect(res.statusCode).toBe(200);
    expect(paidCalls()).toEqual({ ai: 0, shopping: 0, shoppingReservations: 0 });
    expect(res.json().complement).toEqual({ status: "no_time", suggestText: false, textStatus: null });
    expect(searchRow(id)).toMatchObject({ complement_deferred: "done", complement_status: "no_time" });
    // L'ordre de Google est effacé avec l'expiration.
    expect(matchRows(id).every((row) => row.lens_rank === null)).toBe(true);
    expect(logLines("Mesure complément")).toEqual([expect.objectContaining({ status: "no_time", calls: 0, deferred: true })]);
    // Et plus jamais ensuite.
    await complement(target, id);
    expect(paidCalls()).toEqual({ ai: 0, shopping: 0, shoppingReservations: 0 });
  });

  it("étape restée « running » plus d'une minute (serveur redémarré) : close « error », sans appel payant", async () => {
    const target = await buildApp();
    const id = await deferredLaunch(target);
    Object.assign(searchRow(id), { complement_deferred: "running", complement_deferred_at: new Date(Date.now() - COMPLEMENT_RUNNING_MAX_MS - 1_000).toISOString() });
    const res = await complement(target, id);
    expect(res.statusCode).toBe(200);
    expect(res.json().complement).toEqual({ status: "error", suggestText: false, textStatus: null });
    expect(paidCalls()).toEqual({ ai: 0, shopping: 0, shoppingReservations: 0 });
  });
});

describe("boutiques ensuite : vos mots ne partent nulle part", () => {
  it("l'IA reçoit les titres et sites Lens dans l'ordre de Google ; ni vos mots ni l'ordre qu'ils donnent ne partent, ni ne restent", async () => {
    const target = await buildApp();
    const id = preparedSearch();
    const launched = await launch(target, id, { complement: "deferred", query: WORDS });
    // La réponse et la base suivent l'ordre de vos mots (la 3ᵉ en tête)…
    expect(launched.json().sortedByWords).toBe(true);
    expect(launched.json().matches[0].productName).toBe("Veste rouge brodée");
    // 30 décembre 2026 : le lancement dit que l'ordre est celui de la ressemblance (vos mots d'abord) ; l'app l'écrit.
    expect(launched.json().rankedByLikeness).toBe(true);
    // … et l'ordre de Google n'est gardé que jusqu'au début de l'étape.
    expect(matchRows(id).map((row) => [row.rank, row.lens_rank])).toEqual([
      [1, 3],
      [2, 1],
      [3, 2],
    ]);

    const res = await complement(target, id);
    expect(res.statusCode).toBe(200);
    expect(aiMock).toHaveBeenCalledTimes(1);
    const [items] = aiMock.mock.calls[0]!;
    expect(items).toEqual([
      { title: "Exemplor veste Nuage 07 bleue", site: "lens-exemple.fr" },
      { title: "Veste Exemplor Nuage 07", site: "autre-lens.fr" },
      { title: "Veste rouge brodée", site: "troisieme-lens.fr" },
    ]);
    // Google Shopping reçoit la requête de l'IA, rien d'autre.
    expect(shoppingMock.mock.calls[0]![0]).toBe(QUERY);
    const sent = JSON.stringify([aiMock.mock.calls, shoppingMock.mock.calls]);
    expect(sent).not.toContain("zéphyrine");
    expect(sent).not.toContain(WORDS);
    // Rien n'en reste : ni dans la base, ni dans les journaux.
    expect(matchRows(id).every((row) => row.lens_rank === null)).toBe(true);
    expect(JSON.stringify([...db.tables.values()])).not.toContain("zéphyrine");
    expect(logs.join("\n")).not.toContain("zéphyrine");
    expect(logs.join("\n")).not.toContain("rouge");
  });
});

describe("« Que cherchez-vous ? » : proposé au même moment qu'avant, après l'issue des boutiques", () => {
  it("pas pendant l'attente ; après des boutiques peu fiables, oui (et la route des mots l'accepte)", async () => {
    // Aucune pièce, Lens ou boutiques, avec la marque ET le modèle : résultat peu fiable.
    aiMock.mockResolvedValue({ kind: "query", value: { query: "veste brodée", brand: "Inconnue", model: "Z9" }, usage: { inputTokens: 900, outputTokens: 40 } });
    const target = await buildApp();
    const id = await deferredLaunch(target);
    const waiting = await target.inject({ method: "POST", url: `/api/searches/${id}/text`, payload: { words: "veste brodée" } });
    expect(waiting.statusCode).toBe(409);
    expect(searchRow(id).text_requested_at ?? null).toBeNull();
    const res = await complement(target, id);
    expect(res.json().complement).toMatchObject({ status: "shown", suggestText: true });
    expect(searchRow(id).text_suggested).toBe(true);
  });

  it("Lens venu du cache, boutiques appelées : la limite horaire compte ce lancement à ce moment-là", async () => {
    const target = await buildApp();
    const id = await deferredLaunch(target);
    Object.assign(searchRow(id), { lens_from_cache: true, served_from_cache: true });
    rateHits.length = 0;
    await complement(target, id);
    expect(rateHits).toEqual(["searchCreate"]);
    expect(searchRow(id)).toMatchObject({ served_from_cache: false, shopping_calls: 1 });
  });
});

// Ordre des boutiques (décision du fondateur, 21 novembre 2026, migration
// 0054) : la boutique officielle de la marque de la pièce est reconnue quand
// les boutiques sont cherchées (la marque de la requête de l'IA) ; sa ligne
// en garde un oui, la marque jamais. Sans 0054, rien n'est noté, et
// l'enregistrement des boutiques n'échoue jamais pour autant.
describe("ordre des boutiques : un oui sur la ligne de la boutique officielle de la marque de la pièce (0054)", () => {
  const ZARA_ANSWER = { kind: "query" as const, value: { query: "Zara top satiné", brand: "Zara", model: "" }, usage: { inputTokens: 900, outputTokens: 40 } };
  // Google Shopping : deux revendeurs nomment Zara (le tri léger les met en tête), puis zara.com et mango.com.
  const ZARA_SHOPPING: TextSearchResponse = {
    items: [
      shoppingItem(1, "Top satiné noir", "https://boutique-c.fr/1"),
      shoppingItem(2, "TOP SATINÉ - Noir", "https://www.zara.com/fr/2"),
      shoppingItem(3, "Zara top satiné noir", "https://boutique-d.fr/3"),
      shoppingItem(4, "Blouse satinée", "https://shop.mango.com/fr/4"),
      shoppingItem(5, "Top satiné Zara", "https://boutique-e.fr/5"),
    ],
    received: 5,
    statusCode: 200,
  };
  const shoppingRows = (id: string) =>
    matchRows(id)
      .filter((row) => row.origin === "shopping")
      .sort((a, b) => Number(a.rank) - Number(b.rank));
  /** Les boutiques d'une réponse, dans l'ordre envoyé à l'app. */
  const shoppingHosts = (body: { matches: { origin?: string; merchantUrl: string }[] }) =>
    body.matches.filter((match) => match.origin === "shopping").map((match) => new URL(match.merchantUrl).hostname);

  it("permis : au lancement (apps déjà installées) comme aux boutiques ensuite, seule la ligne de zara.com porte le oui, et zara.com passe en tête de la réponse ; ni la marque ni la requête ne sont rangées", async () => {
    aiMock.mockResolvedValue(ZARA_ANSWER);
    shoppingMock.mockResolvedValue(ZARA_SHOPPING);
    const target = await buildApp();
    const launched = preparedSearch();
    const first = (await launch(target, launched)).json();
    expect(first.complement.status).toBe("shown");
    const deferred = await deferredLaunch(target);
    const later = (await complement(target, deferred)).json();
    expect(later.complement.status).toBe("shown");
    for (const body of [first, later, (await target.inject({ method: "GET", url: `/api/searches/${launched}` })).json()]) {
      // mango.com (une autre marque) : remontée de 2 places au plus, comme une boutique connue.
      expect(shoppingHosts(body)).toEqual(["www.zara.com", "boutique-d.fr", "boutique-e.fr", "shop.mango.com", "boutique-c.fr"]);
    }
    for (const id of [launched, deferred]) {
      const rows = shoppingRows(id);
      // L'ordre enregistré reste celui du tri léger : les titres qui nomment Zara d'abord.
      expect(rows.map((row) => new URL(String(row.merchant_url)).hostname)).toEqual(["boutique-d.fr", "boutique-e.fr", "boutique-c.fr", "www.zara.com", "shop.mango.com"]);
      expect(rows.map((row) => row.brand_shop ?? null)).toEqual([null, null, null, true, null]);
      // Rien d'autre de plus sur la ligne : la marque n'est rangée nulle part.
      const keys = (row: Row) => Object.keys(row).sort();
      expect(keys(rows[3]!)).toEqual([...keys(rows[0]!), "brand_shop"].sort());
      expect(rows.every((row) => row.brand === null)).toBe(true);
    }
    // Le message exact, pas les chiffres « 0054 » : le journal brut porte des heures et des identifiants au hasard.
    expect(logs.join("\n")).not.toContain("migration 0054 absente");
  });

  it("refusé : base sans 0054, aucun oui n'est écrit (une insertion qui le nommerait serait refusée) ; les boutiques sont enregistrées quand même, et le journal le dit sans contenu", async () => {
    db.missingColumns.add("brand_shop");
    aiMock.mockResolvedValue(ZARA_ANSWER);
    shoppingMock.mockResolvedValue(ZARA_SHOPPING);
    const target = await buildApp();
    const id = preparedSearch();
    const res = await launch(target, id);
    expect(res.json().complement.status).toBe("shown");
    expect(searchRow(id)).toMatchObject({ status: "completed", complement_status: "shown" });
    const rows = shoppingRows(id);
    expect(rows).toHaveLength(5);
    expect(rows.some((row) => "brand_shop" in row)).toBe(false);
    // zara.com n'est pas reconnue comme la boutique de la marque : rangée comme une boutique connue, avec sa mention.
    // Depuis le 30 décembre 2026 (décision du fondateur : du plus proche au moins proche), les titres qui nomment la
    // marque passent d'abord ; les boutiques connues ne remontent qu'à ressemblance égale.
    expect(shoppingHosts(res.json())).toEqual(["boutique-d.fr", "boutique-e.fr", "www.zara.com", "shop.mango.com", "boutique-c.fr"]);
    expect(res.json().matches.find((match: { merchantUrl: string }) => match.merchantUrl.includes("zara.com")).offerMark).toBe("official_shop");
    const warnings = logs.map((line) => JSON.parse(line) as Record<string, unknown>).filter((line) => String(line.msg).startsWith("Boutique de la marque non notée"));
    expect(warnings).toEqual([expect.objectContaining({ code: "42703" })]);
    expect(JSON.stringify(warnings)).not.toMatch(/zara|mango/i);
  });

  it("permis : la sonde a vu la colonne, mais l'insertion avec le oui est refusée (colonne retirée depuis) — refaite une fois sans le oui : les boutiques sont enregistrées, la section est montrée", async () => {
    aiMock.mockResolvedValue(ZARA_ANSWER);
    shoppingMock.mockResolvedValue(ZARA_SHOPPING);
    const target = await buildApp();
    // La sonde voit la colonne (mémorisée), puis la colonne disparaît.
    expect(await brandShopColumnReady(target)).toBe(true);
    db.missingColumns.add("brand_shop");
    const id = preparedSearch();
    const res = await launch(target, id);
    expect(res.json().complement.status).toBe("shown");
    expect(searchRow(id)).toMatchObject({ status: "completed", complement_status: "shown" });
    const shoppingInserts = db.matchInserts.filter((list) => list.every((row) => row.origin === "shopping"));
    expect(shoppingInserts.map((list) => list.some((row) => "brand_shop" in row))).toEqual([true, false]);
    const rows = shoppingRows(id);
    expect(rows).toHaveLength(5);
    expect(rows.some((row) => "brand_shop" in row)).toBe(false);
    expect(shoppingHosts(res.json())).toEqual(["boutique-d.fr", "www.zara.com", "boutique-e.fr", "shop.mango.com", "boutique-c.fr"]);
    const warnings = logs.map((line) => JSON.parse(line) as Record<string, unknown>).filter((line) => String(line.msg).includes("refaite sans lui"));
    expect(warnings).toEqual([expect.objectContaining({ origin: "shopping", code: "PGRST204" })]);
    expect(JSON.stringify(warnings)).not.toMatch(/zara|mango/i);
  });

  it("refusé : jamais plus d'une reprise (la base refuse aussi sans le oui : deux essais, aucune ligne), et aucune reprise quand aucun oui n'était envoyé", async () => {
    aiMock.mockResolvedValue(ZARA_ANSWER);
    shoppingMock.mockResolvedValue(ZARA_SHOPPING);
    db.refuseInsert = (table, rows) => table === "product_matches" && rows.every((row) => row.origin === "shopping");
    const target = await buildApp();
    const id = preparedSearch();
    await launch(target, id);
    const shoppingInserts = () => db.matchInserts.filter((list) => list.every((row) => row.origin === "shopping"));
    expect(shoppingInserts().map((list) => list.some((row) => "brand_shop" in row))).toEqual([true, false]);
    expect(shoppingRows(id)).toHaveLength(0);
    // Une pièce d'une marque sans boutique dans la section : aucun oui envoyé, un seul essai.
    db.matchInserts.length = 0;
    aiMock.mockResolvedValue({ ...ZARA_ANSWER, value: { ...ZARA_ANSWER.value, brand: "Exemplor" } });
    const other = preparedSearch();
    await launch(target, other);
    expect(shoppingInserts().map((list) => list.some((row) => "brand_shop" in row))).toEqual([false]);
    expect(logs.some((line) => line.includes("refaite sans lui"))).toBe(true);
    expect(logs.filter((line) => line.includes("refaite sans lui"))).toHaveLength(1);
  });
});

// Lien vidéo sans prix (décision du fondateur du 17 novembre 2026) : pour une
// recherche partie d'un moment d'une vidéo TikTok ou Instagram, l'app lance
// d'elle-même « Que cherchez-vous ? » avec la description tapée quand aucune
// proposition n'a de prix. La route l'admet sans invitation, une fois l'issue
// des boutiques connue, avec toutes ses autres gardes (une seule fois,
// plafond, recherche de la personne) ; jamais quand un prix existe.
describe("lien vidéo sans prix : la recherche avec la description, sans invitation", () => {
  const DESCRIPTION = "veste en cuir beige";
  const withoutPrice = () => LENS.map((match) => ({ ...match, priceValue: null, currency: null }));
  const lensWithoutPrice = () => lensMock.mockResolvedValue({ matches: withoutPrice(), measure: { ...LENS_MEASURE, keptWithPrice: 0 }, addedRanks: [], statusCode: 200 });

  function words(target: FastifyInstance, id: string, account = USER) {
    return target.inject({ method: "POST", url: `/api/searches/${id}/text`, headers: { "x-compte": account, "accept-language": "fr-FR" }, payload: { words: DESCRIPTION } });
  }

  it("IA des boutiques coupée, aucun prix : l'invitation n'est pas proposée, mais la recherche avec la description passe, une seule fois, sans garder les mots", async () => {
    env.VOIE_C_AI_ENABLED = false;
    lensWithoutPrice();
    const target = await buildApp();
    const id = preparedSearch();
    const launched = await launch(target, id, { complement: "deferred", query: DESCRIPTION });
    expect(launched.json().complement).toEqual({ status: "skipped", suggestText: false, textStatus: null });

    const res = await words(target, id);
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.complement).toEqual({ status: "skipped", suggestText: false, textStatus: "shown" });
    const found = body.matches.filter((match: { origin?: string }) => match.origin === "words");
    expect(found.length).toBeGreaterThan(0);
    expect(found.every((match: { priceMin: number | null }) => match.priceMin !== null)).toBe(true);
    // Google Shopping reçoit la description, une place « shopping » est réservée : un crédit, dans le plafond.
    expect(shoppingMock).toHaveBeenCalledTimes(1);
    expect(shoppingMock.mock.calls[0]![0]).toBe(DESCRIPTION);
    expect(paidCalls()).toEqual({ ai: 0, shopping: 1, shoppingReservations: 1 });
    expect(searchRow(id)).toMatchObject({ text_status: "shown", text_suggested: false, shopping_calls: 1 });
    expect(searchRow(id).text_requested_at).not.toBeNull();
    // La description n'est ni enregistrée ni journalisée.
    expect(JSON.stringify(db.rows("product_searches"))).not.toContain(DESCRIPTION);
    expect(logs.join("\n")).not.toContain("cuir");

    // Une seule fois : la seconde demande dit « déjà lancée », sans rien payer.
    const again = await words(target, id);
    expect(again.statusCode).toBe(409);
    expect(again.json().error).toBe("text_search_already_used");
    expect(paidCalls()).toEqual({ ai: 0, shopping: 1, shoppingReservations: 1 });
  });

  it("un seul prix dans la recherche visuelle : refusée (409), rien n'est verrouillé, réservé ni payé", async () => {
    env.VOIE_C_AI_ENABLED = false;
    lensMock.mockResolvedValue({ matches: [...withoutPrice().slice(0, 2), LENS[2]!], measure: { ...LENS_MEASURE, keptWithPrice: 1 }, addedRanks: [], statusCode: 200 });
    const target = await buildApp();
    const id = preparedSearch();
    await launch(target, id, { complement: "deferred" });
    const res = await words(target, id);
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe("text_search_not_allowed");
    expect(searchRow(id).text_requested_at ?? null).toBeNull();
    expect(paidCalls()).toEqual({ ai: 0, shopping: 0, shoppingReservations: 0 });
  });

  it("boutiques ensuite : refusée tant qu'elles sont attendues ; l'IA en panne et toujours aucun prix, elle passe", async () => {
    lensWithoutPrice();
    // Délai de l'IA dépassé : « ai_failed » (aucune invitation proposée).
    aiMock.mockRejectedValue(Object.assign(new Error("délai simulé"), { name: "TimeoutError" }));
    const target = await buildApp();
    const id = await deferredLaunch(target);
    const waiting = await words(target, id);
    expect(waiting.statusCode).toBe(409);
    expect(searchRow(id).text_requested_at ?? null).toBeNull();
    expect(paidCalls()).toEqual({ ai: 0, shopping: 0, shoppingReservations: 0 });

    const shops = await complement(target, id);
    expect(shops.json().complement).toMatchObject({ status: "ai_failed", suggestText: false });
    const res = await words(target, id);
    expect(res.statusCode).toBe(200);
    expect(res.json().complement).toMatchObject({ status: "ai_failed", textStatus: "shown" });
    expect(paidCalls()).toEqual({ ai: 1, shopping: 1, shoppingReservations: 1 });
  });

  it("boutiques trouvées avec un prix (recherche visuelle sans prix) : refusée, aucun crédit de plus", async () => {
    lensWithoutPrice();
    const target = await buildApp();
    const id = await deferredLaunch(target);
    const shops = await complement(target, id);
    expect(shops.json().complement).toMatchObject({ status: "shown", suggestText: false });
    const res = await words(target, id);
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe("text_search_not_allowed");
    expect(paidCalls()).toEqual({ ai: 1, shopping: 1, shoppingReservations: 1 });
  });

  it("limite de l'IA atteinte au complément (« no_capacity ») : refusée, même sans aucun prix", async () => {
    lensWithoutPrice();
    aiQuotaMock.mockResolvedValue({ allowed: false, refusedBy: "global" });
    const target = await buildApp();
    const id = await deferredLaunch(target);
    expect((await complement(target, id)).json().complement).toMatchObject({ status: "no_capacity", suggestText: false });
    const res = await words(target, id);
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe("text_search_not_allowed");
    expect(paidCalls()).toEqual({ ai: 0, shopping: 0, shoppingReservations: 0 });
  });

  it("plafond atteint à la réservation : 429 du plafond, le verrou est remis, rien n'est envoyé à Google Shopping", async () => {
    env.VOIE_C_AI_ENABLED = false;
    lensWithoutPrice();
    const target = await buildApp();
    const id = preparedSearch();
    await launch(target, id, { complement: "deferred" });
    reserveMock.mockResolvedValueOnce({ allowed: false, limit: "user", resumesOn: null });
    const res = await words(target, id);
    expect(res.statusCode).toBe(429);
    expect(res.json().error).toBe("search_capacity_user");
    expect(searchRow(id).text_requested_at ?? null).toBeNull();
    expect(shoppingMock).not.toHaveBeenCalled();
  });

  it("la recherche d'une autre personne : 404, sans rien verrouiller ni payer", async () => {
    env.VOIE_C_AI_ENABLED = false;
    lensWithoutPrice();
    const target = await buildApp();
    const id = preparedSearch();
    await launch(target, id, { complement: "deferred" });
    const res = await words(target, id, STRANGER);
    expect(res.statusCode).toBe(404);
    expect(searchRow(id).text_requested_at ?? null).toBeNull();
    expect(paidCalls()).toEqual({ ai: 0, shopping: 0, shoppingReservations: 0 });
  });
});

// Lot quotas (0053) : la part du mois atteinte. Une app d'avant ce lot (sans
// `v=2`) ne connaît pas son code et l'expliquerait par « 10 identifications
// par heure… un peu plus tard » : elle reçoit le plafond du mois, qu'elle
// connaît, avec le 1er du mois suivant. L'app qui le dit (`v=2`) reçoit le
// nouveau code.
describe("part du mois atteinte : chaque app reçoit un refus qu'elle comprend", () => {
  const MONTH_REFUSAL = { allowed: false, limit: "user_month", resumesOn: "2026-12-01" } as const;
  const OLDER_BODY = { error: "search_capacity_month", message: "Vous avez utilisé toutes vos recherches de ce mois-ci.", resumesOn: "2026-12-01" };
  const NEWER_BODY = { error: "search_capacity_user_month", message: "Vous avez utilisé toutes vos recherches de ce mois-ci.", resumesOn: "2026-12-01" };

  function launchAs(target: FastifyInstance, id: string, query: string) {
    return target.inject({ method: "POST", url: `/api/searches/${id}/run${query}`, ...form({ complement: "deferred" }) });
  }

  for (const voieC of [true, false]) {
    it(`lancement d'une photo (voie C ${voieC ? "allumée" : "coupée"}) : sans v=2, le plafond du mois et le 1er ; avec v=2, la part du mois ; rien n'est envoyé à Lens`, async () => {
      env.VOIE_C_ENABLED = voieC;
      const target = await buildApp();
      for (const [query, body] of [["", OLDER_BODY], ["?v=2", NEWER_BODY]] as const) {
        const id = preparedSearch();
        reserveMock.mockResolvedValueOnce(MONTH_REFUSAL);
        const res = await launchAs(target, id, query);
        expect(res.statusCode, query).toBe(429);
        expect(res.json(), query).toEqual(body);
        // La recherche redevient lançable, comme pour tout plafond.
        expect(searchRow(id).status, query).toBe("pending");
      }
      expect(lensMock).not.toHaveBeenCalled();
    });
  }

  it("« Que cherchez-vous ? » : même chose, le verrou est remis, rien n'est envoyé à Google Shopping", async () => {
    env.VOIE_C_AI_ENABLED = false;
    lensMock.mockResolvedValue({ matches: LENS.map((match) => ({ ...match, priceValue: null, currency: null })), measure: { ...LENS_MEASURE, keptWithPrice: 0 }, addedRanks: [], statusCode: 200 });
    const target = await buildApp();
    const id = preparedSearch();
    await launch(target, id, { complement: "deferred" });
    for (const [query, body] of [["", OLDER_BODY], ["?v=2", NEWER_BODY]] as const) {
      reserveMock.mockResolvedValueOnce(MONTH_REFUSAL);
      const res = await target.inject({ method: "POST", url: `/api/searches/${id}/text${query}`, headers: { "accept-language": "fr-FR" }, payload: { words: "veste en cuir beige" } });
      expect(res.statusCode, query).toBe(429);
      expect(res.json(), query).toEqual(body);
      expect(searchRow(id).text_requested_at ?? null, query).toBeNull();
    }
    expect(shoppingMock).not.toHaveBeenCalled();
  });
});

// Stock affiché (lot « stock visible », migration 0056) : le « en stock » ou
// « épuisée » que Google Lens annonce est rangé sur la ligne de la
// proposition, puis renvoyé à l'app (inStock), seulement une fois la colonne
// vue (lib/stockColumn.ts). Ajouté ici pour reprendre la même fausse base.
describe("stock affiché (0056) : rangé avec la proposition Lens, renvoyé à l'app", () => {
  beforeEach(() => {
    resetStockColumnProbe();
    // 1ʳᵉ en stock, 2ᵉ épuisée, 3ᵉ sans rien dit par Google (inconnu).
    lensMock.mockResolvedValue({
      matches: [{ ...LENS[0]!, inStock: true }, { ...LENS[1]!, inStock: false }, structuredClone(LENS[2]!)],
      measure: LENS_MEASURE,
      addedRanks: [],
      statusCode: 200,
    });
  });

  const lensRows = (id: string) => matchRows(id).filter((row) => row.origin === "lens").sort((a, b) => Number(a.rank) - Number(b.rank));
  const lensStock = (body: { matches: { origin?: string; inStock?: boolean }[] }) =>
    body.matches.filter((match) => match.origin === undefined).map((match) => ("inStock" in match ? match.inStock : "inconnu"));

  it("permis : avec 0056, oui, non ou rien sur chaque ligne Lens, et la même chose dans la réponse du lancement comme à la relecture ; rien sur les boutiques", async () => {
    const target = await buildApp();
    const id = preparedSearch();
    const res = await launch(target, id);
    expect(res.statusCode).toBe(200);
    expect(lensRows(id).map((row) => ("in_stock" in row ? row.in_stock : "absent"))).toEqual([true, false, "absent"]);
    expect(matchRows(id).filter((row) => row.origin === "shopping").some((row) => "in_stock" in row)).toBe(false);
    const reread = (await target.inject({ method: "GET", url: `/api/searches/${id}` })).json();
    for (const body of [res.json(), reread]) {
      expect(lensStock(body)).toEqual([true, false, "inconnu"]);
      expect(body.matches.filter((match: { origin?: string }) => match.origin === "shopping").some((match: object) => "inStock" in match)).toBe(false);
    }
    expect(logs.join("\n")).not.toContain("Stock non noté");
  });

  it("refusé : base sans 0056, aucun stock écrit ni renvoyé (une insertion qui le nommerait serait refusée) ; la recherche aboutit comme avant, et le journal le dit sans contenu", async () => {
    db.missingColumns.add("in_stock");
    const target = await buildApp();
    const id = preparedSearch();
    const res = await launch(target, id);
    expect(res.statusCode).toBe(200);
    expect(searchRow(id)).toMatchObject({ status: "completed" });
    expect(lensRows(id)).toHaveLength(3);
    expect(matchRows(id).some((row) => "in_stock" in row)).toBe(false);
    expect(lensStock(res.json())).toEqual(["inconnu", "inconnu", "inconnu"]);
    const warnings = logs.map((line) => JSON.parse(line) as Record<string, unknown>).filter((line) => String(line.msg).startsWith("Stock non noté"));
    expect(warnings).toEqual([expect.objectContaining({ code: "42703" })]);
    expect(JSON.stringify(warnings)).not.toMatch(/lens-exemple|Nuage/);
  });

  it("permis : la sonde a vu la colonne, puis l'insertion avec le stock est refusée (colonne retirée depuis) — refaite une fois sans lui : les propositions sont rangées", async () => {
    const target = await buildApp();
    expect(await stockColumnReady(target)).toBe(true);
    db.missingColumns.add("in_stock");
    const id = preparedSearch();
    const res = await launch(target, id);
    expect(res.statusCode).toBe(200);
    const lensInserts = db.matchInserts.filter((list) => list.every((row) => row.origin === undefined));
    expect(lensInserts.map((list) => list.some((row) => "in_stock" in row))).toEqual([true, false]);
    expect(lensRows(id)).toHaveLength(3);
    expect(lensStock(res.json())).toEqual(["inconnu", "inconnu", "inconnu"]);
    expect(logs.filter((line) => line.includes("Stock non noté : insertion refusée avec le stock, refaite sans lui"))).toHaveLength(1);
  });

  // Le cache de 24 h n'a pas de compte : sa réponse a pu être donnée à un autre membre, jusqu'à 24 h plus tôt.
  it("refusé : réponse de Lens rejouée par le cache de 24 h — aucun stock écrit ni renvoyé (« au moment de la recherche » serait faux)", async () => {
    const answer: LensAnswer = { matches: [{ ...LENS[0]!, inStock: true }, { ...LENS[1]!, inStock: false }, structuredClone(LENS[2]!)], measure: LENS_MEASURE, addedRanks: [] };
    vi.mocked(readCache).mockImplementation((async (_db: unknown, _key: string, schema: unknown) => (schema === LENS_CACHE_PAYLOAD ? answer : null)) as typeof readCache);
    try {
      const target = await buildApp();
      const id = preparedSearch();
      const res = await launch(target, id);
      expect(res.statusCode).toBe(200);
      expect(lensMock).not.toHaveBeenCalled();
      expect(lensRows(id)).toHaveLength(3);
      expect(matchRows(id).some((row) => "in_stock" in row)).toBe(false);
      expect(lensStock(res.json())).toEqual(["inconnu", "inconnu", "inconnu"]);
      const reread = (await target.inject({ method: "GET", url: `/api/searches/${id}` })).json();
      expect(lensStock(reread)).toEqual(["inconnu", "inconnu", "inconnu"]);
    } finally {
      vi.mocked(readCache).mockImplementation(async () => null);
    }
  });

  it("permis : sans cache, la même réponse vient d'un vrai appel à Lens — son stock est écrit", async () => {
    const target = await buildApp();
    const id = preparedSearch();
    expect((await launch(target, id)).statusCode).toBe(200);
    expect(lensMock).toHaveBeenCalledTimes(1);
    expect(lensRows(id).map((row) => ("in_stock" in row ? row.in_stock : "absent"))).toEqual([true, false, "absent"]);
  });

  it("refusé : Google ne dit rien du stock — ni sonde ni colonne nommée, une seule insertion, aucune reprise", async () => {
    lensMock.mockResolvedValue({ matches: structuredClone(LENS), measure: LENS_MEASURE, addedRanks: [], statusCode: 200 });
    db.missingColumns.add("in_stock");
    const target = await buildApp();
    const id = preparedSearch();
    const res = await launch(target, id);
    expect(res.statusCode).toBe(200);
    const lensInserts = db.matchInserts.filter((list) => list.every((row) => row.origin === undefined));
    expect(lensInserts).toHaveLength(1);
    expect(lensInserts[0]!.some((row) => "in_stock" in row)).toBe(false);
    expect(logs.join("\n")).not.toContain("Stock non noté");
  });
});

// Le verdict (lot « verdict », migration 0055) : le palier du titre de chaque
// offre des boutiques est noté à l'enregistrement, et la phrase se calcule à
// chaque relecture. Elle arrive avec les boutiques, par les trois chemins :
// le lancement des apps déjà installées (tout en une fois), les boutiques
// ensuite, la relecture. Les règles, cas par cas : verdict.test.ts.
describe("verdict (0055) : le palier noté avec les boutiques, la phrase renvoyée quand elles arrivent", () => {
  beforeEach(() => resetVerdictColumnProbe());
  afterEach(() => resetVerdictColumnProbe());

  // Deux enseignes connues (liste du fondateur) nomment la marque et le modèle, une boutique inconnue la marque seule.
  const KNOWN_SHOPPING: TextSearchResponse = {
    items: [
      { ...shoppingItem(1, "Exemplor veste Nuage 07", "https://www.zalando.fr/1"), extracted_price: 89, price: "89,00 €" },
      { ...shoppingItem(2, "Veste Exemplor Nuage 07 bleue", "https://www.asos.com/2"), extracted_price: 59, price: "59,00 €" },
      shoppingItem(3, "Veste Exemplor bleue", "https://boutique-c.fr/3"),
    ],
    received: 3,
    statusCode: 200,
  };
  const IDENTIFIED = { level: "identified", shopCount: 2, priceRange: { min: 59, max: 89, currency: "EUR" } };
  const shoppingTiers = (id: string) =>
    matchRows(id)
      .filter((row) => row.origin === "shopping")
      .sort((a, b) => Number(a.rank) - Number(b.rank))
      .map((row) => ("title_tier" in row ? row.title_tier : "absent"));
  const reread = async (target: FastifyInstance, id: string) => (await target.inject({ method: "GET", url: `/api/searches/${id}` })).json();

  it("permis : apps déjà installées — le lancement renvoie le verdict avec les boutiques, la relecture le même ; seul un nombre est noté par ligne des boutiques, rien sur Lens", async () => {
    shoppingMock.mockResolvedValue(KNOWN_SHOPPING);
    const target = await buildApp();
    const id = preparedSearch();
    const res = await launch(target, id);
    expect(res.statusCode).toBe(200);
    expect(res.json().verdict).toEqual(IDENTIFIED);
    expect((await reread(target, id)).verdict).toEqual(IDENTIFIED);
    expect(shoppingTiers(id)).toEqual([0, 0, 1]);
    expect(matchRows(id).filter((row) => row.origin === "lens").some((row) => "title_tier" in row)).toBe(false);
    // Ni la marque, ni le modèle, ni la requête sur les lignes.
    expect(matchRows(id).every((row) => row.brand === null)).toBe(true);
    expect(JSON.stringify(db.rows("product_searches"))).not.toMatch(/Exemplor|Nuage/);
  });

  it("permis : boutiques ensuite — aucun verdict au lancement (boutiques attendues), puis le verdict avec les boutiques, et à la relecture", async () => {
    // Une seule enseigne connue nomme la marque et le modèle, une boutique inconnue aussi : « close ».
    shoppingMock.mockResolvedValue({
      items: [shoppingItem(1, "Exemplor veste Nuage 07", "https://boutique-a.fr/1"), shoppingItem(2, "Veste Exemplor Nuage 07", "https://www.zalando.fr/2")],
      received: 2,
      statusCode: 200,
    });
    const target = await buildApp();
    const id = preparedSearch();
    const first = await launch(target, id, { complement: "deferred" });
    expect(first.statusCode).toBe(200);
    expect(first.json().complement.pending).toBe(true);
    expect("verdict" in first.json()).toBe(false);
    expect("verdict" in (await reread(target, id))).toBe(false);
    const later = await complement(target, id);
    expect(later.json().complement.status).toBe("shown");
    expect(later.json().verdict).toEqual({ level: "close" });
    expect((await reread(target, id)).verdict).toEqual({ level: "close" });
  });

  it("refusé : seule une boutique inconnue nomme la marque et le modèle (boutiques par défaut) — « lookalikes », jamais « close »", async () => {
    const target = await buildApp();
    const id = preparedSearch();
    const res = await launch(target, id);
    expect(res.json().complement.status).toBe("shown");
    expect(shoppingTiers(id)).toEqual([0, 2]);
    expect(res.json().verdict).toEqual({ level: "lookalikes" });
    expect((await reread(target, id)).verdict).toEqual({ level: "lookalikes" });
  });

  it("permis : pièce sans marque reconnue (l'IA ne propose aucune requête) — « lookalikes », sans aucune recherche dans les boutiques", async () => {
    aiMock.mockResolvedValue({ kind: "no_query", reason: "brand_not_shared", usage: { inputTokens: 900, outputTokens: 5 } });
    const target = await buildApp();
    const id = preparedSearch();
    const res = await launch(target, id);
    expect(res.json().complement.status).toBe("no_query");
    expect(res.json().verdict).toEqual({ level: "lookalikes" });
    expect(shoppingMock).not.toHaveBeenCalled();
  });

  it("refusé : étape des boutiques sans issue (plafond atteint) — aucun verdict, ni au lancement, ni à la relecture", async () => {
    capacityMock.mockResolvedValue({ allowed: false, limit: "day", resumesOn: null });
    const target = await buildApp();
    const id = preparedSearch();
    const res = await launch(target, id);
    expect(res.json().complement.status).toBe("no_capacity");
    expect("verdict" in res.json()).toBe(false);
    expect("verdict" in (await reread(target, id))).toBe(false);
  });

  it("refusé : base sans 0055 — aucun palier écrit (une insertion qui le nommerait serait refusée), aucun verdict ; les boutiques sont rangées quand même, et le journal le dit sans contenu", async () => {
    db.missingColumns.add("title_tier");
    shoppingMock.mockResolvedValue(KNOWN_SHOPPING);
    const target = await buildApp();
    const id = preparedSearch();
    const res = await launch(target, id);
    expect(res.json().complement.status).toBe("shown");
    expect(shoppingTiers(id)).toEqual(["absent", "absent", "absent"]);
    expect("verdict" in res.json()).toBe(false);
    expect("verdict" in (await reread(target, id))).toBe(false);
    const warnings = logs.map((line) => JSON.parse(line) as Record<string, unknown>).filter((line) => String(line.msg).startsWith("Verdict non noté"));
    expect(warnings).toEqual([expect.objectContaining({ code: "42703" })]);
    expect(JSON.stringify(warnings)).not.toMatch(/zalando|asos|exemplor|nuage/i);
  });

  it("permis : la sonde a vu la colonne, puis l'insertion avec le palier est refusée (colonne retirée depuis) — refaite une fois sans lui : les boutiques sont rangées, sans verdict", async () => {
    shoppingMock.mockResolvedValue(KNOWN_SHOPPING);
    const target = await buildApp();
    expect(await verdictColumnReady(target)).toBe(true);
    db.missingColumns.add("title_tier");
    const id = preparedSearch();
    const res = await launch(target, id);
    expect(res.json().complement.status).toBe("shown");
    const shoppingInserts = db.matchInserts.filter((list) => list.every((row) => row.origin === "shopping"));
    expect(shoppingInserts.map((list) => list.some((row) => "title_tier" in row))).toEqual([true, false]);
    expect(shoppingTiers(id)).toEqual(["absent", "absent", "absent"]);
    expect("verdict" in res.json()).toBe(false);
    expect(logs.filter((line) => line.includes("Verdict non noté : insertion refusée, refaite sans le palier"))).toHaveLength(1);
  });

  it("refusé : un autre refus de la base (contrainte) n'est pas repris pour le palier seul — un seul essai, comme avant", async () => {
    db.refuseInsert = (table, rows) => table === "product_matches" && rows.every((row) => row.origin === "shopping");
    const target = await buildApp();
    const id = preparedSearch();
    const res = await launch(target, id);
    expect(res.json().complement.status).toBe("shopping_failed");
    const shoppingInserts = db.matchInserts.filter((list) => list.every((row) => row.origin === "shopping"));
    expect(shoppingInserts.map((list) => list.some((row) => "title_tier" in row))).toEqual([true]);
    expect("verdict" in res.json()).toBe(false);
  });
});

// Seconde main de luxe (lot « seconde main de luxe », sans migration) :
// l'entrée se recalcule à chaque relecture, aux trois mêmes chemins que le
// verdict (lancement, boutiques ensuite, relecture), jamais pour
// l'historique. Aucune requête ne part vers un site de revente. Les règles,
// cas par cas : luxuryResale.test.ts.
describe("seconde main de luxe : le champ aux trois chemins, jamais dans l'historique, aucun appel", () => {
  // La recherche visuelle : le site officiel de Dior seul (une source) ; une boutique connue qui nomme Dior en plus suffit.
  const DIOR_LENS: VisualMatch[] = [lensMatch(1, "Sac Saddle en toile Oblique", "https://www.dior.com/fr_fr/saddle"), lensMatch(2, "Sac beige", "https://www.lens-exemple.fr/b")];
  const FARFETCH_LENS = lensMatch(3, "Dior Saddle sac", "https://www.farfetch.com/fr/saddle");
  const DIOR_SHOPPING: TextSearchResponse = {
    items: [shoppingItem(1, "Dior sac Saddle Oblique", "https://www.24s.com/1"), shoppingItem(2, "Sac bleu", "https://boutique-b.fr/2")],
    received: 2,
    statusCode: 200,
  };
  const EXPECTED = {
    house: "Dior",
    words: "Dior Sac Saddle toile Oblique",
    sites: [{ name: "Vestiaire Collective", url: "https://fr.vestiairecollective.com/search/?q=Dior%20Sac%20Saddle%20toile%20Oblique" }],
  };
  const reread = async (target: FastifyInstance, id: string) => (await target.inject({ method: "GET", url: `/api/searches/${id}` })).json();
  const history = async (target: FastifyInstance) => (await target.inject({ method: "GET", url: "/api/searches" })).json() as Record<string, unknown>[];
  afterEach(() => vi.restoreAllMocks());

  it("permis : apps déjà installées — le lancement renvoie le champ, la relecture le même ; refusé : l'historique ne l'a jamais ; aucune requête ne part", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    lensMock.mockResolvedValue({ matches: [...structuredClone(DIOR_LENS), structuredClone(FARFETCH_LENS)], measure: LENS_MEASURE, addedRanks: [], statusCode: 200 });
    const target = await buildApp();
    const id = preparedSearch();
    const res = await launch(target, id, { query: WORDS });
    expect(res.statusCode).toBe(200);
    expect(res.json().luxuryResale).toEqual(EXPECTED);
    expect((await reread(target, id)).luxuryResale).toEqual(EXPECTED);
    const list = await history(target);
    expect(list.map((search) => search.id)).toContain(id);
    expect(list.some((search) => "luxuryResale" in search)).toBe(false);
    // Ni les mots tapés sous la photo, ni la requête de l'IA, ni un identifiant dans le champ.
    expect(JSON.stringify(res.json().luxuryResale)).not.toMatch(/rouge|zéphyrine|Nuage|Exemplor/i);
    expect(JSON.stringify(res.json().luxuryResale)).not.toContain(id);
    expect(fetchSpy).not.toHaveBeenCalled();
    // Rien d'enregistré : ni la maison, ni les mots.
    expect(JSON.stringify(db.rows("product_searches"))).not.toMatch(/vestiaire|"Dior"|Saddle toile/i);
    expect(matchRows(id).every((row) => row.brand === null)).toBe(true);
  });

  it("permis : boutiques ensuite — aucun champ au lancement (une seule source), puis le champ avec les boutiques, et à la relecture", async () => {
    lensMock.mockResolvedValue({ matches: structuredClone(DIOR_LENS), measure: LENS_MEASURE, addedRanks: [], statusCode: 200 });
    shoppingMock.mockResolvedValue(DIOR_SHOPPING);
    const target = await buildApp();
    const id = preparedSearch();
    const first = await launch(target, id, { complement: "deferred" });
    expect(first.statusCode).toBe(200);
    expect(first.json().complement.pending).toBe(true);
    expect("luxuryResale" in first.json()).toBe(false);
    expect("luxuryResale" in (await reread(target, id))).toBe(false);
    const later = await complement(target, id);
    expect(later.json().complement.status).toBe("shown");
    expect(later.json().luxuryResale).toEqual(EXPECTED);
    expect((await reread(target, id)).luxuryResale).toEqual(EXPECTED);
  });

  it("refusé : aucune maison (boutiques et titres par défaut) — aucun champ, nulle part ; les propositions et leurs mentions sont celles d'avant", async () => {
    const target = await buildApp();
    const id = preparedSearch();
    const res = await launch(target, id);
    expect(res.statusCode).toBe(200);
    expect("luxuryResale" in res.json()).toBe(false);
    expect("luxuryResale" in (await reread(target, id))).toBe(false);
  });
});

// Retours du build 4, lot 7A (29 novembre 2026) : le cas du fondateur rejoué
// par les routes. Toute une personne entourée, « pantalon rose » écrit ; Lens
// ne rend que des blousons et un jean bleu.
describe("précision par écrit (lot 7A) : le cas du fondateur, par les routes", () => {
  const FOUNDER_LENS: VisualMatch[] = [
    lensMatch(1, "Orten Leather Bomber Jacket Black", "https://boutique-cuir.example/a"),
    lensMatch(2, "Black leather biker jacket", "https://autre-cuir.example/b"),
    lensMatch(3, "Slim jeans blue denim", "https://jean-bleu.example/c"),
    lensMatch(4, "Rose quartz bomber jacket", "https://quartz.example/d"),
  ];
  const WORDS_SHOPPING: TextSearchResponse = {
    items: [shoppingItem(1, "Pink wide leg jeans", "https://boutique-jean.example/1"), shoppingItem(2, "Pantalon large rose", "https://boutique-c.example/2")],
    received: 2,
    statusCode: 200,
  };

  beforeEach(() => {
    lensMock.mockResolvedValue({ matches: structuredClone(FOUNDER_LENS), measure: LENS_MEASURE, addedRanks: [], statusCode: 200 });
  });
  afterEach(() => {
    env.WORDS_SHOP_SEARCH_ENABLED = false;
  });

  function complementWith(target: FastifyInstance, id: string, body: unknown) {
    return target.inject({ method: "POST", url: `/api/searches/${id}/complement`, headers: { "x-compte": USER, "accept-language": "fr-FR", "content-type": "application/json" }, payload: JSON.stringify(body) });
  }

  it("lancement : pas de faux tri (« Triées selon vos mots » absent), l'ordre de Google, et wordsUnmatched pour le message honnête", async () => {
    const target = await buildApp();
    const id = preparedSearch();
    const res = await launch(target, id, { complement: "deferred", query: "pantalon rose" });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.sortedByWords).toBe(false);
    expect(body.rankedByLikeness).toBe(true);
    expect(body.wordsUnmatched).toBe(true);
    expect("wordsMatchedIds" in body).toBe(false);
    // Relue plus tard, une recherche ne dit pas si des mots l'avaient rangée : rien n'est affirmé (30 décembre 2026).
    const relue = await target.inject({ method: "GET", url: `/api/searches/${id}`, headers: { "x-compte": USER } });
    expect(relue.statusCode).toBe(200);
    expect("rankedByLikeness" in relue.json()).toBe(false);
    expect(body.matches.map((match: { productName: string }) => match.productName)).toEqual(FOUNDER_LENS.map((match) => match.productName));
    // Les mots ne sont pas enregistrés.
    expect(JSON.stringify(db.rows("product_searches"))).not.toContain("pantalon rose");
  });

  // Build 11 (décision du fondateur du 15 décembre 2026, « talons ») : jamais des mots ignorés en silence.
  it("build 11 : « talons » (désormais une pièce) → wordsUnmatched ; un mot inconnu ou une couleur absente → wordsIgnored ; un mot trouvé → le tri d'avant, sans wordsIgnored", async () => {
    const target = await buildApp();
    const talons = (await launch(target, preparedSearch(), { complement: "deferred", query: "talons" })).json();
    expect(talons).toMatchObject({ sortedByWords: false, wordsUnmatched: true });
    expect("wordsIgnored" in talons).toBe(false);
    for (const query of ["Exemplor", "rouge"]) {
      const ignored = (await launch(target, preparedSearch(), { complement: "deferred", query })).json();
      expect(ignored, query).toMatchObject({ sortedByWords: false, wordsIgnored: true });
      expect("wordsUnmatched" in ignored).toBe(false);
      expect(ignored.matches.map((match: { productName: string }) => match.productName)).toEqual(FOUNDER_LENS.map((match) => match.productName));
    }
    // « noir » : « Black leather biker jacket » remonte (traduction) — les mots ont servi.
    const noir = (await launch(target, preparedSearch(), { complement: "deferred", query: "noir" })).json();
    expect(noir.sortedByWords).toBe(true);
    expect("wordsIgnored" in noir).toBe(false);
    // Sans mots, ou des petits mots seulement : rien à dire.
    for (const fields of [{ complement: "deferred" }, { complement: "deferred", query: "la" }] as Record<string, string>[]) expect("wordsIgnored" in (await launch(target, preparedSearch(), fields)).json()).toBe(false);
    // Les mots ne sont toujours pas enregistrés.
    expect(JSON.stringify(db.rows("product_searches"))).not.toContain("Exemplor");
  });

  it("interrupteur ÉTEINT (par défaut) : les mots envoyés par la nouvelle app ne changent rien — l'IA écrit la requête, une recherche, origine « shopping »", async () => {
    const target = await buildApp();
    const id = await deferredLaunch(target, { query: "pantalon rose" });
    const shops = await complementWith(target, id, { words: "pantalon rose" });
    expect(shops.statusCode).toBe(200);
    expect(paidCalls()).toEqual({ ai: 1, shopping: 1, shoppingReservations: 1 });
    expect(shoppingMock).toHaveBeenCalledWith(QUERY, expect.anything(), expect.anything());
    expect(shops.json().complement.fromWords).toBeUndefined();
    expect(matchRows(id).filter((row) => row.origin === "words")).toEqual([]);
  });

  it("interrupteur ALLUMÉ : l'IA comme avant, puis UNE recherche avec « pantalon rose » à la place de la sienne (pas une de plus), origine « words », rien d'enregistré ni de journalisé des mots", async () => {
    env.WORDS_SHOP_SEARCH_ENABLED = true;
    shoppingMock.mockResolvedValue(WORDS_SHOPPING);
    const target = await buildApp();
    const id = await deferredLaunch(target, { query: "pantalon rose" });
    const shops = await complementWith(target, id, { words: "pantalon rose" });
    expect(shops.statusCode).toBe(200);
    expect(paidCalls()).toEqual({ ai: 1, shopping: 1, shoppingReservations: 1 });
    expect(vi.mocked(shoppingMock).mock.calls[0]![0]).toBe("pantalon rose");
    const body = shops.json();
    expect(body.complement).toEqual({ status: "shown", suggestText: false, textStatus: null, fromWords: true });
    expect(matchRows(id).filter((row) => row.origin === "words").map((row) => row.product_name)).toEqual(["Pink wide leg jeans", "Pantalon large rose"]);
    expect(searchRow(id)).toMatchObject({ complement_status: "shown", shopping_calls: 1, text_suggested: false });
    // Ni cache, ni journal, ni ligne de la recherche ne gardent les mots.
    expect(JSON.stringify(vi.mocked(writeCache).mock.calls)).not.toContain("pantalon rose");
    expect(logs.join("\n")).not.toContain("pantalon rose");
    expect(JSON.stringify(searchRow(id))).not.toContain("pantalon rose");
  });

  it("allumé, mais une proposition nomme la pièce : wordsMatched, « Triées selon vos mots », et la recherche de l'IA comme avant", async () => {
    env.WORDS_SHOP_SEARCH_ENABLED = true;
    lensMock.mockResolvedValue({ matches: structuredClone([...FOUNDER_LENS, lensMatch(5, "Pink trousers", "https://rose.example/e")]), measure: LENS_MEASURE, addedRanks: [], statusCode: 200 });
    const target = await buildApp();
    const id = preparedSearch();
    const res = await launch(target, id, { complement: "deferred", query: "pantalon rose" });
    expect(res.json()).toMatchObject({ sortedByWords: true });
    expect(res.json().matches[0].productName).toBe("Pink trousers");
    expect(res.json().wordsMatchedIds).toEqual([res.json().matches[0].id]);
    const shops = await complementWith(target, id, { words: "pantalon rose" });
    expect(shops.json().complement.fromWords).toBeUndefined();
    expect(paidCalls()).toEqual({ ai: 1, shopping: 1, shoppingReservations: 1 });
  });

  it("correction du tour 1 : la seule proposition « pantalon rose » vient d'une boutique masquée, retirée à la relecture — rien n'est marqué « Correspond à vos mots », la ligne honnête à la place", async () => {
    lensMock.mockResolvedValue({
      matches: structuredClone([lensMatch(1, "Pink trousers", "https://replica-mode.example/p"), ...FOUNDER_LENS.map((match) => ({ ...match, rank: match.rank + 1 }))]),
      measure: LENS_MEASURE,
      addedRanks: [],
      statusCode: 200,
    });
    const target = await buildApp();
    const id = preparedSearch();
    const body = (await launch(target, id, { complement: "deferred", query: "pantalon rose" })).json();
    // Enregistrée au lancement (l'ancien compte, 1, aurait marqué la veste qui la suit)…
    expect(matchRows(id).map((row) => row.product_name)).toContain("Pink trousers");
    // … mais pas envoyée : la veste qui la suit ne prend pas sa place.
    expect(body.matches.map((match: { productName: string }) => match.productName)).not.toContain("Pink trousers");
    expect("wordsMatchedIds" in body).toBe(false);
    expect(body).toMatchObject({ sortedByWords: false, wordsUnmatched: true });
  });

  it("permis : une proposition gardée qui nomme la pièce, après une retirée — seul son identifiant est marqué", async () => {
    lensMock.mockResolvedValue({
      matches: structuredClone([lensMatch(1, "Pink trousers", "https://replica-mode.example/p"), lensMatch(2, "Pantalon large rose", "https://rose.example/q"), ...FOUNDER_LENS.map((match) => ({ ...match, rank: match.rank + 2 }))]),
      measure: LENS_MEASURE,
      addedRanks: [],
      statusCode: 200,
    });
    const target = await buildApp();
    const id = preparedSearch();
    const body = (await launch(target, id, { complement: "deferred", query: "pantalon rose" })).json();
    const kept = body.matches.find((match: { productName: string }) => match.productName === "Pantalon large rose");
    expect(body.wordsMatchedIds).toEqual([kept.id]);
    expect(body.sortedByWords).toBe(true);
  });

  it("app déjà installée (tout au lancement, aucun corps aux boutiques), interrupteur allumé : jamais la recherche avec les mots ; le tri par pièce s'applique", async () => {
    env.WORDS_SHOP_SEARCH_ENABLED = true;
    const target = await buildApp();
    const id = preparedSearch();
    const res = await launch(target, id, { query: "pantalon rose" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ sortedByWords: false, wordsUnmatched: true });
    expect(paidCalls()).toEqual({ ai: 1, shopping: 1, shoppingReservations: 1 });
    expect(shoppingMock).toHaveBeenCalledWith(QUERY, expect.anything(), expect.anything());
  });

  it("corps des boutiques : refusé trop long ou d'une autre forme (400, rien de payé) ; permis sans corps (apps installées)", async () => {
    const target = await buildApp();
    const id = await deferredLaunch(target, { query: "pantalon rose" });
    expect((await complementWith(target, id, { words: "x".repeat(201) })).statusCode).toBe(400);
    expect((await complementWith(target, id, { words: 12 })).statusCode).toBe(400);
    expect(paidCalls()).toEqual({ ai: 0, shopping: 0, shoppingReservations: 0 });
    const ok = await complement(target, id);
    expect(ok.statusCode).toBe(200);
    expect(paidCalls()).toEqual({ ai: 1, shopping: 1, shoppingReservations: 1 });
  });
});

// Retours du build 5, lot 7 : la boutique officielle de la marque passe
// devant (BRAND_SHOP_FIRST_ENABLED). Aux boutiques ensuite : un oui sur la
// ligne Lens « chez la marque », et le champ brandShop dans la réponse et à
// la relecture ; l'ordre envoyé ne change pas ; rien de plus n'est payé.
describe("la boutique officielle de la marque passe devant (lot 7, build 5)", () => {
  const KELLY_LENS: VisualMatch[] = [
    lensMatch(1, "Ceinture Kelly 18 Hermès", "https://revendeur-luxe.example/a"),
    lensMatch(2, "Ceinture Kelly 18 | Hermès France", "https://www.hermes.com/fr/fr/product/kelly-18"),
    lensMatch(3, "Ceinture en cuir | Hermès France", "https://www.hermes.com/fr/fr/product/autre"),
  ];
  const KELLY_SHOPPING: TextSearchResponse = {
    items: [shoppingItem(1, "Ceinture cuir Kelly", "https://revendeur-b.example/1"), shoppingItem(2, "Hermès ceinture Kelly 18 or", "https://www.hermes.com/fr/fr/product/kelly-18-or")],
    received: 2,
    statusCode: 200,
  };
  const KELLY_ANSWER = { kind: "query" as const, value: { query: "Hermès ceinture Kelly 18", brand: "Hermès", model: "Kelly 18" }, usage: { inputTokens: 900, outputTokens: 40 } };
  type Sent = { matches: { merchantUrl: string; origin?: string; brandShop?: true; offerMark?: string }[] };
  const flagged = (body: Sent) => body.matches.filter((match) => match.brandShop === true).map((match) => match.merchantUrl);
  const order = (body: Sent) => body.matches.map((match) => match.merchantUrl);
  const lensBrandShop = (id: string) =>
    matchRows(id)
      .filter((row) => (row.origin ?? "lens") === "lens")
      .sort((a, b) => String(a.merchant_url).localeCompare(String(b.merchant_url)))
      .map((row) => [row.merchant_url, row.brand_shop ?? null]);

  beforeEach(() => {
    lensMock.mockResolvedValue({ matches: structuredClone(KELLY_LENS), measure: LENS_MEASURE, addedRanks: [], statusCode: 200 });
    shoppingMock.mockResolvedValue(KELLY_SHOPPING);
    aiMock.mockResolvedValue(KELLY_ANSWER);
  });
  afterEach(() => {
    env.BRAND_SHOP_FIRST_ENABLED = false;
  });

  it("refusé, interrupteur éteint : aucune écriture sur les lignes Lens, jamais le champ (réponse et relecture), un seul appel aux boutiques", async () => {
    const target = await buildApp();
    const id = await deferredLaunch(target);
    const body = (await complement(target, id)).json() as Sent;
    expect(flagged(body)).toEqual([]);
    expect(lensBrandShop(id).every(([, yes]) => yes === null)).toBe(true);
    expect(flagged((await target.inject({ method: "GET", url: `/api/searches/${id}` })).json())).toEqual([]);
    expect(paidCalls()).toEqual({ ai: 1, shopping: 1, shoppingReservations: 1 });
    // Le compteur marche déjà (pour mesurer avant d'allumer), sans contenu.
    const measure = logLines("Mesure complément").at(-1)!;
    expect(measure).toMatchObject({ brandShopListed: true, brandPieces: 2 });
    expect(JSON.stringify(measure)).not.toMatch(/herm|kelly/i);
  });

  it("permis, interrupteur allumé : le oui sur la seule bonne ligne Lens ; brandShop sur elle et sur la boutique au palier 0, dans la réponse ET à la relecture ; même ordre qu'éteint ; aucun appel de plus", async () => {
    const target = await buildApp();
    const offId = await deferredLaunch(target);
    const off = (await complement(target, offId)).json() as Sent;
    env.BRAND_SHOP_FIRST_ENABLED = true;
    const id = await deferredLaunch(target);
    const body = (await complement(target, id)).json() as Sent;
    const expected = ["https://www.hermes.com/fr/fr/product/kelly-18", "https://www.hermes.com/fr/fr/product/kelly-18-or"];
    expect(flagged(body)).toEqual(expected);
    expect(order(body)).toEqual(order(off));
    // La page de la marque sans le modèle dans son titre garde sa mention, sans le champ.
    expect(body.matches.find((match) => match.merchantUrl.endsWith("/autre"))).toMatchObject({ offerMark: "official_shop" });
    expect(body.matches.find((match) => match.merchantUrl.endsWith("/autre"))!.brandShop).toBeUndefined();
    expect(lensBrandShop(id)).toEqual([
      ["https://revendeur-luxe.example/a", null],
      ["https://www.hermes.com/fr/fr/product/autre", null],
      ["https://www.hermes.com/fr/fr/product/kelly-18", true],
    ]);
    expect(flagged((await target.inject({ method: "GET", url: `/api/searches/${id}` })).json())).toEqual(expected);
    // Deux recherches (éteint puis allumé), le cache simulé vide : exactement un appel de chaque par recherche, rien de plus.
    expect(paidCalls()).toEqual({ ai: 2, shopping: 2, shoppingReservations: 2 });
  });

  it("refusé, allumé : base sans 0054 (rien n'est écrit, la réponse part quand même) ; modèle inconnu (rien n'est écrit ni signalé)", async () => {
    env.BRAND_SHOP_FIRST_ENABLED = true;
    db.missingColumns.add("brand_shop");
    const target = await buildApp();
    const id = await deferredLaunch(target);
    const res = await complement(target, id);
    expect(res.statusCode).toBe(200);
    expect(res.json().complement.status).toBe("shown");
    expect(flagged(res.json())).toEqual([]);
    expect(matchRows(id).some((row) => "brand_shop" in row)).toBe(false);

    db.missingColumns.delete("brand_shop");
    resetBrandShopColumnProbe();
    aiMock.mockResolvedValue({ ...KELLY_ANSWER, value: { ...KELLY_ANSWER.value, model: "" } });
    const other = await deferredLaunch(target);
    const body = (await complement(target, other)).json() as Sent;
    expect(flagged(body)).toEqual([]);
    expect(lensBrandShop(other).every(([, yes]) => yes === null)).toBe(true);
  });

  it("refusé, allumé : l'ancien chemin (tout au lancement, apps déjà installées) n'écrit rien sur les lignes Lens et sa réponse n'a pas le champ", async () => {
    env.BRAND_SHOP_FIRST_ENABLED = true;
    const target = await buildApp();
    const id = preparedSearch();
    const body = (await launch(target, id)).json() as Sent;
    expect(flagged(body)).toEqual([]);
    expect(lensBrandShop(id).every(([, yes]) => yes === null)).toBe(true);
  });
});

// Build 9, lot « vitesse de la recherche » : boutiques lancées tôt
// (EARLY_COMPLEMENT_ENABLED, éteint par défaut : tous les tests ci-dessus
// tournent interrupteur éteint et montrent le chemin d'avant) et la ligne
// « Chrono recherche » (des durées, des issues, 8 caractères de l'identifiant).
describe("boutiques lancées tôt (EARLY_COMPLEMENT_ENABLED) et chronomètre", () => {
  type Captured = { request: FastifyRequest; reply: { raw: { destroy(): void } } };
  let captured: Captured[] = [];
  const chronoLines = () => logLines(CHRONO_LOG_MESSAGE);

  /** buildApp, plus la demande et la réponse de chaque requête (pour simuler « Annuler »). */
  async function buildTrackedApp(): Promise<FastifyInstance> {
    app = Fastify({ logger: { level: "info", stream: { write: (line: string) => void logs.push(line) } } });
    await app.register(multipart, { limits: { fileSize: 10 * 1024 * 1024 } });
    app.decorate("supabaseAdmin", db as unknown as FastifyInstance["supabaseAdmin"]);
    app.decorateRequest("user", null);
    app.decorate("requireAuth", async (request: FastifyRequest) => {
      request.user = { id: String(request.headers["x-compte"] ?? USER), email: null };
    });
    app.decorate("requireActiveAccount", async () => {});
    app.decorate("rateLimit", () => async () => {});
    app.decorate("rateLimitCheck", () => async () => {});
    app.decorate("countRateLimitHit", (_request: FastifyRequest, name: string) => void rateHits.push(name));
    app.addHook("onRequest", async (request, reply) => void captured.push({ request, reply }));
    await app.register(searchesRoutes);
    await app.ready();
    return app;
  }

  /** « Annuler » dans l'app : la connexion du lancement est coupée. */
  function cancelLaunch(): void {
    const last = captured.at(-1)!;
    (last.request.raw.socket as unknown as { destroyed: boolean }).destroyed = true;
    last.reply.raw.destroy();
  }

  beforeEach(() => {
    captured = [];
    env.EARLY_COMPLEMENT_ENABLED = true;
  });
  afterEach(async () => {
    env.EARLY_COMPLEMENT_ENABLED = false;
    env.WORDS_SHOP_SEARCH_ENABLED = false;
    await waitForEarlyJobs();
    resetEarlyJobs();
    resetSearchChronos();
  });

  it("allumé : l'étape payante démarre dès que la réponse du lancement est partie, une seule fois ; la réponse du lancement est celle d'avant", async () => {
    const target = await buildTrackedApp();
    const id = preparedSearch();
    const res = await launch(target, id, { complement: "deferred" });
    expect(res.statusCode).toBe(200);
    expect(res.json().complement).toEqual({ status: null, suggestText: false, textStatus: null, pending: true });
    await waitForEarlyJobs();
    expect(paidCalls()).toEqual({ ai: 1, shopping: 1, shoppingReservations: 1 });
    expect(searchRow(id)).toMatchObject({ complement_deferred: "done", complement_status: "shown", shopping_calls: 1 });
    // Mêmes ports que la demande de l'app : la garde des images, la limite de l'IA, le plafond.
    expect(aiMock.mock.calls[0]![2]).toMatchObject({ apiKey: "faux-anthropic", assertNoImage: assertNoUserImage });
    expect(aiQuotaMock).toHaveBeenCalledTimes(1);
    expect(capacityMock).toHaveBeenCalledTimes(1);
    expect(logLines("Mesure complément")).toEqual([expect.objectContaining({ source: "ai", status: "shown", deferred: true, calls: 1 })]);
    expect(logs.join("\n")).not.toContain(QUERY);
  });

  it("la demande de l'app rejoint l'étape déjà faite : les boutiques et la requête, sans rien payer de plus ; une seconde demande : l'issue enregistrée", async () => {
    const target = await buildTrackedApp();
    const id = await deferredLaunch(target);
    await waitForEarlyJobs();
    const res = await complement(target, id);
    expect(res.statusCode).toBe(200);
    expect(res.json().complement).toEqual({ status: "shown", query: QUERY, suggestText: false, textStatus: null });
    expect(res.json().matches.filter((match: { origin?: string }) => match.origin === "shopping").length).toBeGreaterThan(0);
    const again = await complement(target, id);
    expect(again.json().complement).toEqual({ status: "shown", suggestText: false, textStatus: null });
    expect(paidCalls()).toEqual({ ai: 1, shopping: 1, shoppingReservations: 1 });
    expect(logLines("Mesure complément")).toHaveLength(1);
  });

  it("la demande de l'app arrive pendant l'étape : elle l'attend et la rejoint (jamais une seconde étape)", async () => {
    aiMock.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 80));
      return { kind: "query", value: { query: QUERY, brand: "Exemplor", model: "Nuage 07" }, usage: { inputTokens: 900, outputTokens: 40 } };
    });
    const target = await buildTrackedApp();
    const id = await deferredLaunch(target);
    const res = await complement(target, id);
    expect(res.statusCode).toBe(200);
    expect(res.json().complement).toMatchObject({ status: "shown", query: QUERY });
    expect(paidCalls()).toEqual({ ai: 1, shopping: 1, shoppingReservations: 1 });
  });

  it("verrou : l'étape lancée tôt hors de la mémoire de ce processus (autre serveur, redémarrage) — la demande de l'app attend son issue dans la base, une seule étape payante", async () => {
    aiMock.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 80));
      return { kind: "query", value: { query: QUERY, brand: "Exemplor", model: "Nuage 07" }, usage: { inputTokens: 900, outputTokens: 40 } };
    });
    const target = await buildTrackedApp();
    const id = await deferredLaunch(target);
    resetEarlyJobs();
    const res = await complement(target, id);
    expect(res.statusCode).toBe(200);
    expect(res.json().complement.status).toBe("shown");
    expect(paidCalls()).toEqual({ ai: 1, shopping: 1, shoppingReservations: 1 });
  });

  it("« Annuler » pendant la recherche : rien ne démarre, rien de payant ; l'étape reste en attente (l'app pourra la demander à la reprise)", async () => {
    vi.mocked(observeBreakerAfter).mockImplementationOnce(async () => cancelLaunch());
    const target = await buildTrackedApp();
    const id = preparedSearch();
    await launch(target, id, { complement: "deferred" }).catch(() => null);
    await new Promise((resolve) => setTimeout(resolve, 20));
    await waitForEarlyJobs();
    expect(paidCalls()).toEqual({ ai: 0, shopping: 0, shoppingReservations: 0 });
    expect(searchRow(id).complement_deferred).toBe("pending");
    expect(chronoLines()).toEqual([expect.objectContaining({ launch: "cancelled", http: null, shopsMode: null })]);
  });

  it("éteint (par défaut) : rien ne démarre avant la demande de l'app, qui fait l'étape elle-même (chemin d'avant)", async () => {
    env.EARLY_COMPLEMENT_ENABLED = false;
    const target = await buildTrackedApp();
    const id = await deferredLaunch(target);
    await waitForEarlyJobs();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(paidCalls()).toEqual({ ai: 0, shopping: 0, shoppingReservations: 0 });
    expect(searchRow(id).complement_deferred).toBe("pending");
    const res = await complement(target, id);
    expect(res.json().complement).toEqual({ status: "shown", query: QUERY, suggestText: false, textStatus: null });
    expect(paidCalls()).toEqual({ ai: 1, shopping: 1, shoppingReservations: 1 });
    expect(chronoLines()).toEqual([expect.objectContaining({ shopsMode: "app", shops: "shown" })]);
  });

  it("les mots tapés partiraient vers les boutiques (lot 7A allumé, aucune proposition ne nomme la pièce) : rien n'est lancé tôt, la demande de l'app fait l'étape avec ses mots", async () => {
    env.WORDS_SHOP_SEARCH_ENABLED = true;
    const target = await buildTrackedApp();
    const id = await deferredLaunch(target, { query: "pantalon rose" });
    await waitForEarlyJobs();
    expect(paidCalls()).toEqual({ ai: 0, shopping: 0, shoppingReservations: 0 });
    expect(searchRow(id).complement_deferred).toBe("pending");
    const res = await target.inject({ method: "POST", url: `/api/searches/${id}/complement`, headers: { "x-compte": USER, "accept-language": "fr-FR", "content-type": "application/json" }, payload: JSON.stringify({ words: "pantalon rose" }) });
    expect(res.statusCode).toBe(200);
    expect(shoppingMock.mock.calls[0]![0]).toBe("pantalon rose");
    expect(paidCalls()).toEqual({ ai: 1, shopping: 1, shoppingReservations: 1 });
    // Sans mots : lancées tôt, comme d'habitude.
    const other = await deferredLaunch(target);
    await waitForEarlyJobs();
    expect(searchRow(other)).toMatchObject({ complement_deferred: "done", complement_status: "shown" });
  });

  it("apps déjà installées (tout au lancement) : l'interrupteur ne change rien", async () => {
    const target = await buildTrackedApp();
    const id = preparedSearch();
    const res = await launch(target, id);
    expect(res.json().complement).toEqual({ status: "shown", query: QUERY, suggestText: false, textStatus: null });
    await waitForEarlyJobs();
    expect(paidCalls()).toEqual({ ai: 1, shopping: 1, shoppingReservations: 1 });
    expect(chronoLines()).toEqual([expect.objectContaining({ shopsMode: "launch", shops: "shown", lensFrom: "call", lens: "found", launch: "ok", http: 200 })]);
  });

  it("chronomètre : UNE ligne par recherche, après les boutiques, avec chaque étape mesurée ; rien de personnel", async () => {
    const target = await buildTrackedApp();
    const id = await deferredLaunch(target, { query: WORDS });
    await waitForEarlyJobs();
    // La ligne attend la demande de l'app (pour savoir combien de temps a été gagné).
    expect(chronoLines()).toEqual([]);
    await complement(target, id);
    const lines = chronoLines();
    expect(lines).toHaveLength(1);
    const line = lines[0]!;
    expect(line).toMatchObject({ id: id.slice(0, 8), launch: "ok", http: 200, lensFrom: "call", lens: "found", shopsMode: "early", shops: "shown" });
    for (const step of ["authMs", "photoMs", "checksMs", "imageMs", "lockMs", "framingMs", "cacheMs", "uploadMs", "reserveMs", "lensMs", "discardMs", "linksMs", "saveMs", "breakerMs", "launchMs", "appRequestMs", "shopsStartMs", "joinWaitMs", "aiMs", "shoppingMs", "shopsSaveMs", "shopsMs", "shopsReadyMs"]) {
      expect(typeof line[step], step).toBe("number");
    }
    // Ni l'identifiant entier, ni le compte, ni les mots, ni la requête, ni un titre, ni une adresse.
    const text = JSON.stringify(line);
    for (const secret of [id, USER, WORDS, "rouge", QUERY, "Exemplor", "lens-exemple", "https://"]) expect(text).not.toContain(secret);
    // Une recherche dont l'app ne demande jamais les boutiques (interrupteur éteint) : écrite quand même (au bout d'une minute ; ici, forcée).
    env.EARLY_COMPLEMENT_ENABLED = false;
    await deferredLaunch(target);
    flushParkedChronos();
    expect(chronoLines().at(-1)).toMatchObject({ shops: "pending", shopsMode: null, appRequestMs: null });
  });

  it("chronomètre : un lancement refusé est écrit aussi, avec son code de réponse", async () => {
    const target = await buildTrackedApp();
    const id = preparedSearch();
    searchRow(id).status = "completed";
    const res = await launch(target, id, { complement: "deferred" });
    expect(res.statusCode).toBe(409);
    expect(chronoLines()).toEqual([expect.objectContaining({ launch: "refused", http: 409, lensMs: null, shopsMode: null, shops: null })]);
  });

  // Lot « chrono dans les statistiques » : les mêmes durées rendues à l'app (champ `chrono`), qui en fait UN
  // événement de statistiques par recherche (search_chrono) ; la ligne du journal ne change pas.
  it("chronomètre rendu à l'app : le lancement porte les étapes faites, la réponse qui apporte les boutiques la ligne entière (une fois) ; rien de personnel", async () => {
    const target = await buildTrackedApp();
    // 31 décembre 2026 (lot « vitesse du serveur ») : le journal a une étape de plus, `linksMs`, que l'app ne reçoit pas.
    const keys = ["lensFrom", "lens", "shopsMode", "shops", ...SEARCH_CHRONO_STEPS];
    const id = preparedSearch();
    const launched = await launch(target, id, { complement: "deferred", query: WORDS });
    expect(launched.statusCode).toBe(200);
    const atLaunch = launched.json().chrono as Record<string, unknown>;
    expect(Object.keys(atLaunch)).toEqual(keys);
    expect(atLaunch).toMatchObject({ lensFrom: "call", lens: "found", shopsMode: null, shops: "pending", appRequestMs: null, shopsMs: null });
    for (const step of ["authMs", "photoMs", "checksMs", "lensMs", "saveMs", "launchMs"]) expect(typeof atLaunch[step], step).toBe("number");
    await waitForEarlyJobs();
    const withShops = (await complement(target, id)).json().chrono as Record<string, unknown>;
    // La ligne du journal, sans l'identifiant, le code de réponse ni l'issue du lancement.
    const line = chronoLines()[0]!;
    expect(line).toMatchObject({ id: id.slice(0, 8), launch: "ok", http: 200 });
    expect(Object.keys(withShops)).toEqual(keys);
    for (const key of keys) expect(withShops[key], key).toEqual(line[key]);
    expect(withShops).toMatchObject({ shopsMode: "early", shops: "shown" });
    for (const step of ["launchMs", "appRequestMs", "shopsMs", "shopsReadyMs"]) expect(typeof withShops[step], step).toBe("number");
    // Une seconde demande des boutiques : sans chronomètre.
    expect((await complement(target, id)).json()).not.toHaveProperty("chrono");

    // Boutiques cherchées par la demande de l'app (interrupteur éteint), et apps déjà installées (tout au lancement).
    env.EARLY_COMPLEMENT_ENABLED = false;
    const byApp = await deferredLaunch(target);
    const fromApp = (await complement(target, byApp)).json().chrono as Record<string, unknown>;
    expect(fromApp).toMatchObject({ shopsMode: "app", shops: "shown" });
    expect(typeof fromApp.shopsMs).toBe("number");
    const whole = (await launch(target, preparedSearch())).json().chrono as Record<string, unknown>;
    expect(whole).toMatchObject({ shopsMode: "launch", shops: "shown", appRequestMs: null });
    expect(typeof whole.launchMs).toBe("number");

    for (const reply of [atLaunch, withShops, fromApp, whole]) {
      const text = JSON.stringify(reply);
      for (const secret of [id.slice(0, 8), byApp.slice(0, 8), USER, WORDS, "rouge", QUERY, "Exemplor", "lens-exemple", "https://"]) expect(text).not.toContain(secret);
      for (const value of Object.values(reply)) expect(value === null || typeof value === "number" || /^[a-z_]{2,16}$/.test(String(value))).toBe(true);
    }
  });
});

// Lot « vitesse du serveur » (31 décembre 2026) : ce que le lancement attendait
// l'un après l'autre sans raison part ensemble. Aucun appel payant de plus, et
// les boutiques ne partent toujours pas avant la fin de Lens.
describe("les attentes en série du lancement", () => {
  const LAUNCHES: [string, Record<string, string>, boolean][] = [
    ["boutiques ensuite", { complement: "deferred" }, true],
    ["app déjà installée", {}, true],
    ["voie C coupée", {}, false],
  ];

  /** Un stockage dont l'effacement répond après 60 ms ; note ce qui était déjà enregistré quand il finit. */
  function slowErase(remove: () => Promise<{ error: null }> = async () => ({ error: null })) {
    const seen = { started: 0, ended: 0, savedAtEnd: -1 };
    const from = db.storage.from;
    db.storage.from = () => ({
      ...from(),
      remove: async () => {
        seen.started += 1;
        await new Promise((resolve) => setTimeout(resolve, 60));
        seen.ended += 1;
        seen.savedAtEnd = db.matchInserts.length;
        return remove();
      },
    });
    return seen;
  }

  it.each(LAUNCHES)("%s : l'image s'efface pendant l'enregistrement, et la réponse attend qu'elle soit effacée", async (_name, fields, voieC) => {
    env.VOIE_C_ENABLED = voieC;
    const erase = slowErase();
    const id = preparedSearch();
    const res = await launch(await buildApp(), id, fields);
    expect(res.statusCode).toBe(200);
    // Effacée une fois, avant la réponse ; les propositions étaient déjà enregistrées quand l'effacement a fini.
    expect(erase).toEqual({ started: 1, ended: 1, savedAtEnd: expect.any(Number) });
    expect(erase.savedAtEnd).toBeGreaterThan(0);
    expect(lensMock).toHaveBeenCalledTimes(1);
  });

  it.each(LAUNCHES)("%s : enregistrement refusé par la base, l'image est effacée quand même avant la réponse", async (_name, fields, voieC) => {
    env.VOIE_C_ENABLED = voieC;
    const erase = slowErase();
    db.refuseInsert = (table) => table === "product_matches";
    const id = preparedSearch();
    const res = await launch(await buildApp(), id, fields);
    expect(res.json().status).toBe("failed");
    expect(erase).toMatchObject({ started: 1, ended: 1 });
  });

  it("stockage en panne : journalisé, jamais une recherche payée puis perdue", async () => {
    slowErase(async () => {
      throw new Error("connexion coupée vers analyses/secret.jpg");
    });
    const id = preparedSearch();
    const res = await launch(await buildApp(), id, { complement: "deferred" });
    expect(res.statusCode).toBe(200);
    expect(res.json().matches).toHaveLength(LENS.length);
    expect(logLines("Image analysée non supprimée après la recherche")).toEqual([expect.objectContaining({ errorName: "Error" })]);
    expect(logs.join("\n")).not.toContain("secret.jpg");
  });

  it("le disjoncteur juge l'issue une fois écrite, et la réponse l'attend ; ni lui ni l'effacement n'ajoutent d'appel payant", async () => {
    let judged: unknown = null;
    const id = preparedSearch();
    vi.mocked(observeBreakerAfter).mockImplementationOnce(async () => {
      judged = searchRow(id).outcome;
      await new Promise((resolve) => setTimeout(resolve, 30));
      judged = `${String(judged)}, jugée`;
    });
    const res = await launch(await buildApp(), id, { complement: "deferred" });
    expect(res.statusCode).toBe(200);
    expect(judged).toBe("found, jugée");
    expect(reserveMock).toHaveBeenCalledTimes(1);
    expect(paidCalls()).toEqual({ ai: 0, shopping: 0, shoppingReservations: 0 });
  });

  it.each(LAUNCHES)("%s : issue refusée par la base, le disjoncteur juge quand même, une fois, avant la réponse", async (_name, fields, voieC) => {
    env.VOIE_C_ENABLED = voieC;
    const judged: string[] = [];
    vi.mocked(observeBreakerAfter).mockClear();
    vi.mocked(observeBreakerAfter).mockImplementationOnce(async () => {
      judged.push("commence");
      await new Promise((resolve) => setTimeout(resolve, 30));
      judged.push("fini");
    });
    // Seule l'écriture de l'issue est refusée : elle porte le nom du fournisseur.
    db.refuseUpdate = (table, values) => table === "product_searches" && "provider" in values;
    const id = preparedSearch();
    const res = await launch(await buildApp(), id, fields);
    expect(res.statusCode).toBe(500);
    expect(logLines("Échec d'enregistrement du résultat de la recherche")).toHaveLength(1);
    expect(observeBreakerAfter).toHaveBeenCalledTimes(1);
    expect(judged).toEqual(["commence", "fini"]);
  });

  it("disjoncteur ouvert : refusé avant tout appel, rien de réservé ni de déposé, la recherche reste en attente", async () => {
    vi.mocked(breakerPause).mockResolvedValueOnce({ minutesLeft: 3 });
    const erase = slowErase();
    const id = preparedSearch();
    const res = await launch(await buildApp(), id, { complement: "deferred" });
    expect(res.statusCode).toBe(503);
    expect(res.json().error).toBe("search_paused");
    expect(lensMock).not.toHaveBeenCalled();
    expect(reserveMock).not.toHaveBeenCalled();
    expect(erase.started).toBe(0);
    expect(searchRow(id).status).toBe("pending");
  });

  it("l'issue s'écrit pendant que les propositions se relisent : une attente de moins dans la base", async () => {
    const target = await buildApp();
    // Les sondes de la base sont connues après une première recherche.
    await deferredLaunch(target);
    const real = db.from.bind(db);
    const counted = inWaves({ from: real, rpc: async () => ({ data: null, error: null }) });
    db.from = counted.db.from as typeof db.from;
    await deferredLaunch(target);
    const saved = counted.waves.findIndex((wave) => wave.includes("affiliate_links"));
    // Propositions, relues pour leurs liens, liens ; puis l'issue ET les propositions ensemble ; puis leurs liens.
    expect(counted.waves.slice(saved + 1).map((wave) => [...wave].sort())).toEqual([["product_matches", "product_searches"], ["affiliate_links"]]);
  });
});
