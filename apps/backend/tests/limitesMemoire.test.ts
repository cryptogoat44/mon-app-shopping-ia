import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { rateLimitEntries, registerHit } from "../src/plugins/rateLimit.js";

// Ménage avant le build 16 (serveur-6), SANS base ni réseau : les compteurs
// des limites restent en mémoire jusqu'au redémarrage. Au-delà de 5 000, ceux
// dont la fenêtre est passée sont retirés, une fois par minute au plus : ils
// étaient déjà traités comme absents, aucune limite ne change.

const SHORT = { max: 3, windowMs: 1_000 };
const LONG = { max: 2, windowMs: 60 * 60_000 };

beforeEach(() => vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-29T10:00:00Z") }));
afterEach(() => void vi.useRealTimers());

const later = (ms: number) => vi.setSystemTime(Date.now() + ms);
const fill = (prefix: string, count: number) => {
  for (let i = 0; i < count; i += 1) registerHit(`${prefix}:${i}`, SHORT);
};

describe("les compteurs des limites ne grossissent plus sans fin", () => {
  it("au-delà de 5 000 : les compteurs échus partent, une fois par minute au plus ; ceux en cours restent et refusent toujours", () => {
    registerHit("en-cours", LONG);
    registerHit("en-cours", LONG);
    fill("a", 4_998);
    expect(rateLimitEntries()).toBe(4_999);

    // Sous le seuil : rien n'est retiré, même échu.
    later(2_000);
    registerHit("b", SHORT);
    expect(rateLimitEntries()).toBe(5_000);

    // Au seuil : les 4 998 échus partent.
    registerHit("c", SHORT);
    expect(rateLimitEntries()).toBe(3);
    expect(registerHit("en-cours", LONG)).toEqual({ allowed: false, retryAfterMs: LONG.windowMs - 2_000 });
    expect(registerHit("b", SHORT).allowed).toBe(true);
    expect(registerHit("b", SHORT).allowed).toBe(true);
    expect(registerHit("b", SHORT).allowed).toBe(false);

    // Moins d'une minute après : pas de nouveau tri (le coût reste borné).
    fill("d", 6_000);
    later(2_000);
    registerHit("e", SHORT);
    expect(rateLimitEntries()).toBe(6_004);

    // Une minute après : le tri suivant.
    later(60_000);
    registerHit("f", SHORT);
    expect(rateLimitEntries()).toBe(2);
    expect(registerHit("en-cours", LONG).allowed).toBe(false);
  });

  it("un compteur échu repart à zéro, comme avant", () => {
    for (let i = 0; i < SHORT.max; i += 1) expect(registerHit("g", SHORT).allowed).toBe(true);
    expect(registerHit("g", SHORT).allowed).toBe(false);
    later(SHORT.windowMs);
    expect(registerHit("g", SHORT).allowed).toBe(true);
  });
});
