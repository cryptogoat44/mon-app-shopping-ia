import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import { surtitre } from "../src/theme/surtitre";
import type { Piece, SpotResult } from "../src/api/types";
import { resultLayout, shownProposalCount, type ResultView } from "../src/lib/result-sort";

// Lot « fidélité aux maquettes » (lot 10, 26 novembre 2026) : les vrais écrans
// ressemblent aux maquettes « Écrin » approuvées par le fondateur (« tout ce
// que tu m'as montré me convient »), dans ses limites : « Envoyer à un ami » et
// « Plus disponible ? » jamais sous « Plus », aucun bouton pour une fonction
// absente, aucune phrase nécessaire retirée. Pas de rendu de composants ici
// (vitest.config.ts) : les fichiers sont lus. Un cas refusé et un cas permis par règle.
const SRC = join(__dirname, "..", "src");
const code = (path: string) => readFileSync(join(SRC, path), "utf8");

/** Un style nommé (`name: { … }`) d'un fichier, tel qu'écrit (styles plats, sur une ou plusieurs lignes). */
function styleOf(source: string, name: string): string {
  const start = source.search(new RegExp(`\\n\\s*${name}: \\{`));
  expect(start, name).toBeGreaterThan(-1);
  return source.slice(start, source.indexOf("}", start) + 1);
}

const HOME = "app/(app)/(tabs)/index.tsx";

