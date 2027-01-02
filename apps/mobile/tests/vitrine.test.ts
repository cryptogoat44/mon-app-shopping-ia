import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { darkPalette, lightPalette, radius } from "../src/theme/tokens";

// Lot « vitrine » (retours du build 3, 26 novembre 2026) : une seule tuile de
// pièce pour toute l'app (« Écrin » : 4:5, coins doux, plus aucune bande, la
// photo entière sur une copie floue d'elle-même, filet très fin en thème
// clair), résultats et écran de publication resserrés, relecture d'une
// recherche pour ses grandes images. Pas de rendu de composants ici
// (vitest.config.ts) : les fichiers sont lus. La logique pure est testée dans
// piece-image.test.ts et spot-result.test.ts.
const MOBILE = join(__dirname, "..");
const SRC = join(MOBILE, "src");
const read = (path: string) => readFileSync(join(MOBILE, path), "utf8");

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

/** Le contenu des accolades autour d'une position (un objet de style). */
function enclosingStyle(source: string, index: number): string {
  return source.slice(source.lastIndexOf("{", index) + 1, source.indexOf("}", index));
}

/** Une propriété d'un style nommé (`name: { … }`) d'un fichier, telle qu'écrite. */
function styleOf(source: string, name: string): string {
  const start = source.search(new RegExp(`\\n\\s*${name}: \\{`));
  expect(start, name).toBeGreaterThan(-1);
  return source.slice(start, source.indexOf("}", start) + 1);
}

describe("jetons de rayon des pièces", () => {
  it("permis : 14 pour les grandes images, 10 pour toute vignette et toute tuile de grille (R27 : un rayon par rôle)", () => {
    expect(radius.piece).toBe(14);
    expect(radius.thumb).toBe(10);
    // Charte d'homogénéité (R27, 16 décembre 2026) : plus de second nom (pieceGrid) ni de vignette à 6 (pieceThumb).
    expect(Object.keys(radius)).not.toContain("pieceGrid");
    expect(Object.keys(radius)).not.toContain("pieceThumb");
  });

  it("refusé : radius.sm (bulles, verdict, squelettes) ne change pas", () => {
    expect(radius.sm).toBe(4);
    expect(radius.md).toBe(10);
  });
});

