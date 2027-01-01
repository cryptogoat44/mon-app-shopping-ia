// Recette du build 12 dans le simulateur, lot 3 (17 décembre 2026), points 51 et 55.
// 51 — très grand texte (tailles d'accessibilité d'iOS) : Spotter, titre tranché en haut et tuiles Vidéo / Photo /
// Appareil photo coupées ; Réglages, « Nom d'utilisateur » écrit une lettre par ligne ; Messages, le titre coupé au
// milieu du mot (« Message » / « s ») ; Résultat, « N propositions » coupé et la barre du bas sur « Voir chez … ».
// Charte R20 : plafonds d'au moins 1,4 sur ce qui ne peut pas grandir, des mises en page qui passent à la ligne ou
// s'empilent plutôt que d'écraser, des titres qui rétrécissent sur leur ligne.
// 55 — « Voir chez Une boutique au no… » perdait sa flèche « › » quand le nom était raccourci.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ACCESSIBILITY_TEXT_SCALE_FROM, ENTRY_TILE, entryTilesStacked, estimatedTextWidth, placeholderFor, SETTINGS_VALUE_ROW, settingsValueStacked, shortestPlaceholderFor, TITLES_BELOW_FROM, titlesMaxScale, contentWidth, wordFits, wordSafeMaxScale } from "../src/lib/text-fit";
import { textWidthEm } from "../src/lib/letter-widths";
import { font, size, space } from "../src/theme/tokens";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import { formulesFr } from "../src/i18n/formules-fr";
import { formulesEn } from "../src/i18n/formules-en";

const read = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");

/** Les tailles du texte d'iOS, telles que React Native les donne (fontScale). */
const SCALES = { normal: 1, xxxl: 1.353, ax1: 1.786, ax2: 2.143, ax3: 2.643, ax4: 3.143, ax5: 3.571 } as const;
const frTiles = [fr.spotter.tileVideo, fr.spotter.tilePhoto, fr.spotter.tileCamera];
const enTiles = [en.spotter.tileVideo, en.spotter.tilePhoto, en.spotter.tileCamera];

