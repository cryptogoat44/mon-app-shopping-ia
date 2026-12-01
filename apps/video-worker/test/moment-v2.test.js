// Image du moment, règle « v2 » (lot 4a des retours du build 4) : choix pur
// (ancre, plan, paliers, rien de net, unie), arguments des deux passes,
// réglage MOMENT_SHARP_SELECTION, contrat et journal du service (faux
// yt-dlp et ffmpeg, boucle locale seulement). Les essais avec le vrai ffmpeg
// sont dans real-ffmpeg.test.js.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { readConfig } from "../src/config.js";
import { exactFrameArgs, MOMENT_V2_KEEP_BEFORE_SECONDS, MOMENT_V2_LEAD_SECONDS, MOMENT_V2_MAX_FRAMES, MOMENT_V2_MIN_SPACING_SECONDS, MOMENT_V2_TRAIL_SECONDS, momentArgs, momentScanArgs, momentScanStart } from "../src/ffmpeg.js";
import { CUT_COLOR, CUT_HASH_BITS, isCut, MOMENT_SHARP_RATIO, MOMENT_TIERS, pickMoment, pickSharpMoment } from "../src/selection.js";
import { fakeIndexOf, sceneOf, startWorker, tiktok } from "./helpers.js";

const HASH_A = "0".repeat(64);
const HASH_B = "1".repeat(64);
const COLORS_A = Array.from({ length: 27 }, () => 100);
const COLORS_B = Array.from({ length: 27 }, () => 200);

/** Image jugée de synthèse : instant, netteté, plan A ou B. */
const frame = (/** @type {number} */ timeSeconds, /** @type {number} */ sharpness, /** @type {"A" | "B"} */ shot = "A") => ({
  timeSeconds: Math.round(timeSeconds * 1000) / 1000,
  sharpness,
  hash: shot === "A" ? HASH_A : HASH_B,
  colors: shot === "A" ? COLORS_A : COLORS_B,
});
/** Images de `from` à `to` (inclus), tous les `step`. */
function frames(/** @type {number} */ from, /** @type {number} */ to, /** @type {number} */ step, /** @type {(t: number) => number} */ sharpness, /** @type {(t: number) => "A" | "B"} */ shot = () => "A") {
  const list = [];
  for (let index = 0; from + index * step <= to + 1e-9; index += 1) {
    const t = Math.round((from + index * step) * 1000) / 1000;
    list.push(frame(t, sharpness(t), shot(t)));
  }
  return list;
}

describe("règle v2 : constantes et coupures", () => {
  it("valeurs de la fiche du lot (à calibrer sur de vraies vidéos)", () => {
    assert.equal(CUT_HASH_BITS, 20);
    assert.equal(CUT_COLOR, 40);
    assert.equal(MOMENT_SHARP_RATIO, 0.6);
    assert.deepEqual([...MOMENT_TIERS], [0.25, 0.5, 1.0]);
    assert.equal(MOMENT_V2_LEAD_SECONDS, 1.5);
    assert.equal(MOMENT_V2_TRAIL_SECONDS, 1.0);
    assert.equal(MOMENT_V2_MAX_FRAMES, 84);
  });

  it("coupure : plus de 20 bits d'empreinte OU plus de 40 de couleur dans une zone ; refusé : 20 bits et 40 tout juste", () => {
    const base = frame(0, 100);
    const bits = (/** @type {number} */ n) => "1".repeat(n) + "0".repeat(64 - n);
    // Permis (coupure vue).
    assert.equal(isCut(base, { ...base, hash: bits(21) }), true);
    assert.equal(isCut(base, { ...base, colors: [141, ...COLORS_A.slice(1)] }), true);
    assert.equal(isCut(frame(0, 100, "A"), frame(0.033, 100, "B")), true);
    // Refusé (même plan).
    assert.equal(isCut(base, { ...base, hash: bits(20) }), false);
    assert.equal(isCut(base, { ...base, colors: [140, ...COLORS_A.slice(1)] }), false);
    assert.equal(isCut(base, frame(0.033, 900)), false, "la netteté seule ne fait pas une coupure");
  });
});

