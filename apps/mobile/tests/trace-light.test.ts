import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BADGE, LIGHT_PEAK, LIGHT_SECONDS, STAMP_LIFE, TRAIL, TRAIL_SHADES, WHITE_LIFE, badgeAt, lightAt, lightSteps, shadeOf, trailPath } from "../src/lib/trace-light";

// « Entourez la pièce » comme le geste d'iOS, en ivoire et bronze (croquis n° 3, validé par le fondateur le 29 décembre
// 2026 : « l'entourage me convient très bien »). Dessin seulement : rien de ce fichier ne part au serveur. Il remplace la
// poudre de lumière du 26 novembre (tests/powder-trace.test.ts, retiré avec elle).
const read = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");
const strip = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

/** Les empreintes posées pour ces points du doigt. */
function stamps(points: { x: number; y: number }[], step: number = TRAIL.step) {
  const placed: { x: number; y: number }[] = [];
  const path = trailPath(step, (x, y) => placed.push({ x, y }));
  path.begin(points[0].x, points[0].y);
  for (const point of points.slice(1)) path.move(point.x, point.y);
  path.end();
  return placed;
}
const gap = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
const ring = (count: number, r = 120) => Array.from({ length: count }, (_, k) => ({ x: 200 + r * Math.cos((k / count) * 6.1), y: 300 + r * Math.sin((k / count) * 6.1) }));

describe("le trait : des empreintes également espacées le long du doigt", () => {
  it("une droite : une empreinte tous les 6,5 points, jusqu'au doigt", () => {
    const placed = stamps([{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 130, y: 0 }]);
    expect(placed).toHaveLength(21);
    placed.forEach((point, k) => expect(point.x).toBeCloseTo(k * TRAIL.step, 6));
  });

  it("un tour vif, donné en douze points : la courbe reste ronde et sans trou (refusé : un polygone)", () => {
    const placed = stamps(ring(12));
    for (let k = 1; k < placed.length; k += 1) expect(gap(placed[k], placed[k - 1])).toBeLessThanOrEqual(TRAIL.step + 1e-6);
    // Jamais un angle vif : la direction change peu d'une empreinte à l'autre.
    for (let k = 2; k < placed.length; k += 1) {
      const a = Math.atan2(placed[k - 1].y - placed[k - 2].y, placed[k - 1].x - placed[k - 2].x);
      const b = Math.atan2(placed[k].y - placed[k - 1].y, placed[k].x - placed[k - 1].x);
      expect(Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)))).toBeLessThan(0.45);
    }
  });

  it("doigt immobile, ou levé sans avoir été posé : rien de plus", () => {
    expect(stamps([{ x: 5, y: 5 }, { x: 5, y: 5 }])).toEqual([{ x: 5, y: 5 }]);
    const placed: number[] = [];
    const path = trailPath(TRAIL.step, (x) => placed.push(x));
    path.move(3, 3);
    path.end();
    expect(placed).toEqual([]);
    // Le bout du trait, d'où les blancs rejoignent le doigt.
    path.begin(0, 0);
    expect(path.move(40, 0)).toEqual({ x: 20, y: 0 });
    expect(path.move(40, 0)).toEqual({ x: 20, y: 0 });
    path.end();
    // Doigt arrêté un moment avant de se lever : pas de dernière empreinte, qui ferait un point seul.
    path.begin(0, 0);
    path.move(20, 0);
    const before = placed.length;
    path.end(false);
    expect(placed).toHaveLength(before);
  });

  it("la réserve suffit aux gestes vifs : une empreinte reprise est déjà presque éteinte", () => {
    // 1 300 points par seconde : le tour d'un écran en moins d'une seconde.
    const age = (TRAIL.slots * TRAIL.step) / 1300 / (TRAIL.life / 1000);
    const next = STAMP_LIFE.at.findIndex((at) => at >= age);
    expect(STAMP_LIFE.opacity[next === -1 ? STAMP_LIFE.at.length - 1 : next]).toBeLessThanOrEqual(0.07);
    expect((TRAIL.whiteSlots * TRAIL.step) / 1100).toBeGreaterThan(TRAIL.whiteLife / 1000);
  });
});

