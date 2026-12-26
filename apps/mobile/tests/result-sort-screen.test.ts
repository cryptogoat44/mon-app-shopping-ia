import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import { formatPrice } from "../src/lib/format";
import { DEFAULT_RESULT_VIEW, keptResultView, parseResultView, resultLayout, serializeResultView, type ResultView } from "../src/lib/result-sort";

// Tri des résultats (2026-11-08) : écran Résultat et composants. Pas de rendu
// de composants ici (vitest.config.ts) : les fichiers sont lus, comme pour la
// section « Sans prix » (no-price-section.test.ts) ; la disposition elle-même
// est testée dans result-sort.test.ts (resultLayout).
const read = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");
const screen = read("app/(app)/spot/result.tsx");
const bar = read("components/result-sort-bar.tsx");
const list = read("components/price-sorted-list.tsx");
const card = read("components/proposal-card.tsx");
const complement = read("components/result-complement.tsx");
const preferences = read("lib/preferences-context.tsx");
const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, " ");

describe("le contrôle de tri, en haut de la liste", () => {
  it("trois choix exclusifs, annoncés comme un groupe de boutons radio (état coché aussi sur le site)", () => {
    expect(bar).toContain('accessibilityRole="radiogroup" accessibilityLabel={t.result.sortLabel}');
    // Charte d'homogénéité (R1, croquis 27, 16 décembre 2026) : les lignes de la feuille commune ; une ligne avec
    // `checked` est un bouton radio coché ou non (aussi aria-checked sur le site, components/sheet.tsx).
    expect(bar).toContain("checked={selected}");
    const row = read("components/sheet.tsx");
    expect(row).toContain('accessibilityRole={accessibilityRole ?? (choice ? "radio" : "button")}');
    expect(row).toContain("aria-checked={choice ? checked : undefined}");
    for (const [value, label] of [
      ["relevance", "t.result.sortRelevance"],
      ["price_asc", "t.result.sortPriceAsc"],
      ["price_desc", "t.result.sortPriceDesc"],
    ]) {
      expect(bar).toContain(`{ value: "${value}", label: ${label} }`);
    }
    // Toucher un choix change le tri ; le choix en cours ne change rien. Lot « fidélité aux maquettes » : les trois
    // choix sont dans la feuille de la pastille, et tout toucher sur une ligne la ferme.
    expect(bar).toContain("onPress={() => sheet.current?.close(() => { close(); if (!selected) onChange({ ...view, sort: option.value }); })}");
    expect(bar).not.toContain("onPress={() => onChange({ ...view, sort: option.value })}");
    const sheet = bar.slice(bar.indexOf("<Sheet ref={sheet}"), bar.indexOf("</Sheet>"));
    expect(sheet).toContain('accessibilityRole="radiogroup" accessibilityLabel={t.result.sortLabel}');
    expect(sheet).toContain("testID={`sort-${option.value}`}");
    // La feuille commune se ferme par le voile, le glissé, le retour d'Android et Échap (onClose).
    expect(sheet).toContain("onClose={close}");
    // La pastille : un bouton qui dit le tri choisi ; refusé : la feuille d'iOS (absente du site), un hitSlop.
    expect(bar).toContain('testID="sort-menu"');
    // Lot « finitions de l'œil » : avec le verdict à l'œil, le résumé des prix est lu dans le nom de la pastille du tri.
    // Build 11, troisième vague (croquis 17) : le même nom pour la pastille du site et le menu d'iOS de l'iPhone.
    expect(bar).toContain("const label = hiddenSummary ? `${t.result.sortMenuLabel(current.label)}. ${hiddenSummary}` : t.result.sortMenuLabel(current.label);");
    expect(bar).toContain("accessibilityLabel={label}");
    expect(bar).toContain("label={label}");
    expect(bar).not.toContain("ActionSheetIOS");
    expect(bar).not.toContain("hitSlop");
  });

  it("« Avec prix seulement » : un interrupteur, avec son libellé et ce qu'il fait", () => {
    expect(bar).toContain('accessibilityRole="switch"');
    expect(bar).toContain("aria-checked={view.withPriceOnly}");
    expect(bar).toContain("accessibilityLabel={t.result.withPriceOnly}");
    expect(bar).toContain("accessibilityHint={t.result.withPriceOnlyHint}");
    expect(bar).toContain("onChange({ ...view, withPriceOnly: !view.withPriceOnly })");
  });

  it("zones tactiles de 44 points au moins", () => {
    expect(bar.match(/minHeight: size\.touchTarget/g)?.length).toBeGreaterThanOrEqual(3);
  });

  it("l'écran le place en haut, avant « Votre pièce » et la grande carte ; les filtres viennent de l'appareil, le tri de cette recherche", () => {
    // Retours du build 4 : la rangée de pastilles (collée en haut) puis la ligne grise, deux enfants de la page.
    // Croquis 29 (validé par le fondateur le 16 décembre 2026) : la ligne grise passe sous le prix de la grande carte quand
    // il y en a une ; « Votre pièce » est posée sur la grande image.
    // Croquis 47 (16 décembre 2026) : « À propos ⓘ » au bout de la rangée (components/about-results.tsx).
    const sortBar = screen.indexOf("<ResultSortBar\n          view={view}\n          onChange={changeView}\n          summary={summaryText}\n          stockShown={stockFilterShown(result, view)}\n          verdict={verdictNode}\n          onLayout={heroReveal.onStickyLayout}\n          // Croquis 47 : UN « À propos ⓘ » au bout de la rangée collée, à la place des ⓘ éparpillés.\n          trailing={<AboutResultsLink facts={about} />}\n        />");
    expect(sortBar).toBeGreaterThan(-1);
    expect(sortBar).toBeLessThan(screen.indexOf("<ResultInfoLine summary={summaryText} verdict={verdictNode} shopsAwaited={shopsAwaited} />"));
    expect(sortBar).toBeLessThan(screen.indexOf("<YourPieceChip image={yourPiece} action={yourPieceAction} />"));
    expect(sortBar).toBeLessThan(screen.indexOf("onLayout={heroReveal.onHeroLayout}"));
    expect(screen).toContain("const { resultView: keptView, chooseResultView } = usePreferences();");
    expect(screen).toContain("const view: ResultView = { ...keptView, sort };");
  });
});