describe("règle v2 : choix de l'image (pickSharpMoment, logique pure)", () => {
  it("ancre = image affichée : à 2,36 s (30 images/s, toutes nettes) → l'image 70 (2,333 s), jamais la 71 (2,367 s, plus proche mais postérieure)", () => {
    const all = Array.from({ length: 120 }, (_, n) => frame(n / 30, 1000));
    const { frame: chosen, quality } = pickSharpMoment(all, 2.36);
    assert.equal(quality, "sharp");
    assert.equal(chosen.timeSeconds, all[70].timeSeconds);
    assert.notEqual(chosen.timeSeconds, all[71].timeSeconds);
    // La règle v1, elle, rendait la plus proche : la 71.
    assert.equal(pickMoment(all, 2.36).timeSeconds, all[71].timeSeconds);
    // Instant exact d'une image (arrondi à la milliseconde près) : cette image.
    assert.equal(pickSharpMoment(all, 2.333).frame.timeSeconds, all[70].timeSeconds);
    // Instant avant la première image décodée : la première.
    assert.equal(pickSharpMoment(all.slice(30), 0.5).frame.timeSeconds, all[30].timeSeconds);
  });

  it("coupure : à 11,99 s, plan A flou en fin de plan, plan B net dès 12,0 s → une image du plan A ; refusé : une image ≥ 12,0 s", () => {
    const list = frames(10.49, 12.99, 1 / 30, (t) => (t < 11.5 || t >= 12 ? 1000 : 50), (t) => (t < 12 ? "A" : "B"));
    const { frame: chosen } = pickSharpMoment(list, 11.99);
    assert.ok(chosen.timeSeconds < 12, String(chosen.timeSeconds));
    assert.equal(chosen.hash, HASH_A);
    assert.ok(chosen.sharpness >= 1000 * MOMENT_SHARP_RATIO);
    // Sans la garde, la plus proche des nettes serait la première du plan B.
    assert.ok(pickMoment(list, 11.99).timeSeconds >= 12);
  });

  it("paliers : une image nette à 0,2 s et une plus nette à 0,8 s → celle à 0,2 s ; refusé : celle à 0,8 s", () => {
    // Plan de 3,0 à 6,0 s : net de 3,0 à 3,9 s (référence du plan), flou autour de l'ancre (5,0 s).
    const sharpness = (/** @type {number} */ t) => (t < 3.95 ? 1000 : Math.abs(t - 5.2) < 1e-6 ? 700 : Math.abs(t - 5.8) < 1e-6 ? 1000 : 100);
    const list = frames(3.0, 6.0, 0.1, sharpness);
    const { frame: chosen, quality } = pickSharpMoment(list, 5.0);
    assert.equal(quality, "sharp");
    assert.equal(chosen.timeSeconds, 5.2);
    // Sans celle à 0,2 s, le palier suivant (±1,0 s) donne celle à 0,8 s.
    assert.equal(pickSharpMoment(list.filter((candidate) => candidate.timeSeconds !== 5.2), 5.0).frame.timeSeconds, 5.8);
  });

  it("ancre nette : c'est elle, exactement l'image vue (même si une plus nette est tout près)", () => {
    const list = frames(3.0, 6.0, 1 / 30, (t) => (Math.abs(t - 5.033) < 0.001 ? 2000 : 1000));
    assert.equal(pickSharpMoment(list, 5.0).frame.timeSeconds, 5);
  });

  it("égalité de distance : la plus nette", () => {
    const list = [frame(4.0, 1000), frame(4.9, 100), frame(5.0, 100), frame(5.1, 100), frame(4.8, 900), frame(5.2, 950), frame(3.6, 1000), frame(3.7, 1000), frame(3.8, 1000), frame(3.9, 1000)];
    // Ancre 5,0 (floue) ; à 0,2 s : 4,8 (900) et 5,2 (950), toutes deux nettes.
    assert.equal(pickSharpMoment(list, 5.0).frame.timeSeconds, 5.2);
  });

  it("rien de net à ±1,0 s : « best_available », la plus nette du plan à ±1,0 s ; refusé : une image à plus de 1,0 s, ou une erreur", () => {
    const sharpness = (/** @type {number} */ t) => (t < 3.95 ? 1000 : Math.abs(t - 5.6) < 1e-6 ? 300 : 100 + Math.round(t * 10));
    const list = frames(3.0, 6.0, 0.1, sharpness);
    const { frame: chosen, quality } = pickSharpMoment(list, 5.0);
    assert.equal(quality, "best_available");
    assert.equal(chosen.timeSeconds, 5.6);
    assert.ok(Math.abs(chosen.timeSeconds - 5.0) <= 1.0);
  });

  it("unie : fenêtre toute noire, ou fondu au noir sans rien de texturé à ±1,0 s → blank_moment ; refusé : une image noire rendue", () => {
    const blank = (/** @type {unknown} */ error) => /** @type {any} */ (error).code === "unsupported" && /** @type {any} */ (error).detail === "blank_moment";
    assert.throws(() => pickSharpMoment(frames(3.5, 6.0, 1 / 30, () => 0.5), 5.0), blank);
    // Fondu au noir (même plan, aucune coupure) : texturé jusqu'à 3,9 s, noir ensuite.
    const fade = frames(3.0, 6.5, 0.1, (t) => (t < 3.95 ? 1000 : 0.5));
    assert.throws(() => pickSharpMoment(fade, 5.5), blank);
    // Moment pris pendant le fondu, une image texturée à moins de 1,0 s : elle, jamais une noire.
    const near = pickSharpMoment(fade, 4.6);
    assert.ok(near.frame.sharpness >= 2 && near.frame.timeSeconds === 3.9, JSON.stringify(near.frame));
    assert.throws(() => pickSharpMoment([], 5), (/** @type {any} */ error) => error.code === "unavailable" && error.detail === "no_frames");
  });

  it("court passage au noir entre deux plans, ancre dedans : l'image texturée la plus proche d'un plan voisin (« best_available ») ; refusé : blank_moment ou une image noire", () => {
    // Plan A net jusqu'à 2,967 s, 4 images noires (3,0 à 3,1 s), plan B net ensuite.
    const black = (/** @type {number} */ t) => t >= 2.99 && t <= 3.11;
    const list = frames(1.5, 4.5, 1 / 30, (t) => (black(t) ? 0.5 : 1000), (t) => (t < 3.05 ? "A" : "B")).map((f) => (black(f.timeSeconds) ? { ...f, hash: HASH_A, colors: Array.from({ length: 27 }, () => 0) } : f));
    for (const at of [3.0, 3.05, 3.1]) {
      const { frame: chosen, quality } = pickSharpMoment(list, at);
      assert.equal(quality, "best_available");
      assert.ok(chosen.sharpness >= 2, `${at} : ${JSON.stringify(chosen)}`);
      assert.ok(chosen.timeSeconds === 2.967 || chosen.timeSeconds === 3.133, `${at} : ${chosen.timeSeconds}`);
    }
    // Au plus près de l'ancre : à 3,0 s, la dernière du plan A ; à 3,1 s, la première du plan B.
    assert.equal(pickSharpMoment(list, 3.0).frame.timeSeconds, 2.967);
    assert.equal(pickSharpMoment(list, 3.1).frame.timeSeconds, 3.133);
    // Noir au tout début de la vidéo, moment à 0 : la première image texturée à 1,0 s au plus.
    const opening = frames(0, 2.5, 1 / 30, (t) => (t < 0.15 ? 0.5 : 1000)).map((f) => (f.timeSeconds < 0.15 ? { ...f, colors: Array.from({ length: 27 }, () => 0) } : f));
    assert.equal(pickSharpMoment(opening, 0).frame.timeSeconds, 0.167);
    // Refusé : rien de texturé à ±1,0 s de l'ancre, même dans un plan voisin → blank_moment.
    const far = frames(1.0, 5.0, 0.1, (t) => (t < 1.95 || t > 4.05 ? 1000 : 0.5), (t) => (t < 1.95 ? "A" : t > 4.05 ? "B" : "A")).map((f) => (f.sharpness < 2 ? { ...f, colors: Array.from({ length: 27 }, () => 0) } : f));
    assert.throws(() => pickSharpMoment(far, 3.0), (/** @type {any} */ error) => error.code === "unsupported" && error.detail === "blank_moment");
  });
});

