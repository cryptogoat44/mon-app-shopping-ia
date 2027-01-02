import { randomUUID } from "node:crypto";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import { afterEach, describe, expect, it, vi } from "vitest";

// La lecture avec jointure (findOwnMatch), hors de portée de la fausse base ; tout le reste est le vrai code.
vi.mock("../src/lib/ownMatches.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/lib/ownMatches.js")>();
  return { ...original, findOwnMatch: vi.fn() };
});

import { findOwnMatch } from "../src/lib/ownMatches.js";
import wishlistRoutes from "../src/routes/wishlist.js";
import rateLimitPlugin from "../src/plugins/rateLimit.js";
import { isReferenceToken, realPageAmong } from "../src/lib/keptLink.js";
import type { MatchRow } from "../src/lib/searchRows.js";
import { fakeSupabase, type Row } from "./fakeSupabase.js";

// « Garder » une carte qui mène à une page de liste (30 décembre 2026) : la
// vraie page de la MÊME pièce, quand la même recherche l'a ; sinon, rien ne
// change. Fausse base en mémoire, aucun appel ; pièces inventées.

const LIST = "https://www.chrono24.com/exemplor/ref-128000.htm";
const REAL = "https://www.chrono24.com/exemplor/nuage-36-opale--id12345678.htm";

function row(rank: number, name: string, merchantUrl: string, extra: Partial<MatchRow> = {}): MatchRow {
  return {
    id: randomUUID(),
    search_id: "50000000-0000-4000-8000-000000000001",
    rank,
    product_name: name,
    brand: null,
    image_url: `https://images.example/${rank}.jpg`,
    image_hd_url: null,
    price_min: null,
    price_max: null,
    currency: null,
    merchant_name: "Chrono24",
    merchant_url: merchantUrl,
    ...extra,
  };
}

describe("la vraie page de la même pièce", () => {
  const listing = { product_name: "Montres Exemplor 128000 - Chrono24", merchant_name: "Chrono24", merchant_url: LIST };

  it("un numéro de référence : 4 chiffres au moins ou lettres et chiffres mêlés ; jamais une année ni une taille", () => {
    for (const word of ["128000", "1601", "116610ln", "m47542"]) expect(isReferenceToken(word), word).toBe(true);
    for (const word of ["2024", "1998", "36", "36mm", "nuage", "128"]) expect(isReferenceToken(word), word).toBe(false);
  });

  it("permis : la même référence et la même marque, la mieux classée", () => {
    const rows = [row(1, "Exemplor 128000", LIST), row(2, "Exemplor Nuage 36 128001 opale", `${REAL}?a=1`), row(3, "Exemplor Nuage 36 ref. 128000 opale à vendre", REAL), row(4, "Exemplor 128000 neuve", "https://boutique.example/p/2")];
    expect(realPageAmong(listing, rows)?.rank).toBe(3);
  });

  it("refusé : un autre numéro, une autre marque, une liste, une page de Google, une offre épuisée, « vos mots »", () => {
    for (const other of [
      row(2, "Exemplor Nuage 128001", REAL),
      row(2, "Autremarque 128000", REAL),
      row(2, "Exemplor 128000", "https://www.chrono24.com/exemplor/nuage--mod2.htm"),
      row(2, "Exemplor 128000", "https://www.google.fr/search?ibp=oshop&prds=productid:4455667788"),
      row(2, "Exemplor 128000", REAL, { in_stock: false }),
      row(2, "Exemplor 128000", REAL, { origin: "words" }),
    ]) {
      expect(realPageAmong(listing, [row(1, "Exemplor 128000", LIST), other]), other.merchant_url).toBeNull();
    }
  });

  it("refusé : un nom sans numéro de référence ne prouve rien, même identique ; un numéro seul non plus", () => {
    const named = (name: string) => realPageAmong({ ...listing, product_name: name }, [row(1, name, REAL)]);
    expect(named("Sac Exemplor en cuir noir")).toBeNull();
    expect(named("128000 Chrono24")).toBeNull();
    expect(named("Exemplor 128000")).not.toBeNull();
  });
});

const ALICE = "a0000000-0000-4000-8000-000000000001";
let app: FastifyInstance | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});

async function keep(rows: MatchRow[], kept: MatchRow, readFails = false) {
  const fake = fakeSupabase({ rpc: async () => ({ data: null, error: { code: "PGRST202", message: "absente" } }) });
  fake.table("product_searches").push({ id: rows[0]!.search_id, user_id: ALICE });
  fake.table("product_matches").push(...rows.map((r) => ({ ...r, created_at: "2026-12-30T10:00:00+00:00" }) as unknown as Row));
  vi.mocked(findOwnMatch).mockResolvedValue({ id: kept.id, imageUrl: kept.image_url, merchantUrl: kept.merchant_url, merchantName: kept.merchant_name });
  const db = readFails
    ? {
        ...fake.db,
        from: (name: string) => {
          const query = fake.db.from(name);
          return name === "product_searches" ? { select: () => { throw new Error("base coupée"); } } : query;
        },
      }
    : fake.db;
  app = Fastify();
  app.decorate("supabaseAdmin", db as unknown as FastifyInstance["supabaseAdmin"]);
  app.decorateRequest("user", null);
  app.decorate("requireAuth", async (request: FastifyRequest, _reply: FastifyReply) => {
    request.user = { id: ALICE, email: null };
  });
  await app.register(rateLimitPlugin);
  await app.register(wishlistRoutes);
  await app.ready();
  // Exactement ce que l'app envoie pour la carte gardée.
  const reply = await app.inject({
    method: "POST",
    url: "/api/wishlist",
    payload: { title: kept.product_name, imageUrl: kept.image_url, priceMin: null, currency: "EUR", merchantName: kept.merchant_name, merchantUrl: kept.merchant_url, productMatchId: kept.id },
  });
  return { reply, wishes: fake.table("wishlist_items") };
}

describe("POST /api/wishlist", () => {
  const listing = row(1, "Exemplor 128000", LIST);
  const real = row(3, "Exemplor Nuage 36 128000 opale", REAL, { price_min: "12000.00", currency: "€  ", merchant_name: "Vendeur Exemple" });

  it("permis : la vraie page est gardée, entière (photo, nom, prix, boutique et lien ensemble)", async () => {
    const { reply, wishes } = await keep([listing, real], listing);
    expect(reply.statusCode).toBe(200);
    expect(reply.json()).toMatchObject({ title: real.product_name, imageUrl: real.image_url, merchantUrl: REAL, merchantName: "Vendeur Exemple", priceMin: 12000, currency: "€", productMatchId: real.id });
    expect(wishes).toHaveLength(1);
  });

  it("refusé : sans vraie page de la même pièce, la carte est gardée telle quelle, comme avant", async () => {
    const { reply } = await keep([listing, row(2, "Exemplor Nuage 128001", REAL)], listing);
    expect(reply.json()).toMatchObject({ title: listing.product_name, merchantUrl: LIST, productMatchId: listing.id });
  });

  it("refusé : une vraie page gardée n'est jamais remplacée, même par une autre du même numéro", async () => {
    const { reply } = await keep([row(1, "Exemplor 128000 neuve", "https://boutique.example/p/1"), real], real);
    expect(reply.json()).toMatchObject({ title: real.product_name, merchantUrl: REAL, productMatchId: real.id });
  });

  it("une lecture impossible ne fait jamais échouer « Garder »", async () => {
    const { reply } = await keep([listing, real], listing, true);
    expect(reply.statusCode).toBe(200);
    expect(reply.json()).toMatchObject({ merchantUrl: LIST, productMatchId: listing.id });
  });
});
