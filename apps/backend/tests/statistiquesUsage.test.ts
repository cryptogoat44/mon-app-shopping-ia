import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import multipart from "@fastify/multipart";
import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Statistiques sur les pièces (30 décembre 2026, migrations 0066 et 0076 : leur
// propre case, « piece_trends » ; USAGE_STATS_ENABLED éteinte par défaut) : les VRAIES routes sur une fausse base en mémoire. Les
// fonctions de la base sont imitées ici ; leurs vraies règles (accord relu,
// verrou, 50 membres, mois figés) sont prouvées sur PostgreSQL par
// supabase/verifications/0066-essai.sql et 0076-essai.sql.
const { switches } = vi.hoisted(() => ({ switches: { on: true } }));
vi.mock("../src/env.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/env.js")>();
  const values: Record<string, unknown> = { VOIE_C_ENABLED: false, VOIE_C_AI_ENABLED: false, LENS_CATEGORY_ENABLED: false };
  return {
    env: new Proxy(original.env, {
      get: (target, key) => (key === "USAGE_STATS_ENABLED" ? switches.on : String(key) in values ? values[String(key)] : target[key as keyof typeof target]),
    }),
  };
});
vi.mock("../src/lib/searchCapacity.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/lib/searchCapacity.js")>();
  return { ...original, reserveSearch: vi.fn(async () => ({ allowed: true, reservationId: 1 })), releaseReservation: vi.fn(async () => true) };
});
vi.mock("../src/lib/searchBreaker.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/lib/searchBreaker.js")>();
  return { ...original, breakerPause: vi.fn(async () => null), observeBreakerAfter: vi.fn(async () => undefined) };
});

import { ACCEPTED_CONSENT_VERSIONS, CONSENT_VERSIONS, OPTIONAL_CONSENTS, USAGE_TRENDS_CONSENT_VERSIONS, type ConsentType } from "@monapp/shared-types";
import { resetCollectionsProbe } from "../src/lib/collections.js";
import { hasCurrentConsent } from "../src/lib/consents.js";
import { collectExport } from "../src/lib/exportData.js";
import { PIECE_FAMILIES } from "../src/lib/fashionWords.js";
import { deviceCountry } from "../src/lib/locale.js";
import { resetMemberCountries, statsCountry } from "../src/lib/memberCountry.js";
import { opensUsageStats } from "../src/lib/usageStats/consent.js";
import { FAMILY_CATEGORIES, USAGE_CATEGORIES, brandOf, categoryOf, pieceFacts } from "../src/lib/usageStats/pieceFacts.js";
import {
  USAGE_PENDING_MAX,
  forgetUsage,
  purgeUsageEvents,
  recordNetworkPurchaseUsage,
  recordUsage,
  resetUsageStats,
  waitForUsageStats,
} from "../src/lib/usageStats/record.js";
import { productKeyOf } from "../src/lib/videoMemory.js";
import { parisDay } from "../src/lib/wishAlerts.js";
import { BOUTIQUES_OFFICIELLES } from "../src/listes/boutiquesOfficielles.js";
import { MARQUES_STATISTIQUES } from "../src/listes/marquesStatistiques.js";
import { MAISONS_DE_LUXE } from "../src/listes/secondeMainDeLuxe.js";
import accountRoutes from "../src/routes/account.js";
import collectionsRoutes from "../src/routes/collections.js";
import countryRulesRoutes from "../src/routes/countryRules.js";
import productMatchesRoutes from "../src/routes/productMatches.js";
import searchesRoutes, { waitForPrepareCleanups } from "../src/routes/searches.js";
import vaultRoutes from "../src/routes/vault.js";
import wishlistRoutes from "../src/routes/wishlist.js";
import { IMAGE_SEARCH_PROVIDER } from "../src/services/visualSearch.js";
import { fakeSupabase, type Row } from "./fakeSupabase.js";

const SRC = join(__dirname, "../src");
const source = (file: string) => readFileSync(join(SRC, file), "utf8");
const ALICE = "a0000000-0000-4000-8000-000000000001";
const BOB = "b0000000-0000-4000-8000-000000000002";
const SEARCH = "c0000000-0000-4000-8000-000000000003";
const MATCH = "d0000000-0000-4000-8000-000000000004";
const COLLECTION = "e0000000-0000-4000-8000-000000000005";
const ITEM = "e0000000-0000-4000-8000-000000000006";
const BOB_WISH = "e0000000-0000-4000-8000-000000000007";
/** Les deux cases : les statistiques d'usage (PostHog), et les pièces qui plaisent. */
const USAGE = CONSENT_VERSIONS.analytics;
const NEW = CONSENT_VERSIONS.piece_trends;
const TODAY = parisDay(new Date())!;
const LEVIS = { url: "https://www.zalando.fr/levis-501.html?utm_source=google", name: "Levi's 501 Jean droit bleu" };

/** Les seuls champs qu'une ligne a le droit d'avoir. */
const ALLOWED = ["brand", "category", "country", "currency", "day", "kind", "piece_key", "piece_name", "price", "source", "user_id"];

type Choice = { type?: ConsentType; version: string; granted: boolean };
interface Options {
  choices?: Choice[];
  migrated?: boolean;
  /** Ce que répond la sonde : 1, une base qui a 0066 sans 0076. */
  schema?: number;
  /** Ce que la base sait de l'âge d'ALICE ; null : aucun profil, on ne sait rien. */
  age?: "adult" | "minor" | null;
  /** Ce qui tombe en panne. */
  broken?: "record" | "throws" | "consents" | "piece" | "forget" | "tryon_profiles";
}

let app: FastifyInstance | null = null;
let fake: ReturnType<typeof fakeSupabase>;
let calls: string[];
let logs: string[];
let broken: Options["broken"];
let schema: number;

const events = () => fake.table("usage_events");
const usageCalls = () => calls.filter((call) => call.startsWith("usage_"));

/** Le dernier choix sur la case, relu comme usage_consent_day (0076). */
function agreedInBase(userId: string, versions: string[]): boolean {
  const latest = fake.table("consents").filter((row) => row.user_id === userId && row.type === "piece_trends").at(-1);
  if (!fake.table("tryon_profiles").some((row) => row.user_id === userId && row.age_status === "adult")) return false;
  return latest !== undefined && latest.granted_at !== null && versions.includes(String(latest.document_version));
}