describe("règle v2 : plans trop courts pour être jugés (1 à 3 images entre deux coupures)", () => {
  /** Image d'une scène quelconque : couleur unie `level` dans les 9 zones, empreinte `hash`. */
  const scene = (/** @type {number} */ timeSeconds, /** @type {number} */ sharpness, /** @type {number} */ level, /** @type {string} */ hash = HASH_A) => ({
    timeSeconds: Math.round(timeSeconds * 1000) / 1000,
    sharpness,
    hash,
    colors: Array.from({ length: 27 }, () => level),
  });
  const at30 = (/** @type {number} */ n) => n / 30;
  const isA = (/** @type {{ colors: number[] }} */ f) => f.colors[0] === 100;
  const isB = (/** @type {{ colors: number[] }} */ f) => f.colors[0] === 200;

  it("panoramique filé : chaque image du passage coupée de la suivante, ancre floue dedans → une image nette hors du passage (« sharp ») ; refusé : l'ancre floue déclarée nette", () => {
    // Plan A net jusqu'à 2,267 s, passage de 9 images floues toutes différentes (2,3 à 2,567 s), plan B net dès 2,6 s.
    const list = Array.from({ length: 61 }, (_, i) => {
      const n = 45 + i;
      if (n < 69) return scene(at30(n), 400, 100);
      if (n < 78) return scene(at30(n), 3, n % 2 === 0 ? 0 : 255, n % 2 === 0 ? HASH_A : HASH_B);
      return scene(at30(n), 300, 200, HASH_B);
    });
    for (let n = 70; n < 78; n += 1) assert.equal(isCut(list[n - 45 - 1], list[n - 45]), true, "chaque image du passage est une « coupure »");
    for (const at of [2.4, 2.5]) {
      const { frame: chosen, quality } = pickSharpMoment(list, at);
      assert.equal(quality, "sharp", String(at));
      assert.ok(chosen.timeSeconds < 2.29 || chosen.timeSeconds >= 2.6, `${at} : ${chosen.timeSeconds}`);
      assert.ok(chosen.sharpness >= 300 * MOMENT_SHARP_RATIO, `${at} : ${chosen.sharpness}`);
      assert.ok(Math.abs(chosen.timeSeconds - at) <= 0.25 + 1 / 30, `${at} : ${chosen.timeSeconds}`);
    }
    // Au plus près : à 2,4 s, la dernière de A (0,133 s) ; à 2,5 s, la première de B (0,1 s).
    assert.ok(isA(pickSharpMoment(list, 2.4).frame));
    assert.ok(isB(pickSharpMoment(list, 2.5).frame));
  });

  it("flash d'une image au milieu d'un même plan → une image nette du plan autour (« sharp ») ; refusé : le flash déclaré net", () => {
    const list = Array.from({ length: 60 }, (_, n) => (n === 45 ? scene(at30(n), 5, 255, HASH_B) : scene(at30(n), 400, 100)));
    const { frame: chosen, quality } = pickSharpMoment(list, 1.5);
    assert.equal(quality, "sharp");
    assert.ok(isA(chosen) && chosen.timeSeconds !== 1.5, JSON.stringify(chosen));
    assert.ok(Math.abs(chosen.timeSeconds - 1.5) < 0.04);
  });

  it("vrai plan de 1 ou 2 images entre deux plans différents → la plus nette de CE plan, « best_available » ; refusé : « sharp », ou une image d'un autre plan", () => {
    // A (net) | X X (2 images, plus floues) | B (net).
    const two = Array.from({ length: 60 }, (_, n) => (n < 45 ? scene(at30(n), 400, 100) : n === 45 ? scene(at30(n), 50, 30, HASH_B) : n === 46 ? scene(at30(n), 80, 30, HASH_B) : scene(at30(n), 400, 200)));
    const shortShot = pickSharpMoment(two, 1.5);
    assert.equal(shortShot.quality, "best_available");
    assert.equal(shortShot.frame.timeSeconds, 1.533);
    assert.equal(shortShot.frame.colors[0], 30);
    // A | Y (une image) | B : Y elle-même, jamais déclarée nette.
    const one = Array.from({ length: 60 }, (_, n) => (n < 45 ? scene(at30(n), 400, 100) : n === 45 ? scene(at30(n), 50, 30, HASH_B) : scene(at30(n), 400, 200)));
    const single = pickSharpMoment(one, 1.5);
    assert.equal(single.quality, "best_available");
    assert.equal(single.frame.timeSeconds, 1.5);
  });

  it("plan de 4 images : jugé comme un plan ordinaire (« sharp », une image de ce plan) ; refusé : une image d'un plan voisin", () => {
    const list = Array.from({ length: 60 }, (_, n) => (n < 45 ? scene(at30(n), 400, 100) : n < 49 ? scene(at30(n), n === 45 ? 50 : 300, 30, HASH_B) : scene(at30(n), 400, 200)));
    const { frame: chosen, quality } = pickSharpMoment(list, 1.5);
    assert.equal(quality, "sharp");
    assert.equal(chosen.colors[0], 30);
    assert.equal(chosen.timeSeconds, 1.533);
  });

  it("début et fin de la vidéo : une image isolée par une coupure au tout début, deux à la toute fin → « best_available », jamais « sharp » ni une image d'un autre plan", () => {
    // Image 0 : un carton différent ; ensuite le plan A.
    const opening = Array.from({ length: 40 }, (_, n) => (n === 0 ? scene(0, 60, 30, HASH_B) : scene(at30(n), 400, 100)));
    const first = pickSharpMoment(opening, 0);
    assert.equal(first.quality, "best_available");
    assert.equal(first.frame.timeSeconds, 0);
    // Plan A puis, à la fin de la vidéo, deux images d'un plan B.
    const ending = Array.from({ length: 40 }, (_, n) => (n < 38 ? scene(at30(n), 400, 100) : scene(at30(n), 60, 200, HASH_B)));
    const last = pickSharpMoment(ending, 5);
    assert.equal(last.quality, "best_available");
    assert.ok(isB(last.frame), JSON.stringify(last.frame));
    // Permis : la même fin, avec un plan B de 4 images → jugé, « sharp ».
    const longer = Array.from({ length: 42 }, (_, n) => (n < 38 ? scene(at30(n), 400, 100) : scene(at30(n), 60, 200, HASH_B)));
    assert.equal(pickSharpMoment(longer, 5).quality, "sharp");
  });
});

