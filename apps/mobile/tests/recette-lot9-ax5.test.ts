import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import {
  ACCESSIBILITY_TEXT_SCALE_FROM,
  ACTION_CELL_PADDING,
  ACTION_LABEL_SIZE,
  BUTTON_LABEL,
  LARGEST_TEXT_SCALE,
  SMALLEST_TEXT_CAP,
  SUGGESTION_CARD,
  actionLabelsMaxScale,
  actionsInTwoRows,
  buttonLabelMaxScale,
  cardNameMaxScale,
  recentTileShopStacked,
  sectionTitleMaxScale,
  contentWidth,
  suggestionCardWidth,
  suggestionPersonWidth,
  textWords,
  wordSafeMaxScale,
  wordWidth,
} from "../src/lib/text-fit";
import { PROFILE_GRID_MAX_WIDTH, twoColumnCellWidth } from "../src/lib/cell-width";
import { font, space } from "../src/theme/tokens";

// Recette automatique du lot 9 (20 décembre 2026), à la plus grande taille du texte (AX5, × 3,571), les longs écrans
// capturés jusqu'en bas et la police de l'iPhone imitée : neuf défauts que les captures d'avant n'atteignaient pas.
// - « Collections » débordait de sa case sur la fiche d'une envie (sur « Je l'ai achetée » et hors de l'écran) ;
// - « Enregistrements » (l'entrée des Envies du profil) sortait de l'écran des deux côtés ;
// - « Plus disponible ? » sortait de l'écran sur l'iPhone SE (sur l'iPhone : raccourci, retours du build 12, 80 c) ;
// - « En stock » d'une carte de la grille débordait sur la carte voisine (sur son « · » et sur « Voir chez … ») ;
// - « Suivre » débordait de son bouton, sur celui de la carte voisine (« Comptes à découvrir », Pour vous).
// Rien ne change à la taille normale : chaque plafond reste au-dessus de 1,4 (R20), et la mise en page d'une ligne reste
// celle d'avant jusqu'à la plus grande taille ordinaire.

const ROOT = join(__dirname, "..", "src");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const IPHONES = [320, 375, 390, 393, 440] as const;
const catalogs = { fr, en } as const;

/** Chaque mot du texte tient-il sur `available` points, au plafond `cap` (ou à la plus grande taille, si plus petite) ? */
function everyWordFits(text: string, fontSize: number, cap: number, available: number): boolean {
  const scale = Math.min(cap, LARGEST_TEXT_SCALE);
  return textWords(text).every((word) => wordWidth(word, fontSize, scale) <= available + 0.01);
}

