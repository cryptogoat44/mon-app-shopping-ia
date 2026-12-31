import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { findPiece, type Pt } from "../src/lib/find-piece";
import { CONTOUR, pieceContour } from "../src/lib/piece-contour";
import { LIGHT, aroundLight, pieceLayers, softLayers, type Layer } from "../src/lib/piece-light-layers";

// La lumière suit le vrai contour de la pièce (croquis n° 3, validé le 29 décembre 2026), et n'en affirme jamais un faux :
// dans le doute, elle suit le bord du sujet (iPhone) ou reste un halo diffus. Images fabriquées ici.
const W = 160;
const H = 200;
type Paint = (x: number, y: number) => [number, number, number];

/** Un grain fixe, comme sur une vraie photo. */
const grain = (x: number, y: number) => ((x * 73856093) ^ (y * 19349663)) % 9;
function picture(paint: Paint): Uint8ClampedArray {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const [r, g, b] = paint(x, y);
      const n = grain(x, y);
      data.set([r + n, g + n, b + n, 255], (y * W + x) * 4);
    }
  }
  return data;
}
const oval = (cx: number, cy: number, rx: number, ry: number, count = 60): Pt[] =>
  Array.from({ length: count }, (_, k) => ({ x: (cx + rx * Math.cos((k / count) * 2 * Math.PI)) / W, y: (cy + ry * Math.sin((k / count) * 2 * Math.PI)) / H }));
const inBag = (x: number, y: number) => x >= 50 && x < 110 && y >= 70 && y < 140;
const bag = picture((x, y) => (inBag(x, y) ? [40, 30, 28] : [214, 210, 202]));
const loop = oval(80, 105, 52, 58);

function share(mask: ArrayLike<number>, truth: (x: number, y: number) => boolean): number {
  let both = 0;
  let either = 0;
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const a = mask[y * W + x] > 127;
      const b = truth(x, y);
      if (a && b) both += 1;
      if (a || b) either += 1;
    }
  }
  return both / either;
}
const alphaAt = (layer: Layer, x: number, y: number) => layer.data[(Math.min(layer.height - 1, Math.floor((y / H) * layer.height)) * layer.width + Math.min(layer.width - 1, Math.floor((x / W) * layer.width))) * 4 + 3];

describe("le contour de la pièce", () => {
  it("une pièce nette sur un fond uni : son vrai contour, au pixel près, et la pastille dedans", () => {
    const found = pieceContour({ data: bag, width: W, height: H, loop })!;
    expect(found.level).toBe("piece");
    expect(found.window).toBeNull();
    expect(share(found.mask, inBag)).toBeGreaterThan(0.96);
    expect(inBag(found.center.x * W, found.center.y * H)).toBe(true);
  });

  it("le même contour pour un tour large, serré, ou commencé ailleurs", () => {
    const base = pieceContour({ data: bag, width: W, height: H, loop })!.mask;
    for (const other of [oval(80, 105, 62, 72), oval(80, 105, 40, 46), [...loop.slice(20), ...loop.slice(0, 20)], [...loop].reverse()]) {
      const found = pieceContour({ data: bag, width: W, height: H, loop: other })!;
      expect(found.level).toBe("piece");
      expect(share(found.mask, (x, y) => base[y * W + x] > 127)).toBeGreaterThan(0.96);
    }
  });

  it("rien à distinguer (un fond uni) : aucun contour affirmé, un halo diffus", () => {
    const wall = picture(() => [150, 146, 140]);
    const found = pieceContour({ data: wall, width: W, height: H, loop })!;
    expect(found.level).toBe("soft");
    expect(share(found.mask, (x, y) => ((x + 0.5 - 80) / 52) ** 2 + ((y + 0.5 - 105) / 58) ** 2 <= 1)).toBeGreaterThan(0.95);
  });

  it("un tracé qui n'entoure rien : null ; des pixels abîmés n'arrêtent rien", () => {
    expect(pieceContour({ data: bag, width: W, height: H, loop: loop.slice(0, 2) })).toBeNull();
    expect(pieceContour({ data: bag, width: W, height: H, loop: Array.from({ length: 20 }, () => ({ x: 0.5, y: 0.5 })) })?.level ?? null).not.toBe("piece");
    expect(() => pieceContour({ data: new Uint8ClampedArray(W * H * 4), width: W, height: H, loop })).not.toThrow();
  });
});

