import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("../src/lib/api", () => ({}));
vi.mock("../src/lib/analytics", () => ({ track: vi.fn(), isAnalyticsActive: () => false }));

import type { WishAlertState } from "@monapp/shared-types";
import { alertChoiceTurnsOn, alertLineRequest, alertLineState } from "../src/lib/keep-alert";
import { KEEP_ALERT_REST_MS, KEEP_ALERT_SAVED_MS, keepAlertPops, keepAlertReady } from "../src/lib/keep-alert-pop";

// Essai du build 16 (1er janvier 2027 : « on doit descendre pour voir l'alerte, ce serait bien qu'elle pope directement là où on est
// […] et on ne peut mettre « retour en stock » »). Et du 28 décembre : « je veux pas que ce soit une contrainte non plus ».
const read = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");
const result = read("app/(app)/spot/result.tsx");
const pop = read("components/keep-alert-pop.tsx");
const switches = read("components/alert-switches.tsx");
const state = (more: Partial<WishAlertState>) => ({ priceDrop: false, restock: false, targetPrice: null, ...more }) as WishAlertState;

describe("la carte de l'alerte, juste après « Garder »", () => {
  const piece = { real: true, alertTrackable: true, priceFrom: 119, currency: "EUR" };
  const here = { country: "fr", bought: false };

  it("elle paraît seulement là où une alerte a un sens, jamais sous la cabine d'essayage", () => {
    expect(keepAlertPops({ available: true }, piece, here, false)).toBe(true);
    expect(keepAlertPops({ available: true }, piece, here, true)).toBe(false);
    expect(keepAlertPops({ available: false }, piece, here, false)).toBe(false);
    expect(keepAlertPops({ available: true }, piece, { ...here, bought: true }, false)).toBe(false);
    expect(keepAlertPops({ available: true }, { ...piece, alertTrackable: false }, here, false)).toBe(false);
    expect(keepAlertReady(null)).toBe(false);
    expect(keepAlertReady({ wishId: null, alert: "none" })).toBe(false);
    expect(keepAlertReady({ wishId: "w", alert: "on" })).toBe(true);
  });

  it("on peut l'ignorer : elle s'en va seule, d'une croix ou d'un glissé", () => {
    expect(KEEP_ALERT_REST_MS).toBe(8000);
    expect(KEEP_ALERT_SAVED_MS).toBeLessThan(KEEP_ALERT_REST_MS);
    expect(pop).toContain('testID="alerte-apres-garder"');
    expect(pop).toContain('testID="alerte-apres-garder-fermer"');
    expect(pop).toContain("PanResponder.create(");
  });

  it("la page ne descend plus toute seule quand elle paraît", () => {
    expect(result).toContain("<KeepAlertPop");
    expect(result.indexOf("<KeepAlertPop")).toBeLessThan(result.indexOf("{alertsPushOffer.sheet}"));
  });
});

describe("« Baisse de prix » et « Retour en stock », chacune de son côté", () => {
  it("les deux interrupteurs, avec leurs noms", () => {
    for (const id of ["alerte-prix", "alerte-retour", "alerte-prix-valider"]) expect(switches, id).toContain(`"${id}"`);
    expect(switches).toContain("testID={`${testID}-regler`}");
  });

  it("le retour en stock d'une pièce en stock se demande, seul ou avec la baisse, sans toucher à l'autre", () => {
    expect(alertLineRequest("restock", state({}), { enabled: true })).toEqual({ priceDrop: false, restock: true });
    expect(alertLineRequest("price", state({ restock: true }), { enabled: true })).toEqual({ priceDrop: true, restock: true });
    expect(alertLineRequest("noRestock", state({ priceDrop: true, restock: true }), { enabled: true })).toEqual({ priceDrop: true, restock: false });
    expect(alertLineRequest("noPrice", state({ priceDrop: true, restock: true }), { enabled: true })).toEqual({ priceDrop: false, restock: true });
    expect(alertLineState(state({ priceDrop: true, restock: true }), 119, false)).toEqual({ kind: "price", below: null, restock: true });
  });

  it("couper une alerte n'allume jamais l'interrupteur général ; en allumer une, si", () => {
    for (const choice of ["noRestock", "noPrice", "none"] as const) {
      expect(alertChoiceTurnsOn(choice), choice).toBe(false);
      expect(alertLineRequest(choice, state({ priceDrop: true, restock: true }), { enabled: false }), choice).not.toHaveProperty("enableAlerts");
    }
    for (const choice of ["restock", "price", { below: 90 }] as const) {
      expect(alertChoiceTurnsOn(choice)).toBe(true);
      expect(alertLineRequest(choice, state({}), { enabled: false })).toMatchObject({ enableAlerts: true });
    }
  });
});

describe("« Mes Envies » s'ouvre toujours en haut", () => {
  it("depuis un autre onglet, ou par « Voir mes Envies » ; au retour d'une pièce, la place est gardée", () => {
    const profile = read("app/(app)/(tabs)/profile/index.tsx");
    expect(profile).toContain("useTopFromAnotherTab(() => wishlistList.current)");
    expect(profile).toContain("scrollTargetToTop(wishlistList.current, false)");
  });
});
