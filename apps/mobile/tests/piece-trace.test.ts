import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MIN_CROP, WHOLE_IMAGE, isAdjustedCrop, isDefaultCrop, type Size } from "../src/lib/crop-geometry";
import {
  MAX_TRACE_POINTS,
  TAP_MAX_MS,
  TAP_MAX_TRAVEL,
  TRACE_START_MARGIN,
  TRACE_STEP,
  WHOLE_IMAGE_ZONE,
  classifyStroke,
  extendTrace,
  framePoints,
  isFrameTrace,
  outsidePath,
  roundedRectPath,
  smoothPath,
  toTracePoint,
  tracePath,
  traceShape,
  traceSurface,
  zoneFromCrop,
  zoneFromTrace,
  zoneReady,
  type TracePoint,
} from "../src/lib/piece-trace";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";

// Lot entourer la pièce : la personne entoure la pièce au doigt ; la zone
// envoyée reste un rectangle (celui qui englobe le tracé, avec une marge).

/** Une boucle (ellipse) de `count` points autour d'un centre, en proportions de l'image. */
function loop(cx: number, cy: number, rx: number, ry: number, count = 24): TracePoint[] {
  return Array.from({ length: count }, (_, index) => {
    const angle = (index / count) * Math.PI * 2;
    return { x: cx + rx * Math.cos(angle), y: cy + ry * Math.sin(angle) };
  });
}

// Image affichée sur 200 × 400 points : marge de 6 points = 0,03 de la largeur, 0,015 de la hauteur.
const display: Size = { width: 200, height: 400 };

// Tailles réelles de l'image à l'écran, en points : capture verticale sur
// « Lancer » (iPhone 15, iPhone SE), image d'une vidéo 9:16 sur Ciblage.
const CAPTURE: Size = { width: 165, height: 358 };
const CAPTURE_SE: Size = { width: 157, height: 280 };
const CIBLAGE: Size = { width: 230, height: 409 };
const IMAGES = [CAPTURE, CAPTURE_SE, CIBLAGE];

type Finger = { x: number; y: number };

/** Rejoue un geste comme le composant : chaque position du doigt (en points,
 * depuis le coin de l'image) passe par toTracePoint puis extendTrace. */
function replay(fingers: readonly Finger[], image: Size): readonly TracePoint[] {
  const box = { left: 0, top: 0, ...image };
  return fingers.reduce<readonly TracePoint[]>((trace, finger) => extendTrace(trace, toTracePoint(finger.x, finger.y, box), image), []);
}

/** Positions du doigt sur un arc d'ellipse (centre et rayons en points, angles
 * en degrés), avec un tremblement de `wobble` points. */
function arc(cx: number, cy: number, rx: number, ry: number, fromDeg: number, sweepDeg: number, count = 60, wobble = 0): Finger[] {
  return Array.from({ length: count + 1 }, (_, index) => {
    const angle = ((fromDeg + (sweepDeg * index) / count) * Math.PI) / 180;
    const shake = wobble * Math.sin(index * 1.7);
    return { x: cx + (rx + shake) * Math.cos(angle), y: cy + (ry + shake) * Math.sin(angle) };
  });
}

/** Balayage du pouce : arc de cercle de corde `chord` et de rayon `radius` (le
 * pouce pivote), parti de `start` dans la direction `angleDeg`, bombé d'un côté. */
function thumbSwipe(start: Finger, chord: number, radius: number, angleDeg: number, side: 1 | -1, count = 20): Finger[] {
  const angle = (angleDeg * Math.PI) / 180;
  const along = { x: Math.cos(angle), y: Math.sin(angle) };
  const normal = { x: -along.y * side, y: along.x * side };
  const half = Math.asin(chord / 2 / radius);
  const center = {
    x: start.x + (along.x * chord) / 2 + normal.x * radius * Math.cos(half),
    y: start.y + (along.y * chord) / 2 + normal.y * radius * Math.cos(half),
  };
  return Array.from({ length: count + 1 }, (_, index) => {
    const phi = -half + (2 * half * index) / count;
    return {
      x: center.x + radius * (Math.sin(phi) * along.x - Math.cos(phi) * normal.x),
      y: center.y + radius * (Math.sin(phi) * along.y - Math.cos(phi) * normal.y),
    };
  });
}

/** Aller de 150 points vers le haut, puis retour sans lever le doigt, décalé
 * de `gap` points au plus (au milieu du trajet). */
function goAndBack(gap: number): Finger[] {
  const go = Array.from({ length: 31 }, (_, index) => ({ x: 80, y: 250 - index * 5 }));
  const back = go.map((finger, index) => ({ x: finger.x + gap * Math.sin((index / 30) * Math.PI), y: finger.y })).reverse();
  return [...go, ...back];
}

/** Le pouce pousse la page en arc (comme thumbSwipe), puis revient sans se
 * lever sur `share` du trajet, à `gap` points au plus de son aller. */
function pushAndBack(start: Finger, chord: number, radius: number, angleDeg: number, side: 1 | -1, share: number, gap: number): Finger[] {
  const go = thumbSwipe(start, chord, radius, angleDeg, side);
  const steps = Math.max(1, Math.round((go.length - 1) * share));
  const angle = (angleDeg * Math.PI) / 180;
  const back = Array.from({ length: steps }, (_, index) => {
    const finger = go[go.length - 2 - index];
    const shift = gap * Math.sin((Math.PI * (index + 1)) / steps);
    return { x: finger.x - Math.sin(angle) * shift, y: finger.y + Math.cos(angle) * shift };
  });
  return [...go, ...back];
}

const kept = (fingers: readonly Finger[], image: Size) => zoneFromTrace(replay(fingers, image), image);

