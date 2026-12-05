// Retours du build 5 (2 décembre 2026), lot « entourer », partie B : la
// capture entourée avec iOS. Les mots du fondateur : « parfois on entoure la
// pièce qu'on veut […] mais il y a plus que la pièce que j'ai entourée qui
// apparaît […] dans la recherche qui est faite. » Son choix de la nuit du
// 2 décembre : « rectangle serré ». Rectangle reçu serré : la recherche part
// aussitôt (build 5) ; large : l'app le montrait d'abord (build 6).
// Retours du build 6 (5 décembre 2026) : « on doit réentourer une seconde fois,
// mais ça ne le fait que de temps en temps » — c'était cette règle. Build 7 :
// interrupteur ÉTEINT, toute capture entourée part aussitôt ; la règle reste
// comme variante testée (wideCheck: true). Écran de référence :
// 1 260 × 2 736 pixels (iPhone 16 Pro, 420 × 912 points × 3).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  CAPTURE_SILHOUETTE_RATIO,
  CAPTURE_WIDE_SCREEN_SHARE,
  VISUAL_CAPTURE_AUTO_SEARCH,
  VISUAL_CAPTURE_WIDE_CHECK,
  visualCaptureLooksWide,
  visualCaptureOpening,
} from "../src/lib/visual-search-link";
import { WIDE_ZONE_SILHOUETTE_RATIO } from "../src/lib/crop-geometry";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";

const code = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");
const PIXELS = { width: 1260, height: 2736 };
const SCREEN = { width: 420, height: 912 };

describe("la règle « capture large » (fonction pure)", () => {
  it("les deux seuils sont deux constantes nommées : 2,4 (comme la zone large) et 20 % de l'écran", () => {
    expect(CAPTURE_SILHOUETTE_RATIO).toBe(2.4);
    expect(CAPTURE_SILHOUETTE_RATIO).toBe(WIDE_ZONE_SILHOUETTE_RATIO);
    expect(CAPTURE_WIDE_SCREEN_SHARE).toBe(0.2);
  });

  it("silhouette : 215 × 657 (rapport 3,06, la capture 10 du build 4) → large ; 500 × 420 (6 %) → serrée", () => {
    expect(visualCaptureLooksWide({ width: 215, height: 657 }, PIXELS)).toBe(true);
    expect(visualCaptureLooksWide({ width: 500, height: 420 }, PIXELS)).toBe(false);
  });

  it("surface : 900 × 900 (23,5 %) → large ; 800 × 800 (18,6 %) → serrée ; une ceinture 1 200 × 300 (10 %) → serrée", () => {
    expect(visualCaptureLooksWide({ width: 900, height: 900 }, PIXELS)).toBe(true);
    expect(visualCaptureLooksWide({ width: 800, height: 800 }, PIXELS)).toBe(false);
    expect(visualCaptureLooksWide({ width: 1200, height: 300 }, PIXELS)).toBe(false);
  });

  it("taille de l'écran inconnue : seule la silhouette compte ; taille de l'image inconnue : jamais large", () => {
    expect(visualCaptureLooksWide({ width: 900, height: 900 }, null)).toBe(false);
    expect(visualCaptureLooksWide({ width: 215, height: 657 })).toBe(true);
    expect(visualCaptureLooksWide({ width: null, height: 657 }, PIXELS)).toBe(false);
    expect(visualCaptureLooksWide({ width: 0, height: 657 }, PIXELS)).toBe(false);
    expect(visualCaptureLooksWide({}, PIXELS)).toBe(false);
  });
});

describe("l'ouverture d'une capture (visualCaptureOpening)", () => {
  const open = (image: { width: number; height: number }, extra: { blocked?: boolean; wideCheck?: boolean; autoSearch?: boolean } = {}) =>
    visualCaptureOpening({ image, screen: SCREEN, screenPixels: PIXELS, blocked: false, ...extra });

  it("interrupteur ÉTEINT au build 7 (retours du build 6) : par défaut, toute capture entourée part aussitôt, silhouette et grande zone comprises", () => {
    expect(VISUAL_CAPTURE_WIDE_CHECK).toBe(false);
    expect(VISUAL_CAPTURE_AUTO_SEARCH).toBe(true);
    // Refusé : redemander d'entourer une silhouette ou une grande part de l'écran (« réentourer une seconde fois »).
    expect(open({ width: 215, height: 657 })).not.toHaveProperty("wide");
    expect(open({ width: 215, height: 657 })).toEqual({ zone: "whole", auto: true });
    expect(open({ width: 900, height: 900 })).toEqual({ zone: "whole", auto: true });
    // Permis : une capture serrée part aussitôt, comme avant.
    expect(open({ width: 500, height: 420 })).toEqual({ zone: "whole", auto: true });
  });

  it("interrupteur à faux (la valeur du build 7) : le build 5 à l'identique, même une silhouette part aussitôt", () => {
    expect(open({ width: 215, height: 657 }, { wideCheck: false })).toEqual({ zone: "whole", auto: true });
    expect(open({ width: 900, height: 900 }, { wideCheck: false })).toEqual({ zone: "whole", auto: true });
  });

  it("variante testée, interrupteur allumé (build 6) — refusé : une recherche qui part seule sur une capture large ; permis : montrée d'abord, toute l'image choisie", () => {
    expect(open({ width: 215, height: 657 }, { wideCheck: true })).toEqual({ zone: "whole", auto: false, wide: true });
    expect(open({ width: 900, height: 900 }, { wideCheck: true })).toEqual({ zone: "whole", auto: false, wide: true });
  });

  it("interrupteur allumé, capture serrée : la recherche part aussitôt, comme au build 5", () => {
    expect(open({ width: 500, height: 420 }, { wideCheck: true })).toEqual({ zone: "whole", auto: true });
    expect(open({ width: 1200, height: 300 }, { wideCheck: true })).toEqual({ zone: "whole", auto: true });
  });

  it("inchangé : compteur épuisé → l'écran où l'on entoure ; capture entière (proportions de l'écran) → entourer ; constante de départ à faux → jamais seule", () => {
    expect(open({ width: 215, height: 657 }, { wideCheck: true, blocked: true })).toEqual({ zone: "none", auto: false });
    expect(open({ width: 1260, height: 2736 }, { wideCheck: true })).toEqual({ zone: "none", auto: false });
    expect(open({ width: 500, height: 420 }, { wideCheck: true, autoSearch: false })).toEqual({ zone: "whole", auto: false });
  });
});

