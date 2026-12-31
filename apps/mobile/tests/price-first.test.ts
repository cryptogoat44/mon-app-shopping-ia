import { describe, expect, it } from "vitest";
import type { MatchOrigin, ProductMatch, ProductSearch, SearchComplement } from "@monapp/shared-types";
import type { Piece, SpotResult } from "../src/api/types";
import { allPieces } from "../src/lib/result-sections";
import { toSpotResult, withTextSearch } from "../src/lib/spot-result";
import { reopenParams } from "../src/lib/recent-searches";
import {
  bestProposalIndex,
  bigCardLabel,
  chooseCard,
  clickPlacements,
  closestIndex,
  hasPrice,
  holdCard,
  NO_CHOICE,
  noPriceNoticeShown,
  priceFirstSections,
  startIndexOf,
  startProposalIndex,
  wordsArrivalReveal,
  wordsSortNote,
  type BigCardChoice,
  type StartOptions,
} from "../src/lib/price-first";

// DÉCISION DU FONDATEUR DU 30 DÉCEMBRE 2026 : « classer ces résultats, peu
// importe le prix, le stock, etc., du plus proche de la recherche qui a été
// faite ». Elle remplace « prix d'abord » (3 novembre 2026) : la grande carte
// est la plus proche, même sans prix ou épuisée ; plus rien n'est replié sous
// « Sans prix » ; chaque carte est à sa place. L'ordre du serveur et les
// indices de l'écran ne changent jamais.
type Lists = Pick<SpotResult, "pieces" | "complement">;

/** Une proposition : son identifiant dit son origine et si elle a un prix (« l3€ » : 3ᵉ de Lens, avec prix). */
function piece(id: string, price: number | null, origin?: MatchOrigin): Piece {
  return {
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
    ...(origin ? { origin } : {}),
  };
}

/** « € » : avec prix ; « - » : sans prix. Ex. lists("-€-", "€") : 3 de Lens (la 2ᵉ seule avec prix), 1 « boutiques ». */
function lists(lens: string, shopping = "", words = "", withComplement = shopping !== "" || words !== ""): Lists {
  const make = (marks: string, prefix: string, origin?: MatchOrigin) =>
    [...marks].map((mark, i) => piece(`${prefix}${i + 1}${mark === "€" ? "€" : ""}`, mark === "€" ? 49 + i : null, origin));
  return {
    pieces: make(lens, "l"),
    ...(withComplement
      ? { complement: { shopping: make(shopping, "s", "shopping"), words: make(words, "w", "words"), status: "shown" as const, query: null, suggestText: false, textStatus: null } }
      : {}),
  };
}

const ids = (items: { piece: Piece }[]) => items.map(({ piece: p }) => p.id);
const idAt = (result: Lists, index: number) => allPieces(result)[index]?.id;

describe("la grande carte proposée d'office : la plus proche de la recherche", () => {
  it("la première de la recherche visuelle, même sans prix quand d'autres en ont un (30 décembre 2026 ; avant : la première avec prix)", () => {
    const result = lists("--€-€", "€", "€");
    expect(idAt(result, bestProposalIndex(result))).toBe("l1");
    expect(bestProposalIndex(lists("---", "€€"))).toBe(0);
    expect(bestProposalIndex(lists("---", "", "€-"))).toBe(0);
    expect(bestProposalIndex(lists("---"))).toBe(0);
  });

  it("ni le prix, ni la devise, ni le stock ne la changent ; dans aucun pays", () => {
    for (const first of [{ priceFrom: 0 }, { priceFrom: 269, currency: "$MX" }, { inStock: false }, { priceFrom: 900, currency: "EUR", inStock: false }] as Partial<Piece>[]) {
      const result: Lists = { pieces: [{ ...piece("l1", null), ...first }, piece("l2", 29)] };
      for (const country of ["fr", "us", undefined]) expect(bestProposalIndex(result, country)).toBe(0);
    }
  });

  it("recherche visuelle vide (rien trouvé, puis vos mots) : la première du complément, avec ou sans prix", () => {
    expect(bestProposalIndex(lists("", "", "-€"))).toBe(0);
    expect(bestProposalIndex(lists("", "", "€-"))).toBe(0);
  });

  it("aucune proposition : indice 0, et aucune place pour les statistiques", () => {
    expect(bestProposalIndex({ pieces: [] })).toBe(0);
    expect(clickPlacements({ pieces: [] }, 0).size).toBe(0);
  });
});

