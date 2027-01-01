import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import { font, lineHeight, size, space } from "../src/theme/tokens";
import { surtitre } from "../src/theme/surtitre";
import {
  asOneWord,
  BUTTON_LABEL,
  buttonLabelMaxScale,
  buttonPairMaxScale,
  centeredSlack,
  contentWidth,
  groupLabelMaxScale,
  LARGEST_TEXT_SCALE,
  LINK_FIELD,
  linkFieldMaxScale,
  oneLineMaxScale,
  OVERLINE,
  overlineMaxScale,
  PLACEHOLDER_AIR,
  SECTION_TITLE,
  sectionTitleMaxScale,
  SETTINGS_GROUP_LABEL,
  settingsGroupLabelMaxScale,
  sideBySideMaxScale,
  SMALLEST_TEXT_CAP,
  TEXT_FIELD,
  textFieldMaxScale,
  textWords,
  WELCOME_TOP,
  welcomeTopMaxScale,
  widestWord,
  wordFits,
  wordSafeMaxScale,
  wordWidth,
  wordWidthEm,
} from "../src/lib/text-fit";

// Retours du fondateur sur le build 11 (points 67 à 70) et son simulateur sur 1e300bf (18 décembre 2026, iOS 26.5,
// iPhone 17e de 390 points et 17 Pro Max de 440, de AX3 à AX5) : « Autres propositi / ons » (A), la pastille collée
// « 1250 € · Voir chez… » tranchée en hauteur (B), « CONFIDENTIALIT / É » des Réglages (C) ; la recette AX5 (point 69) :
// « Escar / pins », « Récemment spottées » hors de l'écran, « Lien » qui ne tient plus dans son champ ; point 70 : les
// jours et les temps écoulés figés tant que l'écran reste affiché.
// La règle (charte R20) : aucun mot coupé en deux, aucune hauteur fixe qui tranche un texte ; un plafond du texte agrandi
// seulement là où la mise en page ne peut pas grandir, jamais sous 1,4, décidé d'après la largeur de l'écran AVANT de
// dessiner (lib/text-fit.ts) ; rien ne change à la taille normale.

const read = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");

/** Les tailles d'accessibilité d'iOS (React Native, RCTAccessibilityManager) : AX1 à AX5. */
const SCALES = { ax1: 1.786, ax2: 2.143, ax3: 2.643, ax4: 3.143, ax5: 3.571 } as const;
/** Largeurs d'iPhone (points) : de l'iPhone SE et du mini (375) au plus grand (440). */
const IPHONES = [375, 390, 393, 402, 414, 430, 440];

/** Largeur réelle (en fois la taille de la police) d'un texte dans le fichier de la police éditoriale de l'app
 * (le même lecteur que tests/taille-du-texte-en-direct.test.ts). */
function bodoniWidth(): (text: string) => number {
  const candidates = ["../node_modules", "../../../node_modules"].map((root) => join(__dirname, root, "@expo-google-fonts/bodoni-moda/500Medium/BodoniModa_500Medium.ttf"));
  const path = candidates.find((candidate) => {
    try {
      return statSync(candidate).isFile();
    } catch {
      return false;
    }
  });
  if (!path) throw new Error("police éditoriale introuvable");
  const data = readFileSync(path);
  const tables = new Map<string, number>();
  for (let index = 0; index < data.readUInt16BE(4); index += 1) tables.set(data.toString("latin1", 12 + 16 * index, 16 + 16 * index), data.readUInt32BE(20 + 16 * index));
  const unitsPerEm = data.readUInt16BE(tables.get("head")! + 18);
  const metrics = data.readUInt16BE(tables.get("hhea")! + 34);
  const advance = (glyph: number) => data.readUInt16BE(tables.get("hmtx")! + 4 * Math.min(glyph, metrics - 1));
  const cmap = tables.get("cmap")!;
  const glyphs = new Map<number, number>();
  for (let index = 0; index < data.readUInt16BE(cmap + 2) && glyphs.size === 0; index += 1) {
    const sub = cmap + data.readUInt32BE(cmap + 8 + 8 * index);
    if (data.readUInt16BE(sub) !== 4) continue;
    const segments = data.readUInt16BE(sub + 6) / 2;
    const ends = sub + 14;
    const starts = ends + 2 * segments + 2;
    const deltas = starts + 2 * segments;
    const offsets = deltas + 2 * segments;
    for (let segment = 0; segment < segments; segment += 1) {
      const delta = data.readInt16BE(deltas + 2 * segment);
      const offset = data.readUInt16BE(offsets + 2 * segment);
      for (let code = data.readUInt16BE(starts + 2 * segment); code <= data.readUInt16BE(ends + 2 * segment) && code !== 0xffff; code += 1) {
        const at = offsets + 2 * segment + offset + 2 * (code - data.readUInt16BE(starts + 2 * segment));
        const glyph = offset === 0 ? (code + delta) & 0xffff : data.readUInt16BE(at) && (data.readUInt16BE(at) + delta) & 0xffff;
        glyphs.set(code, glyph);
      }
    }
  }
  return (text) => [...text].reduce((sum, ch) => sum + (ch === "\u200b" ? 0 : advance(glyphs.get(ch.codePointAt(0)!) ?? 0)), 0) / unitsPerEm;
}
const real = bodoniWidth();

/** Le style écrit `name: { … }` d'un fichier (une ligne). */
const styleOf = (code: string, name: string) => code.match(new RegExp(`\\n\\s+${name}: \\{([^}]*)\\}`))?.[1] ?? "";

// Les titres en police éditoriale relus ici (catalogues des deux langues) et le nom de pièce le plus long de la recette.
const LONG_PIECE = "Escarpins en cuir verni rouge à bride cheville et talon bobine de 7 cm, collection hiver";
const SERIF_TITLES = [fr.result.otherProposals, en.result.otherProposals, fr.spotter.recentlySpotted, en.spotter.recentlySpotted, LONG_PIECE];