describe("une seule vitrine", () => {
  // Cadres 4:5 sur le fond des pièces encore permis hors de la tuile : aucun ne montre une photo
  // qui laisserait des bandes (case sans image, squelette, petite vignette contenue de la liste
  // triée, vignette de la feuille « Vous l'avez achetée ? », photo de l'ajout au Vault).
  const EXCEPTIONS = new Set([
    "components/piece-tile.tsx",
    "app/(app)/vault-item/new.tsx",
    "components/purchase-question-sheet.tsx",
    "components/wishlist-panel.tsx#noPhoto",
    "app/(app)/(tabs)/profile/index.tsx#vaultThumb",
    // Lot « accueil » : la case de l'historique sans image (l'horloge, aucune photo).
    "components/recent-searches.tsx#tileEmpty",
    // Nouveau look (version 6) : la case d'exemple des Envies vides (un signet dessiné, aucune photo).
    "components/wish-ghost-card.tsx#tile",
  ]);

  // Nouveau look (version 6) : les grilles de publications, de pièces reçues et d'achats sont en 4:5 elles aussi. Leur photo
  // REMPLIT la case (« cover ») : le gris ne se voit que pendant le chargement, jamais en bandes.
  const FILLED = [
    "components/saved-posts-grid.tsx#cell",
    "components/received-pieces.tsx#photo",
    // La vignette de la carte de l'alerte, qui la remplit (1er janvier 2027).
    "components/keep-alert-pop.tsx#thumb",
    "app/(app)/pieces-echangees.tsx#photo",
    "app/(app)/collection-ami.tsx#photo",
    "app/(app)/profil.tsx#cell",
    "app/(app)/post-item/new.tsx#vaultThumb",
    "app/(app)/(tabs)/profile/index.tsx#thumb",
  ];

  it("refusé : aucun nouveau cadre 4:5 sur plinthe hors de piece-tile.tsx (les bandes reviendraient)", () => {
    const found: string[] = [];
    for (const path of sources(SRC)) {
      const source = readFileSync(path, "utf8");
      const file = relative(SRC, path);
      for (const match of source.matchAll(/aspectRatio: 4 \/ 5/g)) {
        const style = enclosingStyle(source, match.index!);
        if (!style.includes("color.plinthe")) continue;
        const name = source.slice(source.lastIndexOf("\n", source.lastIndexOf("{", match.index!)) + 1, source.lastIndexOf("{", match.index!)).trim().replace(/:$/, "");
        if (EXCEPTIONS.has(file) || EXCEPTIONS.has(`${file}#${name}`)) continue;
        found.push(`${file}#${name}`);
      }
    }
    // Refusé : un cadre de plus, ou un cadre d'ici qui aurait disparu sans que cette liste le dise.
    expect([...new Set(found)].sort()).toEqual([...FILLED].sort());
  });

  it("permis (version 6) : les cases 4:5 des grilles, parce que leur photo les remplit ; refusé : une photo « contain » dedans", () => {
    for (const entry of FILLED) {
      const [file, name] = entry.split("#");
      const source = read(join("src", file));
      const photos = source.slice(source.indexOf(`styles.${name}`)).match(/<SpotImage\b[^>]*\/>/g) ?? [];
      expect(photos.length, entry).toBeGreaterThan(0);
      for (const photo of source.match(/<SpotImage\b[^>]*\/>/g)!) expect(photo, entry).toContain('fit="cover"');
    }
  });

  it("permis : l'exception nommée est bien une vignette contenue (refus détectable)", () => {
    // Le détecteur voit bien la vignette de la feuille « Vous l'avez achetée ? » : la règle ne passe pas à vide.
    // (Retours du build 5 : la vignette de la liste triée, l'ancien exemple, a disparu avec la ligne.)
    const sheet = read("src/components/purchase-question-sheet.tsx");
    expect(enclosingStyle(sheet, sheet.indexOf("aspectRatio: 4 / 5"))).toContain("color.plinthe");
    expect(read("src/components/proposal-card.tsx")).not.toContain("aspectRatio: 4 / 5");
  });

  it("les écrans des pièces utilisent PieceTile", () => {
    for (const path of [
      "src/app/(app)/spot/result.tsx",
      "src/components/proposal-card.tsx",
      "src/components/product-frame.tsx",
      "src/app/look.tsx",
      "src/components/wishlist-panel.tsx",
      "src/app/(app)/(tabs)/profile/index.tsx",
    ]) {
      const source = read(path);
      expect(source, path).toContain('import { PieceTile } from "@/components/piece-tile";');
      expect(source, path).toMatch(/<PieceTile\s/);
      // Refusé : plus de cadre étroit de 360 points.
      expect(source, path).not.toContain("maxWidth: 360");
    }
    // La grille des Envies et du Vault : la tuile de grille ; les grandes images : la grande tuile.
    expect(read("src/components/wishlist-panel.tsx")).toContain('<PieceTile variant="grid" size="card"');
    expect(read("src/components/proposal-card.tsx")).toContain('<PieceTile variant="grid" size="card"');
    expect(read("src/components/product-frame.tsx")).toContain('variant="hero"');
    expect(read("src/components/product-frame.tsx")).toContain("maxWidth: size.contentMaxWidth");
    // Nouveau look (version 6) : la fiche d'une envie et celle d'un achat passent toutes les deux par ce cadre ; la photo y
    // est entière, à sa vraie forme (components/hero-photo.tsx), toujours agrandissable.
    for (const path of ["src/app/(app)/envie.tsx", "src/app/(app)/vault-item/[id].tsx"]) {
      const source = read(path);
      expect(source, path).toContain('import { ProductFrame } from "@/components/product-frame";');
      const frame = source.match(/<ProductFrame\s[^>]*\/>/)![0];
      expect(frame, path).toContain("place={");
      expect(frame, path).toMatch(/\senlargeable\s/);
      expect(frame, path).toContain("fullResolution");
      expect(source, path).not.toContain("maxWidth: 360");
    }
    // 30 décembre 2026 : la photo porte aussi la marque d'un achat vérifié (components/verified-mark.tsx) ; le reste ne change pas.
    expect(read("src/components/product-frame.tsx")).toContain('<HeroPhoto hdUri={hdUri} fallbackUri={fallbackUri} edgeColor={edgeColor} frame={frame} place="single" onSize={measured} verified={verified} />');
  });
});