describe("la rangée d'actions : chaque libellé entier dans sa case, tous à la même taille", () => {
  it("fiche d'une envie (« Je l'ai achetée », « Alerte activée », « Collections », « Envoyer ») et Résultat, sur chaque iPhone", () => {
    for (const [name, t] of Object.entries(catalogs)) {
      const rows = [
        [t.result.markAsBought, t.wishAlerts.cellOn, t.wishlistItem.collectionsCell, t.sendSheet.title],
        [t.result.keep, t.sendSheet.title, t.result.moreShort],
        [t.collections.alreadyKept, t.collections.talk],
      ];
      for (const labels of rows) {
        for (const width of IPHONES) {
          const twoPerRow = actionsInTwoRows(width, LARGEST_TEXT_SCALE, labels, labels.length);
          const cap = actionLabelsMaxScale(width, labels, twoPerRow ? 2 : labels.length);
          const cell = contentWidth(width) / (twoPerRow ? 2 : labels.length) - 2 * ACTION_CELL_PADDING;
          for (const label of labels) expect(everyWordFits(label, ACTION_LABEL_SIZE, cap, cell), `${name} ${width} « ${label} » (${cap})`).toBe(true);
          expect(cap).toBeGreaterThanOrEqual(SMALLEST_TEXT_CAP);
          expect(cap).toBeLessThanOrEqual(LARGEST_TEXT_SCALE);
        }
      }
    }
    // Le défaut de la recette : « Collections » ne tenait pas dans sa moitié de rangée à la plus grande taille.
    const half = contentWidth(390) / 2 - 2 * ACTION_CELL_PADDING;
    expect(wordWidth(fr.wishlistItem.collectionsCell, ACTION_LABEL_SIZE, LARGEST_TEXT_SCALE)).toBeGreaterThan(half);
  });

  it("un seul plafond pour toute la rangée (le plus petit) ; largeur inconnue : aucun plafond (comme wordSafeMaxScale)", () => {
    const labels = [fr.result.markAsBought, fr.wishlistItem.collectionsCell];
    const cap = actionLabelsMaxScale(390, labels, 2);
    const cell = contentWidth(390) / 2 - 2 * ACTION_CELL_PADDING;
    expect(cap).toBe(Math.min(...labels.map((label) => wordSafeMaxScale(label, ACTION_LABEL_SIZE, cell))));
    expect(cap).toBeLessThan(LARGEST_TEXT_SCALE);
    expect(actionLabelsMaxScale(0, labels, 2)).toBe(LARGEST_TEXT_SCALE);
  });

  it("le composant commun le donne à chaque libellé, sur la même largeur que la décision « deux par rangée »", () => {
    const row = read("components/action-row.tsx");
    // 30 décembre 2026 : trois cases par rangée quand il y en a cinq (« Essayer », lib/text-fit.ts, actionsPerRow).
    expect(row).toContain("const perRow = actionsPerRow(width, fontScale, labels, cells);");
    expect(row).toContain("const labelCap = actionLabelsMaxScale(width, labels, perRow);");
    expect(row).toContain("<Layout.Provider value={{ share, labelCap }}>");
    expect(row).toContain("<Text style={[look.label, disabled ? look.labelDisabled : null]} maxFontSizeMultiplier={labelCap}>");
    expect(row).toContain("paddingHorizontal: ACTION_CELL_PADDING,");
    // Les cases n'ont pas d'autre réglage de taille : une seule source.
    expect(row.match(/maxFontSizeMultiplier=/g)).toHaveLength(1);
  });
});

describe("les mentions d'une carte (« En stock », « Prix lu sur le site », « Boutique connue ») : jamais plus larges que leur carte", () => {
  it("les trois mentions ont la même règle : elles se resserrent et passent à la ligne dans leur carte", () => {
    for (const path of ["components/stock-note.tsx", "components/shop-price-note.tsx", "components/offer-mark.tsx"]) {
      const note = /\n  note: \{([^}]*)\}/.exec(read(path))?.[1] ?? "";
      expect(note, path).toContain("flexShrink: 1");
      expect(note, path).toContain('maxWidth: "100%"');
      expect(note, path).toContain("minHeight: 32");
    }
  });

  it("« En stock » dans une carte de la grille de 375 pt : ses mots tiennent chacun, pas la mention entière sur une ligne", () => {
    // La carte de l'iPhone SE à la plus grande taille : « En stock » d'une ligne est plus large qu'elle (le débordement de
    // la recette) ; chacun de ses mots y tient (la mention passe à la ligne, sans plafond plus bas).
    const card = (375 - 2 * space.md - space.sm) / 2;
    const cap = wordSafeMaxScale(fr.result.stock.inStock, font.label, card);
    expect(cap).toBe(LARGEST_TEXT_SCALE);
    expect(wordWidth(fr.result.stock.inStock.replace(" ", "\u00a0"), font.label, LARGEST_TEXT_SCALE)).toBeGreaterThan(card - 4);
  });
});

describe("« Plus disponible ? » : une ligne jusqu'à la plus grande taille ordinaire, puis à la ligne entre ses mots", () => {
  const link = read("components/stock-report-sheet.tsx");

  it("le lien passe à la ligne aux tailles d'accessibilité seulement, centré, jamais plus large que sa rangée", () => {
    expect(link).toContain("const wraps = fontScale >= ACCESSIBILITY_TEXT_SCALE_FROM;");
    expect(link).toContain("numberOfLines={wraps ? undefined : 1}");
    expect(link).toContain("style={wraps ? [styles.linkLabel, styles.linkLabelWrapped] : styles.linkLabel}");
    expect(link).toContain('link: { minHeight: size.touchTarget, justifyContent: "center", alignSelf: "flex-start", maxWidth: "100%" },');
    expect(link).toContain('linkLabelWrapped: { textAlign: "center" },');
    expect(link).toContain("maxFontSizeMultiplier={wordSafeMaxScale(t.wishAlerts.reportLink, font.caption, contentWidth(width))}");
    expect(ACCESSIBILITY_TEXT_SCALE_FROM).toBeGreaterThan(1.353);
  });

  it("« disponible ? » reste entier (espace insécable) et tient sur la page de chaque iPhone, à son plafond", () => {
    for (const t of Object.values(catalogs)) {
      expect(t.wishAlerts.reportLink).not.toMatch(/ [?!:]/);
      for (const width of IPHONES) {
        const page = contentWidth(width);
        expect(everyWordFits(t.wishAlerts.reportLink, font.caption, wordSafeMaxScale(t.wishAlerts.reportLink, font.caption, page), page), `${width}`).toBe(true);
      }
    }
    // Sur une ligne, à la plus grande taille, le lien ne tient pas sur la page de l'iPhone SE (le défaut de la recette).
    expect(wordWidth(fr.wishAlerts.reportLink.replace(/ /g, "\u00a0"), font.caption, LARGEST_TEXT_SCALE)).toBeGreaterThan(contentWidth(375));
  });
});

