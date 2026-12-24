import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { Children, createElement, type ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import {
  PRICE_SORT_ANCHOR_FROM,
  RESULT_ROWS,
  returnToTopOnViewChange,
  sectionArrivedAbove,
  sectionScrollTarget,
  shouldRevealHero,
} from "../src/lib/result-scroll";
import { BADGE_CLEARANCE, marksPullUp } from "../src/lib/price-row";

// Retours du build 4 (29 novembre 2026, captures 14 et 02) — lot « résultats » :
// la rangée « Pertinence / Avec prix / En stock » reste collée en haut,
// toucher l'heure remonte, et « Ce n'est pas la bonne pièce ? » ne chevauche
// plus les mentions. Le bouton « ↑ » de ce lot a été remplacé par la barre du
// bas, dont la loupe remonte (lot 2b : tests/resultats-barre-du-bas.test.ts).
const read = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");
const screen = read("src/app/(app)/spot/result.tsx");
const bar = read("src/components/result-sort-bar.tsx");
const link = read("src/components/spot-corrections.tsx");
const hook = read("src/lib/use-hero-reveal.ts");
const styleOf = (source: string, name: string) => source.match(new RegExp(`\\n  ${name}: \\{([^}]*)\\}`))?.[1] ?? "";

/** Les enfants directs de la page des résultats, du premier à la grande carte. */
const pageTop = (() => {
  const open = screen.indexOf("<ScrollView\n        ref={scrollRef}");
  const start = screen.indexOf("\n      >\n", open) + "\n      >\n".length;
  return screen.slice(start, screen.indexOf("{layout.emptyWithFilter", start));
})();
const withoutComments = pageTop.replace(/\{\/\*[\s\S]*?\*\/\}/g, "");

describe("la rangée de pastilles reste collée en haut ; la ligne grise défile", () => {
  it("permis : une seule rangée collée, désignée par un indice fixe — les pastilles, jamais la ligne grise", () => {
    expect(screen.match(/stickyHeaderIndices=/g)).toHaveLength(1);
    expect(screen).toContain("stickyHeaderIndices={[RESULT_ROWS.sortChips]}");
    expect(RESULT_ROWS).toEqual({ top: 0, wordsLine: 1, sortChips: 2, infoLine: 3 });
    expect(RESULT_ROWS.sortChips).not.toBe(RESULT_ROWS.infoLine);
  });

  it("permis : les quatre premiers enfants sont toujours rendus, dans l'ordre (verdict présent ou non, « Triées selon vos mots » ou non)", () => {
    const order = [
      '<View collapsable={false} testID="verdict-place" style={styles.verdictPlace} />',
      '<View collapsable={false} testID="words-line">',
      "<ResultSortBar\n",
      // Croquis 29 (validé par le fondateur le 16 décembre 2026) : avec une grande carte, la ligne grise passe sous son
      // prix et laisse ici sa place vide ; les deux branches posent un enfant (jamais `null`).
      '{showBigCard ? <View collapsable={false} testID="info-line-top" /> : <ResultInfoLine summary={summaryText} verdict={verdictNode} shopsAwaited={shopsAwaited} />}',
    ];
    let from = -1;
    for (const marker of order) {
      const at = withoutComments.indexOf(marker);
      expect(at, marker).toBeGreaterThan(from);
      from = at;
    }
    // Refusé : un enfant facultatif (`{x ? … : null}`) avant la ligne grise : il décalerait l'indice sur l'iPhone seulement.
    const beforeInfo = withoutComments.slice(0, withoutComments.indexOf('{showBigCard ? <View collapsable={false} testID="info-line-top" />'));
    const directChildren = beforeInfo.replace(/<View collapsable=\{false\} testID="words-line">[\s\S]*?<\/View>/, "");
    expect(directChildren).not.toMatch(/\? <|&& </);
    // La ligne « Triées selon vos mots » reste facultative, mais DANS sa boîte toujours posée.
    expect(screen).toContain('<View collapsable={false} testID="words-line">\n          {wordsLine ? <Text style={styles.count}>{wordsLine}</Text> : null}\n        </View>');
  });

  it("l'iPhone (toArray) et le site (map) désignent la même rangée ; refusé : l'ancienne ligne facultative, qui les faisait diverger", () => {
    const row = (id: string) => createElement("i", { key: id, id });
    const indexIn = (children: ReactNode[], id: string) => ({
      iphone: Children.toArray(children).findIndex((child) => (child as { props: { id: string } }).props.id === id),
      site: (Children.map(children, (child, i) => ((child as { props: { id: string } } | null)?.props.id === id ? i : -1)) ?? []).find((i) => i >= 0) ?? -1,
    });
    // Aujourd'hui : la boîte des mots est toujours là (vide ou non).
    const now = indexIn([row("place"), row("words"), row("chips"), row("info")], "chips");
    expect(now).toEqual({ iphone: RESULT_ROWS.sortChips, site: RESULT_ROWS.sortChips });
    // Refusé : la ligne des mots absente rendue `null` : deux indices différents.
    const before = indexIn([row("place"), null, row("chips"), row("info")], "chips");
    expect(before.iphone).not.toBe(before.site);
  });

  it("refusé : la ligne grise dans la rangée collée ; permis : deux éléments, la ligne grise à part, jamais aplatie", () => {
    const sortBar = bar.slice(bar.indexOf("export function ResultSortBar("), bar.indexOf("export function ResultInfoLine("));
    expect(sortBar).not.toContain('testID="info-line"');
    expect(sortBar).not.toContain("price-summary");
    expect(bar).toContain('<View style={styles.infoLine} collapsable={false} accessibilityLiveRegion="polite" testID="info-line">');
  });

  // Les mesures du lot « finitions de l'œil » restent vraies en haut de page ; avec la barre du bas (lot 2b), elles
  // prouvent « Voir chez … » au-dessus de la barre à 390 × 844 (tests/resultats-barre-du-bas.test.ts).
  it("aucune hauteur ajoutée en haut de page (mesures du lot « finitions de l'œil ») : la marge de 4 points est passée sous la ligne grise", () => {
    expect(styleOf(bar, "bar")).not.toMatch(/margin(Top|Bottom|Vertical)|padding(Top|Bottom|Vertical)|border|shadow|elevation|height/i);
    expect(styleOf(bar, "infoLine")).toBe(" marginBottom: space.xs ");
    expect(styleOf(screen, "content")).not.toContain("paddingTop");
    // La boîte des mots n'a aucun style : vide, elle ne prend aucun point.
    expect(screen).not.toMatch(/testID="words-line" style=/);
  });

  it("sous la rangée collée, le fond de l'écran jusqu'aux bords (rien ne se voit à travers), sans trait ni ombre", () => {
    expect(styleOf(bar, "bar")).toContain("backgroundColor: color.porcelaine");
    // Nouveau look (version 6) : la marge de la page a son jeton (`space.page`, 16 points comme avant), le même des deux côtés.
    expect(styleOf(bar, "bar")).toContain("marginHorizontal: -space.page");
    expect(styleOf(bar, "filters")).toContain("paddingHorizontal: space.page");
    expect(styleOf(screen, "content")).toContain("paddingHorizontal: space.page");
    // Croquis 47 (16 décembre 2026) : « À propos ⓘ » au bout de la rangée, hors de la partie qui défile. Point 59 (recette
    // du build 12) : aux tailles d'accessibilité seulement, dans la partie qui défile, au bout (posé à droite, une pastille
    // coupée s'y collait) ; la taille normale ne change pas.
    expect(bar).toContain('<View style={[styles.bar, trailing && !aboutScrolls ? styles.barWithTrailing : null]} onLayout={onLayout} testID="result-sort-bar">');
    expect(styleOf(bar, "barWithTrailing")).not.toMatch(/margin(Top|Bottom|Vertical)|padding(Top|Bottom|Vertical)|border|shadow|elevation|height/i);
    const scroller = bar.slice(bar.indexOf("<ScrollView horizontal"), bar.indexOf("</ScrollView>"));
    expect(scroller).toContain("{trailing && aboutScrolls ? <View style={styles.trailingInRow}>{trailing}</View> : null}");
    expect(scroller).not.toContain("styles.trailing}");
    expect(bar.slice(bar.indexOf("</ScrollView>"))).toContain("{trailing && !aboutScrolls ? <View style={styles.trailing}>{trailing}</View> : null}");
    for (const name of ["trailing", "trailingInRow"]) {
      expect(styleOf(bar, name)).not.toMatch(/margin(Top|Bottom|Vertical)|padding(Top|Bottom|Vertical)|border|shadow|elevation|height/i);
    }
    expect(screen).toContain("onLayout={heroReveal.onStickyLayout}");
  });

  it("chargement et panne : aucune rangée collée (elles n'ont pas de page qui défile avec les pastilles)", () => {
    const loading = screen.slice(screen.indexOf('if (state.kind === "loading") {'), screen.indexOf('if (state.kind === "error" || state.kind === "missing") {'));
    const failure = screen.slice(screen.indexOf("function FailureView({"), screen.indexOf("const NAV_TITLE_INSET"));
    for (const part of [loading, failure]) {
      expect(part).not.toContain("stickyHeaderIndices");
      expect(part).not.toContain("<ResultSortBar");
    }
  });
});

describe("tri par prix : la ligne regardée reste à sa place, repère cherché dès le haut de la liste", () => {
  it("refusé : partir de la ligne grise ou plus bas (le verdict glisserait sous la rangée collée) ; permis : 0, « verdict-place »", () => {
    expect(PRICE_SORT_ANCHOR_FROM).not.toBe(RESULT_ROWS.infoLine);
    expect(PRICE_SORT_ANCHOR_FROM).toBeLessThan(RESULT_ROWS.wordsLine);
    expect(PRICE_SORT_ANCHOR_FROM).toBe(RESULT_ROWS.top);
    expect(PRICE_SORT_ANCHOR_FROM).toBe(0);
    expect(screen).toContain('maintainVisibleContentPosition={priceSort && Platform.OS !== "web" ? { minIndexForVisible: PRICE_SORT_ANCHOR_FROM } : undefined}');
  });

  it("la rangée collée garde son zIndex 10 chez React Native : rangée après les lignes, jamais le repère tant qu'une ligne est visible", () => {
    const sticky = readFileSync(createRequire(join(__dirname, "..", "package.json")).resolve("react-native/Libraries/Components/ScrollView/ScrollViewStickyHeader.js"), "utf8");
    expect(sticky).toMatch(/zIndex: 10/);
  });
});

describe("changer un réglage quand la rangée est collée : retour en douceur au début de la liste", () => {
  it("refusé en haut de page (rien ne bouge) ; permis une fois descendu", () => {
    expect(returnToTopOnViewChange({ scrollY: 0, height: 700 })).toBe(false);
    expect(returnToTopOnViewChange({ scrollY: 1800, height: 700 })).toBe(true);
  });

  it("chaque tri ou filtre passe par changeView, qui y remonte, d'un coup avec « Réduire les animations »", () => {
    const change = screen.slice(screen.indexOf("function changeView("), screen.indexOf("function onWordsLayout("));
    expect(change).toContain("heroReveal.afterViewChange();");
    expect(hook).toContain("const scrollToTop = () => scrollRef.current?.scrollTo({ y: 0, animated: !reduceMotion });");
    expect(hook).toContain("if (returnToTopOnViewChange(viewport.current)) scrollToTop();");
  });
});

describe("sections amenées en haut : posées sous la rangée collée", () => {
  it("refusé : le titre de la section sous les pastilles ; permis : sa place moins la hauteur de la rangée, jamais sous 0", () => {
    expect(sectionScrollTarget(1450, 44)).toBe(1406);
    expect(sectionScrollTarget(20, 44)).toBe(0);
    expect(sectionScrollTarget(1450)).toBe(1450);
    expect(hook).toContain("sectionScrollTarget(y, covered.current)");
    expect(hook).not.toContain("Math.max(0, y)");
  });

  it("une section cachée sous la rangée collée compte comme « au-dessus » de ce que l'on voit", () => {
    expect(sectionArrivedAbove({ scrollY: 1420, height: 700 }, 1450, 44)).toBe(true);
    expect(sectionArrivedAbove({ scrollY: 1420, height: 700 }, 1480, 44)).toBe(false);
  });

  it("la grande image à moitié sous la rangée collée n'est pas « assez visible »", () => {
    const hero = { top: 110, height: 358 };
    // Sans la rangée : 180 points sur 358 visibles, la page ne remonterait pas ; avec elle (44 de cachés) : il faut remonter.
    expect(shouldRevealHero({ scrollY: 288, height: 700 }, hero)).toBe(false);
    expect(shouldRevealHero({ scrollY: 288, height: 700 }, hero, 44)).toBe(true);
    // En haut de page, la grande image est sous la rangée : rien ne change.
    expect(shouldRevealHero({ scrollY: 0, height: 700 }, hero, 44)).toBe(false);
  });
});

describe("toucher l'heure remonte la page : la rangée horizontale refuse ce geste", () => {
  it("permis : les pastilles portent scrollsToTop={false} ; refusé : une autre liste horizontale de l'écran sans lui", () => {
    expect(bar).toContain('testID="sort-chips" scrollsToTop={false} showsVerticalScrollIndicator={false}>');
    const parts = [
      "src/app/(app)/spot/result.tsx",
      "src/components/result-sort-bar.tsx",
      "src/components/price-sorted-list.tsx",
      "src/components/result-complement.tsx",
      "src/components/no-price-section.tsx",
      "src/components/proposal-card.tsx",
      "src/components/piece-tile.tsx",
      "src/components/your-piece.tsx",
      "src/components/verdict-line.tsx",
    ];
    for (const path of parts) {
      const source = read(path);
      for (const match of source.matchAll(/<(ScrollView|FlatList)\b[^>]*\bhorizontal\b[^>]*>/g)) {
        expect(match[0], path).toContain("scrollsToTop={false}");
      }
    }
  });
});

// Retours du build 5 : le lien a quitté la ligne du prix pour la rangée de « Votre pièce » ; la cause du chevauchement
// (une marge négative d'un seul côté) disparaît avec lui. Ce qui reste vrai : jamais de marge négative, deux lignes au besoin.
describe("« Ce n'est pas la bonne pièce ? » ne chevauche plus les mentions (capture 02, correctif B1)", () => {
  it("refusé : une marge négative sur le lien, ou le lien dans la ligne du prix ; permis : une rangée calée au centre, sans passage à la ligne", () => {
    expect(styleOf(link, "link")).not.toMatch(/margin\w*: -/);
    expect(link).not.toContain("linkInline");
    expect(screen).not.toContain("styles.metaRow");
    const row = styleOf(screen, "contextRow");
    expect(row).not.toContain("flexWrap");
    expect(row).toContain('alignItems: "center"');
  });

  it("permis : à droite de « Une autre pièce de cette vidéo › », le lien rétrécit et passe sur deux lignes, calé à droite, jamais coupé", () => {
    expect(styleOf(link, "link")).toContain("flexShrink: 1");
    // Charte d'homogénéité (R21, 16 décembre 2026) : 18, par le jeton de la légende (lineHeight.caption).
    expect(styleOf(link, "linkLabel")).toContain("lineHeight: lineHeight.caption");
    expect(styleOf(link, "linkLabelTrailing")).toContain('textAlign: "right"');
    expect(styleOf(link, "linkTrailing")).toContain('alignItems: "flex-end"');
    const label = link.slice(link.indexOf("export function CorrectionsLink("), link.indexOf("/** `withoutPrice`"));
    expect(label).not.toContain("numberOfLines");
    // Croquis 29 (16 décembre 2026) : « Votre pièce » est posée sur la grande image, hors de la rangée ; les deux liens
    // de la rangée rétrécissent et passent à la ligne chacun dans sa moitié.
    expect(read("src/components/another-piece-link.tsx")).toContain('link: { minHeight: 44, alignItems: "flex-start", justifyContent: "center", flexShrink: 1 },');
    expect(read("src/components/your-piece.tsx")).toContain('zone: { position: "absolute"');
  });

  it("au grand texte, la rangée des mentions ne remonte que du vide libre au-dessus de son texte : jamais sur le prix", () => {
    expect(marksPullUp(1, false)).toBe(8);
    // Point 45 (retours du build 12 dans le simulateur, 17 décembre 2026) : avec « Le moins cher », la pastille garde
    // 4 points de vide sous le prix et sa boutique (même sur deux lignes) : 2 points de remontée au texte normal ; au très
    // grand texte, la rangée descend de 4 points (valeur négative).
    expect(BADGE_CLEARANCE).toBe(4);
    expect(marksPullUp(1, true)).toBe(2);
    expect(marksPullUp(2, false)).toBeLessThan(8);
    expect(marksPullUp(2.5, false)).toBe(0);
    expect(marksPullUp(3.1, true)).toBe(-4);
    expect(marksPullUp(Number.NaN, false)).toBe(8);
    expect(marksPullUp(Number.NaN, true)).toBe(2);
    // Refusé : un texte qui mord au-dessus de la zone (vide restant négatif) ; permis : vide restant ≥ 0 à toute taille,
    // et ≥ 4 points au-dessus de « Le moins cher ».
    for (const scale of [0.85, 1, 1.15, 1.3, 1.5, 1.75, 2, 2.35, 3.1]) {
      for (const badge of [false, true]) {
        const content = 14 * scale + (badge ? 5 : 0);
        // Au-delà de 32 points, la rangée grandit (minHeight) et son texte part de son haut : aucun vide, aucune remontée.
        expect(Math.max(0, (32 - content) / 2) - marksPullUp(scale, badge), `${scale} ${badge}`).toBeGreaterThanOrEqual(badge ? BADGE_CLEARANCE : 0);
        if (!badge) expect(marksPullUp(scale, badge)).toBeGreaterThanOrEqual(0);
      }
    }
    expect(screen).toContain("{ marginTop: -marksPullUp(fontScale, cheapestBadge || marksKept) }");
  });

  // Recette du build 12, lot 3 (point 57, 17 décembre 2026) : « Le moins cher » touchait encore le bas du nom de la
  // boutique. Le calcul ci-dessus suppose la pastille CENTRÉE dans sa zone de 32 points ; or une rangée qui passe à la
  // ligne (flexWrap) range ses lignes en haut (alignContent « flex-start » par défaut, iPhone et site) : seule, la
  // pastille y était collée en haut, 2 points au-dessus du bas du prix.
  it("« Le moins cher » seul est centré dans sa zone (alignContent) : au moins 4 points (space.xs) sous la boutique", () => {
    const marks = styleOf(screen, "marks");
    expect(marks).toContain('flexWrap: "wrap"');
    expect(marks).toContain('alignContent: "center"');
    // Refusé : la ligne de la rangée laissée en haut de sa zone.
    expect(marks).not.toContain('alignContent: "flex-start"');
    expect(read("src/lib/price-row.ts")).toContain("export const BADGE_CLEARANCE = space.xs;");
    // La pastille (texte de 12 points et 2 points de marge en haut et en bas, entre 18 et 19 points) centrée dans 32 :
    // le vide sous la boutique reste d'au moins 4 points au texte normal.
    for (const pill of [18, 18.3, 19]) expect((32 - pill) / 2 - marksPullUp(1, true), String(pill)).toBeGreaterThanOrEqual(BADGE_CLEARANCE);
  });

  it("« Plus disponible ? » reste visible, à sa place ; « Envoyer » est une case de la rangée (croquis 39)", () => {
    const links = screen.slice(screen.indexOf("<View style={styles.quietLinks}>"));
    expect(links.indexOf("<StockReportLink")).toBeGreaterThan(-1);
    expect(links.indexOf("<StockReportLink")).toBeLessThan(links.indexOf("</View>"));
    expect(screen.slice(screen.indexOf("<ActionRow labels={actionLabels}"), screen.indexOf("<PieceExtraActions"))).toContain('testID="envoyer-piece"');
  });
});