describe("« Pertinence » : l'écran d'avant, dans le même ordre", () => {
  it("la disposition vient de resultLayout (identique à price-first sans filtre, result-sort.test.ts)", () => {
    expect(screen).toContain("const layout = resultLayout(result ?? NO_LISTS, view, { selectedIndex, pickedInPriceList, country: startOptions.country });");
  });

  it("mêmes sections, dans le même ordre : autres propositions, ligne d'attente, boutiques, vos mots, « Sans prix »", () => {
    let from = screen.indexOf(") : (", screen.indexOf("{priceSort ? ("));
    // Croquis 42 (16 décembre 2026) : « Que cherchez-vous ? » reste tout en bas, ouvert depuis la feuille « Ce n'est pas
    // la bonne pièce ? » (ou parti de lui-même), plus affiché d'office.
    for (const marker of ["{t.result.otherProposals}", "<ShopsPending />", '<ResultComplement source="ai"', 'source="words"', "<NoPriceSection", "textSearch(!describeOpen)"]) {
      const at = screen.indexOf(marker, from);
      expect(at, marker).toBeGreaterThan(from);
      from = at;
    }
  });

  it("la grande carte : en « Pertinence », toujours celle de l'écran, jamais retirée par un filtre (resultLayout)", () => {
    expect(screen).toContain("const showBigCard = layout.bigCard !== null;");
    expect(screen).toContain("{showBigCard ? (");
    // Build 11 (point 7a) : « Avec prix » ou « En stock » qui ne la retient pas : à sa place, ce qui lui manque à la suite
    // du surtitre (« Meilleure proposition · Sans prix affiché ») ; ses boutons restent. Build 13 (26 décembre 2026) :
    // plus jamais grisée, ni sa photo ni son nom (« la pièce n'apparaît pas correctement, elle est grisée »).
    expect(screen).toContain("const bigOutside = layout.bigCardOutside;");
    expect(screen).not.toMatch(/dimmed|nameOutside/);
    expect(read("components/piece-gallery.tsx")).not.toMatch(/dimmed|opacity: 0\.5/);
    expect(screen).toContain("{bigOutside ? <Text style={styles.outsideNote}>{` ·\\u00a0${t.result.bigCardOutside[bigOutside]}`}</Text> : null}");
    expect(screen).not.toMatch(/bigOutside[^\n]*disabled/);
    expect(screen).toContain('<Text style={styles.name} accessibilityRole="header" maxFontSizeMultiplier={wordSafeMaxScale(piece.name, font.title, pageWidth, "serif")}>');
    // Après la revue : tout est épuisé et « En stock » est choisi (emptyWithStockFilter avec bigCardOutside « stock »,
    // stock-visible.test.ts). La carte gardée est juste sous l'encart : il ne dit plus « Aucune proposition… »
    // (contredit par la carte), mais « Aucune autre proposition… ».
    expect(screen).toContain("<FiltersEmpty others={bigOutside !== null} onShowAll={() => changeView({ ...view, withPriceOnly: false, inStockOnly: false })} />");
    expect(bar).toContain("{others ? t.result.filtersEmptyOthers : t.result.filtersEmpty}");
    expect(fr.result.filtersEmptyOthers).toBe("Aucune autre proposition ne correspond à ces filtres pour l'instant.");
    expect(en.result.filtersEmptyOthers).toBe("No other suggestions match these filters for now.");
    // `piece` : en « Pertinence », celle de selectedIndex ; en tri par prix, la carte du tri (retours du build 5).
    expect(screen).toContain("const bigIndex = priceSort && layout.bigCard !== null ? layout.bigCard : selectedIndex;");
    expect(screen).toContain("const piece = result ? (allPieces(result)[bigIndex] ?? null) : null;");
    // « Ce n'est pas la bonne pièce ? » : un seul lien, en haut, avant la grande carte, quelle que soit la vue.
    // (Celui de l'attente, invisible et intouchable, ne fait que garder sa place : onPress={noop}.)
    expect(screen.match(/<CorrectionsLink (?![^>]*onPress=\{noop\})/g)?.length).toBe(1);
    expect(screen.indexOf("<CorrectionsLink trailing={Boolean(videoLink)}")).toBeLessThan(screen.indexOf("{showBigCard ? ("));
    expect(screen).not.toContain("{!showBigCard && sheetActions.length > 0 ? <CorrectionsLink");
  });

  it("« Le moins cher » sur la carte concernée, grande carte comprise", () => {
    // Grande carte : sur la rangée des mentions (correctif du lot « finitions de l'œil »).
    expect(screen).toContain("{cheapestBadge ? <CheapestBadge inline /> : null}");
    // Tri par prix : le surtitre dit déjà « Le moins cher », la pastille n'est pas répétée.
    expect(screen).toContain("const cheapestBadge = !priceSort && bigIndex === cheapest;");
    expect(screen).toContain("cheapest={index === cheapest}");
    // Assemblage 5 : le bloc des mots du lot 7A (WordsOutcome) montre aussi « Le moins cher » sur ses cartes.
    expect(screen.match(/cheapestIndex=\{cheapest\}/g)?.length).toBe(4);
    expect(screen).toMatch(/<WordsOutcome[^>]*cheapestIndex=\{cheapest\}/);
    expect(complement).toContain("cheapest={index === cheapestIndex}");
  });
});

