import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProductSearch } from "@monapp/shared-types";

// Build 9, lot « recherche précise » : le parcours entier, interrupteur de l'app ALLUMÉ pour l'essai (il est éteint
// dans le code) — brouillon d'une capture d'iOS → identifyDraft → runSearch → formulaire envoyé. Le serveur est
// simulé (fetch) : jamais un vrai appel réseau.
const { track } = vi.hoisted(() => {
  process.env.EXPO_PUBLIC_API_URL = "https://api.exemple.test";
  return { track: vi.fn() };
});
vi.mock("../src/lib/supabase", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { access_token: "jeton-factice" } } }) } } }));
vi.mock("../src/lib/analytics", () => ({ track, setAnalyticsConsent: vi.fn(), analyticsAccount: () => "u-1" }));
vi.mock("../src/lib/image-file", () => ({ imageFileFromUri: vi.fn() }));
vi.mock("../src/lib/error-tracking", () => ({ reportUnexpectedError: vi.fn() }));
vi.mock("../src/lib/spot-flags", async (importOriginal) => ({ ...(await importOriginal<typeof import("../src/lib/spot-flags")>()), CAPTURE_CATEGORY_SENT: true }));

import { WHOLE_IMAGE } from "../src/lib/crop-geometry";
import { clearDraft, startDraft, type SpotDraft } from "../src/lib/spot-draft";
import { identifyDraft } from "../src/lib/spot-identify";
import type { VisualCaptureFacts } from "../src/lib/visual-search-link";

const fetchMock = vi.fn<typeof fetch>();
const completed: ProductSearch = { id: "s-1", sourceUrl: null, sourcePlatform: "photo", method: "manual_screenshot", status: "completed", errorMessage: null, query: null, createdAt: "2026-12-08T10:00:00.000Z", matches: [] };
const facts = (words: string[] | null): VisualCaptureFacts => ({ sent: null, original: { width: 420, height: 1280 }, screen: { width: 1260, height: 2736 }, call: 1, calls: 1, words });

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockImplementation(async () => new Response(JSON.stringify(completed), { status: 200, headers: { "Content-Type": "application/json" } }));
});

afterEach(() => {
  fetchMock.mockReset();
  track.mockReset();
  clearDraft();
  vi.unstubAllGlobals();
});

/** Lance le brouillon et rend les parties du formulaire de POST /api/searches/:id/run. */
async function launch(patch: Partial<SpotDraft>): Promise<string[]> {
  const draft = startDraft({ searchId: "s-1", localImageUri: null, crop: WHOLE_IMAGE, ...patch });
  expect(await identifyDraft(draft, new AbortController().signal)).toEqual({ kind: "done", searchId: "s-1" });
  const run = fetchMock.mock.calls.find(([url]) => String(url).includes("/api/searches/s-1/run"));
  expect(run).toBeDefined();
  return [...(run![1]?.body as FormData).entries()].map(([name, value]) => `${name}=${String(value)}`);
}

const launched = () => track.mock.calls.filter(([name]) => name === "spot_launched").at(-1)?.[1];

describe("interrupteur allumé : la catégorie part pour toute l'image d'iOS, jamais les mots", () => {
  it("permis : capture d'iOS entière, mots « bag », « brown leather » → category=bag, rien d'autre des mots", async () => {
    const parts = await launch({ visualCapture: facts(["bag", "brown leather"]) });
    expect(parts).toContain("category=bag");
    expect(parts.join("\n")).not.toMatch(/brown|leather/i);
    expect(launched()).toMatchObject({ category_sent: true });
  });

  it("refusé : la personne a entouré une zone → aucun champ « category »", async () => {
    const parts = await launch({ visualCapture: facts(["bag"]), crop: { x: 0.2, y: 0.3, width: 0.5, height: 0.4 } });
    expect(parts.some((part) => part.startsWith("category="))).toBe(false);
    expect(launched()).toMatchObject({ category_sent: false });
  });

  it("refusé : capture d'iOS entière, mots d'iOS « dress », mais « le sac » écrit dans le champ → aucun champ « category »", async () => {
    const parts = await launch({ visualCapture: facts(["dress"]), words: "le sac" });
    expect(parts.some((part) => part.startsWith("category="))).toBe(false);
    expect(parts.join("\n")).not.toMatch(/dress|robe/i);
    expect(launched()).toMatchObject({ category_sent: false });
  });

  it("refusé : photo choisie ou partagée (aucune capture d'iOS), zone de l'IA, mots de deux pièces → aucun champ « category »", async () => {
    for (const patch of [{}, { visualCapture: facts(["bag"]), zoneByAi: true }, { visualCapture: facts(["dress", "shoe"]) }, { visualCapture: facts(null) }] as Partial<SpotDraft>[]) {
      fetchMock.mockClear();
      const parts = await launch(patch);
      expect(parts.some((part) => part.startsWith("category=")), JSON.stringify(patch)).toBe(false);
    }
  });
});
