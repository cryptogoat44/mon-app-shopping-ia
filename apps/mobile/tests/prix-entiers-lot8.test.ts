import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ACCESSIBILITY_TEXT_SCALE_FROM,
  LARGEST_TEXT_SCALE,
  SETTINGS_SWITCH_WIDTH,
  SETTINGS_VALUE_ROW,
  SMALLEST_TEXT_CAP,
  SWITCH_ROW,
  SYSTEM_FONT_MARGIN,
  buttonLabelMaxScale,
  buttonRowStacked,
  contentWidth,
  fontMargin,
  oneLineMaxScale,
  oneLineWidth,
  recentTilePriceBeside,
  RECENT_TILE_PRICE,
  sectionTitleMaxScale,
  settingsRowTitleMaxScale,
  shopPriceStacked,
  switchRowTitleMaxScale,
  textWords,
  wordFits,
  wordSafeMaxScale,
  wordWidth,
  wordWidthEm,
} from "../src/lib/text-fit";
import { twoColumnCellWidth } from "../src/lib/cell-width";
import { formatPrice } from "../src/lib/format";
import { menuPlacement, previewFitFor, previewLinesFor, REACTION_BADGE_OVERHANG } from "../src/lib/message-thread";
import { font, space } from "../src/theme/tokens";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";

// Recette du build 12, lot 8, au simulateur (19 décembre 2026, quatre iPhone : 375, 390, 393 et 440 points) :
// points 73 (un prix coupé), 75 (des mots coupés en deux), 76 (« M. · 129 € ») et 77 (la copie illisible d'un long
// message dans son menu).
const read = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");
const SCALES = { normal: 1, xxxl: 1.353, ax1: 1.786, ax2: 2.143, ax3: 2.643, ax4: 3.143, ax5: 3.571 } as const;
const ALL_SCALES = Object.values(SCALES);
const ORDINARY = [SCALES.normal, SCALES.xxxl];
const WIDTHS = [375, 390, 393, 440];

describe("point 75 · la marge de la police système (San Francisco), dans toutes les estimations", () => {
  it("3,5 % de plus sur un mot en police système ; rien sur la police éditoriale, mesurée dans son fichier", () => {
    expect(SYSTEM_FONT_MARGIN).toBe(1.035);
    expect(fontMargin("system")).toBe(SYSTEM_FONT_MARGIN);
    expect(fontMargin("serif")).toBe(1);
    expect(wordWidth("Désactiver", 16, 2)).toBeCloseTo(wordWidthEm("Désactiver") * SYSTEM_FONT_MARGIN * 16 * 2, 6);
    expect(wordWidth("Désactiver", 16, 2, "serif")).toBeCloseTo(wordWidthEm("Désactiver", "serif") * 16 * 2, 6);
    // Le plafond « mot entier » d'un mot en police système compte la marge : le mot y tient avec elle, pas sans.
    const cap = wordSafeMaxScale("Statistiques", font.secondary, 200);
    expect(cap).toBeGreaterThan(SMALLEST_TEXT_CAP);
    expect(cap).toBeLessThan(LARGEST_TEXT_SCALE);
    expect(wordWidthEm("Statistiques") * SYSTEM_FONT_MARGIN * font.secondary * cap).toBeLessThanOrEqual(200);
    expect(wordWidthEm("Statistiques") * SYSTEM_FONT_MARGIN * font.secondary * (cap + 0.02)).toBeGreaterThan(200);
  });

  it("rien ne change à la taille normale ni jusqu'à la plus grande taille ordinaire : un plafond n'est jamais sous 1,4", () => {
    const words = ["Désactiver", "Afficher", "Statistiques", "d'usage", "CONFIDENTIALITÉ", "Appareil", "1\u202f245,99\u00a0€"];
    for (const word of words) {
      for (const available of [40, 80, 120, 200, 320]) {
        const cap = wordSafeMaxScale(word, font.secondary, available);
        expect(cap, `${word} / ${available}`).toBeGreaterThanOrEqual(SMALLEST_TEXT_CAP);
        expect(cap).toBeLessThanOrEqual(LARGEST_TEXT_SCALE);
        expect(oneLineMaxScale(word, font.secondary, available)).toBeGreaterThanOrEqual(SMALLEST_TEXT_CAP);
      }
    }
    expect(Math.max(...ORDINARY)).toBeLessThan(SMALLEST_TEXT_CAP);
  });

  it("au plafond, chaque mot tient avec la marge (sauf le plancher de 1,4, qui ne réduit jamais un texte)", () => {
    for (const word of ["Désactiver", "Statistiques", "d'usage", "dernières", "captures", "Afficher"]) {
      for (const available of [90, 140, 200, 260]) {
        const cap = wordSafeMaxScale(word, font.secondary, available);
        if (cap > SMALLEST_TEXT_CAP) expect(wordFits(word, font.secondary, cap, available), `${word} / ${available}`).toBe(true);
      }
    }
  });
});

