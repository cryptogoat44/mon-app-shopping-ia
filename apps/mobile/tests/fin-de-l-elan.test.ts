// La toute fin de l'élan (lib/glide-tail.ts ; rapport du simulateur du fondateur sur 0edf068, 26 décembre 2026, point 4) :
// un toucher sur une page qui paraît arrêtée ne se perd plus, et le reste de l'élan est celui de l'iPhone.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { GLIDE_STILL_SPEED, createGlideTail } from "../src/lib/glide-tail";

const read = (file: string) => readFileSync(join(__dirname, "..", "src", file), "utf8");

/** L'élan d'une page d'iPhone : la vitesse est multipliée par 0,998 à chaque milliseconde, et s'arrête vers 13 points par seconde. */
const K = -Math.log(0.998) * 1000;
const NATURAL_END = 13;
const travelled = (v0: number, ms: number) => (v0 / K) * (1 - Math.exp((-K * ms) / 1000));
const lasts = (v0: number) => (Math.log(Math.abs(v0) / NATURAL_END) / K) * 1000;
/** La position arrondie au pixel d'un écran × 3, comme la donne l'iPhone. */
const px = (y: number) => Math.round(y * 3) / 3;

/** Joue un élan parti de `from` à la vitesse `v0`, une position toutes les 33 ms ; rend où et quand la page est posée. */
function play(v0: number, { from = 1000, late = () => 5 }: { from?: number; late?: (index: number) => number } = {}) {
  const tail = createGlideTail();
  const end = lasts(v0);
  tail.release(from, px(from + travelled(v0, end)));
  for (let i = 0, ms = 0; ms <= end; i++, ms += 33) {
    const placed = tail.sample({ y: px(from + travelled(v0, ms)), at: 50_000 + ms, now: 900 + ms + late(i) });
    if (placed !== null) return { ms, placed, real: from + travelled(v0, ms), end, rest: Math.abs(travelled(v0, end) - travelled(v0, ms)), speed: Math.abs(v0) * Math.exp((-K * ms) / 1000) };
  }
  return null;
}