describe("pièces communes", () => {
  it("surtitre : 11 pt en capitales, défini une fois ; refusé : un surtitre écrit en dur ailleurs", () => {
    expect(surtitre.fontSize).toBe(11);
    expect(surtitre.textTransform).toBe("uppercase");
    expect(surtitre.lineHeight).toBe(14);
    const ecrans = [HOME, "app/(app)/spot/result.tsx", "app/(app)/envie.tsx", "app/(app)/settings.tsx", "components/result-sort-bar.tsx"];
    for (const path of ecrans) expect(code(path), path).not.toContain('textTransform: "uppercase"');
  });

  it("icônes : chevron vers la gauche, lien externe, sac coché ; refusé : l'icône de réglages du Résultat (décision 12)", () => {
    const icons = code("components/icons.tsx");
    expect(icons).toContain('direction: "up" | "down" | "left"');
    expect(icons).toContain("M14.5 6l-6 6 6 6");
    expect(icons).toContain("export function ExternalLinkIcon(");
    expect(icons).toContain("export function BagCheckIcon(");
    expect(icons).not.toContain("SlidersIcon");
  });

  // Charte d'homogénéité (R11, 16 décembre 2026) : la barre commune des écrans du Spotter (components/spot-flow-header.tsx),
  // faite du retour commun des écrans poussés (« ‹ » de 44 pt, nommé « Retour ») et de « Fermer » ; plus de copie par écran.
  it.each(["app/(app)/spot/lancer.tsx", "app/(app)/spot/lecteur.tsx", "app/(app)/spot/ciblage.tsx", "app/(app)/spot/video.tsx"])(
    "barre du haut de %s : la barre commune du Spotter ; refusé : une barre faite à la main",
    (path) => {
      const screen = code(path);
      expect(screen).toContain("<SpotFlowHeader onBack=");
      expect(screen).not.toMatch(/\n  nav: \{|\n  navSide: \{/);
      expect(screen).not.toContain("height: 47");
    }
  );
  it("la barre commune du Spotter : le retour des écrans poussés (44 pt, « Retour » pour VoiceOver), « Fermer » à 16 pt du bord", () => {
    const header = code("components/spot-flow-header.tsx");
    expect(header).toContain('<PushedHeader onBack={onBack} align="leading" right={close} backTestID={backTestID} />');
    expect(styleOf(header, "close")).toContain("minHeight: size.touchTarget, minWidth: size.touchTarget, paddingHorizontal: space.sm");
    expect(styleOf(header, "closeLabel")).toContain("fontSize: font.button");
    expect(code("components/screen-header.tsx")).toContain("accessibilityLabel={backLabel ?? t.common.back}");
  });
});

describe("Spotter (maquettes 1-accueil)", () => {
  const home = code(HOME);
  const entry = code("components/link-entry.tsx");
  const tiles = code("components/spot-entry.tsx");
  const recent = code("components/recent-searches.tsx");

  it("gouttière de 16 pt ; refusé : 24 ; la largeur maximale du site ne change pas", () => {
    expect(styleOf(home, "content")).toContain("paddingHorizontal: space.md");
    expect(styleOf(home, "content")).not.toContain("paddingHorizontal: space.lg");
    // Charte d'homogénéité (R19) : la largeur du contenu par son jeton (size.contentMaxWidth, 480).
    expect(styleOf(home, "content")).toContain("maxWidth: size.contentMaxWidth");
  });

  it("champ du lien : un bloc plein ; refusé : le trait du bas, le texte d'attente supprimé, « Coller » souligné ou de moins de 44 pt", () => {
    expect(entry).not.toContain("t.spotter.linkPlaceholder");
    expect(styleOf(entry, "field")).not.toContain("borderBottomWidth");
    // Charte d'homogénéité (R8, 16 décembre 2026) : l'aspect du champ commun : 52 pt, coins de 12, filet fin dans les
    // deux thèmes, le bord à l'encre au toucher.
    expect(styleOf(entry, "field")).toContain("minHeight: size.field");
    expect(styleOf(entry, "field")).toContain("borderRadius: radius.field");
    expect(styleOf(entry, "field")).toContain("backgroundColor: color.surface");
    expect(styleOf(entry, "field")).toContain("borderWidth: StyleSheet.hairlineWidth");
    expect(styleOf(entry, "fieldFocused")).toContain("borderColor: color.encre");
    expect(styleOf(entry, "field")).not.toMatch(/\bheight: /);
    expect(styleOf(entry, "pasteLabel")).not.toContain("lienSouligne");
    expect(styleOf(entry, "pasteLabel")).toContain("color: color.encre");
    expect(styleOf(entry, "pasteButton")).toContain("minHeight: 44");
    expect(styleOf(entry, "pasteButton")).not.toContain("minHeight: 40");
    // Safari sur iPhone zoome la page sous 16 px : 16 sur le site.
    // Lot « finitions de l'œil » : la même taille (16 sur le site), nommée pour le calcul du texte d'attente court.
    expect(styleOf(entry, "input")).toContain("fontSize: INPUT_FONT_SIZE");
    expect(entry).toContain('const INPUT_FONT_SIZE = Platform.OS === "web" ? 16 : font.secondary;');
    expect(entry).toContain("const placeholder = placeholderFor(label, t.player.linkPlaceholderShort, inputWidth, INPUT_FONT_SIZE, fontScale, labelWidth);");
    // Recette du lot 3 (très grand texte) : quand même le court ne tient pas, le plus court, d'après la largeur mesurée du court.
    expect(entry).toContain("placeholder={placeholder === t.player.linkPlaceholderShort ? shortestPlaceholderFor(placeholder, t.player.linkPlaceholderShortest, inputWidth, INPUT_FONT_SIZE, fontScale, shortWidth) : placeholder}");
    // Plus grande taille du texte (retours du build 11, point 69) : mesuré au même plafond que le champ (fieldCap).
    expect(entry).toContain("<PlaceholderMeasure text={t.player.linkPlaceholderShort} style={styles.input} onWidth={setShortWidth} maxFontSizeMultiplier={fieldCap} />");
    // Recette du build 12 : le libellé mesuré tel qu'il s'affiche, dans le bloc du champ.
    expect(entry).toContain("<PlaceholderMeasure text={label} style={styles.input} onWidth={setLabelWidth} maxFontSizeMultiplier={fieldCap} />");
    expect(entry).toContain("accessibilityLabel={label}");
    expect(entry).toContain('{Platform.OS === "web" ? <Text style={styles.hint}>{t.player.linkHintWeb}</Text> : null}');
    expect(fr.spotter).not.toHaveProperty("linkPlaceholder");
    expect(en.spotter).not.toHaveProperty("linkPlaceholder");
  });

  it("tuiles pleines aux libellés courts ; refusé : une hauteur fixe", () => {
    expect(styleOf(tiles, "tile")).toContain("minHeight: 76");
    expect(styleOf(tiles, "tile")).not.toMatch(/\n\s*height: /);
    expect(styleOf(tiles, "tile")).toContain("backgroundColor: color.surface");
    expect(tiles).toContain("accessibilityLabel={accessibilityLabel}");
    expect([fr.spotter.tileVideo, fr.spotter.tilePhoto, fr.spotter.tileCamera]).toEqual(["Vidéo", "Photo", "Appareil photo"]);
    expect([en.spotter.tileVideo, en.spotter.tilePhoto, en.spotter.tileCamera]).toEqual(["Video", "Photo", "Camera"]);
    // Toujours lus par VoiceOver, et ailleurs (lecteur, aide).
    for (const catalog of [fr, en]) {
      expect(catalog.spotter.addVideo).toBeTruthy();
      expect(catalog.spotter.addPhoto).toBeTruthy();
      expect(catalog.cameraCapture.takePhoto).toBeTruthy();
    }
  });

  it.each([
    ["fr", fr],
    ["en", en],
  ] as const)("%s : le nom lu de chaque tuile contient son libellé visible (Commande vocale) ; refusé : « Prendre une photo » seul sur la tuile de l'appareil", (_l, catalog) => {
    const lower = (text: string) => text.toLowerCase();
    expect(lower(catalog.spotter.addVideo)).toContain(lower(catalog.spotter.tileVideo));
    expect(lower(catalog.spotter.otherVideo)).toContain(lower(catalog.spotter.tileVideo));
    expect(lower(catalog.spotter.addPhoto)).toContain(lower(catalog.spotter.tilePhoto));
    expect(tiles).toContain("accessibilityLabel={`${t.spotter.tileCamera}, ${t.cameraCapture.takePhoto}`}");
    expect(tiles).not.toContain("accessibilityLabel={t.cameraCapture.takePhoto}");
  });

  // Relecture du lot : le nom lu commence par le mot visible, sur les trois tuiles (comme « Plus, Signaler… »).
  it("le nom lu des tuiles Vidéo et Photo commence par leur libellé visible ; refusé : la phrase seule", () => {
    expect(tiles).toContain("accessibilityLabel={`${t.spotter.tileVideo}, ${videoLabel}`}");
    expect(tiles).toContain("accessibilityLabel={`${t.spotter.tilePhoto}, ${t.spotter.addPhoto}`}");
    expect(tiles).not.toContain("accessibilityLabel={videoLabel}");
    expect(tiles).not.toContain("accessibilityLabel={t.spotter.addPhoto}");
  });

  it("grand texte : le libellé d'une tuile n'est jamais coupé (refusé : numberOfLines) ; la tuile grandit (minHeight, pas height)", () => {
    // Recette du build 12 (point 51) : au très grand texte, les tuiles s'empilent (styles.tileLabelStacked) ; le libellé
    // n'a toujours aucune limite de lignes.
    expect(tiles).toContain("<Text style={[styles.tileLabel, stacked ? styles.tileLabelStacked : null]}>{label}</Text>");
    expect(tiles).not.toMatch(/<Text style=\{\[?styles\.tileLabel[^>]*numberOfLines/);
    expect(styleOf(tiles, "tile")).toContain("minHeight: 76,");
    expect(styleOf(tiles, "tile")).not.toMatch(/\bheight:/);
  });

  it("les phrases qui nommaient les tuiles suivent leur nouveau nom ; refusé : l'ancien nom entre guillemets", () => {
    const anciens = ["« Ajouter une vidéo »", "« Ajouter une photo »", "« Prendre une photo »", "“Add a video”", "“Add a photo”", "“Take a photo”"];
    // Espaces insécables ramenés à des espaces : « » s'écrivent des deux façons dans les catalogues.
    const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, " ");
    for (const path of ["i18n/fr.ts", "i18n/en.ts"]) for (const ancien of anciens) expect(plain(code(path)), `${path} ${ancien}`).not.toContain(ancien);
    expect(home).toContain("t.cameraCapture.unavailable(t.spotter.tilePhoto)");
    expect(home).toContain("t.share.imageUnreadable(t.spotter.tilePhoto)");
    expect(code("components/how-it-works.tsx")).toContain("t.firstTry.howItWorks.steps(t.spotter.tilePhoto)");
    expect(plain(fr.firstTry.howItWorks.steps(fr.spotter.tilePhoto).join(" "))).toContain("« Photo »");
    expect(plain(fr.spotter.latestVideoAskNote)).toContain("« Vidéo »");
    expect(en.settings.latestVideoOff).toContain("“Video”");
  });

  it("tuile « Appareil photo » : iPhone seulement ; refusé : proposée sans condition (le site n'a pas l'appareil)", () => {
    expect(home).toContain('takePhoto: Platform.OS === "ios" ? () => void takePhoto() : undefined,');
    expect(home).not.toMatch(/takePhoto: \(\) => void takePhoto\(\)/);
  });

  it("phrase du quota : gardée, raccourcie, sous le champ de recherche ; refusé : retirée ou au-dessus du champ", () => {
    expect(fr.retrouverPieces.recentLead).toContain("Rouvrir");
    expect(en.retrouverPieces.recentLead).toContain("Reopening");
    // Retours du build 4 (point 3) : le champ et la phrase sont les deux premières lignes de la liste, dans cet ordre.
    const rows = home.slice(home.indexOf("renderItem={({ item: row })"), home.indexOf("stickyHeaderIndices="));
    expect(rows.indexOf("<HistorySearchField")).toBeGreaterThan(-1);
    expect(rows.indexOf("{t.retrouverPieces.recentLead}")).toBeGreaterThan(rows.indexOf("<HistorySearchField"));
    expect(code("lib/history-rows.ts")).toContain('fieldShown ? [{ kind: "field" }, { kind: "lead" }] : []');
  });

  it("« Récemment spottées » en Bodoni 23/34 ; refusé : le titre en police système 17", () => {
    expect(styleOf(home, "recentTitle")).toContain("fontFamily: serifFont");
    expect(styleOf(home, "recentTitle")).toContain("fontSize: font.title, lineHeight: serifLineHeight.title");
    expect(styleOf(home, "recentTitle")).not.toContain("font.body");
  });

  it("grille : 8 pt entre les colonnes, nom sur une ligne ; refusé : deux lignes réservées", () => {
    expect(recent).toContain("cellLeft: { paddingRight: 4 }");
    expect(recent).toContain("cellRight: { paddingLeft: 4 }");
    expect(styleOf(recent, "name")).not.toContain("minHeight");
    // Point 41 (retours du build 12, 17 décembre 2026) : la largeur maximale calculée de la case (lib/cell-width.ts).
    expect(recent).toContain("<Text style={[styles.name, { maxWidth: tileWidth }]} numberOfLines={1}>");
    expect(styleOf(recent, "searchBar")).toContain("backgroundColor: color.surface");
    expect(styleOf(recent, "searchBar")).not.toContain("radius.full");
  });
});

describe("Résultat, la grande carte (maquettes 4-resultat-grande-carte)", () => {
  const screen = code("app/(app)/spot/result.tsx");
  const bar = code("components/result-sort-bar.tsx");
  const verdict = code("components/verdict-line.tsx");
  const feedback = code("components/result-feedback-sheet.tsx");

  it("gouttière de 16 pt, échec compris ; refusé : 24", () => {
    for (const name of ["content", "failContent"]) {
      expect(styleOf(screen, name)).toContain("paddingHorizontal: space.md");
      // Charte d'homogénéité (R19) : la largeur du contenu par son jeton (size.contentMaxWidth, 480).
      expect(styleOf(screen, name)).toContain("maxWidth: size.contentMaxWidth");
    }
  });

  it("barre : « Fermer » 17/400 sans hitSlop, titre système 15/500 ; la case vide de droite reste (pas d'icône de réglages)", () => {
    // Analyse VoiceOver du 16 décembre 2026 (R20) : au moins 44 pt, jamais une hauteur fixe (le texte agrandi pousse la barre).
    expect(styleOf(screen, "nav")).toContain("minHeight: 44,");
    expect(styleOf(screen, "close")).toContain('fontSize: font.body, fontWeight: "400", color: color.encre');
    // Lot « finitions de l'œil » : la taille de « Fermer » (font.body), lignes de base alignées.
    expect(styleOf(screen, "navTitle")).toContain('fontSize: font.body, fontWeight: "500", color: color.encre');
    expect(styleOf(screen, "close")).toContain("fontSize: font.body");
    expect(styleOf(screen, "navTitle")).not.toContain("serifFont");
    const nav = screen.slice(screen.indexOf("const renderNav = "), screen.indexOf("const nav = renderNav("));
    expect(nav).not.toContain("hitSlop");
    expect(nav).toContain('accessibilityRole="header" accessibilityLabel={label}');
    // Retours du fondateur sur le build 11 (16 décembre 2026, points 19 et 20) : « ‹ » à gauche (l'étape d'avant, 44 pt,
    // « Retour » pour VoiceOver), « Fermer » à droite (tout le parcours), comme la barre des autres écrans du Spotter.
    expect(nav).toContain("onPress={() => backOneStep(router)}");
    expect(nav).toContain("accessibilityLabel={t.common.back}");
    expect(nav).toContain("<ChevronIcon direction=\"left\" size={NAV_BACK_ICON} tint={color.encre} />");
    expect(nav).toContain("onPress={() => closeSpotter(router)}");
    expect(nav.indexOf("backOneStep(router)")).toBeLessThan(nav.indexOf("navTitleZone"));
    expect(nav.indexOf("navTitleZone")).toBeLessThan(nav.indexOf("closeSpotter(router)"));
    expect(styleOf(screen, "navBack")).toContain("minHeight: 44, minWidth: 44");
    // Chargement et échec : « Résultats » ; jamais le nombre de la seule recherche visuelle.
    expect(screen).toContain("const nav = renderNav(t.result.title);");
    expect(screen).not.toContain("t.result.count(result.pieces.length");
  });

  // Relecture du lot : au grand texte, le titre posé par-dessus prenait les touchers de « Fermer ».
  it("barre : le titre ne prend aucun toucher et s'écarte de « Fermer » mesuré (permis : 76 au moins)", () => {
    const nav = screen.slice(screen.indexOf("const renderNav = "), screen.indexOf("const nav = renderNav("));
    expect(nav).toContain('<View style={[styles.navTitleZone, { left: titleLeft, right: titleInset }]} pointerEvents="none">');
    // Retours du fondateur sur le build 11 (point 36, simulateur) : le titre est EXACTEMENT centré (le même écart des deux
    // côtés) tant qu'il y tient, mesuré ; seulement s'il n'y tient plus (grand texte), il prend la place libre jusqu'au
    // « ‹ », jamais sous « Fermer ». Refusé : le décentrer dès que « Fermer » dépasse 76 pt (le cas du texte normal).
    expect(screen).toContain("const titleFitsCentred = titleWidth === null || windowWidth - 2 * titleInset >= titleWidth;");
    expect(screen).toContain("const titleLeft = titleFitsCentred ? titleInset : NAV_BACK_ZONE;");
    expect(screen).not.toContain("const titleLeft = titleInset > NAV_TITLE_INSET ? NAV_BACK_ZONE : titleInset;");
    expect(nav).toContain("onLayout={(event) => setTitleWidth(Math.ceil(event.nativeEvent.layout.width))}");
    expect(styleOf(screen, "navTitleMeasure")).toContain('position: "absolute"');
    expect(styleOf(screen, "navTitleMeasure")).toContain("opacity: 0");
    expect(screen).toContain("onLayout={(event) => setCloseWidth(event.nativeEvent.layout.width + space.sm)}");
    expect(screen).toContain("const titleInset = Math.max(NAV_TITLE_INSET, closeWidth + 8);");
    expect(screen).toContain("const NAV_TITLE_INSET = 76;");
  });

  it("refusé : un titre de barre en position absolue qui peut recevoir les touchers", () => {
    expect(styleOf(screen, "navTitle")).not.toContain("position: \"absolute\"");
    expect(screen).not.toMatch(/<Text style=\{styles\.navTitle\}[^>]*>\s*\{title\}\s*<\/Text>\s*<View style=\{styles\.navSide\} \/>/);
  });

  it("grande image carrée, plafonnée en hauteur (croquis 29) ; refusé : carrée ailleurs (fiche d'une envie, Vault, look restent en 4:5)", () => {
    // Croquis 29 « Résultats : le prix tout de suite » (validé par le fondateur le 16 décembre 2026) : la forme vient de
    // lib/result-hero.ts (carrée quand l'écran est assez haut, sinon plus large que haute).
    expect(screen).toMatch(/<PieceTile\s+variant="hero"\s+enlargeable\s+aspectRatio=\{heroRatio\}/);
    expect(screen).toContain("const heroRatio = heroAspectRatio(Math.min(windowWidth, size.contentMaxWidth) - 2 * space.md, windowHeight, fontScale);");
    // Build 7 : la place de la grande image pendant le chargement est celle du squelette des résultats (carrée par
    // défaut, la même forme plafonnée au rendu).
    const skeleton = code("components/results-skeleton.tsx");
    expect(styleOf(skeleton, "hero")).toContain("aspectRatio: 1,");
    expect(skeleton).toContain("const heroRatio = heroAspectRatio(Math.min(windowWidth, size.contentMaxWidth) - 2 * space.md, windowHeight, fontScale);");
    expect(skeleton).toContain("style={[styles.hero, { aspectRatio: heroRatio }, { opacity: breath }]}");
    expect(screen).toContain("<ResultsSkeleton shapesOnly />");
    for (const path of ["components/product-frame.tsx", "app/(app)/envie.tsx", "app/(app)/vault-item/[id].tsx", "app/look.tsx"]) {
      expect(code(path), path).not.toContain("aspectRatio={1}");
    }
    // Le défaut de la tuile reste 4:5 ; la forme donnée ne s'applique que si elle est donnée.
    const tile = code("components/piece-tile.tsx");
    expect(tile).toContain("aspectRatio: 4 / 5");
    expect(tile).toContain("aspectRatio !== undefined ? { aspectRatio } : null");
  });

  it("verdict : la même phrase sans encadré, 13 pt acier ; refusé : fond, filet, demi-gras ; sa boîte reste la première de la liste", () => {
    expect(styleOf(verdict, "box")).not.toContain("backgroundColor");
    expect(styleOf(verdict, "box")).not.toContain("borderWidth");
    expect(styleOf(verdict, "sentence")).toContain("fontSize: font.caption");
    expect(verdict).not.toContain("affirmed");
    // Croquis 47 « Une seule explication » (validé par le fondateur le 16 décembre 2026) : la phrase seule, sans « ⓘ » ni
    // feuille à elle ; UN « À propos ⓘ », son « ⓘ » lié au mot par une espace insécable (jamais seul sur une ligne).
    expect(verdict).toContain("<Text style={styles.sentence}>{sentence}</Text>");
    expect(verdict).not.toMatch(/<Text style=\{styles\.more\}>|VerdictSheet|<Sheet/);
    expect(code("components/about-results.tsx")).toContain('{t.result.about.link}\n          {"\\u00A0"}ⓘ');
    const list = screen.slice(screen.indexOf("<ScrollView\n        ref={scrollRef}"));
    expect(list.indexOf('testID="verdict-place"')).toBeGreaterThan(-1);
    expect(list.indexOf('testID="verdict-place"')).toBeLessThan(list.indexOf("<ResultSortBar"));
  });

  it("tri : une pastille qui ouvre la feuille des trois tris ; filtres aux libellés courts contenus dans leur nom lu", () => {
    expect(bar).toContain('testID="sort-menu"');
    expect(bar).toContain('accessibilityRole="button"');
    expect(bar).toContain("t.result.sortMenuLabel(");
    // Charte d'homogénéité (R1, 16 décembre 2026) : la feuille commune, plus une Modal faite à la main.
    expect(bar).toContain("<Sheet ref={sheet} visible={open} onClose={close} title={t.result.sortLabel}");
    expect(styleOf(bar, "chipZone")).toContain("minHeight: size.touchTarget");
    expect(bar).not.toContain("hitSlop");
    expect(bar).toContain("accessibilityLabel={t.result.withPriceOnly}");
    expect(bar).toContain("accessibilityLabel={t.result.inStockOnly}");
    // Refusé : le libellé court comme nom lu (« seulement » se perdrait pour VoiceOver).
    expect(bar).not.toContain("accessibilityLabel={t.result.withPriceShort}");
    expect(bar).not.toContain("accessibilityLabel={t.result.inStockShort}");
    for (const catalog of [fr, en]) {
      expect(catalog.result.withPriceOnly.toLowerCase()).toContain(catalog.result.withPriceShort.toLowerCase());
      expect(catalog.result.inStockOnly.toLowerCase()).toContain(catalog.result.inStockShort.toLowerCase());
    }
    expect(fr.result.withPriceShort).not.toBe("Avec un prix");
    expect(fr.result.sortMenuLabel("Pertinence")).toBe("Trier les résultats : Pertinence");
    expect(en.result.sortMenuLabel("Relevance")).toBe("Sort results: Relevance");
  });

  it("surtitre de la grande carte : le style commun ; refusé : un demi-gras 13 écrit à la main", () => {
    expect(styleOf(screen, "rankLabel")).toContain("...surtitre, color: color.acier");
    expect(styleOf(screen, "rankLabel")).not.toContain('fontWeight: "600"');
  });

  it("« Ce n'est pas la bonne pièce ? » en haut, dans la rangée des liens (retours du build 5) ; plus sur la ligne du prix ; toutes les mentions gardées", () => {
    const row = screen.slice(screen.indexOf("<View style={styles.contextRow}>"), screen.indexOf("<WordsOutcome"));
    // Croquis 29 (16 décembre 2026) : « Votre pièce » est une pastille posée sur la grande image, plus dans cette rangée.
    expect(row).not.toContain("YourPiece");
    expect(screen).toContain("{yourPiece && zoomState === \"idle\" ? <YourPieceChip image={yourPiece} action={yourPieceAction} /> : null}");
    // Retours du build 7 : à droite de « Une autre pièce de cette vidéo › » quand il est là.
    expect(row).toContain("<CorrectionsLink trailing={Boolean(videoLink)}");
    expect(styleOf(screen, "contextRow")).toContain('flexDirection: "row", alignItems: "center", justifyContent: "space-between"');
    expect(styleOf(screen, "contextRow")).toContain("minHeight: 44");
    // Refusé : un lien entre le titre et le bouton de la grande carte.
    const block = screen.slice(screen.indexOf("<Text style={styles.rankLabel}"), screen.indexOf("<Pressable style={styles.primary} onPress={handleOpenMerchant}"));
    expect(block).not.toContain("CorrectionsLink");
    expect(screen).not.toContain("styles.metaRow");
    for (const mention of ["<CheapestBadge inline />", "<ForeignShopNote piece={piece} />", "<OfferMarkNote piece={piece} maxWidth={pageWidth} />", "<StockNote piece={piece} maxWidth={pageWidth} />", "<AffiliateMention"]) {
      expect(screen, mention).toContain(mention);
    }
    expect(styleOf(code("components/stock-note.tsx"), "inStock")).not.toContain('fontWeight: "600"');
  });

  it("« Garder · Envoyer · Plus » (croquis 39) : « Plus » porte « Je l'ai achetée », « Partager » et le signalement ; « Plus disponible ? » reste un lien sous la rangée (limite du fondateur)", () => {
    // Charte d'homogénéité (R2, 16 décembre 2026) : « Plus » ouvre le menu commun (menu d'iOS, feuille commune ailleurs).
    // Croquis 39 « Un seul Envoyer » (validé par le fondateur le 16 décembre 2026) : « Je l'ai achetée » et « Partager »
    // passent dans « Plus », avant le signalement (components/result-feedback-sheet.tsx) ; « Envoyer » ouvre la feuille
    // commune, qui remplace le lien « Envoyer à un ami ».
    const actions = screen.slice(screen.indexOf("<ActionRow labels={actionLabels}"), screen.indexOf("<PieceExtraActions"));
    expect(actions).toContain("actions={moreActions(piece, true)}");
    expect(actions).toContain("onPress={handleSend}");
    expect(actions).not.toContain("StockReportLink");
    const more = screen.slice(screen.indexOf("function moreActions("), screen.indexOf("function handleSend("));
    // Retours du fondateur sur le build 11 (16 décembre 2026, point 5) : plus de sous-menu des catégories posé par-dessus
    // « Plus » : le menu se referme, puis la feuille commune « Dans quelle catégorie ? » (components/category-sheet.tsx).
    // Point 46 (retours du build 12 dans le simulateur, 17 décembre 2026) : le sac d'iOS, comme les autres lignes du menu.
    expect(more).toContain('{ key: "bought", label: t.result.markAsBought, systemImage: "bag", onPress: () => openCategories(target, hold) }');
    expect(more).not.toContain("submenu");
    expect(more).toContain('key: "share",');
    expect(more).toContain("if (target.real) actions.push(...reportActions(target));");
    expect(more.indexOf('key: "bought"')).toBeLessThan(more.indexOf('key: "share"'));
    expect(screen).not.toContain("SendToFriendLink");
    const links = screen.slice(screen.indexOf("<View style={styles.quietLinks}>"));
    expect(links.indexOf("<StockReportLink")).toBeGreaterThan(-1);
    expect(screen.indexOf("<View style={styles.quietLinks}>")).toBeGreaterThan(screen.indexOf("<ActionRow labels={actionLabels}"));
    expect(screen).toContain("menuLabel={t.common.moreOptions}");
    expect(feedback).toContain("label: t.result.reportMenuLabel,");
    expect(feedback).not.toContain("SendToFriendLink");
    expect([fr.result.moreShort, en.result.moreShort]).toEqual(["Plus", "More"]);
  });

  it("rangée d'actions (build 11, croquis 10) : la rangée commune (components/action-row.tsx), pictogrammes nus à parts égales, cases de 44 points au moins qui grandissent ; permis : deux rangées en grand texte", () => {
    // Décision du fondateur du 14 décembre 2026 : ni cadre ni filets (comme la rangée sous une publication Instagram).
    // Charte d'homogénéité (16 décembre 2026) : la même rangée que la fiche d'une envie.
    const row = code("components/action-row.tsx");
    expect(screen).toContain("<ActionRow labels={actionLabels} style={styles.actions}>");
    expect(styleOf(screen, "actions")).not.toMatch(/border|overflow/);
    expect(screen).not.toContain("actionDivider");
    expect(styleOf(row, "cell")).toContain("flex: 1, minHeight: size.touchTarget");
    expect(styleOf(row, "inner")).toContain("minHeight: size.touchTarget");
    for (const cell of ["cell", "half", "inner"]) expect(styleOf(row, cell), cell).not.toMatch(/border|backgroundColor/);
    for (const cell of ["cell", "half", "inner"]) expect(styleOf(row, cell), cell).not.toMatch(/[{ ,]height: /);
    expect(row).toContain("const twoPerRow = cells > 1 && actionsInTwoRows(width, fontScale, labels, cells);");
    // Pictogrammes du croquis (26 points) : ceux de la rangée commune.
    // Croquis 39 : « Garder · Envoyer · Plus » (le signet, l'avion en papier, les trois points).
    expect(screen).toContain("<BookmarkIcon size={ACTION_ROW_ICON_SIZE} tint={tint} strokeWidth={1.5} filled={kept.has(piece.id)} />");
    expect(screen).toContain("<SendIcon size={ACTION_ROW_ICON_SIZE} tint={tint} strokeWidth={1.5} />");
    expect(screen).toContain("<MoreIcon size={ACTION_ROW_ICON_SIZE} tint={tint} />");
    // États gardés : signet plein et libellé d'état une fois gardée, case désactivée ; achetée : l'entrée grisée du menu
    // « Plus » ; « Plus » occupé pendant la création du lien d'un look.
    expect(screen).toContain("label={kept.has(piece.id) ? t.result.kept : t.result.keep}");
    expect(screen).toContain('{ key: "bought", label: t.result.bought, systemImage: "bag", disabled: true }');
    expect(screen).toContain("busy={lookBusy}");
    expect(row).not.toMatch(/style=\{styles\.label\} numberOfLines/);
  });

  it.each([
    ["components/stock-report-sheet.tsx", "linkLabel"],
    ["components/spot-corrections.tsx", "linkLabel"],
    ["components/proposal-card.tsx", "shopLinkLabel"],
  ])("lien %s (%s) : le style commun des liens (demi-gras, sans trait) ; refusé : un poids remis par-dessus ou un trait écrit à la main", (path, name) => {
    // Retours du build 11 (décision du fondateur, 16 décembre 2026 : plus aucun lien souligné) : la graisse 400 des
    // maquettes allait avec le trait ; sans trait, le demi-gras du style commun (theme/accent.ts) dit que c'est un lien.
    const style = styleOf(code(path), name);
    expect(style).toContain("...lienSouligne");
    expect(style).not.toContain("fontWeight");
    expect(style).not.toContain("textDecorationLine");
    expect(style).not.toContain("borderBottomWidth");
  });
});

describe("le nombre de la barre du Résultat (shownProposalCount)", () => {
  const piece = (id: string, price: number | null, extra: Partial<Piece> = {}): Piece => ({
    id,
    name: `Pièce ${id}`,
    reference: null,
    material: null,
    imageUrl: `https://boutique.test/${id}.jpg`,
    priceFrom: price,
    currency: price === null ? null : "EUR",
    merchantName: "Boutique",
    merchantUrl: `https://boutique.test/${id}`,
    affiliateUrl: `https://boutique.test/${id}`,
    real: true,
    ...extra,
  });
  // Recherche visuelle : la grande carte, trois autres avec prix, une sans prix ; deux boutiques.
  const result: Pick<SpotResult, "pieces" | "complement"> = {
    pieces: [piece("a", 50), piece("b", 60), piece("c", 70, { inStock: false }), piece("d", 80, { inStock: false }), piece("e", null)],
    complement: {
      shopping: [piece("s1", 40, { origin: "shopping" }), piece("s2", 45, { origin: "shopping" })],
      words: [],
      status: "shown",
      query: null,
      suggestText: false,
      textStatus: null,
    },
  };
  const layout = (view: ResultView, pickedInPriceList = false) => resultLayout(result, view, { selectedIndex: 0, pickedInPriceList });

  it("grande carte + 3 autres + 2 boutiques + 1 sans prix (repliée) = 7 ; la grande carte comptée une fois", () => {
    expect(shownProposalCount(layout({ sort: "relevance", withPriceOnly: false }))).toBe(7);
  });

  it("trié par prix (retours du build 5) : la première du tri en grand + la liste sans elle (7) ; une carte touchée : 1 + la liste sans elle", () => {
    const sorted = layout({ sort: "price_asc", withPriceOnly: false });
    expect(sorted.bigCard).not.toBeNull();
    expect(shownProposalCount(sorted)).toBe(1 + sorted.priceList!.length);
    expect(shownProposalCount(sorted)).toBe(7);
    const picked = layout({ sort: "price_asc", withPriceOnly: false }, true);
    expect(shownProposalCount(picked)).toBe(1 + picked.priceList!.length);
    expect(shownProposalCount(picked)).toBe(7);
  });

  it("« En stock » qui retire deux cartes : deux de moins ; « Avec prix » retire la sans prix", () => {
    expect(shownProposalCount(layout({ sort: "relevance", withPriceOnly: false, inStockOnly: true }))).toBe(5);
    expect(shownProposalCount(layout({ sort: "relevance", withPriceOnly: true }))).toBe(6);
  });
});

describe("Résultat, « Autres propositions » (maquette 5)", () => {
  const screen = code("app/(app)/spot/result.tsx");
  const card = code("components/proposal-card.tsx");

  it("titre en Bodoni 23/34 avec son nombre à droite ; refusé : le titre système 17", () => {
    expect(styleOf(screen, "sectionTitle")).toContain("fontFamily: serifFont");
    expect(styleOf(screen, "sectionTitle")).toContain("fontSize: font.title, lineHeight: serifLineHeight.title");
    expect(screen).toContain("accessibilityLabel={t.result.count(others.length, null)}");
    for (const path of ["components/result-complement.tsx", "components/no-price-section.tsx"]) expect(code(path), path).toContain("fontSize: font.title, lineHeight: serifLineHeight.title");
  });

  it("deux colonnes à 8 pt portés par chaque carte ; refusé : space-between et 48 % dans ces grilles", () => {
    expect(styleOf(screen, "grid")).not.toContain("space-between");
    expect(screen).toContain('column={i % 2 === 0 ? "left" : "right"}');
    expect(styleOf(card, "cardLeft")).toContain("paddingRight: 4");
    expect(styleOf(card, "cardRight")).toContain("paddingLeft: 4");
    expect(styleOf(card, "cardColumn")).toContain('width: "50%"');
    expect(card).not.toMatch(/cardColumn: \{[^}]*flexGrow/);
  });

  it("carte : nom 15/21 sur deux lignes réservées (minHeight, jamais height) ; « › » hors du soulignement", () => {
    // Charte d'homogénéité (R21, 16 décembre 2026) : la hauteur de ligne du jeton (21), deux lignes réservées.
    expect(styleOf(card, "cardName")).toContain("lineHeight: lineHeight.secondary");
    expect(styleOf(card, "cardName")).toContain("minHeight: 2 * lineHeight.secondary");
    expect(styleOf(card, "cardName")).not.toMatch(/[^n]height: /);
    // Lot « finitions de l'œil » : le libellé souligné sur une ligne (raccourci), le « › » dans son propre texte.
    expect(card).toContain("<Text style={styles.shopLinkLabel} numberOfLines={1} maxFontSizeMultiplier={linkCap}>\n            {label}\n          </Text>");
    expect(card).toContain("<Text style={styles.shopLinkChevron} maxFontSizeMultiplier={linkCap}>");
    expect(styleOf(card, "shopLinkChevron")).not.toContain("lienSouligne");
  });
});

describe("Fiche d'une envie (maquette 6)", () => {
  const envie = code("app/(app)/envie.tsx");

  // Charte d'homogénéité (R11, R7, 16 décembre 2026 ; décision du fondateur : « une application homogène, élégante… »)
  // remplace la barre de la maquette 6 : la barre commune des écrans poussés, et le partage dans la rangée d'actions.
  it("barre : la barre commune des écrans poussés (« ‹ » de 44 pt nommé « Retour aux Envies ») ; « Envoyer » dans la rangée d'actions, sur l'iPhone comme sur le site (croquis 39)", () => {
    expect(envie).toContain("<PushedHeader onBack={goBack} backLabel={t.wishlistItem.backLabel} scrolled={scrolled} />");
    expect(envie).not.toContain("styles.nav");
    // Croquis 39 « Un seul Envoyer » : la case « Envoyer » ouvre la feuille commune ; « Copier le lien » et « Partager
    // vers… » seulement avec un lien de boutique (components/send-sheet.tsx, useWishSendSheet).
    const row = envie.slice(envie.indexOf("<ActionRow"), envie.indexOf("<View style={styles.alerts}>"));
    expect(row).toContain("onPress={() => send.open(item)}");
    expect(envie).toContain("{send.sheet}");
    const sheet = code("components/send-sheet.tsx");
    expect(sheet).toContain("copyLink: shown.merchantUrl ? () => void copy(shown) : undefined,");
    expect(sheet).toContain("shareTo: shown.merchantUrl ? () => void share(shown) : undefined,");
    // Plus de menu « Partager » ni de boutons empilés (visibilité, « Publier sur mon profil », partages du site).
    for (const gone of ["wishShareActions", "/envoyer-envie", "/choisir-conversation", "<SegmentedChoice", "t.wishlistItem.shareOutside"]) expect(envie, gone).not.toContain(gone);
  });

  it("gouttière de 16 pt, photo en 4:5 (jamais carrée) ; refusé : 24", () => {
    expect(styleOf(envie, "content")).toContain("paddingHorizontal: space.md");
    expect(styleOf(envie, "content")).not.toContain("padding: space.lg");
    expect(envie).not.toContain("aspectRatio={1}");
  });

  it("ligne du prix : boutique et prix à gauche, dernier prix vu et stock à droite ; refusé : la marge négative d'avant", () => {
    const row = envie.slice(envie.indexOf("<View style={styles.priceRow}>\n"), envie.indexOf("})()}"));
    expect(row).toContain('testID="dernier-prix-vu"');
    expect(row).toContain('testID="etat-du-stock"');
    expect(styleOf(envie, "priceRow")).toContain('flexWrap: "wrap", justifyContent: "space-between"');
    expect(envie).not.toContain("marginTop: -space.md");
    // « Baisse de prix » reste au-dessus de la rangée.
    expect(envie.indexOf('testID="baisse-de-prix"')).toBeLessThan(envie.indexOf('testID="dernier-prix-vu"'));
  });

  // Charte d'homogénéité (R7, croquis 10) : la paire de boutons encadrés devient la rangée d'actions sous la pièce.
  it("« Je l'ai achetée » et la cloche dans la rangée d'actions (deux par rangée en grand texte) ; « Plus disponible ? » juste dessous", () => {
    const row = envie.slice(envie.indexOf("<ActionRow"), envie.indexOf("<View style={styles.alerts}>"));
    expect(row).toContain("<WishBoughtButton");
    expect(row).toContain("<WishAlertButton");
    // Lot « finitions de l'œil » : deux par rangée dès qu'un libellé ne tient plus sur une ligne (largeur ET taille du texte).
    expect(code("components/action-row.tsx")).toContain("const twoPerRow = cells > 1 && actionsInTwoRows(width, fontScale, labels, cells);");
    expect(envie.slice(envie.indexOf("<View style={styles.alerts}>"))).toContain('<StockReportLink');
    expect(code("components/stock-report-sheet.tsx")).toContain('testID="plus-disponible"');
    expect(envie).toContain("externalIcon");
    const bought = code("components/wish-bought-button.tsx");
    expect(bought).toContain("<BagCheckIcon size={ACTION_ROW_ICON_SIZE} tint={tint} strokeWidth={1.5} />");
    // Une case de 44 pt au moins, jamais une hauteur fixe (le libellé passe à la ligne).
    expect(styleOf(code("components/action-row.tsx"), "inner")).toContain("minHeight: size.touchTarget");
    expect(styleOf(code("components/action-row.tsx"), "inner")).not.toMatch(/[{ ]height: /);
    // Charte d'homogénéité (R9, 16 décembre 2026) : « Voir chez … » est le bouton commun (plein sur la fiche d'une envie).
    expect(code("components/merchant-link-button.tsx")).toContain('variant={primary ? "primary" : "secondary"}');
  });
});

describe("Réglages (maquette 7)", () => {
  const settings = code("app/(app)/settings.tsx");
  const group = code("components/settings-group.tsx");

  // Charte d'homogénéité (croquis 28 « Les lignes des réglages », validé par le fondateur le 16 décembre 2026) : la barre
  // commune des écrans poussés, « ‹ » (44 pt, « Retour » pour VoiceOver) et « Réglages » juste après lui.
  it("barre commune : « ‹ » puis « Réglages » (croquis 28) ; refusé : le « ‹ Retour » écrit, un hitSlop", () => {
    expect(settings).toContain('<PushedHeader onBack={() => (router.canGoBack() ? router.back() : router.replace("/profile"))} title={t.settings.title} align="leading" scrolled={scrolled} />');
    expect(settings).not.toContain("‹ {t.common.back}");
    expect(settings).not.toContain(">‹</Text>");
    expect(settings).not.toContain("hitSlop");
    expect(styleOf(settings, "content")).toContain("paddingHorizontal: space.md");
  });

  it("le kit des blocs : surtitre commun, carte en surface, lignes de 44 (jamais une hauteur fixe), lien au style commun", () => {
    // Retours du fondateur sur le build 11 (point 35, simulateur) : UN style pour tous les titres de section des Réglages,
    // celui du croquis 28 (13 pt en capitales, acier, aligné sur le texte des lignes), repris par les lignes communes ;
    // refusé : le surtitre de 11 pt d'avant, d'une autre taille et d'un autre alignement.
    expect(styleOf(group, "label")).toContain('fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, textTransform: "uppercase", letterSpacing: 0.5, paddingHorizontal: 14');
    expect(styleOf(group, "label")).not.toContain("...surtitre");
    expect(styleOf(group, "card")).toContain("paddingHorizontal: 14");
    expect(styleOf(group, "card")).toContain("borderRadius: radius.card");
    expect(code("components/settings-rows.tsx")).toContain("groupLabel: settingsGroupValues().label,");
    expect(group).toContain("backgroundColor: color.surface");
    expect(styleOf(group, "row")).toContain("minHeight: 44");
    expect(styleOf(group, "row")).not.toMatch(/[{ ]height: /);
    expect(styleOf(group, "link")).toContain("...lienSouligne");
    // Retours du build 11 (16 décembre 2026 : plus aucun lien souligné) : le demi-gras du style commun, plus de 400.
    expect(styleOf(group, "link")).not.toContain("fontWeight");
  });

  it("ligne « Nom d'utilisateur » : un texte, pas un bouton ; refusé : un rôle", () => {
    expect(fr.settings.usernameLabel).toBe("Nom d'utilisateur");
    expect(en.settings.usernameLabel).toBe("Username");
    // Croquis 28 : une ligne de la carte « Compte », à lire seulement (la valeur sans « › » ni rôle, components/settings-rows.tsx).
    const row = settings.slice(settings.indexOf("{profile?.username ? "), settings.indexOf(": null}", settings.indexOf("{profile?.username ? ")));
    expect(row).toContain("<SettingsRow title={t.settings.usernameLabel} value={`@${profile.username}`} />");
    expect(row).not.toContain("onPress");
    expect(row).not.toContain("accessibilityRole");
    const rows = code("components/settings-rows.tsx");
    const valueRow = rows.slice(rows.indexOf("if (props.onPress === undefined) {"), rows.indexOf("return (", rows.indexOf("if (props.onPress === undefined) {") + 40));
    expect(valueRow).not.toContain("accessibilityRole");
    expect(valueRow).not.toContain("<Pressable");
  });

  it("les phrases nécessaires restent rendues, mot pour mot (consentements, statistiques, compte privé, analyse vidéo)", () => {
    for (const phrase of ["t.settings.analyticsOn", "t.settings.analyticsOff", 'consentLine("terms")', 'consentLine("privacy_policy")']) expect(settings, phrase).toContain(phrase);
    expect(code("components/private-account-setting.tsx")).toContain("<Text style={styles.hint}>{t.privateAccount.settingHelp}</Text>");
    // Décision du fondateur du 16 décembre 2026 (au soir) : l'analyse automatique des vidéos est retirée, sa ligne aussi ;
    // celle de la précision de la pièce avec l'IA garde ses phrases.
    expect(existsSync(join(__dirname, "../src/components/video-ai-setting.tsx"))).toBe(false);
    expect(settings).not.toContain("VideoAiSetting");
    expect(code("components/named-piece-setting.tsx")).toContain("{enabled ? t.settings.namedPieceOn : t.settings.namedPieceOff}");
  });

  it.each(["components/named-piece-setting.tsx", "components/latest-video-setting.tsx", "components/player-consent-setting.tsx", "components/extra-data-settings.web.tsx"])(
    "%s : dans la carte « Vos données », un filet en tête ; refusé : une carte à lui (carte dans la carte)",
    (path) => {
      const source = code(path);
      expect(source).toContain("<View style={settingsGroup.divider} />");
      expect(source).not.toContain("settingsGroup.card");
      expect(source).not.toContain("g.card");
    }
  );

  // Relecture du lot : la ligne de l'essayage garde son filet après « Retirer » (consentement retiré).
  it("extra-data-settings.web.tsx : un filet en tête de chaque état affiché, retiré compris ; refusé : l'état retiré sans filet", () => {
    const source = code("components/extra-data-settings.web.tsx");
    const withdrawn = source.slice(source.indexOf('if (phase === "withdrawn") {'), source.indexOf("if (!canWithdrawConsent("));
    expect(withdrawn).toMatch(/<>\s*<View style=\{settingsGroup\.divider\} \/>\s*<Text style=\{styles\.title\}>/);
    expect(source.match(/<View style=\{settingsGroup\.divider\} \/>/g)).toHaveLength(2);
  });

  it.each(["components/discoverable-setting.tsx", "components/read-receipts-setting.tsx", "components/message-push-setting.tsx", "components/wish-alerts-setting.tsx"])(
    "%s : la vue extérieure est la carte ; refusé : la marge du bas de 24 (40 pt entre deux cartes)",
    (path) => {
      const source = code(path);
      expect(source).toMatch(/section: \{ \.\.\.g\.card, marginTop: space\.(sm|md) \}/);
      expect(source).not.toContain("marginBottom: space.lg");
    }
  );

  it("ordre : Compte, confidentialité, notifications, Langue, Apparence, Vos données, Documents, Aide ; refusé : un surtitre « Notifications » commun", () => {
    const order = [
      "{t.settings.account}",
      "<PrivateAccountSetting />",
      "<ReadReceiptsSetting />",
      "<MessagePushSetting />",
      "<ActivityPushSetting />",
      "{t.preferences.language}",
      "{t.preferences.appearance}",
      "{t.settings.dataSection}",
      "{t.settings.documents}",
      "{t.contact.settingsSection}",
      "{t.settings.signOut}",
      "<DeleteAccountSection",
    ];
    let from = 0;
    for (const marker of order) {
      const at = settings.indexOf(marker, from);
      expect(at, marker).toBeGreaterThan(from);
      from = at;
    }
    expect(settings).not.toMatch(/t\.push\.title|t\.settings\.notifications\b|>Notifications</);
  });
});

describe("« Entourez la pièce » (maquette 3-entourer-poudre)", () => {
  const launch = code("app/(app)/spot/lancer.tsx");
  // Lot « socle » du build 7 : le bloc « question » (sous l'image) et la hauteur de la photo ont quitté lancer.tsx.
  const question = code("lib/use-spot-question.ts");
  const questionView = code("components/spot-question.tsx");
  const views = code("components/spot-launch-views.tsx");
  const ask = views.slice(views.indexOf("export function AskView("), views.indexOf("export function FallbackView("));

  it("gouttière de 16 pt ; refusé : 24", () => {
    expect(styleOf(launch, "content")).toContain("paddingHorizontal: space.md");
  });

  it("photo : la note des mots AVANT le bouton, le conseil de cadrage après ; refusé : la note des mots après le bouton", () => {
    const note = ask.indexOf("{p.linkWords ? t.launch.linkWordsNote : t.launch.photoWordsNote}");
    const button = ask.indexOf("<Button label={p.launchLabel}");
    const hint = ask.indexOf("{t.launch.frameHint}");
    expect(note).toBeGreaterThan(-1);
    expect(note).toBeLessThan(button);
    expect(hint).toBeGreaterThan(button);
    expect(ask.slice(button)).not.toContain("photoWordsNote");
    expect(ask.slice(button)).not.toContain("linkWordsNote");
  });

  it("la vidéo associée sous la photo, avant le bouton ; refusé : au-dessus du titre", () => {
    expect(ask.indexOf("{p.context ?")).toBeGreaterThan(-1);
    expect(ask.indexOf("{p.context ?")).toBeLessThan(ask.indexOf("<Button label={p.launchLabel}"));
    for (const file of [launch, questionView]) expect(file).not.toContain('flow.phase.kind === "ask" && photoUri ? <VideoContextLabel /> : null');
    expect(questionView).toContain("context: photoShown ? <VideoContextLabel /> : undefined");
    expect(launch).toContain("<SpotQuestion question={question} photoShown={Boolean(photoUri)} />");
  });

  it("un seul champ, en bloc, 16 sur le site ; refusé : le libellé visible au-dessus pour une photo", () => {
    expect(ask).not.toContain("styles.fieldLabel");
    expect(ask).toContain("placeholder={`${t.launch.photoLabel} · ${t.launch.photoPlaceholder}`}");
    expect(ask).toContain("label={t.launch.photoLabel}");
    expect(styleOf(views, "inputBoxed")).toContain("fontSize: BOXED_FONT_SIZE");
    expect(views).toContain('const BOXED_FONT_SIZE = Platform.OS === "web" ? 16 : font.secondary;');
    // Charte d'homogénéité (R8, 16 décembre 2026) : un seul aspect de champ, celui du champ commun (plein, filet fin,
    // coins de 12) ; plus de champ souligné.
    expect(styleOf(views, "input")).toContain("borderRadius: radius.field");
    expect(styleOf(views, "input")).not.toContain("borderBottomWidth");
  });

  // Croquis 48 « Un seul écran, un seul verbe » (validé par le fondateur le 16 décembre 2026) : « Spotter cette pièce »
  // partout (photo, capture, image du moment d'une vidéo, lecteur) ; la vidéo sans l'IA garde « Choisir l'image ».
  // Refusé : les anciens verbes (« Chercher cette pièce », « Lancer », « Lancer l'identification »).
  // Décision du fondateur du 16 décembre 2026 (au soir) : plus d'analyse automatique d'une vidéo ; toute vidéo est donc
  // « sans l'IA » : la dernière vidéo de l'accueil ouvre le choix du moment par « Choisir l'image », et « Spotter cette
  // pièce » vient sur l'image entourée.
  it("« Spotter cette pièce » partout ; la vidéo sans l'IA garde « Choisir l'image »", () => {
    expect(fr.launch.searchPiece).toBe("Spotter cette pièce");
    expect(en.launch.searchPiece).toBe("Spot this piece");
    expect(question).toContain("launchLabel: t.launch.searchPiece,");
    expect(code("components/spot-entry.tsx")).toContain("<Button label={t.launch.chooseImage} onPress={onLaunch}");
    expect([fr.launch.chooseImage, en.launch.chooseImage]).toEqual(["Choisir l'image", "Choose the frame"]);
    expect("launch" in fr.launch).toBe(false);
    expect("launch" in fr.targeting).toBe(false);
    expect(JSON.stringify([fr.launch, fr.targeting, fr.spotter])).not.toMatch(/Chercher cette pièce|Lancer l'identification|«\u00a0Lancer\u00a0»/);
    expect(JSON.stringify([en.launch, en.targeting, en.spotter])).not.toMatch(/Search for this piece|“Search”/);
  });

  it("la photo grandit avec l'écran (zones sûres comprises), entre 220 et 480 ; ce qui part au serveur ne change pas", () => {
    expect(question).toContain("const insets = useSafeAreaInsets();");
    // Retours du build 4 : sans le champ des mots, l'écart 8 et le champ 44 sont rendus à la photo. Lot 7A : le champ
    // quand il sert (283, comme le build 4 avec SPOT_WORDS_FIELD, plus sa note et la question), sinon la place du lien
    // « Préciser la pièce » (44), toujours réservée. Le calcul est dans lib/words-outcome.ts (photoFrameHeight, testé).
    expect(question).toContain("available: windowHeight - insets.top - insets.bottom,");
    expect(question).toContain("const photoHeight = useSmoothHeight(photoTarget, level);");
    expect(launch).toContain("height={photoHeight}");
    const outcome = readFileSync(join(__dirname, "../src/lib/words-outcome.ts"), "utf8");
    expect(outcome).toContain("export const PHOTO_FIXED_HEIGHT = 283;");
    expect(outcome).toContain("export const WORDS_FIELD_HEIGHT = 52;");
    // Retours du build 5 : plus de lien « Préciser la pièce » ; la place des deux lignes et du champ est comptée.
    expect(outcome).not.toContain("NAME_LINK_HEIGHT");
    expect(outcome).toContain("export const PHOTO_MIN_HEIGHT = 220;");
    expect(outcome).toContain("export const PHOTO_MAX_HEIGHT = 480;");
    // Aucune occurrence nouvelle du calcul de la zone (piece-tracer.tsx, lot E, n'est pas touché).
    expect(launch.match(/zoneFromCrop/g)).toHaveLength(2);
    expect(launch).not.toContain("zoneFromTrace");
    expect(question).not.toContain("zoneFromTrace");
    expect(question).not.toContain("zoneFromCrop");
    expect(question).toContain("crop: zone?.crop ?? null,");
  });

  it("« Utiliser toute l'image » : le lien commun ; refusé : un trait écrit à la main", () => {
    expect(styleOf(views, "wholeImageLabel")).toContain("...lienSouligne");
    expect(styleOf(views, "wholeImageLabel")).not.toContain("textDecorationLine");
  });
});

describe("Lecteur, deux lignes (maquettes 2-lecteur)", () => {
  const player = code("app/(app)/spot/lecteur.tsx");
  it("le fond de la première fois se détache du fond de l'écran ; « Ouvrir dans TikTok » sans demi-gras", () => {
    expect(styleOf(player, "poster")).toContain("backgroundColor: color.nuitCadre");
    expect(styleOf(player, "linkLabel")).not.toContain('fontWeight: "600"');
  });
});

describe("partie B1 : l'interrupteur du site", () => {
  const web = code("components/switch.web.tsx");
  const users = ["app/(app)/settings.tsx", "components/activity-push-setting.tsx", "components/discoverable-setting.tsx", "components/latest-video-setting.tsx", "components/message-push-setting.tsx", "components/private-account-setting.tsx", "components/read-receipts-setting.tsx", "components/named-piece-setting.tsx", "components/wish-alert-sheet.tsx", "components/wish-alerts-setting.tsx"];

  it("iPhone : le Switch de React Native, centré sur sa ligne ; site : un interrupteur annoncé comme tel, piste 51 × 31, zone de 44", () => {
    // Retours du fondateur sur le build 11 (point 30, simulateur) : le Switch d'iOS se pose de lui-même en haut de sa
    // ligne (alignSelf "flex-start") ; l'interrupteur commun le recentre, le style de l'écran passant après.
    const native = code("components/switch.tsx");
    expect(native).toContain('import { Switch as NativeSwitch, type SwitchProps } from "react-native";');
    expect(native).toContain('const CENTRE = { alignSelf: "center" } as const;');
    expect(native).toContain("<NativeSwitch {...props} style={[CENTRE, style]} />");
    expect(native).not.toContain('export { Switch } from "react-native";');
    expect(web).toContain("export function Switch(");
    expect(web).toContain('accessibilityRole="switch"');
    expect(web).toContain("aria-checked={value}");
    expect(web).toContain("const TRACK = { width: 51, height: 31 };");
    expect(styleOf(web, "zone")).toContain("minHeight: 44");
    // Couleurs : celles de couleursInterrupteur (aucune couleur en dur) ; « Réduire les animations » respecté.
    expect(web).not.toMatch(/#[0-9A-Fa-f]{3,8}\b/);
    expect(web).toContain("if (reduceMotion) left.setValue(to);");
  });

  // Relecture du lot : react-native-web ne traite la barre d'espace que pour un rôle « button ».
  it("clavier : la barre d'espace bascule l'interrupteur (sans faire défiler), jamais quand il est désactivé", () => {
    expect(web).toContain('if (event.key !== " " && event.key !== "Spacebar") return;');
    expect(web).toContain("event.preventDefault();");
    expect(web).toContain("if (!disabled && !event.repeat) onValueChange?.(!value);");
    expect(web).toContain("{...webKeys}");
  });

  it("refusé : basculer à l'espace sans regarder `disabled`, ou un Pressable sans `onKeyDown`", () => {
    expect(web).not.toMatch(/preventDefault\(\);\s*onValueChange/);
    expect(web).toContain("onKeyDown: (event:");
  });

  it.each(users)("%s : l'interrupteur commun ; refusé : celui de react-native-web importé directement", (path) => {
    const source = code(path);
    expect(source).toContain('import { Switch } from "@/components/switch";');
    expect(source).not.toMatch(/import \{[^}]*\bSwitch\b[^}]*\} from "react-native";/);
    expect(source).toContain("{...couleursInterrupteur(");
  });
});
