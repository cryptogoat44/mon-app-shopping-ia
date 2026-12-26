import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { containBox } from "../src/lib/crop-geometry";

// Build 10, défaut vu par le fondateur le 13 décembre 2026 (enregistrement n° 5, photos TikTok) : en entourant, le
// formulaire du bas apparaissait sous l'image encore à pleine taille, puis le cadre rétrécissait par à-coups (une image
// sur quatre, à 60 images par seconde). La hauteur glissait sur le fil de JavaScript, occupé au même instant à monter
// le bas « entourée » ; chaque pas redessinait tout l'écran et la couche de tracé attendait sa propre mesure. Règle :
// la mise en page prend aussitôt la hauteur d'arrivée, et ce qui se voit glisse sur le fil de l'affichage.

const MOBILE = join(__dirname, "..");
const read = (...parts: string[]) => readFileSync(join(MOBILE, ...parts), "utf8");
const SPOT = read("src", "components", "official-spot.tsx");
const TRACE = read("src", "components", "trace-layer.tsx");

describe("entourer : le cadre rétrécit d'un seul mouvement fluide", () => {
  it("le glissement tourne sur le fil de l'affichage, plus sur celui de JavaScript", () => {
    expect(SPOT).not.toContain("function useGlide(");
    expect(SPOT).toContain("function useStageGlide(target: number, reduceMotion: boolean)");
    expect(SPOT).toContain("Animated.timing(shown, { toValue: target, duration: GLIDE_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();");
    // La mise en page est aussitôt à l'arrivée : aucun rendu de l'écran à chaque image du mouvement.
    expect(SPOT).toContain("const stageHeight = target;");
    expect(SPOT).not.toMatch(/setShown\(Math\.round/);
  });

  it("le cadre glisse depuis son bord haut, le bas reste collé sous lui", () => {
    expect(SPOT).toContain("scale: Animated.divide(shown, Math.max(1, target)), shift: Animated.add(shown, -target)");
    expect(SPOT).toContain('stageGlide: { transformOrigin: "top" }');
    expect(SPOT).toContain("style={[styles.stageGlide, { transform: [{ scale: glide.scale }] }]}");
    // Le bas « entourée » et la barre du lecteur : le même décalage. Recette du build 12 (point 40) : chacun dans SA vue
    // (clé `below`), jamais la même vue native (tests/retour-commandes-video.test.ts).
    expect(SPOT).toContain("<Animated.View key={below} style={{ opacity: panel, transform: [{ translateY: glide.shift }] }}");
    expect(SPOT).toContain("<Animated.View key={below} style={{ transform: [{ translateY: glide.shift }] }} onLayout={floors.onFoldLayout}>");
  });

  it("un seul mouvement : le bas est mesuré avant que le cadre rétrécisse, vers sa hauteur définitive", () => {
    expect(SPOT).toContain("const shrink = circled && posed !== null && panelPlaced;");
    expect(SPOT).toContain("onLayout={() => setPanelPlaced(true)}");
    expect(SPOT).toContain("if (!circled && panelPlaced) setPanelPlaced(false);");
    // La hauteur sans le mouvement doux du bloc « question » (sinon deux mouvements l'un sur l'autre).
    expect(SPOT).toContain("questionPhotoHeight: question.photoTarget");
  });

  it("la couche de tracé place l'image d'après la hauteur reçue dans le même rendu, sans attendre sa mesure", () => {
    expect(TRACE).toContain("const placed = { width: container.width, height: frameHeight };");
    expect(TRACE).toContain("containBox(placed, imageSize)");
    expect(TRACE).toContain("traceSurface(imageBox, placed)");
    expect(TRACE).not.toContain("containBox(container, imageSize)");
  });

  it("mettre le cadre d'arrivée à l'échelle depuis le haut redonne exactement le cadre de départ (image du lecteur)", () => {
    // L'image posée a les proportions du cadre ouvert (316 × 563 sur un iPhone de 390 × 844).
    const image = { width: 316 * 3, height: 563 * 3 };
    const width = 316;
    for (const [from, to] of [
      [563, 380],
      [563, 300],
      [380, 563],
    ]) {
      const start = containBox({ width, height: from }, image);
      const end = containBox({ width, height: to }, image);
      const scale = from / to;
      // Échelle autour du milieu du bord haut : x' = cx + (x − cx) × s, y' = y × s.
      const cx = width / 2;
      expect(cx + (end.left - cx) * scale).toBeCloseTo(start.left, 6);
      expect(end.top * scale).toBeCloseTo(start.top, 6);
      expect(end.width * scale).toBeCloseTo(start.width, 6);
      expect(end.height * scale).toBeCloseTo(start.height, 6);
      // Le bas collé : sa place d'arrivée (to) plus le décalage (from − to) = le bas du cadre mis à l'échelle.
      expect(to + (from - to)).toBeCloseTo(to * scale, 6);
    }
  });
});