describe("la tuile de pièce (components/piece-tile.tsx)", () => {
  const tile = read("src/components/piece-tile.tsx");

  it("fond : jamais de copie de la photo (ni floue, ni étirée : retours du build 4) ; la couleur des bords donnée, jamais lue par VoiceOver", () => {
    // Refusé : la copie floue et agrandie d'avant, puis les bords prolongés (retirés au build 4, tests/piece-image.test.ts).
    expect(tile).not.toContain("blurRadius");
    expect(tile).not.toContain("transform: [{ scale: 1.2 }]");
    expect(tile).toContain('const background = shown?.kind === "whole-on-color" ? shown.color : null;');
    expect(tile).toContain('<View style={[StyleSheet.absoluteFill, { backgroundColor: background }]} accessible={false} importantForAccessibility="no-hide-descendants" />');
  });

  it("forme : 4:5, coupe aux coins doux en courbe continue, plinthe pendant le chargement", () => {
    expect(tile).toContain("aspectRatio: 4 / 5");
    expect(tile).toContain('overflow: "hidden"');
    expect(tile).toContain('borderCurve: "continuous"');
    expect(tile).toContain("borderRadius: rounded,");
    // Nouveau look (version 6), un rayon par rôle : 18 la grande image, 14 une grille à deux colonnes, 12 à trois, 8 une vignette.
    expect(tile).toContain("hero: tile(radius.photo, color.plinthe)");
    expect(tile).toContain('tile: tile(radius.tile, "transparent")');
    expect(tile).toContain('tileSmall: tile(radius.tileSmall, "transparent")');
    expect(tile).toContain('vignette: tile(radius.vignette, "transparent")');
    // En grille, la plinthe du chargement est posée par l'image elle-même, et s'en va avec l'arrivée de la photo.
    expect(tile).toContain('ground={variant === "grid"}');
    // « Photos vraiment privées » (30 décembre 2026) : la photo, pas son adresse du moment (lib/photo-source.ts), pour ne pas
    // remettre le fond quand l'adresse signée se renouvelle.
    expect(read("src/components/spot-image.tsx")).toContain("ground && (shown === null || loaded.photo !== shown) ? { backgroundColor: color.plinthe } : null");
    expect(tile).not.toContain("maxWidth: 360");
  });

  it("filet très fin posé PAR-DESSUS la photo, dans les deux thèmes (refusé : une bordure de la case, qui ferait un cadre)", () => {
    // Nouveau look (version 6) : le trait garde ses coins à une photo blanche ; à peine visible en sombre (4 %).
    expect(tile).toContain("{variant === \"hero\" && shown === null ? null : edge.box ? <PhotoEdge corner={edge.corner} style={edge.box} /> : <PhotoEdge corner={edge.corner} />}");
    expect(tile).not.toContain("borderWidth");
    const edge = read("src/components/photo-edge.tsx");
    expect(edge).toContain('borderCurve: "continuous", borderWidth: StyleSheet.hairlineWidth, borderColor: color.lisere }');
    expect(edge).toContain('pointerEvents="none"');
    expect(edge).toContain('importantForAccessibility="no-hide-descendants"');
    expect(lightPalette.lisere).toBe("rgba(22, 22, 21, 0.07)");
    expect(darkPalette.lisere).toBe("rgba(244, 243, 239, 0.04)");
    // Recalculé à chaque thème (themedStyles).
    expect(tile).toContain("const styles = themedStyles(() => ({");
  });

  it("premier plan : remplie quand le cadrage le dit (lib/piece-image.ts), sinon la taille honnête, centrée", () => {
    // Retours du build 4 : grille toujours remplie ; grande image selon heroFraming, avec la taille et la couleur du PREMIER
    // affichage (refusé : un cadrage qui changerait quand l'originale ou la couleur arrive).
    expect(tile).toContain('const shown = variant === "grid" ? gridFraming() : (sight?.shown ?? null);');
    expect(tile).not.toMatch(/background \?[^;\n]*TOLERANCE/);
    expect(tile).not.toMatch(/!background[^;\n]*TOLERANCE/);
    // Nouveau look (version 6) : plus de bordure, donc plus de cadre intérieur : la boîte de la photo est mesurée sur la case.
    expect(tile).toContain("const box = heroPhotoBox(sight.natural, frame, shown, PixelRatio.get(), sight.sharperComing);");
    // Version 9 : en grille, la même annonce fait monter la photo dans son cadre (components/rise.tsx).
    expect(tile).toContain('onImageSize={variant === "hero" ? (measured) => setNatural({ uri: imageKey, size: measured }) : emerge?.arrived}');
    // Agrandissable : le libellé est porté une seule fois, par le bouton.
    expect(tile).toContain("accessibilityLabel={enlargeable ? undefined : accessibilityLabel}");
  });

  it("refusé : la taille mesurée oubliée quand la grande image arrive ; permis : une autre vignette repart de zéro", () => {
    const key = tile.match(/const imageKey = ([^;]+);/)![1];
    expect(key).not.toContain("hdUri");
    // La vignette, quelle que soit son adresse signée du moment (lib/photo-source.ts).
    expect(key).toBe("photoKey(fallbackUri)");
    expect(tile).toContain("const naturalSize = natural?.uri === imageKey ? natural.size : null;");
  });

  it("refusé : une couleur différente sous la photo (fine ligne sombre, capture 14 du build 4) ; permis : rien sous la photo", () => {
    // Plus aucune bande : sous la photo, aucun fond (transparent) ; seul le fond de la tuile ou sa couleur unie peut se voir.
    expect(tile).not.toMatch(/foreground = \{[^\n]*color\.plinthe/);
    expect(tile).toContain('if (shown?.kind === "fill") foreground = { style: StyleSheet.absoluteFill, fit: "cover" };');
    // Grande image : sans fond, cachée tant que rien n'est décidé, contenue après le filet de secours.
    expect(tile).toContain('let foreground: { style: StyleProp<ImageStyle>; fit: "contain" | "cover" } = { style: [StyleSheet.absoluteFill, shown === null ? styles.hidden : null], fit: "contain" };');
    // Le fond uni est dessiné sous la photo.
    const drawn = tile.indexOf('{emerge && variant === "grid" ? emerge.layer(image) : image}');
    expect(drawn).toBeGreaterThan(-1);
    expect(tile.indexOf("{ backgroundColor: background }")).toBeLessThan(drawn);
  });

  it("aucune couleur en dur, aucune dépendance nouvelle", () => {
    expect(tile).not.toMatch(/#[0-9A-Fa-f]{3,8}\b/);
    const imports = [...tile.matchAll(/from "([^"]+)"/g)].map((m) => m[1]);
    // Retours du build 4 : expo-image n'y sert plus (plus de copie de la photo autour d'elle).
    expect(imports.filter((name) => !name.startsWith("@/"))).toEqual(["react", "react-native"]);
  });

  it("SpotImage rapporte la taille (et l'adresse) de l'image réellement affichée, sans changer le reste", () => {
    const image = read("src/components/spot-image.tsx");
    // Lot « finitions de l'œil » : l'adresse en plus, copiée dans les bords prolongés de la tuile.
    expect(image).toContain("onImageSize?: (size: ImageNaturalSize, uri: string) => void;");
    expect(image).toContain('const hdOnTop = showHd && current.hd === "loaded";');
    expect(image).toContain("useReportSize(hdOnTop ? current.hdSize : showThumb ? current.thumbSize : null, hdOnTop ? hd : showThumb ? thumb : null, onImageSize);");
    // Les cases qui ne demandent rien ne se redessinent pas au chargement.
    expect(image).toContain("onImageSize || onImageLoadedWithoutSize");
    expect(image).toContain("setLoaded({ photo: shown, size: naturalSize(event.source) });");
    expect(image).not.toContain("onLoad={(event) => setLoaded(");
  });
});

describe("relecture des résultats pour les grandes images", () => {
  const screen = read("src/app/(app)/spot/result.tsx");

  it("fetchSearch à +6 s, +16 s et +34 s, minuteurs et requête arrêtés quand l'écran se ferme", () => {
    expect(screen).toContain("fetchSearch(hdRereadSearchId, controller.signal)");
    expect(screen).toContain("const timers = [setTimeout(reread, 6000), setTimeout(reread, 16000), setTimeout(reread, 34000)];");
    expect(screen).toContain("timers.forEach(clearTimeout);");
    expect(screen).toContain("controller.abort();");
    expect(screen).toContain("const next = withHdImages(current.result, search);");
    // Erreur réseau : ignorée en silence.
    expect(screen).toMatch(/withHdImages[\s\S]{0,400}\.catch\(\(\) => \{\}\);/);
    // Seulement une fois les boutiques arrivées.
    expect(screen).toContain("result && !shopsPending(result) && hdRereadDue(result) ? result.searchId : null");
  });

  it("refusé : fetchSearch de lib/api.ts n'est pas modifié par ce lot (il existe déjà)", () => {
    const api = read("src/lib/api.ts");
    expect(api).toContain("export async function fetchSearch(searchId: string, signal?: AbortSignal): Promise<ProductSearch>");
    // Assemblage des retours du build 3 : d'autres lots (« lecteur ») ajoutent
    // légitimement d'autres fonctions à api.ts ; la relecture de ce lot, elle,
    // se sert de fetchSearch tel qu'il était sur la base (885956c), à l'identique.
    const fetchSearchOf = (source: string) => {
      const start = source.indexOf("export async function fetchSearch(");
      return start < 0 ? null : source.slice(start, source.indexOf("\n}\n", start) + 3);
    };
    let before: string | null = null;
    try {
      before = execFileSync("git", ["show", "885956c:./src/lib/api.ts"], { cwd: MOBILE, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
    } catch {
      // Hors d'un dépôt git complet : la lecture ci-dessus suffit.
    }
    if (before !== null) {
      expect(fetchSearchOf(before)).not.toBeNull();
      expect(fetchSearchOf(api)).toBe(fetchSearchOf(before));
    }
  });
});

describe("la grande carte et l'écran des résultats, resserrés", () => {
  const screen = read("src/app/(app)/spot/result.tsx");
  const bar = read("src/components/result-sort-bar.tsx");

  it("« Plus disponible ? » : visible sur la carte, jamais sous « Plus » ; « Envoyer à un ami » est devenu la case « Envoyer » (croquis 39)", () => {
    const links = screen.slice(screen.indexOf("<View style={styles.quietLinks}>"));
    expect(links.indexOf("<StockReportLink")).toBeGreaterThan(-1);
    expect(links.indexOf("<StockReportLink")).toBeLessThan(links.indexOf("</View>"));
    expect(screen).not.toContain("SendToFriendLink");
    expect(screen).toContain("onPress={handleSend}");
    expect(styleOf(screen, "quietLinks")).toContain('flexDirection: "row", flexWrap: "wrap", justifyContent: "center", columnGap: space.lg');
    // Refusé : dans une feuille ou dans le menu « … ».
    const sheet = read("src/components/result-feedback-sheet.tsx");
    expect(sheet).not.toContain("SendToFriendLink");
    expect(sheet).not.toContain("StockReportLink");
    expect(read("src/components/stock-report-sheet.tsx")).toContain('testID="plus-disponible"');
  });

  // Lot « fidélité aux maquettes » (décision 13) : le décompte passe dans la barre du haut ; la ligne grise ne garde que l'ordre, quand il s'applique.
  it("l'ordre seul sur une ligne grise, seulement quand il s'applique ; le décompte en titre de la barre", () => {
    expect(screen.match(/style=\{styles\.count\}/g)).toHaveLength(1);
    expect(screen).toContain("{wordsLine ? <Text style={styles.count}>{wordsLine}</Text> : null}");
    expect(screen).not.toContain('wordsLine].filter(Boolean).join(" · ")');
    expect(styleOf(screen, "count")).toContain("marginBottom: space.xs");
    // Croquis 29 (16 décembre 2026) : avec la pastille « prix · Voir chez … » de la barre.
    expect(screen).toContain("renderNav(t.result.count(total, null), t.result.count(total, result.query), buyPill)");
  });

  it("refusé : la note d'ordre coupée par une limite de lignes (petit écran, grand texte)", () => {
    const tag = screen.slice(screen.indexOf("<Text style={styles.count}"), screen.indexOf(">", screen.indexOf("<Text style={styles.count}")) + 1);
    expect(tag).not.toContain("numberOfLines");
    expect(tag).toBe("<Text style={styles.count}>");
  });

  it("rythme de la grande carte et de la grille", () => {
    // Lot « finitions de l'œil » : resserré (8 au lieu de 12) pour que la rangée d'actions tienne sans défiler.
    // Point 64 des retours du build 11 : avec la galerie, la bande de ses points (16) passe avant le surtitre.
    expect(styleOf(screen, "rankLabel")).toContain("marginTop: PIECE_GALLERY ? GALLERY_DOTS_BAND : space.sm");
    // Lot « fidélité aux maquettes » : « Voir chez … » de 52, la rangée d'actions soudée (sans écart), les marges du titre sur sa ligne.
    // Charte d'homogénéité (R9, 16 décembre 2026) : « Voir chez … » est le bouton principal commun (50 pt au moins).
    expect(styleOf(screen, "primary")).toContain("marginTop: 12");
    // Version 9 : à l'arrivée d'une recherche, le bouton monte à sa place (components/rise.tsx) ; sa mesure est la même.
    expect(screen).toContain("<Rise active={arriving} order={2} delay={ARRIVAL_RISE_MS} style={styles.primary} ref={keepToastClear} onLayout={measureBuyButton}>");
    expect(styleOf(screen, "actions")).toContain("marginTop: space.sm");
    expect(styleOf(screen, "actions")).not.toContain("gap:");
    expect(styleOf(screen, "sectionHead")).toContain("marginTop: space.lg, marginBottom: 12");
    expect(styleOf(screen, "sectionTitle")).not.toContain("marginTop");
    expect(styleOf(screen, "grid")).toContain("rowGap: space.md");
    expect(styleOf(screen, "quietLink")).toContain("marginTop: 0");
  });

  it("barre de tri : résumé seul, puis les deux pastilles sur une ligne ; testID conservés", () => {
    // Lot « finitions de l'œil » : resserrée (4 au lieu de 12), sans marge au-dessus des pastilles. Retours du build 4 :
    // les 4 points sont passés sous la ligne grise (la rangée de pastilles, collée en haut, n'a aucune marge).
    expect(styleOf(bar, "infoLine")).toContain("marginBottom: space.xs");
    expect(styleOf(bar, "bar")).not.toContain("marginBottom");
    expect(styleOf(bar, "filters")).not.toContain("marginTop");
    // Lot « finitions de l'œil » : une seule rangée qui défile sur le côté (refusé : une pastille seule sur une deuxième rangée).
    expect(styleOf(bar, "filters")).toContain('flexDirection: "row", alignItems: "center", gap: space.sm');
    expect(styleOf(bar, "filters")).not.toContain("flexWrap");
    expect(bar).toContain('<ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters} testID="sort-chips" scrollsToTop={false} showsVerticalScrollIndicator={false}>');
    expect(bar).not.toContain("stockLine");
    for (const id of ['testID="result-sort-bar"', 'testID="with-price-only"', 'testID="in-stock-only"', 'testID="price-summary"']) expect(bar).toContain(id);
    expect(screen).toContain('testID="verdict-place"');
  });

  it("carte de la grille : « Boutique connue » et « En stock » côte à côte quand ça tient", () => {
    const card = read("src/components/proposal-card.tsx");
    expect(styleOf(card, "marks")).toContain('flexDirection: "row", flexWrap: "wrap", columnGap: space.md');
    // Retours du build 5 : la vignette de la ligne triée (rowImage) a disparu ; plus qu'une carte.
    expect(card).not.toContain("rowImage");
  });
});

describe("zones tactiles intactes", () => {
  it("44 points pour les segments, les pastilles, les liens ; aucun hitSlop ajouté", () => {
    const bar = read("src/components/result-sort-bar.tsx");
    // Lot « fidélité aux maquettes » : la pastille du tri et les filtres, des pastilles de 32 dans une zone de 44.
    expect(styleOf(bar, "chipZone")).toContain("minHeight: size.touchTarget");
    // Charte d'homogénéité (R23, 16 décembre 2026) : la zone pâlit au toucher (l'appui commun).
    expect(bar.match(/style=\{\(\{ pressed \}\) => \[styles\.chipZone, pressed \? pressedStyle : null\]\}/g)).toHaveLength(3);
    // Relecture du lot : grand texte, la pastille grandit et passe à la ligne ; refusé : une hauteur fixe, un libellé coupé.
    expect(styleOf(bar, "chip")).toContain("minHeight: 32,");
    expect(styleOf(bar, "chip")).not.toMatch(/\bheight: 32/);
    // Point 59 (recette du build 12) : aux tailles d'accessibilité, la pastille rétrécie coupait son libellé au milieu du
    // mot (« Pertin / ence ») ; elle garde désormais sa largeur naturelle et la rangée défile sur le côté.
    expect(styleOf(bar, "chipZone")).toContain("flexShrink: 0");
    expect(styleOf(bar, "chipZone")).not.toContain("maxWidth");
    expect(styleOf(bar, "chipLabel")).toContain("flexShrink: 0");
    expect(bar).not.toMatch(/styles\.chipLabel[^>]*numberOfLines/);
    expect(read("src/components/proposal-card.tsx")).toMatch(/shopLink: \{ minHeight: size\.touchTarget/);
    for (const path of ["src/components/stock-report-sheet.tsx", "src/components/spot-corrections.tsx"]) {
      expect(read(path), path).toMatch(/minHeight: (44|size\.touchTarget)/);
    }
    const publish = read("src/app/(app)/post-item/new.tsx");
    // Nouveau look (version 6) : « Une photo | Une pièce de mes achats » prend les onglets communs, des mots dans une zone de
    // 44 pt de haut et de large (components/text-tabs.tsx).
    expect(publish).toMatch(/<TextTabs\s+gutter=\{0\}\s+label=\{t\.publish\.modeLabel\}/);
    expect(styleOf(read("src/components/text-tabs.tsx"), "tab")).toContain("minHeight: size.touchTarget, minWidth: size.touchTarget");
    // Refusé : un hitSlop dans les fichiers resserrés par ce lot (non géré sur le site).
    for (const path of ["src/components/result-sort-bar.tsx", "src/components/proposal-card.tsx", "src/components/piece-tile.tsx", "src/components/product-frame.tsx"]) {
      expect(read(path), path).not.toContain("hitSlop");
    }
  });
});

describe("écran « Nouvelle publication », resserré", () => {
  const publish = read("src/app/(app)/post-item/new.tsx");

  it("case vide pleine de 168 points au moins ; avec une photo, le carré d'avant, coins doux", () => {
    const empty = styleOf(publish, "photoEmpty");
    // Nouveau look (version 6) : un fond gris plein, plus de pointillé ; la case grandit avec un très grand texte.
    expect(empty).toContain("minHeight: 168");
    expect(empty).not.toContain("borderStyle");
    expect(empty).toContain("backgroundColor: color.plinthe");
    expect(empty).not.toContain("aspectRatio");
    expect(styleOf(publish, "photo")).toContain("aspectRatio: 1");
    expect(styleOf(publish, "photo")).toContain("borderRadius: radius.photo");
    // Charte d'homogénéité (R23) : la case pâlit quand on la touche, comme tout ce qui se touche.
    expect(publish).toContain("style={withPressed(styles.photoEmpty)}");
    expect(publish).toContain("style={withPressed([styles.photo, { width: photoWidth }])} onPress={handlePickPhoto}");
  });

  it("marges : 8 en haut, 16 sous les modes, 8 avant les lignes, 24 avant « Publier »", () => {
    expect(styleOf(publish, "body")).toContain("paddingTop: space.sm");
    expect(styleOf(publish, "modes")).toContain("marginBottom: space.md");
    // Nouveau look (version 6) : la légende est posée sur la page, sans cadre ni marge à elle (le champ a ses 15 points) ;
    // « Identifier une pièce », « Identifier des personnes » et la visibilité sont des lignes, plus des titres.
    expect(publish).toMatch(/label=\{t\.publish\.captionPlaceholder\}[\s\S]{0,300}\n\s+bare\n/);
    expect(styleOf(publish, "lines")).toContain("marginTop: space.sm");
    expect(styleOf(publish, "publish")).toContain("marginTop: space.lg");
  });
});

describe("coins doux partout où une pièce s'affiche", () => {
  const cases: Array<[string, string, string]> = [
    // Charte d'homogénéité (R27, 16 décembre 2026) : UN rayon pour toutes les vignettes (radius.thumb).
    ["src/components/purchase-question-sheet.tsx", "thumb", "radius.thumb"],
    // Nouveau look (version 6) : un rayon par rôle. 14 : une photo sur deux colonnes, une couverture ; 12 : sur trois colonnes ;
    // 8 : une petite image dans une ligne ; 18 : une grande photo ; 20 : une photo dans une conversation, comme les bulles.
    ["src/components/received-pieces.tsx", "photo", "radius.tile"],
    ["src/app/(app)/pieces-echangees.tsx", "photo", "radius.tile"],
    ["src/app/(app)/collection-ami.tsx", "photo", "radius.tileSmall"],
    ["src/components/video-products.tsx", "thumb", "radius.thumb"],
    ["src/components/moderation-item.tsx", "postImage", "radius.tileSmall"],
    ["src/components/moderation-item.tsx", "itemImage", "radius.vignette"],
    ["src/components/spot-entry.tsx", "thumb", "radius.thumb"],
    ["src/app/(app)/post-item/new.tsx", "vaultThumb", "radius.tileSmall"],
    // Les photos choisies ont grandi (une bande à faire défiler, plus des cases de 60) : l'arrondi des grandes photos.
    ["src/app/(app)/post-item/new.tsx", "photo", "radius.photo"],
    ["src/components/friend-collections.tsx", "cover", "radius.tile"],
    // La photo d'une envie et celle d'une publication dans un message : une seule vue pour les deux.
    ["src/components/message-photo.tsx", "photo", "radius.bubble"],
    ["src/components/saved-posts-grid.tsx", "cell", "radius.tileSmall"],
    ["src/app/(app)/profil.tsx", "cell", "radius.tileSmall"],
    ["src/app/(app)/(tabs)/profile/index.tsx", "thumb", "radius.tileSmall"],
    ["src/components/post-card.tsx", "media", "radius.photo"],
    ["src/components/post-carousel.tsx", "frame", "radius.photo"],
    // Retours du build 11 (point 9) : la silhouette d'une publication du Fil est partie (la roue commune la remplace) ;
    // la publication elle-même garde son arrondi (components/post-card.tsx, ci-dessus).
    ["src/app/(app)/spot/video.tsx", "previewBox", "radius.piece"],
    // Build 9 : l'écran des moments de l'analyse d'un lien est retiré ; le cadre du lecteur officiel prend sa place.
    ["src/components/official-stage.tsx", "clip", "radius.piece"],
    ["src/components/video-scrubber.tsx", "strip", "radius.piece"],
    ["src/components/image-unavailable.tsx", "frame", "radius.photo"],
  ];

  it.each(cases)("%s (%s) : %s, courbe continue, l'image suit l'arrondi", (path, name, token) => {
    const style = styleOf(read(path), name);
    expect(style).toContain(`borderRadius: ${token},`);
    expect(style).toContain('borderCurve: "continuous"');
    // Refusé : le coin presque carré d'avant.
    expect(style).not.toContain("radius.sm");
  });

  it("nouveau look (version 6) : un rayon par rôle, et les vignettes passées à la tuile ou à la photo communes gardent leurs coins doux", () => {
    expect([radius.vignette, radius.tileSmall, radius.tile, radius.photo, radius.bubble]).toEqual([8, 12, 14, 18, 20]);
    // « Joindre une envie » : la tuile de grille, plus une vignette à elle.
    expect(read("src/components/wish-picker.tsx")).toContain('<PieceTile variant="grid" corner="tile" size="card"');
    // Une envie, une publication dans un message : la même photo, plus un cadre chacune.
    expect(read("src/components/message-wish-card.tsx")).toContain("<MessagePhoto hdUri={card.imageUrl} uri={card.imageThumbUrl}");
    // 30 décembre 2026 : un essai publié y garde le cadre du Fil et « Image générée par IA » (tests/avis-fil.test.ts).
    expect(read("src/components/message-post-card.tsx")).toContain("<MessagePhoto uri={card.thumbUrl} tryon={card.tryon} />");
  });

  it("l'image coupée à l'arrondi là où il manquait (publication du fil, vignettes)", () => {
    expect(styleOf(read("src/components/post-card.tsx"), "media")).toContain('overflow: "hidden"');
    expect(styleOf(read("src/components/spot-entry.tsx"), "thumb")).toContain('overflow: "hidden"');
    expect(styleOf(read("src/components/moderation-item.tsx"), "postImage")).toContain('overflow: "hidden"');
  });
});

// Lot « couleur des bords » : chaque tuile de pièce des écrans qui montrent
// une proposition, une envie ou une pièce du Vault reçoit la couleur des
// bords mesurée par le serveur (la tuile la vérifie : edgeBackground).
describe("couleur des bords transmise à chaque tuile", () => {
  const cases: [string, string][] = [
    ["src/app/(app)/spot/result.tsx", "edgeColor={piece.edgeColor}"],
    ["src/components/proposal-card.tsx", "edgeColor={piece.edgeColor}"],
    // Fluidité (30 décembre 2026) : `shown`, la fiche lue ou, en attendant, ce que la grille en montrait (sa couleur comprise).
    ["src/app/(app)/envie.tsx", "edgeColor={shown.edgeColor}"],
    ["src/app/(app)/vault-item/[id].tsx", "edgeColor={shown.edgeColor}"],
    ["src/components/wishlist-panel.tsx", "edgeColor={item.edgeColor}"],
    ["src/app/(app)/(tabs)/profile/index.tsx", "edgeColor={item.edgeColor}"],
    // Assemblage : la tuile de l'historique de l'accueil (lot « accueil »).
    ["src/components/recent-searches.tsx", "edgeColor={piece.edgeColor}"],
  ];

  it.each(cases)("%s : chaque PieceTile ou ProductFrame reçoit %s", (path, prop) => {
    const source = read(path);
    const tiles = source.match(/<(PieceTile|ProductFrame)\b[^>]*\/>/g) ?? [];
    expect(tiles.length, path).toBeGreaterThan(0);
    for (const tile of tiles) expect(tile, path).toContain(prop);
  });

  it("le cadre d'une envie transmet la couleur à la tuile ; les envies de la liste la reçoivent du serveur", () => {
    const frame = read("src/components/product-frame.tsx");
    expect(frame).toContain("edgeColor?: string | null;");
    expect(frame).toContain("edgeColor={edgeColor}");
    expect(read("src/api/client.ts")).toContain("edgeColor: row.edgeColor ?? null,");
  });

  it("« Changer la photo » : refusé, garder la couleur de l'ancienne vignette ; permis, la réponse du serveur (copie floue de la nouvelle photo sinon)", () => {
    const source = read("src/app/(app)/vault-item/[id].tsx");
    const change = source.slice(source.indexOf("async function handleChangePhoto"), source.indexOf("function startEdit()"));
    expect(change).toContain("const { edgeColor: _oldEdgeColor, ...rest } = current;");
    expect(change).toContain("return { ...rest, ...updated };");
    expect(change).not.toContain("{ ...current, ...updated }");
  });

  it("refusé : une valeur qui n'est pas « #rrggbb » ne colore jamais la tuile (copie floue)", () => {
    expect(read("src/lib/piece-image.ts")).toContain("/^#[0-9A-Fa-f]{6}$/.test(value)");
  });
});