describe("cadre de l'IA déjà tracé (moment d'une vidéo choisi après l'analyse d'un lien)", () => {
  it("la zone garde le cadre de l'IA et le dessine comme un tour fermé, prêt à lancer", () => {
    const crop = { x: 0.2, y: 0.1, width: 0.5, height: 0.6 };
    const zone = zoneFromCrop(crop);
    expect(zone.crop).toEqual(crop);
    expect(zone.crop).not.toBe(crop);
    expect(zoneReady(zone)).toBe(true);
    expect(zone.trace).toEqual([
      { x: 0.2, y: 0.1 },
      { x: 0.7, y: 0.1 },
      { x: 0.7, y: 0.7 },
      { x: 0.2, y: 0.7 },
      { x: 0.2, y: 0.1 },
    ]);
    // Dessiné sur une image de 100 × 200 points : un rectangle fermé.
    expect(tracePath(zone.trace!, { left: 0, top: 0, width: 100, height: 200 }, true)).toBe("M20 20L70 20L70 140L20 140L20 20Z");
  });
});

describe("du doigt à l'image", () => {
  const box = { left: 20, top: 0, width: 200, height: 400 };

  it("un point touché devient une position dans l'image (proportions)", () => {
    expect(toTracePoint(120, 100, box)).toEqual({ x: 0.5, y: 0.25 });
  });

  it("le doigt sorti de l'image est ramené à son bord", () => {
    expect(toTracePoint(0, 450, box)).toEqual({ x: 0, y: 1 });
  });
});

describe("ce qui prend le doigt : l'image et une petite marge", () => {
  it("capture verticale : l'image et 16 points de chaque côté ; les bandes vides au-delà font défiler la page", () => {
    // Cadre de 345 × 358 points, image de 165 points de large au milieu (iPhone 15).
    const image = { left: 90, top: 0, width: 165, height: 358 };
    expect(traceSurface(image, { width: 345, height: 358 })).toEqual({ left: 90 - TRACE_START_MARGIN, top: 0, width: 165 + 2 * TRACE_START_MARGIN, height: 358 });
  });

  it("photo en largeur : jamais hors du cadre", () => {
    const image = { left: 0, top: 50, width: 345, height: 258 };
    expect(traceSurface(image, { width: 345, height: 358 })).toEqual({ left: 0, top: 34, width: 345, height: 290 });
  });
});

describe("tracé simplifié : jamais des milliers de points", () => {
  it("un point trop proche du précédent est ignoré, sans nouvel objet ; un point plus loin est gardé", () => {
    const start: readonly TracePoint[] = [{ x: 0.5, y: 0.5 }];
    // 1 point écran : ignoré.
    expect(extendTrace(start, { x: 0.505, y: 0.5 }, display)).toBe(start);
    // TRACE_STEP points écran ou plus : gardé.
    expect(extendTrace(start, { x: 0.5 + TRACE_STEP / display.width, y: 0.5 }, display)).toHaveLength(2);
  });

  it("des milliers de mouvements (25 tours de doigt) : au plus MAX_TRACE_POINTS points, le premier gardé", () => {
    let trace: readonly TracePoint[] = [];
    for (let move = 0; move < 5000; move += 1) {
      const angle = (move / 200) * Math.PI * 2;
      trace = extendTrace(trace, { x: 0.5 + 0.3 * Math.cos(angle), y: 0.5 + 0.3 * Math.sin(angle) }, display);
    }
    expect(trace.length).toBeLessThanOrEqual(MAX_TRACE_POINTS);
    expect(trace.length).toBeGreaterThan(MAX_TRACE_POINTS / 3);
    expect(trace[0]).toEqual({ x: 0.8, y: 0.5 });
  });

  it("réduit de moitié quand il déborde, en gardant le dernier point", () => {
    const full = Array.from({ length: MAX_TRACE_POINTS }, (_, index) => ({ x: (index % 2) * 0.5, y: index / MAX_TRACE_POINTS }));
    const reduced = extendTrace(full, { x: 0.9, y: 0.9 }, display);
    expect(reduced.length).toBe(MAX_TRACE_POINTS / 2 + 1);
    expect(reduced[0]).toEqual(full[0]);
    expect(reduced.at(-1)).toEqual({ x: 0.9, y: 0.9 });
  });
});

describe("zone envoyée : le rectangle qui englobe le tracé", () => {
  it("avec une petite marge, la même en points sur chaque côté", () => {
    // Boucle de 40 points de rayon : x de 0,3 à 0,7, y de 0,4 à 0,6.
    const zone = zoneFromTrace(loop(0.5, 0.5, 0.2, 0.1), display)!;
    expect(zone.x).toBeCloseTo(0.27);
    expect(zone.width).toBeCloseTo(0.46);
    expect(zone.y).toBeCloseTo(0.385);
    expect(zone.height).toBeCloseTo(0.23);
  });

  it("bornée à l'image quand la pièce touche un bord", () => {
    const zone = zoneFromTrace(loop(0.12, 0.93, 0.1, 0.06), display)!;
    expect(zone.x).toBe(0);
    expect(zone.width).toBeCloseTo(0.25);
    expect(zone.y).toBeCloseTo(0.855);
    expect(zone.y + zone.height).toBe(1);
  });

  it("jamais plus petite que MIN_CROP : une boucle plate (240 × 20 points, une ceinture) est élargie autour de son milieu", () => {
    const square: Size = { width: 400, height: 400 };
    const zone = zoneFromTrace(loop(0.5, 0.5, 0.3, 0.025), square)!;
    expect(zone.height).toBeCloseTo(MIN_CROP);
    expect(zone.y + zone.height / 2).toBeCloseTo(0.5);
    expect(zone.width).toBeCloseTo(0.63);
  });

  it("élargie sans sortir de l'image, contre un bord", () => {
    const zone = zoneFromTrace(loop(0.5, 0.97, 0.3, 0.025), { width: 400, height: 400 })!;
    expect(zone.height).toBeCloseTo(MIN_CROP);
    expect(zone.y + zone.height).toBeCloseTo(1);
  });

  it("une boucle autour de toute l'image : l'image entière, comptée comme non ajustée", () => {
    const zone = zoneFromTrace(
      [
        { x: 0.01, y: 0.01 },
        { x: 0.99, y: 0.01 },
        { x: 0.99, y: 0.99 },
        { x: 0.01, y: 0.99 },
        { x: 0.01, y: 0.03 },
      ],
      display
    );
    expect(zone).toEqual(WHOLE_IMAGE);
    expect(isAdjustedCrop(zone)).toBe(false);
  });
});

