import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

// Le coupe-circuit du script d'Instagram (INSTAGRAM_CONTROLS_ENABLED=false chez Render) doit arriver jusqu'au lecteur :
// lookupVideoLink ne gardait que `tiktok` et `instagram`, le serveur coupait sans effet sur l'iPhone (vu le 26 décembre
// 2026). Appel au serveur simulé (`fetch` remplacé : jamais un vrai appel).
vi.hoisted(() => {
  process.env.EXPO_PUBLIC_API_URL = "https://api.exemple.test";
});
vi.mock("../src/lib/supabase", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { access_token: "jeton-factice" } } }) } } }));
vi.mock("../src/lib/analytics", () => ({ track: vi.fn(), setAnalyticsConsent: vi.fn() }));
vi.mock("expo-file-system", () => ({ File: class {} }));

import { lookupVideoLink } from "../src/lib/api";

const REEL = "https://www.instagram.com/reel/C8abcDEF123/";
/** Ce que l'app retient des lecteurs quand le serveur répond `players`. */
async function playersFor(players: unknown) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ link: null, linkIssue: null, players, memoryAvailable: true, products: [] }), { status: 200, headers: { "Content-Type": "application/json" } }))
  );
  return (await lookupVideoLink(REEL)).players;
}

afterEach(() => vi.unstubAllGlobals());

describe("lookupVideoLink garde le coupe-circuit du serveur `instagramControls`", () => {
  it("coupé par le serveur : `false` arrive jusqu'au lecteur", async () => {
    expect(await playersFor({ tiktok: true, instagram: true, instagramControls: false })).toEqual({ tiktok: true, instagram: true, instagramControls: false });
    const gate = readFileSync(join(__dirname, "..", "src", "components", "official-gate.tsx"), "utf8");
    expect(gate).toContain("controlsAllowed={lookup?.players.instagramControls !== false}");
  });

  it("absent (serveur plus ancien, ou réglage par défaut), ou toute autre valeur : rien n'est coupé, le champ n'existe pas", async () => {
    expect(await playersFor({ tiktok: true, instagram: true })).toStrictEqual({ tiktok: true, instagram: true });
    for (const value of [true, null, 0, "false"]) expect(await playersFor({ tiktok: true, instagram: true, instagramControls: value }), String(value)).toStrictEqual({ tiktok: true, instagram: true });
    // Interrupteurs illisibles : les lecteurs restent coupés, comme avant.
    expect(await playersFor(null)).toStrictEqual({ tiktok: false, instagram: false });
  });
});
