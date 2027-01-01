import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("../src/lib/api", () => ({}));
vi.mock("../src/lib/analytics", () => ({ track: vi.fn(), isAnalyticsActive: () => false }));

import type { WishAlertState } from "@monapp/shared-types";
import { en } from "../src/i18n/en";
import { fr } from "../src/i18n/fr";
import { alertLineRequest, alertLineState, keptEarlier } from "../src/lib/keep-alert";
import { firstPrice, priceAt, priceIndex, rulerPrices, shareBelow } from "../src/lib/price-ruler";
import { foldedLineTarget } from "../src/lib/result-scroll";
import { SHEET_TITLE_MAX_SCALE } from "../src/lib/text-fit";
import { readKeptMatchAlerts } from "../src/lib/wish-alerts";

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
    // 1er janvier 2027 (essai du build 16) : « on ne peut mettre « retour en stock » » ; une pièce en stock garde aussi cette alerte, seule ou avec l'autre.
    expect(alertLineState(state({ restock: true }), 119, false)).toEqual({ kind: "restock" });
    expect(alertLineState(state({ priceDrop: true, targetPrice: 100, restock: true }), 119, false)).toEqual({ kind: "price", below: 100, restock: true });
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

// Essai dans le simulateur du 28 décembre 2026, sur 2b10c8c : « j'ai allumé une alerte à 170 € depuis un résultat, puis fermé
// et rouvert l'app. Le même résultat affichait de nouveau « Fixez votre prix, on vous prévient », comme si rien n'était réglé. »
describe("un résultat rouvert montre l'alerte déjà réglée", () => {
  const WISH = "e0000000-0000-4000-8000-000000000001";
  const sent = (extra: object = {}) => ({ wishlistItemId: WISH, trackable: true, bought: false, priceDrop: true, restock: false, soldOut: false, stock: "in_stock", targetPrice: 170, targetCurrency: "EUR", lastPrice: 200, lastCurrency: "EUR", productMatchId: "m1", ...extra });

  it("l'alerte rendue avec la recherche redonne la même ligne : « On vous prévient sous 170 € »", () => {
    const [read] = readKeptMatchAlerts([sent()]);
    expect(read).toMatchObject({ productMatchId: "m1", wishlistItemId: WISH, targetPrice: 170 });
    expect(keptEarlier(read!)).toEqual({ wishId: WISH, alert: "on" });
    expect(alertLineState(read, 200, false)).toEqual({ kind: "price", below: 170 });
  });

  it("gardée sans alerte : son Envie est connue, la ligne se propose ; un retour en stock est une alerte allumée", () => {
    const [none, restock] = readKeptMatchAlerts([sent({ priceDrop: false, targetPrice: null }), sent({ priceDrop: false, restock: true })]);
    expect(keptEarlier(none!)).toEqual({ wishId: WISH, alert: "none" });
    expect(alertLineState(none, 200, false)).toEqual({ kind: "off" });
    expect(keptEarlier(restock!).alert).toBe("on");
  });

  it("ancien serveur, ou réponse illisible : aucune alerte, la ligne se propose comme avant", () => {
    for (const body of [undefined, null, {}, "x"]) expect(readKeptMatchAlerts(body)).toEqual([]);
    expect(readKeptMatchAlerts([null, 3, sent({ productMatchId: undefined }), sent({ wishlistItemId: "pas-un-identifiant" })])).toEqual([]);
  });

  it("su avant de dessiner, et jamais par-dessus ce que la personne vient de changer", () => {
    expect(read("api/client.ts")).toContain("alerts: readKeptMatchAlerts(search.wishlistAlerts)");
    const reading = result.slice(result.indexOf("if (owned && owned !== ownedRead) {"), result.indexOf("const arrivalAnnounced"));
    expect(reading).toMatch(/setKeptWishes\(\(previous\) => new Map\(\[[^\n]*, \.\.\.previous\]\)\);/);
    expect(reading).toMatch(/setKeptAlerts\(\(previous\) => new Map\(\[[^\n]*, \.\.\.previous\]\)\);/);
    expect(reading).not.toContain("useEffect(() => {\n    if (!owned");
  });
});

// Même essai, petit iPhone et texte le plus grand : « Après « Me prévenir », la confirmation se retrouve plus haut, hors de
// l'écran. La liste des collections ne montre qu'environ une ligne à la fois. »
describe("texte le plus grand, petit iPhone", () => {
  it("la ligne repliée sur le choix enregistré revient en vue ; déjà en vue, la page ne bouge pas", () => {
    expect(foldedLineTarget(900, 500)).toBe(488);
    expect(foldedLineTarget(900, 500, 60)).toBe(428);
    expect(foldedLineTarget(300, 500, 60)).toBeNull();
    expect(foldedLineTarget(20, 5, 60)).toBe(0);
    // Seulement après un choix enregistré : ni en la refermant, ni à l'arrivée sur la page.
    expect(card.match(/folding\.current = [^;]+;/g)).toEqual(["folding.current = failed === null && open;", "folding.current = false;"]);
    expect(card).toContain("if (!folded || !folding.current) return;");
    // La même oreille sur la ligne ouverte et repliée : sans elle, le site n'entendait pas le repli d'une première alerte.
    expect(card.match(/onLayout=\{onLineLayout\}/g)).toHaveLength(3);
    expect(result).toContain("onFolded={heroReveal.revealFoldedLine}");
    expect(wish).toContain("onFolded={revealFoldedLine}");
  });

  it("le titre d'une feuille s'arrête de grandir comme le grand titre d'iOS, et la liste des collections prend la place", () => {
    expect(SHEET_TITLE_MAX_SCALE).toBe(1.76);
    const sheet = read("components/add-to-collection-sheet.tsx");
    expect(sheet).toContain("style={largeText ? styles.sheetTall : styles.sheet}");
    expect(sheet).toContain('sheetTall: { maxHeight: "90%" }');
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