describe("le sujet de la photo (iPhone, iOS 17)", () => {
  // Une silhouette d'une seule étoffe : rien ne sépare le haut du bas.
  const inBody = (x: number, y: number) => x >= 60 && x < 100 && y >= 20;
  const body = picture((x, y) => (inBody(x, y) ? [90, 84, 80] : [200, 205, 208]));
  const subject = Uint8Array.from({ length: W * H }, (_, i) => (inBody(i % W, Math.floor(i / W)) ? 255 : 0));
  const half = oval(80, 150, 46, 40);

  it("la lumière suit le bord de la silhouette là où le doigt est passé, et rien où le tracé la coupe", () => {
    const found = pieceContour({ data: body, width: W, height: H, loop: half, subject })!;
    expect(found.level).toBe("subject");
    expect(aroundLight(body, found.mask, W, H, 390)).toBeGreaterThan(0.8);
    const layers = pieceLayers(found.mask, W, H, found.center, 390, 0, found.window);
    // Le fil ivoire : vif sur le bord entouré, absent plus haut sur la silhouette, absent au milieu de l'étoffe coupée.
    expect(alphaAt(layers.edge!, 60, 150)).toBeGreaterThan(60);
    expect(alphaAt(layers.edge!, 60, 50)).toBeLessThan(6);
    expect(alphaAt(layers.edge!, 80, 112)).toBeLessThan(6);
    expect(inBody(found.center.x * W, found.center.y * H)).toBe(true);
  });

  it("un objet entouré tout entier : son contour connu, sans rien deviner, même si le tracé en mord un bout", () => {
    // Deux moitiés de couleurs différentes : la recherche par couleurs n'en trouverait qu'une.
    const two = picture((x, y) => (inBag(x, y) ? (x < 80 ? [30, 30, 30] : [205, 200, 192]) : [214, 210, 202]));
    const known = Uint8Array.from({ length: W * H }, (_, i) => (inBag(i % W, Math.floor(i / W)) ? 255 : 0));
    for (const round of [loop, oval(84, 105, 40, 46)]) {
      const found = pieceContour({ data: two, width: W, height: H, loop: round, subject: known })!;
      expect(found.level).toBe("piece");
      expect(share(found.mask, inBag)).toBe(1);
      expect(inBag(found.center.x * W, found.center.y * H)).toBe(true);
    }
    // Refusé : un petit objet perdu dans un grand tracé, ou une silhouette dont le tracé ne tient qu'une part.
    const button = Uint8Array.from({ length: W * H }, (_, i) => (Math.abs((i % W) - 80) < 4 && Math.abs(Math.floor(i / W) - 105) < 4 ? 255 : 0));
    expect(share(pieceContour({ data: two, width: W, height: H, loop, subject: button })!.mask, (x, y) => button[y * W + x] > 0)).toBeLessThan(0.5);
    expect(pieceContour({ data: body, width: W, height: H, loop: half, subject })!.level).toBe("subject");
  });

  it("aucun bord du sujet dans le tracé (des lunettes sur un visage) : un halo diffus", () => {
    expect(pieceContour({ data: body, width: W, height: H, loop: oval(80, 110, 12, 9), subject })!.level).toBe("soft");
  });

  it("un sujet à côté du tracé, ou un masque trop court, n'est pas suivi", () => {
    const wall = picture(() => [150, 146, 140]);
    const aside = Uint8Array.from({ length: W * H }, (_, i) => (i % W < 14 ? 255 : 0));
    expect(pieceContour({ data: wall, width: W, height: H, loop, subject: aside })!.level).toBe("soft");
    expect(pieceContour({ data: wall, width: W, height: H, loop, subject: new Uint8Array(12) })!.level).toBe("soft");
  });

  it("sans sujet, le contour cherché est le même qu'avant", () => {
    expect(findPiece({ data: bag, width: W, height: H, loop, subject: null })).toEqual(findPiece({ data: bag, width: W, height: H, loop }));
  });
});

describe("les images de lumière", () => {
  const found = pieceContour({ data: bag, width: W, height: H, loop })!;
  const layers = pieceLayers(found.mask, W, H, found.center, 390, 0);

  it("le fil est sur le bord, le halo dehors, l'éclat dedans", () => {
    expect(alphaAt(layers.edge!, 50, 105)).toBeGreaterThan(60);
    expect(alphaAt(layers.edge!, 80, 105)).toBeLessThan(6);
    expect(alphaAt(layers.near, 44, 105)).toBeGreaterThan(60);
    expect(alphaAt(layers.near, 80, 105)).toBeLessThan(10);
    expect(alphaAt(layers.flash, 80, 105)).toBeGreaterThan(200);
    expect(alphaAt(layers.flash, 20, 20)).toBe(0);
  });

  it("ivoire, champagne, bronze, cuivre : jamais une autre teinte (rouge ≥ vert ≥ bleu partout)", () => {
    for (const layer of [layers.wide, layers.near, layers.edge!, layers.flash]) {
      for (let i = 0; i < layer.data.length; i += 4) if (layer.data[i + 3] > 8) expect(layer.data[i] >= layer.data[i + 1] && layer.data[i + 1] >= layer.data[i + 2]).toBe(true);
    }
  });

  it("dans le doute : un halo diffus autour de l'endroit entouré, sans fil ni marche, le milieu net", () => {
    const zone = Uint8Array.from({ length: W * H }, (_, i) => (((i % W) - 80) ** 2 + (Math.floor(i / W) - 100) ** 2 < 45 ** 2 ? 255 : 0));
    const soft = softLayers(zone, W, H, { x: 0.5, y: 0.5 }, 390, 0.5);
    expect(soft.edge).toBeNull();
    // Le tour (x = 125) est éclairé, le milieu et le loin non.
    expect(alphaAt(soft.near, 125, 100)).toBeGreaterThan(90);
    expect(alphaAt(soft.near, 80, 100)).toBeLessThan(10);
    expect(alphaAt(soft.near, 156, 100)).toBeLessThan(20);
    // Aucune marche : d'un point au suivant, l'éclat change peu.
    for (let x = 90; x < 158; x += 1) expect(Math.abs(alphaAt(soft.near, x + 1, 100) - alphaAt(soft.near, x, 100))).toBeLessThan(45);
    expect(Math.max(...soft.near.data.filter((_, i) => i % 4 === 3))).toBeLessThanOrEqual(Math.ceil(255 * LIGHT.softPeak) + 2);
  });
});

