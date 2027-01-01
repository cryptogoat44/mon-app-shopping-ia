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
    expect(gate).toContain("const driven = lookup?.players.instagramControls !== false;");
    expect(gate).toContain("controlsAllowed={driven}");
  });

  it("absent (serveur plus ancien, ou réglage par défaut), ou toute autre valeur : rien n'est coupé, le champ n'existe pas", async () => {
    expect(await playersFor({ tiktok: true, instagram: true })).toStrictEqual({ tiktok: true, instagram: true });
    for (const value of [true, null, 0, "false"]) expect(await playersFor({ tiktok: true, instagram: true, instagramControls: value }), String(value)).toStrictEqual({ tiktok: true, instagram: true });
    // Interrupteurs illisibles : les lecteurs restent coupés, comme avant.
    expect(await playersFor(null)).toStrictEqual({ tiktok: false, instagram: false });
  });

  // 30 décembre 2026 (demande du fondateur) : plus de bouton « Réessayer », le lien est relu tout seul ; la règle reste :
  // jamais de lecteur ouvert sans connaître les interrupteurs du serveur.
  it("le lien relu tout seul : rien n'est décidé avant la nouvelle réponse, le script coupé le reste", () => {
    const gate = readFileSync(join(__dirname, "..", "src", "components", "official-gate.tsx"), "utf8");
    expect(gate).toContain('if (kind === "lookup" || kind === "shortLink") return setLookup(undefined);');
    expect(gate).toContain('if (stage.kind !== "checking" || lookup === undefined || consent === null || start.pending) return;');
    // Un échec passager ne vaut pas une réponse : `lookup` reste inconnu.
    expect(gate).toContain('if (!absent && (reason === "embed_busy" || error instanceof NoSessionError)) return failed("server_unknown", "lookup");');
  });

  it("script coupé : l'app ne connaît ni l'instant ni la photo affichés dans la carte d'Instagram ; refusé : « 0:00 » ou « 1 » inventés", () => {
    const spot = readFileSync(join(__dirname, "..", "src", "components", "official-spot.tsx"), "utf8");
    expect(spot).toContain("const momentUnknown = stillPhoto || hook.card;");
    // Les trois endroits : la recherche, la trace de « Mes vidéos et photos », la pastille de l'aperçu.
    expect(spot).toContain("const seconds = momentUnknown ? null : momentOfFrame(shot.seconds);");
    expect(spot).toContain("seconds: momentUnknown ? null : shot.seconds, kind:");
    expect(spot).toContain("momentSeconds: momentUnknown ? null : momentOfFrame(tk.currentTime) }}");
    expect(spot).toContain("t.player.photos.attachedPhotos(platformName, hook.card ? null : position)");
    expect(spot).not.toMatch(/stillPhoto \? null : (momentOfFrame|shot\.seconds)/);
  });
});
