import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { earlyComplementWanted, hasEarlyJob, joinEarlyJob, resetEarlyJobs, startEarlyJob, waitForEarlyJobs, type EarlyOutcome } from "../src/lib/earlyComplement.js";
import { EDITABLE_VARIABLES } from "../scripts/lib/render-guard.js";

// Boutiques lancées tôt (build 9, lot « vitesse de la recherche »,
// EARLY_COMPLEMENT_ENABLED) : la logique sans réseau — la décision, le
// registre en mémoire que la demande de l'app rejoint, et l'interrupteur
// (« true » exact seulement, jamais un arrêt du serveur). Le branchement sur la
// vraie route, sur une fausse base : boutiquesEnsuiteRoute.test.ts.
vi.mock("dotenv/config", () => ({}));

const ALICE = "11111111-1111-4111-8111-111111111111";
const BOB = "22222222-2222-4222-8222-222222222222";
const DONE: EarlyOutcome = { kind: "done", reply: { status: "shown", query: "requête", suggestText: false, textStatus: null }, matches: [], fresh: true };

afterEach(async () => {
  await waitForEarlyJobs();
  resetEarlyJobs();
});

describe("démarrer tôt ?", () => {
  it("permis : interrupteur allumé, boutiques attendues, réponse partie ; refusé dans tous les autres cas", () => {
    const all = [true, false].flatMap((enabled) => [true, false].flatMap((shopsPending) => [true, false].map((replySent) => ({ enabled, shopsPending, replySent }))));
    expect(all.filter(earlyComplementWanted)).toEqual([{ enabled: true, shopsPending: true, replySent: true }]);
  });
});

describe("registre des étapes lancées tôt", () => {
  it("la première demande jointe reçoit l'issue (first) ; les suivantes aussi, sans first", async () => {
    startEarlyJob("s1", ALICE, async () => DONE);
    expect(hasEarlyJob("s1", ALICE)).toBe(true);
    expect(await joinEarlyJob("s1", ALICE, 1_000)).toEqual({ outcome: DONE, first: true });
    expect(await joinEarlyJob("s1", ALICE, 1_000)).toEqual({ outcome: DONE, first: false });
  });

  it("refusé : un autre compte, ou une recherche sans étape lancée tôt → null (la demande fait comme avant)", async () => {
    startEarlyJob("s1", ALICE, async () => DONE);
    expect(hasEarlyJob("s1", BOB)).toBe(false);
    expect(await joinEarlyJob("s1", BOB, 1_000)).toBeNull();
    expect(await joinEarlyJob("inconnue", ALICE, 1_000)).toBeNull();
  });

  it("une seule étape par recherche : un second départ est ignoré", async () => {
    const run = vi.fn(async () => DONE);
    startEarlyJob("s1", ALICE, run);
    startEarlyJob("s1", ALICE, run);
    await waitForEarlyJobs();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("pas finie à temps : « late » (l'étape continue) ; une erreur vaut « pas faite » (null), jamais first", async () => {
    let finish: (outcome: EarlyOutcome) => void = () => {};
    startEarlyJob("lente", ALICE, () => new Promise<EarlyOutcome>((resolve) => (finish = resolve)));
    expect(await joinEarlyJob("lente", ALICE, 10)).toBe("late");
    finish(DONE);
    expect(await joinEarlyJob("lente", ALICE, 1_000)).toEqual({ outcome: DONE, first: true });

    startEarlyJob("cassée", ALICE, async () => {
      throw new Error("panne");
    });
    expect(await joinEarlyJob("cassée", ALICE, 1_000)).toEqual({ outcome: null, first: false });
  });

  it("l'issue est oubliée après le délai de garde", async () => {
    vi.useFakeTimers();
    try {
      startEarlyJob("s1", ALICE, async () => DONE, 1_000);
      await vi.advanceTimersByTimeAsync(0);
      expect(hasEarlyJob("s1", ALICE)).toBe(true);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(hasEarlyJob("s1", ALICE)).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("interrupteur EARLY_COMPLEMENT_ENABLED", () => {
  const REQUIRED = { SUPABASE_URL: "https://exemple.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "faux", SERPAPI_KEY: "faux" };
  const saved: Record<string, string | undefined> = {};
  let exit: MockInstance<typeof process.exit> | null = null;

  async function load(value: string | undefined) {
    for (const name of ["EARLY_COMPLEMENT_ENABLED", ...Object.keys(REQUIRED)]) saved[name] ??= process.env[name];
    delete process.env.EARLY_COMPLEMENT_ENABLED;
    Object.assign(process.env, REQUIRED, value === undefined ? {} : { EARLY_COMPLEMENT_ENABLED: value });
    vi.resetModules();
    return import("../src/lib/aiSwitches.js");
  }

  afterEach(() => {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    exit?.mockRestore();
    vi.resetModules();
  });

  it("« true » exact : allumé ; absent ou toute autre valeur : éteint, sans jamais arrêter le serveur", async () => {
    exit = vi.spyOn(process, "exit").mockImplementation((() => {
      throw new Error("process.exit appelé");
    }) as never);
    expect((await load("true")).earlyComplementEnabled()).toBe(true);
    expect((await load(undefined)).earlyComplementEnabled()).toBe(false);
    for (const value of ["false", "TRUE", "1", " true", "true ", "yes", ""]) expect((await load(value)).earlyComplementEnabled(), JSON.stringify(value)).toBe(false);
    expect(exit).not.toHaveBeenCalled();
  });

  it("hors de la liste des réglages modifiables par les scripts ; expliqué dans .env.example et SETUP.md", () => {
    for (const service of Object.values(EDITABLE_VARIABLES)) expect(Object.keys(service)).not.toContain("EARLY_COMPLEMENT_ENABLED");
    expect(readFileSync(join(__dirname, "../.env.example"), "utf8")).toContain("# EARLY_COMPLEMENT_ENABLED=false");
    expect(readFileSync(join(__dirname, "../../../SETUP.md"), "utf8")).toMatch(/\| `EARLY_COMPLEMENT_ENABLED` \| non \(`false`\) \|/);
  });
});