describe("les mesures communes sont celles des styles qu'elles décrivent", () => {
  it("le petit titre gris (theme/surtitre.ts) : 13 pt, sans capitales ni lettres espacées (nouveau look)", () => {
    expect(OVERLINE).toEqual({ size: surtitre.fontSize, shape: { uppercase: false, letterSpacing: 0 } });
    expect(surtitre.fontSize).toBe(13);
    expect(surtitre.textTransform).toBeUndefined();
    expect(surtitre.letterSpacing).toBeUndefined();
  });

  it("le surtitre des groupes : celui des Réglages, de « Les plus spottées » et de « Vos dernières captures »", () => {
    // Nouveau look : 15 demi-gras à l'encre, sans capitales, le même partout ; le calcul suit ce qui est dessiné.
    expect(SETTINGS_GROUP_LABEL).toEqual({ size: font.secondary, padding: 16, shape: { uppercase: false, letterSpacing: 0 } });
    const drawn = "fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre";
    expect(styleOf(read("components/settings-group.tsx"), "label")).toContain(drawn);
    expect(styleOf(read("components/most-spotted.tsx"), "title")).toContain(drawn);
    expect(styleOf(read("components/latest-screenshots.tsx"), "stripTitle")).toContain(drawn);
    for (const file of ["components/settings-group.tsx", "components/most-spotted.tsx", "components/latest-screenshots.tsx"]) expect(read(file), file).not.toContain('textTransform: "uppercase"');
  });

  it("le titre de section (23 pt, police éditoriale), le bouton commun, le champ commun, le champ « Lien », le haut du premier écran", () => {
    expect(SECTION_TITLE.size).toBe(font.title);
    expect(BUTTON_LABEL).toEqual({ regular: { size: font.button, padding: 24 }, compact: { size: font.secondary, padding: 16 }, text: { size: font.button, padding: 8 } });
    // Version 6 : le champ gris en capsule, 16 pt de chaque côté (le filet compris), la saisie en 16, l'œil de 44 et ses 8.
    expect(TEXT_FIELD).toEqual({ paddingLeft: 16, paddingRight: 16, eye: 52, size: font.button });
    expect(LINK_FIELD.pasteSize).toBe(font.secondary);
    expect(WELCOME_TOP).toEqual({ pillSize: font.caption, pillFixed: 25, pillGap: 4, helpSize: font.secondary, gap: 8 });
  });

  it("les marges négatives de la carte de proposition (maquette 5) : celles de ses styles", () => {
    const card = read("components/proposal-card.tsx");
    expect(card).toContain("export const CARD_PULL = { marksTop: 5, marksBottom: 8, linkTop: 6, marksBox: 32 } as const;");
    expect(styleOf(card, "marks")).toContain("marginTop: -5, marginBottom: -8");
    expect(styleOf(card, "marks")).toContain("minHeight: 32");
    expect(styleOf(card, "shopLinkTight")).toContain("marginTop: -6");
    expect(styleOf(card, "shopLink")).toContain("minHeight: size.touchTarget");
  });
});

describe("l'estimation des mots : jamais plus étroite que les lettres réelles", () => {
  it("police éditoriale : chaque mot des titres relus, mesuré dans le fichier de la police", () => {
    for (const title of SERIF_TITLES) for (const word of textWords(title)) expect(wordWidthEm(word, "serif"), word).toBeGreaterThanOrEqual(real(word));
  });

  it("capitales affichées : le mot compte en capitales (plus large) ; l'espacement s'ajoute après chaque lettre, sans grandir avec le texte", () => {
    for (const word of ["confidentialité", "aujourd'hui", "mentionner", "conversations"]) {
      expect(wordWidthEm(word, "system", true)).toBeCloseTo(wordWidthEm(word.toLocaleUpperCase("fr")), 10);
      expect(wordWidthEm(word, "system", true)).toBeGreaterThan(wordWidthEm(word));
    }
    // iOS : NSKernAttributeName sans le multiplicateur de taille (RCTAttributedTextUtils.mm).
    const plain = wordWidth("Confidentialité", 13, SCALES.ax5, "system", { uppercase: true });
    const spaced = wordWidth("Confidentialité", 13, SCALES.ax5, "system", { uppercase: true, letterSpacing: 0.5 });
    expect(spaced - plain).toBeCloseTo(0.5 * "Confidentialité".length, 10);
    // Les indices de coupure et les liants ne prennent ni place ni espacement.
    expect(wordWidth("a\u200bb", 10, 1, "system", { letterSpacing: 1 })).toBeCloseTo(wordWidth("ab", 10, 1, "system", { letterSpacing: 1 }), 10);
  });

  it("émojis, « € », signes larges : jamais comptés comme des lettres étroites", () => {
    expect(wordWidthEm("❤️")).toBeCloseTo(1.3, 10);
    expect(wordWidthEm("👍🏽")).toBeCloseTo(1.3, 10);
    expect(wordWidthEm("👩‍👩‍👧")).toBeCloseTo(3 * 1.3, 10);
    expect(wordWidthEm("€")).toBeCloseTo(wordWidthEm("E"), 10);
    for (const wide of ["œ", "Œ", "æ", "%", "&", "—"]) expect(wordWidthEm(wide)).toBeCloseTo(wordWidthEm("m"), 10);
  });

  it("le mot le plus large d'un texte ; un texte qui ne passe jamais à la ligne (« il y a 5 h »)", () => {
    expect(widestWord(fr.result.otherProposals, "serif")).toBe("propositions");
    expect(asOneWord("il y a 5\u00a0h")).toBe("il\u00a0y\u00a0a\u00a05\u00a0h");
    expect(textWords(asOneWord("Tout voir"))).toHaveLength(1);
  });
});

