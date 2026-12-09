import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SEARCH_CHRONO_STEPS, type ProductSearch, type SearchChronoReply } from "@monapp/shared-types";

// Build 9, lot « chrono dans les statistiques » : le chronomètre du serveur
// (la ligne « Chrono recherche » de son journal), rendu dans la réponse du
// lancement puis dans celle qui apporte les boutiques, part chez PostHog en
// UN événement par recherche (search_chrono), avec le catalogue fermé : des
// durées arrondies et bornées, des issues de listes fermées, jamais
// l'identifiant de la recherche ni un mot. Envoi réel jusqu'au corps PostHog
// (analytics.ts, envoi simulé), `fetch` du serveur simulé, horloge simulée :
// jamais un vrai appel réseau.
vi.hoisted(() => {
  process.env.EXPO_PUBLIC_API_URL = "https://api.exemple.test";
});
vi.mock("../src/lib/supabase", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { access_token: "jeton-factice" } } }) } } }));
vi.mock("../src/lib/image-file", () => ({ imageFileFromUri: vi.fn() }));

import { runSearch } from "../src/lib/api";
import { __setAnalyticsTestHooks, setAnalyticsUser } from "../src/lib/analytics";
import { ANALYTICS_EVENTS } from "../src/lib/analytics-events";
import { SHOPS_TIMEOUT_MS, forgetShopsRequests } from "../src/lib/spot-shops";
import { __setWaitClock } from "../src/lib/wait-clock";

const ID = "recherche-4242";
const WORDS = "veste en daim";

const NO_STEPS = Object.fromEntries(SEARCH_CHRONO_STEPS.map((step) => [step, null])) as Record<(typeof SEARCH_CHRONO_STEPS)[number], null>;
/** Réponse du lancement, boutiques ensuite : les étapes faites jusque-là. */
const LAUNCH_CHRONO: SearchChronoReply = { ...NO_STEPS, lensFrom: "call", lens: "found", shopsMode: null, shops: "pending", prepareMs: 180, gapMs: 2_049, authMs: 35, photoMs: 1_250, lensMs: 4_349, saveMs: 120, launchMs: 6_480 };
/** Réponse qui apporte les boutiques : la ligne entière. */
const FULL_CHRONO: SearchChronoReply = { ...LAUNCH_CHRONO, launchMs: 6_484, shopsMode: "app", shops: "shown", appRequestMs: 151, shopsStartMs: 260, aiMs: 1_820, shoppingMs: 2_390, shopsSaveMs: 90, shopsMs: 4_400, shopsReadyMs: 4_660 };

/** Ce que PostHog reçoit des étapes du lancement : arrondies à 100 ms, en minuscules ; null : absente. */
const LAUNCH_SENT = { lens_from: "call", lens: "found", shops: "pending", prepare_ms: 200, gap_ms: 2_000, auth_ms: 0, photo_ms: 1_300, lens_ms: 4_300, save_ms: 100, launch_ms: 6_500 };

const SEARCH: ProductSearch = {
  id: ID,
  sourceUrl: null,
  sourcePlatform: "photo",
  method: "manual_screenshot",
  status: "completed",
  errorMessage: null,
  query: null,
  createdAt: "2026-12-09T10:00:00.000Z",
  matches: [],
  complement: { status: null, suggestText: false, textStatus: null, pending: true },
  chrono: LAUNCH_CHRONO,
};
const SHOPS: ProductSearch = { ...SEARCH, complement: { status: "shown", query: "Exemplor veste", suggestText: false, textStatus: null }, chrono: FULL_CHRONO };

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const fetchMock = vi.fn<typeof fetch>();
const bodies: string[] = [];

/** Les événements search_chrono partis chez PostHog : leurs propriétés, sans celles que tout événement porte. */
function chronoEvents(): Record<string, unknown>[] {
  return bodies
    .map((body) => JSON.parse(body) as { event: string; properties: Record<string, unknown> })
    .filter((payload) => payload.event === "search_chrono")
    .map(({ properties: { environment: _environment, platform: _platform, $geoip_disable: _geoip, $process_person_profile: _profile, ...rest } }) => rest);
}

