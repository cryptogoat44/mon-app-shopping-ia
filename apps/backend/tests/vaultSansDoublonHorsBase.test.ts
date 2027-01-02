import { readFileSync } from "node:fs";
import { join } from "node:path";
import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import multipart from "@fastify/multipart";
import sharp from "sharp";
import { afterEach, describe, expect, it, vi } from "vitest";
import vaultRoutes from "../src/routes/vault.js";
import { keptMatchIds } from "../src/lib/keptPieces.js";
import { observeResults } from "../src/lib/wishObserve.js";
import { trackingKeyOf } from "../src/lib/alertKeys.js";
import { resetWishAlertsProbe } from "../src/lib/wishAlertsSchema.js";

// Alertes prix et stock (nouvelle version, 0041) : un achat n'est plus
// jamais observé (aucune comparaison avec les envies des autres membres).
// L'observation est remplacée par un espion, qui ne doit jamais être appelé ici.
vi.mock("../src/lib/wishObserve.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/lib/wishObserve.js")>();
  return { ...original, observeResults: vi.fn() };
});
const observeMock = vi.mocked(observeResults);

// Lot « Retrouver ses pièces », partie sans base (aucun réseau) : la route
// POST /api/vault sur une fausse base en mémoire, et la lecture des pièces
// déjà gardées. Le même comportement sur la vraie base de développement :
// vaultSansDoublon.test.ts (à lancer sur le Mac).

const USER = "11111111-1111-4111-8111-111111111111";
const STRANGER = "22222222-2222-4222-8222-222222222222";
const MATCH = "33333333-3333-4333-8333-333333333333";
const EXISTING = "44444444-4444-4444-8444-444444444444";
const CREATED = "55555555-5555-4555-8555-555555555555";
const MATCH_IMAGE = "https://encrypted-tbn.example/vignette.jpg";

type Filter = [op: "eq" | "in", column: string, value: unknown];
interface Query {
  table: string;
  action: "select" | "insert";
  filters: Filter[];
  values?: Record<string, unknown>;
}
type Answer = (query: Query) => { data: unknown; error: unknown };

/** Fausse base : chaque requête est notée, `answer` donne sa réponse. Seuls
 * les appels dont ces routes ont besoin existent. */
function fakeDb(answer: Answer) {
  const queries: Query[] = [];
  const uploads: string[] = [];
  function from(table: string) {
    const query: Query = { table, action: "select", filters: [] };
    const run = () => {
      queries.push(query);
      return Promise.resolve(answer(query));
    };
    const chain = {
      select: () => chain,
      insert: (values: Record<string, unknown>) => {
        query.action = "insert";
        query.values = values;
        return chain;
      },
      eq: (column: string, value: unknown) => {
        query.filters.push(["eq", column, value]);
        return chain;
      },
      in: (column: string, value: unknown) => {
        query.filters.push(["in", column, value]);
        return chain;
      },
      order: () => chain,
      limit: () => chain,
      single: run,
      maybeSingle: run,
      then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => run().then(resolve, reject),
    };
    return chain;
  }
  const storage = {
    from: () => ({
      upload: async (path: string) => {
        uploads.push(path);
        return { error: null };
      },
      getPublicUrl: (path: string) => ({ data: { publicUrl: `https://stockage.example/vault-media/${path}` } }),
    }),
  };
  return { db: { from, storage }, queries, uploads };
}

function vaultRow(id: string, overrides: Record<string, unknown> = {}) {
  return { id, title: "Veste", image_url: MATCH_IMAGE, category: "clothing", verified: false, product_match_id: MATCH, created_at: "2026-10-01T10:00:00Z", ...overrides };
}

/** Réponses ordinaires : la proposition appartient à `owner`, le Vault contient `existing`. */
function standardAnswer(options: { owner?: string; existing?: unknown[]; vaultReadFails?: boolean } = {}): Answer {
  return (query) => {
    if (query.table === "product_matches" && query.filters.some(([op, column]) => op === "eq" && column === "id")) {
      return { data: { id: MATCH, image_url: MATCH_IMAGE, merchant_url: "https://marchand.example/veste", product_searches: { user_id: options.owner ?? USER } }, error: null };
    }
    if (query.table === "product_matches") return { data: [{ id: MATCH, image_url: MATCH_IMAGE, image_hd_url: "https://marchand.example/hd.jpg" }], error: null };
    if (query.table === "vault_items" && query.action === "insert") return { data: vaultRow(CREATED, query.values), error: null };
    if (query.table === "vault_items") return options.vaultReadFails ? { data: null, error: { message: "base injoignable" } } : { data: options.existing ?? [], error: null };
    throw new Error(`Requête inattendue sur ${query.table}`);
  };
}