describe("les plafonds : jamais sous 1,4 (R20), jamais au-dessus de la plus grande taille, aucun effet à la taille normale", () => {
  const texts = [fr.result.otherProposals, fr.privateAccount.sectionTitle, "Escarpins", "Anticonstitutionnellement", "@une_creatrice_de_mode", "", "129\u00a0€"];
  const widths = [0, 40, 120, 296, 343, 408];

  it("chaque pièce commune rend un plafond entre 1,4 et 3,571", () => {
    for (const text of texts) {
      for (const width of widths) {
        const caps = [
          wordSafeMaxScale(text, font.secondary, width),
          overlineMaxScale(text, width),
          groupLabelMaxScale(text, width),
          oneLineMaxScale(text, font.body, width),
          buttonLabelMaxScale(text, width, "compact"),
          sideBySideMaxScale(width, [{ text, size: font.caption }, { text: "\u00a0›", size: font.caption }]),
        ];
        for (const cap of caps) {
          expect(cap, `${text} ${width}`).toBeGreaterThanOrEqual(SMALLEST_TEXT_CAP);
          expect(cap, `${text} ${width}`).toBeLessThanOrEqual(LARGEST_TEXT_SCALE);
        }
      }
    }
    for (const width of IPHONES) {
      expect(sectionTitleMaxScale(width, LONG_PIECE)).toBeGreaterThanOrEqual(SMALLEST_TEXT_CAP);
      expect(settingsGroupLabelMaxScale(width, "Anticonstitutionnellement")).toBeGreaterThanOrEqual(SMALLEST_TEXT_CAP);
    }
  });

  it("à la taille normale (×1) et jusqu'à la plus grande taille ordinaire (×1,353), un plafond d'au moins 1,4 ne change rien", () => {
    expect(SMALLEST_TEXT_CAP).toBeGreaterThan(1.353);
  });

  it("au plafond, chaque mot tient sur sa ligne (sauf au plancher de 1,4, où le mot passerait de toute façon)", () => {
    for (const text of texts) {
      for (const width of widths.filter((w) => w > 0)) {
        const cap = wordSafeMaxScale(text, font.secondary, width);
        if (cap > SMALLEST_TEXT_CAP) for (const word of textWords(text)) expect(wordFits(word, font.secondary, cap, width), `${word} ${width}`).toBe(true);
        const upper = overlineMaxScale(text, width);
        if (upper > SMALLEST_TEXT_CAP) for (const word of textWords(text)) expect(wordFits(word, OVERLINE.size, upper, width, "system", OVERLINE.shape), `${word} ${width}`).toBe(true);
      }
    }
  });

  it("côte à côte : au plafond commun, les textes et leurs places fixes tiennent sur la ligne", () => {
    for (const width of [180, 260, 343, 408]) {
      const parts = [
        { text: "Voir chez Atelier Lune", size: font.caption, fixed: 0 },
        { text: "\u00a0›", size: font.caption, fixed: 0 },
        { text: "", size: 0, fixed: 18 },
      ];
      const cap = sideBySideMaxScale(width, parts, 10);
      const used = parts.reduce((sum, part) => sum + wordWidthEm(part.text) * part.size * cap + part.fixed, 0) + 10 * 2;
      if (cap > SMALLEST_TEXT_CAP) expect(used).toBeLessThanOrEqual(width);
    }
  });
});

describe("A · « Autres propositions » à côté de leur nombre (simulateur : 390 et 440 points, de AX3 à AX5)", () => {
  it("sans plafond, « propositions » ne tenait pas sur sa ligne : coupé en deux", () => {
    for (const width of [390, 440]) {
      const beside = wordWidth("12", font.caption, LARGEST_TEXT_SCALE) + SECTION_TITLE.gap;
      const available = contentWidth(width) - beside;
      for (const scale of [SCALES.ax3, SCALES.ax4, SCALES.ax5]) expect(real("propositions") * font.title * scale, `${width} ${scale}`).toBeGreaterThan(available);
    }
  });

  it("au plafond calculé, chaque mot (mesuré dans la police) tient à côté du nombre, sur chaque iPhone, dans les deux langues", () => {
    for (const title of [fr.result.otherProposals, en.result.otherProposals]) {
      for (const width of IPHONES) {
        for (const count of [1, 9, 12, 24, 99]) {
          const cap = sectionTitleMaxScale(width, title, { text: String(count), size: font.caption });
          const available = contentWidth(width) - wordWidth(String(count), font.caption, LARGEST_TEXT_SCALE) - SECTION_TITLE.gap;
          expect(cap).toBeGreaterThanOrEqual(SMALLEST_TEXT_CAP);
          for (const word of textWords(title)) expect(real(word) * font.title * cap, `${title} ${width} ${count}`).toBeLessThanOrEqual(available);
        }
      }
    }
  });

  it("l'écran : les deux titres « Autres propositions » passent par le même plafond, le nombre à côté", () => {
    const screen = read("app/(app)/spot/result.tsx");
    expect(screen).toContain("const othersTitleCap = (count: number) => sectionTitleMaxScale(windowWidth, t.result.otherProposals, { text: String(count), size: font.caption });");
    expect(screen).toContain('<Text style={styles.sectionTitle} accessibilityRole="header" maxFontSizeMultiplier={othersTitleCap(priceListHeadCount(priceList))}>');
    expect(screen).toContain('<Text style={styles.sectionTitle} accessibilityRole="header" maxFontSizeMultiplier={othersTitleCap(others.length)}>');
  });
});