describe("titres : une ligne qui rétrécit, plafonnée comme ceux d'iOS (components/screen-header.tsx)", () => {
  const header = read("components/screen-header.tsx");

  it("le grand titre plafonné à 60 / 34 (le grand titre d'iOS au plus grand texte), la barre à 1,4 (R20 : jamais moins)", () => {
    expect(header).toContain("export const LARGE_TITLE_MAX_SCALE = 1.76;");
    expect(header).toContain("export const BAR_TEXT_MAX_SCALE = 1.4;");
    expect(Math.abs(1.76 - 60 / 34)).toBeLessThan(0.01);
    expect(header).toContain("export const TITLE_FIT_MIN_SCALE = 0.5;");
  });

  // Rapport du Mac sur le build 17 (31 décembre 2026) : sur deux lignes, l'iPhone réduisait le titre de moitié sans raison.
  it("ScreenTitle : passe à la ligne entre ses mots sans jamais rétrécir ; une racine d'onglet a UNE ligne, qui rétrécit", () => {
    const title = header.slice(header.indexOf("export function ScreenTitle("), header.indexOf("export function TabRootHeader("));
    expect(title).toContain("? { numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: TITLE_FIT_MIN_SCALE, maxFontSizeMultiplier: LARGE_TITLE_MAX_SCALE }");
    expect(title).toContain(': { maxFontSizeMultiplier: wordSafeMaxScale(children, font.display, contentWidth(width), "serif", LARGE_TITLE_MAX_SCALE) };');
    // Aucun mot des titres concernés n'est coupé, du plus petit iPhone au plus grand, au plus grand texte.
    const titles = [...Object.values(formulesFr.fullNames), ...Object.values(formulesEn.fullNames), formulesFr.offers.title, formulesEn.offers.title];
    for (const width of [320, 375, 402, 440])
      for (const one of titles) {
        const scale = Math.min(SCALES.ax5, wordSafeMaxScale(one, font.display, contentWidth(width), "serif", 1.76));
        expect(scale).toBeGreaterThanOrEqual(1.4);
        for (const word of one.split(" ")) expect(wordFits(word, font.display, scale, contentWidth(width), "serif"), `${word} à ${width}`).toBe(true);
      }
    const root = header.slice(header.indexOf("export function TabRootHeader("), header.indexOf("export function PushedHeader("));
    // Messages, Activité, Profil : refusé « Message » / « s » (un mot coupé sur deux lignes).
    expect(root).toContain("<ScreenTitle style={styles.rootTitle} oneLine>");
  });

  it("PushedHeader : le titre de la barre sur une ligne, rétrécit, plafonné à 1,4", () => {
    const pushed = header.slice(header.indexOf("export function PushedHeader("));
    expect(pushed).toMatch(/numberOfLines=\{1\}\s+adjustsFontSizeToFit\s+minimumFontScale=\{TITLE_FIT_MIN_SCALE\}\s+maxFontSizeMultiplier=\{BAR_TEXT_MAX_SCALE\}/);
  });

  it("Spotter (titre écrit à la main) : les mêmes réglages ; les deux titres du Fil tiennent en entier à côté de la loupe et du « + »", () => {
    expect(header).toMatch(/export const ONE_LINE_LARGE_TITLE = \{\s+numberOfLines: 1,\s+adjustsFontSizeToFit: true,\s+minimumFontScale: TITLE_FIT_MIN_SCALE,\s+maxFontSizeMultiplier: LARGE_TITLE_MAX_SCALE,\s+\} as const;/);
    const spotter = read("app/(app)/(tabs)/index.tsx");
    expect(spotter).toContain('<Text style={styles.title} accessibilityRole="header" {...ONE_LINE_LARGE_TITLE}>\n          {t.spotter.title}');
    expect(spotter).toContain("title: { flexShrink: 1, fontFamily: serifFont,");
    // Nouveau look (version 6) : le Fil prend la barre commune. Sans « Pour vous », son titre est celui des autres racines ;
    // avec, « Abonnements » et « Pour vous » sont ses titres (components/text-tabs.tsx).
    const feed = read("app/(app)/(tabs)/feed/index.tsx");
    expect(feed).toMatch(/<TabRootHeader\s+title=\{t\.feed\.title\}\s+titles=\{\s+withForYou \? \(\s+<TextTabs\s+variant="titles"/);
    const tabs = read("components/text-tabs.tsx");
    expect(tabs).toContain("titles ? titlesMaxScale(options.map((option) => option.label), room, 2 * half, LARGE_TITLE_MAX_SCALE) : wordsCap;");
    expect(tabs).toContain("<Text style={[styles.title, selected ? styles.active : null]} numberOfLines={1} maxFontSizeMultiplier={labelCap}>");
    expect(tabs).toContain('accessibilityRole={heading ? "header" : TAB_ROLE}');
    // Aux tailles d'accessibilité, les icônes passent sur leur propre ligne : les titres ont toute la largeur.
    expect(TITLES_BELOW_FROM).toBe(ACCESSIBILITY_TEXT_SCALE_FROM);
    expect(header).toContain("const below = titles !== undefined && right !== undefined && fontScale >= TITLES_BELOW_FROM;");
    expect(header).toContain("const beside = right === undefined || below ? space.page - BAR_RIGHT : space.sm + rightIcons * size.touchTarget;");
    expect(header).toContain("const room = Math.min(width, size.contentMaxWidth) - space.page - BAR_RIGHT - beside;");
    // Les deux titres tiennent en entier sur les iPhone de 375 à 440 points, et ne sont jamais plus petits que les pastilles
    // d'avant (13 points, sans plafond) jusqu'à la première taille d'accessibilité.
    for (const labels of [[fr.forYou.tabFollowing, fr.forYou.tabForYou], [en.forYou.tabFollowing, en.forYou.tabForYou]]) {
      for (const width of [375, 390, 393, 440]) {
        for (const scale of Object.values(SCALES)) {
          const below = scale >= TITLES_BELOW_FROM;
          const room = width - space.page - (below ? space.page : 2 * space.sm + 2 * size.touchTarget);
          const shown = Math.min(scale, titlesMaxScale(labels, room, 20, 1.76));
          const written = labels.reduce((sum, label) => sum + textWidthEm(label, "serif"), 0) * font.part * shown + 20;
          expect(written, `${labels.join(" ")} · ${width} · ${scale}`).toBeLessThanOrEqual(room);
          if (scale <= SCALES.ax1) expect(font.part * shown, `${labels.join(" ")} · ${width} · ${scale}`).toBeGreaterThanOrEqual(font.caption * scale);
        }
      }
    }
  });

  it("les grands titres écrits à la main des autres écrans (connexion, inscription, mot de passe, profil, look) : plafonnés pareil", () => {
    // Sans plafond, au plus grand texte (34 × 3,57 = 121 pt), un mot comme « connecter » ne tient plus sur une ligne et
    // l'iPhone le coupe au milieu ; à 60 pt, les mots de ces titres tiennent (ils passent à la ligne entre eux).
    const titles: [string, number][] = [
      ["app/sign-in.tsx", 1],
      ["app/sign-up.tsx", 2],
      ["components/signup-code.tsx", 1],
      ["app/mot-de-passe-oublie.tsx", 2],
      ["app/nouveau-mot-de-passe.tsx", 2],
      ["app/complete-profile.tsx", 1],
      ["app/look.tsx", 1],
    ];
    for (const [path, count] of titles) {
      const source = read(path);
      expect(source.match(/accessibilityRole="header" maxFontSizeMultiplier=\{LARGE_TITLE_MAX_SCALE\}>/g), path).toHaveLength(count);
      expect(source, path).toMatch(/import \{ (?:LARGE_TITLE_MAX_SCALE|LARGE_TITLE_MAX_SCALE, PushedHeader) \} from "@\/components\/screen-header";/);
    }
  });

  it("« Fermer » des écrans du Spotter : une action de barre plafonnée, montrée en grand à l'appui long", () => {
    const flow = read("components/spot-flow-header.tsx");
    expect(flow).toContain("<Text style={styles.closeLabel} numberOfLines={1} maxFontSizeMultiplier={BAR_TEXT_MAX_SCALE}>");
    expect(flow).toContain("accessibilityShowsLargeContentViewer");
  });
});

describe("Résultat : « N propositions » jamais coupé, « Voir chez … » au-dessus de la barre du bas", () => {
  const screen = read("app/(app)/spot/result.tsx");
  const nav = screen.slice(screen.indexOf("const renderNav = "), screen.indexOf("const nav = renderNav("));

  it("le titre de la barre et sa mesure plafonnés à 1,4 (la mesure dit la vraie largeur) ; il rétrécit plutôt que d'être coupé", () => {
    const measure = nav.slice(nav.indexOf("<Text\n        style={[styles.navTitle, styles.navTitleMeasure]}"), nav.indexOf("</Text>"));
    expect(measure).toContain("numberOfLines={1}");
    expect(measure).toContain("maxFontSizeMultiplier={BAR_TEXT_MAX_SCALE}");
    const shown = nav.slice(nav.indexOf("<Animated.Text"), nav.indexOf("</Animated.Text>"));
    expect(shown).toMatch(/numberOfLines=\{1\}\s+adjustsFontSizeToFit\s+minimumFontScale=\{TITLE_FIT_MIN_SCALE\}\s+maxFontSizeMultiplier=\{BAR_TEXT_MAX_SCALE\}/);
  });

  it("« Fermer » : plafonné comme le titre (sa largeur mesurée écarte le titre), montré en grand à l'appui long", () => {
    expect(nav).toContain("<Text style={styles.close} numberOfLines={1} maxFontSizeMultiplier={BAR_TEXT_MAX_SCALE}>");
    expect(nav).toContain("accessibilityLargeContentTitle={t.spotter.close}");
  });

  it("la grande image cède de la hauteur au grand texte, à l'écran comme pendant l'attente (lib/result-hero.ts)", () => {
    // Nouveau look (version 6) : la marge des écrans a son nom (space.page, 16 comme avant).
    const formula = "heroAspectRatio(Math.min(windowWidth, size.contentMaxWidth) - 2 * space.page, windowHeight, fontScale)";
    expect(space.page).toBe(space.md);
    expect(screen).toContain(formula);
    expect(read("components/results-skeleton.tsx")).toContain(formula);
    expect(read("components/results-skeleton.tsx")).toContain("const { width: windowWidth, height: windowHeight, fontScale } = useWindowDimensions();");
  });
});

describe("Spotter : les tuiles Vidéo · Photo · Appareil photo s'empilent plutôt que de couper un mot", () => {
  it("les mesures sont celles des styles de la rangée (8 entre les tuiles, 4 de marge, libellé de 13)", () => {
    expect(ENTRY_TILE).toEqual({ gap: space.sm, padding: space.xs, labelSize: font.caption });
    const tiles = read("components/spot-entry.tsx");
    expect(tiles).toContain('tiles: { flexDirection: "row", gap: space.sm, marginTop: 12 },');
    expect(tiles).toMatch(/\n\s+paddingHorizontal: space\.xs,\n\s+\},\n\s+tileLabel: \{ fontSize: font\.caption,/);
  });

  it("côte à côte au texte normal, au grand texte d'iOS et à la première taille d'accessibilité ; empilées au-delà", () => {
    for (const scale of [SCALES.normal, SCALES.xxxl, SCALES.ax1]) expect(entryTilesStacked(390, scale, frTiles), String(scale)).toBe(false);
    for (const scale of [SCALES.ax2, SCALES.ax3, SCALES.ax4, SCALES.ax5]) expect(entryTilesStacked(390, scale, frTiles), String(scale)).toBe(true);
    // Un iPhone étroit (320) s'empile plus tôt ; un iPhone large (440) plus tard ; le site (deux tuiles) aussi.
    expect(entryTilesStacked(320, SCALES.ax1, frTiles)).toBe(true);
    expect(entryTilesStacked(440, SCALES.ax1, frTiles)).toBe(false);
    // Recette du lot 8 (point 75, marge de la police système) : « Appareil » à la deuxième taille d'accessibilité sur 440
    // tenait à 0,1 point près dans l'estimation d'Inter ; l'approche de SF (« Display ») l'aurait coupé : empilé.
    expect(entryTilesStacked(440, SCALES.ax2, frTiles)).toBe(true);
    expect(entryTilesStacked(390, SCALES.ax2, frTiles.slice(0, 2))).toBe(false);
    // Anglais (« Camera ») : côte à côte jusqu'à la première taille d'accessibilité, empilé au-delà sur 390 (point 62,
    // recette du build 12 : la largeur est estimée lettre par lettre, « m » et les capitales comptent plus large ; le
    // « Camera » de la deuxième taille d'accessibilité ne tient pas sûrement dans 106 points). Sur 440, côte à côte.
    expect(entryTilesStacked(390, SCALES.ax1, enTiles)).toBe(false);
    expect(entryTilesStacked(390, SCALES.ax2, enTiles)).toBe(true);
    expect(entryTilesStacked(440, SCALES.ax2, enTiles)).toBe(false);
    expect(entryTilesStacked(390, SCALES.ax5, enTiles)).toBe(true);
  });

  it("refusé : empiler au texte normal, même sur 320 ; un libellé de deux mots qui passe à la ligne entre eux reste dans sa tuile", () => {
    for (const width of [320, 375, 390, 440]) expect(entryTilesStacked(width, 1, frTiles), String(width)).toBe(false);
    // « Appareil photo » ne tient pas sur une ligne à 1,786, mais chacun de ses mots si : pas d'empilement.
    const tile = (358 - 2 * space.sm) / 3 - 2 * space.xs;
    expect(estimatedTextWidth("Appareil photo", font.caption, SCALES.ax1)).toBeGreaterThan(tile);
    expect(estimatedTextWidth("Appareil", font.caption, SCALES.ax1)).toBeLessThanOrEqual(tile);
    // Largeur inconnue : la mise en page « grand texte » (plus de place), comme le reste de lib/text-fit.ts.
    expect(entryTilesStacked(Number.NaN, 1, frTiles)).toBe(true);
    expect(settingsValueStacked(Number.NaN, 1, fr.editProfile.username, "@nora", false)).toBe(true);
  });

  it("empilées : la rangée devient une colonne, chaque tuile une ligne de 56 pt (pictogramme, puis libellé à gauche)", () => {
    const tiles = read("components/spot-entry.tsx");
    expect(tiles).toContain("const stacked = entryTilesStacked(width, fontScale, labels);");
    expect(tiles).toContain("<View style={[styles.tiles, stacked ? styles.tilesStacked : null]}>");
    expect(tiles.match(/stacked=\{stacked\}/g)).toHaveLength(3);
    expect(tiles).toContain('tilesStacked: { flexDirection: "column" },');
    // `flex: 0` : la tuile empilée prend la hauteur de son contenu (jamais `flex: 1` dans une colonne sans hauteur).
    expect(tiles).toContain('tileStacked: { flex: 0, flexDirection: "row", justifyContent: "flex-start", minHeight: size.sheetRow, paddingHorizontal: space.md },');
    expect(tiles).toContain('tileLabelStacked: { flexShrink: 1, textAlign: "left" },');
    // Le libellé n'a toujours aucune limite de lignes (il passe à la ligne, jamais « … »).
    expect(tiles).toContain("<Text style={[styles.tileLabel, stacked ? styles.tileLabelStacked : null]}>{label}</Text>");
  });
});

describe("Réglages : la valeur passe sous le titre plutôt que d'écraser le titre (components/settings-rows.tsx)", () => {
  // Nouveau look (version 6) : 16 de marge, la valeur en 16 comme le titre.
  it("les mesures sont celles de la ligne (16 de marge, 8 d'écart, « › » de 16, titre et valeur en 16)", () => {
    expect(SETTINGS_VALUE_ROW).toEqual({ padding: space.md, gap: space.sm, chevron: 16, titleSize: font.button, valueSize: font.button });
    const rows = read("components/settings-rows.tsx");
    expect(rows).toContain('row: { minHeight: size.settingsRow, paddingHorizontal: space.md, flexDirection: "row", alignItems: "center", gap: space.sm },');
    expect(rows).toContain('title: { flex: 1, paddingVertical: space.sm, fontSize: font.button, lineHeight: lineHeight.button, color: color.encre },');
    expect(rows).toContain('value: { flexShrink: 1, fontSize: font.button, lineHeight: lineHeight.button, color: color.acier, textAlign: "right" },');
    expect(rows).toContain("<ChevronIcon direction={direction} size={SETTINGS_VALUE_ROW.chevron} tint={color.acier} />");
  });

  it("côte à côte au texte normal ; empilées au très grand texte ; une valeur très longue s'empile à toute taille", () => {
    const username = fr.editProfile.username;
    expect(settingsValueStacked(390, 1, username, "@nora", false)).toBe(false);
    expect(settingsValueStacked(390, SCALES.ax5, username, "@nora", false)).toBe(true);
    expect(settingsValueStacked(390, SCALES.ax1, username, "@une_creatrice_de_mode", false)).toBe(true);
    expect(settingsValueStacked(390, 1, username, `@${"a".repeat(40)}`, false)).toBe(true);
    // Les lignes de choix (« Apparence  Automatique › ») : côte à côte à la taille normale. Lot 10 (recette du lot 9,
    // « Apparen / ce » à côté de « Sombre ») : aux tailles d'accessibilité, le plus large mot du titre et la valeur,
    // estimés lettre par lettre, doivent aussi tenir côte à côte : « Clair » oui à la première, « Système » non.
    expect(settingsValueStacked(390, 1, fr.preferences.appearance, fr.preferences.themeNames.system, true)).toBe(false);
    expect(settingsValueStacked(390, SCALES.xxxl, fr.preferences.appearance, fr.preferences.themeNames.system, true)).toBe(false);
    expect(settingsValueStacked(390, SCALES.ax1, fr.preferences.appearance, fr.preferences.themeNames.light, true)).toBe(false);
    expect(settingsValueStacked(390, SCALES.ax1, fr.preferences.appearance, fr.preferences.themeNames.system, true)).toBe(true);
    expect(settingsValueStacked(390, SCALES.ax3, fr.preferences.appearance, fr.preferences.themeNames.system, true)).toBe(true);
    // Sans valeur : rien à empiler.
    expect(settingsValueStacked(390, SCALES.ax5, username, undefined, false)).toBe(false);
    expect(settingsValueStacked(390, SCALES.ax5, username, "", true)).toBe(false);
  });

  it("les trois sortes de lignes à valeur passent par TitleAndValue ; empilée, la valeur passe à la ligne (jamais coupée)", () => {
    const rows = read("components/settings-rows.tsx");
    expect(rows).toContain("<TitleAndValue title={props.title} value={props.value} chevron={false} valueLines={1} />");
    expect(rows).toContain("<TitleAndValue title={props.title} value={props.value} chevron />");
    expect(rows).toContain("<TitleAndValue title={title} value={value} chevron />");
    expect(rows).toContain("if (!settingsValueStacked(width, fontScale, title, value, chevron)) {");
    const stacked = rows.slice(rows.indexOf("<View style={styles.stack}>"), rows.indexOf("</View>", rows.indexOf("<View style={styles.stack}>")));
    // Plus grande taille du texte (retours du build 11, point 69) : le titre empilé ne grandit que tant que ses mots tiennent.
    expect(stacked).toContain("<Text style={styles.stackTitle} maxFontSizeMultiplier={settingsRowTitleMaxScale(width, title, chevron ? SETTINGS_VALUE_ROW.chevron + SETTINGS_VALUE_ROW.gap : 0)}>{title}</Text>");
    // Point 63 (recette du build 12) : « @nom_d_utilisateur » passe à la ligne après « _ » ou « . » (repères de largeur
    // nulle, lib/text-fit.ts, withBreakHints), jamais au milieu d'un morceau ; VoiceOver lit la valeur telle quelle.
    expect(stacked).toContain("<Text style={styles.stackValue} accessibilityLabel={value} maxFontSizeMultiplier={stackedValueMaxScale(width, hinted, chevron)}>");
    expect(stacked).toContain("{hinted}");
    expect(stacked).not.toContain("numberOfLines");
    expect(rows).toContain("stack: { flex: 1, paddingVertical: space.xs },");
    // Refusé : le titre de la colonne avec `flex: 1` (dans une colonne sans hauteur, il s'écraserait à zéro).
    expect(rows).toContain("stackTitle: { fontSize: font.button, lineHeight: lineHeight.button, color: color.encre },");
  });
});

describe("point 55 : « Voir chez … » garde toujours son signe", () => {
  // Nouveau look (version 6) : le carré fléché (on quitte l'app) remplace « › » ; le nom de la boutique s'écrit en entier.
  it("le lien compact (Envies, Mes achats, messages, publications) : le signe à part, jamais rétréci, collé au dernier mot ; rien n'est raccourci", () => {
    const button = read("components/merchant-link-button.tsx");
    const compact = button.slice(button.indexOf(") : compact ? ("), button.indexOf(") : (", button.indexOf(") : compact ? (")));
    // Plus grande taille du texte (point 69) : le libellé et le signe au même plafond (compactCap).
    expect(compact).toContain('<SignedText text={written} sign="leave" style={styles.compactLabel} maxFontSizeMultiplier={compactCap} />');
    expect(button).toContain("? wordSafeMaxScale(written, font.caption, maxWidth - TEXT_SIGN.leave - TEXT_SIGN.gap)");
    // VoiceOver lit « Voir chez … » en entier, même quand la boutique seule est écrite.
    expect(compact).toContain("accessibilityLabel={isAffiliate ? `${label}, ${t.result.affiliateDisclosure}` : label}");
    // Sous une case de la grille : le même signe (components/piece-caption.tsx, PieceShopLink).
    expect(button).toContain("{cell && maxWidth !== undefined ? (\n        <PieceShopLink label={merchantName ?? label}");
    expect(read("components/piece-caption.tsx")).toContain('<SignedText text={label} sign="leave" style={styles.shopLabel} maxFontSizeMultiplier={cap} />');
    // Le signe : à part, sans rétrécir, dans la même boîte que le dernier mot ; refusé : une limite de lignes, qui
    // raccourcirait le nom par « … ».
    const signs = read("components/text-signs.tsx");
    expect(signs).toContain("return { flexShrink: 0, marginLeft: TEXT_SIGN.gap,");
    expect(signs).toMatch(/<View style=\{together\}>\s+<Text style=\{\[style, shrink\]\} maxFontSizeMultiplier=\{maxFontSizeMultiplier\}>\s+\{last\}\s+<\/Text>\s+<Sign line=\{line\} maxFontSizeMultiplier=\{maxFontSizeMultiplier\} tint=\{tint\} \/>\s+<\/View>/);
    expect(signs).not.toMatch(/numberOfLines|ellipsizeMode/);
    expect(button).toContain("compactLabel: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.encre, fontWeight: weight.semibold },");
  });

  it("la même règle que le lien des cartes de propositions (components/proposal-card.tsx)", () => {
    const card = read("components/proposal-card.tsx");
    expect(card).toMatch(/<Text style=\{\[styles\.shopLinkLabel, linkType\]\} numberOfLines=\{1\} allowFontScaling=\{false\}>\s+\{label\}\s+<\/Text>\s+<Text style=\{\[styles\.shopLinkChevron, linkType\]\} allowFontScaling=\{false\}>\s+\{"\\u00a0›"\}\s+<\/Text>/);
    expect(card).toContain("shopLinkChevron: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.encre, flexShrink: 0 },");
  });

  it("aucun autre « Voir chez … » dont la flèche serait au bout du texte raccourci", () => {
    for (const path of ["components/merchant-link-button.tsx", "components/proposal-card.tsx", "app/look.tsx", "components/friend-shelf-grid.tsx", "app/(app)/spot/piece-video.tsx"]) {
      expect(read(path), path).not.toMatch(/viewAt\([^)]*\)\} ›/);
    }
  });
});

