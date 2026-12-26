// La toute fin de l'élan (lib/glide-tail.ts ; rapports du simulateur du fondateur sur 0edf068 et 05c4335, 26 décembre 2026) :
// un toucher sur une page qui paraît arrêtée ne se perd plus, et le reste de l'élan est celui de l'iPhone.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { GLIDE_LAW, GLIDE_STILL_REST, createGlideTail } from "../src/lib/glide-tail";

const read = (file: string) => readFileSync(join(__dirname, "..", "src", file), "utf8");

/** L'élan d'une page d'iPhone : la vitesse est multipliée par 0,998 à chaque milliseconde ; iOS arrête la page vers 9 points
 * par seconde (mesuré au simulateur : 509 points en 2,35 secondes). */
const K = -Math.log(0.998) * 1000;
const NATURAL_END = 9.3;
const travelled = (v0: number, ms: number) => (v0 / K) * (1 - Math.exp((-K * ms) / 1000));
const lasts = (v0: number) => (Math.log(Math.abs(v0) / NATURAL_END) / K) * 1000;
/** Une page plus longue que tous les élans joués ici. */
const LONG = 9000;
/** Un hasard toujours le même : l'heure des images n'est jamais parfaitement régulière. */
const wobble = (i: number) => ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1 - 0.5;

type Play = { every: number; scale: number; jitter?: number; phase?: number; from?: number; late?: (ms: number) => number; ignored?: number };

/** Joue un élan parti à la vitesse `v0`, une position toutes les `every` ms, arrondie au pixel d'un écran × `scale`. La page
 * obéit à l'ordre une image plus tard ; `ignored` : combien d'ordres l'iPhone ignore d'abord (page déjà pile à cette place). */
function play(v0: number, { every, scale, jitter = 0, phase = 0, from = 4000, late = () => 5, ignored = 0 }: Play) {
  const px = (y: number) => Math.round(y * scale) / scale;
  const tail = createGlideTail(1 / scale);
  const end = lasts(v0);
  tail.release(px(from), px(from + travelled(v0, end)), LONG);
  for (let i = 0, ms = phase; ms <= end; i++, ms += every) {
    const at = ms + jitter * wobble(i);
    const y = tail.sample({ y: px(from + travelled(v0, ms)), at: 50_000 + at, now: 900 + at + late(ms) });
    if (y === null) continue;
    if (ignored-- > 0) continue;
    const real = from + travelled(v0, ms + 16);
    return { ms, y, jump: (y - real) * Math.sign(v0), saved: end - ms, rest: Math.abs(travelled(v0, end) - travelled(v0, ms)), whole: Math.abs(y * scale - Math.round(y * scale)) < 1e-6 };
  }
  return null;
}

/** 120, 60 et 30 positions par seconde ; iPhone SE (× 2) et les autres (× 3). */
const SCREENS = [1000 / 120, 1000 / 60, 1000 / 30].flatMap((every) => [2, 3].map((scale) => ({ every, scale })));

