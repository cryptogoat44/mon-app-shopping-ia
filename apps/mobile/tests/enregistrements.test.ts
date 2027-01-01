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
  it("un onglet par sorte de chose gardée, dans l'ordre du croquis", () => {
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
    // La section vient avec celles des pièces reçues et des pièces échangées (la fin des catalogues est réservée à l'ordre
    // des lots).
    for (const catalog of [fr, en]) {
      const keys = Object.keys(catalog);
      expect(keys.slice(keys.indexOf("received"), keys.indexOf("received") + 3)).toEqual(["received", "exchanged", "savedHub"]);
    }
  });
});

describe("l'écran : un écran poussé, une rangée d'onglets, les écrans d'avant réunis", () => {
  const hub = code("app/(app)/enregistrements.tsx");

  it("version 6 : la barre commune des écrans poussés, le titre au milieu ; dessous, les onglets communs, une seule rangée", () => {
    expect(hub).toMatch(/<PushedHeader\s+onBack=\{onBack\}\s+title=\{t\.savedHub\.title\}\s+right=\{/);
    expect(hub).toContain("const onBack = () => (router.canGoBack() ? router.back() : router.replace(\"/profile\"));");
    const tabs = hub.slice(hub.indexOf("<View style={styles.tabsBar}>"), hub.indexOf("<View style={styles.body}>"));
    expect(tabs).toContain("<TextTabs");
    expect(tabs).toContain("label={t.savedHub.chipsLabel}");
    expect(tabs).toContain("options={sections.map((value) => ({ value, label: savedSectionLabel(value) }))}");
    expect(tabs).toContain("onChange={choose}");
    // Une seule rangée, qui défile de côté quand elle ne tient pas ; le petit toucher (R17) vient des onglets communs.
    const common = code("components/text-tabs.tsx");
    expect(common).toMatch(/<ScrollView\s+ref=\{scroller\}\s+horizontal\s/);
    expect(common).toContain('if (Platform.OS === "ios") Haptics.selectionAsync().catch(() => {});');
    // Pièces : « Qui voit vos Envies » (cadenas) et la loupe sont dans la barre, nommés pour VoiceOver.
    expect(hub).toContain("<HeaderButton label={t.wishlist.privacyTitle} icon={<LockIcon tint={color.encre} />} onPress={() => wishlist.current?.openPrivacy()}");
    expect(hub).toContain('{searchable ? <HeaderButton label={t.wishlist.searchLabel} icon={<SearchIcon tint={color.encre} />} edge="search" onPress={() => wishlist.current?.openSearch()}');
  });

  it("chaque onglet : le panneau des Envies (Pièces), les couvertures des collections, la grille des publications, les pièces reçues", () => {
    expect(hub).toMatch(/<WishlistPanel\s+place="pieces"\s+news=\{news\}\s+onSearchChange=\{setSearching\}\s+scrollProps=\{scrollProps\}\s+onSeeAllCollections=\{\(\) => choose\("collections"\)\}/);
    // Version 6 : l'onglet Collections montre toutes les couvertures ; chacune ouvre l'écran de sa collection.
    expect(hub).toContain("<CollectionsGrid scrollProps={scrollProps} />");
    expect(code("components/collections-grid.tsx")).toContain("onPress={() => router.push(savedCollectionRoute(collection.id))}");
    // Croquis 57 (validé par le fondateur le 16 décembre 2026) : l'adresse d'une collection (« ?section=collections&id=… »,
    // la rangée « Mes collections » des Envies) ouvre cette collection, seulement si le serveur a les collections.
    expect(hub).toContain("const openCollection = openedCollection(params);");
    expect(hub).toContain("if (openCollection && collectionsShown) return <OpenedCollection key={openCollection} collectionId={openCollection} onBack={onBack} />;");
    expect(hub).toContain('<WishlistPanel place="collection" initialCollectionId={collectionId} news={news} onBack={onBack} onSearchChange={setSearching} scrollProps={scrollProps} scrolled={scrolled} />');
    expect(hub).toContain("<SavedPostsGrid collectionId={null} scrollProps={scrollProps} />");
    expect(hub).toContain("<ReceivedPieces list={received} />");
    // Les pièces reçues ne sont lues que quand leur onglet est ouvert.
    expect(hub).toMatch(/function ReceivedSection\([^)]*\) \{\s*const received = useReceivedPieces\(\);/);
  });

  it("R32 : le filet sous les onglets seulement quand la liste passe dessous, remis à zéro en changeant d'onglet ; R5 : la recherche range la barre", () => {
    expect(hub).toContain("const { scrolled, scrollProps, reset: hideHairline } = useScrolledUnder();");
    expect(hub).toContain("<HeaderHairline scrolled={scrolled} />");
    // La place du filet est toujours là : rien ne saute quand il paraît.
    expect(hub).toContain("tabsBar: { backgroundColor: color.porcelaine, paddingBottom: StyleSheet.hairlineWidth },");
    expect(hub).toMatch(/function choose\(next: SavedSection\) \{\s*hideHairline\(\);\s*setSearching\(false\);/);
    const header = code("components/screen-header.tsx");
    expect(header).toContain("show(from !== null && event.nativeEvent.contentOffset.y > from);");
    expect(header).toContain("reset: () => show(false),");
    expect(hub).toMatch(/\{searching \? null : \(\s*<>\s*<PushedHeader/);
  });

  it("une nouvelle adresse l'emporte sur l'ancien choix ; une puce que le serveur ne permet pas : Pièces", () => {
    expect(hub).toContain("const section = shownSection(chosen.for === requested ? chosen.section : requested, sections);");
  });
});

describe("une seule entrée vers chaque chose gardée ; les anciennes adresses mènent à Enregistrements", () => {
  it("Profil › Envies : l'entrée d'Enregistrements, titre des envies ; refusé : « Mes Envies | Reçues », le signet des seules publications, les puces des collections", () => {
    const panel = code("components/wishlist-panel.tsx");
    expect(panel).toContain('{place === "profile" ? (');
    // Version 6 : « Enregistrements › », le titre commun qui ouvre l'écran, son indice pour VoiceOver.
    expect(panel).toMatch(/<SectionTitle\s+title=\{t\.savedHub\.title\}\s+open=\{\{ onPress: \(\) => router\.push\(savedHubRoute\(\)\), accessibilityHint: t\.savedHub\.entryHint, testID: "entree-enregistrements" \}\}/);
    expect(panel).not.toContain("<SegmentedChoice");
    expect(panel).not.toContain("ReceivedPieces");
    expect(panel).not.toContain("router.push(savedListRoute())");
    expect(panel).not.toContain('testID="entree-enregistrees"');
    // Version 6 : plus de puces des collections ; une collection ouverte a son nom dans la barre, dont le menu passe à une
    // autre ou en crée une (jamais « Toutes », qui est l'onglet Pièces).
    expect(panel).not.toContain("collectionChips(");
    expect(panel).toContain("...(collections ?? []).map((collection) => ({ key: collection.id, label: collection.name, checked: collection.id === selected.id, onPress: () => choose(collection.id) })),");
    expect(panel).toContain('{ key: "new", label: t.collections.newCollection, systemImage: "plus" as const, onPress: () => setCreating(true) },');
    // Une collection ouverte ne lit jamais toutes les envies.
    expect(panel).toContain("if (inOneCollection && selectedKey === null) return true;");
    // Le Profil garde ses onglets (croquis 34) et ouvre toujours les Envies (Spotter, notification, nouveautés).
    const profile = code("app/(app)/(tabs)/profile/index.tsx");
    expect(profile).toContain("<WishlistPanel news={news} header={profileHeader(false)} bottomSpace={tabBarSpace} scrollRef={wishlistList} pinned={pinned} />");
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
    // 26 décembre 2026 : le même signet, qui se remplit sous le doigt (components/living-icons.tsx).
    expect(code("app/(app)/spot/result.tsx")).toContain("<KeepIcon");
    expect(code("components/post-card.tsx")).toContain("<KeepIcon");
    expect(code("components/living-icons.tsx")).toContain("icon={BookmarkIcon}");
    // Version 6 : l'entrée d'Enregistrements est un titre (« Enregistrements › »), sans signet ; une pièce déjà gardée porte
    // le signet plein après son prix.
    expect(code("components/piece-caption.tsx")).toContain("<BookmarkIcon size={PIECE_CAPTION.kept} tint={color.signeMot} filled />");
  });
});