// Recette automatique à l'écran, variante « tres-grand » (texte × 1,8, la première taille d'accessibilité d'iOS ; l'app
// connaît la taille et ses plafonds sont appliqués), 17 décembre 2026.
describe("recette à l'écran, très grand texte : Spotter, résultat, Fil", () => {
  it("le champ du lien : quand même « Lien de la vidéo » ne tient pas, « Lien » (jamais coupé au milieu d'une lettre)", () => {
    // Le champ à côté de « Coller » d'Apple (112 points de large) : 188 points environ sur un écran de 390.
    const field = 188;
    const atAx1 = placeholderFor(fr.player.linkLabel, fr.player.linkPlaceholderShort, field, font.secondary, SCALES.ax1);
    expect(atAx1).toBe(fr.player.linkPlaceholderShort);
    expect(shortestPlaceholderFor(atAx1, fr.player.linkPlaceholderShortest, field, font.secondary, SCALES.ax1)).toBe(fr.player.linkPlaceholderShortest);
    // Le plus court tient jusqu'à la plus grande taille d'accessibilité.
    expect(estimatedTextWidth(fr.player.linkPlaceholderShortest, font.secondary, SCALES.ax5)).toBeLessThan(field);
    expect(estimatedTextWidth(en.player.linkPlaceholderShortest, font.secondary, SCALES.ax5)).toBeLessThan(field);
    // En texte normal et grand, le court reste (rien ne change d'aujourd'hui).
    expect(shortestPlaceholderFor(fr.player.linkPlaceholderShort, fr.player.linkPlaceholderShortest, field, font.secondary, SCALES.normal)).toBe(fr.player.linkPlaceholderShort);
    expect(shortestPlaceholderFor(fr.player.linkPlaceholderShort, fr.player.linkPlaceholderShortest, field, font.secondary, SCALES.xxxl)).toBe(fr.player.linkPlaceholderShort);
    // Mesurée à l'écran, la largeur réelle du court décide (2 points d'air) ; largeur du champ inconnue : le court.
    expect(shortestPlaceholderFor(fr.player.linkPlaceholderShort, fr.player.linkPlaceholderShortest, 171, 16, 1.8, 214)).toBe(fr.player.linkPlaceholderShortest);
    expect(shortestPlaceholderFor(fr.player.linkPlaceholderShort, fr.player.linkPlaceholderShortest, 171, 16, 1.8, 169)).toBe(fr.player.linkPlaceholderShort);
    expect(shortestPlaceholderFor(fr.player.linkPlaceholderShort, fr.player.linkPlaceholderShortest, 0, 16, 1.8)).toBe(fr.player.linkPlaceholderShort);
    expect([fr.player.linkPlaceholderShortest, en.player.linkPlaceholderShortest]).toEqual(["Lien", "Link"]);
  });

  it("la rangée des pastilles du résultat : 8 points d'air avant « À propos ⓘ » (une pastille coupée au bord ne s'y colle pas)", () => {
    // Posé à droite, hors de la partie qui défile (jusqu'à la plus grande taille ordinaire) : 16 points du bord droit.
    expect(read("components/result-sort-bar.tsx")).toContain("trailing: { flexShrink: 0, paddingRight: space.page, paddingLeft: space.sm },");
    // Point 59 (recette du build 12), aux tailles d'accessibilité : au bout de la rangée qui défile, poussé à droite s'il
    // reste de la place ; les 16 points du bord droit sont ceux de la rangée (filters, paddingHorizontal: space.page).
    expect(read("components/result-sort-bar.tsx")).toContain('trailingInRow: { flexShrink: 0, marginLeft: "auto", paddingLeft: space.sm },');
    expect(space.sm).toBe(8);
  });

  it("une publication : le temps ne rétrécit jamais (sur le site, « il y a 3 h » passait sur trois lignes à côté d'un long nom)", () => {
    // Nouveau look (version 6) : juste après le nom, plus poussé à droite ; il ne rétrécit toujours pas.
    expect(read("components/post-card.tsx")).toContain("timestamp: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, flexShrink: 0 },");
  });
});
