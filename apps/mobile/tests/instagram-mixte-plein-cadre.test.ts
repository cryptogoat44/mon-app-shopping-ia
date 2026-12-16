import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { OFFICIAL_BELOW_MIXED, OFFICIAL_NAV_HEIGHT, OFFICIAL_POST_ASPECT, instagramWholeCrop, officialFrame, postAspect } from "../src/lib/official-layout";

// Build 11, croquis 20 « Instagram mêlé en plein cadre » (validé par le fondateur le 15 décembre 2026 : « je valide les
// croquis 17 à 21 ») : une publication Instagram qui mêle photos et vidéo. Le cadre prend le format de la publication
// (lu par la pré-lecture AVANT l'ouverture), le même pour chaque élément ; l'image le remplit ; le logo et le compte
// sont posés sur l'image ; notre barre seulement sous un élément vidéo. Et la première photo, qui restait vide tant
// qu'on n'allait pas à un autre élément pour revenir : le cadre ne change plus de taille une fois la vue web montée
// (lib/instagram-frame-script.ts la redessine en plus après l'adoption : tests/instagram-frame-script.test.ts).
// Règles pures et lecture du source (aucun rendu React Native ici) ; un cas permis et un cas refusé par règle.

const MOBILE = join(__dirname, "..");
const read = (...parts: string[]) => readFileSync(join(MOBILE, ...parts), "utf8");
const GATE = read("src", "components", "official-gate.tsx");
const PRECHECK = read("src", "components", "instagram-precheck-gate.tsx");
const SPOT = read("src", "components", "official-spot.tsx");
const DRIVER = read("src", "lib", "use-official-driver.ts");
/** iPhone de 390 × 844 (encarts 47 et 34) et iPhone SE (375 × 667, encart 20). */
const PHONE = { width: 390, height: 844 - 47 - 34 };
const SE = { width: 375, height: 667 - 20 };

describe("le cadre d'une publication mêlée suit son format", () => {
  it("permis : 4:5 → toute la largeur (358 × 447), et tout tient sur l'écran avec les points, la barre et la ligne", () => {
    const frame = officialFrame(PHONE.width, PHONE.height, "photos", true, 0.8);
    expect(frame).toEqual({ width: 358, height: 447 });
    expect(OFFICIAL_NAV_HEIGHT + frame.height + OFFICIAL_BELOW_MIXED).toBeLessThanOrEqual(PHONE.height);
    // Carré et paysage : toute la largeur aussi.
    expect(officialFrame(PHONE.width, PHONE.height, "photos", true, 1)).toEqual({ width: 358, height: 358 });
    expect(officialFrame(PHONE.width, PHONE.height, "photos", true, 1.91)).toEqual({ width: 357, height: 187 });
  });

  it("permis : sur un petit écran, la hauteur est bornée par la place et la largeur suit (le format est gardé)", () => {
    const frame = officialFrame(SE.width, SE.height, "photos", true, 0.8);
    expect(frame).toEqual({ width: 316, height: 395 });
    expect(OFFICIAL_NAV_HEIGHT + frame.height + OFFICIAL_BELOW_MIXED).toBeLessThanOrEqual(SE.height);
    expect(Math.abs(frame.width / frame.height - 0.8)).toBeLessThan(0.01);
  });

  it("refusé : sans format lisible, le cadre 9:16 d'avant (287 × 511) ; le format ne change ni des photos seules, ni une vidéo", () => {
    expect(officialFrame(PHONE.width, PHONE.height, "photos", true)).toEqual({ width: 287, height: 511 });
    expect(officialFrame(PHONE.width, PHONE.height, "photos", true, null)).toEqual({ width: 287, height: 511 });
    expect(officialFrame(PHONE.width, PHONE.height, "photos", true, Number.NaN)).toEqual({ width: 287, height: 511 });
    expect(officialFrame(PHONE.width, PHONE.height, "photos", false, 0.8)).toEqual({ width: 348, height: 619 });
    expect(officialFrame(PHONE.width, PHONE.height, "video", true, 0.8)).toEqual({ width: 316, height: 563 });
  });

  it("le format est borné (du 9:16 au paysage 1,91:1) ; illisible → null", () => {
    expect(OFFICIAL_POST_ASPECT).toEqual({ min: 9 / 16, max: 1.91 });
    expect(postAspect(0.8)).toBe(0.8);
    expect(postAspect(0.2)).toBe(9 / 16);
    expect(postAspect(4)).toBe(1.91);
    for (const bad of [null, undefined, 0, -1, Number.NaN, Number.POSITIVE_INFINITY]) expect(postAspect(bad), String(bad)).toBeNull();
    // Un format extrême : le cadre au format borné, jamais plus large que la place.
    expect(officialFrame(PHONE.width, PHONE.height, "photos", true, 0.3)).toEqual(officialFrame(PHONE.width, PHONE.height, "photos", true, 9 / 16));
  });

  it("« Toute l'image » : l'image remplit le cadre (le script envoie tout le cadre) → toute l'image", () => {
    expect(instagramWholeCrop({ width: 358, height: 447 }, 0, { x: 0, y: 0, width: 358, height: 447 })).toEqual({ x: 0, y: 0, width: 1, height: 1 });
  });
});

