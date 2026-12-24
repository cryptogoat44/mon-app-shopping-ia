import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import { COLLECTION_COVER_CELLS, COLLECTION_COVERS_READ_MAX, collectionCoverUrls } from "../src/lib/collection-covers";

// Croquis 57 « Les Collections dans Envies » (validé par le fondateur le 16 décembre 2026 ; retour du build 11 n° 13 :
// les Collections ne sont plus faciles d'accès, « un accès visible mais discret ») : la rangée « Mes collections » en
// haut des Envies. Pas de rendu de composants ici (vitest.config.ts) : l'affichage se vérifie en lisant les fichiers.
const read = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");
const row = read("components/wishlist-collections-row.tsx");
const panel = read("components/wishlist-panel.tsx");

describe("croquis 57 : les vignettes d'une collection", () => {
  it("les images des premières envies, quatre au plus, sans case vide ni adresse vide", () => {
    expect(COLLECTION_COVER_CELLS).toBe(4);
    const items = ["a", "", "  ", "b", "c", "d", "e"].map((imageUrl) => ({ imageUrl }));
    expect(collectionCoverUrls(items)).toEqual(["a", "b", "c", "d"]);
    expect(collectionCoverUrls([{ imageUrl: null }, {}])).toEqual([]);
    expect(collectionCoverUrls([])).toEqual([]);
    // Jamais des dizaines d'appels d'un coup : seules les premières collections de la rangée sont lues.
    expect(COLLECTION_COVERS_READ_MAX).toBeLessThanOrEqual(12);
  });
});

