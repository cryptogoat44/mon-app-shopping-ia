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

describe("la recherche, en haut de la liste", () => {
  it("un champ avec son libellé (VoiceOver, site) et un texte d'exemple", () => {
    expect(tools).toContain("<TextInput");
    expect(tools).toContain("accessibilityLabel={t.wishlist.searchLabel}");
    expect(tools).toContain("placeholder={t.wishlist.searchPlaceholder}");
    expect(tools).toContain('returnKeyType="search"');
  });

  it("retours du build 2 : le champ derrière une loupe nommée ; « Annuler » (build 11) efface le texte et ferme le champ", () => {
    expect(tools).toContain("const searching = searchFieldOpen(searchOpened, query);");
    expect(tools).toContain('onPress={() => setSearchOpened(true)}');
    expect(tools).toMatch(/testID="ouvrir-recherche-envies"/);
    expect(tools).toMatch(/onPress=\{\(\) => \{\s*onQueryChange\(""\);\s*setSearchOpened\(false\);\s*\}\}/);
    // Build 11, troisième vague (règle « Instagram ») : « Annuler » écrit, à droite du champ (son nom est le mot affiché).
    expect(tools).toContain('testID="fermer-recherche-envies"');
    expect(tools).toContain("<Text style={styles.cancelLabel}>{t.common.cancel}</Text>");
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
    expect(tools.match(/minHeight: size\.touchTarget/g)?.length).toBeGreaterThanOrEqual(6);
    expect(tools).toContain("iconButton: { minWidth: size.touchTarget, minHeight: size.touchTarget");
    expect(tools).toMatch(/sortButton: \{\s*minWidth: size\.touchTarget,\s*minHeight: size\.touchTarget/);
    // La zone de 44 pt du menu (components/action-menu.tsx) autour de la pastille de 32 pt.
    expect(read("components/action-menu.tsx")).toContain("zone: { minWidth: size.touchTarget, minHeight: size.touchTarget,");
    // En grand texte ou à 320 points : la ligne passe à la ligne, jamais une hauteur fixe.
    expect(tools).toContain('row: { flexDirection: "row", flexWrap: "wrap"');
    expect(tools).not.toMatch(/\b(row|sortButton|searchBar|iconButton): \{[^}]*\bheight:/);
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
    expect(panel).toContain("data={loading ? [] : chunk(view.visible, 3)}");
    // Une autre puce choisie abandonne la lecture en cours.
    const choose = panel.slice(panel.indexOf("function choose("), panel.indexOf("function changeSort("));
    expect(choose).toContain("loadRun.current += 1;");
  });

  it("le total : en attente tant que des pages restent à lire ; sinon sur les envies affichées, avec la puce ou la recherche", () => {
    expect(panel).toContain("? { text: t.wishlist.totalLoading, label: t.wishlist.totalLoading }");
    expect(panel).toContain(": wishlistTotalText(view.total, wishlistScope(query, inCollection), getActiveLocale());");
    expect(panel).toContain("t.wishlist.partialNote(list.items.length)");
  });

  it("recherche, tri et total en tête de liste, seulement quand il y a des envies", () => {
    // Build 11, troisième vague : l'état ouvert de la recherche vient du panneau (il efface le reste de la page).
    expect(panel).toMatch(/\{hasItems \? \(\s*<WishlistTools query=\{query\} onQueryChange=\{setQuery\} sort=\{sort\} onSortChange=\{changeSort\} total=\{totalLine\} note=\{partialNote\} searchOpened=\{search\.searchOpened\} setSearchOpened=\{search\.setSearchOpened\} \/>\s*\) : null\}/);
    expect(panel).toContain("ListHeaderComponent={header}");
    const header = panel.slice(panel.indexOf("  const header = ("), panel.indexOf("  return (\n    <>"));
    expect(header).toContain("<WishlistTools");
  });

  it("retours du build 2 : tout le haut des Envies défile avec la grille (permis : dans l'en-tête de la liste)", () => {
    const header = panel.slice(panel.indexOf("  const header = ("), panel.indexOf("  return (\n    <>"));
    // Croquis 40 (16 décembre 2026) : l'entrée d'Enregistrements remplace « Mes envies | Reçues » et le signet des seules
    // publications enregistrées ; les puces des collections sont celles de la puce Collections d'Enregistrements.
    for (const part of ['testID="entree-enregistrements"', 'testID="qui-voit-vos-envies"', 'accessibilityRole="tablist"', 'testID="options-collection"', "<WishAlertNewsBanner", "<WishlistTools"]) {
      expect(header).toContain(part);
    }
  });

  it("refusé : rien de fixe entre les onglets du profil et la grille (ni sous-onglets, ni phrase, ni signet, ni puces)", () => {
    const outside = panel.slice(panel.indexOf("  return (\n    <>"), panel.indexOf("<FlatList"));
    for (const part of ['testID="entree-enregistrements"', 'accessibilityRole="tablist"', "<WishlistTools", "<Text style={styles.privateNote}"]) {
      expect(outside).not.toContain(part);
    }
    // Lot « navigation » : l'en-tête du profil (header) passe tout en haut de la liste.
    // Retours du build 3 (barre flottante) : plus l'espace du bas sous la barre (bottomSpace).
    // Build 11, troisième vague : `onSearchChange`, la recherche ouverte en haut de l'écran (le Profil range sa barre).
    // Croquis 40 : `place` (l'onglet Envies du Profil, ou les puces Pièces et Collections d'Enregistrements) ; « Reçues »
    // n'est plus ici : c'est la puce d'Enregistrements, avec son « tirer pour rafraîchir » (R24).
    // Croquis 57 (validé par le fondateur le 16 décembre 2026) : la collection à ouvrir d'abord dans la puce Collections,
    // et le passage sur place à cette puce depuis la rangée « Mes collections » d'Enregistrements.
    expect(panel).toMatch(
      /<MyWishlist\s+news=\{news\}\s+place=\{place\}\s+profileHeader=\{header\}\s+bottomSpace=\{bottomSpace\}\s+attachScroll=\{attachScroll\}\s+onSearchChange=\{onSearchChange\}\s+scrollProps=\{scrollProps\}\s+initialCollectionId=\{initialCollectionId\}\s+onOpenCollection=\{onOpenCollection\}\s+\/>/
    );
    expect(panel).not.toContain("<ReceivedPieces");
    const hub = read("app/(app)/enregistrements.tsx");
    expect(hub).toMatch(/<ScrollView \{\.\.\.scrollProps\} refreshControl=\{<AppRefreshControl refreshing=\{received\.refreshing\} onRefresh=\{\(\) => void received\.refresh\(\)\} \/>\} showsVerticalScrollIndicator=\{false\} showsHorizontalScrollIndicator=\{false\}>\s*<ReceivedPieces list=\{received\} \/>/);
    // Chargement compris : une seule liste, l'en-tête n'est jamais recréé quand une puce est choisie.
    expect(panel.match(/<FlatList/g)).toHaveLength(1);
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

  it("l'entrée d'Enregistrements (le signet et son nom) et le cadenas : nommés, 44 points", () => {
    const header = panel.slice(panel.indexOf("  const header = ("), panel.indexOf("  return (\n    <>"));
    // Croquis 40 : le bouton commun en texte seul (44 pt sous le doigt, R9), le signet devant son nom écrit.
    expect(header).toMatch(/\{place === "profile" \? \(\s*<Button\s+variant="tertiary"\s+label=\{t\.savedHub\.title\}\s+accessibilityHint=\{t\.savedHub\.entryHint\}\s+icon=\{\(tint\) => <BookmarkIcon size=\{22\} tint=\{tint\} \/>\}\s+onPress=\{\(\) => router\.push\(savedHubRoute\(\)\)\}/);
    expect(header).toContain("accessibilityLabel={t.wishlist.privacyTitle}");
    // Charte (R2) : le « ••• » est le menu commun ; sa zone de 44 pt et son nom pour VoiceOver (components/action-menu.tsx).
    expect(header).toContain("label={t.collections.ownOptionsLabel(selected.name)}");
    expect(panel).toContain("iconButton: { minWidth: size.touchTarget, minHeight: size.touchTarget");
  });

  it("« Qui voit vos Envies » : la phrase de confidentialité, mot pour mot, dans une feuille qui se ferme", () => {
    // Charte d'homogénéité (croquis 27) : le titre centré de la feuille commune, « Compris » en bouton principal en bas.
    const sheet = panel.slice(panel.indexOf("<Sheet\n        visible={privacyOpen}"), panel.indexOf("</Sheet>"));
    expect(sheet).toContain("title={t.wishlist.privacyTitle}");
    // Étagères des amis (refonte) : trois états (montrées, éteint, absent), dans lib/friend-shelves.ts ; fonction absente : celle d'avant, mot pour mot.
    expect(sheet).toContain("{wishlistPrivacyNote(profile, collectionsAvailable.enabled)}");
    expect(sheet).toContain("onClose={() => setPrivacyOpen(false)}");
    expect(sheet).toContain("{t.wishlist.privacyOk}");
  });

  it("la ligne du total est lue avec des virgules et annoncée quand elle change", () => {
    expect(tools).toContain('accessibilityLabel={total.label} accessibilityLiveRegion="polite"');
  });

  it("le prix de chaque envie reste affiché sur sa carte", () => {
    // Plus grande taille du texte (retours du build 11, point 69) : le prix ne grandit que tant que ses mots tiennent dans la case.
    expect(panel).toContain(
      '{displayPrice(item) ? (\n                      <Text style={styles.price} maxFontSizeMultiplier={wordSafeMaxScale(displayPrice(item) ?? "", font.caption, wishCellWidth)}>\n                        {displayPrice(item)}\n                      </Text>\n                    ) : null}'
    );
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
    expect(fr.wishlist.totalLine(12, "1 249 €", "all")).toBe("12\u00a0envies · total 1 249 €");
    expect(fr.wishlist.totalLine(1, "120 €", "search")).toBe("1\u00a0envie trouvée · total 120 €");
    expect(fr.wishlist.noPriceLine(3, "collection")).toBe("3\u00a0envies dans cette collection · aucun prix indiqué");
    expect(fr.wishlist.totalWithoutPrice(2)).toBe("+ 2\u00a0sans prix");
    expect(fr.wishlist.totalOtherCurrency(1)).toBe("+ 1 dans une autre devise");
    expect(fr.wishlist.totalOtherCurrency(3)).toBe("+ 3\u00a0dans d'autres devises");
    expect(en.wishlist.totalLine(1, "€120", "all")).toBe("1 wish · total €120");
    expect(en.wishlist.totalLine(12, "€1,249", "collection")).toBe("12 wishes in this collection · total €1,249");
    expect(en.wishlist.totalOtherCurrency(2)).toBe("+ 2 in other currencies");
    expect(en.wishlist.totalWithoutPrice(1)).toBe("+ 1 without a price");
  });

  it("retours du build 2 : les nouveaux textes, en français et en anglais", () => {
    expect(fr.wishlist.privacyTitle).toBe("Qui voit vos Envies");
    expect(en.wishlist.privacyTitle).toBe("Who can see your Wishlist");
    // Glossaire (R30, charte d'homogénéité du 16 décembre 2026) : « OK » accuse réception.
    expect([fr.wishlist.privacyOk, en.wishlist.privacyOk]).toEqual(["OK", "OK"]);
    expect([fr.wishlist.searchClose, en.wishlist.searchClose]).toEqual(["Fermer la recherche", "Close search"]);
    expect(fr.wishlist.sortShort).toEqual({ recent: "Récentes", price_asc: "Prix ↑", price_desc: "Prix ↓" });
    expect(en.wishlist.sortShort).toEqual({ recent: "Recent", price_asc: "Price ↑", price_desc: "Price ↓" });
    // VoiceOver lit le nom entier du tri, jamais la flèche.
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