describe("le site et l'iPhone : le même calcul", () => {
  const swift = (name: string) => readFileSync(join(__dirname, "../modules/piece-outline/ios", name), "utf8");
  const numbers = (text: string) => [...text.matchAll(/-?\d+(?:\.\d+)?/g)].map((match) => Number(match[0]));

  it("les mêmes réglages dans PieceContour.swift", () => {
    const code = swift("PieceContour.swift");
    expect([...code.matchAll(/Nudge\(sx: ([^)]*)\)/g)].map((match) => numbers(match[1]))).toEqual(CONTOUR.nudges.map((nudge) => [...nudge]));
    for (const name of ["agree", "subjectShare", "subjectEdge", "wholeInside", "wholeShare", "wholeMain", "subjectPiece"] as const) expect(Number(new RegExp(`static let ${name} = ([\\d.]+)`).exec(code)?.[1]), name).toBe(CONTOUR[name]);
  });

  it("les mêmes couleurs et les mêmes flous dans PieceLayers.swift", () => {
    const code = swift("PieceLayers.swift");
    for (const name of ["ivory", "champagne", "bronze", "bronzeDay", "bronzeDayHigh"] as const) expect(numbers(new RegExp(`static let ${name} = Tint\\(([^)]*)\\)`).exec(code)?.[1] ?? ""), name).toEqual([...LIGHT[name]]);
    for (const name of ["wide", "near", "rim", "thread", "soft", "softMost", "softPeak", "turn"] as const) expect(Number(new RegExp(`static let ${name} = ([\\d.]+)`).exec(code)?.[1]), name).toBe(LIGHT[name]);
  });
});

describe("le module de l'iPhone (modules/piece-outline)", () => {
  const folder = join(__dirname, "../modules/piece-outline");
  const code = (name: string) => readFileSync(join(folder, "ios", name), "utf8").replace(/\/\/.*$/gm, "");

  it("un module local Expo, iOS seulement", () => {
    expect(JSON.parse(readFileSync(join(folder, "expo-module.config.json"), "utf8"))).toEqual({ platforms: ["apple"], apple: { modules: ["PieceOutlineModule"] } });
    expect(code("PieceOutlineModule.swift")).toContain('Name("PieceOutline")');
    expect([...code("PieceOutlineModule.swift").matchAll(/(?:Async)?Function\("([^"]+)"\)/g)].map((match) => match[1])).toEqual(["outline"]);
    expect(readFileSync(join(__dirname, "../src/lib/piece-outline.ts"), "utf8")).toContain('requireOptionalNativeModule<NativeOutline>("PieceOutline")');
  });

  it("tout sur l'appareil : aucun réseau, aucun fichier écrit, personne reconnu", () => {
    for (const name of ["PieceOutlineModule.swift", "SubjectMask.swift", "PieceContour.swift", "PieceFinder.swift", "PieceLayers.swift"]) {
      expect(code(name), name).not.toMatch(/URLSession|https?:|FileManager|\.write\(|UserDefaults|VNDetectFace|VNRecognize|FaceCapture|print\(|NSLog|os_log/);
    }
    // Une image de l'app ou « data: », jamais une adresse web.
    expect(code("PieceOutlineModule.swift")).toContain("url.isFileURL");
  });

  it("hors du fil de l'écran ; Vision seulement à partir d'iOS 17", () => {
    expect(code("PieceOutlineModule.swift")).toContain(".runOnQueue(queue)");
    expect(code("SubjectMask.swift")).toContain("guard #available(iOS 17.0, *) else { return nil }");
  });
});