describe("point 75 · « Statistiques d'usage », « Afficher mes dernières captures » : les titres à côté d'un interrupteur", () => {
  const titles = [fr.settings.analyticsTitle, fr.settings.screenshotsTitle, en.settings.analyticsTitle, en.settings.screenshotsTitle];

  it("le titre ne grandit que tant que chacun de ses mots tient à côté de l'interrupteur, sur les quatre iPhone", () => {
    // Nouveau look (version 6) : le titre en 16, à 16 du bord du bloc, et 8 avant l'interrupteur (51 de large).
    expect(SWITCH_ROW).toEqual({ size: font.button, padding: space.md, gap: space.md });
    expect(SETTINGS_VALUE_ROW).toMatchObject({ titleSize: font.button, padding: space.md });
    expect(SETTINGS_SWITCH_WIDTH).toBe(51);
    const rowCap = (width: number, title: string) => settingsRowTitleMaxScale(width, title, SETTINGS_SWITCH_WIDTH + space.sm);
    for (const width of WIDTHS) {
      const room = contentWidth(width) - 2 * SETTINGS_VALUE_ROW.padding - space.sm - SETTINGS_SWITCH_WIDTH;
      for (const title of titles) {
        const cap = rowCap(width, title);
        for (const scale of ALL_SCALES) {
          const shown = Math.min(scale, cap);
          for (const word of textWords(title)) expect(wordFits(word, SETTINGS_VALUE_ROW.titleSize, shown, room), `${title} · ${word} · ${width} · ${scale}`).toBe(true);
        }
        // Le plafond resté dans components/settings-group.tsx est le même, à 16 de l'interrupteur au lieu de 8.
        expect(switchRowTitleMaxScale(width, title)).toBeLessThanOrEqual(cap);
      }
    }
    // « Statistiques » ne tenait pas en AX5 sur 375 points : il est plafonné.
    expect(rowCap(375, fr.settings.analyticsTitle)).toBeLessThan(LARGEST_TEXT_SCALE);
  });

  // Nouveau look (version 6) : une seule ligne à interrupteur pour tous les réglages (components/settings-rows.tsx,
  // SettingsRow) ; plus aucun réglage ne dessine le sien.
  it("TOUTES les lignes à interrupteur des Réglages ont ce plafond (components/settings-rows.tsx, SettingsRow)", () => {
    const row = read("components/settings-rows.tsx");
    expect(row.match(/<Switch\b/g)).toHaveLength(1);
    expect(row).toMatch(/^ {2}row: \{ minHeight: size\.settingsRow, paddingHorizontal: space\.md, .*gap: space\.sm \},$/m);
    expect(row).toMatch(/^ {2}title: \{ flex: 1, .*fontSize: font\.button,/m);
    const files = [
      ...readdirSync(join(__dirname, "../src/components"))
        .filter((f) => f.endsWith(".tsx"))
        .map((f) => `components/${f}`),
      "app/(app)/settings.tsx",
    ];
    // Les seules autres places d'un interrupteur : la feuille de l'alerte de prix et celle d'un essai publié dans le Fil
    // (pas des lignes de Réglages). 1er janvier 2027 (essai du build 16) : et les deux alertes d'une pièce, sur la carte et dans la page.
    expect(files.filter((file) => /<Switch\b/.test(read(file))).sort()).toEqual(["components/alert-switches.tsx", "components/settings-rows.tsx", "components/tryon-publish-sheet.tsx", "components/wish-alert-sheet.tsx"]);
    // Le plafond de la ligne compte l'interrupteur : « mot entier », marge de la police système comprise.
    const before = row.slice(0, row.search(/<Switch\b/));
    const title = before.slice(before.lastIndexOf("<Text style={styles.title}"));
    expect(title.slice(0, title.indexOf(">"))).toContain("maxFontSizeMultiplier={settingsRowTitleMaxScale(width, props.title, SETTINGS_SWITCH_WIDTH + space.sm)}");
    // Les onze lignes de la recette (dont « Statistiques d'usage » et « Afficher mes dernières captures ») y passent toutes.
    const rows = files.flatMap((file) => [...read(file).matchAll(/<SettingsRow\b(?:(?!\/>|<SettingsRow\b)[\s\S])*?\bswitchValue=/g)].map(() => file));
    expect(rows.length).toBeGreaterThanOrEqual(12);
    expect(rows).toContain("app/(app)/settings.tsx");
    expect(rows).toContain("components/latest-screenshots-setting.tsx");
    expect(read("app/(app)/settings.tsx")).toMatch(/<SettingsRow\s+title=\{t\.settings\.analyticsTitle\}/);
    expect(read("components/latest-screenshots-setting.tsx")).toMatch(/<SettingsRow\s+title=\{t\.settings\.screenshotsTitle\}/);
  });
});

describe("point 75 · les autres mots coupés que la recette automatique a trouvés en AX5 (375 et 390 points)", () => {
  it("« boutique / s » : le titre « Cette pièce dans d'autres boutiques » est plafonné mot entier (components/result-complement.tsx)", () => {
    const complement = read("components/result-complement.tsx");
    expect(complement).toContain('<Text style={styles.sectionTitle} accessibilityRole="header" maxFontSizeMultiplier={sectionTitleMaxScale(windowWidth, title)}>');
    for (const width of WIDTHS) {
      const cap = sectionTitleMaxScale(width, fr.result.complementTitleAi);
      for (const word of textWords(fr.result.complementTitleAi)) expect(wordFits(word, font.title, Math.min(SCALES.ax5, cap), contentWidth(width), "serif"), `${word} · ${width}`).toBe(true);
    }
  });

  it("« trouvail / les » : le nom et la bio de « Mon profil », à côté de la photo, sont plafonnés mot entier", () => {
    const mine = read("app/(app)/(tabs)/profile/index.tsx");
    // Nouveau look (version 6) : 16 entre la photo (72) et le texte ; la mesure suit l'écart du style.
    expect(mine).toContain("const whoWidth = rowWidth(windowWidth, { maxWidth: PROFILE_GRID_MAX_WIDTH, beside: 72 + space.md });");
    expect(mine).toContain('head: { paddingHorizontal: space.page, paddingTop: space.sm, flexDirection: "row", gap: space.md, alignItems: "center" },');
    expect(mine).toContain("<Text style={styles.bio} maxFontSizeMultiplier={wordSafeMaxScale(profile.bio, font.secondary, whoWidth)}>");
    expect(mine).toContain('maxFontSizeMultiplier={wordSafeMaxScale(profile?.displayName ?? "", font.body, whoWidth)}');
  });
});

describe("point 75 · « Désactiver », « Afficher » : deux boutons côte à côte, ou l'un sous l'autre", () => {
  // La carte « Ce que vos amis peuvent voir » (16 de marge d'écran, 16 dans la carte) et la question des captures de
  // Spotter (le contenu, 1 de filet et 16 de marge).
  const noticeWidth = (width: number) => Math.min(width - 2 * space.md, 640) - 2 * space.md;
  const answersWidth = (width: number) => contentWidth(width) - 2 * (1 + space.md);
  const pairs = [
    { name: "notice fr", width: noticeWidth, buttons: [{ label: fr.friendShelves.noticeOff }, { label: fr.friendShelves.noticeOk }] },
    { name: "notice en", width: noticeWidth, buttons: [{ label: en.friendShelves.noticeOff }, { label: en.friendShelves.noticeOk }] },
    { name: "captures fr", width: answersWidth, buttons: [{ label: fr.spotter.screenshotsShow }, { label: fr.spotter.screenshotsLater, kind: "text" as const }] },
    { name: "captures en", width: answersWidth, buttons: [{ label: en.spotter.screenshotsShow }, { label: en.spotter.screenshotsLater, kind: "text" as const }] },
  ];

  it("à la taille normale, côte à côte comme avant sur les quatre iPhone", () => {
    for (const pair of pairs) for (const width of WIDTHS) expect(buttonRowStacked(pair.buttons, pair.width(width), SCALES.normal), `${pair.name} · ${width}`).toBe(false);
  });

  it("à toutes les tailles, aucun mot de libellé ne se coupe : dans sa moitié, ou sur toute la largeur une fois empilés", () => {
    for (const pair of pairs) {
      for (const width of WIDTHS) {
        const total = pair.width(width);
        for (const scale of ALL_SCALES) {
          const stacked = buttonRowStacked(pair.buttons, total, scale);
          const each = stacked ? total : (total - space.sm) / 2;
          for (const { label, kind = "regular" } of pair.buttons) {
            const cap = buttonLabelMaxScale(label, each, kind);
            const padding = kind === "text" ? space.sm : space.lg;
            for (const word of textWords(label)) expect(wordFits(word, font.button, Math.min(scale, cap), each - 2 * padding - 2), `${pair.name} · ${word} · ${width} · ${scale}`).toBe(true);
          }
        }
      }
    }
  });

  it("« Désactiver » et « Afficher » passent l'un sous l'autre dès la première taille d'accessibilité sur 375 points", () => {
    expect(buttonRowStacked(pairs[0]!.buttons, noticeWidth(375), SCALES.ax1)).toBe(true);
    expect(buttonRowStacked(pairs[2]!.buttons, answersWidth(375), SCALES.ax1)).toBe(true);
  });

  it("les deux cartes empilent leurs boutons et plafonnent leurs libellés (components/friend-shelves-notice.tsx, latest-screenshots.tsx)", () => {
    const notice = read("components/friend-shelves-notice.tsx");
    expect(notice).toContain("const stacked = buttonRowStacked([{ label: t.friendShelves.noticeOff }, { label: t.friendShelves.noticeOk }], buttonsWidth, fontScale);");
    expect(notice).toContain("<View style={stacked ? styles.buttonsStacked : styles.buttons}>");
    // Lot 10 : les deux libellés au même plafond, le plus petit des deux (tests/recette-lot10.test.ts).
    expect(notice).toContain("const labelCap = smallestCap(buttonLabelMaxScale(t.friendShelves.noticeOff, buttonWidth), buttonLabelMaxScale(t.friendShelves.noticeOk, buttonWidth));");
    expect(notice).toContain("maxFontSizeMultiplier={labelCap}");
    expect(notice).toContain("buttonsStacked: { gap: space.sm, marginTop: space.sm },");
    const shots = read("components/latest-screenshots.tsx");
    expect(shots).toContain('const stacked = buttonRowStacked([{ label: t.spotter.screenshotsShow }, { label: t.spotter.screenshotsLater, kind: "text" }], answersWidth, fontScale);');
    expect(shots).toContain('maxFontSizeMultiplier={buttonLabelMaxScale(t.spotter.screenshotsLater, answerWidth, "text")}');
  });
});

describe("point 73 · un prix n'est jamais coupé", () => {
  const prices = [formatPrice(245, "EUR", "fr"), formatPrice(1245.99, "EUR", "fr"), formatPrice(89, "USD", "fr"), formatPrice(1245.99, "USD", "en")];

  it("« Récemment spottées » : à côté du nom à la taille normale (rien ne change), dessous quand il n'y tient plus entier", () => {
    expect(RECENT_TILE_PRICE).toEqual({ share: 0.6, size: font.secondary });
    for (const width of WIDTHS) {
      const tile = twoColumnCellWidth(width);
      for (const price of prices) expect(recentTilePriceBeside(price, tile, SCALES.normal), `${price} · ${width}`).toBe(true);
      // Le prix de la recette : « 245… » en AX3 sur 390 points, « 24… » en AX5 sur les quatre iPhone.
      expect(recentTilePriceBeside(formatPrice(245, "EUR", "fr"), tile, SCALES.ax5)).toBe(false);
    }
    expect(recentTilePriceBeside(formatPrice(245, "EUR", "fr"), twoColumnCellWidth(390), SCALES.ax3)).toBe(false);
  });

  it("aux tailles d'accessibilité, le prix ne reste à côté du nom que si le nom y tient en entier avec lui (point 76)", () => {
    const price = formatPrice(129, "EUR", "fr");
    const long = "Sac seau en cuir camel grainé, bandoulière";
    for (const width of WIDTHS) {
      const tile = twoColumnCellWidth(width);
      // Rien ne change à la taille normale ni à la plus grande taille ordinaire : le nom se raccourcit à côté du prix.
      for (const scale of ORDINARY) expect(recentTilePriceBeside(price, tile, scale, long)).toBe(true);
      // Dès 1,5 : le nom réduit à « Sac… » devant le prix (la recette, « très grand » à 1,8) laisse sa ligne au nom.
      for (const scale of ALL_SCALES.filter((s) => s >= ACCESSIBILITY_TEXT_SCALE_FROM)) expect(recentTilePriceBeside(price, tile, scale, long), `${width} · ${scale}`).toBe(false);
      // Un nom court qui tient avec le prix le garde à côté.
      expect(recentTilePriceBeside(price, tile, SCALES.ax1, "Top")).toBe(oneLineWidth("Top", 15, SCALES.ax1) + space.sm + oneLineWidth(price, 15, SCALES.ax1) <= tile);
    }
  });

  it("à côté du nom, il tient entier dans sa part ; dessous, son plafond le garde sur une ligne de la case", () => {
    for (const width of WIDTHS) {
      const tile = twoColumnCellWidth(width);
      for (const price of prices) {
        for (const scale of ALL_SCALES) {
          if (recentTilePriceBeside(price, tile, scale)) expect(oneLineWidth(price, RECENT_TILE_PRICE.size, scale)).toBeLessThanOrEqual(tile * RECENT_TILE_PRICE.share);
          else {
            const cap = oneLineMaxScale(price, RECENT_TILE_PRICE.size, tile);
            expect(oneLineWidth(price, RECENT_TILE_PRICE.size, Math.min(scale, cap)), `${price} · ${width} · ${scale}`).toBeLessThanOrEqual(tile);
          }
        }
      }
    }
  });

  it("la case : le prix dessous n'a pas de limite de lignes (jamais « … ») (components/recent-searches.tsx)", () => {
    const tiles = read("components/recent-searches.tsx");
    expect(tiles).toContain("const priceBeside = price ? recentTilePriceBeside(price, tileWidth, fontScale, piece.name) : true;");
    expect(tiles).toContain("{price && priceBeside ? (\n                  <Text style={styles.price} numberOfLines={1}>");
    const below = tiles.slice(tiles.indexOf("{price && !priceBeside ? ("), tiles.indexOf("{/* À 320 points"));
    expect(below).toContain("<Text style={[styles.priceBelow, { maxWidth: tileWidth }]} maxFontSizeMultiplier={oneLineMaxScale(price, RECENT_TILE_PRICE.size, tileWidth)}>");
    expect(below).not.toContain("numberOfLines");
  });

  it("« Pièces trouvées depuis cette vidéo » : une boutique longue ne cache plus le prix (components/instagram-elsewhere-card.tsx)", () => {
    const card = read("components/instagram-elsewhere-card.tsx");
    // Refusé : la boutique et le prix dans un seul texte d'une ligne (le prix, au bout, disparaissait le premier).
    expect(card).not.toContain('{shop && price ? " · " : ""}');
    expect(card).toContain("detailsPrice: { flexShrink: 0 },");
    expect(card).toContain("detailsShop: { flexShrink: 1 },");
    const price = card.slice(card.indexOf("<Text style={[styles.rowDetails, styles.detailsPrice]}"), card.indexOf("</Text>", card.indexOf("<Text style={[styles.rowDetails, styles.detailsPrice]}")));
    expect(price).not.toContain("numberOfLines");
  });

  it("la bannière « Votre pièce est trouvée » : « dès 49 € » prend les lignes qu'il lui faut aux tailles d'accessibilité", () => {
    const banner = read("components/search-ready-banner.tsx");
    expect(banner).toContain("const detailLines = fontScale >= ACCESSIBILITY_TEXT_SCALE_FROM ? undefined : 2;");
    expect(banner).toContain("<Text style={styles.detail} numberOfLines={detailLines} maxFontSizeMultiplier={wordSafeMaxScale(texts.detail, font.caption, textWidth)}>");
    expect(ACCESSIBILITY_TEXT_SCALE_FROM).toBeGreaterThan(SCALES.xxxl);
  });
});

describe("point 76 · « boutique · prix » d'une carte : sur deux lignes quand ils ne tiennent plus ensemble", () => {
  const besideShop = (price: string) => `\u00a0· ${price}`;
  const card = (width: number) => twoColumnCellWidth(width);

  it("rien ne change jusqu'à la plus grande taille ordinaire, même pour une boutique très longue", () => {
    for (const width of WIDTHS) {
      for (const scale of ORDINARY) {
        expect(shopPriceStacked("Les Ateliers du Marais", besideShop("129\u00a0€"), card(width), scale)).toBe(false);
        expect(shopPriceStacked("Maison Rivière", besideShop("1\u202f249\u00a0€"), card(width), scale)).toBe(false);
      }
    }
  });

  it("aux tailles d'accessibilité : sur une ligne seulement si la boutique et le prix entiers y tiennent", () => {
    for (const width of WIDTHS) {
      for (const scale of ALL_SCALES.filter((s) => s >= ACCESSIBILITY_TEXT_SCALE_FROM)) {
        for (const [shop, price] of [["Maison Rivière", "129\u00a0€"], ["Mango", "49\u00a0€"], ["Les Ateliers du Marais", "310\u00a0€"]] as const) {
          const priceText = besideShop(price);
          const cap = oneLineMaxScale(priceText, font.caption, card(width));
          if (!shopPriceStacked(shop, priceText, card(width), scale, cap)) {
            expect(oneLineWidth(shop, font.caption, scale) + oneLineWidth(priceText, font.caption, Math.min(scale, cap)), `${shop} · ${width} · ${scale}`).toBeLessThanOrEqual(card(width));
          }
        }
      }
    }
    // La limite de la recette : « M. · 129 € » en AX5 sur 390 points.
    expect(shopPriceStacked("Maison Rivière", besideShop("129\u00a0€"), card(390), SCALES.ax5, oneLineMaxScale(besideShop("129\u00a0€"), font.caption, card(390)))).toBe(true);
  });

  it("la carte décide avec sa voisine de rangée ; les cinq grilles la lui donnent (components/proposal-card.tsx)", () => {
    const proposal = read("components/proposal-card.tsx");
    expect(proposal).toContain("if (shownPrice(piece)?.from === true) return true;");
    expect(proposal).toContain(
      "cardShopPriceStacked(piece, cardWidth, fontScale) ||\n    (fontScale >= ACCESSIBILITY_TEXT_SCALE_FROM && neighbour !== undefined && cardShopPriceStacked(neighbour, cardWidth, fontScale));"
    );
    // Empilés : la boutique sur sa ligne (raccourcie là si besoin), le prix sur la sienne, sans limite de lignes.
    const stacked = proposal.slice(proposal.indexOf("if (stacked) {"), proposal.indexOf("return (", proposal.indexOf("if (stacked) {") + 30));
    expect(stacked).toContain("{price ? <Text style={styles.cardMeta} maxFontSizeMultiplier={priceCap}>{price}</Text> : null}");
    for (const file of ["components/words-outcome.tsx", "components/price-sorted-list.tsx", "components/result-complement.tsx", "app/(app)/spot/result.tsx"]) {
      expect(read(file), file).toContain("neighbour={list[i ^ 1]?.piece}");
    }
  });
});

describe("point 77 · la copie d'un long message dans son menu : son début, à la taille de la conversation", () => {
  const base = { top: 55, bottom: 844 - 70 - 16, gap: 10, capsuleHeight: 52, messageTop: 107 };

  it("un message qui tient : rien ne change (ni lignes en moins, ni réduction)", () => {
    expect(previewLinesFor({ anchorHeight: 60, room: 300, textHeight: 44, line: 22 })).toBeNull();
    expect(previewLinesFor({ anchorHeight: 300, room: 300, textHeight: 280, line: 22 })).toBeNull();
    expect(previewFitFor(60, 300, true)).toBeNull();
  });

  it("trop haut : les lignes entières qui tiennent dans la place, le reste de la bulle (citation, marges) gardé", () => {
    // AX5 : une ligne de 22 × 3,571 points ; la bulle a 100 points autour de son texte.
    const line = 22 * SCALES.ax5;
    const fit = previewLinesFor({ anchorHeight: 2100, room: 400, textHeight: 2000, line })!;
    expect(fit.lines).toBe(Math.floor((400 - 100) / line));
    expect(fit.height).toBeCloseTo(100 + fit.lines * line, 6);
    expect(fit.height).toBeLessThanOrEqual(400);
    // Pas même une ligne : pas de copie (jamais une copie réduite) ; sans texte mesuré : la réduction d'avant.
    expect(previewLinesFor({ anchorHeight: 2100, room: 150, textHeight: 2000, line })).toBeNull();
    expect(previewLinesFor({ anchorHeight: 2100, room: 400, textHeight: 0, line })).toBeNull();
  });

  it("la place est recalculée pour la bulle raccourcie : 10 points entre elle et le menu (croquis 59), sans réduction", () => {
    const line = 22 * SCALES.ax5;
    const full = menuPlacement({ ...base, anchorTop: 120, anchorHeight: 2100, menuHeight: 290, overhang: REACTION_BADGE_OVERHANG });
    const fit = previewLinesFor({ anchorHeight: 2100, room: full.previewHeight, textHeight: 2000, line })!;
    const place = menuPlacement({ ...base, anchorTop: 120, anchorHeight: fit.height, menuHeight: 290, overhang: REACTION_BADGE_OVERHANG });
    expect(place.previewHeight).toBeCloseTo(fit.height, 6);
    expect(previewFitFor(fit.height, place.previewHeight, true)).toBeNull();
    if (place.side === "below") expect(place.menuTop).toBeCloseTo(place.previewTop + fit.height + REACTION_BADGE_OVERHANG + 10, 6);
    else expect(place.menuTop + 290 + 10 + 52 + 10).toBeCloseTo(place.previewTop, 6);
  });

  it("le menu et la conversation : la même bulle, son texte au même plafond, limité aux premières lignes", () => {
    const sheet = read("components/message-actions-sheet.tsx");
    expect(sheet).toContain("const place = anchor && copy && copy.height < anchor.height ? placeFor(anchor, copy.height, copy.height) : fullPlace;");
    expect(sheet).toContain("const lifted = typeof preview === \"function\" ? preview(copy ? copy.lines : null) : preview;");
    expect(sheet).toContain("{lifted && anchor && place && !noRoom ? (");
    expect(sheet).toContain('testID="message-souleve"');
    const screen = read("app/(app)/conversation.tsx");
    expect(screen).toContain("const textCap = wordSafeMaxScale(shownText, font.body, bubbleTextWidth(windowWidth));");
    expect(screen).toContain("const textLine = lineHeight.body * Math.min(fontScale || 1, textCap);");
    expect(screen).toContain("maxFontSizeMultiplier={textCap} numberOfLines={lifted && previewLines ? previewLines : undefined}");
    expect(screen).toContain("previewLines={lines}");
  });
});
