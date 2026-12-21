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
  it("« + Nouvelle » d'abord, puis une carte de 92 points par collection (2 × 2 vignettes, nom, nombre) ; « Tout voir › »", () => {
    expect(row).toContain("export const COLLECTION_CARD_SIZE = 92;");
    expect(row.indexOf('testID="rangee-nouvelle-collection"')).toBeLessThan(row.indexOf("{collections.map((collection) => {"));
    expect(row).toContain("accessibilityLabel={t.collections.newCollection}");
    expect(row).toContain("{t.collections.newShort}");
    expect(row).toContain("accessibilityLabel={t.collections.openCollection(collection.name, collection.itemCount)}");
    expect(row).toContain("{t.collections.itemCount(collection.itemCount)}");
    expect(row).toContain("Array.from({ length: COLLECTION_COVER_CELLS }");
    // Une case sans image reste unie : jamais une image sans adresse.
    expect(row).toMatch(/urls\[index\] \? \(\s*<FadeInImage key=\{index\} source=\{\{ uri: urls\[index\] \}\}/);
    // « Tout voir › » : le bouton commun (texte seul, R9), nommé pour VoiceOver ; seulement s'il y a des collections.
    expect(row).toMatch(/collections\.length > 0 \? \(\s*<Button variant="tertiary" size="compact" label=\{t\.collections\.seeAll\} accessibilityLabel=\{t\.collections\.seeAllLabel\}/);
    // Une rangée qui défile de côté, sans barre de défilement (retour du build 11 n° 18), qui ne remonte pas à l'heure.
    expect(row).toContain("showsHorizontalScrollIndicator={false}");
    expect(row).toContain("showsVerticalScrollIndicator={false}");
    expect(row).toContain("scrollsToTop={false}");
    // Le nom se coupe en très grand texte, la carte garde sa largeur.
    expect(row).toMatch(/<Text style=\{styles\.name\} numberOfLines=\{1\}>/);
  });

  it("aucune couleur écrite en dur ; le rayon commun des vignettes (R27) ; ce qui se touche pâlit (R23)", () => {
    expect(row).not.toMatch(/#[0-9A-Fa-f]{3,8}\b|rgba?\(/);
    expect(row).toContain("borderRadius: radius.thumb,");
    expect(row.match(/style=\{withPressed\(styles\.card\)\}/g)).toHaveLength(2);
  });

  it("rien de nouveau côté serveur : la première page de chaque collection (l'appel d'aujourd'hui), ou la liste déjà lue", () => {
    expect(row).toContain("getCollectionWishlist(collection.id)");
    expect(row).toContain("cachedWishlist<{ imageUrl: string }>(userId, collection.id)");
    expect(row).toContain("const wanted = collections.slice(0, COLLECTION_COVERS_READ_MAX);");
  });

  it("le panneau : la rangée en tête (Profil et puce Pièces), jamais dans la puce Collections ni sur des Envies vides sans collection", () => {
    expect(panel).toContain(
      "!onlyCollections && collectionsAvailable.enabled && collections !== null && !loading && (hasItems || collections.length > 0) ? collections : null;"
    );
    // En tête, juste sous l'en-tête du profil, avant l'entrée d'Enregistrements.
    expect(panel.indexOf("{collectionsRow ? (")).toBeGreaterThan(panel.indexOf("{profileHeader ? <View style={styles.profileHeader}>{profileHeader}</View> : null}"));
    expect(panel.indexOf("{collectionsRow ? (")).toBeLessThan(panel.indexOf('testID="entree-enregistrements"'));
    // « + Nouvelle » : la feuille d'aujourd'hui ; une carte, ou « Tout voir », la puce Collections d'Enregistrements.
    expect(panel).toContain("onCreate={() => setCreating(true)}");
    expect(panel).toContain("onOpen={(collection) => openCollection(collection.id)}");
    expect(panel).toContain("onSeeAll={() => openCollection(null)}");
    expect(panel).toContain('else router.push(collectionId ? savedCollectionRoute(collectionId) : savedHubRoute("collections"));');
    // Créée depuis la rangée : la grille garde toutes les envies (seule la puce Collections choisit la nouvelle).
    expect(panel).toContain("if (onlyCollections) choose(collection.id);");
  });

  it("les textes, dans les deux langues", () => {
    expect([fr.collections.rowTitle, fr.collections.newShort, fr.collections.seeAll]).toEqual(["Mes collections", "Nouvelle", "Tout voir\u00a0›"]);
    expect([en.collections.rowTitle, en.collections.newShort, en.collections.seeAll]).toEqual(["My collections", "New", "See all\u00a0›"]);
    expect(fr.collections.seeAllLabel).toBe("Voir toutes vos collections");
  });
});
