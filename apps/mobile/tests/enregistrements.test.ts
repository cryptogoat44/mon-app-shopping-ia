import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import { setActiveLocale } from "../src/i18n";
import { SAVED_SECTIONS, availableSections, openedCollection, parseSavedHubParams, savedCollectionRoute, savedHubRoute, savedSectionLabel, shownSection } from "../src/lib/saved-hub";
import { savedListRoute } from "../src/lib/saved-posts";

// Croquis 40 « Un seul endroit pour ce qu'on garde » (validé par le fondateur le 16 décembre 2026 ; analyse
// « expérience », point 19) : Enregistrements, ouvert depuis Profil › Envies, avec les puces Pièces · Publications ·
// Collections · Reçues ; les anciennes adresses y mènent ; une seule entrée vers chaque chose gardée. Logique pure, et
// lecture du code des écrans (aucun rendu).

const SRC = join(__dirname, "../src");
/** Code sans ses commentaires. */
const code = (path: string) =>
  readFileSync(join(SRC, path), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");

const SUMMER = "3f1d2c4b-5a69-4788-9abc-def012345678";

afterEach(() => setActiveLocale("fr"));

describe("l'adresse d'Enregistrements", () => {
  it("une puce par sorte de chose gardée, dans l'ordre du croquis", () => {
    expect(SAVED_SECTIONS).toEqual(["pieces", "posts", "collections", "received"]);
    setActiveLocale("fr");
    expect(SAVED_SECTIONS.map(savedSectionLabel)).toEqual(["Pièces", "Publications", "Collections", "Reçues"]);
    setActiveLocale("en");
    expect(SAVED_SECTIONS.map(savedSectionLabel)).toEqual(["Pieces", "Posts", "Collections", "Received"]);
  });

  it("aller et retour : chaque puce a son adresse ; Pièces par défaut ; une collection ouvre ses publications", () => {
    expect(savedHubRoute()).toEqual({ pathname: "/enregistrements", params: { section: "pieces" } });
    for (const section of SAVED_SECTIONS) expect(parseSavedHubParams(savedHubRoute(section).params)).toEqual({ section, collectionId: null });
    expect(savedHubRoute("received")).toEqual({ pathname: "/enregistrements", params: { section: "recues" } });
    expect(savedHubRoute("posts", SUMMER)).toEqual({ pathname: "/enregistrements", params: { section: "publications", collection: SUMMER } });
    expect(parseSavedHubParams({ collection: SUMMER.toUpperCase() })).toEqual({ section: "posts", collectionId: SUMMER });
    // Les publications enregistrées (signet d'une publication, menu d'une collection) mènent à la même adresse.
    expect(savedListRoute()).toEqual(savedHubRoute("posts"));
    expect(savedListRoute(SUMMER)).toEqual(savedHubRoute("posts", SUMMER));
  });

  it("refusé : une section inconnue (Pièces à la place) ; un identifiant de collection qui n'en est pas un (rien n'est demandé)", () => {
    expect(parseSavedHubParams({})).toEqual({ section: "pieces", collectionId: null });
    expect(parseSavedHubParams({ section: "../profil" })).toEqual({ section: "pieces", collectionId: null });
    expect(parseSavedHubParams({ section: ["recues"] })).toEqual({ section: "pieces", collectionId: null });
    expect(parseSavedHubParams({ collection: "../profil" })).toBeNull();
    expect(parseSavedHubParams({ collection: ["a", "b"] })).toBeNull();
    // Croquis 57 : une collection à ouvrir dans la puce Collections ; ailleurs, ou un identifiant douteux : aucune.
    expect(savedCollectionRoute(SUMMER)).toEqual({ pathname: "/enregistrements", params: { section: "collections", id: SUMMER } });
    expect(parseSavedHubParams(savedCollectionRoute(SUMMER).params)).toEqual({ section: "collections", collectionId: null });
    expect(openedCollection(savedCollectionRoute(SUMMER.toUpperCase()).params)).toBe(SUMMER);
    expect(openedCollection({ section: "pieces", id: SUMMER })).toBeNull();
    expect(openedCollection({ section: "collections", id: "../profil" })).toBeNull();
    expect(openedCollection({ section: "collections" })).toBeNull();
  });

  it("les puces que le serveur permet : Publications avec 0048, Collections avec 0033 ; sinon, Pièces", () => {
    expect(availableSections({ enabled: true, savedPosts: true })).toEqual(["pieces", "posts", "collections", "received"]);
    expect(availableSections({ enabled: true })).toEqual(["pieces", "collections", "received"]);
    expect(availableSections({ enabled: false, savedPosts: true })).toEqual(["pieces", "received"]);
    expect(shownSection("posts", ["pieces", "received"])).toBe("pieces");
    expect(shownSection("received", ["pieces", "received"])).toBe("received");
  });

  it("les textes : les deux langues, mêmes clés, même ordre ; « vous »", () => {
    expect(Object.keys(en.savedHub)).toEqual(Object.keys(fr.savedHub));
    expect(fr.savedHub.title).toBe("Enregistrements");
    expect(en.savedHub.title).toBe("Saved");
    expect(fr.savedHub.entryHint).toBe("Vos pièces, publications enregistrées, collections et pièces reçues.");
    expect(fr.savedHub.collectionsEmptyTitle).toBe("Aucune collection pour l'instant");
    // La section vient avec celle des pièces reçues (la fin des catalogues est réservée à l'ordre des lots).
    for (const catalog of [fr, en]) {
      const keys = Object.keys(catalog);
      expect(keys.indexOf("savedHub")).toBe(keys.indexOf("received") + 1);
    }
  });
});

describe("l'écran : un écran poussé, une rangée de puces, les écrans d'avant réunis", () => {
  const hub = code("app/(app)/enregistrements.tsx");

  it("la barre commune des écrans poussés, titre à gauche (croquis 40) ; les puces compactes communes, une seule rangée", () => {
    expect(hub).toContain('<PushedHeader onBack={onBack} title={t.savedHub.title} align="leading" />');
    expect(hub).toContain("const onBack = () => (router.canGoBack() ? router.back() : router.replace(\"/profile\"));");
    const chips = hub.slice(hub.indexOf("<ScrollView horizontal"), hub.indexOf("</ScrollView>"));
    expect(chips).toContain("<SegmentedChoice");
    expect(chips).toContain("compact");
    expect(chips).toContain("label={t.savedHub.chipsLabel}");
    expect(chips).toContain("options={sections.map((value) => ({ value, label: savedSectionLabel(value) }))}");
  });

  it("chaque puce : le panneau des Envies (Pièces, Collections), la grille des publications, les pièces reçues", () => {
    expect(hub).toMatch(/<WishlistPanel\s+key="pieces"\s+place="pieces"\s+news=\{news\}\s+onSearchChange=\{setSearching\}\s+scrollProps=\{scrollProps\}\s+onOpenCollection=\{/);
    // Croquis 57 (validé par le fondateur le 16 décembre 2026) : la puce Collections s'ouvre sur la collection touchée
    // dans la rangée « Mes collections » des Envies (« ?section=collections&id=… »), sinon sur la première.
    expect(hub).toContain('<WishlistPanel key={`collections-${collectionToOpen ?? ""}`} place="collections" initialCollectionId={collectionToOpen} news={news} onSearchChange={setSearching} scrollProps={scrollProps} />');
    expect(hub).toContain("const openCollection = openedCollection(params);");
    // Depuis la puce Pièces, une carte de la rangée passe sur place à la puce Collections (pas un second écran).
    expect(hub).toContain('choose("collections");');
    expect(hub).toContain("<SavedPostsGrid collectionId={null} scrollProps={scrollProps} />");
    expect(hub).toContain("<ReceivedPieces list={received} />");
    // Les pièces reçues ne sont lues que quand leur puce est ouverte.
    expect(hub).toMatch(/function ReceivedSection\([^)]*\) \{\s*const received = useReceivedPieces\(\);/);
  });

  it("R32 : le filet sous les puces seulement quand la liste passe dessous, remis à zéro en changeant de puce ; R5 : la recherche range la barre", () => {
    expect(hub).toContain("const scrollProps: ScrollProps = { onScroll: (event) => setScrolled(event.nativeEvent.contentOffset.y > 0), scrollEventThrottle: 16 };");
    expect(hub).toContain("<View style={[styles.chipsBar, scrolled ? styles.chipsBarScrolled : null]}>");
    expect(hub).toMatch(/function choose\(next: SavedSection\) \{\s*setScrolled\(false\);/);
    expect(hub).toMatch(/\{searching \? null : \(\s*<>\s*<PushedHeader/);
  });

  it("une nouvelle adresse l'emporte sur l'ancien choix ; une puce que le serveur ne permet pas : Pièces", () => {
    expect(hub).toContain("const section = shownSection(chosen.for === requested ? chosen.section : requested, sections);");
  });
});

describe("une seule entrée vers chaque chose gardée ; les anciennes adresses mènent à Enregistrements", () => {
  it("Profil › Envies : l'entrée d'Enregistrements sous le signet ; refusé : « Mes Envies | Reçues », le signet des seules publications, les puces des collections", () => {
    const panel = code("components/wishlist-panel.tsx");
    expect(panel).toContain('{place === "profile" ? (');
    expect(panel).toContain('testID="entree-enregistrements"');
    expect(panel).not.toContain("<SegmentedChoice");
    expect(panel).not.toContain("ReceivedPieces");
    expect(panel).not.toContain("router.push(savedListRoute())");
    expect(panel).not.toContain('testID="entree-enregistrees"');
    // Les puces des collections : seulement sur la puce Collections (sans « Toutes », qui est la puce Pièces).
    expect(panel).toContain("const chips = onlyCollections ? (collectionChips(collectionsAvailable, collections)?.filter((chip) => chip.collectionId !== null) ?? null) : null;");
    // La puce Collections ne lit jamais toutes les envies.
    expect(panel).toContain("if (onlyCollections && selectedKey === null) return;");
    // Le Profil garde ses onglets (croquis 34) et ouvre toujours les Envies (Spotter, notification, nouveautés).
    const profile = code("app/(app)/(tabs)/profile/index.tsx");
    expect(profile).toContain("<WishlistPanel news={news} header={profileHeader(false)} bottomSpace={tabBarSpace} scrollRef={wishlistList} />");
  });

  it("/enregistrees et /pieces-recues restent, et mènent à Enregistrements ; l'Activité ouvre la puce Reçues", () => {
    expect(code("app/(app)/enregistrees.tsx")).toContain("return <Redirect href={savedListRoute(target.collectionId)} />;");
    expect(code("app/(app)/pieces-recues.tsx")).toContain('return <Redirect href={savedHubRoute("received")} />;');
    expect(code("app/(app)/(tabs)/activite.tsx")).toContain('router.push(savedHubRoute("received"))');
    expect(code("app/(app)/(tabs)/activite.tsx")).not.toContain('router.push("/pieces-recues")');
    // Le menu d'une collection : ses publications (même chemin qu'avant, la nouvelle adresse).
    expect(code("components/wishlist-panel.tsx")).toContain("router.push(savedListRoute(collection.id))");
  });

  it("le signet veut dire la même chose partout : garder une pièce (→ Pièces), enregistrer une publication (→ Publications)", () => {
    expect(code("app/(app)/spot/result.tsx")).toContain("<BookmarkIcon");
    expect(code("components/post-card.tsx")).toContain("<BookmarkIcon");
    expect(code("components/wishlist-panel.tsx")).toContain("icon={(tint) => <BookmarkIcon size={22} tint={tint} />}");
  });
});
