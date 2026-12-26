import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { foldLocked, pulledUp } from "../src/lib/found-floor";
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
    expect(line).toContain("{found ? <FoundTab found={found} arriving={!tabSeen} onPress={floors.goDown} /> : null}");
    expect(floor).toMatch(/tabPlace: \{ marginLeft: "auto"/);
    expect(gate).toContain("const found = useFoundPieces({ products, own, videoUrl: canonicalUrl });");
    expect(gate.match(/\{\.\.\.below\}/g)).toHaveLength(2);
  });

  it("se touche sur 44 points et se lit en une phrase", () => {
    expect(floor).toContain("const TAB_SLOP = (size.touchTarget - TAB_HEIGHT) / 2;");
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
});
