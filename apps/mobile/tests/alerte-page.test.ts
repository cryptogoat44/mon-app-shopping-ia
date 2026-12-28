import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("../src/lib/api", () => ({}));
vi.mock("../src/lib/analytics", () => ({ track: vi.fn(), isAnalyticsActive: () => false }));

import type { WishAlertState } from "@monapp/shared-types";
import { en } from "../src/i18n/en";
import { fr } from "../src/i18n/fr";
import { alertLineRequest, alertLineState } from "../src/lib/keep-alert";
import { firstPrice, priceAt, priceIndex, rulerPrices, shareBelow } from "../src/lib/price-ruler";

// Retour du fondateur sur le build 15 (point 10 : « on voit pas directement la possibilité de fixer un prix […] proposer de
// manière plus claire les alertes de prix ou de restock » ; croquis validé le 28 décembre 2026 : « c'est très bien, après je
// veux pas que ce soit une contrainte non plus pour l'utilisateur, il doit pouvoir l'ignorer »).

const read = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");
const card = read("components/price-alert-card.tsx");
const ruler = read("components/price-ruler.tsx");
const result = read("app/(app)/spot/result.tsx");
const wish = read("app/(app)/envie.tsx");

const state = (extra: Partial<WishAlertState> = {}) => ({ priceDrop: false, restock: false, soldOut: false, targetPrice: null, ...extra });

describe("la règle : l'alerte se propose, elle ne s'impose jamais", () => {
  it("la ligne ne s'ouvre jamais d'elle-même : fermée à l'arrivée, et aucun écran ne peut la demander ouverte", () => {
    expect(card).toContain("const [open, setOpen] = useState(false);");
    // Deux façons de changer cet état : la toucher, ou un choix enregistré (elle se replie).
    expect(card.match(/setOpen\([^)]*\)/g)).toEqual(["setOpen(!open)", "setOpen(false)"]);
    expect(card).not.toMatch(/startsOpen|useEffect/);
    for (const screen of [result, wish]) expect(screen).not.toMatch(/startsOpen/);
  });

  it("ouverte, sa première ligne la referme d'un toucher, sans rien enregistrer", () => {
    expect(card).toMatch(/<Pressable onPress=\{toggle\}[^>]*accessibilityState=\{\{ expanded: true \}\}[^>]*testID="carte-alerte-fermer"/);
    const toggle = card.slice(card.indexOf("function toggle()"), card.indexOf("async function choose("));
    expect(toggle).not.toContain("onChoose");
    expect(fr.alertCard.closeHint).toBe("Referme sans rien changer.");
  });

  it("une alerte allumée se refuse d'ici : « Ne plus me prévenir », ou « Arrêter » pour un retour en stock", () => {
    expect(card).toMatch(/state\.kind === "price" \? <Button variant="tertiary" quiet label=\{t\.alertCard\.stop\} onPress=\{\(\) => choose\("none"\)\}/);
    expect(card).toContain('run: () => void choose("none"), testID: "carte-alerte-arreter"');
    expect(alertLineRequest("none", state({ priceDrop: true, restock: true }), { enabled: true })).toEqual({ priceDrop: false, restock: false });
    // Refuser n'allume jamais l'interrupteur général.
    expect(alertLineRequest("none", state(), { enabled: false })).not.toHaveProperty("enableAlerts");
  });

  it("un échec se dit sur la ligne et ne change rien ; un seul envoi à la fois", () => {
    expect(card).toMatch(/if \(busy\) return;\s*setBusy\(true\);/);
    expect(card).toContain("if (failed === null) setOpen(false);");
  });
});

describe("les prix de la réglette", () => {
  it("du plus bas (la moitié) au prix de la boutique, en montants ronds ; jamais plus de 72 traits", () => {
    const prices = rulerPrices(119);
    expect(prices[0]).toBe(60);
    expect(prices.at(-1)).toBe(119);
    expect(prices).toHaveLength(60);
    expect(rulerPrices(89.9).slice(-2)).toEqual([89, 89.9]);
    for (const price of [0.5, 3, 9.99, 45, 119, 375, 1250, 4800, 26000, 180000]) {
      const all = rulerPrices(price);
      expect(all.length, String(price)).toBeLessThanOrEqual(72);
      expect(all.at(-1), String(price)).toBe(price);
      expect(all.every((one, index) => one > 0 && (index === 0 || one > all[index - 1]!)), String(price)).toBe(true);
    }
  });

  it("le seuil déjà enregistré y a toujours sa place, même entre deux traits ou plus bas ; au-dessus du prix, il n'y est pas", () => {
    expect(rulerPrices(119, 84.5)).toContain(84.5);
    expect(rulerPrices(119, 20)[0]).toBe(20);
    expect(rulerPrices(119, 150)).not.toContain(150);
    expect(rulerPrices(119, 119)).toEqual(rulerPrices(119));
  });

  it("le prix proposé : 10 % de moins ; ou le seuil enregistré", () => {
    expect(firstPrice(rulerPrices(119), 119)).toBe(107);
    expect(firstPrice(rulerPrices(119, 84.5), 119, 84.5)).toBe(84.5);
    expect(firstPrice(rulerPrices(0.5), 0.5)).toBe(0.5);
  });

  it("le pourcentage écrit, jamais 0 % pour un prix plus bas", () => {
    expect(shareBelow(107, 119)).toBe(10);
    expect(shareBelow(118.9, 119)).toBe(1);
  });

  it("la place sous le doigt : le trait le plus proche, jamais hors des prix (élan et rebond)", () => {
    const prices = rulerPrices(119);
    expect(priceAt(prices, -4)).toBe(0);
    expect(priceAt(prices, 3.4)).toBe(3);
    expect(priceAt(prices, 400)).toBe(prices.length - 1);
    expect(priceIndex(prices, 119)).toBe(prices.length - 1);
    expect(priceIndex(prices, 500)).toBe(prices.length - 1);
    expect(priceIndex(prices, 107)).toBe(prices.indexOf(107));
  });

  it("la réglette suit le doigt sans se battre avec lui, et se règle avec VoiceOver", () => {
    // Une place redonnée à chaque trait retiendrait le glissé : elle est posée une fois.
    expect(ruler).toContain("contentOffset={{ x: measured.start * GAP, y: 0 }}");
    expect(ruler).toContain("setMeasured((was) => ({ width, start: was?.start ?? index }));");
    expect(ruler).toContain('accessibilityRole="adjustable"');
    expect(ruler).toContain('accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}');
  });
});