describe("les couleurs de la soie", () => {
  it("du champagne au cuivre et retour, sans saut, à la reprise de la réserve compris", () => {
    const shades = Array.from({ length: TRAIL.slots + 1 }, (_, slot) => shadeOf(slot % TRAIL.slots));
    expect(shades[0]).toBe(0);
    expect(shades[TRAIL.period / 2]).toBe(TRAIL_SHADES - 1);
    expect(new Set(shades).size).toBe(TRAIL_SHADES);
    for (let k = 1; k < shades.length; k += 1) expect(Math.abs(shades[k] - shades[k - 1])).toBeLessThanOrEqual(1);
    // Une empreinte reprise garde sa couleur : la réserve contient des périodes entières.
    expect(TRAIL.slots % TRAIL.period).toBe(0);
  });

  it("ses images sont là, sous un nom simple (refusé : une image seulement en « @2x », introuvable sur le site)", () => {
    const folder = join(__dirname, "../assets/images/trace");
    expect(readdirSync(folder).filter((name) => name.includes("@"))).toEqual([]);
    for (const file of ["components/trace-trail.tsx", "components/piece-light.tsx", "components/example-light.ts"]) {
      const used = [...read(file).matchAll(/assets\/images\/trace\/([\w-]+\.png)/g)].map((match) => match[1]);
      expect(used.length, file).toBeGreaterThan(0);
      for (const name of used) expect(existsSync(join(folder, name)), name).toBe(true);
    }
  });
});

describe("les vies et les courbes, prêtes pour le pilote natif", () => {
  it("chaque vie va de 0 à 1 et finit éteinte", () => {
    for (const life of [STAMP_LIFE, WHITE_LIFE]) {
      expect(life.opacity).toHaveLength(life.at.length);
      expect(life.scale).toHaveLength(life.at.length);
      expect([life.at[0], life.at.at(-1), life.opacity.at(-1)]).toEqual([0, 1, 0]);
      for (let k = 1; k < life.at.length; k += 1) {
        expect(life.at[k]).toBeGreaterThan(life.at[k - 1]);
        expect(life.opacity[k]).toBeLessThanOrEqual(life.opacity[k - 1]);
      }
    }
  });

  it("la lumière : rien au lâcher, son éclat vers sept dixièmes de seconde, puis plus douce, jamais éteinte", () => {
    for (const day of [0, 0.5, 1]) {
      expect(Object.values(lightAt(0, day)).every((v) => v === 0)).toBe(true);
      const edge = Array.from({ length: 45 }, (_, k) => lightAt(k / 10, day).edge);
      const top = edge.indexOf(Math.max(...edge));
      expect(top).toBeGreaterThanOrEqual(6);
      expect(top).toBeLessThanOrEqual(9);
      const stays = lightAt(LIGHT_SECONDS, day);
      expect(stays.edge).toBeGreaterThan(0.25);
      expect(stays.edge).toBeLessThan(0.45);
      expect(stays.flash).toBe(0);
      for (let r = 0; r <= 6; r += 0.05) for (const v of Object.values(lightAt(r, day))) expect(v >= 0 && v <= 1).toBe(true);
    }
    expect(LIGHT_PEAK).toBeGreaterThan(1);
  });

  it("la pastille : après la lumière, un petit rebond, puis immobile (le « S » ne glisse jamais)", () => {
    expect(badgeAt(BADGE.from)).toEqual({ opacity: 0, scale: 0 });
    const scales = Array.from({ length: 200 }, (_, k) => badgeAt(BADGE.from + k / 100).scale);
    expect(Math.max(...scales)).toBeGreaterThan(1.05);
    expect(Math.max(...scales)).toBeLessThan(1.25);
    expect(badgeAt(BADGE.from + BADGE.settle)).toEqual({ opacity: 1, scale: 1 });
    expect(badgeAt(LIGHT_SECONDS)).toEqual({ opacity: 1, scale: 1 });
  });

  it("les étapes couvrent toute la durée, dans l'ordre (interpolate refuse le reste)", () => {
    const { inputRange, outputRange } = lightSteps((r) => r);
    expect(outputRange).toHaveLength(inputRange.length);
    expect([inputRange[0], inputRange.at(-1), outputRange.at(-1)]).toEqual([0, 1, LIGHT_SECONDS]);
    for (let k = 1; k < inputRange.length; k += 1) expect(inputRange[k]).toBeGreaterThan(inputRange[k - 1]);
  });
});