describe("un tour, même imparfait, est retenu", () => {
  it("boucles de 360°, 330° et 300° (un « C », même allongé et commencé sur le côté)", () => {
    for (const image of IMAGES) {
      const cx = image.width / 2;
      const cy = image.height / 2;
      expect(kept(arc(cx, cy, 40, 55, -90, 360), image)).not.toBeNull();
      expect(kept(arc(cx, cy, 40, 55, 20, -330), image)).not.toBeNull();
      // Ovale deux fois plus haut que large, commencé sur le côté : la fin
      // revient à 0,69 de la plus grande distance au départ.
      expect(kept(arc(cx, cy, 30, 60, 0, 300), image)).not.toBeNull();
    }
  });

  it("un tour qui dépasse son départ (420° à 540°), fait deux fois, tremblé, ou rapide (8 points)", () => {
    for (const image of IMAGES) {
      const cx = image.width / 2;
      const cy = image.height / 2;
      for (const sweep of [420, 480, 540, 720]) expect(kept(arc(cx, cy, 40, 55, 0, sweep, 90), image)).not.toBeNull();
      expect(kept(arc(cx, cy, 45, 60, 30, 365, 80, 4), image)).not.toBeNull();
      expect(kept(arc(cx, cy, 35, 50, 0, 360, 8), image)).not.toBeNull();
    }
  });

  it("une boucle qui déborde de l'image, ou qui fait le tour de presque toute l'image", () => {
    for (const image of IMAGES) {
      const zone = kept(arc(10, image.height / 2, 45, 50, 0, 360), image)!;
      expect(zone.x).toBe(0);
      expect(kept(arc(image.width / 2, image.height / 2, image.width * 0.5, image.height * 0.5, 200, 360, 80), image)).toEqual(WHOLE_IMAGE);
    }
  });
});

describe("taille minimale : 24 points de large ou de haut (décision), pas d'aire", () => {
  it("petites pièces retenues : rond de 24 et 26 points, lunettes (40 × 14), ovale de 60 × 12, ceinture (160 × 20)", () => {
    for (const image of IMAGES) {
      const cx = image.width / 2;
      const cy = image.height / 2;
      expect(kept(arc(cx, cy, 12, 12, 0, 360, 30), image)).not.toBeNull();
      expect(kept(arc(cx, cy, 13, 13, 0, 360, 30), image)).not.toBeNull();
      expect(kept(arc(cx, cy * 0.6, 20, 7, 0, 360, 30), image)).not.toBeNull();
      expect(kept(arc(cx, cy, 30, 6, 0, 360, 36), image)).not.toBeNull();
      expect(kept(arc(cx, cy, 80, 10, 90, 360, 60), image)).not.toBeNull();
    }
  });

  it("refusé : un rond de 20 points, ou une toute petite boucle", () => {
    for (const image of IMAGES) expect(kept(arc(image.width / 2, image.height / 2, 10, 10, 0, 360, 24), image)).toBeNull();
    expect(zoneFromTrace(loop(0.5, 0.5, 5 / display.width, 5 / display.height), display)).toBeNull();
  });
});

describe("tracé non retenu : il n'entoure rien", () => {
  it("un simple toucher (un ou deux points)", () => {
    expect(zoneFromTrace([{ x: 0.5, y: 0.5 }], display)).toBeNull();
    expect(zoneFromTrace([{ x: 0.5, y: 0.5 }, { x: 0.51, y: 0.5 }], display)).toBeNull();
  });

  it("un trait, même long et en diagonale, ou un aller-retour, même tremblé", () => {
    const line = Array.from({ length: 30 }, (_, index) => ({ x: 0.1 + index * 0.02, y: 0.1 + index * 0.025 }));
    expect(zoneFromTrace(line, display)).toBeNull();
    expect(zoneFromTrace([...line, ...[...line].reverse()], display)).toBeNull();
    // Aller de 150 points vers le haut, retour décalé de 2 points au plus.
    expect(kept(goAndBack(2), CAPTURE)).toBeNull();
  });

  it("un demi-tour « ( » : la personne doit refaire un tour complet (avant : la moitié de la pièce)", () => {
    for (const image of IMAGES) expect(kept(arc(image.width / 2, image.height / 2, 30, 40, 90, 180, 30), image)).toBeNull();
  });

  it("taille d'affichage encore inconnue : rien n'est retenu", () => {
    expect(zoneFromTrace(loop(0.5, 0.5, 0.2, 0.1), { width: 0, height: 0 })).toBeNull();
  });
});

describe("un balayage pour faire défiler la page n'entoure rien", () => {
  it("le cas relevé : arc de 150 points de corde et 300 de rayon sur une capture verticale (avant : zone de 13 % × 45 %)", () => {
    expect(kept(thumbSwipe({ x: 90, y: 300 }, 150, 300, -90, 1), CAPTURE)).toBeNull();
  });

  it("arcs du pouce de 100 à 260 points, rayons de 200 à 650, dans toutes les directions, sur les trois tailles d'image", () => {
    for (const image of IMAGES)
      for (const chord of [100, 150, 200, 260])
        for (const radius of [200, 300, 450, 650])
          for (let angle = 0; angle < 360; angle += 30)
            for (const side of [1, -1] as const) expect(kept(thumbSwipe({ x: image.width / 2, y: image.height / 2 }, chord, radius, angle, side), image)).toBeNull();
  });

  it("tirés au hasard, partis de n'importe où sur l'image : moins de 1 % retenus (restent quelques balayages très courbés, partis d'un bord, qui ont la forme d'un quart d'arc)", () => {
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (const image of IMAGES) {
      let retained = 0;
      for (let draw = 0; draw < 2000; draw += 1) {
        const start = { x: random() * image.width, y: random() * image.height };
        if (kept(thumbSwipe(start, 100 + random() * 160, 200 + random() * 450, random() * 360, random() < 0.5 ? 1 : -1), image)) retained += 1;
      }
      expect(retained / 2000).toBeLessThan(0.01);
    }
  });
});