describe("la fin de l'élan", () => {
  it("toujours posée quand la page paraît arrêtée, à toute cadence et sur tout écran ; refusé : la première version, jamais sur l'iPhone SE", () => {
    let played = 0;
    for (const screen of SCREENS) {
      for (const v0 of [120, 300, 800, 1030, 2000, 3500, 6000, -120, -800, -3500]) {
        for (let n = 0; n < 12; n++) {
          const stopped = play(v0, { ...screen, jitter: n % 3 === 0 ? 0 : screen.every * 0.4, phase: (screen.every * n) / 12, from: 4000 + n * 0.37 });
          const name = `${v0} pts/s, ${Math.round(screen.every)} ms, × ${screen.scale}, essai ${n}`;
          expect(stopped, name).not.toBeNull();
          // Jamais tant qu'elle bouge à l'œil : au plus 15 points restaient à parcourir (39 points par seconde).
          expect(stopped!.rest, name).toBeLessThanOrEqual(GLIDE_STILL_REST + 1);
          // Posée là où elle est, à un pixel ou deux près, et sur un pixel entier.
          expect(Math.abs(stopped!.jump), name).toBeLessThan(1);
          expect(stopped!.whole, name).toBe(true);
          // Le toucher passe plus d'une demi-seconde plus tôt.
          if (Math.abs(v0) >= 300) expect(stopped!.saved, name).toBeGreaterThan(550);
          played++;
        }
      }
    }
    expect(played).toBe(720);
  });

  it("la vitesse déduite de la distance est bien celle de l'iPhone", () => {
    const end = lasts(2000);
    for (const before of [700, 500, 300, 100]) {
      const rest = travelled(2000, end) - travelled(2000, end - before);
      const real = 2000 * Math.exp((-K * (end - before)) / 1000);
      expect(Math.abs(rest * GLIDE_LAW.perPoint + GLIDE_LAW.end - real)).toBeLessThan(1);
    }
  });

  it("ordre ignoré par l'iPhone (page déjà pile à cette place) : redonné ; refusé : l'élan qui continue", () => {
    for (const screen of SCREENS) {
      const again = play(2000, { ...screen, ignored: 2 });
      expect(again).not.toBeNull();
      expect(again!.saved).toBeGreaterThan(400);
    }
  });

  it("la page posée, plus un seul ordre", () => {
    const tail = createGlideTail(0.5);
    tail.release(100, 112, LONG);
    let placed: number | null = null;
    for (let i = 0; placed === null && i < 60; i++) placed = tail.sample({ y: 100 + Math.round(i * 0.5 * 2) / 2, at: i * 16.7, now: i * 16.7 });
    expect(placed).not.toBeNull();
    for (let i = 60; i < 70; i++) expect(tail.sample({ y: placed!, at: i * 16.7, now: i * 16.7 })).toBeNull();
  });

  it("mesure en retard : la page est posée là où elle est devenue, jamais en arrière ; trop de retard : on attend", () => {
    const screen = { every: 1000 / 60, scale: 3 };
    const onTime = play(2000, screen)!;
    const late = play(2000, { ...screen, late: (ms) => (ms >= onTime.ms - 20 ? 65 : 5) })!;
    // 60 ms de retard : l'ordre vise la place de la page 60 ms plus loin, à un pixel ou deux près.
    const real = 4000 + travelled(2000, late.ms + 76);
    expect(Math.abs(late.y - real)).toBeLessThan(1);
    expect(play(2000, { ...screen, late: (ms) => (ms < 200 ? 5 : 200) })).toBeNull();
  });

  it("rien sans un élan du doigt : relâchée à l'arrêt, hors de l'iPhone, doigt reposé, sans l'heure de l'iPhone", () => {
    const slow = (tail: ReturnType<typeof createGlideTail>, timed = true) =>
      Array.from({ length: 15 }, (_, i) => tail.sample({ y: 100 + i * 0.5, at: timed ? 16.7 * i : undefined, now: 16.7 * i })).filter((y) => y !== null);
    const still = createGlideTail(0.5);
    still.release(100, 100, LONG);
    expect(slow(still)).toEqual([]);
    const web = createGlideTail(0.5);
    web.release(100, undefined, LONG);
    expect(slow(web)).toEqual([]);
    const touched = createGlideTail(0.5);
    touched.release(100, 110, LONG);
    touched.stop();
    expect(slow(touched)).toEqual([]);
    const untimed = createGlideTail(0.5);
    untimed.release(100, 110, LONG);
    expect(slow(untimed, false)).toEqual([]);
  });

  it("un défilement demandé par l'app pendant l'élan (loupe, onglet : retour en haut) va jusqu'au bout, dans les deux sens et à toute cadence", () => {
    for (const { every } of SCREENS) {
      for (const v0 of [2000, -2000]) {
        for (const touchedAt of [100, 500, 900, 1300]) {
          const tail = createGlideTail(1 / 3);
          const from = 3000;
          tail.release(from, from + travelled(v0, lasts(v0)), LONG);
          let ms = 0;
          for (; ms < touchedAt; ms += every) expect(tail.sample({ y: from + travelled(v0, ms), at: ms, now: ms })).toBeNull();
          const start = from + travelled(v0, ms);
          // 0,3 seconde, lent au départ et à l'arrivée, comme sur l'iPhone.
          for (let t = 0; t <= 400; t += every) {
            const x = Math.min(1, t / 300);
            expect(tail.sample({ y: start * (1 - x * x * (3 - 2 * x)), at: ms + t, now: ms + t }), `${v0} ${touchedAt} ${t}`).toBeNull();
          }
        }
      }
    }
  });

  it("page tirée au-delà d'un bord (recharger, bas de page) : elle revient toute seule ; refusé : posée en route, elle resterait décalée", () => {
    // [levée du doigt, arrivée, bas de la page]
    for (const [from, to, max] of [[-90, 0, 4000], [-90, -60, 4000], [4080, 4000, 4000], [30, 0, -20]]) {
      const tail = createGlideTail(1 / 3);
      tail.release(from, to, max);
      // Le retour ralentit doucement jusqu'à sa place, comme la fin d'un élan.
      for (let ms = 0; ms < 1500; ms += 16.7) expect(tail.sample({ y: to + (from - to) * Math.exp(-ms / 250), at: ms, now: ms }), `${from}`).toBeNull();
    }
  });

  it("élan qui finit tout juste en haut ou en bas : la page va jusqu'au bord ; refusé : arrêtée 6 à 14 points trop tôt, le titre « Spotter » rogné", () => {
    const MAX = 4000;
    for (const { every, scale } of SCREENS) {
      const px = (y: number) => Math.round(y * scale) / scale;
      const orders = (from: number, to: number) => {
        const tail = createGlideTail(1 / scale);
        tail.release(px(from), px(to), MAX);
        const placed: number[] = [];
        for (let ms = 0; ms < 3000; ms += every) {
          const y = tail.sample({ y: px(to + (from - to) * Math.exp((-K * ms) / 1000)), at: ms, now: ms });
          if (y !== null) placed.push(y);
        }
        return placed;
      };
      for (const start of [30, 120, 400, 1500]) {
        // Pile au bord, puis si près de lui que s'arrêter plus tôt se verrait.
        for (const short of [0, 0.5, 4, 14]) {
          expect(orders(start + short, short), `haut, ${start}, ${short}`).toEqual([]);
          expect(orders(MAX - start - short, MAX - short), `bas, ${start}, ${short}`).toEqual([]);
        }
        // Plus loin du bord : suivi comme partout, et posé entre le départ et l'arrivée.
        const [top] = orders(start + 40, 40);
        expect(top).toBeGreaterThanOrEqual(40);
        expect(top).toBeLessThan(40 + GLIDE_STILL_REST);
        const [bottom] = orders(MAX - start - 40, MAX - 40);
        expect(bottom).toBeLessThanOrEqual(MAX - 40);
        expect(bottom).toBeGreaterThan(MAX - 40 - GLIDE_STILL_REST);
      }
    }
    // Page à peine plus haute que l'écran : tout est près d'un bord, rien n'est suivi.
    const short = createGlideTail(0.5);
    short.release(22, 2, 25);
    for (let ms = 0; ms < 2000; ms += 16.7) expect(short.sample({ y: 2 + 20 * Math.exp((-K * ms) / 1000), at: ms, now: ms })).toBeNull();
  });

  it("le rebond au bout de la page est laissé à l'iPhone", () => {
    const tail = createGlideTail(1 / 3);
    tail.release(900, 1000, LONG);
    const positions = [900, 925, 950, 970, 985, 997, 1005, 1011, 1015, 1018, 1020, 1021, 1020.5, 1018, 1012, 1006, 1002, 1000.5, 1000];
    expect(positions.map((y, i) => tail.sample({ y, at: 16.7 * i, now: 16.7 * i })).filter((y) => y !== null)).toEqual([]);
  });
});