describe("règle v2 : montage rapide de vrais plans courts (jamais l'image d'un autre plan)", () => {
  // Priorité : une image légèrement floue du bon moment vaut mieux qu'une image nette d'un autre plan.
  const scene = (/** @type {number} */ timeSeconds, /** @type {number} */ sharpness, /** @type {number} */ level, /** @type {string} */ hash = HASH_A) => ({
    timeSeconds: Math.round(timeSeconds * 1000) / 1000,
    sharpness,
    hash,
    colors: Array.from({ length: 27 }, () => level),
  });
  const at30 = (/** @type {number} */ n) => n / 30;
  const HASH_C = "01".repeat(32);

  it("A | X 3 images | Y 3 images (peu texturé) | Z 3 images | B, moment dans Y → une image de Y, « best_available » ; refusé : une image de X (nette, d'un autre plan)", () => {
    const list = Array.from({ length: 75 }, (_, n) => {
      if (n < 45) return scene(at30(n), 400, 100, HASH_A);
      if (n < 48) return scene(at30(n), 400, 30, HASH_B);
      if (n < 51) return scene(at30(n), n === 49 ? 110 : 100, 160, HASH_A);
      if (n < 54) return scene(at30(n), 400, 230, HASH_B);
      return scene(at30(n), 400, 60, HASH_C);
    });
    for (const at of [1.6, 1.633, 1.667]) {
      const { frame: chosen, quality } = pickSharpMoment(list, at);
      assert.equal(quality, "best_available", String(at));
      assert.equal(chosen.colors[0], 160, `${at} : ${JSON.stringify(chosen)}`);
      assert.equal(chosen.timeSeconds, 1.633, String(at));
    }
    // Moment dans X ou dans Z : toujours une image de CE plan.
    assert.equal(pickSharpMoment(list, 1.533).frame.colors[0], 30);
    assert.equal(pickSharpMoment(list, 1.733).frame.colors[0], 230);
    // Permis : les mêmes morceaux faits d'images SEULES (panoramique filé) → une image nette d'un plan voisin.
    const pan = Array.from({ length: 75 }, (_, n) => {
      if (n < 45) return scene(at30(n), 400, 100, HASH_A);
      if (n < 54) return scene(at30(n), 100, n % 2 === 0 ? 30 : 230, n % 2 === 0 ? HASH_B : HASH_A);
      return scene(at30(n), 400, 60, HASH_C);
    });
    const moved = pickSharpMoment(pan, 1.6);
    assert.equal(moved.quality, "sharp");
    assert.ok(moved.frame.timeSeconds < 1.5 || moved.frame.timeSeconds >= 1.8, String(moved.frame.timeSeconds));
  });

  it("fin de vidéo : A | B 2 images | 1 image noire, moment dans B → une image de B, « best_available » ; refusé : une image de A", () => {
    const list = Array.from({ length: 40 }, (_, n) => (n < 37 ? scene(at30(n), 400, 100) : n < 39 ? scene(at30(n), n === 37 ? 120 : 90, 200, HASH_B) : scene(at30(n), 0, 0, HASH_A)));
    for (const at of [1.233, 1.267]) {
      const { frame: chosen, quality } = pickSharpMoment(list, at);
      assert.equal(quality, "best_available", String(at));
      assert.equal(chosen.colors[0], 200, `${at} : ${JSON.stringify(chosen)}`);
      assert.equal(chosen.timeSeconds, 1.233);
    }
    // Début de vidéo : X 2 images | Y 3 images | A, moment à 0 → une image de X.
    const opening = Array.from({ length: 40 }, (_, n) => (n < 2 ? scene(at30(n), 50, 30, HASH_B) : n < 5 ? scene(at30(n), 400, 160) : scene(at30(n), 400, 100, HASH_C)));
    const first = pickSharpMoment(opening, 0);
    assert.equal(first.quality, "best_available");
    assert.equal(first.frame.colors[0], 30);
    // Permis : A puis trois images seules à la toute fin (panoramique qui finit la vidéo) → une image nette de A.
    const panEnd = Array.from({ length: 40 }, (_, n) => (n < 37 ? scene(at30(n), 400, 100) : scene(at30(n), 5, n % 2 === 0 ? 30 : 230, n % 2 === 0 ? HASH_B : HASH_C)));
    const ended = pickSharpMoment(panEnd, 1.267);
    assert.equal(ended.quality, "sharp");
    assert.equal(ended.frame.colors[0], 100);
  });

  it("panoramique dont un morceau fait 2 images : moment dans ce morceau → la plus nette de ce morceau (« best_available ») ; moment dans les images seules → une image nette du plan qui les borde", () => {
    // A (net) | 3 images seules | 2 images liées | 3 images seules | B (net).
    const levels = [30, 230, 30, 160, 160, 230, 30, 230];
    const list = Array.from({ length: 70 }, (_, n) => {
      if (n < 45) return scene(at30(n), 400, 100, HASH_A);
      if (n < 53) return scene(at30(n), n === 49 ? 8 : 4, levels[n - 45], n === 48 || n === 49 || n % 2 === 0 ? HASH_B : HASH_C);
      return scene(at30(n), 400, 60, HASH_A);
    });
    const inPair = pickSharpMoment(list, at30(48));
    assert.equal(inPair.quality, "best_available");
    assert.equal(inPair.frame.timeSeconds, Math.round(at30(49) * 1000) / 1000);
    // Images seules bordées par A d'un côté (le morceau de 2 images n'est jamais joint) → une image de A.
    const early = pickSharpMoment(list, at30(46));
    assert.equal(early.quality, "sharp");
    assert.equal(early.frame.colors[0], 100);
    const late = pickSharpMoment(list, at30(51));
    assert.equal(late.quality, "sharp");
    assert.equal(late.frame.colors[0], 60);
  });

  it("images seules bordées seulement par un plan noir : jamais « sharp » (comparées à rien) ; permis : bordées par un plan texturé → « sharp »", () => {
    // 8 images noires | 6 images seules floues (panoramique filé, netteté 5) | 2 images liées.
    const levelOf = (/** @type {number} */ n) => ((n - 7) * 41) % 256;
    const blackThenPan = (/** @type {number} */ blackSharpness) =>
      Array.from({ length: 16 }, (_, n) => {
        if (n < 8) return scene(at30(n), blackSharpness, 0);
        if (n < 14) return scene(at30(n), 5, levelOf(n));
        return scene(at30(n), 400, 250);
      });
    const list = blackThenPan(0);
    for (const n of [8, 10, 12]) {
      const { frame: chosen, quality } = pickSharpMoment(list, at30(n));
      assert.equal(quality, "best_available", `ancre ${n}`);
      assert.equal(chosen.timeSeconds, Math.round(at30(n) * 1000) / 1000, `ancre ${n}`);
    }
    // Même liste coupée à la fin de la vidéo (les images seules touchent la fin).
    const ended = list.slice(0, 14);
    for (const n of [9, 13]) {
      const { frame: chosen, quality } = pickSharpMoment(ended, at30(n));
      assert.equal(quality, "best_available", `fin, ancre ${n}`);
      assert.equal(chosen.timeSeconds, Math.round(at30(n) * 1000) / 1000, `fin, ancre ${n}`);
    }
    // Noir (4+) | une image texturée seule | noir (4+) : les deux noirs ne sont pas coupés l'un de l'autre.
    const flash = Array.from({ length: 13 }, (_, n) => (n === 6 ? scene(at30(n), 5, 200, HASH_C) : scene(at30(n), 0, 0)));
    const lone = pickSharpMoment(flash, at30(6));
    assert.equal(lone.quality, "best_available");
    assert.equal(lone.frame.colors[0], 200);
    // Permis : le même plan d'ouverture, mais texturé (netteté 8 : les images seules à 5 en atteignent 60 %) → « sharp ».
    const textured = pickSharpMoment(blackThenPan(8), at30(10));
    assert.equal(textured.quality, "sharp");
    const lit = pickSharpMoment(
      flash.map((f, n) => (n === 6 ? f : { ...f, sharpness: 8 })),
      at30(6),
    );
    assert.equal(lit.quality, "sharp");
  });

  it("propriété, 600 listes d'images générées (graine fixe) : une image « sharp » ou « best_available » est dans le morceau de l'ancre, ou n'en est séparée que par des images seules (l'ancre comprise)", () => {
    // Générateur congruentiel à graine fixe : mêmes listes à chaque essai.
    let seed = 0x4a3;
    const next = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 2 ** 32;
    };
    const pick = (/** @type {readonly any[]} */ values) => values[Math.floor(next() * values.length)];
    const LEVELS = [20, 90, 160, 230];
    const HASHES = [HASH_A, HASH_B, HASH_C];
    let crossed = 0;
    let shortHome = 0;
    for (let round = 0; round < 600; round += 1) {
      /** @type {ReturnType<typeof scene>[]} */
      const list = [];
      let level = -1;
      while (list.length < 20 + Math.floor(next() * 40)) {
        const length = pick([1, 1, 1, 1, 1, 1, 2, 2, 3, 3, 4, 6, 10, 20]);
        level = pick(LEVELS.filter((value) => value !== level));
        const hash = pick(HASHES);
        const sharpness = pick([0.5, 5, 60, 100, 400, 1000]);
        for (let k = 0; k < length; k += 1) list.push(scene(at30(list.length), pick([sharpness, sharpness, pick([0.5, 5, 60, 400, 1000])]), level, hash));
      }
      const atSeconds = Math.round(next() * (list.length + 3)) / 30;
      // Morceaux et ancre recalculés comme le service les voit.
      const pieceOf = [0];
      for (let n = 1; n < list.length; n += 1) pieceOf.push(pieceOf[n - 1] + (isCut(list[n - 1], list[n]) ? 1 : 0));
      const sizes = pieceOf.reduce((counts, piece) => ((counts[piece] = (counts[piece] ?? 0) + 1), counts), /** @type {number[]} */ ([]));
      let anchor = 0;
      for (let n = 0; n < list.length; n += 1) if (list[n].timeSeconds <= atSeconds + 0.001) anchor = n;
      const home = pieceOf[anchor];
      const homeBlank = list.every((f, n) => pieceOf[n] !== home || f.sharpness < 2);
      if (sizes[home] > 1) shortHome += sizes[home] < 4 ? 1 : 0;
      /** @type {{ frame: ReturnType<typeof scene>, quality: string } | undefined} */
      let result;
      try {
        result = pickSharpMoment(list, atSeconds);
      } catch (error) {
        assert.equal(/** @type {any} */ (error).detail, "blank_moment", `liste ${round}`);
        assert.ok(homeBlank, `liste ${round} : blank_moment alors que le morceau de l'ancre est texturé`);
        continue;
      }
      const index = list.indexOf(result.frame);
      assert.ok(index >= 0, `liste ${round}`);
      const piece = pieceOf[index];
      if (piece === home) continue;
      const low = Math.min(piece, home);
      const high = Math.max(piece, home);
      let throughSingles = sizes[home] === 1;
      for (let between = low + 1; between < high; between += 1) throughSingles &&= sizes[between] === 1;
      if (throughSingles) {
        crossed += 1;
        continue;
      }
      // Seule exception, déjà en place : morceau de l'ancre tout uni (le membre voyait un écran noir) → l'image texturée la plus proche, « best_available ».
      assert.ok(homeBlank, `liste ${round} : ancre dans un morceau de ${sizes[home]} images, image rendue d'un autre morceau à travers un morceau de plusieurs images (${result.quality})`);
      assert.equal(result.quality, "best_available", `liste ${round}`);
    }
    // Les deux familles sont bien couvertes : des passages franchis (images seules) et des ancres dans des morceaux de 2-3 images.
    assert.ok(crossed > 10, `passages franchis : ${crossed}`);
    assert.ok(shortHome > 50, `ancres dans un morceau de 2-3 images : ${shortHome}`);
  });
});

