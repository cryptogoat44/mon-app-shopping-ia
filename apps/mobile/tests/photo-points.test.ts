import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PHOTO_DOTS, photoDotAt, photoDots } from "../src/lib/photo-dots";
import { STEPPER_HEIGHT } from "../src/lib/viewer-state";

// Build 10, décision du fondateur du 10 décembre 2026 : « Points seuls, la personne n'a pas besoin de savoir le nombre
// de photo pour retrouver la photo ». Des points sous la photo, à la place de « ‹ 3 / 8 › » : on glisse le doigt le
// long des points, ou l'on touche un point. Et « Toute l'image » n'est plus montrée dans le lecteur.

const MOBILE = join(__dirname, "..");
const read = (...parts: string[]) => readFileSync(join(MOBILE, ...parts), "utf8");
const sizes = (dots: readonly { size: string }[]) => dots.map((dot) => dot.size[0]).join("");
const indexes = (dots: readonly { index: number }[]) => dots.map((dot) => dot.index);

describe("les points : lesquels dessiner", () => {
  it("nombre connu, peu de photos : un point par photo, celui de la photo montrée plus gros", () => {
    const dots = photoDots({ index: 2, count: 5, canForward: true });
    expect(indexes(dots)).toEqual([0, 1, 2, 3, 4]);
    expect(sizes(dots)).toBe("nncnn");
  });

  it("plus de photos que de points : une fenêtre de 9 autour de la photo montrée, un petit point au bord où il en reste", () => {
    expect(PHOTO_DOTS.max).toBe(9);
    const first = photoDots({ index: 0, count: 16, canForward: true });
    expect(indexes(first)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(sizes(first)).toBe("cnnnnnnns");
    const middle = photoDots({ index: 8, count: 16, canForward: true });
    expect(indexes(middle)).toEqual([4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(sizes(middle)).toBe("snnncnnns");
    const last = photoDots({ index: 15, count: 16, canForward: false });
    expect(indexes(last)).toEqual([7, 8, 9, 10, 11, 12, 13, 14, 15]);
    expect(sizes(last)).toBe("snnnnnnnc");
    // 35 photos (le plus que TikTok permet) : toujours 9 points.
    expect(photoDots({ index: 20, count: 35, canForward: true })).toHaveLength(9);
  });

  it("nombre inconnu (TikTok ne l'a pas dit) : les photos passées, la photo montrée, et un petit point pour la suivante si l'on peut avancer", () => {
    expect(sizes(photoDots({ index: 0, count: null, canForward: true }))).toBe("cs");
    const third = photoDots({ index: 2, count: null, canForward: true });
    expect(indexes(third)).toEqual([0, 1, 2, 3]);
    expect(sizes(third)).toBe("nncs");
    // La photo suivante n'a pas répondu : plus de point pour elle.
    expect(sizes(photoDots({ index: 2, count: null, canForward: false }))).toBe("nnc");
  });

  it("une seule photo : un seul point (la rangée ne le dessine pas) ; valeurs hors bornes : rien ne casse", () => {
    expect(photoDots({ index: 0, count: 1, canForward: false })).toEqual([{ index: 0, size: "current" }]);
    expect(sizes(photoDots({ index: 99, count: 4, canForward: false }))).toBe("nnnc");
    expect(sizes(photoDots({ index: -3, count: 4, canForward: false }))).toBe("cnnn");
    expect(sizes(photoDots({ index: Number.NaN, count: 0, canForward: false }))).toBe("c");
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
    expect(strip).toContain("<View style={styles.dots} pointerEvents=\"none\">");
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
    expect(strip).toContain("{drawn.length > 1");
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