beforeEach(() => {
  bodies.length = 0;
  __setWaitClock(() => 1_000);
  __setAnalyticsTestHooks({ apiKey: "phc_test", platform: "ios", sender: (_url, body) => void bodies.push(body) });
  setAnalyticsUser("u-1", true);
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  fetchMock.mockReset();
  forgetShopsRequests();
  setAnalyticsUser(null, false);
  __setWaitClock(null);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("search_chrono : le catalogue fermé", () => {
  it("quatre issues de listes fermées, puis chaque étape du serveur sous son nom en minuscules, en règle « durée »", () => {
    const rules = ANALYTICS_EVENTS.search_chrono as Record<string, { kind: string; values?: readonly string[] }>;
    const steps = ["prepare_ms", "gap_ms", "auth_ms", "photo_ms", "checks_ms", "image_ms", "lock_ms", "framing_ms", "cache_ms", "upload_ms", "reserve_ms", "lens_ms", "discard_ms", "save_ms", "breaker_ms", "launch_ms", "app_request_ms", "shops_start_ms", "join_wait_ms", "ai_ms", "shopping_ms", "shops_save_ms", "shops_ms", "shops_ready_ms"];
    expect(Object.keys(rules)).toEqual(["lens_from", "lens", "shops_mode", "shops", ...steps]);
    expect(steps).toHaveLength(SEARCH_CHRONO_STEPS.length);
    for (const step of steps) expect(rules[step]!.kind, step).toBe("duration");
    expect(rules.lens_from!.values).toEqual(["call", "cache"]);
    expect(rules.shops_mode!.values).toEqual(["launch", "app", "early"]);
    expect(rules.shops!.values).toEqual(expect.arrayContaining(["shown", "none", "save_failed", "pending"]));
  });
});

describe("search_chrono : UN envoi par recherche", () => {
  it("boutiques ensuite : rien tant qu'elles n'ont pas répondu, puis la ligne entière de leur réponse, une seule fois ; jamais l'identifiant ni un mot", async () => {
    let answerShops: (response: Response) => void = () => {};
    fetchMock.mockImplementationOnce(async () => json(SEARCH)).mockImplementationOnce(() => new Promise<Response>((resolve) => (answerShops = resolve)));
    await runSearch(ID, { crop: null, imageUri: null, words: WORDS });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(chronoEvents()).toEqual([]);
    answerShops(json(SHOPS));
    await vi.waitFor(() => expect(chronoEvents()).toHaveLength(1));
    expect(chronoEvents()[0]).toEqual({
      ...LAUNCH_SENT,
      shops_mode: "app",
      shops: "shown",
      launch_ms: 6_500,
      app_request_ms: 200,
      shops_start_ms: 300,
      ai_ms: 1_800,
      shopping_ms: 2_400,
      shops_save_ms: 100,
      shops_ms: 4_400,
      shops_ready_ms: 4_700,
    });
    const sent = bodies.filter((body) => body.includes("search_chrono")).join("\n");
    for (const forbidden of [ID, "4242", "veste", "Exemplor", "api.exemple.test"]) expect(sent).not.toContain(forbidden);
    // L'écran retrouve la même demande des boutiques : aucun second envoi.
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(chronoEvents()).toHaveLength(1);
  });

  it("boutiques jamais arrivées (l'app cesse de les attendre) : un envoi quand même, avec les durées du lancement", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    fetchMock.mockImplementationOnce(async () => json(SEARCH)).mockImplementationOnce(
      (_url, init) => new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("Délai dépassé", "AbortError"))))
    );
    await runSearch(ID, { crop: null, imageUri: null });
    await vi.advanceTimersByTimeAsync(SHOPS_TIMEOUT_MS - 1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(chronoEvents()).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(chronoEvents()).toEqual([LAUNCH_SENT]);
  });

  it("boutiques refusées, en panne ou rendues sans chronomètre : les durées du lancement, une fois", async () => {
    for (const shopsResponse of [() => json({ error: "internal_error", message: "x" }, 500), () => json({ ...SHOPS, chrono: undefined })]) {
      bodies.length = 0;
      forgetShopsRequests();
      fetchMock.mockReset();
      fetchMock.mockImplementationOnce(async () => json(SEARCH)).mockImplementationOnce(async () => shopsResponse());
      await runSearch(ID, { crop: null, imageUri: null });
      await vi.waitFor(() => expect(chronoEvents()).toHaveLength(1));
      expect(chronoEvents()).toEqual([LAUNCH_SENT]);
    }
  });

  it("aucune boutique attendue (tout dans le lancement) : tout de suite, une fois ; serveur d'avant, sans chronomètre : rien", async () => {
    const whole: ProductSearch = { ...SHOPS, chrono: { ...FULL_CHRONO, shopsMode: "launch", appRequestMs: null, shopsStartMs: null, shopsReadyMs: null } };
    fetchMock.mockImplementationOnce(async () => json(whole));
    await runSearch(ID, { crop: null, imageUri: null });
    expect(chronoEvents()).toEqual([expect.objectContaining({ shops_mode: "launch", shops: "shown", launch_ms: 6_500, shops_ms: 4_400 })]);
    expect(chronoEvents()[0]).not.toHaveProperty("app_request_ms");

    bodies.length = 0;
    fetchMock.mockImplementationOnce(async () => json({ ...SHOPS, chrono: undefined }));
    await runSearch(ID, { crop: null, imageUri: null });
    expect(chronoEvents()).toEqual([]);
    expect(bodies.some((body) => body.includes('"spot_completed"'))).toBe(true);
  });
});