// Retours du build 5 (« le même écrin partout ») : en tri par prix, la même page qu'en « Pertinence ».
describe("tri par prix : la même page qu'en « Pertinence »", () => {
  it("la grande carte, puis « Autres propositions » et son compteur, la ligne d'attente des boutiques au-dessus", () => {
    const branch = screen.slice(screen.indexOf("{priceSort ? ("), screen.indexOf(") : (", screen.indexOf("{priceSort ? (")));
    expect(screen.indexOf("{showBigCard ? (")).toBeLessThan(screen.indexOf("{priceSort ? ("));
    expect(branch).toContain("{result.complement?.pending ? <ShopsPending /> : null}");
    expect(branch).toContain("{t.result.otherProposals}");
    // Le compteur : les cartes rangées sous ce titre (lib/result-sort.ts, priceListHeadCount) ; refusé : toute la liste, sans prix compris.
    expect(branch).toContain("{priceListHeadCount(priceList)}");
    expect(branch).toContain("accessibilityLabel={t.result.count(priceListHeadCount(priceList), null)}");
    expect(branch).not.toContain("{priceList.length}");
    expect(branch).not.toContain("t.result.count(priceList.length");
    expect(branch).toContain("<PriceSortedList key={priceSort} items={priceList} cheapestIndex={cheapest} onSelect={selectPiece} placements={placements} />");
    expect(branch.indexOf("<ShopsPending />")).toBeLessThan(branch.indexOf("{t.result.otherProposals}"));
    expect(branch.indexOf("{t.result.otherProposals}")).toBeLessThan(branch.indexOf("<PriceSortedList"));
  });

  it("les mêmes cartes à deux colonnes qu'« Autres propositions » ; refusé : la ligne à petite vignette, où que ce soit", () => {
    expect(list).toContain('column={i % 2 === 0 ? "left" : "right"}');
    expect(list).toContain("rowHasMarks={rowHasMarksAt(");
    expect(list).toContain("cheapest={index === cheapestIndex}");
    // Retours du build 5 : « Plus de propositions » quand un prix lu s'est écrit sur une de ces cartes (même place).
    expect(list).toContain("{someShowPrice ? t.result.morePiecesTitle : t.result.withoutPriceTitle}");
    expect(list).toContain("PRICE_LIST_SHOWN_FIRST");
    expect(list).not.toContain('variant="row"');
    expect(list).not.toContain("FadeIn");
    expect(card).not.toContain('variant === "row"');
    expect(card).not.toContain("rowImage");
  });

  it("la page ne saute pas quand une boutique arrive au-dessus : position gardée (iPhone), en tri par prix seulement", () => {
    // Repère cherché dès le haut de la liste (0 : « verdict-place » d'abord ; tests/resultats-b4.test.ts).
    expect(screen).toContain('maintainVisibleContentPosition={priceSort && Platform.OS !== "web" ? { minIndexForVisible: PRICE_SORT_ANCHOR_FROM } : undefined}');
    // Les boutiques ensuite ne font jamais défiler l'écran : aucun défilement lié à leur arrivée.
    const shopsEffect = screen.slice(screen.indexOf("const shopsSearchId"), screen.indexOf("function brandArrival"));
    expect(shopsEffect).not.toMatch(/scrollTo|reveal/i);
    // Retours du build 5 : seule exception, la pièce chez sa marque devenue grande carte sans aucun geste, jamais trié par prix.
    expect(shopsEffect).toContain("brandArrivalRef.current(shopsSearchId, outcome);");
    const brand = screen.slice(screen.indexOf("function brandArrival"), screen.indexOf("const lateQuery"));
    expect(brand).toContain("if (!before || priceSortRef.current || choiceRef.current.chosen !== null) return;");
    expect(brand.match(/scrollTo|revealHero/g)).toEqual(["revealHero"]);
  });

  it("une carte touchée passe en grand avec ses boutons, retenue (même geste qu'en « Pertinence ») ; changer de tri rend la main au tri", () => {
    const select = screen.slice(screen.indexOf("function selectPiece"), screen.indexOf("function changeView"));
    expect(select).toContain("updateChoice((current) => chooseCard(current, index, startIndex, placements.get(index)));");
    expect(select).toContain("if (priceSort) setPickedInPriceList(true);");
    expect(screen).not.toContain("function selectFromPriceList");
    const change = screen.slice(screen.indexOf("function changeView"), screen.indexOf("/** « Résultats pour vos mots » vient d'arriver"));
    expect(change).toContain("setPickedInPriceList(false);");
    expect(change).toContain("setSort(next.sort);");
    expect(change).toContain("chooseResultView(view, next);");
    // Rouvert depuis « Récemment spottées » : la pièce de la vignette, comme une carte touchée.
    expect(screen).toContain("const [pickedInPriceList, setPickedInPriceList] = useState(Boolean(matchId));");
  });

  it("agir sur la grande carte du tri la retient elle, pas celle de « Pertinence »", () => {
    const hold = screen.slice(screen.indexOf("function holdPiece"), screen.indexOf("async function handleOpenMerchant"));
    expect(hold).toContain("updateChoice((current) => chooseCard(current, bigIndex, startIndex, placements.get(bigIndex)));");
    expect(hold).toContain("setPickedInPriceList(true);");
  });

  it("surtitre exactement vrai en tri par prix ; refusé : « Meilleure proposition »", () => {
    expect(screen).toContain("sortedCardLabelText(sortedCardLabel(bigIndex, priceSort,");
    const text = screen.slice(screen.indexOf("function sortedCardLabelText"), screen.indexOf("const PRICE_WEIGHT"));
    expect(text).toContain("t.result.cheapestBadge");
    expect(text).toContain("t.result.mostExpensive");
    expect(text).not.toContain("bestProposal");
    expect(text).not.toContain("bestWithPrice");
  });

  it("seul texte nouveau : « Le plus cher » / « Highest price »", () => {
    expect(fr.result.mostExpensive).toBe("Le plus cher");
    expect(en.result.mostExpensive).toBe("Highest price");
    expect(fr.result.cheapestBadge).toBe("Le moins cher");
  });

  it("vos mots arrivés en tri par prix : rien à montrer d'office, l'écran ne bouge pas", () => {
    expect(screen).toContain("const reveal = priceSortRef.current ? null : wordsArrivalReveal(result, next, choiceRef.current, startOptions);");
  });
});