describe("le cadre est calculé AVANT que la vue web soit montée, et ne change plus", () => {
  it("la porte de la pré-lecture donne le format lu et la fin de la pré-lecture (son verdict, ou l'attente passée)", () => {
    expect(PRECHECK).toContain("export const IgPreReadContext = createContext<{ aspect: number | null; settled: boolean }>({ aspect: null, settled: true });");
    expect(PRECHECK).toContain("if (precheck.playable === true) setKnownAspect(precheck.aspect);");
    expect(PRECHECK).toContain('const preRead = useMemo(() => ({ aspect: knownAspect, settled: state.kind !== "waiting" }), [knownAspect, state.kind]);');
    // L'attente reste bornée (1,5 s) : la pré-lecture ne retient jamais le lecteur plus longtemps.
    expect(PRECHECK).toContain("export const IG_PRECHECK_WAIT_MS = 1_500;");
  });

  it("permis : le lecteur d'une publication (« /p/ ») n'est monté qu'une fois la pré-lecture finie, le code d'intégration arrivé ; refusé : un reel n'attend pas", () => {
    expect(GATE).toContain("<InstagramMount post={isInstagramPost(stage.canonicalUrl)} waiting={<InstagramWaiting platform={platform} url={url} handle={handle} openUrl={openUrl} since={openedAt} />}>");
    expect(GATE).toMatch(/\{html \? \(\s*<OfficialInstagramSpot[\s\S]*?\/>\s*\) : null\}\s*<\/InstagramMount>/);
    expect(GATE).toContain("return children && (preRead.settled || !post) ? children : waiting;");
    // L'attente a le cadre que le lecteur prendra (même calcul, même format).
    expect(GATE).toContain("const { aspect } = useContext(IgPreReadContext);");
    expect(GATE).toContain('const frame = useFrame(kind, mixed && kind === "photos", aspect);');
  });

  it("le pilote retient le format de l'ouverture ; une publication lue « mêlée » le reste : la mise en page ne retombe jamais sur celle des photos seules à l'adoption", () => {
    expect(SPOT).toContain("const { aspect } = useContext(IgPreReadContext);");
    expect(SPOT).toContain("useInstagramDriver({ html, baseUrl: BASE_URL, kind, guess, aspect,");
    expect(DRIVER).toContain('const openingAspect = useRef(input.guess === "mixed" ? postAspect(input.aspect) : null).current;');
    expect(DRIVER).toContain('const readMixed = input.guess === "mixed";');
    expect(DRIVER).toContain('flags?.kind === "mixed" || readMixed) photosSeen.current = true;');
    expect(DRIVER).toContain("if (readMixed) mixedSeen.current = true;");
    expect(DRIVER).toContain("postAspect: openingAspect,");
    // Refusé : le format lu après l'ouverture (verdict tardif) ne change pas le cadre (seul celui de l'ouverture est lu).
    expect(DRIVER).not.toMatch(/postAspect: (?:input\.aspect|postAspect\(input\.aspect\))/);
  });

  it("sous le cadre : les points, puis notre barre sous un élément vidéo seulement (sa place réservée sous une photo)", () => {
    expect(SPOT).toContain("{canPlay ? playerControls : tk.mixed ? <View style={styles.reserved} /> : null}");
    expect(SPOT).toContain("const canPlay = tk.itemPlays;");
    expect(DRIVER).toContain('itemPlays: ig.media === "video",');
  });
});
