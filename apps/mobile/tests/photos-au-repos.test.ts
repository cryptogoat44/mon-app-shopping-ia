import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { FrameSample } from "../src/lib/frame-sample";
import { CAPTURE_TIMINGS } from "../src/lib/player-capture-rules";
import { SETTLE_LIMITS, framesMatch } from "../src/lib/player-state";
import { TIKTOK_STILL_AFTER_PHOTO_MS } from "../src/lib/tiktok-official";

// Build 10, défaut vu par le fondateur les 12, 13 et 14 décembre 2026 (« des images coupées en deux ») et reproduit
// le 13 décembre sur le vrai lecteur, en mise en page de téléphone : TikTok fait GLISSER ses photos (≈ 0,9 s par
// changement) et annonce la nouvelle photo dès le DÉPART du glissement. L'app prenait son image 0,3 s après l'annonce,
// donc en plein glissement, et la posait sur le lecteur : deux photos à cheval. Règle : l'image d'une photo TikTok
// n'est gardée que lorsque deux prises de suite sont identiques (le lecteur ne bouge plus).

const MOBILE = join(__dirname, "..");
const read = (...parts: string[]) => readFileSync(join(MOBILE, ...parts), "utf8");

/** Une petite copie de 96 × 171 : deux photos unies côte à côte, la couture à `seam` (en pixels). */
function sample(seam: number, left = 200, right = 60): FrameSample {
  const width = 96;
  const height = 171;
  const gray = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) gray[y * width + x] = x < seam ? left : right;
  return { gray, width, height, colors: [] };
}

describe("photos TikTok : le lecteur a-t-il fini de bouger ?", () => {
  it("deux prises identiques : au repos", () => {
    expect(framesMatch(sample(0), sample(0))).toBe(true);
    expect(framesMatch(sample(40), sample(40))).toBe(true);
  });

  it("la couture entre deux photos a avancé d'un seul pixel de la petite copie : encore en glissement", () => {
    expect(framesMatch(sample(40), sample(41))).toBe(false);
    expect(framesMatch(sample(1), sample(0))).toBe(false);
  });

  it("en plein glissement : pas au repos", () => {
    expect(framesMatch(sample(27), sample(70))).toBe(false);
  });

  it("le grain d'un JPEG (quelques niveaux de gris) ne compte pas pour un mouvement", () => {
    const before = sample(40);
    const after = sample(40);
    for (let i = 0; i < after.gray.length; i += 1) after.gray[i] = (after.gray[i] ?? 0) + (i % 2 === 0 ? 3 : -3);
    expect(framesMatch(before, after)).toBe(true);
  });

  it("un tout petit élément qui change (moins de 0,25 % de l'image) ne retient pas l'image", () => {
    const before = sample(40);
    const after = sample(40);
    const few = Math.floor(before.gray.length * SETTLE_LIMITS.maxMovedShare);
    for (let i = 0; i < few; i += 1) after.gray[i] = 0;
    expect(framesMatch(before, after)).toBe(true);
    after.gray[few] = 0;
    after.gray[few + 1] = 0;
    expect(framesMatch(before, after)).toBe(false);
  });

  it("deux copies de tailles différentes, ou vides : jamais « au repos »", () => {
    const other: FrameSample = { gray: new Uint8Array(96 * 100), width: 96, height: 100, colors: [] };
    expect(framesMatch(sample(0), other)).toBe(false);
    const empty: FrameSample = { gray: new Uint8Array(0), width: 0, height: 0, colors: [] };
    expect(framesMatch(empty, empty)).toBe(false);
  });
});

describe("photos TikTok : la prise attend le repos", () => {
  const BRIDGE = read("src", "lib", "player-snapshot.ts");
  const CAPTURE = read("src", "lib", "player-capture.ts");
  const SCREEN = read("src", "components", "official-spot.tsx");

  it("la première prise part vers la fin du glissement, plus 0,3 s après l'annonce", () => {
    expect(TIKTOK_STILL_AFTER_PHOTO_MS).toBe(700);
  });

  it("le pont reprend l'image tant que deux prises de suite diffèrent, un nombre borné de fois", () => {
    expect(BRIDGE).toContain("export const SETTLE_TIMINGS = { gapMs: 150, maxRetakes: 6 } as const;");
    expect(BRIDGE).toContain("const still = sample !== null && next !== null && framesMatch(sample, next);");
    expect(BRIDGE).toContain("if (!input.settle || still || sample === null || retake >= SETTLE_TIMINGS.maxRetakes) break;");
    expect(BRIDGE).toContain("await new Promise<void>((resolve) => setTimeout(resolve, SETTLE_TIMINGS.gapMs));");
  });

  it("toutes les reprises tiennent dans le délai d'une méthode (même avec des prises lentes de 0,4 s)", () => {
    const worst = 400 + 6 * (150 + 400);
    expect(worst).toBeLessThan(CAPTURE_TIMINGS.nativeMs);
  });

  it("chaque reprise efface la prise d'avant ; une erreur en route efface la dernière", () => {
    expect(BRIDGE).toContain("const taken: unknown = await native.capture(input.viewTag, rect, method, uri ?? input.replaces);");
    expect(BRIDGE).toContain("if (uri !== null) discardLocalFile(uri);");
  });

  it("une autre photo demandée entre-temps : les reprises de l'ancienne s'arrêtent", () => {
    expect(BRIDGE).toContain("if (input.abandoned?.()) break;");
    expect(CAPTURE).toContain("abandoned: input.stale,");
    expect(read("src", "lib", "player-capture-rules.ts")).toContain("replaces: keeper.current(), stale },");
  });

  it("seules les photos TikTok le demandent (Instagram confirme son image par son script, une vidéo est figée)", () => {
    expect(SCREEN).toContain('settle: platform === "tiktok" && isPhotos },');
    expect(CAPTURE).toContain("if ((live || settle) && method !== \"canvas\") return nativeCapture(method, live, settle);");
    expect(CAPTURE).toContain("captures: capturesFor(kind, input.canvas, input.live === true, input.settle === true) });");
  });
});