describe("ce que dit la ligne, et ce qu'elle enregistre", () => {
  it("en stock, elle parle du prix ; épuisée, de son retour", () => {
    expect(alertLineState(null, 119, false)).toEqual({ kind: "off" });
    expect(alertLineState(state({ priceDrop: true, targetPrice: 100 }), 119, false)).toEqual({ kind: "price", below: 100 });
    // « Garder » allume l'alerte au prix de la boutique : « si le prix baisse », sans montant.
    expect(alertLineState(state({ priceDrop: true, targetPrice: 119 }), 119, false)).toEqual({ kind: "price", below: null });
    expect(alertLineState(state({ priceDrop: true, targetPrice: 100 }), 119, true)).toEqual({ kind: "off" });
    expect(alertLineState(state({ restock: true }), 119, true)).toEqual({ kind: "restock" });
    expect(alertLineState(state({ restock: true }), 119, false)).toEqual({ kind: "off" });
  });

  it("un choix ne touche pas à l'autre alerte de la pièce ; la première allume aussi l'interrupteur général", () => {
    expect(alertLineRequest({ below: 100 }, state({ restock: true }), { enabled: true })).toEqual({ priceDrop: true, restock: true, targetPrice: 100 });
    expect(alertLineRequest("restock", state({ priceDrop: true, targetPrice: 100 }), { enabled: true })).toEqual({ priceDrop: true, restock: true });
    expect(alertLineRequest({ below: 100 }, null, { enabled: false })).toEqual({ priceDrop: true, restock: false, targetPrice: 100, enableAlerts: true });
  });

  it("sur les résultats : la pièce pas encore gardée l'est au passage, une seule fois ; retirée à l'instant, elle revient", () => {
    const set = result.slice(result.indexOf("async function setAlertFromPage("), result.indexOf("/** « Régler l'alerte », sous la grande carte"));
    expect(set).toContain("(await keepsInFlight.current.get(target.id))");
    expect(set).toContain('removals.cancel("wish", removed)');
    expect(set).toContain('(await keepPiece(target, "save", choice))?.alert === "on" ? null : t.wishAlerts.saveError');
    // Une ligne par pièce : le prix choisi pour l'une ne passe jamais à la suivante.
    expect(result).toMatch(/<PriceAlertCard\s+key=\{piece\.id\}/);
    // Rien sans prix, ni pour une pièce que les alertes ne suivent pas (autre pays, déjà achetée, alertes absentes).
    expect(result).toContain("if (target.priceFrom === null || !keepAlertAllowed(alerts, target, { country: keepAlertCountry, bought: bought.has(target.id) })) return null;");
  });

  it("sur la fiche d'une envie : la même ligne, et la cloche garde sa feuille", () => {
    expect(wish).toContain("state={alertLineState(alertState, alertState.lastPrice, alertState.stock === \"sold_out\")}");
    expect(wish).toContain("onChoose={(choice) => setAlertFromPage(item.id, choice)}");
    expect(wish).toContain("<WishAlertSheet");
  });
});

describe("textes FR / EN", () => {
  const values = (section: object) => Object.values(section).map((value) => (typeof value === "function" ? (value as (...args: never[]) => string)(...(["10", "119 €"] as never[])) : value));

  it("les mêmes clés ; « vous » ; une espace insécable devant « % »", () => {
    expect(Object.keys(en.alertCard)).toEqual(Object.keys(fr.alertCard));
    for (const text of values(fr.alertCard)) expect(text).not.toMatch(/\b(tu|toi|ton|ta|tes)\b| %/i);
    expect(fr.alertCard.title).toBe("Fixez votre prix, on vous prévient");
    expect(fr.alertCard.priceCta("107 €")).toBe("Me prévenir sous 107 €");
  });
});
