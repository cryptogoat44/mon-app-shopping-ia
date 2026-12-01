import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

// Retours du build 4, lot 7B : les deux interrupteurs de la précision par
// écrit avec l'IA, lus de bout en bout (variables → src/env.ts →
// lib/aiSwitches.ts). Seule la valeur exacte "true" allume chacun ; il faut
// les DEUX et la clé. Le fichier .env n'est pas lu ici. Variables factices.
vi.mock("dotenv/config", () => ({}));

const SWITCHES = ["NAMED_PIECE_AI_ENABLED", "ANTHROPIC_PHOTO_ENABLED", "ANTHROPIC_API_KEY"] as const;
const REQUIRED = { SUPABASE_URL: "https://exemple.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "faux", SERPAPI_KEY: "faux" };
const saved: Record<string, string | undefined> = {};

async function load(vars: Partial<Record<(typeof SWITCHES)[number], string>>) {
  for (const name of SWITCHES) delete process.env[name];
  Object.assign(process.env, REQUIRED, vars);
  vi.resetModules();
  return import("../src/lib/aiSwitches.js");
}

let exit: MockInstance<typeof process.exit>;

beforeEach(() => {
  for (const name of [...SWITCHES, ...Object.keys(REQUIRED)]) saved[name] = process.env[name];
  exit = vi.spyOn(process, "exit").mockImplementation((() => {
    throw new Error("process.exit appelé");
  }) as never);
});

afterEach(() => {
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  exit.mockRestore();
  vi.resetModules();
});

describe("précision par écrit avec l'IA : deux interrupteurs, éteints par défaut", () => {
  it("refusé : absents, « 1 », « TRUE », un seul des deux, ou sans clé", async () => {
    expect((await load({})).namedPieceAiEnabled()).toBe(false);
    expect((await load({ NAMED_PIECE_AI_ENABLED: "1", ANTHROPIC_PHOTO_ENABLED: "true", ANTHROPIC_API_KEY: "faux" })).namedPieceAiEnabled()).toBe(false);
    expect((await load({ NAMED_PIECE_AI_ENABLED: "TRUE", ANTHROPIC_PHOTO_ENABLED: "true", ANTHROPIC_API_KEY: "faux" })).namedPieceAiEnabled()).toBe(false);
    expect((await load({ NAMED_PIECE_AI_ENABLED: "true", ANTHROPIC_API_KEY: "faux" })).namedPieceAiEnabled()).toBe(false);
    expect((await load({ ANTHROPIC_PHOTO_ENABLED: "true", ANTHROPIC_API_KEY: "faux" })).namedPieceAiEnabled()).toBe(false);
    expect((await load({ NAMED_PIECE_AI_ENABLED: "true", ANTHROPIC_PHOTO_ENABLED: "true" })).namedPieceAiEnabled()).toBe(false);
    expect(exit).not.toHaveBeenCalled();
  });

  it("permis : les deux à « true » exact, avec la clé", async () => {
    expect((await load({ NAMED_PIECE_AI_ENABLED: "true", ANTHROPIC_PHOTO_ENABLED: "true", ANTHROPIC_API_KEY: "faux" })).namedPieceAiEnabled()).toBe(true);
  });
});