describe("règle v2 : arguments des deux passes", () => {
  const input = { url: "http://127.0.0.1:43123/0123456789abcdef0123456789abcdef.mp4", protocolWhitelist: "http,tcp" };
  const valuesOf = (/** @type {string[]} */ args, /** @type {string} */ flag) => args.flatMap((arg, index) => (arg === flag ? [args[index + 1]] : []));

  it("passe 1 : fenêtre de 1,5 s avant à 1,0 s après, 96 px seulement, 84 images au plus, sortie unique pipe:1, mêmes protections", () => {
    const args = momentScanArgs({ input, atSeconds: 10 });
    const at = (/** @type {string} */ flag) => args[args.indexOf(flag) + 1];
    assert.ok(args.indexOf("-ss") >= 0 && args.indexOf("-ss") < args.indexOf("-i"));
    assert.equal(at("-ss"), "8.5");
    assert.equal(at("-t"), "2.5");
    assert.deepEqual(valuesOf(args, "-frames:v"), ["84"]);
    assert.equal(at("-protocol_whitelist"), "http,tcp");
    assert.equal(at("-f"), "mp4");
    assert.equal(at("-threads"), "1");
    assert.ok(args.includes("-rw_timeout"));
    assert.ok(at("-filter_complex").includes("scale=96:96:flags=area,format=rgb24"));
    // Refusé : aucun JPEG, aucune image en 1 280 px, aucun fichier, ni images clés seules.
    assert.ok(!args.includes("mjpeg"));
    assert.ok(!at("-filter_complex").includes("1280"));
    assert.deepEqual(args.filter((arg) => /^pipe:|^\/|\.(?:jpe?g|png)$/i.test(arg)), ["pipe:1"]);
    assert.ok(!args.includes("-skip_frame"));
    // Seul tri : par le temps (32 ms), qui garde toutes les images à 30 images/s (vérifié avec le vrai ffmpeg).
    assert.ok(!at("-filter_complex").includes("mod(n,"));
    // Départ jamais avant 0 ; fenêtre bornée au début de la vidéo.
    assert.equal(momentScanStart(0.4), 0);
    const early = momentScanArgs({ input, atSeconds: 0.4 });
    assert.equal(early[early.indexOf("-ss") + 1], "0");
    assert.equal(early[early.indexOf("-t") + 1], "1.4");
  });

  it("passe 1 : images espacées d'au moins 32 ms d'après leurs instants réels, jamais d'après la cadence annoncée ; 2,5 s n'en font jamais plus de 84", () => {
    const args = momentScanArgs({ input, atSeconds: 10 });
    const filter = args[args.indexOf("-filter_complex") + 1];
    // Permis : sélection par le temps, sauf de 34 ms avant à 1 ms après le moment (1,5 s après le départ), où tout est gardé.
    assert.equal(MOMENT_V2_MIN_SPACING_SECONDS, 0.032);
    assert.equal(MOMENT_V2_KEEP_BEFORE_SECONDS, 0.034);
    assert.ok(filter.includes("select='isnan(prev_selected_t)+gte(t-prev_selected_t,0.032)+between(t,1.466,1.501)'"), filter);
    // 30 images/s (33,3 ms) : toutes gardées. 2,5 s : 46 images à 32 ms avant le bout gardé, 32 après, et dedans
    // (35 ms) 5 au plus jusqu'à 120 images/s : 83, sous le plafond.
    assert.ok(1 / 30 >= MOMENT_V2_MIN_SPACING_SECONDS);
    const keepWidth = MOMENT_V2_KEEP_BEFORE_SECONDS + 0.001;
    const lead = MOMENT_V2_LEAD_SECONDS - MOMENT_V2_KEEP_BEFORE_SECONDS;
    const trail = MOMENT_V2_TRAIL_SECONDS - 0.001;
    const bound = (/** @type {number} */ rate) => Math.floor(lead / MOMENT_V2_MIN_SPACING_SECONDS) + 1 + Math.floor(keepWidth * rate + 1e-9) + 1 + Math.floor(trail / MOMENT_V2_MIN_SPACING_SECONDS) + 1;
    assert.equal(bound(120), 83);
    assert.ok(bound(120) <= MOMENT_V2_MAX_FRAMES && bound(60) <= MOMENT_V2_MAX_FRAMES);
    // Toute image écartée l'est à moins de 32 ms de la précédente, donc l'image à l'écran est à moins de 32 ms du moment : couverte.
    assert.ok(MOMENT_V2_KEEP_BEFORE_SECONDS > MOMENT_V2_MIN_SPACING_SECONDS);
    // Départ à 0 (moment à 0,4 s) : le bout gardé suit l'instant relatif.
    const early = momentScanArgs({ input, atSeconds: 0.4 });
    assert.ok(early[early.indexOf("-filter_complex") + 1].includes("+between(t,0.366,0.401)'"));
    // Refusé : un tri par le temps seul, qui peut écarter l'image à l'écran (à 60 images/s, une sur deux).
    assert.ok(!filter.includes("select='isnan(prev_selected_t)+gte(t-prev_selected_t,0.032)'"), filter);
    // Refusé : un tri par numéro d'image, qui se fie à la cadence de yt-dlp.
    assert.ok(!filter.includes("mod(n,"));
    // La cadence annoncée ne change rien.
    assert.deepEqual(momentScanArgs(/** @type {any} */ ({ input, atSeconds: 10, fps: 120 })), args);
  });

  it("passe 2 : UNE image, -ss AVANT -i à 5 ms avant l'image choisie (jamais sous 0), 1 280 px au plus, -q:v 2, sortie pipe:1", () => {
    const args = exactFrameArgs({ input, atSeconds: 70 / 30 });
    const at = (/** @type {string} */ flag) => args[args.indexOf(flag) + 1];
    assert.ok(args.indexOf("-ss") >= 0 && args.indexOf("-ss") < args.indexOf("-i"));
    assert.equal(at("-ss"), "2.328");
    assert.deepEqual(valuesOf(args, "-frames:v"), ["1"]);
    assert.equal(at("-q:v"), "2");
    assert.equal(at("-c:v"), "mjpeg");
    assert.ok(at("-filter_complex").includes("min(1280,iw)"));
    assert.equal(at("-protocol_whitelist"), "http,tcp");
    assert.equal(at("-f"), "mp4");
    assert.deepEqual(args.filter((arg) => /^pipe:|^\/|\.(?:jpe?g|png)$/i.test(arg)), ["pipe:1"]);
    assert.equal(exactFrameArgs({ input, atSeconds: 0.002 })[exactFrameArgs({ input, atSeconds: 0.002 }).indexOf("-ss") + 1], "0");
  });

  it("v1 inchangée : momentArgs garde sa fenêtre d'une seconde et ses deux sorties", () => {
    const args = momentArgs({ input, atSeconds: 3.2 });
    assert.equal(args[args.indexOf("-ss") + 1], "2.7");
    assert.equal(args[args.indexOf("-t") + 1], "1");
    assert.deepEqual(valuesOf(args, "-frames:v"), ["32", "32"]);
  });
});

