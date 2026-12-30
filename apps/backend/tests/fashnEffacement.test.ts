import sharp from "sharp";
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it, vi } from "vitest";
import { erasureMessage, jobsOf, listedUntil } from "../scripts/lib/fashn-effacement.js";
import { rememberProviderJob } from "../src/lib/tryon/providerJobs.js";
import { FakeProvider } from "../src/lib/tryon/providers/fake.js";
import { TryonProviderError, type TryonRunInput } from "../src/lib/tryon/provider.js";
import { DRESS, OTHER, USER, database, form, tryonBench } from "./essayageApp.js";
import { fakeSupabase, type FakeDbOptions } from "./fakeSupabase.js";

// Garder le numéro de chaque essai chez FASHN pour pouvoir demander son effacement (avis de l'avocat, 30 décembre 2026 ;
// migration 0073). Le numéro que donne FASHN : tests/essayageFournisseurs.test.ts.
let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

/** Un fournisseur qui donne un numéro, puis réussit ou échoue. */
class Numbered extends FakeProvider {
  constructor(private readonly job: string, private readonly broken = false) {
    super();
  }
  override async run(input: TryonRunInput) {
    input.onAccepted?.(this.job);
    if (this.broken) throw new TryonProviderError("timeout", undefined, 1);
    return super.run(input);
  }
}
const photo = () => sharp({ create: { width: 700, height: 900, channels: 3, background: "#888888" } }).jpeg().toBuffer();
const tryIt = async () => app!.inject({ method: "POST", url: "/api/tryon", ...form({ itemId: DRESS, attestSelf: "true" }, { name: "photo", type: "image/jpeg", bytes: await photo() }) });

describe("le numéro de l'essai", () => {
  it("gardé dès que le fournisseur accepte, que l'essai réussisse ou non ; jamais une image", async () => {
    const fake = database();
    app = await tryonBench(fake, { photoProvider: new Numbered("essai-1") });
    expect((await tryIt()).statusCode).toBe(200);
    await app.close();
    app = await tryonBench(fake, { photoProvider: new Numbered("essai-2", true) });
    expect((await tryIt()).statusCode).toBeGreaterThanOrEqual(400);
    expect(fake.table("tryon_provider_jobs").map(({ job, provider, user_id }) => ({ job, provider, user_id }))).toEqual([
      { job: "essai-1", provider: "fake", user_id: USER },
      { job: "essai-2", provider: "fake", user_id: USER },
    ]);
    expect(Object.keys(fake.table("tryon_provider_jobs")[0]!).sort()).toEqual(expect.arrayContaining(["job", "provider", "user_id"]));
    expect(JSON.stringify(fake.table("tryon_provider_jobs"))).not.toContain("base64");
  });

  it("accord retiré : le numéro n'est plus relié au membre, et reste à demander ; celui d'un autre ne bouge pas", async () => {
    const fake = database();
    fake.table("tryon_provider_jobs").push({ job: "a", provider: "fashn", user_id: USER }, { job: "b", provider: "fashn", user_id: OTHER });
    app = await tryonBench(fake);
    expect((await app.inject({ method: "DELETE", url: "/api/tryon/consent" })).statusCode).toBe(200);
    expect(fake.table("tryon_provider_jobs").map((row) => [row.job, row.user_id])).toEqual([["a", null], ["b", OTHER]]);
  });

  it("sans la migration 0073, ou base en panne : l'essai continue ; la panne se voit au journal, sans le numéro", async () => {
    const noted = async (options: FakeDbOptions) => {
      const log = { error: vi.fn() };
      const db = fakeSupabase(options).db as unknown as FastifyInstance["supabaseAdmin"];
      await expect(rememberProviderJob(db, log, "fashn", USER, "secret-1")).resolves.toBeUndefined();
      return log.error.mock.calls;
    };
    expect(await noted({ missing: ["tryon_provider_jobs"] })).toEqual([]);
    const failed = await noted({ failWrite: () => ({ code: "57014", message: "trop lent" }) });
    expect(failed).toHaveLength(1);
    expect(JSON.stringify(failed)).not.toContain("secret-1");
  });
});

describe("la liste à envoyer (scripts/fashn-effacement.ts)", () => {
  it("les mois terminés, à l'heure de Paris", () => {
    expect(listedUntil(new Date("2027-01-02T10:00:00Z"))).toBe("2026-12-31T23:00:00.000Z");
    // Déjà le 1er août à Paris, encore juillet ailleurs.
    expect(listedUntil(new Date("2027-07-31T22:30:00Z"))).toBe("2027-07-31T22:00:00.000Z");
  });

  it("relit son propre fichier ; un autre fichier n'efface rien", () => {
    expect(jobsOf("abc-1\nabc_2\r\n\nabc-1\n")).toEqual(["abc-1", "abc_2"]);
    expect(() => jobsOf("\n \n")).toThrow("vide");
    expect(() => jobsOf("abc-1\nBonjour à tous\n")).toThrow("ligne 2");
  });

  it("le message ne dit ni l'app, ni qui écrit, ni aucun membre", () => {
    expect(erasureMessage(1)).toContain("1 prediction ID in");
    expect(erasureMessage(312)).toContain("312 prediction IDs in");
    expect(erasureMessage(312)).not.toMatch(/spotto|@|http/i);
  });
});