/** Corps multipart écrit à la main (champs, puis une photo facultative). */
function multipartBody(fields: Record<string, string>, file?: Buffer) {
  const boundary = "limiteDeTest";
  const parts: Buffer[] = Object.entries(fields).map(([name, value]) => Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`));
  if (file) {
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="photo.jpg"\r\nContent-Type: image/jpeg\r\n\r\n`), file, Buffer.from("\r\n"));
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  return { payload: Buffer.concat(parts), headers: { "content-type": `multipart/form-data; boundary=${boundary}` } };
}

let app: FastifyInstance | null = null;

async function vaultApp(db: unknown): Promise<FastifyInstance> {
  app = Fastify({ logger: false });
  await app.register(multipart, { limits: { fileSize: 10 * 1024 * 1024 } });
  app.decorate("supabaseAdmin", db as FastifyInstance["supabaseAdmin"]);
  app.decorateRequest("user", null);
  app.decorate("requireAuth", async (request: FastifyRequest) => {
    request.user = { id: USER, email: null };
  });
  await app.register(vaultRoutes);
  await app.ready();
  return app;
}

function post(target: FastifyInstance, fields: Record<string, string>, file?: Buffer) {
  const body = multipartBody(fields, file);
  return target.inject({ method: "POST", url: "/api/vault", headers: body.headers, payload: body.payload });
}

const FROM_MATCH = { title: "Veste", category: "clothing", productMatchId: MATCH, imageUrl: "https://ailleurs.example/autre.jpg" };

afterEach(async () => {
  await app?.close();
  app = null;
  observeMock.mockReset();
  resetWishAlertsProbe();
});

/** La base a les alertes, nouvelle version (sonde à 3) ; wish_mark_bought répond `marked`. */
function withAlerts(db: object, order: string[], marked: { error: unknown }) {
  return {
    ...db,
    rpc: async (fn: string, args: Record<string, unknown>) => {
      order.push(fn === "wish_mark_bought" ? `wish_mark_bought:${JSON.stringify(args)}` : fn);
      if (fn === "wish_alerts_version") return { data: 3, error: null };
      if (fn === "wish_mark_bought") return marked.error ? { data: null, error: marked.error } : { data: 2, error: null };
      return { data: null, error: { code: "PGRST202", message: "absente" } };
    },
  };
}

// Lot « durcissement des alertes » (alertes-04) puis nouvelle version (0041) :
// « Je l'ai achetée » note achetées TOUTES les envies de l'acheteur de la même
// pièce (même depuis un autre résultat), AVANT la réponse. Et c'est tout : un
// achat ne compare plus rien avec les envies des autres membres.
describe("alertes prix : « Je l'ai achetée » note achetées les envies de l'acheteur, et rien d'autre (sans base)", () => {
  it("wish_mark_bought (l'acheteur, l'empreinte de la pièce) est la SEULE fonction des alertes appelée : aucune observation, rien pour les autres membres", async () => {
    const order: string[] = [];
    const { db } = fakeDb(standardAnswer());
    const res = await post(await vaultApp(withAlerts(db, order, { error: null })), FROM_MATCH);
    expect(res.statusCode).toBe(200);
    // Laisser passer tout ce qui serait lancé après la réponse.
    for (let turn = 0; turn < 5; turn += 1) await new Promise((resolve) => setImmediate(resolve));
    const key = trackingKeyOf("https://marchand.example/veste", null)!;
    expect(order.filter((step) => step !== "wish_alerts_version")).toEqual([
      `wish_mark_bought:${JSON.stringify({ p_user_id: USER, p_key: key.hash, p_merchant: key.merchant, p_bought: true })}`,
    ]);
    expect(observeMock).not.toHaveBeenCalled();
  });

  it("refus de la base : l'achat est rangé quand même, toujours sans observation", async () => {
    const order: string[] = [];
    const { db } = fakeDb(standardAnswer());
    const res = await post(await vaultApp(withAlerts(db, order, { error: { code: "57014", message: "délai dépassé" } })), FROM_MATCH);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ id: CREATED, alreadyInVault: false });
    expect(observeMock).not.toHaveBeenCalled();
    expect(order).not.toContain("wish_observe");
  });

  it("la route du Vault n'appelle plus du tout l'observation des résultats", () => {
    const route = readFileSync(join(__dirname, "../src/routes/vault.ts"), "utf8");
    expect(route).not.toMatch(/wishObserve|observeResults|observePurchase|wish_observe/);
  });
});