describe("filtres gardés sur l'appareil (même façon que la langue et l'apparence) ; le tri, jamais (b9)", () => {
  it("lu au démarrage avec la langue, écrit à chaque changement, toujours sous try/catch", () => {
    expect(preferences).toContain("return keptResultView(parseResultView(await AsyncStorage.getItem(RESULT_VIEW_STORAGE_KEY)));");
    expect(preferences).toContain("await AsyncStorage.setItem(RESULT_VIEW_STORAGE_KEY, serializeResultView(kept));");
    for (const call of ["AsyncStorage.getItem(RESULT_VIEW_STORAGE_KEY)", "AsyncStorage.setItem(RESULT_VIEW_STORAGE_KEY"]) {
      const before = preferences.slice(0, preferences.indexOf(call));
      expect(before.lastIndexOf("try {"), call).toBeGreaterThan(before.lastIndexOf("catch"));
      expect(preferences.indexOf("} catch {", before.length), call).toBeGreaterThan(before.length);
    }
    expect(preferences).toContain('track("result_view_changed", change);');
    // L'événement compare au tri et aux filtres de l'écran (le tri n'est plus dans les préférences).
    expect(preferences).toContain("const change = resultViewChangeProps(current, next);");
  });

  it("une nouvelle recherche s'ouvre en « Pertinence » même si un tri par prix a été choisi avant", () => {
    // Recherche 1 : « Prix décroissant » choisi, avec « Avec prix seulement ».
    const chosen: ResultView = { sort: "price_desc", withPriceOnly: true };
    // Ce que l'app en garde, en mémoire (PreferencesProvider) comme sur l'appareil : le filtre, jamais le tri.
    const kept = keptResultView(chosen);
    expect(kept).toEqual({ sort: "relevance", withPriceOnly: true });
    expect(parseResultView(serializeResultView(kept))).toEqual(kept);
    expect(preferences).toContain("const kept = keptResultView(next);");
    expect(preferences).toContain("setStored((previous) => (previous ? { ...previous, resultView: kept } : previous));");
    expect(preferences).not.toContain("resultView: next");
    expect(preferences).not.toContain("serializeResultView(next)");
    // Un « Prix décroissant » gardé sur le téléphone par une version précédente : ignoré au lancement, sans bruit ;
    // le filtre gardé avec lui reste (aucun autre réglage touché).
    expect(keptResultView(parseResultView(JSON.stringify({ sort: "price_desc", withPriceOnly: false })))).toEqual(DEFAULT_RESULT_VIEW);
    expect(keptResultView(parseResultView(JSON.stringify({ sort: "price_asc", withPriceOnly: true, inStockOnly: true })))).toEqual({ sort: "relevance", withPriceOnly: true, inStockOnly: true });
    // Recherche 2 (ou rouverte depuis l'historique) : un nouvel écran, dont le tri part de « Pertinence » ; seul un
    // geste sur cet écran le change, pour cette recherche seulement.
    expect(DEFAULT_RESULT_VIEW.sort).toBe("relevance");
    expect(screen).toContain("const [sort, setSort] = useState<ResultSort>(DEFAULT_RESULT_VIEW.sort);");
    expect(screen).toContain("const view: ResultView = { ...keptView, sort };");
    expect(screen).not.toContain("const { resultView: view");
    expect(screen.match(/setSort\(/g)).toEqual(["setSort("]);
    // L'écran qui s'ouvre est celui de « Pertinence » (aucune liste triée par prix), le filtre gardé compris.
    const options = { selectedIndex: 0, pickedInPriceList: false, country: "fr" };
    expect(resultLayout({ pieces: [] }, chosen, options).priceList).not.toBeNull();
    expect(resultLayout({ pieces: [] }, { ...kept, sort: DEFAULT_RESULT_VIEW.sort }, options).priceList).toBeNull();
  });
});

describe("textes en français et en anglais", () => {
  it("le contrôle, le filtre et la pastille", () => {
    expect([fr.result.sortRelevance, fr.result.sortPriceAsc, fr.result.sortPriceDesc]).toEqual(["Pertinence", "Prix croissant", "Prix décroissant"]);
    expect([en.result.sortRelevance, en.result.sortPriceAsc, en.result.sortPriceDesc]).toEqual(["Relevance", "Price: low to high", "Price: high to low"]);
    expect(fr.result.sortLabel).toBe("Trier les résultats");
    expect(en.result.sortLabel).toBe("Sort results");
    expect(fr.result.withPriceOnly).toBe("Avec prix seulement");
    expect(en.result.withPriceOnly).toBe("With a price only");
    expect(fr.result.cheapestBadge).toBe("Le moins cher");
    expect(en.result.cheapestBadge).toBe("Lowest price");
    // Vouvoiement, jamais de tutoiement.
    expect(fr.result.withPriceOnlyHint).toBe("Masque les propositions sans prix.");
    expect(fr.result.showAllProposals).toBe("Afficher aussi les propositions sans prix");
  });

  it("la ligne des prix, au pluriel et au singulier, prix dans sa devise d'origine", () => {
    expect(plain(fr.result.offersSummary(12, formatPrice(29, "EUR", "fr")))).toBe("12 offres · à partir de 29 €");
    expect(plain(fr.result.offersSummary(1, formatPrice(29.5, "EUR", "fr")))).toBe("1 offre · 29,50 €");
    expect(en.result.offersSummary(12, formatPrice(29, "EUR", "en"))).toBe("12 offers · from €29");
    expect(en.result.offersSummary(1, formatPrice(29, "USD", "en"))).toBe("1 offer · $29");
  });
});
