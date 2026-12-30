import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { en } from "../src/i18n/en";
import { fr } from "../src/i18n/fr";
import {
  ACCESSIBILITY_TEXT_SCALE_FROM,
  BUTTON_LABEL,
  SMALLEST_TEXT_CAP,
  buttonLabelMaxScale,
  contentWidth,
  estimatedTextWidth,
  settingsRowTitleMaxScale,
  settingsValueStacked,
  SETTINGS_VALUE_ROW,
  smallestCap,
  textWords,
  wordWidth,
} from "../src/lib/text-fit";
import { frameInnerWidth } from "../src/lib/cell-width";
import { menuFitCap, menuMaxHeight, menuPlacement, previewLinesFor, previewMinRoom, PREVIEW_MIN_LINES } from "../src/lib/message-thread";
import { font, space } from "../src/theme/tokens";

// Lot 10 (21 décembre 2026) : les défauts restants du rapport du simulateur sur le lot 9 (abe8fad, quatre iPhone).
// - « Exporter mes données » tranché dans le menu d'iOS 26 aux tailles d'accessibilité ;
// - iPhone SE, très grand texte : plus de copie du message au-dessus de son menu, ou « Je te l'env… » ;
// - « Apparen / ce » à côté de « Sombre » (iOS 18, troisième taille d'accessibilité) ;
// - « Voir chez Maroquine / rie » (fiche d'une envie, plus grande taille) ;
// - « No… » sous « Mes collections » (plus grande taille ; nouveau look, version 6 : la case s'élargit avec le mot) ;
// - « Désactiver » et « OK » l'un sous l'autre : « OK » bien plus grand (même taille désormais).
// Le repère de l'outil des parcours (« Photo, Ajouter une photo ») : apps/backend/tests/parcoursIphoneLots.test.ts.

const ROOT = join(__dirname, "..", "src");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

/** Les tailles du texte d'iOS lues par React Native : la plus grande ordinaire, puis AX1, AX3 et AX5. */
const ORDINARY_MAX = 1.353;
const AX1 = 1.786;
const AX3 = 2.643;
const AX5 = 3.571;
/** Les iPhone du simulateur : SE, 16 et 17e, 17 Pro Max. */
const WIDTHS = [375, 390, 393, 402, 440];

