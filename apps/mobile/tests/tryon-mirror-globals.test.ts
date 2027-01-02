import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { guardGlobals } from "../src/lib/tryon-mirror-globals";

// Le moteur du miroir remplace ou ajoute des objets communs à toute l'app (lib/tryon-mirror-globals.ts) : ce que le reste
// utilise revient, ce qui a été ajouté s'en va avec le miroir.

/** Ce que fait `registerGlobals`, relu dans ses sources. */
function register(scope: Record<string, unknown>) {
  scope.URL = "URL de LiveKit";
  scope.URLSearchParams = "URLSearchParams de LiveKit";
  scope.MediaStream = "MediaStream";
  scope.crypto ??= {};
  (scope.crypto as { randomUUID?: () => string }).randomUUID ??= () => "au hasard";
}

describe("ce que l'app retrouve", () => {
  it("URL et URLSearchParams reviennent tout de suite, tels qu'Expo les a posés (lus à la demande)", () => {
    let read = 0;
    const scope: Record<string, unknown> = { URLSearchParams: "d'avant", navigator: {} };
    Object.defineProperty(scope, "URL", {
      configurable: true,
      enumerable: true,
      get: () => ((read += 1), "URL d'Expo"),
      set: (value) => Object.defineProperty(scope, "URL", { configurable: true, enumerable: true, writable: true, value }),
    });
    const guard = guardGlobals(scope);
    register(scope);
    expect(scope.URL).toBe("URL de LiveKit");
    guard.settle();
    expect(read).toBe(0);
    expect(scope.URL).toBe("URL d'Expo");
    expect(scope.URLSearchParams).toBe("d'avant");
  });

  it("crypto : là le temps du miroir, absent ensuite (la connexion au compte s'y tromperait), remis à la réouverture", () => {
    const scope: Record<string, unknown> = { navigator: { product: "ReactNative" } };
    const guard = guardGlobals(scope);
    register(scope);
    guard.settle();
    const { crypto } = scope;
    expect(crypto).toBeDefined();
    guard.putAway();
    expect("crypto" in scope).toBe(false);
    expect(scope.MediaStream).toBe("MediaStream");
    guard.putAway();
    guard.takeOut();
    expect(scope.crypto).toBe(crypto);
  });

  it("un vrai crypto n'est jamais retiré", () => {
    const crypto = { getRandomValues: () => {} };
    const scope: Record<string, unknown> = { crypto, navigator: {} };
    const guard = guardGlobals(scope);
    register(scope);
    guard.settle();
    guard.putAway();
    expect(scope.crypto).toBe(crypto);
  });
});

it("le moteur : la garde avant toute lecture de LiveKit, ses journaux éteints, les objets rendus avant Decart", () => {
  const engine = readFileSync(join(__dirname, "../src/lib/tryon-live-engine.ts"), "utf8");
  const order = ["globals = guardGlobals()", 'await import("@livekit/react-native")', 'setLogLevel("silent")', "livekit.registerGlobals(", "globals.settle()", 'import("@decartai/sdk")'].map((step) => engine.lastIndexOf(step));
  expect(order.every((at) => at > 0)).toBe(true);
  expect([...order].sort((a, b) => a - b)).toEqual(order);
});
