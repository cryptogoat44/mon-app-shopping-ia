import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Lot « mesure du parcours » : les gestes du parcours ajoutés aux statistiques
// — la capture choisie au plan B (vidéo privée, supprimée ou refusée), le
// guide de la première recherche (montré, passé, terminé) — et les deux
// enregistrements de l'écran Résultat, déjà comptés (rien à combler).
// api.ts importe le client Supabase réel : remplacé ici, `fetch` simulé.
const { track } = vi.hoisted(() => {
  process.env.EXPO_PUBLIC_API_URL = "https://api.exemple.test";
  return { track: vi.fn() };
});
vi.mock("../src/lib/supabase", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { access_token: "jeton-factice" } } }) } } }));
vi.mock("../src/lib/analytics", () => ({ track, setAnalyticsConsent: vi.fn() }));
vi.mock("../src/lib/image-file", () => ({ imageFileFromUri: vi.fn() }));

import { addVaultItemFromMatch, addWishlistItem } from "../src/lib/api";
import { ANALYTICS_EVENTS, sanitizeProps } from "../src/lib/analytics-events";
import { trackFirstRunGuide } from "../src/lib/first-run-guide";
import { LINK_AI_FAILURES } from "../src/lib/video-link-failures";

const SRC = join(__dirname, "../src");
/** Code sans ses commentaires. */
const code = (path: string) =>
  readFileSync(join(SRC, path), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

beforeEach(() => track.mockReset());

describe("plan B de l'analyse d'un lien : build 9, retiré avec l'analyse (le catalogue garde ses valeurs pour les apps installées)", () => {
  it("refusé : le module et l'écran de l'analyse d'un lien n'existent plus, l'écran « vidéo partagée » ne compte plus ce plan B", async () => {
    const { existsSync } = await import("node:fs");
    for (const path of ["lib/video-link-analysis.ts", "components/video-link-analysis.tsx"]) expect(existsSync(join(SRC, path)), path).toBe(false);
    expect(code("app/(app)/spot/lecteur.tsx")).not.toMatch(/plan_b_screenshot_chosen|planBChoice|LinkFailureView/);
  });

  it("permis : le catalogue garde plan_b_screenshot_chosen et video_link_ai_result, fermés (la plateforme et la cause, rien d'autre)", () => {
    expect(Object.keys(ANALYTICS_EVENTS)).not.toContain("plan_b_shown");
    expect(ANALYTICS_EVENTS.video_link_ai_result.reason).toEqual({ kind: "enum", values: LINK_AI_FAILURES });
    expect(sanitizeProps("plan_b_screenshot_chosen", { link_platform: "instagram", cause: "refused", url: "https://www.instagram.com/reel/x/", query: "veste" })).toEqual({
      link_platform: "instagram",
      cause: "refused",
    });
    expect(sanitizeProps("plan_b_screenshot_chosen", { link_platform: "youtube", cause: "private" })).toEqual({});
  });
});

describe("guide de la première recherche : montré, passé, terminé", () => {
  it("l'action, et l'étape (1 à 3) où la personne passe ou termine", () => {
    trackFirstRunGuide("shown");
    trackFirstRunGuide("skipped", 1);
    trackFirstRunGuide("finished", 2);
    expect(track.mock.calls).toEqual([
      ["first_search_guide", { action: "shown" }],
      ["first_search_guide", { action: "skipped", step: 2 }],
      ["first_search_guide", { action: "finished", step: 3 }],
    ]);
  });

  it("catalogue fermé : un choix et un nombre", () => {
    expect(sanitizeProps("first_search_guide", { action: "skipped", step: 1, text: "Entourez la pièce" })).toEqual({ action: "skipped", step: 1 });
    expect(sanitizeProps("first_search_guide", { action: "closed", step: "deux" })).toEqual({});
  });

  it("au bon moment : montré une fois (marque rangée, écran encore là), puis « Compris », compté une seule fois", () => {
    const hook = code("lib/use-first-run-guide.ts");
    const claimed = hook.slice(hook.indexOf("claimFirstRunGuide(AsyncStorage).then("));
    expect(claimed.indexOf("if (!mounted.current) return;")).toBeLessThan(claimed.indexOf('if (claimed) trackFirstRunGuide("shown");'));
    expect(hook.match(/trackFirstRunGuide\(/g)).toHaveLength(1);
    // Croquis 36 (16 décembre 2026) : les trois étapes se lisent d'un coup ; « Compris » termine le guide (la dernière
    // étape, envoyée 3), une seule fois même touché deux fois pendant le fondu.
    const guide = code("components/first-run-guide.tsx");
    expect(guide).toContain('if (closing.current) return;\n    closing.current = true;\n    trackFirstRunGuide("finished", FIRST_RUN_GUIDE_STEPS - 1);');
    expect(guide.match(/trackFirstRunGuide\(/g)).toHaveLength(1);
  });
});

describe("enregistrer depuis l'écran Résultat : les deux gestes sont déjà comptés", () => {
  const fetchMock = vi.fn<typeof fetch>();
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });

  beforeEach(() => vi.stubGlobal("fetch", fetchMock));
  afterEach(() => {
    fetchMock.mockReset();
    vi.unstubAllGlobals();
  });

  it("« Garder » : wishlist_item_added ; « Je l'ai achetée » : vault_item_added (rien si la pièce y était déjà)", async () => {
    fetchMock.mockResolvedValueOnce(json({ id: "w-1" }));
    await addWishlistItem({ title: "Veste", imageUrl: "https://boutique.test/v.jpg", reference: null, priceMin: 50, currency: "EUR", merchantName: "Boutique", merchantUrl: "https://boutique.test/v", productMatchId: "m-1" });
    // La catégorie est celle que le serveur a choisie (30 décembre 2026 : l'app n'en envoie plus).
    fetchMock.mockResolvedValueOnce(json({ id: "v-1", category: "clothing" }));
    await addVaultItemFromMatch({ title: "Veste", imageUrl: "https://boutique.test/v.jpg", productMatchId: "m-1" });
    fetchMock.mockResolvedValueOnce(json({ id: "v-1", alreadyInVault: true }));
    await addVaultItemFromMatch({ title: "Veste", imageUrl: "https://boutique.test/v.jpg", productMatchId: "m-1" });
    expect(track.mock.calls).toEqual([
      ["wishlist_item_added", { context: "result" }],
      ["vault_item_added", { source: "spotter", category: "clothing" }],
    ]);
  });

  it("les boutons de l'écran passent par ces deux appels", () => {
    const screen = code("app/(app)/spot/result.tsx");
    // Fin du morceau : la fonction qui suit keepPiece (openCategory n'existe plus).
    const keepEnd = screen.indexOf("function startKeep(");
    expect(keepEnd).toBeGreaterThan(-1);
    expect(screen.slice(screen.indexOf("async function handleKeep()"), keepEnd)).toContain("await addToWishlist(piece);");
    expect(screen.slice(screen.indexOf("async function handleBought("), screen.indexOf("function reportActions("))).toContain("await addVaultItemFromMatch(");
    expect(code("api/client.ts")).toContain("await addWishlistItem({");
  });
});