describe("POST /api/vault : une même proposition, une seule pièce (sans base)", () => {
  it("première fois : la pièce est créée (alreadyInVault faux), avec l'image du résultat, jamais celle envoyée", async () => {
    const { db, queries } = fakeDb(standardAnswer());
    const res = await post(await vaultApp(db), FROM_MATCH);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ id: CREATED, productMatchId: MATCH, imageUrl: MATCH_IMAGE, imageHdUrl: "https://marchand.example/hd.jpg", alreadyInVault: false });
    const inserts = queries.filter((query) => query.action === "insert");
    expect(inserts).toHaveLength(1);
    expect(inserts[0]!.values).toMatchObject({ user_id: USER, product_match_id: MATCH, image_url: MATCH_IMAGE });
  });

  it("vérifie le Vault de cette personne pour cette proposition, avant l'insertion", async () => {
    const { db, queries } = fakeDb(standardAnswer());
    await post(await vaultApp(db), FROM_MATCH);
    const vaultQueries = queries.filter((query) => query.table === "vault_items");
    expect(vaultQueries.map((query) => query.action)).toEqual(["select", "insert"]);
    expect(vaultQueries[0]!.filters).toEqual([
      ["eq", "user_id", USER],
      ["eq", "product_match_id", MATCH],
    ]);
  });

  it("déjà dans le Vault : la pièce existante est renvoyée (alreadyInVault vrai), rien n'est créé ni envoyé, même avec une photo", async () => {
    const { db, queries, uploads } = fakeDb(standardAnswer({ existing: [vaultRow(EXISTING, { title: "Veste en daim" })] }));
    const target = await vaultApp(db);
    for (const file of [undefined, Buffer.from("octets d'une photo")]) {
      const res = await post(target, { ...FROM_MATCH, title: "Autre titre" }, file);
      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({ id: EXISTING, title: "Veste en daim", productMatchId: MATCH, alreadyInVault: true });
    }
    expect(queries.filter((query) => query.action === "insert")).toEqual([]);
    expect(uploads).toEqual([]);
  });

  it("la proposition d'une autre personne : 404, sans même regarder le Vault (rien ne se devine)", async () => {
    const { db, queries } = fakeDb(standardAnswer({ owner: STRANGER, existing: [vaultRow(EXISTING)] }));
    const res = await post(await vaultApp(db), FROM_MATCH);
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ error: "product_match_not_found" });
    expect(queries.filter((query) => query.table === "vault_items")).toEqual([]);
  });

  it("Vault illisible : l'ajout s'arrête (500) plutôt que de risquer un doublon", async () => {
    const { db, queries } = fakeDb(standardAnswer({ vaultReadFails: true }));
    const res = await post(await vaultApp(db), FROM_MATCH);
    expect(res.statusCode).toBe(500);
    expect(queries.filter((query) => query.action === "insert")).toEqual([]);
  });

  it("ajout à la main (photo, sans proposition) : aucune vérification, toujours une nouvelle pièce", async () => {
    const { db, queries, uploads } = fakeDb(standardAnswer());
    const photo = await sharp({ create: { width: 20, height: 20, channels: 3, background: "#654" } }).jpeg().toBuffer();
    const res = await post(await vaultApp(db), { title: "Bague", category: "accessories" }, photo);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ alreadyInVault: false });
    expect(queries.filter((query) => query.table === "vault_items").map((query) => query.action)).toEqual(["insert"]);
    expect(uploads).toHaveLength(1);
    expect(uploads[0]!.startsWith(`${USER}/`)).toBe(true);
  });
});