describe("branchée sur les deux pages où un toucher se perdait", () => {
  const result = read("app/(app)/spot/result.tsx");
  const spotter = read("app/(app)/(tabs)/index.tsx");
  const hook = read("lib/use-glide-tail.ts");

  it("résultats : chaque événement de la page, dans l'ordre ; la position lue par la loupe reste écrite à chacun", () => {
    expect(result).toContain("const glideTail = useGlideTail((y) => scrollRef.current?.scrollTo({ y, animated: false }));");
    expect(result).toMatch(/heroReveal\.onScroll\(event\);\s+glideTail\.sample\(event\);/);
    expect(result).toMatch(/onScrollBeginDrag=\{\(\) => \{\s+glideTail\.begin\(\);\s+photoSwap\.drop\(\);\s+\}\}/);
    expect(result).toMatch(/onScrollEndDrag=\{\(event\) => \{\s+heroReveal\.onScroll\(event\);\s+glideTail\.release\(event\);\s+\}\}/);
    expect(result).toMatch(/onMomentumScrollEnd=\{\(event\) => \{\s+glideTail\.end\(\);\s+heroReveal\.onScroll\(event\);\s+\}\}/);
  });

  it("Spotter (« Récemment spottées ») : posée sur la même liste, à chaque position", () => {
    expect(spotter).toContain("const glideTail = useGlideTail((y) => list.current?.scrollToOffset({ offset: y, animated: false }));");
    expect(spotter).toMatch(/scrollY\.current = event\.nativeEvent\.contentOffset\.y;\s+glideTail\.sample\(event\);/);
    expect(spotter).toMatch(/onScrollBeginDrag=\{glideTail\.begin\}\s+onScrollEndDrag=\{glideTail\.release\}\s+onMomentumScrollEnd=\{glideTail\.end\}/);
  });

  it("l'élan de l'iPhone n'est pas raccourci, et la règle vaut pour lui : aucune des deux pages ne change `decelerationRate`", () => {
    for (const screen of [result, spotter]) expect(screen).not.toContain("decelerationRate");
  });

  it("l'arrivée et l'heure viennent de l'iPhone, le pixel de l'écran", () => {
    expect(hook).toContain("tail.release(contentOffset.y, targetContentOffset?.y, max);");
    expect(hook).toContain("timestamp?: number");
    expect(hook).toContain("createGlideTail(1 / PixelRatio.get())");
  });
});