describe("boutiques ensuite (2026-11-08) : des boutiques arrivées après l'affichage ne changent rien au-dessus", () => {
  /** Les mêmes listes, boutiques arrivées après le premier affichage. */
  const late = (result: Lists): Lists => ({ ...result, complement: { ...result.complement!, late: true } });

  it("la grande carte et « Autres propositions » restent les mêmes, avec ou sans prix", () => {
    for (const lens of ["---", "-€-", "€--"]) {
      const before = lists(lens);
      const after = late(lists(lens, "€€", "€"));
      expect(startProposalIndex(after)).toBe(startProposalIndex(before));
      expect(ids(priceFirstSections(after, 0).others)).toEqual(ids(priceFirstSections(before, 0).others));
      expect(noPriceNoticeShown(after, 0)).toBe(noPriceNoticeShown(before, 0));
    }
  });
});

describe("les sections : chaque carte à sa place, du plus proche au moins proche", () => {
  it("avec et sans prix mêlés, dans l'ordre reçu ; rien n'est replié (30 décembre 2026 ; avant : « Sans prix » en dernier)", () => {
    const result = lists("-€-€€-", "€-", "€");
    const sections = priceFirstSections(result, 0);
    expect(ids(sections.others)).toEqual(["l2€", "l3", "l4€", "l5€", "l6"]);
    expect(ids(sections.shopping)).toEqual(["s1€", "s2"]);
    expect(ids(sections.words)).toEqual(["w1€"]);
    expect(Object.keys(sections).sort()).toEqual(["others", "shopping", "words"]);
  });

  it("une épuisée garde sa place", () => {
    const result: Lists = { pieces: [piece("l1", 10), { ...piece("l2", 20), inStock: false }, piece("l3", 30)] };
    expect(ids(priceFirstSections(result, 0).others)).toEqual(["l2", "l3"]);
  });

  it("une seule proposition : rien d'autre à montrer, avec ou sans prix", () => {
    for (const marks of ["€", "-"]) expect(priceFirstSections(lists(marks), 0)).toEqual({ others: [], shopping: [], words: [] });
  });

  it("une autre proposition mise en grand : la première revient à sa place, en tête", () => {
    expect(ids(priceFirstSections(lists("-€-€"), 2).others)).toEqual(["l1", "l2€", "l4€"]);
  });

  it("les indices restent ceux de la liste complète de l'écran", () => {
    const result = lists("-€", "€", "-");
    const sections = priceFirstSections(result, bestProposalIndex(result));
    for (const { piece: p, index } of [...sections.others, ...sections.shopping, ...sections.words]) expect(allPieces(result)[index]).toBe(p);
  });

  it("la recherche par les mots ajoute à la fin : aucune proposition déjà affichée ne change d'indice, ni la grande carte", () => {
    const before = lists("--", "", "", true);
    const after = lists("--", "", "€-");
    expect(bestProposalIndex(after)).toBe(bestProposalIndex(before));
    allPieces(before).forEach((p, index) => expect(allPieces(after)[index]?.id).toBe(p.id));
  });
});

describe("place de chaque proposition pour les statistiques du clic", () => {
  it("une place par proposition de l'écran, de 1 à N, et un rang égal à l'ordre du serveur", () => {
    const result = lists("-€--€", "€-", "-€");
    const placements = clickPlacements(result, bestProposalIndex(result));
    expect(placements.size).toBe(allPieces(result).length);
    for (const [index, placement] of placements) expect(placement).toEqual({ rank: index + 1, displayed_position: index + 1 });
  });

  it("une autre grande carte d'office (la pièce chez sa marque) : place 1 pour elle, les autres décalées, rangs inchangés", () => {
    const result: Lists = { pieces: [piece("l1", null), piece("l2", 20), { ...piece("l3", 30), brandShop: true }] };
    const placements = clickPlacements(result, bestProposalIndex(result));
    expect([2, 0, 1].map((index) => placements.get(index))).toEqual([
      { rank: 3, displayed_position: 1 },
      { rank: 1, displayed_position: 2 },
      { rank: 2, displayed_position: 3 },
    ]);
  });
});

// ---- Corrections de la relecture (2026-11-05) ----

