import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { foldLocked, pulledUp, tabThumbs } from "../src/lib/found-floor";
import { en } from "../src/i18n/en";
import { fr } from "../src/i18n/fr";

// L'onglet des pièces déjà repérées, sous le lecteur (idée du fondateur, validée le 26 décembre 2026) : aligné sur l'attribution,
// loin des commandes de la vidéo ; la page ne descend plus sans lui ; dessous, les pièces défilent librement ; « Remonter ».

const read = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");
const floor = read("components/found-floor.tsx");
const screen = read("components/official-spot.tsx");
const gate = read("components/official-gate.tsx");

const FITS = { height: 763, fold: 750, atTop: true, circled: false, screenReader: false };

describe("le lecteur ne descend plus sous le doigt", () => {
  it("tout tient à l'écran : la page est immobile", () => {
    expect(foldLocked(FITS)).toBe(true);
    expect(foldLocked({ ...FITS, fold: 763.6 })).toBe(true);
  });

  it.each([
    ["une ligne dépasse (très grand texte, petit iPhone, message en plus)", { fold: 790 }],
    ["une pièce est entourée (la question peut être longue)", { circled: true }],
    ["VoiceOver est allumé", { screenReader: true }],
    ["la page n'est pas revenue tout en haut", { atTop: false }],
    ["rien n'est encore mesuré", { height: 0, fold: 0 }],
  ])("mais elle défile comme avant quand %s", (_when, change) => {
    expect(foldLocked({ ...FITS, ...change })).toBe(false);
  });

  it("le lecteur s'en sert, sans perdre ses propres raisons de ne pas défiler", () => {
    expect(screen).toContain("scrollEnabled={!scrubbing && !tracing && !floors.locked}");
    expect(screen).toContain("question.onScroll(event);");
    expect(screen).toContain("onLayout={floors.onFoldLayout}");
  });
});

