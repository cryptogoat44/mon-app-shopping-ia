import { afterEach, describe, expect, it, vi } from "vitest";
import { pastedKey } from "../src/lib/keyValue.js";

// Panne du 1er janvier 2027 : la clé de SerpApi collée dans Render, bonne quand on la vérifie dans un navigateur (qui
// retire les espaces), refusée à chaque recherche. Aucune vraie clé ici.
const CLE = "0123456789abcdef".repeat(4);

describe("une clé collée à la main", () => {
  it("perd ce qui a été pris avec elle, et rien d'autre", () => {
    for (const collee of [CLE, `${CLE}\n`, `\r\n${CLE}\r\n`, ` ${CLE} `, `\t${CLE}`, `"${CLE}"`, `'${CLE}'\n`, `« ${CLE} »`, `\u00A0${CLE}\u200B`, `\uFEFF${CLE}`, `${CLE.slice(0, 32)}\n${CLE.slice(32)}`])
      expect(pastedKey(collee)).toBe(CLE);
    expect(pastedKey("cle_avec-tirets.et=signes")).toBe("cle_avec-tirets.et=signes");
    expect(pastedKey(" \n")).toBe("");
  });
});

describe("SERPAPI_KEY au démarrage du serveur", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("part vers SerpApi sans son retour à la ligne", async () => {
    vi.stubEnv("SERPAPI_KEY", `${CLE}\n`);
    vi.resetModules();
    const { env } = await import("../src/env.js");
    expect(env.SERPAPI_KEY).toBe(CLE);
    expect(new URLSearchParams({ api_key: env.SERPAPI_KEY }).toString()).toBe(`api_key=${CLE}`);
  });
});