describe("B · la pastille collée « prix · Voir chez … » jamais tranchée", () => {
  const screen = read("app/(app)/spot/result.tsx");

  it("son texte est un texte de barre (1,4 au plus, R20) ; la barre suit sa hauteur mesurée (minHeight, jamais height)", () => {
    expect(read("components/screen-header.tsx")).toContain("export const BAR_TEXT_MAX_SCALE = 1.4;");
    expect(screen).toContain("<View onLayout={(event) => setPillHeight(Math.ceil(event.nativeEvent.layout.height))}>");
    expect(screen).toMatch(/<Button size="compact" label=\{pillText\}[^\n]*numberOfLines=\{1\} maxFontSizeMultiplier=\{BAR_TEXT_MAX_SCALE\} fullWidth testID="pastille-acheter" \/>/);
    expect(screen).toContain("pill && pillHeight > NAV_MIN_HEIGHT ? { minHeight: pillHeight } : null]}>");
    expect(screen).toContain("const NAV_MIN_HEIGHT = 44;");
    expect(styleOf(screen, "nav")).toContain("minHeight: 44");
    expect(styleOf(screen, "nav")).not.toMatch(/(^|[^a-zA-Z])height:/);
  });
});

describe("C · « Confidentialité » et les autres titres de groupe des Réglages", () => {
  // Version 6 : un seul titre par bloc, en 15 demi-gras, sans capitales ; un réglage (« Qui peut vous écrire ») est une
  // ligne de son bloc, plus un titre à lui.
  const labels = (catalog: typeof fr | typeof en) => [
    catalog.privateAccount.sectionTitle,
    catalog.settings.whoCanTitle,
    catalog.settings.notificationsTitle,
    catalog.settings.preferences,
    catalog.settings.galleryTitle,
    catalog.settings.dataSection,
    // « Vos achats » (30 décembre 2026) : les liens affiliés et la formule.
    catalog.rewards.settingsGroup,
    catalog.settings.documents,
    catalog.contact.settingsSection,
  ];

  it("le cas du simulateur : 440 points, la plus grande taille, « Confidentialité » sans plafond ne tient pas", () => {
    const available = contentWidth(440) - 2 * SETTINGS_GROUP_LABEL.padding;
    expect(wordFits("Confidentialité", SETTINGS_GROUP_LABEL.size, SCALES.ax5, available, "system", SETTINGS_GROUP_LABEL.shape)).toBe(false);
    const cap = settingsGroupLabelMaxScale(440, fr.privateAccount.sectionTitle);
    expect(cap).toBeLessThan(SCALES.ax5);
    expect(wordFits("Confidentialité", SETTINGS_GROUP_LABEL.size, cap, available, "system", SETTINGS_GROUP_LABEL.shape)).toBe(true);
  });

  it("chaque titre de groupe des Réglages, sur chaque iPhone, dans les deux langues : chaque mot tient", () => {
    for (const catalog of [fr, en]) {
      for (const label of labels(catalog)) {
        for (const width of IPHONES) {
          const cap = settingsGroupLabelMaxScale(width, label);
          expect(cap, `${label} ${width}`).toBeGreaterThan(SMALLEST_TEXT_CAP);
          for (const word of textWords(label)) expect(wordFits(word, SETTINGS_GROUP_LABEL.size, cap, contentWidth(width) - 2 * SETTINGS_GROUP_LABEL.padding, "system", SETTINGS_GROUP_LABEL.shape), `${word} ${width}`).toBe(true);
        }
      }
    }
  });

  it("tous les titres de groupe passent par le même plafond (components/settings-group.tsx, useGroupLabelCap) ; un réglage est une ligne, au plafond des lignes", () => {
    expect(read("components/settings-group.tsx")).toContain("return settingsGroupLabelMaxScale(width, label);");
    expect(read("components/settings-rows.tsx")).toContain('const labelCap = useGroupLabelCap(label ?? "");');
    expect(read("components/settings-rows.tsx")).toContain('<Text style={styles.groupLabel} accessibilityRole="header" maxFontSizeMultiplier={labelCap}>');
    // Les titres des blocs, tous écrits par l'écran des Réglages (la liste relue ci-dessus).
    const screen = read("app/(app)/settings.tsx");
    expect([...screen.matchAll(/^\s+(?:<SettingsGroup (?:optional )?)?label=\{(t\.[\w.]+)\}(?= note| more|>|$)/gm)].map((match) => match[1])).toEqual([
      "t.privateAccount.sectionTitle",
      "t.settings.whoCanTitle",
      "t.settings.notificationsTitle",
      "t.settings.preferences",
      "t.settings.galleryTitle",
      "t.settings.dataSection",
      "t.rewards.settingsGroup",
      "t.settings.documents",
      "t.contact.settingsSection",
    ]);
    for (const file of ["private-account-setting", "piece-sends-setting", "messages-from-setting", "mentions-from-setting", "activity-push-setting"]) {
      const source = read(`components/${file}.tsx`);
      expect(source, file).toContain("<SettingsRow");
      expect(source, file).not.toContain("useGroupLabelCap");
      expect(source, file).not.toMatch(/accessibilityRole="header"/);
    }
    const rows = read("components/settings-rows.tsx");
    expect(rows).toContain("maxFontSizeMultiplier={settingsRowTitleMaxScale(width, props.title, SETTINGS_SWITCH_WIDTH + space.sm)}");
    expect(rows).toContain("maxFontSizeMultiplier={settingsRowTitleMaxScale(width, title, chevron ? SETTINGS_VALUE_ROW.chevron + SETTINGS_VALUE_ROW.gap : 0)}>{tidy(title)}</Text>");
  });
});