describe("croquis 57 : la rangée « Mes collections » en haut des Envies", () => {
  it("« + Nouvelle » d'abord, puis une couverture de 64 points de haut par collection (ses premières photos côte à côte, nom, nombre) ; « Tout voir »", () => {
    expect(row).toContain("export const COLLECTION_COVER_HEIGHT = 64;");
    // Deux photos en 4:5 au moins (104 points), plus large quand le nom l'est : le nom est lu en entier (13 points).
    expect(row).toContain("const CELL_WIDTH = Math.round((COLLECTION_COVER_HEIGHT * 4) / 5);");
    expect(row).toContain("const COVER_MIN_WIDTH = 2 * CELL_WIDTH + COLLECTION_COVER_GAP;");
    expect(row).toContain("const width = Math.max(COVER_MIN_WIDTH, captionTextWidth(name, font.caption, fontScale));");
    expect(row).toContain("cover: { height: COLLECTION_COVER_HEIGHT, minWidth: COVER_MIN_WIDTH,");
    expect(row).toContain("newCover: { height: COLLECTION_COVER_HEIGHT, minWidth: COLLECTION_COVER_HEIGHT,");
    expect(row.indexOf('testID="rangee-nouvelle-collection"')).toBeLessThan(row.indexOf("{collections.map((collection) => {"));
    expect(row).toContain("accessibilityLabel={t.collections.newCollection}");
    expect(row).toContain("{t.collections.newShort}");
    expect(row).toContain("accessibilityLabel={t.collections.openCollection(collection.name, collection.itemCount)}");
    // Le nombre écrit : « 3 envies », ou « Vide ».
    expect(row).toContain("{collectionCount(collection)}");
    expect(read("lib/collections.ts")).toContain("return collection.itemCount === 0 ? t.collections.itemCountNone : t.collections.itemCount(collection.itemCount);");
    // Autant de photos qu'il en tient, quatre au plus, et jamais plus que d'images lues : pas de case vide à côté d'elles.
    expect(row).toContain("return Math.min(COLLECTION_COVER_CELLS, Math.max(2,");
    expect(row).toContain("const cells = Math.max(1, Math.min(urls.length || 1, cellsFor(collection.name, fontScale)));");
    expect(row).toContain("Array.from({ length: cells }, (_, index) =>");
    // Une case sans image reste unie : jamais une image sans adresse.
    expect(row).toMatch(/urls\[index\] \? \(\s*<FadeInImage key=\{index\} source=\{\{ uri: urls\[index\] \}\}/);
    // « Tout voir » : le mot du titre commun (components/section-title.tsx, 44 pt sous le doigt), nommé pour VoiceOver ;
    // seulement s'il y a des collections.
    expect(row).toContain('action={collections.length > 0 ? { label: t.collections.seeAll, accessibilityLabel: t.collections.seeAllLabel, onPress: onSeeAll, testID: "collections-tout-voir" } : undefined}');
    const title = read("components/section-title.tsx");
    expect(title).toContain('<Pressable onPress={action.onPress} style={withPressed([styles.side, styles.zone])} accessibilityRole="button" accessibilityLabel={action.accessibilityLabel ?? action.label} testID={action.testID}>');
    expect(title).toContain('zone: { minHeight: size.touchTarget, justifyContent: "center" },');
    // Une rangée qui défile de côté, sans barre de défilement (retour du build 11 n° 18), qui ne remonte pas à l'heure.
    expect(row).toContain("showsHorizontalScrollIndicator={false}");
    expect(row).toContain("showsVerticalScrollIndicator={false}");
    expect(row).toContain("scrollsToTop={false}");
    // Le nom ne se coupe que s'il est plus large que l'écran (très grand texte).
    expect(row).toContain("const cardMaxWidth = frameInnerWidth(windowWidth, { maxWidth: PROFILE_GRID_MAX_WIDTH });");
    expect(row).toMatch(/<Text style=\{styles\.name\} numberOfLines=\{1\}>/);
  });

  it("aucune couleur écrite en dur ; le rayon commun des vignettes (R27) ; ce qui se touche pâlit (R23)", () => {
    expect(row).not.toMatch(/#[0-9A-Fa-f]{3,8}\b|rgba?\(/);
    // Version 6 : l'arrondi des tuiles de pièce (14), sur les couvertures et sur « Nouvelle ».
    expect(row.match(/borderRadius: radius\.tile,/g)).toHaveLength(2);
    expect(row.match(/<Pressable\b/g)).toHaveLength(2);
    expect(row).toContain("<Pressable onPress={onCreate} style={withPressed()}");
    expect(row).toContain("style={withPressed({ maxWidth: cardMaxWidth })}");
  });

  it("rien de nouveau côté serveur : la première page de chaque collection (l'appel d'aujourd'hui), ou la liste déjà lue", () => {
    expect(row).toContain("getCollectionWishlist(collection.id)");
    expect(row).toContain("cachedWishlist<{ imageUrl: string }>(userId, collection.id)");
    // Douze au plus dans la rangée (« Tout voir » en lit douze autres à mesure que sa liste descend).
    expect(row).toContain("max: number = COLLECTION_COVERS_READ_MAX): ReadonlyMap<string, string[]> {");
    expect(row).toContain("const wanted = collections.slice(0, max);");
    expect(row).toContain("const covers = useCollectionCovers(userId, collections);");
    expect(read("components/collections-grid.tsx")).toContain("onEndReached={() => setCoversRead((read) => (total !== null && read < total ? read + COLLECTION_COVERS_READ_MAX : read))}");
  });

  it("le panneau : la rangée en tête (Profil et onglet Pièces), jamais dans une collection ouverte ni sur des Envies vides sans collection", () => {
    expect(panel).toContain(
      "!inOneCollection && collectionsAvailable.enabled && collections !== null && !loading && (hasItems || collections.length > 0) ? collections : null;"
    );
    // En tête, juste sous l'en-tête du profil, avant l'entrée d'Enregistrements.
    expect(panel.indexOf("{collectionsRow ? (")).toBeGreaterThan(panel.indexOf("{profileHeader ? <View style={styles.profileHeader}>{profileHeader}</View> : null}"));
    expect(panel.indexOf("{collectionsRow ? (")).toBeLessThan(panel.indexOf('testID: "entree-enregistrements"'));
    // « + Nouvelle » : la feuille d'aujourd'hui ; une couverture ouvre l'écran de la collection ; « Tout voir », l'onglet
    // Collections d'Enregistrements (sur place quand on y est déjà).
    expect(panel).toContain("onCreate={() => setCreating(true)}");
    expect(panel).toContain("onOpen={(collection) => router.push(savedCollectionRoute(collection.id))}");
    expect(panel).toContain('onSeeAll={() => (onSeeAllCollections ? onSeeAllCollections() : router.push(savedHubRoute("collections")))}');
    // Créée depuis la rangée : la grille garde toutes les envies (seule une collection ouverte passe à la nouvelle).
    expect(panel).toContain("if (inOneCollection) choose(collection.id);");
  });

  it("les textes, dans les deux langues", () => {
    expect([fr.collections.rowTitle, fr.collections.newShort, fr.collections.seeAll]).toEqual(["Mes collections", "Nouvelle", "Tout voir"]);
    expect([en.collections.rowTitle, en.collections.newShort, en.collections.seeAll]).toEqual(["My collections", "New", "See all"]);
    expect(fr.collections.seeAllLabel).toBe("Voir toutes vos collections");
  });
});
