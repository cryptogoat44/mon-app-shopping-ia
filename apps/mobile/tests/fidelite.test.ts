import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import { surtitre } from "../src/theme/surtitre";
import { piecePhotoPlace } from "../src/lib/piece-photo";
import { ACTION_ICON_SIZE } from "../src/lib/text-fit";
import { font, lineHeight, radius, size, space } from "../src/theme/tokens";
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
  // Nouveau look (version 6) : plus de capitales espacées au-dessus d'un titre ; la taille des détails, 13 sur 18.
  it("surtitre : 13 pt sans capitales, défini une fois ; refusé : des capitales, un surtitre écrit en dur ailleurs", () => {
    expect(surtitre).toEqual({ fontSize: font.caption, lineHeight: lineHeight.caption, fontWeight: "400" });
    expect(surtitre.fontSize).toBe(13);
    expect(surtitre.lineHeight).toBe(18);
    const ecrans = [HOME, "app/(app)/spot/result.tsx", "app/(app)/envie.tsx", "app/(app)/settings.tsx", "components/result-sort-bar.tsx"];
    for (const path of ecrans) expect(code(path), path).not.toContain('textTransform: "uppercase"');
  });

  it("icônes : chevron vers la gauche, lien externe, sac coché ; refusé : l'icône de réglages du Résultat (décision 12)", () => {
    const icons = code("components/icons.tsx");
    expect(icons).toContain('direction: "up" | "down" | "left"');
    // Nouveau look (version 6) : le chevron centré dans sa boîte, les quatre sens au même dessin.
    expect(icons).toContain('direction === "left" ? "M15 6l-6 6 6 6" : direction === "right" ? "M9 6l6 6-6 6"');
    expect(icons).toContain("export function ExternalLinkIcon(");
    expect(icons).toContain("export function BagCheckIcon(");
    expect(icons).not.toContain("SlidersIcon");
  });

  // Charte d'homogénéité (R11, 16 décembre 2026) : la barre commune des écrans du Spotter (components/spot-flow-header.tsx),
  // faite du retour commun des écrans poussés (« ‹ » de 44 pt, nommé « Retour ») et de « Fermer » ; plus de copie par écran.
  // Nouveau look (version 8) : « Entourez la pièce » est écrit dans la barre (sa place va à la photo) ; pas chez le lecteur.
  it.each([
    ["app/(app)/spot/lancer.tsx", "<SpotFlowHeader title={t.targeting.title} onBack="],
    ["app/(app)/spot/lecteur.tsx", "<SpotFlowHeader onBack="],
    ["app/(app)/spot/ciblage.tsx", "<SpotFlowHeader title={t.targeting.title} onBack="],
    ["app/(app)/spot/video.tsx", "<SpotFlowHeader onBack="],
  ])(
    "barre du haut de %s : la barre commune du Spotter ; refusé : une barre faite à la main",
    (path, bar) => {
      const screen = code(path);
      expect(screen).toContain(bar);
      expect(screen).not.toMatch(/\n  nav: \{|\n  navSide: \{/);
      expect(screen).not.toContain("height: 47");
    }
  );
  it("la barre commune du Spotter : le retour des écrans poussés (44 pt, « Retour » pour VoiceOver), « Fermer » à 16 pt du bord", () => {
    const header = code("components/spot-flow-header.tsx");
    expect(header).toContain("<PushedHeader onBack={onBack} title={title} right={close} backTestID={backTestID} />");
    expect(styleOf(header, "close")).toContain("minHeight: size.touchTarget, minWidth: size.touchTarget, paddingHorizontal: space.sm");
    expect(styleOf(header, "closeLabel")).toContain("fontSize: font.button");
    const common = code("components/screen-header.tsx");
    expect(common).toContain("accessibilityLabel={backLabel ?? t.common.back}");
    // La zone de « ‹ » : 44 sur 44 ; son dessin tombe sur la marge de 16.
    expect(styleOf(common, "back")).toContain("minWidth: size.touchTarget, minHeight: size.touchTarget, paddingLeft: BACK_ICON_LEFT");
  });
});

