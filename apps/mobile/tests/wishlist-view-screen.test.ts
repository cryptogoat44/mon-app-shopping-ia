import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import { searchFieldOpen } from "../src/lib/wishlist-view";

// Écran Envies (2026-11-09) : recherche, tri et total. Pas de rendu de
// composants ici (vitest.config.ts) : les fichiers sont lus, comme pour le tri
// des résultats (result-sort-screen.test.ts) ; la logique elle-même est
// testée dans wishlist-view.test.ts.
const read = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");
const panel = read("components/wishlist-panel.tsx");
const tools = read("components/wishlist-tools.tsx");
const preferences = read("lib/preferences-context.tsx");
// Version 6 : LE champ de recherche de l'app et son « Annuler ».
const field = read("components/search-field.tsx");

describe("la recherche, en haut de la liste", () => {
  it("un champ avec son libellé (VoiceOver, site) et un texte d'exemple", () => {
    // Version 6 : le champ commun de l'app ; les Envies lui donnent leur libellé et leur texte d'exemple.
    expect(tools).toMatch(/<SearchField\s+value=\{query\}\s+onChangeText=\{onQueryChange\}\s+placeholder=\{t\.wishlist\.searchPlaceholder\}\s+placeholderShort=\{t\.messages\.search\}\s+accessibilityLabel=\{t\.wishlist\.searchLabel\}/);
    const input = field.slice(field.indexOf("<TextInput"), field.indexOf("{value.length > 0 ? ("));
    expect(input).toContain('returnKeyType="search"');
    expect(input).toContain("accessibilityLabel={accessibilityLabel}");
    expect(input).toContain("placeholder={waiting}");
    expect(field).toContain(": placeholder;");
  });

  it("retours du build 2 : le champ derrière une loupe nommée ; « Annuler » (build 11) efface le texte et ferme le champ", () => {
    expect(tools).toContain("const searching = searchFieldOpen(searchOpened, query);");
    expect(tools).toContain('onPress={() => setSearchOpened(true)}');
    expect(tools).toMatch(/testID="ouvrir-recherche-envies"/);
    expect(tools).toMatch(/onPress=\{\(\) => \{\s*onQueryChange\(""\);\s*setSearchOpened\(false\);\s*\}\}/);
    // Build 11, troisième vague (règle « Instagram ») : « Annuler » écrit, à droite du champ (son nom est le mot affiché).
    expect(tools).toContain('testID="fermer-recherche-envies"');
    expect(tools.slice(tools.indexOf("<SearchCancel"), tools.indexOf('testID="fermer-recherche-envies"'))).toMatch(/^<SearchCancel\s+onPress=/);
    expect(field).toMatch(/<Text style=\{styles\.cancelLabel\}[^>]*>\s*\{t\.common\.cancel\}\s*<\/Text>/);
    // Version 6 : la loupe est au bout du titre « Enregistrements › » (Profil), dans la barre du haut (Enregistrements) ou
    // avant le tri (une collection ouverte) ; la même recherche partout.
    expect(panel).toContain("if (hasItems) search.setSearchOpened(true);");
    expect(panel).toContain('{hasItems ? <HeaderButton label={t.wishlist.searchLabel} icon={<SearchIcon tint={color.encre} />} onPress={openSearch} testID="ouvrir-recherche-envies" /> : null}');
    expect(read("app/(app)/enregistrements.tsx")).toContain(
      '{searchable ? <HeaderButton label={t.wishlist.searchLabel} icon={<SearchIcon tint={color.encre} />} edge="search" onPress={() => wishlist.current?.openSearch()} testID="ouvrir-recherche-envies" /> : null}'
    );
    expect(panel).toContain("searchHere={inOneCollection ? t.wishlist.searchInCollection : undefined}");
    // Ouvert d'un geste : le clavier vient tout de suite.
    expect(tools).toContain("autoFocus={searchOpened}");
  });

  it("le champ reste ouvert tant qu'un texte est tapé (refusé : le refermer en gardant un filtre invisible)", () => {
    expect(searchFieldOpen(false, "veste")).toBe(true);
    expect(searchFieldOpen(false, "")).toBe(false);
    expect(searchFieldOpen(true, "")).toBe(true);
  });

  it("aucun résultat : le dire, et proposer d'effacer la recherche (dans la collection choisie aussi)", () => {
    expect(panel).toContain('<WishlistSearchEmpty message={t.wishlist.searchEmpty(query.trim(), inCollection)} onClear={() => setQuery("")} />');
    // Charte d'homogénéité (R16, croquis 26) : l'écran vide commun, « Effacer la recherche » en seule action (un bouton).
    const empty = tools.slice(tools.indexOf("export function WishlistSearchEmpty"));
    expect(empty).toContain("<EmptyState");
    expect(empty).toContain('action={{ label: t.wishlist.clearSearch, onPress: onClear, variant: "tertiary" }}');
    expect(read("components/empty-state.tsx")).toContain("<Button");
  });
});