/** Une proposition telle que le serveur l'envoie (recherche relue ou réponse des mots). */
function match(id: string, price: number | null, origin?: "words" | "shopping", currency = "EUR"): ProductMatch {
  return {
    id,
    rank: 1,
    productName: `Pièce ${id}`,
    brand: null,
    imageUrl: `https://boutique.test/${id}.jpg`,
    imageHdUrl: null,
    priceMin: price,
    priceMax: price,
    currency: price === null ? null : currency,
    merchantName: "Boutique",
    merchantUrl: `https://boutique.test/${id}`,
    affiliateUrl: `https://boutique.test/${id}`,
    feedbackReason: null,
    ...(origin ? { origin } : {}),
  };
}

function searchOf(matches: ProductMatch[], complement?: SearchComplement, extra: Partial<ProductSearch> = {}): ProductSearch {
  return {
    id: "s1",
    sourceUrl: null,
    sourcePlatform: "photo",
    method: "manual_screenshot",
    status: "completed",
    errorMessage: null,
    query: null,
    createdAt: "2026-11-05T10:00:00Z",
    matches,
    ...(complement ? { complement } : {}),
    ...extra,
  };
}

const FR: StartOptions = { country: "fr" };
// Cas de la relecture (E1, ORD-1, F1, E3) : 6 propositions Lens sans prix, « Que
// cherchez-vous ? » proposé, pas de section « boutiques » ; vos mots ramènent des prix.
const LENS6 = ["l1", "l2", "l3", "l4", "l5", "l6"].map((id) => match(id, null));
const WORDS4 = [match("w1", 74, "words"), match("w2", 99, "words"), match("w3", 45, "words"), match("w4", 120, "words")];
const launched = toSpotResult(searchOf(LENS6, { status: "no_query", suggestText: true, textStatus: null }));
// Réponse des mots, ou la même recherche relue après « Annuler », un 409 ou une panne (recoverTextSearch).
const replied = searchOf([...LENS6, ...WORDS4], { status: "no_query", suggestText: false, textStatus: "shown" });
const afterWords = withTextSearch(launched, replied);

/** Ce que result.tsx met en grand pour un geste donné. */
const bigCard = (choice: BigCardChoice, result: SpotResult, options: StartOptions = FR) => allPieces(result)[choice.chosen ?? startIndexOf(choice, result, options)]?.id;

describe("relecture ORD-1, E1, F1 (et F7) : agir sur la grande carte la retient", () => {
  it("sans aucun geste, vos mots ne changent plus la grande carte, même avec des prix (30 décembre 2026)", () => {
    expect(bigCard(NO_CHOICE, launched)).toBe("l1");
    expect(bigCard(NO_CHOICE, afterWords)).toBe("l1");
  });

  it("« Je l'ai achetée », « … », Garder, Partager ou « Voir chez … » touché : vos mots ne la changent plus, relecture comprise", () => {
    const held = holdCard(NO_CHOICE, startIndexOf(NO_CHOICE, launched, FR));
    expect(held).toEqual({ chosen: 0, start: 0, placement: null });
    // La feuille ouverte (Vault, signalement) et le lien de secours visent toujours l1.
    expect(bigCard(held, afterWords)).toBe("l1");
    // Relue après « Annuler » ou un 409 : la même recherche, le même résultat.
    expect(bigCard(held, withTextSearch(launched, structuredClone(replied)))).toBe("l1");
    // Une seconde action ne change rien.
    expect(holdCard(held, 6)).toBe(held);
  });

  it("une carte touchée reste en grand ; agir dessus ensuite ne la remplace pas", () => {
    const chosen = chooseCard(NO_CHOICE, 2, 0, { rank: 3, displayed_position: 3 });
    expect(bigCard(chosen, afterWords)).toBe("l3");
    expect(holdCard(chosen, 0)).toBe(chosen);
  });
});

