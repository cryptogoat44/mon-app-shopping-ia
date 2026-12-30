import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { WishAlertState } from "@monapp/shared-types";
import { describe, expect, it } from "vitest";
import { ApiError } from "../src/lib/api-error";
import { alertAfterFailure, isAlertsUnavailable } from "../src/lib/wish-alerts";

// Ménage d'avant le build 16 (erreurs-6) : une relecture ratée garde ce qui est affiché (règle du build 11). Trois endroits
// l'effaçaient : sur un réseau faible, la ligne d'alerte d'une envie, « Baisse de prix » et les cloches disparaissaient
// comme si les alertes étaient supprimées, et les accords des Réglages devenaient « indisponible ».
const read = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");

const VESTE = "11111111-1111-4111-8111-111111111111";
const SAC = "22222222-2222-4222-8222-222222222222";
const cloche = { wishlistItemId: VESTE, priceDrop: true } as WishAlertState;
const coupure = new Error("fetch failed: The Internet connection appears to be offline.");
const panne = new ApiError(500, { error: "internal_error", message: "x" });
const absentes = new ApiError(404, { error: "alerts_unavailable", message: "x" });

describe("la cloche d'une envie, relecture ratée", () => {
  it("réseau coupé ou panne : la cloche connue reste ; aucune encore : toujours aucune", () => {
    expect(alertAfterFailure(coupure, cloche, VESTE)).toBe(cloche);
    expect(alertAfterFailure(panne, cloche, VESTE)).toBe(cloche);
    expect(alertAfterFailure(coupure, null, VESTE)).toBeNull();
  });

  it("le serveur dit les alertes indisponibles : effacée ; la page d'une autre envie ne garde jamais la cloche de la précédente", () => {
    expect(isAlertsUnavailable(absentes)).toBe(true);
    expect(alertAfterFailure(absentes, cloche, VESTE)).toBeNull();
    expect(alertAfterFailure(coupure, cloche, SAC)).toBeNull();
  });

  it("l'écran de l'envie : vidée seulement si le serveur répond « indisponibles »", () => {
    const envie = read("app/(app)/envie.tsx");
    // Fluidité (30 décembre 2026) : la même lecture et le même échec, écrits pour que le compilateur React sache les lire.
    expect(envie).toContain("return status.available ? await fetchWishAlert(id) : null;");
    expect(envie).toContain("setAlertState(await readAlert(id));");
    expect(envie).toContain("setAlertState((current) => alertAfterFailure(failure, current, id));");
    expect(envie).not.toContain("setAlertState(null);");
  });
});

describe("les cloches de la grille des Envies, relecture ratée", () => {
  it("elles restent ; vidées seulement quand le serveur dit les alertes indisponibles", () => {
    const panel = read("components/wishlist-panel.tsx");
    const load = panel.slice(panel.indexOf("const loadAlerts = useCallback("), panel.indexOf("// Lot « alertes visibles »"));
    expect(load).toContain("(status.available ? fetchWishAlertStates() : new Map<string, WishAlertState>())");
    expect(load).toContain("if (isAlertsUnavailable(e)) setAlertStates(new Map());");
    expect(load).not.toContain(".catch(() => setAlertStates(new Map()))");
  });
});

describe("les accords des Réglages, relecture ratée", () => {
  it("« indisponible » seulement si aucun accord n'est encore connu ; relus à chaque ouverture", () => {
    const settings = read("app/(app)/settings.tsx");
    expect(settings).toContain("const consentsFailed = consentsUnread && consents === null;");
    expect(settings).toContain(".catch(() => setConsentsUnread(true));");
    expect(settings).toContain("if (consentsFailed) return t.settings.consentFailed;");
  });
});