describe("comment c'est dessiné", () => {
  const trail = strip(read("components/trace-trail.tsx"));
  const light = strip(read("components/piece-light.tsx"));

  it("le pilote natif seul : ni SVG, ni filtre, ni rendu de React pendant le geste", () => {
    for (const code of [trail, light]) {
      expect(code).not.toMatch(/react-native-svg|filter:|mixBlendMode|react-native-reanimated|LayoutAnimation/);
      expect(code).toContain('const useNativeDriver = Platform.OS !== "web";');
      expect(code).toContain('pointerEvents="none"');
    }
    // Aucun état changé pendant le geste : seulement des valeurs animées.
    expect(trail).not.toMatch(/\bset(?!Value\b)[A-Z]\w*\(/);
    expect(trail).toContain("export const TraceTrail = memo(");
    expect(light).toContain("export const PieceLight = memo(");
  });

  it("« Réduire les animations » : la lumière est posée en un fondu, sans arrivée ni rebond", () => {
    expect(light).toContain("if (arriving && !reduceMotion) {");
    expect(light.slice(light.indexOf("clock.setValue(1);"))).toContain("Animated.timing(shown, { toValue: 1, duration: duration.quick");
  });

  it("l'horloge attend les images, et part même si l'une d'elles manque", () => {
    expect(light).toContain("onLoad={ready} onError={ready}");
    expect(light).toContain("if (waiting.current === 0) startNow.current();");
  });

  it("le blanc : au bord fondu (à bord net, des ronds se voyaient quand il pâlit), sans vide jusqu'au doigt", () => {
    expect(trail.match(/<Image source={WHITE}/g)).toHaveLength(2);
    expect(trail).toContain("follow(x, y, path.move(x, y));");
    // Quarante points entre le trait et le doigt (un geste très vif) : les blancs se recouvrent encore.
    expect(40 / (TRAIL.links + 1)).toBeLessThan(TRAIL.white / 2);
  });

  it("relu le 30 décembre 2026 : le trait reste sous le doigt, et chaque pièce entourée reçoit au moins la pastille", () => {
    const layer = strip(read("components/trace-layer.tsx"));
    const hook = strip(read("lib/use-piece-light.ts"));
    // La photo finit de changer de taille pendant qu'on retrace : pas de mise à l'échelle pendant le geste.
    expect(layer).toContain("const follow = !drawing && traced && measured");
    expect(layer.slice(layer.indexOf("function finish("))).toContain("if (current?.shown && box) setTraced({ width: box.width, height: box.height });");
    // L'image d'une pause qui n'arrive pas : la pastille seule, puis la lumière si l'image arrive enfin.
    expect(hook).toContain("else if (image === null) waiting = setTimeout(() => show(null), IMAGE_WAIT_MS);");
    expect(hook).toContain("if (outline) found.current = zone;");
    expect(hook).toContain("clearTimeout(waiting);");
    // Site : une autre zone arrête le calcul de la précédente.
    expect(strip(read("lib/piece-outline.web.ts")).match(/wanted\(\)/g)).toHaveLength(3);
    // Le trait effacé avant la fin ne revient pas ; toutes ses valeurs sont au pilote natif dès le départ.
    expect(trail).toContain("else if (left) for (const stamp of [...colours, ...whites]) stamp.life.setValue(1);");
    expect(trail.match(/new Animated\.Value\(/g)).toHaveLength(1);
    expect(trail).toContain("new Animated.Value(value, { useNativeDriver })");
  });

  it("ce qui a été écarté ne revient pas : ni voile sombre, ni anneau, ni poudre", () => {
    for (const gone of ["lib/powder-trace.ts", "components/trace-ripple.tsx"]) expect(existsSync(join(__dirname, "../src", gone)), gone).toBe(false);
    expect(read("theme/motion.ts")).not.toMatch(/ringGap|ringScale/);
  });
});