describe("le tri, comme sur l'écran Résultat", () => {
  // Charte d'homogénéité (R2, croquis 17 « Trier, menu d'iOS », validé par le fondateur le 15 décembre 2026) : le menu
  // déroulant d'iOS accroché à la pastille, la coche sur le tri en cours ; ailleurs, la feuille commune avec les mêmes
  // lignes cochables (rôle radio, état coché aussi sur le site : components/sheet.tsx, SheetRow).
  it("trois choix exclusifs, dans le menu d'iOS (la feuille commune ailleurs), la coche sur le tri en cours", () => {
    expect(tools).toContain("checked: option.value === sort,");
    const row = read("components/sheet.tsx");
    expect(row).toContain('accessibilityRole={accessibilityRole ?? (choice ? "radio" : "button")}');
    expect(row).toContain("aria-checked={choice ? checked : undefined}");
    for (const [value, label] of [
      ["recent", "t.wishlist.sortRecent"],
      ["price_asc", "t.wishlist.sortPriceAsc"],
      ["price_desc", "t.wishlist.sortPriceDesc"],
    ]) {
      expect(tools).toContain(`{ value: "${value}", label: ${label} }`);
    }
    // Le tri ne change que si le choix est nouveau (le menu se referme de lui-même).
    expect(tools).toMatch(/onPress: \(\) => \{\s*if \(option\.value !== sort\) onSortChange\(option\.value\);\s*\},/);
    // Retours du build 2 : un bouton qui montre le tri choisi en court et le dit en entier à VoiceOver.
    expect(tools).toContain("label={t.wishlist.sortButtonLabel(currentSort.label)}");
    expect(tools).toContain("title={t.wishlist.sortLabel}");
    expect(tools).toContain("{t.wishlist.sortShort[sort]}");
    expect(tools).not.toContain("<Sheet");
  });

  it("zones tactiles de 44 points au moins (ligne, champ, loupe et fermer, tri, choix du tri, bouton du résultat vide)", () => {
    // Le champ commun (version 6), sa croix et « Annuler ».
    expect(field).toContain("export const SEARCH_FIELD_HEIGHT = size.touchTarget;");
    expect(field).toContain("minHeight: SEARCH_FIELD_HEIGHT,");
    expect(field).toContain("clear: { flexShrink: 0, minWidth: size.touchTarget, minHeight: size.touchTarget,");
    expect(field).toContain("cancel: { flexShrink: 0, minHeight: size.touchTarget,");
    // La loupe : avant le tri, ou dans une barre (HeaderButton).
    expect(tools).toContain("searchHere: { width: size.touchTarget, height: size.touchTarget,");
    expect(read("components/screen-header.tsx")).toContain("side: { minWidth: size.touchTarget, minHeight: size.touchTarget,");
    // Le bouton du résultat vide : le bouton commun en texte seul.
    expect(read("components/button.tsx")).toContain("textRegular: { minHeight: size.touchTarget,");
    // Le tri : la zone de 44 pt du menu (components/action-menu.tsx) autour du mot choisi ; elle dépasse la ligne sans la
    // grandir, jamais l'inverse.
    expect(tools).toMatch(/<ActionMenu\s+label=\{t\.wishlist\.sortButtonLabel\(currentSort\.label\)\}/);
    expect(tools).toContain("marginVertical: (lineHeight.secondary - size.touchTarget) / 2 }");
    expect(read("components/action-menu.tsx")).toContain("zone: { minWidth: size.touchTarget, minHeight: size.touchTarget,");
    // En grand texte ou à 320 points : la ligne passe à la ligne, jamais une hauteur fixe.
    expect(tools).toContain('row: { flexDirection: "row", flexWrap: "wrap"');
    expect(tools).not.toMatch(/\b(row|sortSide|sortButton|sort|searchField): \{[^}]*\bheight:/);
    expect(field).not.toMatch(/\b(field|clear|cancel): \{[^}]*\bheight:/);
  });

  it("le choix vient de l'appareil ; le changer le garde, avec la puce choisie pour les statistiques", () => {
    expect(panel).toContain("const { wishlistSort: sort, chooseWishlistSort } = usePreferences();");
    expect(panel).toContain("chooseWishlistSort(next, { inCollection });");
  });
});

