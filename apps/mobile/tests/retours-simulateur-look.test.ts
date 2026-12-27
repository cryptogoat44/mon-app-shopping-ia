import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { cappedType } from "../src/lib/capped-type";
import { pageForButton } from "../src/lib/words-outcome";

// Recette au simulateur du nouveau look (24 décembre 2026, commit 1b92427) : ce qui a été corrigé, et ne doit pas revenir.
// L'ouverture rejouée : tests/ouverture-eau.test.ts ; « Coller » en très grand texte : tests/lien-et-lecteur.test.ts.

const read = (path: string) => readFileSync(join(__dirname, "..", "src", path), "utf8");

describe("un même texte à deux plafonds (AX3 : « Camille (te » coupé net dans le Fil)", () => {
  it("la taille écrite suit le texte de l'iPhone jusqu'au plafond, et lui seul", () => {
    expect(cappedType(15, 21, 1, 1.4)).toEqual({ fontSize: 15, lineHeight: 21 });
    expect(cappedType(10, 20, 2.5, 1.5)).toEqual({ fontSize: 15, lineHeight: 30 });
    expect(cappedType(10, 20, 1.2, 1.5)).toEqual({ fontSize: 12, lineHeight: 24 });
    expect(cappedType(10, 20, 0, 1.5)).toEqual({ fontSize: 10, lineHeight: 20 });
  });

  it("là où le plafond dépend du voisin, la taille est écrite en clair : React Native ne regarde pas le plafond", () => {
    // La raison, dans React Native lui-même : si elle disparaît, ces tailles écrites ne servent plus.
    const cache = readFileSync(join(__dirname, "../../../node_modules/react-native/ReactCommon/react/renderer/textlayoutmanager/TextMeasureCache.h"), "utf8");
    const same = cache.slice(cache.indexOf("inline bool areTextAttributesEquivalentLayoutWise"), cache.indexOf("inline size_t textAttributesHashLayoutWise"));
    expect(same).toContain("fontSizeMultiplier");
    expect(same).not.toContain("maxFontSizeMultiplier");
    const post = read("components/post-card.tsx");
    expect(post).not.toContain("maxFontSizeMultiplier={authorCap}");
    expect(post.match(/fontScale, authorCap\)\]\}[^>]*allowFontScaling=\{false\}/g)).toHaveLength(2);
    const caption = read("components/piece-caption.tsx");
    for (const cap of ["nameCap", "priceCap", "detailCap"]) {
      expect(caption).not.toContain(`maxFontSizeMultiplier={layout.${cap}}`);
      expect(caption).toContain(`fontScale, layout.${cap})`);
    }
    expect(read("components/proposal-card.tsx")).not.toContain("maxFontSizeMultiplier={linkCap}");
  });
});

describe("« Entourez la pièce » : la page ne reste pas descendue (deux fois sur TikTok, 14 à 19 points)", () => {
  it("le bouton dépasse : la page descend juste assez, 8 points d'air", () => {
    expect(pageForButton({ overflow: 40, scrollY: 0, moved: false })).toBe(48);
    expect(pageForButton({ overflow: 6, scrollY: 10, moved: true })).toBe(24);
  });

  it("le cadre a rétréci et tout tient : la page descendue d'elle-même remonte en haut, une fois", () => {
    expect(pageForButton({ overflow: -60, scrollY: 17, moved: true })).toBe(0);
    expect(pageForButton({ overflow: -60, scrollY: 0, moved: true })).toBeNull();
  });

  it("jamais quand la personne a fait défiler elle-même, ni si le bouton sortirait de nouveau de l'écran", () => {
    expect(pageForButton({ overflow: -60, scrollY: 17, moved: false })).toBeNull();
    expect(pageForButton({ overflow: -5, scrollY: 40, moved: true })).toBeNull();
  });
});

describe("« Réduire les animations » : l'ouverture ne montre que son fond", () => {
  it("pas de « S » fixe, peint pour le gris de l'attente : il paraissait dans un halo", () => {
    expect(read("components/opening.tsx")).toMatch(/\{skip \? null : \(\s*<View [^>]*>\s*<View [^>]*>\s*<WaterFilm /);
  });
});