describe("relecture E3 et E2 : quand vos mots répondent, l'écran montre ce qui a changé", () => {
  it("E3 : la grande carte ne change d'elle-même que si la recherche visuelle n'avait aucune vraie page — l'écran remonte la montrer", () => {
    expect(wordsArrivalReveal(launched, afterWords, NO_CHOICE, FR)).toBe("words");
    const lists6 = LENS6.map((m) => ({ ...m, listing: true as const }));
    const before = toSpotResult(searchOf(lists6, { status: "no_query", suggestText: true, textStatus: null }));
    const after = withTextSearch(before, searchOf([...lists6, ...WORDS4], { status: "no_query", suggestText: false, textStatus: "shown" }));
    expect([bigCard(NO_CHOICE, before), bigCard(NO_CHOICE, after)]).toEqual(["l1", "w1"]);
    expect(wordsArrivalReveal(before, after, NO_CHOICE, FR)).toBe("hero");
  });

  it("E2 : la grande carte ne change pas — l'écran descend sur « Résultats pour vos mots »", () => {
    expect(wordsArrivalReveal(launched, afterWords, holdCard(NO_CHOICE, 0), FR)).toBe("words");
    // Une proposition Lens a un prix : de même, la grande carte reste.
    const priced = [match("l1", null), match("l2", 59), ...LENS6.slice(2)];
    const before = toSpotResult(searchOf(priced, { status: "no_query", suggestText: true, textStatus: null }));
    const after = withTextSearch(before, searchOf([...priced, ...WORDS4], { status: "no_query", suggestText: false, textStatus: "shown" }));
    expect(bigCard(NO_CHOICE, after)).toBe("l1");
    expect(wordsArrivalReveal(before, after, NO_CHOICE, FR)).toBe("words");
    // Rien pour les mots (« empty ») : la phrase de la section est montrée de même.
    const empty = withTextSearch(before, searchOf(priced, { status: "no_query", suggestText: false, textStatus: "empty" }));
    expect(wordsArrivalReveal(before, empty, NO_CHOICE, FR)).toBe("words");
  });

  it("après « rien trouvé », l'écran s'ouvre en haut, sur la grande carte : rien à faire", () => {
    const nothing = toSpotResult(searchOf([], { status: "no_query", suggestText: true, textStatus: null }, { status: "failed", errorMessage: "Aucun produit identifié sur cette image." }));
    const words = withTextSearch(nothing, searchOf(WORDS4, { status: "no_query", suggestText: false, textStatus: "shown" }));
    expect(wordsArrivalReveal(nothing, words, NO_CHOICE, FR)).toBeNull();
  });
});

describe("relecture ORD-6, F6 : statistiques du clic dans la disposition de l'écran", () => {
  it("grande carte retenue, puis vos mots : elle garde la place 1, la 1re des mots prend sa place dans sa section", () => {
    const held = holdCard(NO_CHOICE, 0);
    const placements = clickPlacements(afterWords, startIndexOf(held, afterWords, FR));
    expect(placements.get(0)).toEqual({ rank: 1, displayed_position: 1 });
    expect(placements.get(6)).toEqual({ rank: 7, displayed_position: 7 });
  });

  it("carte touchée avant la réponse des mots : elle garde la place où elle a été trouvée", () => {
    const start = startIndexOf(NO_CHOICE, launched, FR);
    const found = clickPlacements(launched, start).get(2);
    expect(found).toEqual({ rank: 3, displayed_position: 3 });
    const chosen = chooseCard(NO_CHOICE, 2, start, found);
    // La place notée au toucher reste celle envoyée.
    expect(chosen.placement).toEqual(found);
  });

  it("sans geste, la disposition est celle de l'écran : la plus proche en grand, place 1", () => {
    const placements = clickPlacements(afterWords, startIndexOf(NO_CHOICE, afterWords, FR));
    expect(placements.get(0)).toEqual({ rank: 1, displayed_position: 1 });
  });
});

