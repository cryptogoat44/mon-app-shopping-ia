import { lookup } from "node:dns/promises";
import { describe, expect, it } from "vitest";
import { PublicImageError, openPublicUrl } from "../src/lib/publicImage.js";

// La garde de tests/setup/noShopVisits.ts : sans elle, un essai dépend de ce qu'une vraie boutique répond ce jour-là.
describe("aucun test n'ouvre la page d'une vraie boutique", () => {
  it("refusé : la résolution du nom d'une boutique, avant tout envoi", async () => {
    await expect(lookup("www.zalando.fr", { all: true })).rejects.toThrow("Visite refusée pendant les tests (www.zalando.fr)");
  });

  it("refusé : lire une page ; pour le serveur, c'est une boutique injoignable", async () => {
    await expect(openPublicUrl("https://www.zalando.fr/2", {}, AbortSignal.timeout(5_000))).rejects.toBeInstanceOf(PublicImageError);
  });

  it("permis : la machine elle-même", async () => {
    expect((await lookup("localhost", { all: true })).length).toBeGreaterThan(0);
  });
});