// Nouveau look (version 6) : l'entrée est le titre des envies, « Enregistrements › », en police éditoriale de 20 (avant :
// un bouton de texte et son signet) ; le cadenas et la loupe passent dessous quand ils ne tiennent plus à côté.
describe("« Enregistrements › » (Profil › Envies) : le titre entier à côté de son « › »", () => {
  it("le titre porte son plafond, sur la largeur du contenu (16 pt de marge, 480 au plus) ; le cadenas et la loupe passent dessous", () => {
    const panel = read("components/wishlist-panel.tsx");
    expect(panel).toMatch(/<SectionTitle\s+title=\{t\.savedHub\.title\}\s+open=\{\{ onPress: \(\) => router\.push\(savedHubRoute\(\)\), accessibilityHint: t\.savedHub\.entryHint, testID: "entree-enregistrements" \}\}/);
    const title = read("components/section-title.tsx");
    expect(title).toContain("maxFontSizeMultiplier={sectionTitleMaxScale(width, title, beside ? { text: beside, size: font.secondary, gap: space.md } : undefined, 0, font.part)}");
    expect(title).toContain('<ChevronIcon direction="right" size={16} tint={color.acier} />');
    expect(title).toContain('row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center",');
    expect(title).toContain('open: { flexWrap: "nowrap", alignItems: "center", columnGap: space.xs, minHeight: size.touchTarget,');
    expect(panel).toContain("gridContent: { paddingHorizontal: space.page,");
    expect(panel).toContain("maxWidth: PROFILE_GRID_MAX_WIDTH,");
    expect(PROFILE_GRID_MAX_WIDTH).toBe(640);
  });

  it("sur chaque iPhone, le mot tient à côté du « › » de 16 pt, dans les deux langues", () => {
    // Les largeurs des mots, mesurées dans la police du titre (BodoniModa_500Medium.ttf), en fois la taille : l'estimation
    // de lib/text-fit.ts, plus large de 18 %, tient lieu de place pour le « › ».
    const measured: Record<string, number> = { Enregistrements: 7.68, Saved: 2.75 };
    for (const t of Object.values(catalogs)) {
      const em = measured[t.savedHub.title]!;
      for (const width of IPHONES) {
        const cap = sectionTitleMaxScale(width, t.savedHub.title, undefined, 0, font.part);
        const available = contentWidth(width) - 16 - space.xs;
        expect(em * font.part * Math.min(cap, LARGEST_TEXT_SCALE), `${width} ${cap}`).toBeLessThanOrEqual(available);
        expect(cap).toBeGreaterThanOrEqual(SMALLEST_TEXT_CAP);
      }
    }
    // Le défaut : sans plafond, « Enregistrements » est plus large que l'écran de 390 pt.
    expect(measured[fr.savedHub.title]! * font.part * LARGEST_TEXT_SCALE).toBeGreaterThan(390);
  });
});