async function rpc(fn: string, args: Record<string, unknown>): Promise<{ data: unknown; error: { code: string; message: string } | null }> {
  calls.push(fn);
  if (fn === "usage_stats_version") return { data: schema, error: null };
  if (fn === "usage_event_record") {
    if (broken === "throws") throw new Error(`réseau coupé pour ${String(args.p_user_id)}`);
    if (broken === "record") return { data: null, error: { code: "57014", message: `trop long pour ${String(args.p_user_id)}` } };
    if (!agreedInBase(String(args.p_user_id), args.p_versions as string[])) return { data: false, error: null };
    const row: Row = Object.fromEntries(ALLOWED.map((name) => [name, args[`p_${name}`]]));
    const same = (other: Row) => ["user_id", "day", "kind", "piece_key", "source"].every((name) => other[name] === row[name]);
    if (events().some(same)) return { data: false, error: null };
    events().push(row);
    return { data: true, error: null };
  }
  if (fn === "usage_events_forget") {
    if (broken === "forget") return { data: null, error: { code: "57014", message: "trop long" } };
    fake.tables.set("usage_events", events().filter((row) => row.user_id !== args.p_user_id));
    return { data: 1, error: null };
  }
  if (fn === "usage_events_purge") {
    fake.tables.set("usage_events", events().filter((row) => agreedInBase(String(row.user_id), args.p_versions as string[])));
    return { data: null, error: null };
  }
  // Le pays du compte (0073), comme member_country_seen.
  if (fn === "member_country_seen") {
    const own = fake.table("member_country").find((row) => row.user_id === args.p_user_id);
    if (!own) fake.table("member_country").push({ user_id: args.p_user_id, country: args.p_country, seen_on: TODAY });
    else if (args.p_replace === true) own.country = args.p_country;
    return { data: fake.table("member_country").find((row) => row.user_id === args.p_user_id)!.country, error: null };
  }
  return { data: null, error: { code: "PGRST202", message: "absente" } };
}

function choose(userId: string, choice: Choice): void {
  const at = new Date().toISOString();
  fake.table("consents").push({ user_id: userId, type: choice.type ?? "piece_trends", granted_at: choice.granted ? at : null, revoked_at: choice.granted ? null : at, document_version: choice.version, created_at: at });
}

async function buildApp(options: Options = {}): Promise<FastifyInstance> {
  await app?.close();
  resetUsageStats();
  resetCollectionsProbe();
  resetMemberCountries();
  broken = options.broken;
  schema = options.schema ?? 2;
  calls = [];
  logs = [];
  fake = fakeSupabase({
    ...(options.migrated === false ? {} : { rpc }),
    failRead: (table, columns) =>
      (broken === "consents" && table === "consents") || (broken === "tryon_profiles" && table === "tryon_profiles") || (broken === "piece" && table === "product_matches" && columns === "product_name, merchant_url, price_min, currency")
        ? { code: "57014", message: `lecture impossible pour ${ALICE}` }
        : null,
  });
  fake.table("profiles").push({ id: ALICE, username: "alice", display_name: "Alice" }, { id: BOB, username: "bob", display_name: "Bob" });
  fake.table("follows").push({ follower_id: ALICE, followee_id: BOB }, { follower_id: BOB, followee_id: ALICE });
  fake.table("product_searches").push({ id: SEARCH, user_id: ALICE });
  fake.table("product_matches").push({
    id: MATCH,
    search_id: SEARCH,
    rank: 1,
    product_name: LEVIS.name,
    brand: null,
    image_url: "https://images.exemple.test/jean.jpg",
    image_hd_url: "https://images.exemple.test/jean-hd.jpg",
    price_min: "89.95",
    currency: "€",
    merchant_name: "Zalando",
    merchant_url: LEVIS.url,
  });
  fake.table("affiliate_links").push({ id: randomUUID(), product_match_id: MATCH, affiliate_url: LEVIS.url });
  // Une envie d'un ami, dans une collection qu'il montre à ses amis.
  fake.table("collections").push({ id: COLLECTION, user_id: BOB, name: "Été", visibility: "friends", created_at: "2026-11-01T00:00:00Z", updated_at: "2026-11-01T00:00:00Z", visibility_changed_at: null });
  fake.table("collection_items").push({ id: ITEM, collection_id: COLLECTION, user_id: BOB, wishlist_item_id: BOB_WISH, created_at: "2026-11-01T00:00:00Z" });
  fake.table("wishlist_items").push({
    id: BOB_WISH,
    user_id: BOB,
    title: "Robe longue Sézane",
    image_url: "https://images.exemple.test/robe.jpg",
    reference: "Note privée de Bob",
    price_min: "140.00",
    currency: "EUR",
    merchant_name: "Sézane",
    merchant_url: "https://www.sezane.com/fr/robe-longue",
    product_match_id: null,
    created_at: "2026-11-01T00:00:00Z",
  });
  if (options.age !== null) fake.table("tryon_profiles").push({ user_id: ALICE, age_status: options.age ?? "adult" });
  for (const choice of options.choices ?? []) choose(ALICE, choice);

  const from = (table: string) => {
    const query = fake.db.from(table);
    if (table === "product_matches") {
      // La recherche parente jointe (lib/ownMatches.ts), et ce que la base remplit seule.
      const maybeSingle = query.maybeSingle.bind(query);
      query.maybeSingle = (async () => {
        const answer = (await maybeSingle()) as { data: Row | null };
        return answer.data ? { ...answer, data: { ...answer.data, product_searches: { user_id: ALICE } } } : answer;
      }) as never;
    }
    if (table === "product_matches" || table === "affiliate_links" || table === "vault_items") {
      const insert = query.insert.bind(query);
      const defaults = table === "product_matches" ? { origin: "lens", brand: null, lens_rank: null } : {};
      query.insert = (value) => insert((Array.isArray(value) ? value : [value]).map((row) => ({ id: randomUUID(), ...defaults, created_at: new Date().toISOString(), ...row })));
    }
    return query;
  };
  const storage = {
    from: (bucket: string) => ({ ...fake.db.storage.from(bucket), createSignedUrl: async () => ({ data: { signedUrl: "https://stockage.exemple.test/analyse.jpg" }, error: null }) }),
  };
  app = Fastify({ logger: { level: "info", stream: { write: (line: string) => void logs.push(line) } } });
  await app.register(multipart, { limits: { fileSize: 10 * 1024 * 1024 } });
  app.decorate("supabaseAdmin", { ...fake.db, from, storage } as unknown as FastifyInstance["supabaseAdmin"]);
  app.decorateRequest("user", null);
  app.decorate("requireAuth", async (request: FastifyRequest) => {
    request.user = { id: ALICE, email: null };
  });
  app.decorate("requireActiveAccount", async () => {});
  app.decorate("requireAdmin", async () => {});
  app.decorate("rateLimit", () => async () => {});
  app.decorate("rateLimitCheck", () => async () => {});
  app.decorate("countRateLimitHit", () => {});
  for (const routes of [searchesRoutes, productMatchesRoutes, wishlistRoutes, collectionsRoutes, vaultRoutes, accountRoutes, countryRulesRoutes]) await app.register(routes);
  await app.ready();
  return app;
}