describe("point 69 · les autres mots coupés ou sortis de l'écran à la recette AX5", () => {
  it("« Escarpins » : le nom de la pièce en police éditoriale, au plafond, mesuré dans la police, sur chaque iPhone", () => {
    for (const width of IPHONES) {
      const cap = wordSafeMaxScale(LONG_PIECE, font.title, contentWidth(width), "serif");
      expect(cap).toBeGreaterThanOrEqual(SMALLEST_TEXT_CAP);
      for (const word of textWords(LONG_PIECE)) expect(real(word) * font.title * cap, `${word} ${width}`).toBeLessThanOrEqual(contentWidth(width));
    }
    // Sans plafond, « Escarpins » à la plus grande taille ne tient pas sur 375 points.
    expect(real("Escarpins") * font.title * SCALES.ax5).toBeGreaterThan(contentWidth(375));
  });

  it("« Récemment spottées » : le titre de l'historique de Spotter, mots entiers", () => {
    for (const catalog of [fr, en]) {
      for (const width of IPHONES) {
        const cap = sectionTitleMaxScale(width, catalog.spotter.recentlySpotted);
        for (const word of textWords(catalog.spotter.recentlySpotted)) expect(real(word) * font.title * cap, `${word} ${width}`).toBeLessThanOrEqual(contentWidth(width));
      }
    }
    expect(read("app/(app)/(tabs)/index.tsx")).toContain('<Text style={styles.recentTitle} accessibilityRole="header" maxFontSizeMultiplier={sectionTitleMaxScale(windowWidth, t.spotter.recentlySpotted)}>');
  });

  it("« Lien » : au plafond commun, le plus court texte d'attente et « Coller » (ou celui d'Apple) tiennent sur la ligne du champ", () => {
    for (const catalog of [fr, en]) {
      for (const width of IPHONES) {
        for (const applePaste of [true, false]) {
          for (const inputSize of [font.secondary, 16]) {
            const cap = linkFieldMaxScale(width, { shortest: catalog.player.linkPlaceholderShortest, paste: catalog.spotter.paste, applePaste, inputSize });
            const paste = applePaste ? LINK_FIELD.applePaste : wordWidthEm(catalog.spotter.paste) * LINK_FIELD.pasteSize * cap + LINK_FIELD.pasteFixed;
            const used = LINK_FIELD.icon + wordWidthEm(catalog.player.linkPlaceholderShortest) * inputSize * cap + PLACEHOLDER_AIR + paste + 2 * LINK_FIELD.gap;
            expect(cap).toBeGreaterThanOrEqual(SMALLEST_TEXT_CAP);
            if (cap > SMALLEST_TEXT_CAP && cap < LARGEST_TEXT_SCALE) expect(used, `${width} ${applePaste} ${inputSize}`).toBeLessThanOrEqual(contentWidth(width) - LINK_FIELD.padding);
          }
        }
      }
    }
    const entry = read("components/link-entry.tsx");
    expect(entry).toContain("const fieldCap = linkFieldMaxScale(windowWidth, { shortest: t.player.linkPlaceholderShortest, paste: t.spotter.paste, applePaste, inputSize: INPUT_FONT_SIZE });");
    expect(entry).toContain("const fontScale = Math.min(deviceScale, fieldCap);");
  });

  it("« Mot de passe » dans le champ vide : le libellé d'un champ tient sur sa ligne (l'œil à droite pour un mot de passe)", () => {
    for (const width of IPHONES) {
      const field = contentWidth(width);
      for (const [label, secure] of [[fr.auth.password, true], [en.auth.password, true], [fr.editProfile.displayName, false]] as const) {
        const cap = textFieldMaxScale(label, field, secure);
        const room = field - TEXT_FIELD.paddingLeft - (secure ? TEXT_FIELD.eye : TEXT_FIELD.paddingRight) - PLACEHOLDER_AIR;
        if (cap > SMALLEST_TEXT_CAP) expect(wordWidthEm(label) * TEXT_FIELD.size * cap).toBeLessThanOrEqual(room);
      }
    }
    const field = read("components/text-field.tsx");
    expect(field).toContain("const textCap = multiline ? undefined : textFieldMaxScale(label, fieldWidth > 0 ? fieldWidth : contentWidth(windowWidth), secure);");
    expect(field).toContain("maxFontSizeMultiplier={textCap ?? input.maxFontSizeMultiplier}");
  });

  it("le haut du premier écran : les langues et « Aide » tiennent sur une ligne", () => {
    for (const catalog of [fr, en]) {
      for (const width of IPHONES) {
        const languages = [catalog.preferences.languageNames.fr, catalog.preferences.languageNames.en];
        // Version 6 : sur des fonds pleins. La place prise en plus des mots, telle qu'elle est dessinée : 14 de chaque côté
        // d'une langue, 2 entre elles, 3 autour de leur bloc, 8 avant « Aide », 14 de chaque côté d'« Aide » ; tout en 13.
        const cap = welcomeTopMaxScale(width - 34, languages, catalog.welcome.help);
        const used = [...languages, catalog.welcome.help].reduce((sum, text) => sum + wordWidthEm(text) * font.caption * cap + 28, 0) + 2 + 6 + space.sm;
        if (cap > SMALLEST_TEXT_CAP && cap < LARGEST_TEXT_SCALE) expect(used, `${width}`).toBeLessThanOrEqual(contentWidth(width));
      }
    }
    const screen = read("app/bienvenue.tsx");
    expect(screen).toContain("const TOP_FRAMES = 6 + 28;");
    expect(screen).toContain("const topCap = welcomeTopMaxScale(width - TOP_FRAMES, LOCALES.map((value) => t.preferences.languageNames[value]), t.welcome.help);");
    expect(screen).toMatch(/<SegmentedChoice\n\s+compact\n\s+block\n[\s\S]*?maxFontSizeMultiplier=\{topCap\}/);
    expect(screen).toContain("<Text style={styles.helpLabel} maxFontSizeMultiplier={topCap}>");
    // Les places comptées ci-dessus sont celles des styles.
    expect(styleOf(screen, "help")).toContain("paddingHorizontal: 14");
    expect(styleOf(screen, "helpLabel")).toContain("fontSize: font.caption");
    const pills = read("components/segmented-choice.tsx");
    expect(styleOf(pills, "rowBlock")).toContain("gap: 2, padding: 3");
    expect(styleOf(pills, "pillCompact")).toContain("paddingHorizontal: 14");
    expect(styleOf(pills, "pillLabelCompact")).toContain("fontSize: font.caption");
  });

  it("« Accepter / Refuser », « Suivi / Message » : deux boutons côte à côte, chaque mot dans sa moitié", () => {
    for (const width of IPHONES) {
      const cap = buttonPairMaxScale([fr.messages.accept, fr.messages.decline], width - 2 * space.page, "regular");
      const half = (width - 2 * space.page - 8) / 2;
      for (const label of [fr.messages.accept, fr.messages.decline]) {
        if (cap > SMALLEST_TEXT_CAP) for (const word of textWords(label)) expect(wordFits(word, BUTTON_LABEL.regular.size, cap, half - 2 * BUTTON_LABEL.regular.padding - 2)).toBe(true);
      }
    }
    expect(read("app/(app)/conversation.tsx")).toContain('const answerCap = buttonPairMaxScale([t.messages.accept, t.messages.decline], frameInnerWidth(screenWidth, { maxWidth: 640 + 2 * space.page }) - 2 * WRITING_SIDE, "regular");');
    expect(read("app/(app)/conversation.tsx")).toMatch(/\n {2}answerRow: \{[^}]*paddingHorizontal: WRITING_SIDE[,\s]/);
    expect(read("app/(app)/conversation.tsx")).toMatch(/\n {2}footer: \{[^}]*paddingHorizontal: space\.page[,\s]/);
    expect(read("app/(app)/profil.tsx")).toContain('const buttonsCap = messages.enabled ? buttonPairMaxScale([follow.label, t.messages.messageButton], headerWidth, "compact") : buttonLabelMaxScale(follow.label, headerWidth, "compact");');
  });

  it("chaque titre, petit titre, bandeau, nom de pièce et prix relevé par la recette passe par une pièce commune", () => {
    const wired: [string, string][] = [
      // Petits titres gris (theme/surtitre.ts).
      ["app/(app)/spot/result.tsx", "<Text style={styles.rankLabel} maxFontSizeMultiplier={overlineMaxScale("],
      ["components/history-search-mode.tsx", "overlineMaxScale("],
      ["components/message-actions-sheet.tsx", "const dateCap = when ? overlineMaxScale("],
      ["components/how-it-works.tsx", "maxFontSizeMultiplier={overlineMaxScale(t.firstTry.howItWorks.title, inner)}"],
      ["app/(app)/spot/piece-video.tsx", "maxFontSizeMultiplier={overlineMaxScale(t.videoLink.elsewhere.pieceSurtitle, contentWidth(width))}"],
      ["app/(app)/exemple.tsx", "maxFontSizeMultiplier={overlineMaxScale(t.exampleGuide.best, contentWidth(width))}"],
      ["components/most-spotted.tsx", "maxFontSizeMultiplier={groupLabelMaxScale(t.spotter.mostSpottedTitle, contentWidth(width))}"],
      ["components/latest-screenshots.tsx", "const titleCap = groupLabelMaxScale(t.spotter.screenshotsTitle, contentWidth(width) - (44 - 12) - space.sm);"],
      // Version 6 : ces parties ont le titre commun (components/section-title.tsx), qui porte le plafond.
      ["components/section-title.tsx", "maxFontSizeMultiplier={sectionTitleMaxScale(width, title, beside ? { text: beside, size: font.secondary, gap: space.md } : undefined, 0, font.part)}"],
      ["app/(app)/(tabs)/activite.tsx", "<SectionTitle title={t.wishAlerts.activityDropsTitle}"],
      ["app/(app)/(tabs)/messages.tsx", "<SectionTitle title={t.messages.invitations}"],
      ["app/(app)/(tabs)/messages.tsx", "<SectionTitle title={t.messages.conversations}"],
      ["components/wishlist-collections-row.tsx", "<SectionTitle\n        title={t.collections.rowTitle}"],
      // Noms de pièce et titres en police éditoriale.
      ["app/(app)/spot/result.tsx", 'maxFontSizeMultiplier={wordSafeMaxScale(piece.name, font.title, pageWidth, "serif")}'],
      // Fluidité (30 décembre 2026) : `shown`, la fiche lue ou, en attendant, ce que la grille en montrait.
      ["app/(app)/envie.tsx", 'maxFontSizeMultiplier={wordSafeMaxScale(shown.title, font.part, contentWidth(windowWidth), "serif")}'],
      ["app/(app)/spot/piece-video.tsx", 'maxFontSizeMultiplier={wordSafeMaxScale(piece.productName, font.title, contentWidth(width), "serif")}'],
      ["app/(app)/exemple.tsx", 'maxFontSizeMultiplier={wordSafeMaxScale(t.exampleGuide.pieceName, font.title, contentWidth(width), "serif")}'],
      ["app/(app)/collection-ami.tsx", "maxFontSizeMultiplier={wordSafeMaxScale(item.title, font.secondary, textWidth)}"],
      ["app/(app)/profil.tsx", "maxFontSizeMultiplier={wordSafeMaxScale(profile.displayName, font.body, whoWidth)}"],
      ["components/proposal-card.tsx", "maxFontSizeMultiplier={cardNameMaxScale(piece.name, cardWidth, fontScale, neighbour?.name)}"],
      ["lib/text-fit.ts", "const own = wordSafeMaxScale(name, CARD_NAME_SIZE, width);"],
      // Prix et mentions des cartes.
      ["app/(app)/spot/result.tsx", "maxFontSizeMultiplier={heroPriceCap}"],
      ["components/proposal-card.tsx", "stacked ? wordSafeMaxScale(priceText, font.caption, maxWidth) : oneLineMaxScale(priceText, font.caption, maxWidth)"],
      ["components/proposal-card.tsx", "<OfferMarkNote piece={piece} maxWidth={cardWidth} />"],
      ["components/proposal-card.tsx", "<StockNote piece={piece} withReadStock={false} maxWidth={cardWidth} />"],
      ["components/proposal-card.tsx", "<ShopPriceNote piece={piece} maxWidth={cardWidth} />"],
      // Version 6 : la légende commune d'une case (tests de lib/piece-caption.ts) ; le prix n'y est jamais coupé.
      ["components/wishlist-panel.tsx", "<PieceCaption text={text} layout={layout} />"],
      ["components/piece-caption.tsx", "<Text style={[styles.price, cappedType(font.secondary, lineHeight.secondary, fontScale, layout.priceCap)]} allowFontScaling={false}>"],
      ["lib/piece-caption.ts", "oneLineMaxScale(one.price, font.secondary, priceRoom(one, width))"],
      ["components/most-spotted.tsx", "maxFontSizeMultiplier={wordSafeMaxScale(price, font.secondary, TILE_WIDTH)}"],
      ["components/friend-collections.tsx", "maxFontSizeMultiplier={wordSafeMaxScale(t.collections.itemCount(collection.itemCount), font.caption, width)}"],
      // « Voir chez … › » : le libellé et sa flèche au même plafond.
      ["components/proposal-card.tsx", "const linkType = cappedType(font.caption, lineHeight.caption, fontScale, linkCap);"],
      ["components/proposal-card.tsx", '<Text style={[styles.shopLinkChevron, linkType]} allowFontScaling={false}>'],
      ["components/merchant-link-button.tsx", "maxFontSizeMultiplier={compactCap}"],
      // Bandeau, menu d'un message, onglets, publications, membres, Activité.
      ["components/notice-banner.tsx", "maxFontSizeMultiplier={wordSafeMaxScale(message, font.secondary, inner)}"],
      ["components/notice-banner.tsx", 'maxFontSizeMultiplier={buttonLabelMaxScale(action.label, inner, action.emphasis ? "compact" : "text")}'],
      // Lots 10 et 11 : la taille « mot entier », abaissée si besoin pour que le menu tienne (tests/recette-lot11.test.ts).
      ["components/message-actions-sheet.tsx", "const labelScale = Math.min(deviceScale, labelCap, fitCap ?? deviceScale);"],
      ["components/text-tabs.tsx", "numberOfLines={1} maxFontSizeMultiplier={labelCap}>"],
      ["components/post-card.tsx", "<Text style={[styles.authorName, cappedType(font.secondary, lineHeight.secondary, fontScale, authorCap)]} allowFontScaling={false} numberOfLines={nameLines}>"],
      ["components/post-card.tsx", "const nameLines = fontScale > 1.3 ? undefined : 1;"],
      ["app/(app)/membres.tsx", "maxFontSizeMultiplier={removeCap}"],
      ["app/(app)/(tabs)/activite.tsx", "maxFontSizeMultiplier={wordSafeMaxScale(label, font.button, labelWidth)}"],
      ["app/(app)/conversation.tsx", "maxFontSizeMultiplier={answerCap}"],
    ];
    for (const [file, text] of wired) expect(read(file), `${file} : ${text}`).toContain(text);
  });

  it("le bandeau : aux tailles d'accessibilité seulement, sa phrase défile sous le haut de l'écran ; ses actions restent visibles", () => {
    const banner = read("components/notice-banner.tsx");
    expect(banner).toContain("const tall = fontScale >= ACCESSIBILITY_TEXT_SCALE_FROM;");
    expect(banner).toContain("tall ? { maxHeight: Math.max(0, windowHeight - bottom - insets.top - space.md) } : null");
    expect(banner).toContain("<ScrollView style={styles.scroll} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>");
    expect(styleOf(banner, "scroll")).toContain("flexShrink: 1, flexGrow: 0");
  });

  it("les onglets d'un profil (version 6, components/text-tabs.tsx) : chaque libellé a sa largeur et reste sur une ligne ; la rangée défile dès qu'elle ne tient pas", () => {
    expect(read("components/profile-tabs.tsx")).toContain('export { TextTabs as ProfileTabs } from "@/components/text-tabs";');
    const tabs = read("components/text-tabs.tsx");
    expect(tabs).toContain("const wordsCap = smallestCap(...options.map((option) => wordSafeMaxScale(asOneWord(option.label), font.secondary, windowWidth - 2 * space.page)));");
    expect(tabs).toContain("const overflow = viewport > 0 && measured ? sum(options) - half + gutter - viewport : 0;");
    expect(tabs).toContain("scroller.current?.scrollTo({ x: scrollTarget, animated: scrollPlaced.current && !reduceMotion });");
    expect(tabs).toMatch(/<ScrollView\n\s+ref=\{scroller\}\n\s+horizontal\n/);
    // Un libellé, son double en demi-gras, son nombre, un titre du Fil : tous sur une ligne, au même plafond.
    expect(tabs.match(/<Text style=/g)?.length).toBe(4);
    expect(tabs.match(/numberOfLines=\{1\} maxFontSizeMultiplier=\{labelCap\}/g)?.length).toBe(4);
  });
});

