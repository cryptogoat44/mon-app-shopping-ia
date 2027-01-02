import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { bellAngle, clapperShift, curve, waterTilt } from "../src/lib/gesture-curves";
import { dropShown, noteDropShown, priceColumns } from "../src/lib/price-roll";
import { holdSea, settleSea } from "../src/lib/waiting-sea";
import { bellSwing, keepFill } from "../src/theme/motion";

// Les six animations validées par le fondateur le 26 décembre 2026 (« je valide toutes les animations ») : l'attente, la photo qui
// s'ouvre (tests/photo-qui-s-ouvre.test.ts), le reflet du bouton, « Garder », la cloche et le prix qui baisse.

const read = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");
const icons = read("components/living-icons.tsx");
const price = read("components/rolling-price.tsx");
const sea = read("components/waiting-sea.tsx");
const skeleton = read("components/results-skeleton.tsx");
const result = read("app/(app)/spot/result.tsx");
const envie = read("app/(app)/envie.tsx");
const alerts = read("components/wish-alert-sheet.tsx");
const silk = read("components/silk.tsx");
const button = read("components/button.tsx");
const EAU = join(__dirname, "../assets/marque/eau");

describe("les courbes : tout part de zéro et y revient", () => {
  it("l'eau du signet penche au plus de quelques degrés, d'un bord puis de l'autre, et finit à plat", () => {
    const tilts = curve(keepFill.fill, waterTilt).outputRange;
    expect(tilts[0]).toBeCloseTo(0, 5);
    expect(tilts.at(-1)).toBeCloseTo(0, 5);
    expect(Math.max(...tilts)).toBeGreaterThan(2);
    expect(Math.min(...tilts)).toBeLessThan(-1);
    expect(Math.max(...tilts.map(Math.abs))).toBeLessThanOrEqual(keepFill.tilt);
  });

  it("la cloche balance de moins en moins, son battant un peu en retard ; immobiles à la fin, sans saut", () => {
    for (const value of [bellAngle, clapperShift]) {
      expect(value(0)).toBeCloseTo(0, 5);
      expect(value(bellSwing.swing)).toBeCloseTo(0, 5);
    }
    const strongest = (from: number, to: number) => Math.max(...Array.from({ length: 50 }, (_, i) => Math.abs(bellAngle(from + ((to - from) * i) / 49))));
    expect(strongest(0, 400)).toBeGreaterThan(strongest(400, 800));
    expect(strongest(400, 800)).toBeGreaterThan(strongest(800, 1400));
    expect(strongest(0, bellSwing.swing)).toBeLessThanOrEqual(bellSwing.angle);
  });

  it("une suite de points de 0 à 1, dans l'ordre", () => {
    const { inputRange, outputRange } = curve(300, (ms) => ms);
    expect(inputRange[0]).toBe(0);
    expect(inputRange.at(-1)).toBe(1);
    expect([...inputRange].sort((a, b) => a - b)).toEqual(inputRange);
    expect(outputRange).toHaveLength(inputRange.length);
  });
});

describe("« Garder » et la cloche (components/living-icons.tsx)", () => {
  it("sur le fil de l'affichage ; rien ne joue sous « Réduire les animations », ni pour une pièce déjà gardée à l'ouverture", () => {
    expect(icons).toContain('const useNativeDriver = Platform.OS !== "web";');
    // 1er janvier 2027 (essai du build 16) : le signet et le cœur d'une publication, la même icône qui se remplit (FillingIcon).
    expect(icons).toContain("useState({ on, run: 0 })");
    expect(icons).toContain("on && !reduceMotionNow() ? now.run + 1 : 0");
    expect(icons).toContain("run: reduceMotionNow() ? 0 : now.run + 1");
    expect(icons).not.toMatch(/Haptics|setInterval|requestAnimationFrame/);
  });

  it("avant et après, l'icône de toujours : pleine et bronze une fois gardée", () => {
    expect(icons).toContain("if (now.run === 0) return <Icon size={size} tint={on ? paint.signeMot : tint} strokeWidth={strokeWidth} filled={on} />;");
    expect(icons).toContain("<BellIcon size={size} tint={on ? color.signeMot : tint} strokeWidth={strokeWidth} filled={on} slashed={slashed} />");
  });

  it("les mêmes sur les résultats et sur une publication du Fil", () => {
    expect(result).toContain("<KeepIcon kept={kept.has(piece.id)}");
    expect(read("components/post-card.tsx")).toContain("<KeepIcon ");
  });

  it("la cloche sonne quand on la voit : allumée derrière la feuille, elle attend que la feuille soit descendue", () => {
    expect(alerts).toContain("const { on, ring } = useBellInSight(bellOn(state), covered);");
    expect(alerts).toContain("setTimeout(() => setShown(");
    expect(alerts).toContain("bellSwing.wait");
    expect(bellSwing.wait).toBeGreaterThanOrEqual(200);
    expect(envie).toContain("covered={alertSheet || purchase.question !== null}");
  });
});