describe("« Comptes à découvrir » : « Suivre », « Suivi », « Demandé » entiers dans le bouton de leur carte", () => {
  const labelsOf = (t: typeof fr | typeof en) => [t.userProfile.follow, t.peopleSearch.following, t.privateAccount.requested];

  it("la carte s'élargit pour le libellé le plus large de son bouton, et le bouton porte le plafond de son libellé", () => {
    const cards = read("components/account-suggestions.tsx");
    // Nouveau look (version 6) : plus de carte grise ; la largeur est celle de la personne, sans marge autour.
    expect(cards).toContain("const labels = [t.userProfile.follow, t.peopleSearch.following, t.privateAccount.requested];");
    expect(cards).toContain("const cardWidth = fontScale > 1.1 ? suggestionCardWidth(windowWidth, fontScale, labels) - 2 * SUGGESTION_CARD.padding : suggestionPersonWidth(windowWidth, fontScale, labels);");
    expect(cards).toContain("<View style={[styles.card, { width }]}>");
    expect(cards).toContain('maxFontSizeMultiplier={buttonLabelMaxScale(button.label, width + 2 * (BUTTON_LABEL.compact.padding - SUGGESTION_CARD.followPadding), "compact")}');
    expect(cards).toContain("follow: { paddingHorizontal: SUGGESTION_CARD.followPadding },");
    expect(SUGGESTION_CARD.width).toBe(148);
    expect(SUGGESTION_CARD.padding).toBe(space.md);
  });

  it("à la taille normale (nouveau look) : aucun des trois états ne se coupe, dans les deux langues, sur chaque iPhone", () => {
    for (const t of Object.values(catalogs)) {
      for (const width of IPHONES) {
        for (const scale of [0.823, 1, 1.1]) {
          const person = suggestionPersonWidth(width, scale, labelsOf(t));
          expect(person).toBeGreaterThanOrEqual(88);
          for (const label of labelsOf(t)) expect(everyWordFits(label, BUTTON_LABEL.compact.size, scale, person - 2 * SUGGESTION_CARD.followPadding - 2), `${width} ${scale} « ${label} » ${person}`).toBe(true);
        }
      }
    }
  });

  it("jusqu'à la plus grande taille ordinaire, 148 pt comme avant ; aux tailles d'accessibilité, jamais plus des trois quarts de la page", () => {
    for (const t of Object.values(catalogs)) {
      for (const width of IPHONES) {
        for (const scale of [1, 1.118, 1.235, 1.353]) expect(suggestionCardWidth(width, scale, labelsOf(t))).toBe(SUGGESTION_CARD.width);
        const card = suggestionCardWidth(width, LARGEST_TEXT_SCALE, labelsOf(t));
        expect(card).toBeGreaterThan(SUGGESTION_CARD.width);
        expect(card).toBeLessThanOrEqual(Math.floor(contentWidth(width) * SUGGESTION_CARD.pageShare));
      }
    }
  });

  it("à chaque taille d'accessibilité, chaque état du bouton tient entier, dans les deux langues ; jamais sous 1,4", () => {
    for (const t of Object.values(catalogs)) {
      for (const width of IPHONES) {
        for (const scale of [1.786, 2.143, 2.643, 3.143, LARGEST_TEXT_SCALE]) {
          const inner = suggestionCardWidth(width, scale, labelsOf(t)) - 2 * SUGGESTION_CARD.padding;
          for (const label of labelsOf(t)) {
            const cap = buttonLabelMaxScale(label, inner, "compact");
            expect(cap).toBeGreaterThanOrEqual(SMALLEST_TEXT_CAP);
            expect(everyWordFits(label, BUTTON_LABEL.compact.size, Math.min(cap, scale), inner - 2 * BUTTON_LABEL.compact.padding - 2), `${width} ${scale} « ${label} » ${cap}`).toBe(true);
          }
        }
      }
    }
    // Le défaut : « Suivre » à la plus grande taille, dans la carte de 148 pt.
    expect(wordWidth(fr.userProfile.follow, BUTTON_LABEL.compact.size, LARGEST_TEXT_SCALE)).toBeGreaterThan(SUGGESTION_CARD.width - 2 * SUGGESTION_CARD.padding);
  });
});