describe("relecture ORD-3 et F2 : un résultat rouvert", () => {
  // Rang 1 sans prix (la vignette de « Récemment spottées »), rangs 3 et 5 avec prix.
  const reread = (owned?: SpotResult["owned"]): SpotResult => ({
    ...toSpotResult(searchOf([match("h1", null), match("h2", null), match("h3", 89.9), match("h4", null), match("h5", 120)])),
    ...(owned ? { owned } : {}),
  });

  it("F2 : la proposition de la vignette touchée est la grande carte, « Meilleure proposition »", () => {
    const result = reread({ kept: [], bought: [] });
    const entry = { searchId: "s1", createdAt: "2026-11-04T10:00:00Z", piece: allPieces(result)[0]! };
    expect(reopenParams(entry)).toEqual({ searchId: "s1", matchId: "h1" });
    const start = startProposalIndex(result, { ...FR, matchId: reopenParams(entry).matchId });
    expect(idAt(result, start)).toBe("h1");
    expect(bigCardLabel(start, closestIndex(result))).toBe("best");
    expect(ids(priceFirstSections(result, start).others)).toEqual(["h2", "h3", "h4", "h5"]);
    // Sans vignette (page rechargée), ou une vignette absente du résultat : la règle.
    expect(idAt(result, startProposalIndex(result, FR))).toBe("h1");
    expect(idAt(result, startProposalIndex(result, { ...FR, matchId: "inconnue" }))).toBe("h1");
  });

  it("ORD-3 : une pièce déjà gardée ou achetée passe devant, la mieux classée d'abord", () => {
    expect(idAt(reread({ kept: ["h1"], bought: ["h1"] }), startProposalIndex(reread({ kept: ["h1"], bought: ["h1"] }), FR))).toBe("h1");
    const two = reread({ kept: ["h4"], bought: ["h2"] });
    expect(idAt(two, startProposalIndex(two, FR))).toBe("h2");
    // La plus proche est déjà gardée : elle reste.
    const best = reread({ kept: ["h3"], bought: ["h1"] });
    expect(idAt(best, startProposalIndex(best, FR))).toBe("h1");
    // Retour du fondateur sur le build 15 (29 décembre 2026) : la vignette touchée s'ouvre TOUJOURS, gardée ou non (avant :
    // une autre pièce gardée passait devant, « pas la bonne quand je clique dessus ») ; c'est l'historique du serveur qui
    // montre la pièce gardée sur la vignette (backend, tests/historiqueRecherches.test.ts).
    for (const id of ["h1", "h2", "h4"]) expect(idAt(two, startProposalIndex(two, { ...FR, matchId: id }))).toBe(id);
    // Le libellé « Meilleure proposition » reste à la plus proche.
    expect(bigCardLabel(3, closestIndex(two))).toBe("other");
  });

  // Fondateur, 31 décembre 2026 : « je veux que ce soit le bon lien affiché ».
  it("une pièce gardée dont le lien est reconnu mauvais ne passe pas devant ; touchée, elle s'ouvre quand même", () => {
    const result = reread({ kept: ["h2"], bought: ["h4"] });
    const bad = { ...result, pieces: result.pieces.map((piece) => (piece.id === "h2" ? { ...piece, badLink: true as const } : piece)) };
    expect(idAt(result, startProposalIndex(result, FR))).toBe("h2");
    expect(idAt(bad, startProposalIndex(bad, FR))).toBe("h4");
    expect(idAt(bad, startProposalIndex(bad, { ...FR, matchId: "h2" }))).toBe("h2");
  });

  it("ORD-3 : vos mots, lancés depuis le résultat rouvert, ne font pas perdre la pièce gardée", () => {
    const before: SpotResult = {
      ...toSpotResult(searchOf([match("h1", null), match("h2", 59)], { status: "no_query", suggestText: true, textStatus: null })),
      owned: { kept: ["h1"], bought: [] },
    };
    const after = withTextSearch(before, searchOf([match("h1", null), match("h2", 59), match("w1", 30, "words")], { status: "no_query", suggestText: false, textStatus: "shown" }));
    expect(after.owned).toEqual({ kept: ["h1"], bought: [] });
    expect(idAt(after, startProposalIndex(after, FR))).toBe("h1");
    expect(wordsArrivalReveal(before, after, NO_CHOICE, FR)).toBe("words");
  });
});

describe("relecture E4 : le libellé de la grande carte", () => {
  it("« Meilleure proposition » pour la plus proche, sans prix ou épuisée comprise ; plus jamais « … avec prix » (30 décembre 2026)", () => {
    expect(bigCardLabel(0, 0)).toBe("best");
    expect(bigCardLabel(3, 0)).toBe("other");
    const soldOut: Piece = { ...piece("l1", null), inStock: false };
    expect(bigCardLabel(0, closestIndex({ pieces: [soldOut, piece("l2", 20)] }), soldOut)).toBe("best");
  });
});