describe("un aller-retour du pouce (pousser la page puis revenir sans lever le doigt) n'entoure rien", () => {
  it("retour à 2, 3,5 ou 5 points de l'aller (avant : une bande de 12 % × 45 % remplaçait la pièce entourée)", () => {
    for (const image of IMAGES) for (const gap of [2, 3.5, 5]) expect(kept(goAndBack(gap), image)).toBeNull();
  });

  it("le cas relevé : poussée en arc de 150 points (rayon 350), retour de 135 points à 4 points de l'aller (avant : 12 % × 45 %, 13 % × 58 % sur iPhone SE)", () => {
    for (const image of [CAPTURE, CAPTURE_SE]) expect(kept(pushAndBack({ x: image.width / 2, y: image.height * 0.8 }, 150, 350, -90, 1, 0.9, 4), image)).toBeNull();
  });

  it("une boucle de 240 × 4 points (la forme d'un aller-retour décalé de 4 points) : trop fine, même assez grande", () => {
    expect(zoneFromTrace(loop(0.5, 0.5, 0.3, 0.005), { width: 400, height: 400 })).toBeNull();
  });

  it("tirés au hasard (poussée de 100 à 220 points en arc, retour sur 30 à 100 % du trajet, à 2 à 6 points de l'aller) : moins de 1 % retenus", () => {
    let seed = 11;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (const image of IMAGES) {
      let retained = 0;
      for (let draw = 0; draw < 2000; draw += 1) {
        const start = { x: random() * image.width, y: random() * image.height };
        const angle = (random() < 0.5 ? -90 : 90) + (random() - 0.5) * 30;
        const gap = (2 + 4 * random()) * (random() < 0.5 ? 1 : -1);
        if (kept(pushAndBack(start, 100 + random() * 120, 250 + random() * 400, angle, random() < 0.5 ? 1 : -1, 0.3 + 0.7 * random(), gap), image)) retained += 1;
      }
      expect(retained / 2000).toBeLessThan(0.01);
    }
  });
});

describe("pièce coupée par le bord : le bord referme le tour", () => {
  it("une arche posée sur le bord bas, partie du bord et arrêtée juste au-dessus", () => {
    for (const image of IMAGES) {
      const fingers = arc(image.width / 2, image.height, 50, 60, 180, 180, 40);
      fingers[fingers.length - 1] = { x: fingers.at(-1)!.x, y: image.height - 8 };
      const zone = kept(fingers, image)!;
      expect(zone.y + zone.height).toBeCloseTo(1);
    }
  });

  it("un quart d'arc autour d'une pièce dans un coin", () => {
    for (const image of IMAGES) {
      const zone = kept(arc(image.width, 0, 60, 70, 180, -90, 30), image)!;
      expect(zone.x + zone.width).toBeCloseTo(1);
      expect(zone.y).toBe(0);
    }
  });

  it("pas retenus : un balayage qui longe un bord, qui coupe un coin presque droit, ou qui traverse l'image d'un bord à l'autre", () => {
    for (const image of IMAGES) {
      // Le long du bord droit, parti dans la marge (ramené au bord), bombé vers l'intérieur.
      expect(kept(thumbSwipe({ x: image.width + 6, y: image.height - 20 }, 220, 500, -90, 1), image)).toBeNull();
      // Du bas vers le bord droit, presque en ligne droite.
      expect(kept(thumbSwipe({ x: image.width - 90, y: image.height - 6 }, 150, 600, -45, 1), image)).toBeNull();
      // D'un bord à l'autre (côtés opposés).
      expect(kept(thumbSwipe({ x: 2, y: image.height / 2 }, image.width + 40, 400, 0, 1), image)).toBeNull();
    }
  });
});

describe("« Lancer » et « zone ajustée »", () => {
  it("« Lancer » attend une zone : entourée, ou l'image entière", () => {
    expect(zoneReady(null)).toBe(false);
    expect(zoneReady(WHOLE_IMAGE_ZONE)).toBe(true);
    const crop = zoneFromTrace(loop(0.5, 0.5, 0.2, 0.1), display)!;
    expect(zoneReady({ crop, trace: loop(0.5, 0.5, 0.2, 0.1) })).toBe(true);
  });

  it("« zone ajustée » = la pièce entourée ; l'image entière ou l'ancienne zone par défaut : non", () => {
    expect(isAdjustedCrop(zoneFromTrace(loop(0.5, 0.5, 0.2, 0.1), display))).toBe(true);
    expect(isDefaultCrop(WHOLE_IMAGE_ZONE.crop)).toBe(true);
    expect(isAdjustedCrop(WHOLE_IMAGE_ZONE.crop)).toBe(false);
    expect(isAdjustedCrop({ x: 0.15, y: 0.15, width: 0.7, height: 0.7 })).toBe(false);
    expect(isAdjustedCrop(null)).toBe(false);
  });
});

describe("dessin du tracé et de l'extérieur assombri", () => {
  const box = { left: 10, top: 20, width: 100, height: 200 };

  it("le tracé en points du cadre ; une fois retenu, refermé s'il s'arrête en revenant vers son départ (un « C »)", () => {
    const c = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
      { x: 0, y: 0.3 },
    ];
    expect(tracePath(c, box, false)).toBe("M10 20L110 20L110 220L10 220L10 80");
    expect(tracePath(c, box, true)).toBe("M10 20L110 20L110 220L10 220L10 80Z");
    expect(tracePath([{ x: 1 / 3, y: 0 }], box, true)).toBe("M43.3 20");
  });

  it("laissé ouvert s'il a déjà dépassé son départ, ou s'il s'appuie sur le bord (pas de trait en travers de la pièce)", () => {
    const beyond = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
      { x: 0, y: 0 },
      { x: 0.5, y: 0 },
    ];
    expect(tracePath(beyond, box, true)).not.toMatch(/Z$/);
    // Quart d'arc autour d'une pièce dans le coin en haut à gauche.
    const corner = [
      { x: 0.5, y: 0 },
      { x: 0.433, y: 0.125 },
      { x: 0.25, y: 0.2165 },
      { x: 0, y: 0.25 },
    ];
    expect(tracePath(corner, box, true)).toBe("M60 20L53.3 45L35 63.3L10 70");
  });

  it("tout le cadre moins la zone (deux rectangles, règle « evenodd »)", () => {
    expect(outsidePath({ x: 0.25, y: 0.25, width: 0.5, height: 0.5 }, box, { width: 120, height: 240 })).toBe("M0 0h120v240h-120ZM35 70h50v100h-50Z");
  });
});