describe("réglage MOMENT_SHARP_SELECTION (config.js)", () => {
  const SECRET = "b".repeat(40);
  it("permis : seule la valeur exacte « true » allume la règle v2", () => {
    assert.equal(readConfig({ VIDEO_WORKER_SECRET: SECRET, MOMENT_SHARP_SELECTION: "true" }).momentSharpSelection, true);
  });
  it("refusé : absent, « 1 », « TRUE », « True », « true » avec des espaces, « yes », « false » → éteint", () => {
    assert.equal(readConfig({ VIDEO_WORKER_SECRET: SECRET }).momentSharpSelection, false);
    for (const value of ["1", "TRUE", "True", " true", "true ", "yes", "false", ""]) assert.equal(readConfig({ VIDEO_WORKER_SECRET: SECRET, MOMENT_SHARP_SELECTION: value }).momentSharpSelection, false, JSON.stringify(value));
  });
});

describe("POST /frames, image du moment : réglage éteint (v1) et allumé (v2)", () => {
  /** @type {Awaited<ReturnType<typeof startWorker>>} */
  let v1;
  /** @type {Awaited<ReturnType<typeof startWorker>>} */
  let v2;
  before(async () => {
    // Réglage posé avec « TRUE » (pas la valeur exacte) : éteint.
    v1 = await startWorker({ momentSharpSelection: readConfig({ MOMENT_SHARP_SELECTION: "TRUE" }).momentSharpSelection });
    v2 = await startWorker({ momentSharpSelection: readConfig({ MOMENT_SHARP_SELECTION: "true" }).momentSharpSelection });
  });
  after(async () => {
    await v1.stop();
    await v2.stop();
  });

  it("éteint : exactement l'extraction d'aujourd'hui, UNE passe ffmpeg (arguments de momentArgs) ; refusé : deux passes", async () => {
    const before = v1.records("ffmpeg").length;
    const result = await v1.frames({ ...tiktok("ok8"), atSeconds: 3.2 });
    assert.equal(result.status, 200);
    const calls = v1.records("ffmpeg").slice(before);
    assert.equal(calls.length, 1);
    const { args } = calls[0];
    assert.deepEqual(args, momentArgs({ input: { url: args[args.indexOf("-i") + 1], protocolWhitelist: "http,tcp" }, atSeconds: 3.2 }));
    const entry = v1.logs.at(-1);
    assert.equal(entry?.selection, "v1");
    assert.equal(entry?.quality, undefined);
    assert.equal(entry?.momentGapMs, undefined);
  });

  it("allumé : deux passes sur le même fichier servi (une seule récupération par yt-dlp), l'image exacte choisie, même contrat ; refusé : un champ en plus", async () => {
    const ffmpegBefore = v2.records("ffmpeg").length;
    const downloadsBefore = v2.records("yt-dlp").filter((entry) => entry.args.includes("--output")).length;
    const result = await v2.frames({ ...tiktok("ok8"), atSeconds: 3.2 });
    assert.equal(result.status, 200);
    assert.deepEqual(Object.keys(result.body).sort(), ["durationSeconds", "frames"]);
    assert.equal(result.body.durationSeconds, 8);
    assert.equal(result.body.frames.length, 1);
    const [image] = result.body.frames;
    assert.deepEqual(Object.keys(image).sort(), ["height", "jpegBase64", "timeSeconds", "width"]);
    // Image affichée à 3,2 s : la n° 96 de la vidéo, nette ; la passe 2 rend celle-là.
    assert.equal(image.timeSeconds, 3.2);
    assert.equal(fakeIndexOf(image.jpegBase64), 96);
    assert.notEqual(sceneOf(96), null);
    const calls = v2.records("ffmpeg").slice(ffmpegBefore);
    assert.equal(calls.length, 2);
    const [scan, exact] = calls.map((call) => call.args);
    assert.equal(scan[scan.indexOf("-ss") + 1], "1.7");
    assert.equal(scan[scan.indexOf("-t") + 1], "2.5");
    assert.equal(exact[exact.indexOf("-ss") + 1], "3.195");
    assert.equal(scan[scan.indexOf("-i") + 1], exact[exact.indexOf("-i") + 1], "même fichier servi pour les deux passes");
    assert.equal(v2.records("yt-dlp").filter((entry) => entry.args.includes("--output")).length, downloadsBefore + 1, "un seul téléchargement");
    // Rien sur le disque : des tuyaux seulement ; le fichier n'est plus servi après la réponse.
    for (const args of [scan, exact]) assert.deepEqual(args.filter((/** @type {string} */ arg) => /^pipe:|^\/|\.(?:jpe?g|png)$/i.test(arg)), ["pipe:1"]);
    await assert.rejects(fetch(exact[exact.indexOf("-i") + 1]));
  });

  it("journal en v2 : selection, quality et momentGapMs, jamais l'adresse ni l'instant", async () => {
    // Un seul plan (scénario « static ») : l'image affichée est jugée parmi celles de son plan → « sharp ».
    await v2.frames({ ...tiktok("static"), atSeconds: 3.217 });
    assert.equal(v2.logs.at(-1)?.selection, "v2");
    assert.equal(v2.logs.at(-1)?.quality, "sharp");
    // Plans de 3 images seulement (scénario « varied ») : rien à quoi comparer l'image affichée → jamais « sharp ».
    await v2.frames({ ...tiktok("ok8"), atSeconds: 3.217 });
    const entry = v2.logs.at(-1);
    assert.equal(entry?.selection, "v2");
    assert.equal(entry?.quality, "best_available");
    assert.equal(typeof entry?.momentGapMs, "number");
    // Un écart arrondi à 10 ms, d'une seconde au plus : jamais l'instant lui-même.
    assert.equal(/** @type {number} */ (entry?.momentGapMs) % 10, 0);
    assert.ok(/** @type {number} */ (entry?.momentGapMs) >= 0 && /** @type {number} */ (entry?.momentGapMs) <= 1000);
    const text = JSON.stringify(v2.logs);
    for (const forbidden of ["3.217", "3.2", "tiktok.com", "7000000000000000001"]) assert.ok(!text.includes(forbidden), forbidden);
    // Hors du mode « moment » : ni selection, ni quality.
    await v2.frames(tiktok("ok8"));
    assert.equal(v2.logs.at(-1)?.selection, undefined);
    assert.equal(v2.logs.at(-1)?.quality, undefined);
  });

  it("v2 : seconde toute noire → 422 unsupported (blank_moment), comme en v1 ; instant au-delà de la fin → la dernière image", async () => {
    const black = await v2.frames({ ...tiktok("black8"), atSeconds: 3 });
    assert.equal(black.status, 422);
    assert.deepEqual(black.body, { error: "unsupported" });
    assert.equal(v2.logs.at(-1)?.detail, "blank_moment");
    const end = await v2.frames({ ...tiktok("ok8"), atSeconds: 9 });
    assert.equal(end.status, 200);
    assert.ok(end.body.frames[0].timeSeconds > 6.9 && end.body.frames[0].timeSeconds <= 8, String(end.body.frames[0].timeSeconds));
  });
});
