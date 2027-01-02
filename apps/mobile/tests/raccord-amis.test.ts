import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { space } from "../src/theme/tokens";

// Raccord (lot 11 des retours du build 3) : le lot « amis par défaut » posé
// sur la nouvelle interface. Rien ne change dans ce que font les étagères des
// amis (tests/etageres-amis.test.ts) : seulement leur forme, aux règles des
// lots « vitrine », « fidélité aux maquettes », « barre flottante » et
// « couleurs et logo ». Un cas refusé et un cas permis par règle.

const SRC = join(__dirname, "../src");
const source = (path: string) => readFileSync(join(SRC, path), "utf8");

/** La définition d'un style d'une feuille (une ligne `nom: { … }`). */
function styleOf(code: string, name: string): string {
  const line = code.split("\n").find((l) => new RegExp(`^\\s*${name}: \\{`).test(l));
  return line ?? "";
}

const grid = source("components/friend-shelf-grid.tsx");
const setting = source("components/friend-shelves-setting.tsx");
const rows = source("components/settings-rows.tsx");
const notice = source("components/friend-shelves-notice.tsx");

describe("étagères d'un ami : la tuile « Écrin » de toute l'app", () => {
  it("permis : la case passe par la tuile de grille, la feuille par la grande tuile", () => {
    expect(grid).toContain('import { PieceTile } from "@/components/piece-tile";');
    expect(grid).toContain('<PieceTile variant="grid" size={shelfCellImageSize(entry.kind)}');
    expect(grid).toContain('<PieceTile variant="hero" size="large"');
    // Sans image : « Image indisponible » à la place de la tuile, au même rayon.
    expect(styleOf(grid, "cellEmpty")).toContain("aspectRatio: 4 / 5");
    // Nouveau look (version 6) : 12, le rayon des grilles à trois colonnes.
    expect(grid).toContain('corner="tileSmall"');
    expect(styleOf(grid, "cellEmpty")).toContain("borderRadius: radius.tileSmall,");
  });

  it("refusé : plus de cadre à elle (carré, rayon des bulles, image posée à la main)", () => {
    expect(grid).not.toContain("<SpotImage");
    expect(grid).not.toContain("aspectRatio: 1");
    expect(grid).not.toMatch(/radius\.(sm|md)\b.*overflow|borderRadius: radius\.sm/);
    // La case ne dessine plus de fond de pièce : c'est la tuile qui le fait.
    expect(styleOf(grid, "cell")).not.toContain("color.plinthe");
  });

  it("la feuille n'est pas une fiche de pièce : ni zoom ni pleine définition (refusé), largeur du texte (permis)", () => {
    expect(grid).not.toMatch(/enlargeable|fullResolution/);
    expect(styleOf(grid, "image")).toContain("maxWidth: size.contentMaxWidth");
  });

  it("couleur des bords : rien n'est branché pour un ami (la réponse d'une étagère ne la porte pas)", () => {
    expect(grid).not.toContain("edgeColor=");
    // Permis : la grille de son propre Vault la passe, elle (le détecteur voit bien la prop).
    expect(source("app/(app)/(tabs)/profile/index.tsx")).toContain("edgeColor={item.edgeColor}");
  });

  // Charte d'homogénéité (croquis 27 « La feuille type », validé par le fondateur le 16 décembre 2026) : plus de bouton
  // « Fermer » (on tire vers le bas ou on touche le fond) ; le nom de la pièce en titre de la feuille.
  it("la feuille : le nom de la pièce en titre, sans bouton « Fermer » (le voile garde son nom pour VoiceOver)", () => {
    expect(grid).toContain("title={entry.item.title}");
    expect(grid).toContain("closeLabel={t.friendShelves.close}");
    expect(grid).not.toContain("closeButton");
    expect(grid).not.toContain("{t.friendShelves.close}</Text>");
  });
});

