import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { echoBounce, echoGlow } from "../src/lib/gesture-curves";
import { fromPlace, samePlace } from "../src/lib/photo-flight";
import { keepEcho, photoFlight, swap } from "../src/theme/motion";

// Deux idées validées par le fondateur le 26 décembre 2026 : dans les résultats, l'autre proposition monte jusqu'à la grande image ;
// la pièce gardée, l'icône Profil de la barre du bas prend le bronze un instant.

const read = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");
const swapFile = read("components/photo-swap.tsx");
const result = read("app/(app)/spot/result.tsx");
const card = read("components/proposal-card.tsx");
const bar = read("components/result-tab-bar.tsx");
const icons = read("components/living-icons.tsx");

describe("l'autre proposition monte", () => {
  it("les places se comptent depuis la page, sous la rangée collée", () => {
    expect(fromPlace({ x: 20, y: 300, width: 100, height: 125 }, { x: 0, y: 97, width: 390, height: 700 }, 53)).toEqual({ x: 20, y: 150, width: 100, height: 125 });
    expect(samePlace({ x: 16, y: 80, width: 358, height: 300 }, { x: 16, y: 80.6, width: 358, height: 300 })).toBe(true);
    expect(samePlace({ x: 16, y: 80, width: 358, height: 300 }, { x: 16, y: 96, width: 358, height: 300 })).toBe(false);
  });

  it("la carte dit où est sa photo avant de choisir ; sans image prête, sur le site ou sans animations, la page change comme avant", () => {
    expect(card).toContain("lift?.(photoPlace);\n    onSelect();");
    expect(card).toContain("<Pressable onPress={select}");
    expect(swapFile).toContain("if (!tile || !piece.imageUrl || !flightAllowed()) return change(false);");
    expect(swapFile).toContain("if (!photo || !target || !path) return changeNow();");
    expect(result).toContain("void photoSwap.run(next, tile, heroReveal.heroTrip, (still) => showPiece(index, still));");
  });

  it("la page change sous le voile, et la grande image finit toujours visible", () => {
    expect(swapFile).toContain(".start(swapPage);");
    expect(swapFile).toMatch(/mine\.settle = \(\) => \{\s*swapPage\(\);\s*finish\(\);/);
    expect(swapFile).toContain("guard.current = setTimeout(mine.settle, 2 * photoFlight.guard);");
    // Le doigt fait défiler la page pendant qu'elle monte : la copie s'en va, la page est déjà la bonne.
    expect(result).toMatch(/onScrollBeginDrag=\{\(\) => \{[^}]*photoSwap\.drop\(\);/);
    expect(swapFile).toMatch(/const finish = \(\) => \{[\s\S]*?heroShown\.setValue\(1\);/);
    expect(result).toContain("{ opacity: photoSwap.heroShown }");
    expect(swap.out + swap.in).toBeLessThan(photoFlight.fly + 200);
  });

  // Simulateur du fondateur sur 5e8f1b9 (26 décembre 2026) : « deux fois, toucher une proposition n'a rien fait ».
  it("aucun toucher perdu : une autre carte pose la photo en route puis part ; seul un second toucher sur la même est ignoré", () => {
    const run = swapFile.slice(swapFile.indexOf("async function run("), swapFile.indexOf("/** À poser au-dessus de la page"));
    expect(run).not.toMatch(/busy/);
    expect(run).toContain("if (underway.current?.id === piece.id) return;");
    expect(run).toContain("if (underway.current && !underway.current.waiting) underway.current.settle();");
    // La dernière touchée compte : une lecture d'image finie trop tard ne change plus la page.
    expect(run.indexOf("if (underway.current !== mine) return;")).toBeGreaterThan(run.indexOf("await photoInTime("));
    // Les places se mesurent après l'attente, la page d'avant déjà posée.
    expect(run.indexOf("where()")).toBeGreaterThan(run.indexOf("if (underway.current !== mine) return;"));
    // Le trajet posé d'un coup ne touche plus aux valeurs du suivant.
    expect(run.match(/if \(done\) return;/g)).toHaveLength(3);
  });

  it("la photo passe sous la barre du bas et ne reçoit jamais le doigt", () => {
    expect(result.indexOf("{photoSwap.layer}")).toBeLessThan(result.lastIndexOf("{tabBar}"));
    expect(swapFile).toContain('pointerEvents="none" accessibilityElementsHidden');
  });
});

describe("l'écho de « Garder »", () => {
  const end = keepEcho.up + keepEcho.hold + keepEcho.down;

  it("le bronze vient, reste, s'en va ; l'icône est immobile à la fin", () => {
    expect(echoGlow(0)).toBe(0);
    expect(echoGlow(keepEcho.up + keepEcho.hold / 2)).toBe(1);
    expect(echoGlow(end)).toBe(0);
    expect(Math.abs(echoBounce(end))).toBeLessThan(0.002);
  });

  it("seulement quand la pièce est vraiment gardée, une fois le signet rempli", () => {
    expect(result.indexOf("setTimeout(echoKept")).toBeGreaterThan(result.indexOf("const wish = await addToWishlist(piece);"));
    expect(result).toContain("keepFill.fill - (Date.now() - touchedAt)");
    expect(bar).toContain("icon: <EchoIcon tint={tint(false)} />");
  });

  it("« Réduire les animations » : le bronze passe, l'icône ne saute pas", () => {
    expect(icons).toContain("const jump = reduceMotionNow() ? 0 : 1;");
  });
});