describe("textes du tracé", () => {
  it("consigne au doigt ou à la souris, message d'un tracé non retenu, bouton « Utiliser toute l'image »", () => {
    expect(fr.targeting.instruction.finger).toBe("Entourez la pièce avec votre doigt");
    expect(fr.targeting.instruction.mouse).toBe("Entourez la pièce avec la souris ou le doigt");
    expect(fr.targeting.wholeImage).toBe("Utiliser toute l'image");
    // Juste dans tous les cas de refus : toucher, trait, balayage, boucle trop petite ou pas refermée.
    expect(fr.targeting.tooSmall).toBe("Faites un tour complet, un peu plus large que la pièce.");
    expect(en.targeting.tooSmall).toBe("Draw a full loop, a little wider than the piece.");
    expect(en.targeting.instruction.finger).toBe("Circle the piece with your finger");
    expect(en.targeting.wholeImage).toBe("Use the whole image");
  });

  it("VoiceOver : la consigne, puis le bouton à toucher (espaces insécables dans « »)", () => {
    expect(fr.crop.hint(fr.targeting.instruction.finger, fr.targeting.wholeImage)).toBe(
      "Entourez la pièce avec votre doigt, ou touchez « Utiliser toute l'image »."
    );
    expect(en.crop.hint(en.targeting.instruction.finger, en.targeting.wholeImage)).toBe("Circle the piece with your finger, or tap “Use the whole image”.");
  });

  it("plus aucun texte ne parle de faire glisser le cadre ou ses coins, ni d'essayer un autre cadre", () => {
    for (const text of [fr.targeting.caption, fr.crop.hint("x", "y"), fr.launch.frameHint, fr.result.noPriceText]) expect(text).not.toMatch(/cadre|coins/);
    for (const text of [en.targeting.caption, en.crop.hint("x", "y"), en.launch.frameHint, en.result.noPriceText]) expect(text).not.toMatch(/frame|corners/i);
  });
});

// Lot « entourer en poudre » : la lumière suit la forme tracée (plus le
// rectangle), le dessin seul change ; la zone envoyée reste celle de
// zoneFromTrace (tous les tests ci-dessus, inchangés).
describe("la forme éclairée : le tracé refermé, sans queue", () => {
  const at = (image: Size) => ({ left: 10, top: 20, ...image });
  const near = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

  it("un tour qui dépasse son départ est coupé à son retour (permis) : plus de queue", () => {
    for (const image of IMAGES) {
      const trace = replay(arc(image.width / 2, image.height / 2, 40, 55, 0, 480, 90), image);
      const shape = traceShape(trace, at(image))!;
      expect(shape).not.toBeNull();
      expect(shape.length).toBeLessThan(trace.length);
      // Le dernier point gardé est le retour vers le départ.
      expect(near(shape[shape.length - 1], shape[0])).toBeLessThan(10);
      expect(shape[0]).toEqual(framePoints(trace, at(image))[0]);
    }
  });

  it("un « C » de 300° est gardé entier, refermé par le dessin", () => {
    for (const image of IMAGES) {
      const trace = replay(arc(image.width / 2, image.height / 2, 30, 60, 0, 300), image);
      const shape = traceShape(trace, at(image))!;
      expect(shape).toHaveLength(trace.length);
      expect(smoothPath(shape, true)).toMatch(/Z$/);
    }
  });

  it("pièce au bord d'un côté : refermée par le bord (la corde le long du bas)", () => {
    for (const image of IMAGES) {
      const fingers = arc(image.width / 2, image.height, 50, 60, 180, 180, 40);
      fingers[fingers.length - 1] = { x: fingers.at(-1)!.x, y: image.height - 8 };
      const trace = replay(fingers, image);
      const shape = traceShape(trace, at(image))!;
      expect(shape).toEqual(framePoints(trace, at(image)));
    }
  });

  it("pièce dans un coin : la forme reçoit le point du coin", () => {
    for (const image of IMAGES) {
      const trace = replay(arc(image.width, 0, 60, 70, 180, -90, 30), image);
      const shape = traceShape(trace, at(image))!;
      expect(shape).toHaveLength(trace.length + 1);
      expect(shape[shape.length - 1]).toEqual({ x: 10 + image.width, y: 20 });
    }
  });

  it("le cadre de l'IA passe tel quel ; un tracé au doigt n'est jamais pris pour lui", () => {
    const zone = zoneFromCrop({ x: 0.2, y: 0.3, width: 0.4, height: 0.3 });
    expect(isFrameTrace(zone.trace!)).toBe(true);
    expect(traceShape(zone.trace!, at(CIBLAGE))).toEqual(framePoints(zone.trace!, at(CIBLAGE)));
    expect(isFrameTrace(replay(arc(100, 200, 40, 55, 0, 360, 4), CIBLAGE))).toBe(false);
    expect(isFrameTrace(loop(0.5, 0.5, 0.2, 0.1, 5))).toBe(false);
  });

  it("tracé non retenu (refusé) : aucune forme, rien ne s'éclaire", () => {
    for (const image of IMAGES) {
      expect(traceShape(replay(goAndBack(3), image), at(image))).toBeNull();
      expect(traceShape(replay(thumbSwipe({ x: 20, y: image.height - 20 }, 150, 300, -60, 1), image), at(image))).toBeNull();
      expect(traceShape([{ x: 0.5, y: 0.5 }], at(image))).toBeNull();
    }
    expect(traceShape(loop(0.5, 0.5, 0.2, 0.1), { left: 0, top: 0, width: 0, height: 0 })).toBeNull();
  });

  it("le dessin ne change pas la zone envoyée : même rectangle, avant et après", () => {
    for (const image of IMAGES) {
      const trace = replay(arc(image.width / 2, image.height / 2, 40, 55, 0, 480, 90), image);
      const before = zoneFromTrace(trace, image);
      traceShape(trace, at(image));
      expect(zoneFromTrace(trace, image)).toEqual(before);
    }
  });
});