describe("« Récemment spottées » : la boutique d'une case sur sa propre ligne quand « date · boutique » ne tient plus", () => {
  it("jusqu'à la plus grande taille ordinaire, jamais (rien ne change) ; aux tailles d'accessibilité, dès que les deux ne tiennent plus ensemble", () => {
    const days = ["Aujourd'hui", "Hier", "Lun. 14 déc."];
    const shops = ["Maison Rivière", "Atelier Lune", "Les Ateliers du Marais"];
    for (const width of IPHONES) {
      const tile = twoColumnCellWidth(width);
      for (const day of days) {
        for (const shop of shops) {
          for (const scale of [1, 1.118, 1.235, 1.353]) expect(recentTileShopStacked(day, shop, tile, scale)).toBe(false);
          expect(recentTileShopStacked(day, null, tile, LARGEST_TEXT_SCALE)).toBe(false);
        }
      }
      // Le défaut vu à la plus grande taille : « Hier · M » (Maison Rivière), sur chaque iPhone.
      expect(recentTileShopStacked("Hier", "Maison Rivière", tile, LARGEST_TEXT_SCALE), `${width}`).toBe(true);
    }
  });

  it("la case écrit la boutique sous la date dans ce cas, raccourcie sur sa ligne au besoin ; sinon à côté, comme avant", () => {
    const tiles = read("components/recent-searches.tsx");
    expect(tiles).toContain("const shopStacked = recentTileShopStacked(day, piece.merchantName, tileWidth, fontScale);");
    expect(tiles).toContain("{piece.merchantName && !shopStacked ? `${day} ·\\u00a0` : day}");
    expect(tiles).toMatch(/\{piece\.merchantName && shopStacked \? \(\s*<Text style=\{\[styles\.meta, \{ maxWidth: tileWidth \}\]\} numberOfLines=\{1\}>\s*\{piece\.merchantName\}/);
    expect(read("lib/text-fit.ts")).toContain("return shopPriceStacked(shop, `${day} ·\\u00a0`, tileWidth, fontScale);");
  });
});

// Retours du build 12, point 80 d (17e, plus grande taille du texte) : le nom d'une proposition à l'étranger écrit plus
// gros que celui de sa voisine (un nom aux mots courts n'avait aucun plafond ; celui d'à côté, un mot long, en avait un).
describe("point 80 d : le nom d'une carte à la même taille que celui de sa voisine, aux tailles d'accessibilité", () => {
  const short = "Sac en cuir";
  const long = "Escarpins vernis";
  it("aux tailles d'accessibilité, le plus petit des deux plafonds ; les deux cartes d'une rangée ont le même", () => {
    for (const width of IPHONES) {
      const card = twoColumnCellWidth(width);
      const own = wordSafeMaxScale(short, font.secondary, card);
      const other = wordSafeMaxScale(long, font.secondary, card);
      // Le défaut : seul, le nom aux mots courts grandit plus que son voisin.
      expect(own, `${width}`).toBeGreaterThan(other);
      for (const scale of [ACCESSIBILITY_TEXT_SCALE_FROM, 1.786, 2.643, LARGEST_TEXT_SCALE]) {
        expect(cardNameMaxScale(short, card, scale, long), `${width} ${scale}`).toBe(other);
        expect(cardNameMaxScale(long, card, scale, short), `${width} ${scale}`).toBe(other);
        // Jamais sous 1,4 ; seule (sans voisine) : son propre plafond.
        expect(cardNameMaxScale(short, card, scale, long)).toBeGreaterThanOrEqual(SMALLEST_TEXT_CAP);
        expect(cardNameMaxScale(short, card, scale)).toBe(own);
        expect(cardNameMaxScale(short, card, scale, null)).toBe(own);
      }
    }
  });

  it("jusqu'à la plus grande taille ordinaire, rien ne change : le plafond du nom seul, comme avant", () => {
    for (const width of IPHONES) {
      const card = twoColumnCellWidth(width);
      for (const scale of [1, 1.118, 1.235, 1.353]) expect(cardNameMaxScale(short, card, scale, long)).toBe(wordSafeMaxScale(short, font.secondary, card));
    }
  });

  it("la carte passe le nom de sa voisine (les grilles donnent déjà la voisine de la rangée)", () => {
    expect(read("components/proposal-card.tsx")).toContain("maxFontSizeMultiplier={cardNameMaxScale(piece.name, cardWidth, fontScale, neighbour?.name)}");
    for (const grid of ["app/(app)/spot/result.tsx", "components/price-sorted-list.tsx", "components/no-price-section.tsx", "components/result-complement.tsx", "components/words-outcome.tsx"]) {
      expect(read(grid), grid).toContain("neighbour={list[i ^ 1]?.piece}");
    }
  });
});

// Point 80 b : les 4 points d'air du lot 9 n'y suffisaient pas sur l'iPhone ; remplacés par une largeur maximale
// calculée (tests/recette-lot10.test.ts).