describe("relecture F3 et ORD-7 : le message « aucun prix » suit la grande carte d'office", () => {
  const notice = (result: Lists) => noPriceNoticeShown(result, bestProposalIndex(result, "fr"));

  it("Lens sans prix : la grande carte n'a pas de prix, le message reste, même quand une boutique en a un", () => {
    expect(notice(lists("---", "-€"))).toBe(true);
    expect(notice(lists("---", "", "-€"))).toBe(true);
  });

  it("un prix dans la recherche visuelle, ou aucune proposition d'elle : pas de message", () => {
    expect(notice(lists("---", "€-"))).toBe(true);
    expect(notice(lists("---"))).toBe(true);
    expect(notice(lists("-€-", "-€"))).toBe(false);
    expect(notice(lists("", "-€"))).toBe(false);
  });
});

describe("relecture F4 : le texte du tri par les mots dit l'ordre réel", () => {
  it("« Triées selon vos mots » seulement quand la grande carte d'office est la 1re de l'écran", () => {
    expect(wordsSortNote({ sortedByWords: true }, 0)).toBe(true);
    // Une autre en grand (la pièce chez sa marque) : la phrase ne décrirait plus l'écran.
    expect(wordsSortNote({ sortedByWords: true }, 2)).toBe(false);
    expect(wordsSortNote({ sortedByWords: false }, 0)).toBe(false);
    expect(wordsSortNote({}, 0)).toBe(false);
  });
});

// Retour du fondateur du 30 décembre 2026 : « parfois le lien qu'on a retenu ne renvoie pas vers la pièce directement ».
// Une page de liste, reconnue par le serveur, arrive sans prix et marquée `listing`.
describe("une page de liste ou un mauvais lien n'est jamais « Meilleure proposition »", () => {
  const listing = (id: string, origin?: MatchOrigin): Piece => ({ ...piece(id, null, origin), listing: true });
  // « badLink » : le serveur a ouvert la page et l'a reconnue mauvaise (disparue, renvoyée ailleurs, autre pièce, gros).
  const badLink = (id: string): Piece => ({ ...piece(id, 30), badLink: true });

  it("la première vraie page de la pièce prend sa place, avec ou sans prix", () => {
    const result: Lists = { pieces: [listing("l1"), badLink("l2"), piece("l3", null), piece("l4€", 49)] };
    const best = bestProposalIndex(result);
    expect(idAt(result, best)).toBe("l3");
    expect(bigCardLabel(best, closestIndex(result), result.pieces[best])).toBe("best");
    // Touchées par la personne : une autre proposition, jamais la meilleure.
    for (const index of [0, 1]) expect(bigCardLabel(index, closestIndex(result), result.pieces[index])).toBe("other");
  });

  it("la recherche visuelle n'en a aucune : la première vraie page des boutiques ; jamais quand elles arrivent après l'affichage", () => {
    const result: Lists = { ...lists("", "-"), pieces: [listing("l1"), badLink("l2")] };
    expect(idAt(result, bestProposalIndex(result))).toBe("s1");
    expect(bestProposalIndex({ ...result, complement: { ...result.complement!, late: true } })).toBe(0);
  });

  it("aucune vraie page nulle part : l'ordre reçu, sans la dire meilleure", () => {
    const result: Lists = { pieces: [listing("l1"), badLink("l2")] };
    expect(bestProposalIndex(result)).toBe(0);
    expect(bigCardLabel(0, closestIndex(result), result.pieces[0])).toBe("other");
  });

  it("dans le doute (rien dit par le serveur), rien ne change", () => {
    const result = lists("--");
    expect(bestProposalIndex(result)).toBe(0);
    expect(bigCardLabel(0, closestIndex(result), result.pieces[0])).toBe("best");
  });

  it("la marque du serveur arrive jusqu'à la proposition, seulement un vrai oui", () => {
    const match = (extra: object) => ({ id: "m", title: "Pièce", image_url: null, ...extra }) as unknown as ProductMatch;
    const search = (extra: object) => ({ id: "s", status: "completed", matches: [match(extra)] }) as unknown as ProductSearch;
    expect(toSpotResult(search({ listing: true })).pieces[0]).toMatchObject({ listing: true });
    expect(toSpotResult(search({ listing: false })).pieces[0]).not.toHaveProperty("listing");
    expect(toSpotResult(search({ badLink: true })).pieces[0]).toMatchObject({ badLink: true });
    expect(toSpotResult(search({ badLink: false })).pieces[0]).not.toHaveProperty("badLink");
  });
});