describe("le prix qui baisse (lib/price-roll.ts, components/rolling-price.tsx)", () => {
  const steps = (from: string, to: string) => priceColumns(from, to)?.columns.map((column) => column.steps.join(""));

  it("chaque chiffre descend du prix gardé au nouveau, à sa place", () => {
    expect(priceColumns("129\u00a0€", "109\u00a0€")?.lead).toBe("");
    expect(steps("129\u00a0€", "109\u00a0€")).toEqual(["1", "210", "9", "\u00a0", "€"]);
  });

  it("un chiffre de moins : le premier s'efface", () => {
    expect(priceColumns("109\u00a0€", "89\u00a0€")?.lead).toBe("1");
    expect(steps("109\u00a0€", "89\u00a0€")).toEqual(["098", "9", "\u00a0", "€"]);
    expect(priceColumns("1\u202f290\u00a0€", "990\u00a0€")?.lead).toBe("1\u202f");
  });

  it("écrits autrement (centimes d'un seul côté, prix plus long, même prix) : le nouveau prix, simplement", () => {
    expect(priceColumns("129\u00a0€", "119,90\u00a0€")).toBeNull();
    expect(priceColumns("129,90\u00a0€", "119\u00a0€")).toBeNull();
    expect(priceColumns("89\u00a0€", "109\u00a0€")).toBeNull();
    expect(priceColumns("89\u00a0€", "89\u00a0€")).toBeNull();
    expect(priceColumns("129\u00a0€", "109\u00a0£")).toBeNull();
  });

  it("une fois par baisse, tant que l'app reste ouverte ; écrit tout de suite sous « Réduire les animations »", () => {
    expect(dropShown("envie:89")).toBe(false);
    noteDropShown("envie:89");
    expect(dropShown("envie:89")).toBe(true);
    expect(dropShown("envie:79")).toBe(false);
    expect(price).toContain("reduceMotionNow() || dropShown(id) ? null : priceColumns(from, price.text)");
  });

  it("VoiceOver lit la ligne entière, jamais les chiffres qui passent ; le prix affiché est toujours le vrai", () => {
    expect(envie).toMatch(/<View style=\{styles\.priceRow\} accessible accessibilityLabel=/);
    expect(price).toContain("return roll ? <Columns ");
    expect(price).toContain(": <Price {...price} />;");
  });
});

describe("l'attente : les vagues dans la place de l'image (components/waiting-sea.tsx)", () => {
  it("l'image fixe dessous, le film par-dessus ; fixe sur le calque d'entrée des résultats et sous « Réduire les animations »", () => {
    expect(skeleton).toContain("<WaitingSea still={!breathing} />");
    expect(sea).toContain("{still || reduceMotion ? null : <Moving />}");
    expect(read("components/small-water-film.tsx")).toContain('contentFit={place === "attente" ? "cover" : "fill"}');
    expect(sea).toContain('contentFit="cover"');
  });

  it("décoratives : ni VoiceOver, ni le doigt", () => {
    expect(sea).toMatch(/pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" testID="attente-vagues"/);
  });

  it("les fichiers sont là, pour le jour et pour la nuit ; l'ancien sillage gris n'y est plus", () => {
    for (const file of ["attente-jour.mp4", "attente-nuit.mp4", "attente-fixe-jour.webp", "attente-fixe-nuit.webp"]) expect(existsSync(join(EAU, file)), file).toBe(true);
    for (const file of ["sillage-jour.webp", "sillage-nuit.webp"]) expect(existsSync(join(EAU, file)), file).toBe(false);
  });

  it("avant d'ouvrir les résultats, le film se pose sur l'image fixe ; aucun film, un film parti ou en échec : rien n'attend", async () => {
    await expect(settleSea()).resolves.toBeUndefined();
    const settle = vi.fn(() => Promise.resolve());
    const forget = holdSea(settle);
    await settleSea();
    expect(settle).toHaveBeenCalledTimes(1);
    forget();
    await settleSea();
    expect(settle).toHaveBeenCalledTimes(1);
    const forgetFailing = holdSea(() => Promise.reject(new Error("coupé")));
    await expect(settleSea()).resolves.toBeUndefined();
    forgetFailing();
  });

  it("un film qui s'en va n'oublie jamais celui qui l'a remplacé", async () => {
    const forgetFirst = holdSea(() => Promise.resolve());
    const second = vi.fn(() => Promise.resolve());
    const forgetSecond = holdSea(second);
    forgetFirst();
    await settleSea();
    expect(second).toHaveBeenCalledTimes(1);
    forgetSecond();
  });
});

describe("le reflet du bouton « Voir chez… »", () => {
  it("une seule fois, à l'arrivée d'une recherche, une fois le bouton en place ; jamais sur un résultat rouvert", () => {
    expect(result).toContain("glint={arriving ? ARRIVAL_RISE_MS + glint.wait : undefined}");
    expect(button).toContain("glint={glint}");
    expect(silk).toContain("{glint === undefined ? null : <Glint after={glint} />}");
    expect(silk).toContain("if (reduceMotionNow()) return;");
  });

  it("les deux images sont là", () => {
    for (const file of ["reflet-noir.webp", "reflet-ivoire.webp"]) expect(existsSync(join(EAU, file)), file).toBe(true);
  });
});