describe("la fin de l'élan", () => {
  it("posée quand elle paraît arrêtée, sans saut visible, dans les deux sens et pour tout élan", () => {
    for (const v0 of [300, 800, 2000, 3500, 6000, -800, -3500]) {
      const stopped = play(v0);
      expect(stopped, `${v0}`).not.toBeNull();
      // Jamais tant qu'elle bouge à l'œil : moins d'un point par image, et moins de 24 points restaient à parcourir.
      expect(stopped!.speed, `${v0}`).toBeLessThan(GLIDE_STILL_SPEED + 11);
      expect(stopped!.rest, `${v0}`).toBeLessThan(24);
      // Posée là où elle est, à un point près, dans le sens de l'élan.
      expect(Math.abs(stopped!.placed - stopped!.real), `${v0}`).toBeLessThan(1.2);
      // Le toucher passe environ une demi-seconde plus tôt.
      expect(stopped!.end - stopped!.ms, `${v0}`).toBeGreaterThan(350);
    }
  });

  it("jamais pendant que la page défile vraiment", () => {
    const tail = createGlideTail();
    tail.release(0, travelled(3500, lasts(3500)));
    for (let ms = 0; ms < 1900; ms += 33) expect(tail.sample({ y: px(travelled(3500, ms)), at: ms, now: ms })).toBeNull();
  });

  it("mesure en retard (téléphone occupé) : la page est déjà plus loin, on attend une mesure à l'heure ; refusé : la ramener en arrière", () => {
    const onTime = play(2000)!;
    const first = Math.round(onTime.ms / 33);
    const delayed = play(2000, { late: (i) => (i >= first && i < first + 4 ? 90 : 5) })!;
    expect(Math.round(delayed.ms / 33)).toBe(first + 4);
    // Toujours en retard : la page finit d'elle-même, comme avant.
    expect(play(2000, { late: (i) => (i < 3 ? 5 : 90) })).toBeNull();
  });

  it("rien sans un élan du doigt : relâchée à l'arrêt, hors de l'iPhone, doigt reposé, élan fini", () => {
    const slow = (tail: ReturnType<typeof createGlideTail>) => [0, 1, 2, 3, 4].map((i) => tail.sample({ y: 100 + i * 0.7, at: 33 * i, now: 33 * i }));
    const still = createGlideTail();
    still.release(100, 100);
    expect(slow(still)).toEqual([null, null, null, null, null]);
    const web = createGlideTail();
    web.release(100, undefined);
    expect(slow(web)).toEqual([null, null, null, null, null]);
    const touched = createGlideTail();
    touched.release(100, 110);
    touched.stop();
    expect(slow(touched)).toEqual([null, null, null, null, null]);
    // Sans l'heure de l'iPhone, rien n'est mesuré.
    const untimed = createGlideTail();
    untimed.release(100, 110);
    expect([0, 1, 2, 3].map((i) => untimed.sample({ y: 100 + i * 0.7, at: undefined, now: 33 * i }))).toEqual([null, null, null, null]);
  });

  it("un défilement demandé par l'app pendant l'élan (retour en haut) va jusqu'au bout ; refusé : la page posée juste avant le haut", () => {
    for (const v0 of [2000, -2000]) {
      const tail = createGlideTail();
      const from = 3000;
      tail.release(from, from + travelled(v0, lasts(v0)));
      let ms = 0;
      for (; ms < 900; ms += 33) expect(tail.sample({ y: from + travelled(v0, ms), at: ms, now: ms })).toBeNull();
      const start = from + travelled(v0, ms);
      // 0,3 seconde, lent au départ et à l'arrivée, comme sur l'iPhone.
      for (let i = 0; i <= 12; i++) {
        const x = Math.min(1, i / 9);
        expect(tail.sample({ y: start * (1 - x * x * (3 - 2 * x)), at: ms + i * 33, now: ms + i * 33 }), `${v0} ${i}`).toBeNull();
      }
    }
  });

  it("le rebond au bout de la page est laissé à l'iPhone", () => {
    const tail = createGlideTail();
    tail.release(900, 1000);
    const positions = [900, 950, 985, 1005, 1015, 1020, 1021, 1020.5, 1018, 1012, 1006, 1002, 1000.5, 1000];
    expect(positions.map((y, i) => tail.sample({ y, at: 33 * i, now: 33 * i })).every((placed) => placed === null)).toBe(true);
  });
});

describe("branchée sur la page des résultats", () => {
  const result = read("app/(app)/spot/result.tsx");
  const hook = read("lib/use-glide-tail.ts");

  it("chaque événement de la page, dans l'ordre ; la position lue par la loupe reste écrite à chacun", () => {
    expect(result).toContain("const glideTail = useGlideTail(scrollRef);");
    expect(result).toMatch(/heroReveal\.onScroll\(event\);\s+glideTail\.sample\(event\);/);
    expect(result).toMatch(/onScrollBeginDrag=\{\(\) => \{\s+glideTail\.begin\(\);\s+photoSwap\.drop\(\);\s+\}\}/);
    expect(result).toMatch(/onScrollEndDrag=\{\(event\) => \{\s+heroReveal\.onScroll\(event\);\s+glideTail\.release\(event\);\s+\}\}/);
    expect(result).toMatch(/onMomentumScrollEnd=\{\(event\) => \{\s+glideTail\.end\(\);\s+heroReveal\.onScroll\(event\);\s+\}\}/);
    // L'élan de l'iPhone n'est pas raccourci.
    expect(result).not.toContain("decelerationRate");
  });

  it("la page est posée d'un coup, là où elle est (React Native sait alors l'élan fini) ; l'arrivée et l'heure viennent de l'iPhone", () => {
    expect(hook).toContain("scrollRef.current?.scrollTo({ y, animated: false });");
    expect(hook).toContain("nativeEvent.targetContentOffset?.y");
    expect(hook).toContain("timestamp?: number");
  });
});