describe("chemin lissé : courbes par les milieux, sans dépassement", () => {
  const square = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
    { x: 0, y: 10 },
  ];
  const numbers = (d: string) => (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);

  it("fermé : part du milieu de p0-p1, une courbe Q par point, finit par Z", () => {
    expect(smoothPath(square, true)).toBe("M5 0Q10 0 10 5Q10 10 5 10Q0 10 0 5Q0 0 5 0Z");
  });

  it("ouvert (pendant le geste) : part de p0, des Q, finit en pₙ par un L ; jamais de Z", () => {
    const d = smoothPath(square, false);
    expect(d).toBe("M0 0Q10 0 10 5Q10 10 5 10L0 10");
    expect(d).not.toMatch(/Z/);
    expect(d.replace(/[\d.\s-]/g, "")).toMatch(/^MQ+L$/);
  });

  it("chaque point de contrôle est un point du tracé, chaque extrémité un milieu : rien hors de l'enveloppe", () => {
    const points = arc(50, 50, 30, 20, 0, 300, 25);
    const d = smoothPath(points, true);
    const segments = d.slice(d.indexOf("Q") + 1, -1).split("Q").map(numbers);
    const pointsKey = new Set(points.map((point) => `${Math.round(point.x * 10) / 10} ${Math.round(point.y * 10) / 10}`));
    for (const [cx, cy, ex, ey] of segments) {
      expect(pointsKey.has(`${cx} ${cy}`)).toBe(true);
      expect(ex).toBeGreaterThanOrEqual(20 - 0.1);
      expect(ex).toBeLessThanOrEqual(80 + 0.1);
      expect(ey).toBeGreaterThanOrEqual(30 - 0.1);
      expect(ey).toBeLessThanOrEqual(70 + 0.1);
    }
  });

  it("arrondi à 0,1 pt ; un ou deux points restent simples", () => {
    expect(smoothPath([{ x: 1.234, y: 5.678 }, { x: 2.0, y: 3.0 }, { x: 4.5, y: 1.25 }], false)).toBe("M1.2 5.7Q2 3 3.3 2.1L4.5 1.3");
    expect(smoothPath([{ x: 1, y: 2 }], false)).toBe("M1 2");
    expect(smoothPath([], true)).toBe("");
  });

  it("le cadre de l'IA : un rectangle aux coins arrondis (rayon borné au demi-côté)", () => {
    expect(roundedRectPath({ left: 10, top: 20, width: 100, height: 50 }, 6)).toBe("M16 20H104A6 6 0 0 1 110 26V64A6 6 0 0 1 104 70H16A6 6 0 0 1 10 64V26A6 6 0 0 1 16 20Z");
    expect(roundedRectPath({ left: 0, top: 0, width: 8, height: 40 }, 6)).toContain("A4 4");
  });
});

describe("le geste au lever du doigt (lot « socle » du build 7) : toucher, boucle retenue ou trait refusé", () => {
  const point = (x: number, y: number) => ({ x: x / display.width, y: y / display.height });
  // Un doigt posé en (100, 200) qui glisse de `travel` points vers la droite, rejoué comme le composant.
  const slide = (travel: number) => replay([{ x: 100, y: 200 }, { x: 100 + travel / 2, y: 200 }, { x: 100 + travel, y: 200 }], display);

  it("les deux seuils nommés : moins de 10 pt ET moins de 350 ms", () => {
    expect(TAP_MAX_TRAVEL).toBe(10);
    expect(TAP_MAX_MS).toBe(350);
  });

  it("toucher : un seul point, ou un doigt qui bouge à peine, levé vite ; refusé : trop long ou trop loin", () => {
    expect(classifyStroke({ trace: [point(100, 200)], durationMs: 80, display })).toBe("tap");
    expect(classifyStroke({ trace: slide(9), durationMs: 340, display })).toBe("tap");
    // 11 pt : plus un toucher, et pas une boucle.
    expect(classifyStroke({ trace: slide(11), durationMs: 340, display })).toBe("rejected");
    // Doigt posé 360 ms sans bouger : plus un toucher.
    expect(classifyStroke({ trace: [point(100, 200)], durationMs: 360, display })).toBe("rejected");
    expect(classifyStroke({ trace: slide(9), durationMs: 360, display })).toBe("rejected");
    // Pile sur les seuils : refusé (strictement en dessous pour un toucher).
    expect(classifyStroke({ trace: [point(100, 200), point(110, 200)], durationMs: 100, display })).toBe("rejected");
    expect(classifyStroke({ trace: [point(100, 200)], durationMs: TAP_MAX_MS, display })).toBe("rejected");
  });

  it("boucle : exactement ce que zoneFromTrace retient, même vite tracée ; refusé : un trait, même lent", () => {
    const ring = loop(0.5, 0.5, 0.2, 0.1);
    expect(zoneFromTrace(ring, display)).not.toBeNull();
    expect(classifyStroke({ trace: ring, durationMs: 200, display })).toBe("loop");
    expect(classifyStroke({ trace: ring, durationMs: 2000, display })).toBe("loop");
    const line = [0, 1, 2, 3, 4, 5].map((index) => ({ x: 0.2 + index * 0.1, y: 0.5 }));
    expect(zoneFromTrace(line, display)).toBeNull();
    expect(classifyStroke({ trace: line, durationMs: 2000, display })).toBe("rejected");
    // Une boucle trop petite (moins de 24 pt) n'est ni retenue, ni un toucher si elle dépasse 10 pt.
    const tiny = loop(0.5, 0.5, 8 / display.width, 8 / display.height);
    expect(zoneFromTrace(tiny, display)).toBeNull();
    expect(classifyStroke({ trace: tiny, durationMs: 300, display })).toBe("rejected");
  });

  it("glissé rapide vers l'extérieur depuis la marge : le vrai déplacement du doigt compte, pas les points ramenés au bord", () => {
    // Doigt posé 8 pt à gauche de l'image (dans TRACE_START_MARGIN), qui glisse vite de 60 pt vers la gauche : tous les
    // points du tracé sont ramenés au bord gauche, le tracé seul n'a aucun déplacement.
    const frame = { width: 160, height: 300 };
    const flick = replay([{ x: -8, y: 150 }, { x: -38, y: 150 }, { x: -68, y: 150 }], frame);
    expect(flick.every((p) => p.x === 0)).toBe(true);
    // Refusé : avec le déplacement du doigt (60 pt), plus un toucher.
    expect(classifyStroke({ trace: flick, durationMs: 150, display: frame, travel: 60 })).toBe("rejected");
    expect(classifyStroke({ trace: flick, durationMs: 150, display: frame, travel: TAP_MAX_TRAVEL })).toBe("rejected");
    // Permis : le même doigt qui bouge à peine (9 pt) reste un toucher.
    expect(classifyStroke({ trace: flick, durationMs: 150, display: frame, travel: 9 })).toBe("tap");
    // La couche relève ce déplacement sur le doigt lui-même, avant tout point ramené ou sauté.
    const layer = readFileSync(join(__dirname, "../src/components/trace-layer.tsx"), "utf8");
    const move = layer.slice(layer.indexOf("onPanResponderMove:"), layer.indexOf("onPanResponderRelease:"));
    expect(move).toContain("current.travel = Math.max(current.travel, Math.hypot(gesture.dx, gesture.dy));");
    expect(move.indexOf("current.travel = Math.max(")).toBeLessThan(move.indexOf("if (trace === current.trace) return;"));
    // `twoFingers` (essai du build 16, point 4) : un pincement bref n'est plus un toucher.
    expect(layer).toContain("trace: [toTracePoint(start.x, start.y, box)], travel: 0, shown: false, twoFingers: false };");
  });

  it("un toucher n'est jamais une boucle : aucune zone sous les seuils du toucher", () => {
    for (const image of IMAGES) {
      const small = replay(arc(image.width / 2, image.height / 2, 4.5, 4.5, 0, 360, 30), image);
      expect(zoneFromTrace(small, image)).toBeNull();
      expect(classifyStroke({ trace: small, durationMs: 200, display: image })).toBe("tap");
    }
  });
});