const headers = { "accept-language": "fr-FR", "user-agent": "Spotto/99 iPhone", "x-forwarded-for": "203.0.113.7" };
const BOUNDARY = "limiteDeTest";
const form = (fields: Record<string, string>, file?: Buffer) => ({
  payload: Buffer.concat([
    ...Object.entries(fields).map(([name, value]) => Buffer.from(`--${BOUNDARY}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`)),
    ...(file ? [Buffer.from(`--${BOUNDARY}\r\nContent-Disposition: form-data; name="file"; filename="p.png"\r\nContent-Type: image/png\r\n\r\n`), file, Buffer.from("\r\n")] : []),
    Buffer.from(`--${BOUNDARY}--\r\n`),
  ]),
  headers: { ...headers, "content-type": `multipart/form-data; boundary=${BOUNDARY}` },
});
const photo = () => sharp({ create: { width: 420, height: 640, channels: 3, background: { r: 120, g: 80, b: 50 } } }).png().toBuffer();

/** Une recherche préparée, puis lancée avec des mots. */
async function search(target: FastifyInstance) {
  const id = randomUUID();
  fake.table("product_searches").push({
    ...{ id, user_id: ALICE, source_url: "https://www.tiktok.com/@createur/video/1", source_platform: "tiktok", method: "manual_screenshot", thumbnail_url: null, screenshot_url: null },
    ...{ status: "pending", error_message: null, query: null, created_at: new Date().toISOString(), refused_before_call: 0, failure_kind: null, provider: null, run_started_at: null },
    ...{ complement_status: null, shopping_calls: 0, lens_from_cache: false, served_from_cache: false, text_suggested: false, text_requested_at: null, text_status: null, total_seconds: null },
    ...{ complement_deferred: null, complement_deferred_at: null },
  });
  return target.inject({ method: "POST", url: `/api/searches/${id}/run`, ...form({ query: "mes mots secrets" }, await photo()) });
}
const click = (target: FastifyInstance) => target.inject({ method: "POST", url: `/api/product-matches/${MATCH}/click`, headers, payload: { context: "result" } });
const keep = (target: FastifyInstance) =>
  target.inject({ method: "POST", url: "/api/wishlist", headers, payload: { title: LEVIS.name, imageUrl: "https://images.exemple.test/jean.jpg", merchantUrl: LEVIS.url, productMatchId: MATCH } });
const buy = (target: FastifyInstance, fields: Record<string, string> = { productMatchId: MATCH }) => target.inject({ method: "POST", url: "/api/vault", ...form({ title: "Mon jean", category: "clothing", ...fields }) });
const consent = (target: FastifyInstance, type: "analytics" | "piece_trends", granted?: boolean, version: string = CONSENT_VERSIONS[type]) =>
  target.inject({ method: "POST", url: "/api/consents", headers, payload: { consents: [{ type, version, ...(granted === undefined ? {} : { granted }) }] } });

/** Tout ce qu'un membre fait dans une journée ; rend les réponses, sans ce qui change à chaque essai. */
async function day(target: FastifyInstance): Promise<unknown[]> {
  const answers = [await search(target), await click(target), await keep(target)];
  const wish = answers[2]!.json<{ id: string }>().id;
  answers.push(await target.inject({ method: "DELETE", url: `/api/wishlist/${wish}`, headers }));
  answers.push(await target.inject({ method: "POST", url: `/api/collection-items/${ITEM}/keep`, headers }));
  answers.push(await buy(target));
  await waitForUsageStats();
  // Identifiants, dates et temps mesurés (« imageMs ») changent à chaque essai.
  const stable = (body: string) =>
    body.replace(/"(\w+(?:Ms|Seconds))":[\d.]+/g, '"$1":<temps>').replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, "<id>").replace(/\d{4}-\d{2}-\d{2}T[\d:.]+(?:Z|\+00:00)/g, "<date>");
  return answers.map((answer) => [answer.statusCode, stable(answer.body)]);
}

beforeEach(() => {
  switches.on = true;
  vi.spyOn(IMAGE_SEARCH_PROVIDER, "searchByImage").mockImplementation(async () => ({
    matches: [
      { position: 1, title: "Sac à main en cuir Exemple", link: "https://boutique-exemple.fr/sac", source: "Boutique Exemple", thumbnail: "https://images.exemple.test/1.jpg", price: { value: "295 €", extracted_value: 295, currency: "€" } },
      { position: 2, title: "Robe Exemple", link: "https://autre-exemple.fr/robe", source: "Autre", thumbnail: "https://images.exemple.test/2.jpg" },
    ],
    received: 2,
    sections: ["visual_matches"],
    googleState: null,
    statusCode: 200,
  }));
});
afterEach(async () => {
  await waitForUsageStats();
  await app?.close();
  app = null;
  vi.restoreAllMocks();
});

const accepted: Choice = { version: NEW, granted: true };
const jean = { piece_key: productKeyOf(LEVIS.url), piece_name: LEVIS.name, brand: "Levi's", category: "Pantalons et jeans", price: 89.95, currency: "EUR", country: "FR", day: TODAY, user_id: ALICE, source: null };