describe("Réglages : les deux réglages des amis comme les autres", () => {
  // Nouveau look (version 6) : les deux réglages sont deux lignes du bloc « Confidentialité du compte », faites par la ligne
  // commune de Réglages (components/settings-rows.tsx) : c'est elle qui porte l'interrupteur et ses couleurs.
  it("permis : l'interrupteur commun (site compris) et ses couleurs communes", () => {
    expect(setting).toContain('import { SettingsError, SettingsRow } from "@/components/settings-rows";');
    expect(setting).toContain("switchValue={value[shelf]}");
    expect(rows).toContain('import { Switch } from "@/components/switch";');
    expect(rows).toContain("const on = props.switchValue;");
    expect(rows).toContain("{...couleursInterrupteur(on)}");
  });

  it("refusé : le Switch brut de React Native et une piste écrite à la main", () => {
    for (const code of [setting, rows]) {
      expect(code).not.toMatch(/import \{[^}]*\bSwitch\b[^}]*\} from "react-native"/);
      expect(code).not.toMatch(/trackColor|thumbColor/);
    }
  });

  it("permis : deux lignes du bloc, sans carte à elles ; le titre et le texte complet passent par la ligne de Réglages", () => {
    expect(setting).toMatch(/<SettingsRow\s+title=\{title\}\s+detail=\{help\}/);
    expect(setting.match(/<SettingsRow\s/g)?.length).toBe(1);
    // Refusé : une carte par réglage (deux blocs de plus) ; le bloc est celui de l'écran.
    expect(setting).not.toMatch(/themedStyles|StyleSheet|settingsGroupValues/);
    const settings = source("app/(app)/settings.tsx");
    const block = settings.slice(settings.lastIndexOf("<SettingsGroup", settings.indexOf("<FriendShelvesSetting />")), settings.indexOf("</SettingsGroup>", settings.indexOf("<FriendShelvesSetting />")));
    expect(block).toContain("label={t.privateAccount.sectionTitle}");
    // Leur texte complet s'ouvre par « En savoir plus » de ce bloc (`detail`, rangé par `order`).
    expect(block).toContain("t.friendShelves.settingWishesTitle, t.friendShelves.settingVaultTitle");
    expect(setting).toContain('{row("wishes", t.friendShelves.settingWishesTitle, [t.friendShelves.settingWishesHelp])}');
    expect(setting).toContain('{row("vault", t.friendShelves.settingVaultTitle, [t.friendShelves.settingVaultHelp, ...(purchasesCanBeReported() ? [t.friendShelves.vaultAddedAlone] : [])])}');
  });

  it("refusé : l'ancienne présentation (marge du bas de 24, titre en demi-gras, couleurs écrites dans le composant)", () => {
    expect(setting).not.toContain("marginBottom: space.lg");
    expect(setting).not.toContain('fontWeight: "600"');
    expect(setting).not.toMatch(/color\.(encre|acier|vert)/);
  });

  it("à leur place : dans le groupe de confidentialité, juste après « Proposer mon compte aux autres membres »", () => {
    const settings = source("app/(app)/settings.tsx");
    expect(settings.indexOf("<DiscoverableSetting />")).toBeLessThan(settings.indexOf("<FriendShelvesSetting />"));
    expect(settings.indexOf("<FriendShelvesSetting />")).toBeLessThan(settings.indexOf("<PieceSendsSetting />"));
    // Refusé : la phrase de la première version (« éteints au départ ») n'est plus vraie.
    expect(settings).not.toContain("éteints au départ");
  });
});

describe("la carte d'information : posée sur la page du profil, un bloc blanc dans Réglages", () => {
  // Nouveau look (version 6) : sur le profil, ni fond, ni filet, ni coins ; dans Réglages, l'écran lui donne le bloc commun.
  it("permis : dans Réglages, le bloc commun (surface, coins de 18, sans filet) ; les boutons communs partout", () => {
    const settings = source("app/(app)/settings.tsx");
    expect(settings).toContain('<FriendShelvesNotice ground="block" style={styles.notice} />');
    expect(styleOf(settings, "notice")).toContain('padding: space.md, borderRadius: radius.photo, borderCurve: "continuous", backgroundColor: color.surface }');
    // Le même bloc que les lignes (components/settings-rows.tsx).
    expect(styleOf(rows, "card")).toContain('backgroundColor: color.surface, borderRadius: radius.photo, borderCurve: "continuous"');
    // Sur un bloc, « Désactiver » prend un gris plus marqué, qui se voit aussi la nuit (`ground`).
    expect(notice).toMatch(/<Button\s+variant="secondary"\s+ground=\{ground\}\s+label=\{t\.friendShelves\.noticeOff\}/);
    expect(notice).toMatch(/<Button\s+label=\{t\.friendShelves\.noticeOk\}/);
  });

  it("refusé : un fond, un filet, des coins ou une marge à elle", () => {
    expect(styleOf(notice, "card")).toContain('width: "100%", maxWidth: 640, alignSelf: "center"');
    expect(styleOf(notice, "card")).not.toMatch(/border|backgroundColor|margin|padding/);
  });
});