// 30 décembre 2026 (demande du fondateur : « je ne comprends pas pourquoi on doit sélectionner des catégories après ») :
// l'app n'envoie plus de catégorie pour une pièce trouvée ; le serveur la range (lib/vaultCategory.ts).
describe("POST /api/vault : la pièce se range toute seule (sans base)", () => {
  const { category: _none, ...WITHOUT_CATEGORY } = FROM_MATCH;
  /** Le titre de la proposition, puis ceux de la même recherche ; `unreadable` : la base ne les rend pas. */
  function titlesAnswer(own: string, others: string[] = [], unreadable = false): Answer {
    const standard = standardAnswer();
    return (query) => {
      if (query.table !== "product_matches") return standard(query);
      if (query.filters.some(([, column]) => column === "search_id")) return { data: others.map((product_name) => ({ product_name })), error: null };
      const read = standard(query);
      if (!query.filters.some(([op, column]) => op === "eq" && column === "id")) return read;
      return { data: { ...(read.data as object), ...(unreadable ? {} : { search_id: "66666666-6666-4666-8666-666666666666", product_name: own }) }, error: null };
    };
  }
  async function stored(answer: Answer, fields: Record<string, string> = WITHOUT_CATEGORY) {
    const { db, queries } = fakeDb(answer);
    const res = await post(await vaultApp(db), fields);
    return { status: res.statusCode, category: queries.find((query) => query.action === "insert")?.values?.category };
  }

  it("permis : le titre nomme la pièce ; sinon, les autres titres de la recherche ; sinon « Autre »", async () => {
    expect(await stored(titlesAnswer("Escarpins en cuir noir"))).toEqual({ status: 200, category: "shoes" });
    expect(await stored(titlesAnswer("Nike Dunk Low", ["Nike Dunk Low", "Baskets Nike Dunk", "Nike Dunk sneakers"]))).toEqual({ status: 200, category: "shoes" });
    expect(await stored(titlesAnswer("Objet sans nom"))).toEqual({ status: 200, category: "other" });
  });

  it("titre illisible : l'achat est rangé quand même, dans « Autre »", async () => {
    expect(await stored(titlesAnswer("", [], true))).toEqual({ status: 200, category: "other" });
  });

  it("une app plus ancienne envoie encore la catégorie : elle est suivie", async () => {
    expect(await stored(titlesAnswer("Escarpins en cuir noir"), { ...FROM_MATCH, category: "bags" })).toEqual({ status: 200, category: "bags" });
  });

  it("refusé : une catégorie inconnue, ou aucune pour une pièce ajoutée à la main (rien n'est créé)", async () => {
    expect(await stored(titlesAnswer("Escarpins"), { ...FROM_MATCH, category: "voitures" })).toEqual({ status: 400, category: undefined });
    expect(await stored(titlesAnswer("Escarpins"), { title: "Veste" })).toEqual({ status: 400, category: undefined });
  });
});

describe("keptMatchIds : propositions déjà gardées par la personne (sans base)", () => {
  function fakeFastify(answer: Answer) {
    const { db, queries } = fakeDb(answer);
    const error = vi.fn();
    const fastify = { supabaseAdmin: db, log: { error } } as unknown as Parameters<typeof keptMatchIds>[0];
    return { fastify, queries, error };
  }

  it("ne lit que les pièces de la personne, parmi les propositions demandées ; sans doublon ni valeur vide", async () => {
    const { fastify, queries } = fakeFastify(() => ({ data: [{ product_match_id: MATCH }, { product_match_id: MATCH }, { product_match_id: null }], error: null }));
    expect(await keptMatchIds(fastify, "vault_items", USER, [MATCH, EXISTING])).toEqual([MATCH]);
    expect(queries).toHaveLength(1);
    expect(queries[0]).toMatchObject({ table: "vault_items" });
    expect(queries[0]!.filters).toEqual([
      ["eq", "user_id", USER],
      ["in", "product_match_id", [MATCH, EXISTING]],
    ]);
  });

  it("aucune proposition : aucune lecture", async () => {
    const { fastify, queries } = fakeFastify(() => ({ data: [], error: null }));
    expect(await keptMatchIds(fastify, "wishlist_items", USER, [])).toEqual([]);
    expect(queries).toEqual([]);
  });

  it("lecture impossible ou illisible : aucun repère, et l'erreur est journalisée", async () => {
    for (const reply of [{ data: null, error: { message: "base injoignable" } }, { data: [{ product_match_id: "pas-un-identifiant" }], error: null }]) {
      const { fastify, error } = fakeFastify(() => reply);
      expect(await keptMatchIds(fastify, "wishlist_items", USER, [MATCH])).toEqual([]);
      expect(error).toHaveBeenCalledOnce();
    }
  });

  it("plus de 100 propositions : lues par paquets, pour ne pas allonger l'adresse de la requête", async () => {
    const ids = Array.from({ length: 150 }, (_, index) => `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`);
    const { fastify, queries } = fakeFastify((query) => ({ data: [{ product_match_id: (query.filters[1]![2] as string[])[0] }], error: null }));
    expect(await keptMatchIds(fastify, "vault_items", USER, ids)).toEqual([ids[0], ids[100]]);
    expect(queries.map((query) => (query.filters[1]![2] as string[]).length)).toEqual([100, 50]);
  });
});