describe("l'onglet", () => {
  it("est dans la ligne de l'attribution, à droite, et seulement quand il y a des pièces", () => {
    const line = screen.slice(screen.indexOf("<View style={[styles.line,"), screen.indexOf("{/* Instagram : un saut"));
    expect(line).toContain("{found ? <FoundTab found={found} arriving={!tabSeen} wrapped={tabWrapped} atEdge={insets.bottom === 0} onPress={floors.goDown} /> : null}");
    expect(floor).toMatch(/tabPlace: \{ marginLeft: "auto"/);
    expect(gate).toContain("const found = useFoundPieces({ products, own, videoUrl: canonicalUrl });");
    expect(gate.match(/\{\.\.\.below\}/g)).toHaveLength(2);
  });

  // Retour du fondateur sur le build 14 (« il faudrait que les gens comprennent ce que cela signifie ») et croquis validé le
  // 27 décembre 2026 : le nombre seul ne disait pas de quoi il s'agissait.
  it("dit ce qu'il est : « 9 pièces », « déjà trouvées », et la page du dessous reprend ses mots", () => {
    expect([1, 9].map((count) => `${fr.videoLink.tabCount(count)} ${fr.videoLink.tabFound(count)}`)).toEqual(["1 pièce déjà trouvée", "9 pièces déjà trouvées"]);
    expect([1, 9].map((count) => `${en.videoLink.tabCount(count)} ${en.videoLink.tabFound(count)}`)).toEqual(["1 piece already found", "9 pieces already found"]);
    expect([1, 9].map(fr.videoLink.hereTitle)).toEqual(["Déjà trouvée ici", "Déjà trouvées ici"]);
    expect(en.videoLink.hereTitle(9)).toBe("Already found here");
  });

  it("les mots d'abord : quand la place manque, les vignettes leur laissent la leur ; seul sur sa ligne, il les retrouve", () => {
    const thumbs = (width: number, fontScale: number, wrapped = false) => tabThumbs({ width, fontScale }, wrapped);
    // Taille normale : partout. Texte un cran plus grand : dès 390 points de large ; deux crans : sur un Pro Max.
    expect([thumbs(375, 1), thumbs(390, 1), thumbs(390, 1.118), thumbs(440, 1.235)]).toEqual([2, 2, 2, 2]);
    // iPhone SE dès le premier cran (« Ouvrir dans Instagram » y tenait au point près), texte plus grand, ou affichage zoomé (320 points).
    expect([thumbs(375, 1.118), thumbs(390, 1.235), thumbs(440, 1.353), thumbs(320, 1)]).toEqual([0, 0, 0, 0]);
    expect([thumbs(375, 1.786, true), thumbs(390, 3.571, true)]).toEqual([2, 2]);
  });

  it("à côté de lui, le compte seul ; VoiceOver garde la phrase entière", () => {
    expect(screen).toContain("<Text style={styles.caption} numberOfLines={1} accessibilityLabel={caption}>");
    expect(screen).toContain("{found && shownHandle ? `@${shownHandle}` : caption}");
  });

  it("se touche sur 44 points au moins, sans agrandir la ligne, et se lit en une phrase", () => {
    expect(Number(/const TAB_HEIGHT = (\d+);/.exec(floor)![1])).toBeGreaterThanOrEqual(44);
    expect(floor).toContain("marginVertical: (size.touchTarget - TAB_HEIGHT) / 2 }");
    expect(floor).toContain("accessibilityLabel={t.videoLink.peekLabel(count, found.lead)}");
    expect(fr.videoLink.tabHint).toBe("Descend jusqu'aux pièces.");
    expect(en.videoLink.tabHint).toBe("Goes down to the pieces.");
  });
});

describe("la page du dessous", () => {
  it("glisse d'un étage à l'autre, sur le fil de l'affichage ; « Réduire les animations » : d'un coup", () => {
    expect(floor).toContain('const useNativeDriver = Platform.OS !== "web";');
    expect(floor).toContain("if (!glide || reduceMotionNow()) {");
    expect(floor).toContain("outputRange: [0, -height]");
  });

  it("défile librement, et l'étage qu'on ne voit pas ne reçoit ni le doigt ni VoiceOver", () => {
    expect(floor).not.toContain("scrollEnabled");
    expect(floor).toContain('pointerEvents={below ? "none" : "auto"} accessibilityElementsHidden={below}');
    expect(floor).toContain("accessibilityElementsHidden={!below}");
  });

  it("« Remonter », ou tirer la page vers le bas, ramène au lecteur", () => {
    expect(floor).toContain('onPress={at.goUp} style={withPressed(styles.up)} accessibilityRole="button"');
    expect(fr.videoLink.backUp).toBe("Remonter");
    expect(en.videoLink.backUp).toBe("Back to top");
    expect(pulledUp(-80)).toBe(true);
    expect(pulledUp(-20)).toBe(false);
    expect(pulledUp(400)).toBe(false);
  });

  it("montre les mêmes cartes que la feuille d'avant, avec le même état", () => {
    expect(floor).toContain("<FoundList found={found} onOpenOwn={onOpenOwn} rise={floors.tiles} />");
    expect(read("components/video-products.tsx")).toContain("<FoundList found={found} onOpenOwn={openMine} />");
  });

  it("rouvert à un autre moment (« Une autre pièce de cette vidéo »), le lecteur se montre aussitôt ; il n'est jamais arrêté", () => {
    expect(screen).toContain("useFloors(found !== null, circled, startKey)");
    expect(floor).toContain('if (shownMoment.current !== moment) go("player", false);');
    expect(floor).not.toMatch(/pause|toggle|webRef/);
  });

  it("parti d'une de ses pièces, à l'étage du dessous, « Une autre pièce de cette vidéo » ramène devant le lecteur", () => {
    // Relecture du build 15 : même moment, donc `startKey` ne change pas ; la vidéo repartait hors de vue.
    expect(floor).toContain('show: () => go("player", false),');
    const resume = screen.slice(screen.indexOf("resumeFromResults.current = () => {"));
    expect(resume.slice(0, resume.indexOf("};"))).toMatch(/floors\.show\(\);\s*if \(hook\.card\) return unfreeze\(\);/);
  });
});
