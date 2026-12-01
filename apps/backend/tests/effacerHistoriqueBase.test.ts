import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { resetSearchEraseProbe } from "../src/lib/searchErase.js";
import { authHeaders, buildTestApp, createTestUser, deleteTestUser, type TestUser } from "./helpers.js";

// Effacer l'historique (migration 0059) sur la VRAIE base de développement
// (spotto-dev-2, sur le Mac du fondateur, une fois 0059 appliquée) : ce que
// seule une vraie base prouve — les cascades réelles (liens marchands, clics)
// et la fonction serpapi_quota_v2 qui compte encore une recherche effacée.
// Sans la colonne, chaque test est passé (« skip »). Aucun appel payant.
// Les règles, cas par cas, sans base : effacerHistorique.test.ts.

describe("effacer l'historique sur la vraie base", () => {
  let app: FastifyInstance;
  let user: TestUser;
  let has0059 = false;

  beforeAll(async () => {
    app = await buildTestApp();
    user = await createTestUser(app, "effh");
    resetSearchEraseProbe();
    has0059 = !(await app.supabaseAdmin.from("product_searches").select("erased_at").limit(0)).error;
  });
  afterAll(async () => {
    await deleteTestUser(app, user.id);
    await app.close();
  });

  async function seed() {
    const db = app.supabaseAdmin;
    const { data: search } = await db
      .from("product_searches")
      .insert({ user_id: user.id, source_platform: "tiktok", source_url: "https://www.tiktok.com/@a/video/1", method: "manual_screenshot", status: "completed" })
      .select("id")
      .single();
    const ids: string[] = [];
    for (const rank of [1, 2]) {
      const { data: match } = await db
        .from("product_matches")
        .insert({ search_id: search!.id, rank, product_name: `Pièce ${rank}`, image_url: "https://example.com/v.jpg", merchant_url: `https://example.com/v${rank}` })
        .select("id")
        .single();
      await db.from("affiliate_links").insert({ product_match_id: match!.id, network: "direct", affiliate_url: `https://example.com/v${rank}` });
      ids.push(match!.id as string);
    }
    return { searchId: search!.id as string, kept: ids[0]!, dropped: ids[1]! };
  }

  it("permis : la recherche disparaît, la pièce de l'Envie reste avec son lien ; refusé : le compte du mois ne baisse pas", async (context) => {
    if (!has0059) context.skip();
    const db = app.supabaseAdmin;
    const { searchId, kept, dropped } = await seed();
    await db.from("wishlist_items").insert({ user_id: user.id, title: "Pièce 1", image_url: "https://example.com/v.jpg", product_match_id: kept });
    // Lecture seule (p_reserve = false) : la part du jour et du mois du membre.
    const quota = async () => {
      const { data } = await db.rpc("serpapi_quota_v2", {
        p_daily_cap: 1000, p_monthly_cap: 100000, p_user_daily_cap: 1000, p_renewal_day: 1, p_user_id: user.id, p_reserve: false, p_user_monthly_cap: 100000, p_reserve_percent: 0,
      });
      const row = (Array.isArray(data) ? data[0] : data) as { user_day_count: number; user_month_count: number } | null;
      return { day: row?.user_day_count, month: row?.user_month_count };
    };
    const before = JSON.stringify(await quota());
    expect(JSON.parse(before).month).toBeGreaterThan(0);
    const res = await app.inject({ method: "DELETE", url: `/api/searches/${searchId}`, headers: authHeaders(user.token) });
    expect(res.statusCode).toBe(204);
    const { data: row } = await db.from("product_searches").select("erased_at, source_url, status").eq("id", searchId).single();
    expect(row).toMatchObject({ source_url: null, status: "completed" });
    expect(row!.erased_at).not.toBeNull();
    expect((await db.from("product_matches").select("id").eq("id", dropped)).data).toEqual([]);
    expect((await db.from("affiliate_links").select("id").eq("product_match_id", kept)).data).toHaveLength(1);
    expect(JSON.stringify(await quota())).toBe(before);
    const list = await app.inject({ method: "GET", url: "/api/searches?limit=20", headers: authHeaders(user.token) });
    expect((list.json() as { id: string }[]).map((s) => s.id)).not.toContain(searchId);
  });
});