describe("« Voir chez … » sous les mentions d'une carte : les marges négatives ne posent jamais un texte sur un autre", () => {
  const ALL_SCALES = [1, 1.118, 1.235, 1.353, ...Object.values(SCALES)];

  it("à la taille normale, les zones de 32 et 44 points ont assez de vide : les marges de la maquette restent entières", () => {
    expect(centeredSlack(lineHeight.caption, 1, 32)).toBeGreaterThanOrEqual(5);
    expect(centeredSlack(lineHeight.caption, 1)).toBeGreaterThanOrEqual(8);
    expect(centeredSlack(lineHeight.caption, 1)).toBeGreaterThanOrEqual(6);
    expect(size.touchTarget).toBe(44);
  });

  it("à chaque taille, la marge reprise ne dépasse jamais le vide au-dessus de « Voir chez … » ; à la plus grande, plus rien", () => {
    for (const scale of ALL_SCALES) {
      const line = lineHeight.caption * scale;
      const emptyAboveLink = Math.max(0, (44 - line) / 2);
      expect(Math.min(8, centeredSlack(lineHeight.caption, scale))).toBeLessThanOrEqual(emptyAboveLink);
      expect(Math.min(6, centeredSlack(lineHeight.caption, scale))).toBeLessThanOrEqual(emptyAboveLink);
    }
    expect(centeredSlack(lineHeight.caption, SCALES.ax5)).toBe(0);
    expect(centeredSlack(lineHeight.caption, SCALES.ax5, 32)).toBe(0);
  });

  it("la carte : un style de plus seulement quand le vide manque (rien ne change à la taille normale)", () => {
    const card = read("components/proposal-card.tsx");
    expect(card).toContain("return top < CARD_PULL.marksTop || bottom < CARD_PULL.marksBottom ? { marginTop: -top, marginBottom: -bottom } : null;");
    expect(card).toContain("return top < CARD_PULL.linkTop ? { marginTop: -top } : null;");
    expect(card).toContain("<View style={[styles.marks, marksPull(fontScale)]}>");
    expect(card).toContain("tight ? [styles.shopLinkTight, linkPull(fontScale)] : null");
  });
});