describe("ce qui est noté, et rien d'autre", () => {
  it("recherche, clic, Envie ajoutée et retirée, Envie d'un ami gardée, achat : une ligne chacun, avec la pièce", async () => {
    const target = await buildApp({ choices: [accepted] });
    const answers = await day(target);
    expect(answers.map((answer) => (answer as [number, string])[0])).toEqual([200, 200, 200, 204, 201, 200]);
    const byKind = (row: Row) => `${String(row.kind)} ${String(row.brand)}`;
    expect([...events()].sort((a, b) => byKind(a).localeCompare(byKind(b)))).toEqual([
      { ...jean, kind: "achat", source: "membre" },
      { ...jean, kind: "clic_boutique" },
      { ...jean, kind: "envie_ajoutee" },
      { ...jean, kind: "envie_ajoutee", piece_key: productKeyOf("https://www.sezane.com/fr/robe-longue"), piece_name: "Robe longue Sézane", brand: "Sézane", category: "Robes", price: 140 },
      { ...jean, kind: "envie_retiree" },
      { ...jean, kind: "recherche", piece_key: productKeyOf("https://boutique-exemple.fr/sac"), piece_name: "Sac à main en cuir Exemple", brand: null, category: "Sacs", price: 295 },
    ]);
  });

  it("jamais les mots cherchés, une image, la vidéo, la boutique, l'écran, l'appareil, l'adresse IP, l'heure ni une note du membre", async () => {
    await day(await buildApp({ choices: [accepted] }));
    expect(events().length).toBe(6);
    for (const row of events()) {
      expect(Object.keys(row).sort()).toEqual(ALLOWED);
      expect(row.day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
    expect(JSON.stringify(events())).not.toMatch(/secret|https?:|images|tiktok|Zalando|iPhone|203\.0|Note privée|Mon jean|result/i);
  });

  it("une pièce de grossesse, de religion, de santé ou de lingerie, ou un doute : aucune ligne, pas même une ligne sans pièce", async () => {
    for (const [name, url] of [["Jean de grossesse Levi's 501", LEVIS.url], ["Abaya noire", LEVIS.url], ["Chaussures orthopédiques", LEVIS.url], ["Soutien-gorge Levi's", LEVIS.url], ["Levi's 501 Jean droit bleu", "https://www.zalando.fr/maternite/levis-501.html"], ["Modèle Alba", LEVIS.url]] as const) {
      const target = await buildApp({ choices: [accepted] });
      Object.assign(fake.table("product_matches")[0]!, { product_name: name, merchant_url: url });
      expect((await click(target)).statusCode, name).toBe(200);
      expect((await keep(target)).statusCode, name).toBe(200);
      expect((await buy(target)).statusCode, name).toBeLessThan(300);
      await waitForUsageStats();
      expect(calls, name).not.toContain("usage_event_record");
    }
    // Une proposition qu'on ne peut pas relire : on ne sait pas ce que c'était, donc rien.
    const target = await buildApp({ choices: [accepted] });
    recordUsage(target, { userId: ALICE, kind: "clic_boutique", country: "FR", piece: { matchId: randomUUID() } });
    await waitForUsageStats();
    expect(events()).toEqual([]);
  });

  it("la même action sur la même pièce, le même jour : une seule ligne", async () => {
    const target = await buildApp({ choices: [accepted] });
    for (let i = 0; i < 3; i += 1) expect((await click(target)).statusCode).toBe(200);
    await waitForUsageStats();
    expect(events().map((row) => row.kind)).toEqual(["clic_boutique"]);
  });

  it("pas un achat : un ajout à la main, ou une pièce déjà rangée ; pas un ajout : une Envie gardée de nouveau un autre jour", async () => {
    const target = await buildApp({ choices: [accepted] });
    expect((await buy(target, { imageUrl: "https://ailleurs.test/x.jpg" })).statusCode).toBe(400);
    fake.table("vault_items").push({ id: randomUUID(), user_id: ALICE, title: "Jean", image_url: "https://images.exemple.test/jean.jpg", category: "clothing", verified: false, product_match_id: MATCH, created_at: "2026-10-01T10:00:00Z" });
    expect((await buy(target)).json()).toMatchObject({ alreadyInVault: true });
    fake.table("wishlist_items").push({ id: randomUUID(), user_id: ALICE, title: "Jean", image_url: "x", reference: null, price_min: null, currency: "EUR", merchant_name: null, merchant_url: LEVIS.url, product_match_id: MATCH, created_at: "2026-10-01T10:00:00Z" });
    expect((await keep(target)).statusCode).toBe(200);
    await waitForUsageStats();
    expect(events()).toEqual([]);
    // Dans la route : seulement avec une proposition identifiée.
    expect(source("routes/vault.ts")).toContain('if (match) recordUsage(fastify, { userId, kind: "achat"');
  });

  it("une action refusée n'est jamais notée", async () => {
    const target = await buildApp({ choices: [accepted] });
    expect((await target.inject({ method: "POST", url: `/api/product-matches/${randomUUID()}/click`, headers, payload: {} })).statusCode).toBe(404);
    expect((await target.inject({ method: "DELETE", url: `/api/wishlist/${randomUUID()}`, headers })).statusCode).toBe(204);
    await waitForUsageStats();
    expect(events()).toEqual([]);
  });

  it("chaque réponse d'une recherche qui trouve passe par la même ligne, et « vos mots » seulement si elle n'avait rien trouvé", () => {
    const routes = source("routes/searches.ts");
    expect(routes.match(/observeFresh\(fastify, request, "lens"/g)).toHaveLength(3);
    expect(routes.match(/noteSearchUsage\(fastify, request, /g)).toHaveLength(4);
    expect(routes).toContain("if (completes) noteSearchUsage(fastify, request, result);");
  });

  it("achat d'un réseau : la date seulement ; l'essayage, dont la case ne parle pas : jamais", async () => {
    const target = await buildApp({ choices: [accepted] });
    fake.table("member_country").push({ user_id: ALICE, country: "FR", seen_on: TODAY });
    recordNetworkPurchaseUsage(target, { userId: ALICE, at: `${TODAY}T10:00:00Z` });
    recordNetworkPurchaseUsage(target, { userId: ALICE, at: "pas une date" });
    await waitForUsageStats();
    expect(events()).toEqual([
      { user_id: ALICE, kind: "achat", source: "reseau", day: TODAY, piece_key: null, piece_name: null, brand: null, category: null, price: null, currency: null, country: null },
    ]);
    for (const folder of ["routes", "lib/tryon", "lib/usageStats"]) for (const file of readdirSync(join(SRC, folder))) if (file.endsWith(".ts")) expect(source(`${folder}/${file}`), file).not.toMatch(/recordTryonUsage|kind: "essayage"/);
  });
});

describe("rien sans l'interrupteur, la migration et l'accord ; les réponses ne changent jamais", () => {
  it("les réponses sont exactement les mêmes dans tous les cas, base en panne comprise", async () => {
    switches.on = false;
    const reference = await day(await buildApp({ choices: [accepted] }));
    expect(events()).toEqual([]);
    expect(usageCalls()).toEqual([]);
    expect(fake.table("consents")).toHaveLength(1);

    switches.on = true;
    const cases: [string, Options][] = [
      ["sans la migration 0066", { choices: [accepted], migrated: false }],
      ["0066 sans 0076", { choices: [accepted], schema: 1 }],
      ["jamais répondu", {}],
      ["accord aux statistiques d'usage seulement", { choices: [{ type: "analytics", version: USAGE, granted: true }] }],
      ["refus", { choices: [{ version: NEW, granted: false }] }],
      ["accord puis retrait", { choices: [accepted, { version: NEW, granted: false }] }],
      ["accord sur un texte inconnu", { choices: [{ version: "pieces-qui-plaisent-2020-01-01", granted: true }] }],
      ["la base refuse la ligne", { choices: [accepted], broken: "record" }],
      ["le réseau est coupé", { choices: [accepted], broken: "throws" }],
      ["l'accord est illisible", { choices: [accepted], broken: "consents" }],
    ];
    for (const [name, options] of cases) {
      expect(await day(await buildApp(options)), name).toEqual(reference);
      expect(events(), name).toEqual([]);
    }
    expect(await day(await buildApp({ choices: [accepted] }))).toEqual(reference);
    expect(events()).toHaveLength(6);
  }, 60_000);

  it("sans accord, la base n'est même pas appelée pour écrire, et l'accord n'est lu qu'une fois", async () => {
    const target = await buildApp({ choices: [{ type: "analytics", version: USAGE, granted: true }] });
    for (let i = 0; i < 3; i += 1) await click(target);
    await waitForUsageStats();
    expect(usageCalls()).toEqual(["usage_stats_version"]);
  });

  it("pièce illisible : la ligne est abandonnée, pas notée à moitié", async () => {
    const target = await buildApp({ choices: [accepted], broken: "piece" });
    expect((await click(target)).statusCode).toBe(200);
    await waitForUsageStats();
    expect(events()).toEqual([]);
    expect(logs.some((line) => line.includes("n'a pas été notée"))).toBe(true);
  });

  it("le journal ne dit jamais qui : ni membre, ni pièce", async () => {
    for (const broken of ["record", "throws", "piece"] as const) {
      const target = await buildApp({ choices: [accepted], broken });
      await click(target);
      await waitForUsageStats();
      const own = logs.filter((line) => line.includes("Statistiques d'usage"));
      expect(own.length, broken).toBeGreaterThan(0);
      expect(own.join(""), broken).not.toMatch(new RegExp(`${ALICE}|${MATCH}|Levi|zalando`, "i"));
    }
  });

  it("une base qui ne répond plus : au plus 20 écritures en attente, chacune abandonnée au bout de 10 secondes", async () => {
    vi.useFakeTimers();
    try {
      resetUsageStats();
      let asked = 0;
      const stuck = {
        log: { warn: vi.fn(), info: vi.fn() },
        supabaseAdmin: {
          rpc: () => {
            asked += 1;
            return new Promise(() => {});
          },
        },
      } as unknown as FastifyInstance;
      for (let i = 0; i < 50; i += 1) recordUsage(stuck, { userId: ALICE, kind: "recherche", country: null, piece: null });
      await vi.advanceTimersByTimeAsync(9_999);
      expect(stuck.log.warn).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(2);
      expect(stuck.log.warn).toHaveBeenCalledTimes(USAGE_PENDING_MAX);
      expect(asked).toBe(1);
      await waitForUsageStats();
    } finally {
      vi.useRealTimers();
    }
  });

  it("aucun appel attendu par une route : recordUsage ne rend pas de promesse", () => {
    for (const file of readdirSync(join(SRC, "routes")).filter((name) => name.endsWith(".ts"))) {
      expect(source(`routes/${file}`), file).not.toMatch(/await (?:recordUsage|recordWishUsage|noteSearchUsage|forgetUsage)\(/);
    }
    expect(source("env.ts")).toMatch(/USAGE_STATS_ENABLED: z\s+\.string\(\)\s+\.optional\(\)\s+\.transform\(\(value\) => value === "true"\)/);
  });
});

describe("l'accord : deux cases séparées (point 13 de l'avocat)", () => {
  type Status = { type: string; isCurrent: boolean; decidedAt: string | null; version: string | null; offered?: boolean };
  const statuses = async (target: FastifyInstance) => (await target.inject({ url: "/api/consents", headers })).json<Status[]>();
  const statusOf = async (target: FastifyInstance, type: ConsentType) => (await statuses(target)).find((row) => row.type === type)!;

  it("chaque case a son texte ; l'accord d'avant à PostHog reste valable, et n'ouvre jamais les pièces", () => {
    expect(ACCEPTED_CONSENT_VERSIONS.analytics).toEqual(["statistiques-2026-09-30", USAGE]);
    expect(USAGE_TRENDS_CONSENT_VERSIONS).toEqual([NEW]);
    expect(OPTIONAL_CONSENTS).toEqual(expect.arrayContaining(["analytics", "piece_trends"]));
    expect(opensUsageStats({ type: "piece_trends", version: NEW })).toBe(true);
    expect(opensUsageStats({ type: "piece_trends", version: NEW, granted: false })).toBe(false);
    expect(opensUsageStats({ type: "analytics", version: USAGE, granted: true })).toBe(false);
    expect(opensUsageStats({ type: "analytics", version: NEW, granted: true })).toBe(false);
  });

  it("accepter commence aussitôt ; retirer arrête aussitôt et efface tout le détail du membre, et de lui seul", async () => {
    const target = await buildApp();
    await click(target);
    await waitForUsageStats();
    expect(events()).toEqual([]);

    expect((await consent(target, "piece_trends")).statusCode).toBe(204);
    expect(await statusOf(target, "piece_trends")).toMatchObject({ isCurrent: true, version: NEW, offered: true });
    await click(target);
    await waitForUsageStats();
    expect(events()).toHaveLength(1);
    events().push({ user_id: BOB, kind: "recherche" });

    expect((await consent(target, "piece_trends", false)).statusCode).toBe(204);
    await click(target);
    await waitForUsageStats();
    expect(events()).toEqual([{ user_id: BOB, kind: "recherche" }]);
    expect(await statusOf(target, "piece_trends")).toMatchObject({ isCurrent: false, offered: true });
  });

  it("retirer une case ne touche jamais l'autre, dans les deux sens ; l'ancienne app non plus", async () => {
    const target = await buildApp();
    await consent(target, "analytics");
    await consent(target, "piece_trends");
    await click(target);
    await waitForUsageStats();
    expect(events()).toHaveLength(1);

    // Les statistiques d'usage retirées, puis redonnées par une app installée (son ancien texte) : les pièces restent.
    for (const [granted, version] of [[false, USAGE], [true, "statistiques-2026-09-30"]] as const) {
      expect((await consent(target, "analytics", granted, version)).statusCode).toBe(204);
      await waitForUsageStats();
      expect(events()).toHaveLength(1);
      expect(await hasCurrentConsent(target, ALICE, "analytics")).toBe(granted);
      expect(await hasCurrentConsent(target, ALICE, "piece_trends")).toBe(true);
    }
    expect(calls).not.toContain("usage_events_forget");

    // Les pièces retirées : les statistiques d'usage restent.
    await consent(target, "piece_trends", false);
    await waitForUsageStats();
    expect(events()).toEqual([]);
    expect(await hasCurrentConsent(target, ALICE, "analytics")).toBe(true);
    expect(await hasCurrentConsent(target, ALICE, "piece_trends")).toBe(false);
  });

  it("proposée et acceptée seulement pour un membre connu comme majeur ; sinon rien n'est montré, demandé ni noté", async () => {
    for (const [name, options] of [["on ne sait rien", { age: null }], ["mineur", { age: "minor" }], ["âge illisible", { broken: "tryon_profiles" }]] as const) {
      const target = await buildApp(options);
      expect(await statusOf(target, "piece_trends"), name).toMatchObject({ offered: false, decidedAt: null });
      expect((await consent(target, "piece_trends")).json(), name).toEqual({ notRecorded: ["piece_trends"] });
      expect(fake.table("consents"), name).toEqual([]);
      // La base refuse aussi une ligne, même avec un accord : usage_consent_day (0076), essayé dans 0076-essai.sql.
      expect((await consent(target, "piece_trends", false)).statusCode, name).toBe(204);
    }
    // L'accord aux statistiques d'usage ne dépend pas de l'âge ; la case « au moins 15 ans » ne prouve pas 18 ans.
    const target = await buildApp({ age: null, choices: [{ type: "age_declaration", version: CONSENT_VERSIONS.age_declaration, granted: true }] });
    expect((await consent(target, "analytics")).statusCode).toBe(204);
    expect((await statusOf(target, "piece_trends")).offered).toBe(false);
  });

  it("éteinte, ou base sans 0076 : la case n'est pas proposée, un accord n'est pas enregistré, le reste si", async () => {
    for (const [name, on, options] of [["éteinte", false, {}], ["sans 0066", true, { migrated: false }], ["0066 seule", true, { schema: 1 }]] as const) {
      switches.on = on;
      const target = await buildApp(options);
      expect((await statusOf(target, "piece_trends")).offered, name).toBe(false);
      const both = await target.inject({ method: "POST", url: "/api/consents", headers, payload: { consents: [{ type: "piece_trends", version: NEW, granted: true }, { type: "analytics", version: USAGE, granted: true }] } });
      expect([both.statusCode, both.json()], name).toEqual([200, { notRecorded: ["piece_trends"] }]);
      expect(fake.table("consents").map((row) => row.type), name).toEqual(["analytics"]);
    }
    // Un refus est enregistré partout où la base connaît la case ; ailleurs, il n'y a rien à retirer.
    switches.on = false;
    const target = await buildApp();
    expect((await consent(target, "piece_trends", false)).statusCode).toBe(204);
    expect(fake.table("consents")).toHaveLength(1);
    const before = await buildApp({ schema: 1 });
    expect((await consent(before, "piece_trends", false)).statusCode).toBe(204);
    expect(fake.table("consents")).toHaveLength(0);
  });

  it("retirer efface même quand l'interrupteur vient d'être éteint ; un autre consentement n'efface rien", async () => {
    const target = await buildApp({ choices: [accepted] });
    await click(target);
    await waitForUsageStats();
    const other = await target.inject({ method: "POST", url: "/api/consents", headers, payload: { consents: [{ type: "affiliate_links", version: CONSENT_VERSIONS.affiliate_links, granted: false }] } });
    expect(other.statusCode).toBe(204);
    await waitForUsageStats();
    expect(events()).toHaveLength(1);
    switches.on = false;
    await consent(target, "piece_trends", false);
    await waitForUsageStats();
    expect(events()).toEqual([]);
  });

  it("effacement en panne : la réponse ne change pas, trois essais, puis la purge suivante rattrape", async () => {
    const target = await buildApp({ choices: [accepted] });
    await click(target);
    await waitForUsageStats();
    await purgeUsageEvents(target);
    broken = "forget";
    choose(ALICE, { version: NEW, granted: false });
    forgetUsage(target, ALICE, 1);
    await waitForUsageStats();
    expect(calls.filter((call) => call === "usage_events_forget")).toHaveLength(3);
    expect(events()).toHaveLength(1);
    await purgeUsageEvents(target);
    expect(events()).toEqual([]);
  });

  it("une version inconnue reste refusée", async () => {
    const target = await buildApp();
    // « statistiques-pieces-2026-12-30 » : le texte unique d'avant les deux cases, qu'aucune app n'a jamais montré.
    for (const version of ["pieces-qui-plaisent-2099-01-01", "statistiques-pieces-2026-12-30"]) expect((await consent(target, "piece_trends", true, version)).statusCode).toBe(409);
    expect((await consent(target, "analytics", true, "statistiques-pieces-2026-12-30")).statusCode).toBe(409);
  });
});

describe("la purge, avec les autres, après une préparation", () => {
  it("une fois par jour, interrupteur éteint compris ; sans 0066 et 0076, rien ; en panne, refaite", async () => {
    switches.on = false;
    const target = await buildApp();
    await purgeUsageEvents(target);
    await purgeUsageEvents(target);
    expect(usageCalls()).toEqual(["usage_stats_version", "usage_events_purge"]);
    await purgeUsageEvents(target, new Date(Date.now() + 25 * 3_600_000));
    expect(usageCalls()).toHaveLength(3);
    const without = await buildApp({ migrated: false });
    await purgeUsageEvents(without);
    expect(logs).toEqual([]);
    expect(source("routes/searches.ts")).toMatch(/purgeFormulas\(fastify, log\),\s+purgeUsageEvents\(fastify\),/);
    await waitForPrepareCleanups();
  });
});

describe("le pays : seulement ce que dit déjà l'app, jamais l'adresse IP ni une supposition", () => {
  it.each([
    ["en-GB", "GB"],
    ["fr-FR,fr;q=0.9", "FR"],
    ["fr-be", "BE"],
    ["zh-Hant-TW", "TW"],
    ["en-UK", "GB"],
    ["fr", null],
    ["en", null],
    ["en-419", null],
    ["en-ZZ", null],
    ["en-XX", null],
    ["en-EU", null],
    ["", null],
  ])("%s → %s", (header, country) => {
    expect(deviceCountry({ headers: { "accept-language": header } })).toBe(country);
  });

  it("sans en-tête : inconnu ; et aucun fichier des statistiques ne lit l'adresse IP ni l'appareil", () => {
    expect(deviceCountry({ headers: {} })).toBeNull();
    for (const file of readdirSync(join(SRC, "lib/usageStats"))) expect(source(`lib/usageStats/${file}`), file).not.toMatch(/request\.ip|forwarded|user-agent|user_agent/i);
  });
});

// Demande du fondateur du 30 décembre 2026 : « statistiques d'usage éteintes aux États-Unis ». La même reconnaissance que pour
// l'essayage (lib/memberCountry.ts, tests/essayagePays.test.ts) ; la liste des pays : src/listes/paysReglementes.ts.
describe("aux États-Unis : aucune ligne, aucun accord", () => {
  const american = { ...headers, "x-app-region": "US" };
  const clickFrom = (target: FastifyInstance, from: Record<string, string>) => target.inject({ method: "POST", url: `/api/product-matches/${MATCH}/click`, headers: from, payload: { context: "result" } });

  it("un signe de l'appareil, ou le compte seul (site en français) : rien n'est noté, et la réponse est la même", async () => {
    const target = await buildApp({ choices: [accepted] });
    const reference = (await clickFrom(target, american)).statusCode;
    await waitForUsageStats();
    expect(events()).toEqual([]);
    fake.table("member_country").push({ user_id: ALICE, country: "US", seen_on: TODAY });
    resetMemberCountries();
    expect((await click(target)).statusCode).toBe(reference);
    await waitForUsageStats();
    expect(events()).toEqual([]);
    expect(statsCountry({ headers: { "accept-language": "en" } })).toBe(false);
    expect(statsCountry({ headers: { "x-store-country": "USA", "x-app-region": "FR" } })).toBe(false);
    expect(statsCountry({ headers: { "x-app-region": "FR" } })).toBe("FR");
  });

  it("achat signalé par un réseau, sans pays : celui du compte est relu ; américain ou inconnu, rien ; français, noté", async () => {
    for (const [country, lines] of [["US", 0], [null, 0], ["FR", 1]] as const) {
      const target = await buildApp({ choices: [accepted] });
      if (country !== null) fake.table("member_country").push({ user_id: ALICE, country, seen_on: TODAY });
      recordNetworkPurchaseUsage(target, { userId: ALICE, at: `${TODAY}T10:00:00Z` });
      await waitForUsageStats();
      expect(events(), String(country)).toHaveLength(lines);
    }
  });

  it("l'accord d'une ancienne app n'est pas enregistré, le refus et les autres documents si ; l'app l'apprend", async () => {
    const target = await buildApp();
    const send = (consents: unknown[], from: Record<string, string> = american) => target.inject({ method: "POST", url: "/api/consents", headers: from, payload: { consents } });
    const usage = { type: "analytics", version: USAGE, granted: true };
    const pieces = { type: "piece_trends", version: NEW, granted: true };
    const all = await send([{ type: "terms", version: CONSENT_VERSIONS.terms }, usage, pieces]);
    expect([all.statusCode, all.json()]).toEqual([200, { notRecorded: ["analytics", "piece_trends"] }]);
    expect((await send([usage])).json()).toEqual({ notRecorded: ["analytics"] });
    expect((await send([pieces])).json()).toEqual({ notRecorded: ["piece_trends"] });
    expect(fake.table("consents").map((row) => row.type)).toEqual(["terms"]);
    expect((await send([{ ...usage, granted: false }])).statusCode).toBe(204);
    expect(fake.table("consents")).toHaveLength(2);
  });

  it("un accord donné en France ne vaut plus aux États-Unis, et le détail déjà noté s'efface à l'arrivée", async () => {
    const target = await buildApp({ choices: [accepted] });
    await click(target);
    await waitForUsageStats();
    expect(events()).toHaveLength(1);
    const status = async (from: Record<string, string>) => (await target.inject({ url: "/api/consents", headers: from })).json<{ type: string; isCurrent: boolean }[]>().find((row) => row.type === "piece_trends")!.isCurrent;
    expect(await status(headers)).toBe(true);
    expect(await status(american)).toBe(false);
    // Un autre document accepté depuis un iPhone américain : le pays du compte est retenu.
    await target.inject({ method: "POST", url: "/api/consents", headers: american, payload: { consents: [{ type: "terms", version: CONSENT_VERSIONS.terms }] } });
    await waitForUsageStats();
    expect(events()).toEqual([]);
    expect(await status(headers)).toBe(false);
  });

  it("GET /api/country-rules : sans compte, d'après l'appareil ; connecté, le pays du compte aussi", async () => {
    const target = await buildApp();
    const read = async (from: Record<string, string>) => (await target.inject({ url: "/api/country-rules", headers: from })).json();
    expect(await read({ "accept-language": "fr" })).toEqual({ minimumAge: 15, usageStats: true });
    expect(await read({ "accept-language": "fr", "x-app-region": "US" })).toEqual({ minimumAge: 18, usageStats: false });
    fake.table("member_country").push({ user_id: ALICE, country: "US", seen_on: TODAY });
    expect(await read({ "accept-language": "fr" })).toEqual({ minimumAge: 15, usageStats: true });
    expect(await read({ "accept-language": "fr", authorization: "Bearer jeton" })).toEqual({ minimumAge: 18, usageStats: false });
  });
});

describe("la pièce : sa marque, sa catégorie, son prix, dans des listes fermées", () => {
  it("chaque famille de pièces a une catégorie, et une seule", () => {
    expect(FAMILY_CATEGORIES).toHaveLength(PIECE_FAMILIES.length);
    PIECE_FAMILIES.forEach((family, index) => {
      const found = Object.entries(USAGE_CATEGORIES).filter(([, words]) => words.some((word) => family.includes(word)));
      expect(found.map(([name]) => name), family.join(" ")).toEqual([FAMILY_CATEGORIES[index]]);
    });
  });

  it("la catégorie du titre ; un titre sans pièce connue : aucune", () => {
    expect(categoryOf("Doudoune longue noire")).toBe("Vestes et manteaux");
    expect(categoryOf("Nike Air Force 1 sneakers")).toBe("Chaussures");
    expect(categoryOf("Black leather bag")).toBe("Sacs");
    expect(categoryOf("Collier doré")).toBe("Bijoux");
    expect(categoryOf("Air Force 1 '07")).toBeNull();
    expect(categoryOf(null)).toBeNull();
  });

  it("la marque : le site officiel, ou la seule nommée en entier ; un mot courant ou deux marques : aucune", () => {
    expect(brandOf("Veste nuage", "https://fr.sezane.com/veste")).toBe("Sézane");
    expect(brandOf("adidas Samba OG", "https://www.zalando.fr/samba")).toBe("adidas");
    expect(brandOf("Sac Dior Saddle", null)).toBe("Dior");
    expect(brandOf("Robe couleur mango", "https://www.zalando.fr/robe")).toBeNull();
    expect(brandOf("Robe", "https://shop.mango.com/fr/robe")).toBe("Mango");
    expect(brandOf("adidas x Gucci Gazelle", "https://www.farfetch.com/p")).toBeNull();
    expect(brandOf("Housse Zara Home", "https://www.vinted.fr/1")).toBeNull();
    expect(brandOf("Zaraya robe", "https://zara.com.faux.test/p")).toBeNull();
  });

  it("la liste des marques : bien écrite, sans doublon, sur des sites déjà connus", () => {
    const all = [...MAISONS_DE_LUXE, ...MARQUES_STATISTIQUES];
    expect(new Set(all.map((brand) => brand.nom)).size).toBe(all.length);
    const sites = all.flatMap((brand) => brand.adresses);
    expect(new Set(sites).size).toBe(sites.length);
    for (const site of sites) expect(site).toMatch(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/);
    for (const site of MARQUES_STATISTIQUES.flatMap((brand) => brand.adresses)) expect(BOUTIQUES_OFFICIELLES, site).toContain(site);
  });

  it("le prix : jamais sans devise sûre ; la clé ne montre pas la boutique", () => {
    const piece = { name: "  Jean   droit ", merchantUrl: LEVIS.url, price: "89.95", currency: "€ " };
    expect(pieceFacts(piece, "FR")).toMatchObject({ name: "Jean droit", price: 89.95, currency: "EUR", key: expect.stringMatching(/^[0-9a-f]{64}$/) });
    expect(pieceFacts({ ...piece, currency: "$" }, "US")).toMatchObject({ price: 89.95, currency: "USD" });
    for (const bad of [{ currency: "$" }, { currency: null }, { price: null }, { price: 0 }, { price: "abc" }, { price: -4 }]) expect(pieceFacts({ ...piece, ...bad }, null)).toMatchObject({ price: null, currency: null });
    expect(pieceFacts({ ...piece, merchantUrl: "javascript:alert(1)" }, null).key).toBeNull();
    expect([...pieceFacts({ ...piece, name: "é".repeat(500) }, null).name!]).toHaveLength(200);
    expect(pieceFacts(null, "FR")).toEqual({ key: null, name: null, brand: null, category: null, price: null, currency: null });
  });
});

describe("l'export des données du membre", () => {
  it("les lignes du membre seulement, dans le JSON et dans la page lisible ; sans 0066, l'export d'avant", async () => {
    const target = await buildApp({ choices: [accepted] });
    await click(target);
    await waitForUsageStats();
    events().push({ ...jean, user_id: BOB, piece_name: "Pièce de Bob", kind: "recherche" });
    const { data, failures } = await collectExport(target, ALICE, null);
    expect(failures).toEqual([]);
    const { user_id: _id, piece_key: _key, ...shown } = jean;
    expect(data.usageEvents).toEqual([{ ...shown, kind: "clic_boutique" }]);
    // Après elle, seulement les messages à l'équipe (0078, 31 décembre 2026).
    expect(Object.keys(data).slice(-3)).toEqual(["usageEvents", "supportThreads", "supportMessages"]);
    const page = (await target.inject({ url: "/api/me/export?format=html", headers })).body;
    expect(page).toContain("Statistiques sur les pièces (1)");
    expect(page).toContain("Boutique ouverte");
    expect(page).not.toContain("Pièce de Bob");

    const without = await collectExport(await buildApp({ migrated: false }), ALICE, null);
    expect(without.failures).toEqual([]);
    expect("usageEvents" in without.data).toBe(false);
  });
});