describe("la barre flottante : l'espace du bas sur les onglets, rien sur les écrans de la pile", () => {
  it("permis : son propre profil (onglet) garde l'espace de la barre sous ses listes, la carte est dans l'en-tête", () => {
    const own = source("app/(app)/(tabs)/profile/index.tsx");
    expect(own).toContain("const tabBarSpace = useTabBarSpace();");
    expect(own).toContain("<FriendShelvesNotice style={styles.noticeWrap} />");
  });

  it("refusé : le profil d'un ami (écran de la pile, sans barre) ne prend pas l'espace de la barre", () => {
    expect(source("app/(app)/profil.tsx")).not.toContain("useTabBarSpace");
  });
});

describe("les onglets du profil d'un ami : une seule rangée, jamais un onglet seul sur une deuxième ligne", () => {
  const profil = source("app/(app)/profil.tsx");
  // Nouveau look (version 6) : les onglets du Profil sont devenus ceux de toute l'app (components/text-tabs.tsx).
  const tabs = source("components/text-tabs.tsx");

  it("permis : les onglets de son propre profil (croquis 34), sur toute la largeur de l'écran", () => {
    // Vague 6 (16 décembre 2026) : les deux profils ont les mêmes onglets.
    expect(source("components/profile-tabs.tsx")).toContain('export { TextTabs as ProfileTabs } from "@/components/text-tabs";');
    expect(source("app/(app)/(tabs)/profile/index.tsx")).toContain("<ProfileTabs");
    const row = profil.slice(profil.indexOf("<View style={styles.tabsRow}>"), profil.indexOf("</View>", profil.indexOf("<View style={styles.tabsRow}>")));
    expect(row).toContain("<ProfileTabs");
    expect(row).toContain('testID="onglets-ami"');
    expect(row).toContain("label={t.friendShelves.tabsLabel}");
    expect(styleOf(profil, "tabsRow")).toContain('alignSelf: "stretch"');
    expect(styleOf(profil, "tabsRow")).toContain("marginHorizontal: -space.page");
    // Le premier mot reste sur la marge de l'écran (16).
    expect(tabs).toContain("gutter = space.page,");
    expect(space.page).toBe(16);
  });

  it("permis : la rangée défile sur le côté seulement quand elle ne tient pas (320 points, grand texte)", () => {
    // Nouveau look (version 6) : des mots serrés à gauche, chacun à sa largeur, sur une seule ligne. Sur un iPhone étroit,
    // l'écart passe d'abord de 24 à 20 puis 16 ; la rangée ne défile qu'ensuite.
    expect(tabs).toContain("const HALF_GAP = { tabs: space.cell, titles: 10 } as const;");
    expect(tabs).toContain("const TIGHTER_HALF_GAPS = [10, space.sm] as const;");
    expect(tabs).toContain("const fitting = [HALF_GAP.tabs, ...TIGHTER_HALF_GAPS].find((one) => words + 2 * one * (options.length - 1) <= room);");
    // Chaque mot est mesuré, et remesuré dès que sa largeur change (texte agrandi, autre libellé).
    expect(tabs).toContain("setWidths((known) => (known[option.value] === width ? known : { ...known, [option.value]: width }));");
    const scroller = tabs.slice(tabs.indexOf("<ScrollView"), tabs.indexOf("</ScrollView>"));
    expect(scroller).toMatch(/\n\s+horizontal\n/);
    // Elle tient : rien ne bouge sous le doigt.
    expect(scroller).toContain("alwaysBounceHorizontal={false}");
    // Jamais un mot coupé : une ligne chacun, et il ne grandit que tant qu'il tient sur l'écran.
    expect(scroller.match(/<Text /g)).toHaveLength(4);
    expect(scroller.match(/numberOfLines=\{1\} maxFontSizeMultiplier=\{labelCap\}/g)).toHaveLength(4);
    expect(tabs).toContain("wordSafeMaxScale(asOneWord(option.label), font.secondary, windowWidth - 2 * space.page)");
    // L'onglet ouvert reste à l'écran, et sous son trait.
    expect(tabs).toContain("scroller.current?.scrollTo({ x: scrollTarget, animated: scrollPlaced.current && !reduceMotion });");
  });

  it("refusé : le retour à la ligne, qui laissait « Vault » seul comme un titre ; les pastilles d'avant", () => {
    expect(styleOf(tabs, "row")).toContain("minHeight: size.touchTarget");
    expect(tabs).not.toContain("flexWrap");
    expect(styleOf(profil, "tabsRow")).not.toContain("flexWrap");
    expect(profil).not.toContain("<SegmentedChoice");
    expect(profil).not.toContain('<View style={styles.tabs}');
  });
});