describe("point 70 · les jours et les temps écoulés suivent l'heure de l'affichage", () => {
  // Point 74 (retours du build 12, au vrai passage de minuit) : les deux fausses horloges (relues seulement quand l'écran
  // se redessinait) sont remplacées par l'horloge commune, qui PRÉVIENT l'affichage (lib/clock.ts, lib/use-clock.ts ;
  // tests/horloge-commune.test.ts).
  it("une seule horloge : celle de lib/use-clock.ts ; refusé : les fausses horloges du point 70", () => {
    expect(read("lib/format.ts")).not.toMatch(/export function useNow\b/);
    expect(read("lib/message-thread.ts")).not.toMatch(/export function useDayStart\b/);
    const hooks = read("lib/use-clock.ts");
    expect(hooks).toContain("export function useDayStart(): number {\n  return useSyncExternalStore(clock.subscribe, dayStartReading, dayStartReading);\n}");
    expect(hooks).toContain("export function useNow(): number {");
    expect(hooks).not.toContain("use no memo");
  });

  it("« Aujourd'hui » / « Hier » des cases de l'historique (Spotter et la recherche dans l'historique)", () => {
    for (const file of ["components/recent-searches.tsx", "components/history-search-mode.tsx"]) {
      const source = read(file);
      expect(source, file).toContain('import { useDayStart } from "@/lib/use-clock";');
      expect(source, file).toContain("const dayStart = useDayStart();");
      expect(source, file).toContain("const today = new Date(dayStart);");
      expect(source, file).not.toMatch(/recentDay(Label|Short)\([^)]*getActiveLocale\(\)\)/);
    }
  });

  it("le temps écoulé des lignes d'Activité, des pièces reçues, de la modération, et « aujourd'hui » des baisses de prix", () => {
    const activity = read("app/(app)/(tabs)/activite.tsx");
    // Point 74 : les lignes lisent l'heure commune (à la minute, écran au premier plan) ; l'écran, le jour à Paris
    // seulement (redessiné quand ce jour change, jamais à chaque minute).
    expect(activity).toContain('import { useClockText, useNow } from "@/lib/use-clock";');
    expect(activity.match(/const now = useNow\(\);/g)?.length).toBe(2);
    expect(activity).toContain("const today = useClockText((now) => dayOf(new Date(now).toISOString()) ?? \"\");");
    expect(activity).not.toMatch(/timeAgo(Spoken)?\(notification\.createdAt, getActiveLocale\(\)\)/);
    const received = read("components/received-pieces.tsx");
    expect(received).toContain("const now = useNow();");
    // Version 6 : le jour de l'envoi à l'écran (« De Léo Martin, hier »), le temps écoulé en mots entiers pour VoiceOver ;
    // les deux à l'heure commune.
    expect(received).toContain("sentDay(piece.createdAt, locale, new Date(now))");
    expect(received).toContain("timeAgoSpoken(piece.createdAt, locale, now)");
    const moderation = read("components/moderation-item.tsx");
    expect(moderation).toContain("const ago = (iso: string, now: number) => timeAgo(iso, getActiveLocale(), now);");
    expect(moderation.match(/const now = useNow\(\);/g)?.length).toBe(3);
    // « Jusqu'à 14 h », « demain à 14 h » ne dépendent que du jour en cours (lib/search-limits.ts, reopenWhen).
    expect(read("components/search-limits-notice.tsx")).toContain("const now = useDayStart();");
    expect(read("app/(app)/spot/result.tsx")).toContain("const seenDay = pricesSeenDay(dayOf(result.createdAt), today, !fromLaunch.current);");
    for (const file of ["components/received-pieces.tsx", "components/moderation-item.tsx", "components/post-card.tsx", "components/comments-section.tsx"]) {
      expect(read(file), file).toContain('import { useNow } from "@/lib/use-clock";');
    }
  });
});
