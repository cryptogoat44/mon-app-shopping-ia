import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { NOTHING_OWNED, readOwnedPieces, shownProposal, type OwnedPieces } from "../src/lib/keptPieces.js";
import { resetResultLinks } from "../src/lib/resultLinks.js";
import { resetWishAlertsProbe } from "../src/lib/wishAlertsSchema.js";
import { fakeSupabase } from "./fakeSupabase.js";

// Retour du fondateur sur le build 16 (1er janvier 2027) : « quand je suis allé dans une recherche et que j'ai fait garder,
// alors sur la case ce n'était pas la pièce que j'ai gardée qui était présentée avec la petite cloche ». Avec plusieurs
// pièces gardées dans une même recherche, la case montrait la mieux classée. Fausse base en mémoire, pièces fictives.

const ALICE = "a0000000-0000-4000-8000-000000000001";
const match = (rank: number) => `d0000000-0000-4000-8000-00000000000${rank}`;
const wish = (rank: number) => `e0000000-0000-4000-8000-00000000000${rank}`;
const rows = [1, 2, 3, 4].map((rank) => ({ id: match(rank), merchant_url: `https://boutique-exemple.test/p/veste-${rank}` }));
const owned = (touched: Record<number, number>, more: Partial<OwnedPieces> = {}): OwnedPieces => ({
  ...NOTHING_OWNED,
  kept: new Set(Object.keys(touched).map((rank) => match(Number(rank)))),
  touchedAt: new Map(Object.entries(touched).map(([rank, at]) => [match(Number(rank)), at])),
  ...more,
});

let app: FastifyInstance | null = null;
beforeEach(() => resetResultLinks());
afterEach(async () => {
  await app?.close();
  app = null;
  resetWishAlertsProbe();
});

describe("la case de « Récemment spottées » montre la dernière pièce gardée", () => {
  it("plusieurs gardées : la dernière, même moins bien classée", () => {
    expect(shownProposal(rows, owned({ 1: 100, 3: 300, 2: 200 }))?.id).toBe(match(3));
  });
  it("une ancienne avec alerte ne passe plus devant celle qu'on vient de garder", () => {
    expect(shownProposal(rows, owned({ 1: 100, 4: 200 }, { alerted: new Set([match(1)]) }))?.id).toBe(match(4));
  });
  it("sans date (serveur ou base plus anciens), la mieux classée des gardées ; rien de gardé : une achetée, sinon la première", () => {
    expect(shownProposal(rows, owned({ 2: 0, 3: 0 }))?.id).toBe(match(2));
    expect(shownProposal(rows, { ...NOTHING_OWNED, bought: new Set([match(4)]) })?.id).toBe(match(4));
    expect(shownProposal(rows, NOTHING_OWNED)?.id).toBe(match(1));
  });

  it("lu dans la base : la date de l'Envie, ou celle de son alerte si elle est plus récente", async () => {
    const fake = fakeSupabase({ rpc: async (fn) => (fn === "wish_alerts_version" ? { data: 3, error: null } : { data: null, error: { code: "PGRST202", message: "absente" } }) });
    const at = (minute: number) => `2027-01-01T10:0${minute}:00.000Z`;
    for (const [rank, minute] of [[1, 1], [2, 2], [3, 3]] as const) fake.table("wishlist_items").push({ id: wish(rank), user_id: ALICE, title: "Veste", product_match_id: match(rank), created_at: at(minute) });
    // L'alerte de la première est réglée après coup : c'est le dernier geste.
    fake.table("wish_watches").push({ wishlist_item_id: wish(1), user_id: ALICE, notify_price_drop: false, notify_restock: true, notify_sold_out: false, created_at: at(5) });
    // Une cloche éteinte ne compte pas.
    fake.table("wish_watches").push({ wishlist_item_id: wish(2), user_id: ALICE, notify_price_drop: false, notify_restock: false, notify_sold_out: false, created_at: at(9) });
    resetWishAlertsProbe();
    app = Fastify();
    app.decorate("supabaseAdmin", fake.db as unknown as FastifyInstance["supabaseAdmin"]);
    const mine = await readOwnedPieces(app, ALICE);
    expect([...mine.alerted]).toEqual([match(1)]);
    expect(shownProposal(rows, mine)?.id).toBe(match(1));
    fake.table("wish_watches").length = 0;
    expect(shownProposal(rows, await readOwnedPieces(app, ALICE))?.id).toBe(match(3));
  });

  it("une date vide dans une ligne ne fait jamais perdre les mentions des autres", async () => {
    const fake = fakeSupabase({ rpc: async () => ({ data: null, error: { code: "PGRST202", message: "absente" } }) });
    fake.table("wishlist_items").push({ id: wish(1), user_id: ALICE, title: "Veste", product_match_id: match(1), created_at: null });
    fake.table("wishlist_items").push({ id: wish(2), user_id: ALICE, title: "Veste", product_match_id: match(2), created_at: "2027-01-01T10:00:00.000Z" });
    resetWishAlertsProbe();
    app = Fastify();
    app.decorate("supabaseAdmin", fake.db as unknown as FastifyInstance["supabaseAdmin"]);
    const mine = await readOwnedPieces(app, ALICE);
    expect([...mine.kept].sort()).toEqual([match(1), match(2)]);
    expect(shownProposal(rows, mine)?.id).toBe(match(2));
  });
});