describe("ce qui est affiché : la puce, puis la recherche, puis le tri", () => {
  it("toutes les envies de la puce sont lues (pages suivantes derrière), puis filtrées et triées", () => {
    expect(panel).toContain("loadAllPages(fetchPage, {");
    expect(panel).toContain("max: WISHLIST_LOAD_MAX,");
    expect(panel).toContain("onFirstPage: (page) => setList((current) => current ?? page),");
    // Croquis 41 (16 décembre 2026) : sans les envies cachées par un retrait qui attend « Annuler » (ou parti).
    expect(panel).toContain("const shownItems = (list?.items ?? []).filter(");
    expect(panel).toContain("const view = wishlistView(shownItems, { query, sort, country: searchCountryFrom(acceptLanguage()) });");
    // Version 6 : deux colonnes (la grille commune, lib/piece-grid.ts).
    expect(panel).toContain("data={loading ? [] : pieceRows(view.visible)}");
    expect(panel).toContain("<PieceRow width={cellWidth} left={wishCell(left!, right)} right={right ? wishCell(right, left) : undefined} />");
    // Une autre puce choisie abandonne la lecture en cours.
    const choose = panel.slice(panel.indexOf("function choose("), panel.indexOf("function changeSort("));
    expect(choose).toContain("loadRun.current += 1;");
  });

  it("le total : en attente tant que des pages restent à lire ; sinon sur les envies affichées, avec la puce ou la recherche", () => {
    expect(panel).toContain("? { text: t.wishlist.totalLoading, label: t.wishlist.totalLoading }");
    // Version 6 : le nom de la collection est dans la barre, la ligne ne redit pas « dans cette collection » ; VoiceOver, si.
    expect(panel).toContain("text: wishlistTotalText(view.total, wishlistScope(query, false), getActiveLocale()).text,");
    expect(panel).toContain("label: wishlistTotalText(view.total, wishlistScope(query, inCollection), getActiveLocale()).label,");
    expect(panel).toContain("t.wishlist.partialNote(list.items.length)");
  });

  it("recherche, tri et total en tête de liste, seulement quand il y a des envies", () => {
    // Build 11, troisième vague : l'état ouvert de la recherche vient du panneau (il efface le reste de la page).
    expect(panel).toMatch(/\{hasItems \? \(\s*<WishlistTools query=\{query\} onQueryChange=\{setQuery\} sort=\{sort\} onSortChange=\{changeSort\} total=\{totalLine\} note=\{partialNote\} first=\{place === "profile" \|\| \(!collectionsRow && !bannerShown\)\} searchOpened=\{search\.searchOpened\} setSearchOpened=\{search\.setSearchOpened\} searchHere=\{inOneCollection \? t\.wishlist\.searchInCollection : undefined\} \/>\s*\) : null\}/);
    expect(panel).toContain("ListHeaderComponent={header}");
    const header = panel.slice(panel.indexOf("  const header = ("), panel.indexOf("  return (\n    <>"));
    expect(header).toContain("<WishlistTools");
  });

  it("retours du build 2 : tout le haut des Envies défile avec la grille (permis : dans l'en-tête de la liste)", () => {
    const header = panel.slice(panel.indexOf("  const header = ("), panel.indexOf("  return (\n    <>"));
    // Croquis 40 (16 décembre 2026) : l'entrée d'Enregistrements remplace « Mes envies | Reçues » et le signet des seules
    // publications enregistrées. Croquis 57 : la rangée « Mes collections ».
    for (const part of ["<WishlistCollectionsRow", 'testID: "entree-enregistrements"', 'testID="qui-voit-vos-envies"', "<WishAlertNewsBanner", "<WishlistTools"]) {
      expect(header).toContain(part);
    }
    // Version 6 : plus de puces ; une collection ouverte est un écran, son nom et « ⌄ » (passer à une autre, en créer une)
    // et son « ••• » dans sa barre.
    const bar = panel.slice(panel.indexOf("{inOneCollection && !search.searching ? (\n        <PushedHeader"), panel.indexOf("<TextSheet visible={privacyOpen}"));
    expect(bar).toContain("label: t.collections.chipsLabel,");
    expect(bar).toContain("...(collections ?? []).map((collection) => ({ key: collection.id, label: collection.name, checked: collection.id === selected.id, onPress: () => choose(collection.id) })),");
    expect(bar).toContain('{ key: "new", label: t.collections.newCollection, systemImage: "plus" as const, onPress: () => setCreating(true) },');
    expect(bar).toContain('testID="options-collection"');
  });

  it("refusé : rien de fixe entre les onglets du profil et la grille (ni sous-onglets, ni phrase, ni signet, ni puces)", () => {
    const outside = panel.slice(panel.indexOf("  return (\n    <>"), panel.indexOf("<FlatList"));
    for (const part of ['testID: "entree-enregistrements"', 'testID="qui-voit-vos-envies"', 'accessibilityRole="tablist"', "<WishlistTools", "<WishlistCollectionsRow", "<Text style={styles.privateNote}"]) {
      expect(outside).not.toContain(part);
    }
    // La seule barre posée au-dessus de la liste est celle d'une collection ouverte, jamais au Profil.
    expect(outside.match(/<PushedHeader/g)).toHaveLength(1);
    expect(outside).toMatch(/^ {2}return \(\n {4}<>\n {6}\{inOneCollection && !search\.searching \? \(\s*<PushedHeader/);
    expect(panel).toContain('const inOneCollection = place === "collection";');
    // Lot « navigation » : l'en-tête du profil (header) passe tout en haut de la liste.
    // Retours du build 3 (barre flottante) : plus l'espace du bas sous la barre (bottomSpace).
    // Build 11, troisième vague : `onSearchChange`, la recherche ouverte en haut de l'écran (le Profil range sa barre).
    // Croquis 40 : `place` (l'onglet Envies du Profil, l'onglet Pièces d'Enregistrements, une collection ouverte) ;
    // « Reçues » n'est plus ici : c'est l'onglet d'Enregistrements, avec son « tirer pour rafraîchir » (R24).
    // Croquis 57 (validé par le fondateur le 16 décembre 2026) : la collection à ouvrir, et le passage sur place à l'onglet
    // Collections depuis « Tout voir » de la rangée « Mes collections » d'Enregistrements.
    // Version 6 : un seul composant, WishlistPanel, tenu par ses écrans.
    expect(read("app/(app)/(tabs)/profile/index.tsx")).toContain("<WishlistPanel news={news} header={profileHeader(false)} bottomSpace={tabBarSpace} scrollRef={wishlistList} pinned={pinned} />");
    expect(panel).toContain("{profileHeader ? <View style={styles.profileHeader}>{profileHeader}</View> : null}");
    expect(panel.slice(panel.indexOf("<Pinned.FlatList"))).toMatch(/^<Pinned\.FlatList\s+ref=\{attachScroll\}/);
    expect(panel).toContain("bottomSpace !== undefined ? { paddingBottom: bottomSpace } : null]}");
    expect(panel).toContain("useWishlistSearch({ available: hasItems, query, setQuery, list: grid, onSearchChange });");
    expect(panel).not.toContain("<ReceivedPieces");
    const hub = read("app/(app)/enregistrements.tsx");
    expect(hub).toMatch(
      /<WishlistPanel\s+place="pieces"\s+news=\{news\}\s+onSearchChange=\{setSearching\}\s+scrollProps=\{scrollProps\}\s+onSeeAllCollections=\{\(\) => choose\("collections"\)\}\s+controls=\{wishlist\}\s+onSearchable=\{setSearchable\}\s+\/>/
    );
    expect(hub).toContain('<WishlistPanel place="collection" initialCollectionId={collectionId} news={news} onBack={onBack} onSearchChange={setSearching} scrollProps={scrollProps} scrolled={scrolled} />');
    // Le premier toucher compte, clavier ouvert (tests/touchers-et-photos-perdus.test.ts).
    expect(hub).toMatch(/<ScrollView \{\.\.\.scrollProps\} keyboardShouldPersistTaps="handled" contentContainerStyle=\{styles\.grow\} refreshControl=\{<AppRefreshControl onRefresh=\{received\.load\} \/>\} showsVerticalScrollIndicator=\{false\} showsHorizontalScrollIndicator=\{false\}>\s*<ReceivedPieces list=\{received\} \/>/);
    // Chargement compris : une seule liste, l'en-tête n'est jamais recréé quand une puce est choisie.
    expect(panel.match(/<(Pinned\.)?FlatList/g)).toHaveLength(1);
    expect(panel).not.toContain("{loading ? (\n        <View");
  });

  it("liste vide (collection neuve ou Envies vides) : le message ne remonte pas sur les puces, qui restent touchables", () => {
    // Le message vide est rendu juste après l'en-tête de la liste (puces,
    // « + Nouvelle collection », « … ») : une marge négative le ferait passer
    // par-dessus et prendre leurs touchers.
    const empty = panel.match(/^  empty: \{[^\n]*\},$/m)?.[0] ?? "";
    // Permis : centré dans la place qui reste sous l'en-tête.
    expect(empty).toContain('flex: 1, alignItems: "center", justifyContent: "center"');
    // Refusé : aucune marge négative qui recouvrirait l'en-tête.
    expect(empty).not.toMatch(/margin\w*: -/);
    // Charte d'homogénéité (R16, croquis 26) : l'écran vide commun, centré dans cette place.
    expect(panel).toMatch(/<View style=\{styles\.empty\}>\s*<EmptyState[\s\S]*?title=\{t\.collections\.emptyTitle\}\s*message=\{t\.collections\.empty\}/);
  });

  it("l'entrée d'Enregistrements (« Enregistrements › », le titre des envies) et le cadenas : nommés, 44 points", () => {
    const header = panel.slice(panel.indexOf("  const header = ("), panel.indexOf("  return (\n    <>"));
    // Croquis 40, version 6 : « Enregistrements › », le titre des envies du Profil (components/section-title.tsx) ; toucher
    // le titre ouvre Enregistrements (plus de signet devant son nom).
    expect(header).toMatch(/\{place === "profile" \? \(\s*<SectionTitle\s+title=\{t\.savedHub\.title\}\s+open=\{\{ onPress: \(\) => router\.push\(savedHubRoute\(\)\), accessibilityHint: t\.savedHub\.entryHint, testID: "entree-enregistrements" \}\}/);
    const title = read("components/section-title.tsx");
    expect(title).toMatch(/<Pressable onPress=\{open\.onPress\} [^>]*accessibilityRole="button" accessibilityLabel=\{title\} accessibilityHint=\{open\.accessibilityHint\} testID=\{open\.testID\}>/);
    expect(title).toMatch(/\bopen: \{[^}]*minHeight: size\.touchTarget,/);
    // Le cadenas : une icône de barre, nommée, 44 pt sous le doigt.
    expect(header).toContain('<HeaderButton label={t.wishlist.privacyTitle} icon={<LockIcon tint={color.encre} />} onPress={() => setPrivacyOpen(true)} testID="qui-voit-vos-envies" />');
    const bar = read("components/screen-header.tsx");
    expect(bar).toContain("accessibilityLabel = label,");
    expect(bar).toContain("side: { minWidth: size.touchTarget, minHeight: size.touchTarget,");
    // Charte (R2) : le « ••• » est le menu commun ; sa zone de 44 pt et son nom pour VoiceOver (components/action-menu.tsx).
    expect(panel).toContain("<ActionMenu label={t.collections.ownOptionsLabel(selected.name)} title={collectionState(selected)} actions={collectionActions(selected)}");
    expect(read("components/action-menu.tsx")).toContain("zone: { minWidth: size.touchTarget, minHeight: size.touchTarget,");
  });

  it("« Qui voit vos Envies » : la phrase de confidentialité, mot pour mot, dans une feuille qui se ferme", () => {
    // Version 6 : la feuille des textes (components/text-sheet.tsx), le titre centré de la feuille commune (croquis 27).
    const sheet = panel.match(/<TextSheet visible=\{privacyOpen\}[^\n]*\/>/)?.[0] ?? "";
    expect(sheet).toContain("title={t.wishlist.privacyTitle}");
    // Étagères des amis (refonte) : trois états (montrées, éteint, absent), dans lib/friend-shelves.ts ; fonction absente : celle d'avant, mot pour mot.
    expect(sheet).toContain("sections={[{ text: wishlistPrivacyNote(profile, collectionsAvailable.enabled) }]}");
    expect(sheet).toContain("onClose={() => setPrivacyOpen(false)}");
    // Elle se ferme comme toute feuille (croquis 27 : aucun bouton « Fermer » dessiné) : le fond touché, tirée vers le bas,
    // et sa poignée, « Fermer » pour VoiceOver.
    expect(read("components/text-sheet.tsx")).toContain("<Sheet visible={visible} onClose={onClose} title={title}");
    const common = read("components/sheet.tsx");
    expect(common).toContain("const label = closeLabel ?? t.common.close;");
    expect(common).toContain("<Pressable style={styles.fill} onPress={dismissByMember} accessible={false} testID=\"feuille-voile\" />");
  });

  it("la ligne du total est lue avec des virgules et annoncée quand elle change", () => {
    expect(tools).toContain('accessibilityLabel={total.label} accessibilityLiveRegion="polite"');
  });

  it("le prix de chaque envie reste affiché sur sa carte", () => {
    // Version 6 : la légende commune des cases (components/piece-caption.tsx) ; le dernier prix vu quand il a baissé.
    expect(panel).toContain("price: drop ?? displayPrice(item),");
    expect(panel).toContain("<PieceCaption text={text} layout={layout} />");
    const caption = read("components/piece-caption.tsx");
    // Plus grande taille du texte (retours du build 11, point 69) : le prix ne grandit que tant qu'il tient dans la case,
    // jamais « … » à la fin.
    expect(caption).toMatch(/<Text style=\{\[styles\.price, cappedType\([^)]*layout\.priceCap\)\]\} allowFontScaling=\{false\}>\s*\{text\.price\}\s*<\/Text>/);
    expect(read("lib/piece-caption.ts")).toContain("oneLineMaxScale(one.price, font.secondary, priceRoom(one, width))");
  });

  it("le clavier ne bloque pas les boutons de la liste (effacer, puces)", () => {
    expect(panel).toContain('keyboardShouldPersistTaps="handled"');
  });
});

describe("tri gardé sur l'appareil, statistiques sans la recherche", () => {
  it("lu au démarrage avec les autres préférences, écrit à chaque changement (try/catch dans lib/wishlist-view.ts)", () => {
    expect(preferences).toContain("readWishlistSort((key) => AsyncStorage.getItem(key)),");
    expect(preferences).toContain("void saveWishlistSort((key, value) => AsyncStorage.setItem(key, value), next);");
    expect(preferences).toContain('track("wishlist_sort_changed", change);');
  });

  it("jamais le texte tapé dans les statistiques : l'écran n'envoie aucun événement lui-même", () => {
    expect(panel).not.toContain("track(");
    expect(tools).not.toContain("track(");
  });
});

describe("textes en français et en anglais", () => {
  it("la recherche et le tri", () => {
    expect([fr.wishlist.sortRecent, fr.wishlist.sortPriceAsc, fr.wishlist.sortPriceDesc]).toEqual(["Récentes", "Prix croissant", "Prix décroissant"]);
    expect([en.wishlist.sortRecent, en.wishlist.sortPriceAsc, en.wishlist.sortPriceDesc]).toEqual(["Recent", "Price: low to high", "Price: high to low"]);
    // Charte (R30, glossaire) : « Envies » avec sa majuscule quand c'est le nom de la liste.
    expect(fr.wishlist.sortLabel).toBe("Trier vos Envies");
    expect(en.wishlist.sortLabel).toBe("Sort your Wishlist");
    expect(fr.wishlist.searchLabel).toBe("Rechercher dans vos Envies, par nom ou par boutique");
    expect(en.wishlist.searchLabel).toBe("Search your Wishlist by name or shop");
    expect(fr.wishlist.clearSearch).toBe("Effacer la recherche");
    expect(en.wishlist.clearSearch).toBe("Clear search");
    expect(fr.wishlist.searchEmpty("veste", false)).toBe("Aucune envie ne correspond à « veste ».");
    expect(fr.wishlist.searchEmpty("veste", true)).toBe("Aucune envie de cette collection ne correspond à « veste ».");
    expect(en.wishlist.searchEmpty("jacket", false)).toBe("No wishes match “jacket”.");
  });

  it("la ligne du total, au singulier et au pluriel", () => {
    expect(fr.wishlist.totalLine(12, "1 249 €", "all")).toBe("12\u00a0envies, total 1 249 €");
    expect(fr.wishlist.totalLine(1, "120 €", "search")).toBe("1\u00a0envie trouvée, total 120 €");
    expect(fr.wishlist.noPriceLine(3, "collection")).toBe("3\u00a0envies dans cette collection, aucun prix indiqué");
    expect(fr.wishlist.totalWithoutPrice(2)).toBe("+ 2\u00a0sans prix");
    expect(fr.wishlist.totalOtherCurrency(1)).toBe("+ 1 dans une autre devise");
    expect(fr.wishlist.totalOtherCurrency(3)).toBe("+ 3\u00a0dans d'autres devises");
    expect(en.wishlist.totalLine(1, "€120", "all")).toBe("1 wish, total €120");
    expect(en.wishlist.totalLine(12, "€1,249", "collection")).toBe("12 wishes in this collection, total €1,249");
    expect(en.wishlist.totalOtherCurrency(2)).toBe("+ 2 in other currencies");
    expect(en.wishlist.totalWithoutPrice(1)).toBe("+ 1 without a price");
  });

  it("retours du build 2 : les nouveaux textes, en français et en anglais", () => {
    expect(fr.wishlist.privacyTitle).toBe("Qui voit vos Envies");
    expect(en.wishlist.privacyTitle).toBe("Who can see your Wishlist");
    // Glossaire (R30, charte d'homogénéité du 16 décembre 2026) : « OK » accuse réception.
    expect([fr.wishlist.privacyOk, en.wishlist.privacyOk]).toEqual(["OK", "OK"]);
    expect([fr.wishlist.searchClose, en.wishlist.searchClose]).toEqual(["Fermer la recherche", "Close search"]);
    // Version 6 : des mots, plus de flèche.
    expect(fr.wishlist.sortShort).toEqual({ recent: "Récentes", price_asc: "Prix croissant", price_desc: "Prix décroissant" });
    expect(en.wishlist.sortShort).toEqual({ recent: "Recent", price_asc: "Price low to high", price_desc: "Price high to low" });
    // VoiceOver lit le nom entier du tri.
    expect(fr.wishlist.sortButtonLabel(fr.wishlist.sortPriceAsc)).toBe("Trier, actuellement\u00a0: Prix croissant");
    expect(en.wishlist.sortButtonLabel(en.wishlist.sortPriceDesc)).toBe("Sort, currently: Price: high to low");
    expect(fr.collections.ownOptionsLabel("Montres")).toBe("Options de la collection Montres");
    expect(en.collections.ownOptionsLabel("Watches")).toBe("Options for the collection Watches");
    expect([fr.collections.ownOptionsPosts, en.collections.ownOptionsPosts]).toEqual(["Publications rangées ici", "Posts filed here"]);
    // Titre neutre : il ne promet pas « privées » (un réglage « montrer mes Envies à mes amis » pourra venir).
    expect(fr.wishlist.privacyTitle).not.toMatch(/priv/i);
    expect(en.wishlist.privacyTitle).not.toMatch(/priv/i);
  });

  it("vouvoiement, jamais de tutoiement", () => {
    const french = [fr.wishlist.searchLabel, fr.wishlist.sortLabel, fr.wishlist.partialNote(480), fr.wishlist.totalLoading, fr.wishlist.privacyTitle, fr.wishlist.searchClose, fr.collections.ownOptionsPosts].join(" ");
    expect(french).not.toMatch(/\b(tu|ton|ta|tes|toi)\b/i);
    expect(fr.wishlist.partialNote(480)).toBe("Calculé sur les 480 envies chargées : faites défiler pour voir les suivantes.");
  });
});