describe("la couche de tracé sortie de « Entourez la pièce » (lot « socle » du build 7)", () => {
  const strip = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  const layer = strip(readFileSync(join(__dirname, "../src/components/trace-layer.tsx"), "utf8"));
  const tracer = strip(readFileSync(join(__dirname, "../src/components/piece-tracer.tsx"), "utf8"));

  it("PieceTracer = l'image + TraceLayer ; refusé : un second calque de geste, ou un toucher qui compterait avant d'avoir entouré", () => {
    expect(tracer).toContain("<TraceLayer mediaSize={imageSize} zone={zone} onChange={onChange} onDragChange={onDragChange} height={height} onTap={onTap} image={uri}>");
    expect(tracer.indexOf("<Image")).toBeGreaterThan(tracer.indexOf("<TraceLayer"));
    expect(tracer.indexOf("<Image")).toBeLessThan(tracer.indexOf("</TraceLayer>"));
    expect(tracer).not.toMatch(/active=|PanResponder|react-native-svg/);
    // Version 8 : un toucher sur l'image DÉJÀ entourée l'agrandit ou la réduit ; rien d'entouré, il reste un tracé refusé.
    expect(tracer).toContain("onTap?: () => void;");
    for (const path of ["lancer", "ciblage"]) {
      const screen = strip(readFileSync(join(__dirname, `../src/app/(app)/spot/${path}.tsx`), "utf8"));
      expect(screen.match(/onTap=/g), path).toHaveLength(1);
      expect(screen, path).toContain("onTap={zone ? toggleEnlarged : undefined}");
    }
    // L'image reste en mémoire seulement, dans le cadre, entière.
    expect(tracer).toContain('cachePolicy="memory"');
    expect(tracer).toContain('contentFit="contain"');
    // La couche ne dessine plus aucune image elle-même : le média lui est donné.
    expect(layer).not.toContain("expo-image");
    expect(layer).toContain("{children}");
  });

  it("active : le geste n'est pris que couche active ; inactive, le doigt passe dessous, aucune consigne, le tracé en cours abandonné", () => {
    expect(layer).toContain("onStartShouldSetPanResponder: () => latest.current.surface !== null && latest.current.active,");
    expect(layer).toContain('pointerEvents={active ? undefined : "none"}');
    expect(layer).toContain("const message = drawing || !active ? null : rejected ? t.targeting.tooSmall : zone ? null : instruction;");
    expect(layer).toContain("if (stroke.current) gesture.finish(false);");
    expect(layer).toContain("active = true,");
  });

  it("onTap : un toucher appelé sans traînée ni message ; sans onTap, le toucher reste un tracé refusé (comme avant)", () => {
    expect(layer).toContain("classifyStroke({ trace: current.trace, durationMs: Date.now() - current.startedAt, display: box, travel: current.travel })");
    expect(layer).toContain('const crop = current && box && kind === "loop" ? zoneFromTrace(current.trace, box) : null;');
    const tap = layer.slice(layer.indexOf('if (kind === "tap" && tap) {'), layer.indexOf("if (current?.shown) trail.current?.end(!keep);"));
    // Un toucher qui a un peu bougé (4 points) a pu allumer le trait : il s'efface aussitôt.
    expect(tap).toContain("if (current?.shown) trail.current?.end(true);");
    // Build 9 (zoom ×2 par deux touchers) : le toucher donne sa place, dans le cadre de l'image.
    expect(tap).toContain("tap(current && box ? { x: current.start.x - box.left, y: current.start.y - box.top } : { x: 0, y: 0 });");
    expect(tap).toContain("return;");
    expect(tap).not.toMatch(/setRejected|setFading\(current|onChange/);
    // Le toucher est décidé APRÈS la zone retenue et AVANT le chemin du tracé refusé.
    expect(layer.indexOf('if (kind === "tap" && tap) {')).toBeGreaterThan(layer.indexOf("latest.current.onChange({ crop, trace: current.trace })"));
    expect(layer.indexOf('if (kind === "tap" && tap) {')).toBeLessThan(layer.indexOf("if (current && box && keep) setRejected(true);"));
  });
});

describe("le dessin du tracé : un trait de lumière, puis la lumière sur la pièce (croquis n° 3, 29 décembre 2026)", () => {
  // Lot « socle » du build 7 : le dessin a déménagé de piece-tracer.tsx dans la couche trace-layer.tsx. Le trait et la
  // lumière ont chacun leur fichier (tests/trace-light.test.ts), le contour aussi (tests/piece-contour.test.ts).
  const source = readFileSync(join(__dirname, "../src/components/trace-layer.tsx"), "utf8");
  // Le code seul, sans les commentaires (ils citent ce qui a été retiré).
  const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

  it("vibration au lâcher sur l'iPhone, « Réduire les animations », le trait commandé sans rendu de React", () => {
    for (const needle of ["Haptics.selectionAsync().catch(() => {})", "useReduceMotion()", "<TraceTrail ref={trail} />", "<PieceLights light={light} reduceMotion={reduceMotion} badgeScale={badgeScale} />"]) expect(code).toContain(needle);
    expect(code).toMatch(/Platform\.OS !== "web"\) Haptics/);
    // Pendant le geste, un seul état change (le trait a commencé) ; le reste passe par la poignée.
    const move = code.slice(code.indexOf("onPanResponderMove:"), code.indexOf("onPanResponderRelease:"));
    expect([...move.matchAll(/\bset[A-Z]\w*\(/g)].map((match) => match[0])).toEqual(["setDrawing("]);
  });

  it("refusé : le rectangle qui s'éclaire (outsidePath, evenodd), un filtre de flou, gesture-handler ou Reanimated", () => {
    expect(code).not.toContain("outsidePath(");
    expect(code).not.toContain('fillRule="evenodd"');
    expect(code).not.toMatch(/FeGaussianBlur|filter=/);
    expect(code).not.toMatch(/react-native-gesture-handler|react-native-reanimated/);
    // Plus le trait d'accent sur liseré.
    expect(code).not.toMatch(/color\.vert|color\.blanc|color\.voileImage|STROKE|HALO/);
    // Ni la poudre, ni le voile sombre, ni l'onde d'avant.
    expect(code).not.toMatch(/react-native-svg|powder|MASK|SHAPE_EDGE|TraceRipple/i);
  });

  it("le cadre prend la forme de l'image : coins de 14 pt, plus de bandes", () => {
    // Assemblage : le jeton radius.piece (14) de theme/tokens.ts, plus de constante locale.
    expect(code).not.toMatch(/IMAGE_RADIUS|borderRadius: 14\b|rx=\{14\}/);
    expect(code).toMatch(/frame: \{ position: "absolute", borderRadius: radius\.piece, overflow: "hidden"/);
    expect(code).toMatch(/whole: \{ borderWidth: WHOLE_LINE\.width, borderColor: WHOLE_LINE\.color, borderRadius: radius\.piece/);
    expect(code).toContain("left: imageBox.left, top: imageBox.top, width: imageBox.width, height: imageBox.height");
  });

  it("un simple toucher n'allume rien ; un tracé refusé s'éteint seul et la lumière d'avant revient", () => {
    expect(code).toContain("const TRAIL_FROM = 4;");
    expect(code).toContain("else if (current.travel >= TRAIL_FROM && trail.current) {");
    expect(code).toContain("if (current?.shown) light(1);");
    expect(code).toContain("if (current?.shown) trail.current?.end(!keep);\n      if (current && box && keep) setRejected(true);");
  });

  it("la pastille ne grossit pas au-delà de 1,6 fois (grand texte, photo en largeur)", () => {
    expect(code).toContain("const MESSAGE_MAX_FONT_SIZE_MULTIPLIER = 1.6;");
    expect(code).toContain("<Text style={styles.messageLabel} maxFontSizeMultiplier={MESSAGE_MAX_FONT_SIZE_MULTIPLIER}");
    // Refusé : la pastille sans plafond, dans le cadre qui la coupe.
    expect(code).not.toMatch(/<Text style=\{styles\.messageLabel\}(?! maxFontSizeMultiplier)/);
  });

  it("« Utiliser toute l'image » est centré sous l'image, plus aligné à droite de toute la largeur", () => {
    const views = readFileSync(join(__dirname, "../src/components/spot-launch-views.tsx"), "utf8");
    expect(views).toMatch(/wholeImage: \{ alignSelf: "center"/);
    expect(views).not.toMatch(/wholeImage: \{ alignSelf: "flex-end"/);
  });

  it("après le lâcher : la lumière de la zone retenue, calculée sur l'image montrée ; une nouvelle zone oublie l'ancienne", () => {
    expect(code).toContain("usePieceLight({ zone, image, prepared, hold: holdLight, pointsWide: frameWidth, released })");
    const hook = readFileSync(join(__dirname, "../src/lib/use-piece-light.ts"), "utf8");
    expect(hook).toContain("if (!current) return;");
    // 30 décembre 2026 : ou la même zone, resserrée sur la pièce écrite (tests/piece-ecrite-montree.test.ts).
    expect(hook).toContain("light !== null && zone?.trace && sameCircle(light.zone, zone) && !hold ? light : null");
    // Photo, lecteurs TikTok et Instagram, exemple guidé : chacun donne son image, ou sa lumière déjà prête.
    const given = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");
    expect(given("components/piece-tracer.tsx")).toContain("image={uri}");
    expect(given("components/official-stage.tsx")).toContain("image={p.posed?.uri ?? null}");
    expect(given("app/(app)/exemple.tsx")).toContain("prepared={zone !== null && !missed ? EXAMPLE_LIGHT[getActiveScheme()] : null}");
  });

  it("ce que le composant remonte ne change pas : la zone de zoneFromTrace et le tracé", () => {
    expect(code).toContain("zoneFromTrace(current.trace, box)");
    expect(code).toContain("latest.current.onChange({ crop, trace: current.trace })");
  });
});

describe("la phrase sous « Entourez la pièce » (décision du fondateur)", () => {
  it("exactement vraie : la recherche porte sur le rectangle autour du tracé", () => {
    expect(fr.targeting.caption).toBe("La recherche porte sur la zone que vous entourez.");
    expect(en.targeting.caption).toBe("The search covers the area you circle.");
    expect(Object.keys(fr.targeting).sort()).toEqual(Object.keys(en.targeting).sort());
  });

  it("refusé : promettre que seule la forme dessinée est analysée", () => {
    expect(fr.targeting.caption).not.toMatch(/Seule|analysée/);
    expect(en.targeting.caption).not.toMatch(/Only|analyzed/);
  });
});
