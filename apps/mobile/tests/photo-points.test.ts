import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PHOTO_DOTS, photoDotAt, photoDotSize, photoDots, photoDotsShift, photoDotsWindow } from "../src/lib/photo-dots";
import { STEPPER_HEIGHT } from "../src/lib/viewer-state";

// Build 10, décision du fondateur du 10 décembre 2026 : « Points seuls, la personne n'a pas besoin de savoir le nombre
// de photo pour retrouver la photo ». Des points sous la photo, à la place de « ‹ 3 / 8 › » : on glisse le doigt le
// long des points, ou l'on touche un point. Et « Toute l'image » n'est plus montrée dans le lecteur.

const MOBILE = join(__dirname, "..");
const read = (...parts: string[]) => readFileSync(join(MOBILE, ...parts), "utf8");
const sizes = (dots: readonly { size: number }[]) => dots.map((dot) => dot.size);
const indexes = (dots: readonly { index: number }[]) => dots.map((dot) => dot.index);

describe("les points : lesquels dessiner", () => {
  it("nombre connu, peu de photos : un point par photo, celui de la photo montrée le plus gros, les autres de plus en plus petits", () => {
    const dots = photoDots({ index: 2, count: 5, canForward: true });
    expect(indexes(dots)).toEqual([0, 1, 2, 3, 4]);
    expect(sizes(dots)).toEqual([6.5, 7.5, 10, 7.5, 6.5]);
  });

  it("plus de photos que de points : une fenêtre de 9 autour de la photo montrée", () => {
    expect(PHOTO_DOTS.max).toBe(9);
    const first = photoDots({ index: 0, count: 16, canForward: true });
    expect(indexes(first)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(sizes(first)).toEqual([10, 7.5, 6.5, 5.5, 4.5, 4, 4, 4, 4]);
    const middle = photoDots({ index: 8, count: 16, canForward: true });
    expect(indexes(middle)).toEqual([4, 5, 6, 7, 8, 9, 10, 11, 12]);
    // Demande du fondateur du 13 décembre 2026 : « au milieu un plus gros bouton et que les boutons derrière soient
    // de taille décroissante ».
    expect(sizes(middle)).toEqual([4.5, 5.5, 6.5, 7.5, 10, 7.5, 6.5, 5.5, 4.5]);
    const last = photoDots({ index: 15, count: 16, canForward: false });
    expect(indexes(last)).toEqual([7, 8, 9, 10, 11, 12, 13, 14, 15]);
    expect(sizes(last)).toEqual([4, 4, 4, 4, 4.5, 5.5, 6.5, 7.5, 10]);
    // 35 photos (le plus que TikTok permet) : toujours 9 points.
    expect(photoDots({ index: 20, count: 35, canForward: true })).toHaveLength(9);
  });

  it("la taille ne dépend que de l'écart à la photo montrée : strictement décroissante, puis la même au loin", () => {
    expect([0, 1, 2, 3, 4, 5, 9].map(photoDotSize)).toEqual([10, 7.5, 6.5, 5.5, 4.5, 4, 4]);
    expect(photoDotSize(-2)).toBe(photoDotSize(2));
    expect(photoDotSize(Number.NaN)).toBe(PHOTO_DOTS.far);
    for (let away = 1; away < PHOTO_DOTS.sizes.length; away += 1) expect(PHOTO_DOTS.sizes[away]!).toBeLessThan(PHOTO_DOTS.sizes[away - 1]!);
    expect(PHOTO_DOTS.far).toBeLessThan(PHOTO_DOTS.sizes[PHOTO_DOTS.sizes.length - 1]!);
    // Le plus gros point tient dans sa place.
    expect(PHOTO_DOTS.sizes[0]).toBeLessThan(PHOTO_DOTS.pitch);
  });

  it("longue publication : au milieu, le gros point reste en place et la rangée glisse d'un point par photo", () => {
    const count = 20;
    const starts = [0, 3, 4, 5, 6, 10, 15, 16, 19].map((index) => photoDotsWindow({ index, count, canForward: true }).start);
    // Les quatre premières photos : la rangée ne bouge pas, le gros point avance ; ensuite elle glisse ; à la fin elle
    // s'arrête, et le gros point finit sa course.
    expect(starts).toEqual([0, 0, 0, 1, 2, 6, 11, 11, 11]);
    expect(photoDotsWindow({ index: 10, count, canForward: true })).toEqual({ total: 20, shown: 10, start: 6, size: 9 });
    expect(photoDotsShift(0)).toBe(0);
    expect(photoDotsShift(6)).toBe(-108);
    expect(photoDotsShift(7) - photoDotsShift(6)).toBe(-PHOTO_DOTS.pitch);
  });

  it("nombre inconnu (TikTok ne l'a pas dit) : les photos passées, la photo montrée, et un point pour la suivante si l'on peut avancer", () => {
    expect(sizes(photoDots({ index: 0, count: null, canForward: true }))).toEqual([10, 7.5]);
    const third = photoDots({ index: 2, count: null, canForward: true });
    expect(indexes(third)).toEqual([0, 1, 2, 3]);
    expect(sizes(third)).toEqual([6.5, 7.5, 10, 7.5]);
    // La photo suivante n'a pas répondu : plus de point pour elle.
    expect(sizes(photoDots({ index: 2, count: null, canForward: false }))).toEqual([6.5, 7.5, 10]);
    expect(photoDotsWindow({ index: 2, count: null, canForward: true })).toEqual({ total: 4, shown: 2, start: 0, size: 4 });
  });

  it("une seule photo : un seul point (la rangée ne le dessine pas) ; valeurs hors bornes : rien ne casse", () => {
    expect(photoDots({ index: 0, count: 1, canForward: false })).toEqual([{ index: 0, size: 10 }]);
    expect(sizes(photoDots({ index: 99, count: 4, canForward: false }))).toEqual([5.5, 6.5, 7.5, 10]);
    expect(sizes(photoDots({ index: -3, count: 4, canForward: false }))).toEqual([10, 7.5, 6.5, 5.5]);
    expect(sizes(photoDots({ index: Number.NaN, count: 0, canForward: false }))).toEqual([10]);
  });
});

describe("les points : celui qui est sous le doigt", () => {
  const dots = photoDots({ index: 0, count: 5, canForward: true });

  it("les points sont centrés, chacun large de 18 pt : le doigt choisit celui sous lui", () => {
    // Rangée de 300 pt, 5 points de 18 pt : de 105 à 195.
    expect(photoDotAt(106, 300, dots)).toBe(0);
    expect(photoDotAt(124, 300, dots)).toBe(1);
    expect(photoDotAt(150, 300, dots)).toBe(2);
    expect(photoDotAt(194, 300, dots)).toBe(4);
  });

  it("hors des points : le premier ou le dernier ; aucune rangée : rien", () => {
    expect(photoDotAt(0, 300, dots)).toBe(0);
    expect(photoDotAt(299, 300, dots)).toBe(4);
    expect(photoDotAt(150, 300, [])).toBeNull();
    // Une fenêtre : le doigt donne la photo du point, pas sa place dans la rangée.
    const window = photoDots({ index: 8, count: 16, canForward: true });
    expect(photoDotAt(0, 300, window)).toBe(4);
    expect(photoDotAt(299, 300, window)).toBe(12);
  });
});

describe("les points : la rangée et l'écran", () => {
  const strip = read("src", "components", "photo-strip.tsx");
  const screen = read("src", "components", "official-spot.tsx");

  it("la rangée garde la hauteur de « ‹ 3 / 8 › » (rien ne saute) et prend le doigt sur toute sa surface", () => {
    expect(STEPPER_HEIGHT).toBe(52);
    expect(strip).toContain("row: { height: STEPPER_HEIGHT, alignSelf: \"stretch\", alignItems: \"center\", justifyContent: \"center\" },");
    expect(strip).toContain("<View style={[styles.window, { width: drawn.length * PHOTO_DOTS.pitch }]} pointerEvents=\"none\">");
    expect(strip).toContain("onStartShouldSetPanResponder: () => true,");
    expect(strip).toContain("onPanResponderTerminationRequest: () => false,");
  });

  it("le doigt qui glisse : la photo de chaque nouveau point est demandée, avec un retour haptique ; la fenêtre ne glisse pas sous le doigt", () => {
    expect(strip).toContain("const target = photoDotAt(event.nativeEvent.locationX, width.current, row.current);");
    expect(strip).toContain("if (target === null || target === last.current) return;");
    expect(strip).toContain("Haptics.selectionAsync().catch(() => {});");
    expect(strip).toContain("latest.current.onGo(target);");
    expect(strip).toMatch(/onPanResponderGrant: \(event\) => \{\s*row\.current = latest\.current\.dots;\s*setFrozen\(row\.current\);\s*last\.current = latest\.current\.index;\s*follow\(event\);/);
    // Une seule photo : aucun point à dessiner.
    expect(strip).toContain("{drawn.length > 1 ? (");
  });

  it("demande du fondateur du 13 décembre 2026 : tout change en douceur (le gros point passe d'un point au suivant, la rangée glisse sous lui)", () => {
    expect(PHOTO_DOTS.slideMs).toBe(260);
    // Une seule valeur animée (la photo montrée) règle la taille et la couleur de tous les points.
    expect(strip).toContain("const position = useRef(new Animated.Value(lit)).current;");
    expect(strip).toContain("Animated.timing(position, { toValue: lit, duration, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();");
    expect(strip).toContain('const scale = useMemo(() => position.interpolate({ inputRange: TAPER_AWAY.map((away) => index + away), outputRange: TAPER_SCALE, extrapolate: "clamp" }), [position, index]);');
    expect(strip).toContain('const lit = useMemo(() => position.interpolate({ inputRange: [index - 1, index, index + 1], outputRange: [0, 1, 0], extrapolate: "clamp" }), [position, index]);');
    expect(strip).toContain("const TAPER_SCALE = TAPER_AWAY.map((away) => (PHOTO_DOTS.sizes[Math.abs(away)] ?? PHOTO_DOTS.far) / DOT);");
    // La rangée entière glisse derrière une fenêtre ; pendant le geste, elle reste où elle était au toucher (`drawn`).
    expect(strip).toContain("const start = drawn[0]?.index ?? 0;");
    expect(strip).toContain("Animated.timing(shift, { toValue: photoDotsShift(start), duration, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();");
    expect(strip).toContain("<Animated.View style={[styles.strip, { width: total * PHOTO_DOTS.pitch, transform: [{ translateX: shift }] }]}>");
    expect(strip).toContain('window: { height: PHOTO_DOTS.pitch, overflow: "hidden" },');
    // « Réduire les animations » : d'un coup.
    expect(strip).toContain("const duration = reduceMotion ? 0 : PHOTO_DOTS.slideMs;");
  });

  it("VoiceOver ne passe pas par les points : le cadre des photos reste « réglable »", () => {
    expect(strip).toMatch(/accessibilityElementsHidden\s*importantForAccessibility="no-hide-descendants"/);
    expect(screen).toContain('accessibilityRole={adjustable ? "adjustable" : undefined}');
    expect(screen).toContain('if (event.nativeEvent.actionName === "increment") goTo(tk.photoIndex + 1);');
  });

  it("l'écran : une photo demandée pendant qu'une autre est en route attend son tour ; la dernière demandée gagne", () => {
    const go = screen.slice(screen.indexOf("const wantedPhoto = useRef<number | null>(null);"), screen.indexOf("/** « ‹ Changer de photo »"));
    expect(go).toMatch(/if \(hook\.revealed && current\.pendingPhoto !== null && next >= 0\) \{\s*wantedPhoto\.current = next;\s*return;\s*\}/);
    expect(go).toMatch(/if \(tk\.pendingPhoto !== null \|\| wantedPhoto\.current === null\) return;\s*const wanted = wantedPhoto\.current;\s*wantedPhoto\.current = null;\s*if \(wanted !== tk\.photoIndex\) goTo\(wanted\);/);
  });

  it("« Toute l'image » n'est plus montrée dans le lecteur (décision du fondateur) ; VoiceOver, qui ne peut pas entourer, la garde", () => {
    expect(screen).toContain("const screenReader = useScreenReader();");
    expect(screen).toContain("const wholeShown = screenReader && paused && revealed && layersShown && !card;");
    expect(screen).toMatch(/\{screenReader \? \(\s*<Pressable onPress=\{chooseWhole\} style=\{styles\.wholeRight\} accessibilityRole="button">/);
    // Aucun autre « Toute l'image » touchable dans l'écran.
    expect(screen.match(/onPress=\{chooseWhole\}/g)).toHaveLength(2);
  });
});