describe("Spotter (maquettes 1-accueil)", () => {
  const home = code(HOME);
  const entry = code("components/link-entry.tsx");
  const tiles = code("components/spot-entry.tsx");
  const recent = code("components/recent-searches.tsx");

  it("gouttière de 16 pt ; refusé : 24 ; la largeur maximale du site ne change pas", () => {
    // Nouveau look (version 7) : la marge de tous les écrans a son jeton (space.page), toujours 16.
    expect(space.page).toBe(16);
    expect(styleOf(home, "content")).toContain("paddingHorizontal: space.page");
    expect(styleOf(home, "content")).not.toContain("paddingHorizontal: space.lg");
    // Charte d'homogénéité (R19) : la largeur du contenu par son jeton (size.contentMaxWidth, 480).
    expect(styleOf(home, "content")).toContain("maxWidth: size.contentMaxWidth");
  });

  it("champ du lien : un bloc plein ; refusé : le trait du bas, le texte d'attente supprimé, « Coller » souligné ou de moins de 44 pt", () => {
    expect(entry).not.toContain("t.spotter.linkPlaceholder");
    expect(styleOf(entry, "field")).not.toContain("borderBottomWidth");
    // Charte d'homogénéité (R8, 16 décembre 2026) : 52 pt, filet fin dans les deux thèmes, le bord à l'encre au toucher.
    // Nouveau look (version 7) : coins de 14, pas la capsule des autres champs : elle couperait le bouton « Coller »
    // d'Apple, qui garde ses coins.
    expect(styleOf(entry, "field")).toContain("minHeight: size.field");
    expect(styleOf(entry, "field")).toContain("borderRadius: radius.tile");
    expect(radius.tile).toBe(14);
    expect(styleOf(entry, "field")).toContain("backgroundColor: color.surface");
    expect(styleOf(entry, "field")).toContain("borderWidth: StyleSheet.hairlineWidth");
    expect(styleOf(entry, "fieldFocused")).toContain("borderColor: color.encre");
    expect(styleOf(entry, "field")).not.toMatch(/\bheight: /);
    expect(styleOf(entry, "pasteLabel")).not.toContain("lienSouligne");
    // « Coller » est plein, de la couleur du bouton principal, comme le bouton d'Apple sur iPhone.
    expect(styleOf(entry, "pasteLabel")).toContain("color: color.surAction");
    expect(styleOf(entry, "pasteButton")).toContain("backgroundColor: color.action");
    expect(entry).toMatch(/<Clipboard\.ClipboardPasteButton[\s\S]*?backgroundColor=\{color\.action\}\s+foregroundColor=\{color\.surAction\}/);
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
    expect(recent).toContain("const COLUMN_GAP = 4;");
    expect(recent).toContain("cellLeft: { paddingRight: COLUMN_GAP }");
    expect(recent).toContain("cellRight: { paddingLeft: COLUMN_GAP }");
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
      expect(styleOf(screen, name)).toContain("paddingHorizontal: space.page");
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
    // Nouveau look (version 7) : `framed`, le cadre du fond neutre reste autour d'une photo entière, comme pendant l'attente.
    expect(screen).toMatch(/<PieceTile\s+variant="hero"\s+framed\s+enlargeable\s+aspectRatio=\{heroRatio\}/);
    expect(screen).toContain("const heroRatio = heroAspectRatio(Math.min(windowWidth, size.contentMaxWidth) - 2 * space.page, windowHeight, fontScale);");
    // Build 7 : la place de la grande image pendant le chargement est celle du squelette des résultats (carrée par
    // défaut, la même forme plafonnée au rendu).
    const skeleton = code("components/results-skeleton.tsx");
    expect(styleOf(skeleton, "hero")).toContain("aspectRatio: 1,");
    expect(skeleton).toContain("const heroRatio = heroAspectRatio(Math.min(windowWidth, size.contentMaxWidth) - 2 * space.page, windowHeight, fontScale);");
    expect(skeleton).toContain("style={[styles.hero, { aspectRatio: heroRatio }, shapesOnly && !heroPlace ? { opacity: breath } : null]}");
    expect(screen).toContain("<ResultsSkeleton shapesOnly ");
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
    const actions = screen.slice(screen.indexOf("<ActionRow labels={actionLabels}"), screen.indexOf("</ActionRow>", screen.indexOf("<ActionRow labels={actionLabels}")));
    expect(actions).toContain("actions={moreActions(piece, true)}");
    expect(actions).toContain("onPress={handleSend}");
    expect(actions).not.toContain("StockReportLink");
    const more = screen.slice(screen.indexOf("function moreActions("), screen.indexOf("function handleSend("));
    // Retours du fondateur sur le build 11 (16 décembre 2026, point 5) : plus de sous-menu des catégories posé par-dessus
    // « Plus ». Depuis le 30 décembre 2026, plus de catégorie à choisir du tout : la pièce s'ajoute et se range toute seule.
    // Point 46 (retours du build 12 dans le simulateur, 17 décembre 2026) : le sac d'iOS, comme les autres lignes du menu.
    expect(more).toMatch(/key: "bought",\s+label: t\.result\.markAsBought,\s+systemImage: "bag",/);
    expect(more).toContain("void handleBought(target);");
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
    // Nouveau look (version 6) : 58 points de haut (6 + 24 + 4 + 18 + 6), toujours plus que les 44 à toucher.
    const cellHeight = Number(row.match(/^const CELL_HEIGHT = (\d+);$/m)?.[1]);
    expect(cellHeight).toBe(58);
    expect(cellHeight).toBeGreaterThanOrEqual(size.touchTarget);
    expect(styleOf(row, "cell")).toContain("flex: 1, minHeight: CELL_HEIGHT");
    expect(styleOf(row, "half")).toContain('flexBasis: "50%", flexGrow: 1, minHeight: CELL_HEIGHT');
    expect(styleOf(row, "inner")).toContain("minHeight: CELL_HEIGHT");
    for (const cell of ["cell", "half", "third", "inner"]) expect(styleOf(row, cell), cell).not.toMatch(/border|backgroundColor/);
    for (const cell of ["cell", "half", "third", "inner"]) expect(styleOf(row, cell), cell).not.toMatch(/[{ ,]height: /);
    expect(row).toContain("const perRow = actionsPerRow(width, fontScale, labels, cells);");
    // Pictogrammes de la rangée commune (24 points, version 6 ; 26 sur le croquis), le mot en 13 dessous.
    expect(ACTION_ICON_SIZE).toBe(24);
    expect(row).toContain("export const ACTION_ROW_ICON_SIZE = ACTION_ICON_SIZE;");
    expect(styleOf(row, "label")).toContain("fontSize: font.caption, lineHeight: lineHeight.caption, fontWeight: weight.regular, color: color.encre");
    // Croquis 39 : « Garder · Envoyer · Plus » (le signet, l'avion en papier, les trois points).
    expect(screen).toContain("<KeepIcon kept={kept.has(piece.id)} size={ACTION_ROW_ICON_SIZE} tint={tint} strokeWidth={1.5} />");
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
    expect(code("components/result-complement.tsx")).toContain("fontSize: font.title, lineHeight: serifLineHeight.title");
  });

  it("deux colonnes à 8 pt portés par chaque carte ; refusé : space-between et 48 % dans ces grilles", () => {
    expect(styleOf(screen, "grid")).not.toContain("space-between");
    expect(screen).toContain('column={i % 2 === 0 ? "left" : "right"}');
    expect(card).toContain("const COLUMN_GAP = 4;");
    expect(styleOf(card, "cardLeft")).toContain("paddingRight: COLUMN_GAP");
    expect(styleOf(card, "cardRight")).toContain("paddingLeft: COLUMN_GAP");
    expect(styleOf(card, "cardColumn")).toContain('width: "50%"');
    expect(card).not.toMatch(/cardColumn: \{[^}]*flexGrow/);
  });

  it("carte : nom 15/21 sur deux lignes réservées (minHeight, jamais height) ; « › » hors du soulignement", () => {
    // Charte d'homogénéité (R21, 16 décembre 2026) : la hauteur de ligne du jeton (21), deux lignes réservées.
    expect(styleOf(card, "cardName")).toContain("lineHeight: lineHeight.secondary");
    expect(styleOf(card, "cardName")).toContain("minHeight: 2 * lineHeight.secondary");
    expect(styleOf(card, "cardName")).not.toMatch(/[^n]height: /);
    // Lot « finitions de l'œil » : le libellé souligné sur une ligne (raccourci), le « › » dans son propre texte.
    expect(card).toContain("<Text style={[styles.shopLinkLabel, linkType]} numberOfLines={1} allowFontScaling={false}>\n            {label}\n          </Text>");
    expect(card).toContain("<Text style={[styles.shopLinkChevron, linkType]} allowFontScaling={false}>");
    expect(styleOf(card, "shopLinkChevron")).not.toContain("lienSouligne");
  });
});

describe("Fiche d'une envie (maquette 6)", () => {
  const envie = code("app/(app)/envie.tsx");
  /** La rangée d'actions, jusqu'aux lignes posées dessous (nouveau look : « Plus disponible ? » en tête de ces lignes). */
  const actionRow = () => {
    const [start, end] = [envie.indexOf("<ActionRow\n"), envie.indexOf("<ActionLines style={styles.lines}>")];
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    return envie.slice(start, end);
  };

  // Charte d'homogénéité (R11, R7, 16 décembre 2026 ; décision du fondateur : « une application homogène, élégante… »)
  // remplace la barre de la maquette 6 : la barre commune des écrans poussés, et le partage dans la rangée d'actions.
  it("barre : la barre commune des écrans poussés (« ‹ » de 44 pt nommé « Retour aux Envies ») ; « Envoyer » dans la rangée d'actions, sur l'iPhone comme sur le site (croquis 39)", () => {
    expect(envie).toContain("<PushedHeader onBack={goBack} backLabel={t.wishlistItem.backLabel} scrolled={scrolled} />");
    expect(envie).not.toContain("styles.nav");
    // Croquis 39 « Un seul Envoyer » : la case « Envoyer » ouvre la feuille commune ; « Copier le lien » et « Partager
    // vers… » seulement avec un lien de boutique (components/send-sheet.tsx, useWishSendSheet).
    const row = actionRow();
    expect(row).toContain("onPress={() => send.open(item)}");
    expect(envie).toContain("{send.sheet}");
    const sheet = code("components/send-sheet.tsx");
    expect(sheet).toContain("copyLink: shown.merchantUrl ? () => void copy(shown) : undefined,");
    expect(sheet).toContain("shareTo: shown.merchantUrl ? () => void share(shown) : undefined,");
    // Plus de menu « Partager » ni de boutons empilés (visibilité, « Publier sur mon profil », partages du site).
    for (const gone of ["wishShareActions", "/envoyer-envie", "/choisir-conversation", "<SegmentedChoice", "t.wishlistItem.shareOutside"]) expect(envie, gone).not.toContain(gone);
  });

  // Nouveau look (version 6) : la place de la photo reste en 4:5 (rognée de 12 % au plus), au plus 47 % de l'écran, pour
  // que le prix et « Voir chez … » se lisent sans défiler ; sa taille connue, la photo prend sa vraie forme, entière.
  it("gouttière de 16 pt, la photo dans une place 4:5, jamais plus de 47 % de l'écran ; refusé : 24, une photo carrée imposée", () => {
    expect(styleOf(envie, "content")).toContain("paddingHorizontal: space.page");
    expect(styleOf(envie, "content")).not.toContain("padding: space.lg");
    expect(envie).not.toContain("aspectRatio={1}");
    expect(envie).toContain("const photoPlace = piecePhotoPlace(windowWidth, windowHeight);");
    expect(envie).toContain("place={photoPlace}");
    // La même place pendant le chargement : rien ne saute.
    expect(envie).toContain("<Skeleton style={[styles.skeletonImage, photoPlace.frame]} />");
    for (const [width, height] of [[375, 667], [390, 844], [440, 956]] as const) {
      const { frame, room } = piecePhotoPlace(width, height);
      expect(frame.height).toBeLessThanOrEqual(Math.round(height * 0.47));
      expect(frame.width).toBeLessThanOrEqual(room);
      expect(Math.abs((0.8 * frame.height) / frame.width - 1)).toBeLessThanOrEqual(0.12);
    }
  });

  // Nouveau look (version 6), le dessin du Résultat : « 129 € chez … » sur une ligne, puis une seule ligne de faits.
  it("ligne du prix : le prix en grand puis « chez … » ; dessous, « Baisse de prix », le dernier prix vu et le stock ; refusé : la marge négative d'avant", () => {
    const start = envie.indexOf("<View style={styles.priceRow} accessible accessibilityLabel={");
    const factsAt = envie.indexOf("<View style={styles.facts} accessible={");
    expect(start).toBeGreaterThan(-1);
    expect(factsAt).toBeGreaterThan(start);
    const row = envie.slice(start, factsAt);
    expect(row).toContain("{price}");
    expect(row.indexOf("{shop}")).toBeGreaterThan(row.indexOf("{price}"));
    // Fluidité (30 décembre 2026) : `shown`, la fiche lue ou, en attendant, ce que la grille en montrait.
    expect(envie).toContain("const shop = shown.merchantName ? t.wishlistItem.atShop(shown.merchantName) : null;");
    const facts = envie.slice(factsAt, envie.indexOf("})()}"));
    expect(facts).toContain('testID="dernier-prix-vu"');
    expect(facts).toContain('testID="etat-du-stock"');
    // Rien n'est coupé : la rangée et les faits passent à la ligne.
    expect(styleOf(envie, "priceRow")).toContain('flexWrap: "wrap", alignItems: "baseline"');
    expect(styleOf(envie, "fact")).toContain("flexShrink: 1");
    expect(facts).not.toContain("numberOfLines");
    expect(envie).not.toContain("marginTop: -space.md");
    // « Baisse de prix » reste avant le dernier prix vu.
    expect(facts.indexOf('testID="baisse-de-prix"')).toBeGreaterThan(-1);
    expect(facts.indexOf('testID="baisse-de-prix"')).toBeLessThan(facts.indexOf('testID="dernier-prix-vu"'));
  });

  // Charte d'homogénéité (R7, croquis 10) : la paire de boutons encadrés devient la rangée d'actions sous la pièce.
  it("« Je l'ai achetée » et la cloche dans la rangée d'actions (deux par rangée en grand texte) ; « Plus disponible ? » juste dessous", () => {
    const row = actionRow();
    expect(row).toContain("<WishBoughtButton");
    expect(row).toContain("<WishAlertButton");
    // Lot « finitions de l'œil » : deux par rangée dès qu'un libellé ne tient plus sur une ligne (largeur ET taille du texte).
    expect(code("components/action-row.tsx")).toContain("const perRow = actionsPerRow(width, fontScale, labels, cells);");
    expect(envie).toMatch(/<ActionLines style=\{styles\.lines\}>\s*\{canReportWish\(alerts, alertState\) \? \(\s*<StockReportLink /);
    expect(code("components/stock-report-sheet.tsx")).toContain('testID="plus-disponible"');
    expect(envie).toContain("externalIcon");
    const bought = code("components/wish-bought-button.tsx");
    expect(bought).toContain("<BagCheckIcon size={ACTION_ROW_ICON_SIZE} tint={tint} strokeWidth={1.5} />");
    // Déjà achetée : plus une case grisée, un fait écrit sous le prix (coche et « Ajoutée à Mes achats »).
    expect(bought).toContain("if (done) return null;");
    expect(envie).toContain("{bought ? <CheckIcon size={16} tint={color.encre} /> : null}");
    expect(envie).toContain('<Text style={styles.first} testID="envie-achetee">');
    // Une case de 58 pt au moins, jamais une hauteur fixe (le libellé passe à la ligne).
    expect(styleOf(code("components/action-row.tsx"), "inner")).toContain("minHeight: CELL_HEIGHT");
    expect(styleOf(code("components/action-row.tsx"), "inner")).not.toMatch(/[{ ]height: /);
    // Charte d'homogénéité (R9, 16 décembre 2026) : « Voir chez … » est le bouton commun (plein sur la fiche d'une envie).
    expect(code("components/merchant-link-button.tsx")).toContain('variant={primary ? "primary" : "secondary"}');
  });
});

describe("Réglages (maquette 7)", () => {
  const settings = code("app/(app)/settings.tsx");
  const group = code("components/settings-group.tsx");
  const rows = code("components/settings-rows.tsx");
  /** Un bloc des Réglages, de son titre à sa fin. */
  const blockOf = (label: string) => {
    const start = settings.indexOf(`label={${label}}`);
    expect(start, label).toBeGreaterThan(-1);
    return settings.slice(start, settings.indexOf("</SettingsGroup>", start));
  };

  // Charte d'homogénéité (croquis 28 « Les lignes des réglages », validé par le fondateur le 16 décembre 2026) : la barre
  // commune des écrans poussés, « ‹ » (44 pt, « Retour » pour VoiceOver) et « Réglages ». Nouveau look (version 6) : le
  // titre au milieu, comme tous les écrans ouverts, sur le fond à peine plus gris des Réglages.
  it("barre commune : « ‹ » et « Réglages » au milieu ; refusé : le « ‹ Retour » écrit, un hitSlop", () => {
    expect(settings).toContain('<PushedHeader onBack={() => (router.canGoBack() ? router.back() : router.replace("/profile"))} title={t.settings.title} scrolled={scrolled} ground="groups" />');
    expect(settings).not.toContain("‹ {t.common.back}");
    expect(settings).not.toContain(">‹</Text>");
    expect(settings).not.toContain("hitSlop");
    expect(styleOf(settings, "content")).toContain("paddingHorizontal: space.page");
  });

  it("le kit des blocs : un titre commun, bloc en surface, lignes de 48 (jamais une hauteur fixe), l'action immédiate en demi-gras", () => {
    // Retours du fondateur sur le build 11 (point 35, simulateur) : UN style pour tous les titres de section des Réglages,
    // aligné sur le texte des lignes, repris par les lignes communes. Nouveau look (version 6) : 15 demi-gras à l'encre ;
    // refusé : des capitales espacées, un titre d'une autre taille ou d'un autre alignement.
    expect(styleOf(group, "label")).toContain("fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre, paddingHorizontal: space.md, paddingBottom: space.sm");
    expect(styleOf(group, "label")).not.toMatch(/\.\.\.surtitre|textTransform|letterSpacing/);
    expect(styleOf(rows, "title")).toContain("fontSize: font.button, lineHeight: lineHeight.button, color: color.encre");
    expect(styleOf(rows, "row")).toContain("paddingHorizontal: space.md");
    for (const source of [group, rows]) {
      expect(styleOf(source, "card")).toContain("borderRadius: radius.photo");
      expect(styleOf(source, "card")).toContain("backgroundColor: color.surface");
      expect(styleOf(source, "row")).toContain("minHeight: size.settingsRow");
      expect(styleOf(source, "row")).not.toMatch(/[{ ]height: /);
    }
    expect(size.settingsRow).toBe(48);
    expect(rows).toContain("groupLabel: settingsGroupValues().label,");
    // Ce qui se fait tout de suite se reconnaît à son poids ; refusé : un trait dessous (16 décembre 2026).
    expect(styleOf(rows, "titleAction")).toContain("fontWeight: weight.semibold");
    for (const source of [group, rows]) expect(source).not.toMatch(/textDecorationLine|borderBottomWidth/);
  });

  // Nouveau look (version 6) : les lignes « Nom d'utilisateur » et « Modifier le profil » n'en font plus qu'une, en tête :
  // la photo, le nom, le @nom, « Modifier le profil » ; la toucher ouvre le profil à modifier.
  it("la ligne du compte, en tête : le @nom toujours écrit, « Modifier le profil » à un geste, tout lu par VoiceOver ; une valeur à lire n'a aucun rôle", () => {
    const start = settings.indexOf("<SettingsAccountRow");
    expect(start).toBeGreaterThan(settings.indexOf("<SettingsGroup first>"));
    const row = settings.slice(start, settings.indexOf("/>\n          ) : (", start));
    expect(row).toContain("handle={profile.username ? `@${profile.username}` : undefined}");
    expect(row).toContain("name={profile.displayName || profile.username || t.settings.account}");
    expect(row).toContain("detail={t.settings.editProfile}");
    expect(row).toContain('onPress={() => router.push("/edit-profile")}');
    const account = rows.slice(rows.indexOf("export function SettingsAccountRow("), rows.indexOf("const SIGN_GAP"));
    expect(account).toContain('accessibilityLabel={[name, handle, detail].filter(Boolean).join(", ")}');
    expect(account).toContain("{handle}");
    // Une valeur seule (l'accord du lecteur) : à lire seulement, sans « › » ni rôle de bouton.
    const valueRow = rows.slice(rows.indexOf("if (props.onPress === undefined) {"), rows.indexOf("return (", rows.indexOf("if (props.onPress === undefined) {") + 40));
    expect(valueRow).not.toContain("accessibilityRole");
    expect(valueRow).not.toContain("<Pressable");
  });

  // Nouveau look (version 6) : une note courte par bloc et UN « En savoir plus », qui ouvre les textes complets, mot pour
  // mot ; l'accord de l'IA reste écrit sous son interrupteur, sans rien ouvrir.
  it("les phrases nécessaires restent à l'écran ou à un geste (« En savoir plus »), mot pour mot (consentements, statistiques, compte privé, précision par l'IA)", () => {
    for (const phrase of ["[t.settings.analyticsOn, t.settings.analyticsWhenOff]", "[t.settings.analyticsOff, t.settings.analyticsWhenOn]", 'consentLine("terms")', 'consentLine("privacy_policy")']) expect(settings, phrase).toContain(phrase);
    expect(blockOf("t.settings.dataSection")).toContain("more={{ order: [...(usageStats ? [t.settings.analyticsTitle] : []), t.settings.namedPieceTitle,");
    // Point 13 de l'avocat (30 décembre 2026) : l'interrupteur vaut accord, le texte accepté reste donc écrit dessous.
    expect(blockOf("t.settings.dataSection")).toContain("footnote={consentsFailed ? t.settings.latestVideoUnavailable : t.legal.analyticsPrompt}");
    expect(code("components/private-account-setting.tsx")).toContain("detail={t.privateAccount.settingHelp}");
    expect(blockOf("t.privateAccount.sectionTitle")).toContain("more={{ order: [t.privateAccount.settingTitle, t.forYou.settingTitle,");
    // Le texte d'une ligne montrée (`detail`) est rangé dans la feuille de son bloc, ouverte par « En savoir plus ».
    expect(rows).toContain("useGroupText(props.title, props.detail);");
    expect(rows).toContain("if (text) sections.push({ title, text: text.split(PARAGRAPH) });");
    expect(rows).toContain("<TextSheet visible={open} onClose={() => setOpen(false)} title={title ?? t.common.learnMore} sections={sections} />");
    expect(rows).toContain("<Text style={styles.noteMore}>{moreLabel}</Text>");
    // Décision du fondateur du 16 décembre 2026 (au soir) : l'analyse automatique des vidéos est retirée, sa ligne aussi ;
    // celle de la précision de la pièce avec l'IA garde ses phrases.
    expect(existsSync(join(__dirname, "../src/components/video-ai-setting.tsx"))).toBe(false);
    expect(settings).not.toContain("VideoAiSetting");
    expect(code("components/named-piece-setting.tsx")).toContain("footnote={enabled ? t.settings.namedPieceOn : t.settings.namedPieceOff}");
  });

  // Nouveau look (version 6) : la dernière vidéo est dans son bloc « Votre galerie » ; le filet vient de la ligne commune.
  it.each([
    ["components/named-piece-setting.tsx", "<NamedPieceSetting ", "t.settings.dataSection"],
    ["components/latest-video-setting.tsx", "<LatestVideoSetting ", "t.settings.galleryTitle"],
    ["components/player-consent-setting.tsx", "<PlayerConsentSetting ", "t.settings.dataSection"],
    ["components/extra-data-settings.web.tsx", "<ExtraDataSettings ", "t.settings.dataSection"],
  ])(
    "%s : une ligne de son bloc, avec le filet commun ; refusé : une carte à lui (carte dans la carte)",
    (path, tag, block) => {
      const source = code(path);
      expect(source).toContain("<SettingsRow");
      expect(source).not.toMatch(/settingsGroup|\bg\.card|backgroundColor|themedStyles/);
      expect(blockOf(block)).toContain(tag);
      const line = rows.slice(rows.indexOf("export function SettingsLine("), rows.indexOf("export const ACCOUNT_AVATAR"));
      expect(line).toContain('<View pointerEvents="none" style={styles.divider} />');
      expect(styleOf(rows, "divider")).toContain("height: StyleSheet.hairlineWidth, backgroundColor: color.filet");
    }
  );

  // Relecture du lot : la ligne de l'essayage garde son filet après « Retirer » (consentement retiré).
  it("extra-data-settings.web.tsx : un filet en tête de chaque état affiché, retiré compris ; refusé : l'état retiré sans filet", () => {
    const source = code("components/extra-data-settings.web.tsx");
    const withdrawn = source.slice(source.indexOf('if (phase === "withdrawn") {'), source.indexOf("if (!canWithdrawConsent("));
    expect(withdrawn).toContain("return <SettingsRow title={tryonText.settings.title} detail={tryonText.settings.withdrawn} value={t.player.settings.gone} footnote={tryonText.settings.withdrawn} footnoteLive />;");
    // Chaque état passe par la ligne commune, qui porte le filet (SettingsLine).
    expect(source.match(/<SettingsRow\b/g)).toHaveLength(2);
  });

  it.each(["components/discoverable-setting.tsx", "components/read-receipts-setting.tsx", "components/message-push-setting.tsx", "components/wish-alerts-setting.tsx"])(
    "%s : une ligne du bloc commun ; refusé : une carte ou une marge à elle",
    (path) => {
      const source = code(path);
      expect(source).toContain("<SettingsRow");
      expect(source).not.toMatch(/settingsGroup|\bg\.card|marginTop|marginBottom|themedStyles/);
    }
  );

  // Nouveau look (version 6) : « Qui peut… », les notifications et la galerie ont chacune leur bloc. Un titre commun
  // « Vos notifications » est permis : le bloc entier se cache quand aucune de ses lignes ne se montre (`optional`).
  it("ordre : compte, confidentialité, « Qui peut… », notifications, Langue, Apparence, galerie, Vos données, Documents, Aide ; refusé : un titre « Vos notifications » au-dessus de rien", () => {
    const order = [
      "<SettingsAccountRow",
      "label={t.privateAccount.sectionTitle}",
      "<PrivateAccountSetting />",
      "<ReadReceiptsSetting />",
      "title={t.blockedUsers.title}",
      "label={t.settings.whoCanTitle}",
      "<MentionsFromSetting />",
      "<PieceSendsSetting />",
      "<MessagesFromSetting />",
      "label={t.settings.notificationsTitle}",
      "<MessagePushSetting />",
      "<WishAlertsSetting />",
      "<ActivityPushSetting />",
      "title={t.preferences.language}",
      "title={t.preferences.appearance}",
      "label={t.settings.galleryTitle}",
      "<LatestVideoSetting />",
      "<LatestScreenshotsSetting />",
      "label={t.settings.dataSection}",
      "<HistoryEraseSetting />",
      "<MediaLibrarySetting />",
      "label={t.settings.documents}",
      "label={t.contact.settingsSection}",
      "title={t.settings.signOut}",
      "<DeleteAccountSection",
    ];
    let from = 0;
    for (const marker of order) {
      const at = settings.indexOf(marker, from);
      expect(at, marker).toBeGreaterThan(from);
      from = at;
    }
    expect(settings).toMatch(/<SettingsGroup\s+optional\s+label=\{t\.settings\.notificationsTitle\}/);
    expect(rows).toContain("const hidden = optional && Object.keys(contents.rows).length === 0;");
    expect(rows).toContain("hidden ? styles.groupHidden : null");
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
    expect(styleOf(launch, "content")).toContain("paddingHorizontal: space.page");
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

  // Nouveau look (version 8, retour du fondateur : « pour entourer la pièce, ce n'est pas assez grand ») : 720 au plus sur
  // l'écran « Entourez la pièce » ; 480 reste le plus haut dans le lecteur.
  it("la photo grandit avec l'écran (zones sûres comprises), entre 220 et 720 (480 dans le lecteur) ; ce qui part au serveur ne change pas", () => {
    expect(question).toContain("const insets = useSafeAreaInsets();");
    // Retours du build 4 : sans le champ des mots, l'écart 8 et le champ 44 sont rendus à la photo. Lot 7A : le champ
    // quand il sert (283, comme le build 4 avec SPOT_WORDS_FIELD, plus sa note et la question), sinon la place du lien
    // « Préciser la pièce » (44), toujours réservée. Le calcul est dans lib/words-outcome.ts (photoFrameHeight, testé).
    expect(question).toContain("available: windowHeight - insets.top - insets.bottom,");
    expect(question).toContain("const photoTarget = largePhoto ? largePhotoHeight({ ...photoInput, circling, waiting: contextHeights.context + contextHeights.limits }) : photoFrameHeight(photoInput);");
    expect(question).toContain('const photoHeight = useSmoothHeight(photoTarget, circling ? "circling" : level);');
    expect(launch).toContain("useSpotQuestion({ media, params, zone, imageSize, largePhoto: true })");
    expect(launch).toContain("height={photoHeight}");
    const outcome = readFileSync(join(__dirname, "../src/lib/words-outcome.ts"), "utf8");
    expect(outcome).toContain("export const PHOTO_FIXED_HEIGHT = 283;");
    expect(outcome).toContain("export const WORDS_FIELD_HEIGHT = 52;");
    // Retours du build 5 : plus de lien « Préciser la pièce » ; la place des deux lignes et du champ est comptée.
    expect(outcome).not.toContain("NAME_LINK_HEIGHT");
    expect(outcome).toContain("export const PHOTO_MIN_HEIGHT = 220;");
    expect(outcome).toContain("export const PHOTO_MAX_HEIGHT = 480;");
    expect(outcome).toContain("export const PHOTO_MAX_HEIGHT_LARGE = 720;");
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
  // Nouveau look (version 6) : les réglages passent tous par la ligne commune (components/settings-rows.tsx), qui porte
  // l'interrupteur et ses couleurs une seule fois.
  // L'avis demandé dans le Fil (30 décembre 2026) : l'interrupteur de la feuille « Nouvelle publication » d'un essai.
  const users = ["components/settings-rows.tsx", "components/tryon-publish-sheet.tsx", "components/wish-alert-sheet.tsx"];
  const throughRow = ["app/(app)/settings.tsx", "components/activity-push-setting.tsx", "components/discoverable-setting.tsx", "components/latest-video-setting.tsx", "components/message-push-setting.tsx", "components/private-account-setting.tsx", "components/read-receipts-setting.tsx", "components/named-piece-setting.tsx", "components/wish-alerts-setting.tsx"];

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

  it.each(throughRow)("%s : l'interrupteur de la ligne commune (`switchValue`) ; refusé : un interrupteur à lui", (path) => {
    const source = code(path);
    expect(source).toMatch(/import \{[^}]*\bSettingsRow\b[^}]*\} from "@\/components\/settings-rows";/);
    expect(source).toMatch(/\n\s*switchValue=\{/);
    expect(source).toMatch(/\n\s*onSwitchChange=\{/);
    expect(source).not.toMatch(/<Switch\b|import \{[^}]*\bSwitch\b[^}]*\} from "react-native";/);
  });
});