describe("« Exporter mes données » : une largeur maximale calculée dès le premier rendu", () => {
  const settings = read("app/(app)/settings.tsx");
  const rows = read("components/settings-rows.tsx");
  // Nouveau look (version 6) : une ligne de bloc comme les autres (components/settings-rows.tsx) ; le texte, 16 points,
  // partage la ligne avec le « ⌄ ».
  const beside = SETTINGS_VALUE_ROW.chevron + SETTINGS_VALUE_ROW.gap;
  const cardText = (width: number) => Math.floor(contentWidth(width)) - 2 * SETTINGS_VALUE_ROW.padding - beside;

  it("le déclencheur du menu reçoit la largeur de la ligne, calculée dès le premier rendu puis mesurée", () => {
    expect(settings).toMatch(/<SettingsRow\s+title=\{exporting !== null \? t\.settings\.exporting : t\.settings\.exportData\}\s+menu=\{\{[^\n]*actions: exportActions \}\}/);
    const menuRow = rows.slice(rows.indexOf("function MenuRow("), rows.indexOf("export function SettingsDestructiveRow("));
    expect(menuRow).toContain("const width = measured ?? Math.floor(contentWidth(windowWidth));");
    expect(menuRow).toContain("<View onLayout={(event) => setMeasured(event.nativeEvent.layout.width)} />");
    expect(menuRow).toContain("style={[styles.menuTrigger, { width }]}");
    // La largeur calculée est bien celle du bloc blanc : la page moins ses marges.
    for (const width of WIDTHS) expect(contentWidth(width), `${width}`).toBe(frameInnerWidth(width));
    // Ses marges sont celles du calcul, et le titre passe à la ligne : aucun nombre de lignes imposé.
    expect(rows).toContain('row: { minHeight: size.settingsRow, paddingHorizontal: space.md, flexDirection: "row"');
    expect(SETTINGS_VALUE_ROW.padding).toBe(space.md);
    const titles = rows.slice(rows.indexOf("function TitleAndValue("), rows.indexOf("function MenuRow(")).match(/<Text style=\{(?:\[styles\.title,|styles\.stackTitle)[^\n]*/g) ?? [];
    expect(titles).toHaveLength(2);
    for (const title of titles) {
      expect(title).toContain("maxFontSizeMultiplier={settingsRowTitleMaxScale(width, title, chevron ? SETTINGS_VALUE_ROW.chevron + SETTINGS_VALUE_ROW.gap : 0)}");
      expect(title).not.toContain("numberOfLines");
    }
  });

  it("aux tailles d'accessibilité, le texte (estimé lettre par lettre) dépasse une ligne de la carte : il passe à la ligne, entre ses mots", () => {
    for (const width of WIDTHS) {
      const room = cardText(width);
      expect(room, `${width}`).toBeGreaterThan(0);
      const cap = settingsRowTitleMaxScale(width, fr.settings.exportData, beside);
      expect(cap, `${width}`).toBeGreaterThanOrEqual(SMALLEST_TEXT_CAP);
      const scale = Math.min(AX5, cap);
      // Sur une ligne, plus large que la carte (d'où « Exporter mes do » avant le correctif) ...
      expect(wordWidth(fr.settings.exportData.replace(/ /g, "\u00a0"), SETTINGS_VALUE_ROW.titleSize, scale), `${width}`).toBeGreaterThan(room);
      // ... mais chacun de ses mots y tient : la ligne est coupée entre deux mots.
      for (const word of textWords(fr.settings.exportData)) expect(wordWidth(word, SETTINGS_VALUE_ROW.titleSize, scale), `${width} ${word}`).toBeLessThanOrEqual(room + 0.01);
    }
  });

  it("à la taille normale, le texte tient largement sur une ligne : rien ne change", () => {
    for (const width of WIDTHS) expect(estimatedTextWidth(fr.settings.exportData, SETTINGS_VALUE_ROW.titleSize, 1)).toBeLessThan(cardText(width) * 0.6);
  });
});

describe("menu d'un message (iPhone SE, très grand texte) : deux lignes du message gardées, la liste du menu défile", () => {
  it("la place gardée : ce qui entoure le texte et ses deux premières lignes (toutes s'il en a moins)", () => {
    expect(PREVIEW_MIN_LINES).toBe(2);
    expect(previewMinRoom({ anchorHeight: 40 + 6 * 50, textHeight: 6 * 50, line: 50 })).toBe(40 + 2 * 50);
    expect(previewMinRoom({ anchorHeight: 40 + 50, textHeight: 50, line: 50 })).toBe(90);
    expect(previewMinRoom({ anchorHeight: 40 + 2 * 50, textHeight: 2 * 50, line: 50 })).toBe(140);
    // Sans texte mesuré (une carte seule) : rien de gardé, la réduction d'avant.
    expect(previewMinRoom({ anchorHeight: 200, textHeight: 0, line: 50 })).toBe(0);
    expect(previewMinRoom({ anchorHeight: 200, textHeight: 100, line: 0 })).toBe(0);
  });

  it("la hauteur du menu : la zone moins la capsule, l'écart et la place du message ; jamais moins de la moitié de la zone", () => {
    expect(menuMaxHeight({ top: 28, bottom: 560, capsuleRoom: 60, gap: 10, previewMin: 140 })).toBe(532 - 60 - 10 - 140);
    expect(menuMaxHeight({ top: 28, bottom: 560, capsuleRoom: 60, gap: 10, previewMin: 500 })).toBe(532 / 2);
    expect(menuMaxHeight({ top: 0, bottom: 0, capsuleRoom: 0, gap: 0, previewMin: 0 })).toBe(0);
  });

  // L'iPhone SE (667 points de haut, aucun bord sûr en bas) à la cinquième taille : zone d'écriture haute, menu de cinq
  // actions bien plus haut que l'écran utilisable ; un message de deux lignes (« Je te l'envoie ce soir ! »), et un long.
  const zone = { top: 20 + space.sm, bottom: 560 };
  const gap = 10;
  const capsule = 44;
  const capsuleRoom = capsule + gap;
  const naturalMenu = 600;
  for (const message of [
    { name: "court, deux lignes", textHeight: 2 * 46, line: 46 },
    { name: "long, huit lignes", textHeight: 8 * 46, line: 46 },
  ]) {
    it(`message ${message.name} : au moins deux lignes au-dessus du menu, sans rien réduire`, () => {
      const anchorHeight = message.textHeight + 20;
      const previewMin = previewMinRoom({ anchorHeight, textHeight: message.textHeight, line: message.line });
      const menuMax = menuMaxHeight({ top: zone.top, bottom: zone.bottom, capsuleRoom, gap, previewMin });
      const menuHeight = Math.min(naturalMenu, menuMax);
      expect(menuHeight).toBeLessThan(naturalMenu);
      const place = menuPlacement({ anchorTop: 300, anchorHeight, menuHeight, top: zone.top, bottom: zone.bottom, gap, capsuleHeight: capsule, messageTop: zone.top });
      expect(place.previewHeight + 0.001).toBeGreaterThanOrEqual(previewMin);
      const lines = previewLinesFor({ anchorHeight, room: place.previewHeight, textHeight: message.textHeight, line: message.line });
      // Le court tient entier (rien à raccourcir) ; le long garde au moins ses deux premières lignes.
      if (message.textHeight / message.line <= PREVIEW_MIN_LINES) expect(lines).toBeNull();
      else expect(lines?.lines ?? 0).toBeGreaterThanOrEqual(PREVIEW_MIN_LINES);
      // Le menu reste dans la zone utilisable.
      expect(place.menuTop).toBeGreaterThanOrEqual(zone.top - 0.001);
      expect(place.menuTop + menuHeight).toBeLessThanOrEqual(zone.bottom + 0.001);
    });
  }

  it("avant de défiler, le texte du menu grandit moins (le plus grand plafond qui le fait tenir), jamais sous 1,4", () => {
    // Un menu de 4 actions de 48 points, chacune 16 + 22 × taille du texte.
    const heightAt = (scale: number) => 4 * Math.max(48, 16 + 22 * scale);
    expect(menuFitCap(heightAt, 1, 400)).toBeUndefined();
    expect(menuFitCap(heightAt, AX5, 1000)).toBeUndefined();
    const cap = menuFitCap(heightAt, AX5, 260)!;
    expect(heightAt(cap)).toBeLessThanOrEqual(260);
    expect(heightAt(cap + 0.02)).toBeGreaterThan(260);
    expect(cap).toBeGreaterThanOrEqual(SMALLEST_TEXT_CAP);
    // Trop peu de place même à 1,4 : 1,4, et la liste défile.
    expect(menuFitCap(heightAt, AX5, 100)).toBe(SMALLEST_TEXT_CAP);
    expect(menuFitCap(heightAt, AX5, 0)).toBe(SMALLEST_TEXT_CAP);
    const sheet = read("components/message-actions-sheet.tsx");
    expect(sheet).toContain("const fitCap = menuFitCap(menuHeightAt, fontScale, menuTarget);");
  });

  it("l'écran : la liste du menu dans une vue qui défile, à la hauteur calculée ; la place utilise cette hauteur", () => {
    const sheet = read("components/message-actions-sheet.tsx");
    expect(sheet).toContain("const previewMin = anchor?.text ? previewMinRoom({ anchorHeight: anchor.height, textHeight: anchor.text.height, line: anchor.text.line }) : 0;");
    expect(sheet).toContain("const menuMax = menuMaxHeight({ top: usableTop, bottom, capsuleRoom, gap: ANCHOR_GAP, previewMin: 0 });");
    expect(sheet).toContain("const height = Math.min(measured?.content === content ? measured.height : expected, menuMax);");
    expect(sheet).toContain("<ScrollView style={{ maxHeight: menuMax }} alwaysBounceVertical={false} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>");
    expect(sheet.indexOf("<ScrollView style={{ maxHeight: menuMax }}")).toBeLessThan(sheet.indexOf('testID="date-message"'));
    expect(sheet.indexOf("</ScrollView>")).toBeGreaterThan(sheet.indexOf("<ActionIcon action={action} />"));
  });
});

describe("« Apparence » à côté de « Sombre » : empilés dès que le titre ou la valeur, estimés lettre par lettre, ne tiennent plus", () => {
  it("iPhone de 393 points, troisième taille d'accessibilité : la valeur passe sous le titre (« Apparen / ce » avant)", () => {
    for (const value of [fr.preferences.themeNames.dark, fr.preferences.themeNames.system]) {
      expect(settingsValueStacked(393, AX3, fr.preferences.appearance, value, true), value).toBe(true);
    }
  });

  it("côte à côte, le plus large mot du titre et la valeur tiennent toujours (estimation lettre par lettre), à toutes les tailles d'accessibilité", () => {
    const row = (width: number) => contentWidth(width) - 2 * SETTINGS_VALUE_ROW.padding - SETTINGS_VALUE_ROW.chevron - SETTINGS_VALUE_ROW.gap;
    for (const width of WIDTHS)
      for (const scale of [AX1, 2.143, AX3, 3.143, AX5])
        for (const [title, value] of [
          [fr.preferences.appearance, fr.preferences.themeNames.dark],
          [fr.preferences.appearance, fr.preferences.themeNames.system],
          [fr.preferences.language, "Français"],
          [fr.preferences.language, "English"],
        ] as const) {
          if (settingsValueStacked(width, scale, title, value, true)) continue;
          const words = Math.max(...textWords(title).map((word) => wordWidth(word, SETTINGS_VALUE_ROW.titleSize, scale)));
          expect(words + SETTINGS_VALUE_ROW.gap + wordWidth(value.replace(/ /g, "\u00a0"), SETTINGS_VALUE_ROW.valueSize, scale), `${width} ${scale} ${title} ${value}`).toBeLessThanOrEqual(row(width));
        }
  });

  it("jusqu'à la plus grande taille ordinaire, la décision ne change pas (la règle d'avant, sur la ligne entière)", () => {
    const before = (width: number, scale: number, title: string, value: string) => {
      const row = contentWidth(width) - 2 * SETTINGS_VALUE_ROW.padding - SETTINGS_VALUE_ROW.chevron - SETTINGS_VALUE_ROW.gap;
      return !(estimatedTextWidth(title, SETTINGS_VALUE_ROW.titleSize, scale) + SETTINGS_VALUE_ROW.gap + estimatedTextWidth(value, SETTINGS_VALUE_ROW.valueSize, scale) <= row);
    };
    for (const width of WIDTHS)
      for (const scale of [0.823, 1, 1.118, 1.235, ORDINARY_MAX])
        for (const [title, value] of [
          [fr.preferences.appearance, fr.preferences.themeNames.dark],
          [fr.preferences.language, "Français"],
          [fr.editProfile.username, "@camille_essai_long"],
        ] as const) {
          expect(settingsValueStacked(width, scale, title, value, true), `${width} ${scale} ${title}`).toBe(before(width, scale, title, value));
        }
    expect(ACCESSIBILITY_TEXT_SCALE_FROM).toBeGreaterThan(ORDINARY_MAX);
  });
});

describe("« Voir chez Maroquinerie » : le libellé du bouton ne grandit que tant que chacun de ses mots y tient", () => {
  const button = read("components/merchant-link-button.tsx");

  it("le bouton plein ou encadré reçoit un plafond, calculé sur sa largeur (sinon celle de l'écran moins une carte)", () => {
    // 30 décembre 2026 : la flèche reste quand le bouton passe en gris (annonce retirée) ; toujours comptée.
    expect(button).toContain('const fullCap = compact ? undefined : buttonLabelMaxScale(label, maxWidth ?? contentWidth(windowWidth) - SHOP_BUTTON_CARD_INSET, "regular", externalIcon ? EXTERNAL_ICON_SIZE : 0);');
    expect(button).toContain("maxFontSizeMultiplier={fullCap}");
    expect(button).toContain("const SHOP_BUTTON_CARD_INSET = 2 * (space.md + 1);");
  });

  it("à la plus grande taille, « Maroquinerie » tient entier dans le bouton plein (flèche comprise), sur tous les iPhone", () => {
    const label = fr.merchant.viewAt("Maroquinerie");
    for (const width of WIDTHS) {
      const buttonWidth = contentWidth(width) - 2 * (space.md + 1);
      const cap = buttonLabelMaxScale(label, buttonWidth, "regular", 18);
      const room = buttonWidth - 2 * BUTTON_LABEL.regular.padding - 2 - 18 - space.sm;
      const scale = Math.min(AX5, cap);
      for (const word of textWords(label)) expect(wordWidth(word, BUTTON_LABEL.regular.size, scale), `${width} ${word}`).toBeLessThanOrEqual(room + 0.01);
      // Aucun effet à la taille normale ni jusqu'à la plus grande taille ordinaire.
      expect(cap).toBeGreaterThanOrEqual(SMALLEST_TEXT_CAP);
    }
  });
});

describe("« Nouvelle » sous « Mes collections » : entier, la case prend la largeur du mot", () => {
  // Nouveau look (version 6) : plus de case fixe de 92 points ; elle est au moins large comme sa couverture (64) et
  // s'élargit avec le mot, dans une rangée qui défile de côté. Plus besoin de plafond : le mot grandit sans être coupé.
  it("aucune largeur imposée, aucun nombre de lignes : il tient entier dans la page à la plus grande taille", () => {
    const row = read("components/wishlist-collections-row.tsx");
    const button = row.slice(row.indexOf("<Pressable onPress={onCreate}"), row.indexOf("{collections.map((collection) => {"));
    expect(button).toContain("<Pressable onPress={onCreate} style={withPressed()} ");
    expect(button).toContain("<Text style={styles.name}>{t.collections.newShort}</Text>");
    expect(row).toMatch(/  name: \{ fontSize: font\.caption, lineHeight: lineHeight\.caption, color: color\.encre, marginTop: space\.sm \},/);
    expect(row).toMatch(/  newCover: \{ height: COLLECTION_COVER_HEIGHT, minWidth: COLLECTION_COVER_HEIGHT, [^}]*\}/);
    expect(row.match(/  newCover: \{[^}]*\}/)![0]).not.toMatch(/ (?:width|maxWidth):/);
    for (const width of WIDTHS) for (const word of [fr.collections.newShort, en.collections.newShort]) expect(wordWidth(word, font.caption, AX5), `${width} ${word}`).toBeLessThanOrEqual(frameInnerWidth(width));
  });
});

describe("« Désactiver » et « OK » : la même taille, l'un sous l'autre comme côte à côte", () => {
  it("les deux boutons reçoivent le plus petit des deux plafonds", () => {
    const notice = read("components/friend-shelves-notice.tsx");
    expect(notice).toContain("const labelCap = smallestCap(buttonLabelMaxScale(t.friendShelves.noticeOff, buttonWidth), buttonLabelMaxScale(t.friendShelves.noticeOk, buttonWidth));");
    expect(notice.match(/maxFontSizeMultiplier=\{labelCap\}/g)?.length).toBe(2);
    expect(notice).not.toContain("maxFontSizeMultiplier={buttonLabelMaxScale(");
    // « OK » plafonné comme « Désactiver » : sur toute la largeur, le plafond de « Désactiver » est le plus petit.
    for (const width of WIDTHS) {
      const full = Math.min(width - 32, 640) - 32;
      const off = buttonLabelMaxScale(fr.friendShelves.noticeOff, full);
      const ok = buttonLabelMaxScale(fr.friendShelves.noticeOk, full);
      expect(smallestCap(off, ok)).toBe(Math.min(off, ok));
    }
  });
});