describe("à l'écran (source)", () => {
  const home = code("src/app/(app)/(tabs)/index.tsx");
  const launch = code("src/app/(app)/spot/lancer.tsx");

  it("l'accueil passe la taille de l'écran en pixels ; la branche « capture large » reste, gardée par l'interrupteur éteint (inerte au build 7)", () => {
    expect(home).toContain("const screenPixels = { width: screen.width * PixelRatio.get(), height: screen.height * PixelRatio.get() };");
    const large = home.indexOf("if (VISUAL_CAPTURE_WIDE_CHECK && visualCaptureLooksWide(picked, screenPixels)) return { auto: false, wide: true };");
    expect(large).toBeGreaterThan(-1);
    expect(large).toBeLessThan(home.indexOf("await settleWithin(fetchSearchCapacity()"));
    expect(home).toContain("updateDraft(options.wholeImage.wide ? { crop: WHOLE_IMAGE, zoneByCapture: true } : { crop: WHOLE_IMAGE });");
  });

  it("« Entourez la pièce » dit la légende tant que la zone n'a pas changé ; refusé : la garder après un tracé", () => {
    expect(launch).toContain("caption={zoneFromAi ? t.targeting.aiCaption : zoneFromCapture ? t.targeting.captureCaption : t.targeting.caption}");
    // Lot « socle » du build 7 : les limites ont déménagé dans lib/use-spot-question.ts ; changeZone s'arrête
    // désormais là où commence le bloc partagé. Les deux bornes doivent exister (sinon la tranche irait au bout du fichier).
    const start = launch.indexOf("const changeZone = (next: PieceZone) => {");
    const end = launch.indexOf("const question = useSpotQuestion(");
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const change = launch.slice(start, end);
    expect(change).not.toContain("useEffect(");
    expect(change).toContain("setZoneFromCapture(false);");
    expect(change).toContain("updateDraft({ zoneByCapture: false });");
  });

  it("la légende sur deux lignes est comptée : la photo rétrécit, le bouton reste visible", () => {
    expect(launch).toContain("onCaptionMeasure={measureCaption}");
    // Lot « socle » du build 7 : la hauteur de la photo est calculée par le bloc partagé.
    expect(code("src/lib/use-spot-question.ts")).toContain("context: contextHeights.context + captionExtra(contextHeights.caption, windowHeight - insets.top - insets.bottom),");
  });

  // Build 7 : ces phrases de la politique décrivent encore la règle du build 6, devenue inerte. Elles ne sont PAS
  // changées par le lot « l'attente » (un seul lot touche aux textes juridiques) : le lot « textes juridiques » les
  // remplace et met ce test à sa nouvelle vérité (signalé dans retours6/rapports/attente.md).
  it("le Swift ne connaît pas cette règle ; la politique la dit, FR et EN, avec les deux seuils du code (lot juridique du build 6)", () => {
    expect(code("src/legal/confidentialite.ts")).not.toContain("captureCaption");
    expect(code("plugins/recherche-image/SpottoRechercheImage.swift")).not.toContain("CAPTURE_SILHOUETTE_RATIO");
    const frPolicy = code("src/legal/confidentialite.ts").replace(/\s+/g, " ");
    const enPolicy = code("src/legal/confidentialite.en.ts").replace(/\s+/g, " ");
    expect(frPolicy).toContain(
      "S'il est grand (au moins un cinquième de la surface de l'écran) ou au moins 2,4 fois plus haut que large (comme une silhouette en pied), l'app vous le montre d'abord sur l'écran où vous entourez la pièce, toute l'image déjà choisie : la recherche ne part que lorsque vous touchez « Chercher cette pièce »"
    );
    expect(frPolicy).toContain("Sinon, si votre limite de recherches le permet, la recherche part d'elle-même, sans vous redemander d'entourer la pièce.");
    expect(enPolicy).toContain(
      "If it is large (at least a fifth of the screen's area) or at least 2.4 times taller than it is wide (like a full-length figure), the app first shows it to you on the screen where you circle the piece, with the whole image already selected: the search only starts when you tap “Search for this piece”"
    );
    expect(enPolicy).toContain("Otherwise, if your search limit allows it, the search starts by itself, without asking you to circle the piece again.");
    expect(fr.launch.searchPiece).toBe("Chercher cette pièce");
    expect(en.launch.searchPiece).toBe("Search for this piece");
    // Refusé : l'ancienne promesse, fausse pour une capture large (et pour un partage reçu app ouverte).
    expect(frPolicy).not.toContain("la recherche part dès l'ouverture de l'app");
    expect(enPolicy).not.toContain("the search starts as soon as the app opens");
  });
});

describe("textes FR et EN, mot pour mot", () => {
  it("la légende de la capture large", () => {
    expect(fr.targeting.captureCaption).toBe("Spotto cherchera toute cette image. Pour une seule pièce, entourez-la.");
    expect(en.targeting.captureCaption).toBe("Spotto will search this whole image. For a single piece, circle it.");
  });
});
