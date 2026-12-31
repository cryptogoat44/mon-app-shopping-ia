// Retours du build 4, lot 7A (29 novembre 2026) : préciser la pièce par écrit
// quand plusieurs pièces sont entourées, sans IA. Les mots du fondateur :
// « que l'on précise à la personne qu'il peut rajouter des précisions par
// écrit si plusieurs pièces sont entourés. Mais attention il ne faut pas que
// ça ne fonctionne pas comme l'erreur que j'ai pu avoir juste avant »
// (« pantalon rose » → le blouson). Avant la recherche : le champ quand il
// sert. Après : les mots comptent vraiment, ou l'app le dit honnêtement.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseSearchCapacity, type MatchOrigin, type ProductMatch, type ProductSearch, type SearchComplement } from "@monapp/shared-types";
import { sortByPiece } from "../../backend/src/lib/wordSort";
import { zoneLooksWide, WIDE_ZONE_SILHOUETTE_MIN_HEIGHT, WIDE_ZONE_SILHOUETTE_RATIO } from "../src/lib/crop-geometry";
import { WHOLE_IMAGE_ZONE, zoneFromCrop } from "../src/lib/piece-trace";
import { SPOT_WORDS_FIELD, SPOT_WORDS_WHEN_WIDE } from "../src/lib/spot-flags";
import { bestProposalIndex, bigCardLabel, pieceMatchesWords, priceFirstSections, wordsSortNote } from "../src/lib/price-first";
import { autoTextSearchDue } from "../src/lib/auto-text-search";
import { toSpotResult, withTextSearch } from "../src/lib/spot-result";
import { withShops } from "../src/lib/spot-shops";
import { allPieces } from "../src/lib/result-sections";
import { shopWordsAllowed } from "../src/lib/spot-draft";
import { bottomWordsSectionHidden, photoFrameHeight, photoLevel, photoWordsMode, wordsOutcome, wordsShopPieces, type PhotoWordsState } from "../src/lib/words-outcome";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";

const code = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");
const traced = (x: number, y: number, width: number, height: number) => zoneFromCrop({ x, y, width, height });

/** La capture 16 du fondateur : une capture plein écran d'iPhone. */
const CAPTURE_16 = { width: 1260, height: 2736 };
/** Toute la personne de la capture 16, marges comprises (mesures de l'étude). */
const FOUNDER_ZONE = traced(0.37, 0.36, 0.25, 0.32);

describe("règle « zone large » : la silhouette (le cas du fondateur)", () => {
  it("permis : toute la personne de la capture 16 (25 % × 32 %, rapport 2,78 en pixels) — le cas du fondateur", () => {
    expect(zoneLooksWide(FOUNDER_ZONE, CAPTURE_16)).toBe(true);
  });

  it("refusé : la même zone sans taille d'image connue (seules les règles du lot 5 jouent)", () => {
    expect(zoneLooksWide(FOUNDER_ZONE)).toBe(false);
    expect(zoneLooksWide(FOUNDER_ZONE, null)).toBe(false);
  });

  it("refusé : le pantalon seul (20 % × 17 %), le blouson seul (22 % × 13 %), le pantalon d'une personne en plein cadre (32 % × 50 % sur 3000 × 4000)", () => {
    expect(zoneLooksWide(traced(0.4, 0.5, 0.2, 0.17), CAPTURE_16)).toBe(false);
    expect(zoneLooksWide(traced(0.38, 0.38, 0.22, 0.13), CAPTURE_16)).toBe(false);
    expect(zoneLooksWide(traced(0.3, 0.45, 0.32, 0.5), { width: 3000, height: 4000 })).toBe(false);
  });

  it("refusé : « Utiliser toute l'image » et rien de tracé, même avec la taille ; un détail trop petit (moins de 25 % de haut)", () => {
    expect(zoneLooksWide({ ...WHOLE_IMAGE_ZONE }, CAPTURE_16)).toBe(false);
    expect(zoneLooksWide(null, CAPTURE_16)).toBe(false);
    expect(zoneLooksWide(traced(0.45, 0.4, 0.05, 0.2), CAPTURE_16)).toBe(false);
  });

  it("les seuils : 2,4 en pixels et 25 % de la hauteur", () => {
    expect(WIDE_ZONE_SILHOUETTE_RATIO).toBe(2.4);
    expect(WIDE_ZONE_SILHOUETTE_MIN_HEIGHT).toBe(0.25);
  });
});

// Retours du build 5 (2 décembre 2026, option A) : plus de lien « Préciser la pièce » ; le bloc est toujours là sur une
// photo (tests détaillés : preciser-la-piece.test.ts). Ce qui ne bouge pas : l'interrupteur du lot, le build 4, le lot 5.
describe("le champ des mots sur « Entourez la pièce » : toujours là sur une photo (retours du build 5)", () => {
  const base: PhotoWordsState = { fieldAlways: false, whenWide: true };

  it("interrupteur du lot allumé ; le champ du build 4 reste éteint", () => {
    expect(SPOT_WORDS_WHEN_WIDE).toBe(true);
    expect(SPOT_WORDS_FIELD).toBe(false);
  });

  it("permis : le champ, quelle que soit la zone ; refusé : un mode « lien » (il n'existe plus)", () => {
    expect(photoWordsMode(base)).toBe("field");
    expect(code("src/lib/words-outcome.ts")).not.toContain('"link"');
  });

  it("interrupteur éteint : l'écran du lot 5 (rien) ; SPOT_WORDS_FIELD : le champ toujours (build 4)", () => {
    expect(photoWordsMode({ ...base, whenWide: false })).toBe("none");
    expect(photoWordsMode({ fieldAlways: true, whenWide: false })).toBe("field");
  });

  it("le cas du fondateur : sa zone sur sa capture est large (la question est annoncée à VoiceOver) et le champ est là", () => {
    expect(zoneLooksWide(FOUNDER_ZONE, CAPTURE_16)).toBe(true);
    expect(photoWordsMode(base)).toBe("field");
  });
});

describe("le champ à l'écran (source)", () => {
  const views = code("src/components/spot-launch-views.tsx");
  const launch = code("src/app/(app)/spot/lancer.tsx");
  // Lot « socle » du build 7 : la question de « Entourez la pièce » vit dans le bloc partagé.
  const question = code("src/lib/use-spot-question.ts");
  const ask = views.slice(views.indexOf("export function AskView("), views.indexOf("export function FallbackView("));
  const words = views.slice(views.indexOf("function PhotoWords("), views.indexOf("export interface AskProps {"));

  it("dans la question, AVANT « Chercher cette pièce » ; refusé : après le bouton", () => {
    const placed = ask.indexOf('{p.wordsPrompt && p.wordsPrompt.mode !== "none" ? <PhotoWords prompt={p.wordsPrompt} ask={p} /> : null}');
    expect(placed).toBeGreaterThan(-1);
    expect(placed).toBeLessThan(ask.indexOf("<Button label={p.launchLabel}"));
  });

  it("jamais de clavier d'office ; refusé : un autoFocus ou un focus forcé de VoiceOver dans le bloc", () => {
    expect(words).toContain('testID="spot-photo-words"');
    expect(words).not.toContain("autoFocus");
    expect(words).not.toContain("setAccessibilityFocus");
  });

  it("la question toujours là (sauf description d'un lien analysé), annoncée une fois à VoiceOver quand la zone du membre devient large", () => {
    expect(words).toContain("const lines = !ask.linkWords;");
    expect(words).toContain("if (!lines || !prompt.wide || announced.current) return;");
    expect(words).toContain('if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(t.launch.wordsWideQuestion);');
  });

  it("refusé : le lien « Préciser la pièce » (plus de spot-name-piece ni de nameLink)", () => {
    expect(views).not.toContain("spot-name-piece");
    expect(views).not.toContain("nameLink");
    expect(launch).not.toContain("openWords");
    expect(question).not.toContain("openWords");
  });

  it("la note : celle de l'avocat, mot pour mot, tant que le serveur n'annonce pas la recherche avec les mots ; refusé : la nouvelle note sans l'annonce", () => {
    // Lot 7B : la note de l'IA s'intercale seulement quand le serveur l'annonce (aiNote) ; sinon, toujours celle de l'avocat.
    // Les deux annoncées : la note qui dit les deux (precision-par-ecrit-ia.test.ts).
    expect(views).toContain("if (ask.linkWords) return t.launch.linkWordsNote;");
    expect(views).toContain("if (prompt.shopsNote && prompt.aiNote) return t.launch.photoWordsAiShopNote;");
    expect(views).toContain("return prompt.shopsNote ? t.launch.photoWordsShopNote : prompt.aiNote ? t.launch.photoWordsAiNote : t.launch.photoWordsNote;");
    expect(words).toContain("{prompt.noteShown ? <Text style={styles.photoNote}>{photoWordsNoteText(ask, prompt)}</Text> : null}");
    expect(question).toContain("shopsNote: limits.wordsShop");
    expect(code("src/lib/use-search-limits.ts")).toContain("wordsShop: status?.wordsShop === true");
    expect(fr.launch.photoWordsNote).toBe(
      "Vos mots servent seulement à trier les propositions : ils ne partent pas avec l'image vers la recherche. Ils ne sont envoyés à un moteur de recherche que si vous lancez vous-même une recherche avec vos mots."
    );
  });

  it("l'annonce du serveur : seulement un vrai true (compteur des recherches)", () => {
    const base = { user: { used: 0, limit: 8, remaining: 8, resetsAt: "2026-11-30T00:00:00.000Z" }, service: { status: "open" }, remainingToday: 8 };
    expect(parseSearchCapacity({ ...base, wordsShop: true })?.wordsShop).toBe(true);
    expect(parseSearchCapacity({ ...base, wordsShop: "true" })?.wordsShop).toBeUndefined();
    expect(parseSearchCapacity(base)?.wordsShop).toBeUndefined();
  });

  // Décision du fondateur du 16 décembre 2026 (au soir) : plus de cadre posé par l'IA sur le moment d'une vidéo ; seule la
  // zone tracée par le membre compte.
  it("seulement sur une zone tracée par le membre ; le bouton n'est jamais bloqué par la zone large", () => {
    expect(question).toContain("const memberZone = zone !== null && zone.trace !== null;");
    expect(question).not.toContain("zoneFromAi");
    expect(question).toContain("canLaunch: zoneReady(zone),");
  });

  it("textes FR et EN, en « vous », courts", () => {
    expect(fr.launch.wordsWideQuestion).toBe("Plusieurs pièces dans la zone ? Précisez laquelle.");
    expect(en.launch.wordsWideQuestion).toBe("Several pieces in the area? Say which one.");
    expect(fr.launch.photoWordsExample).toBe("ex. le pantalon rose");
    expect(en.launch.photoWordsExample).toBe("e.g. the pink pants");
    expect("nameThePiece" in fr.launch).toBe(false);
    expect("nameThePiece" in en.launch).toBe(false);
    expect(fr.result.wordsUnmatched("pantalon rose")).toBe("Aucune proposition ne correspond à «\u00a0pantalon rose\u00a0» dans ce que l'image a donné.");
    expect(en.result.wordsUnmatched("pink trousers")).toBe("No suggestion matches “pink trousers” in what the image found.");
    expect(fr.result.wordsFoundTitle("pantalon rose")).toBe("Trouvé avec vos mots\u00a0: «\u00a0pantalon rose\u00a0»");
    expect(fr.result.matchesYourWords).toBe("Correspond à vos mots");
  });
});

// ---- Après la recherche ----

function match(id: string, rank: number, price: number | null, name = `Pièce ${id}`, origin?: MatchOrigin): ProductMatch {
  return {
    id,
    rank,
    productName: name,
    brand: null,
    imageUrl: `https://boutique.test/${id}.jpg`,
    imageHdUrl: null,
    priceMin: price,
    priceMax: price,
    currency: price === null ? null : "EUR",
    merchantName: "Boutique",
    merchantUrl: `https://boutique.test/${id}`,
    affiliateUrl: `https://boutique.test/${id}`,
    feedbackReason: null,
    ...(origin ? { origin } : {}),
  };
}

const PENDING: SearchComplement = { status: null, suggestText: false, textStatus: null, pending: true };

function launched(matches: ProductMatch[], extra: Partial<ProductSearch> = {}): ProductSearch {
  return {
    id: "s7a",
    sourceUrl: null,
    sourcePlatform: "photo",
    method: "manual_screenshot",
    status: "completed",
    errorMessage: null,
    query: null,
    createdAt: "2026-11-29T16:45:00.000Z",
    matches,
    complement: PENDING,
    ...extra,
  };
}

describe("une proposition qui nomme la pièce écrite passe en grand", () => {
  // Une pleine sans prix en tête, puis la recherche visuelle avec prix.
  const result = toSpotResult(launched([match("l1", 1, null, "Pink wide leg jeans"), match("l2", 2, 305), match("l3", 3, null)], { sortedByWords: true, wordsMatchedIds: ["l1"] }));

  it("permis : la pleine sans prix passe en grand, avec « Correspond à vos mots »", () => {
    expect(result.wordsMatchedIds).toEqual(["l1"]);
    const best = bestProposalIndex(result, "fr");
    expect(best).toBe(0);
    expect(bigCardLabel(best, 0, allPieces(result)[best], pieceMatchesWords(result, best))).toBe("words");
    expect(wordsSortNote(result, best)).toBe(true);
  });

  it("chaque carte à sa place quand une autre est en grand, avec ou sans prix (30 décembre 2026 : plus de section « Sans prix »)", () => {
    expect(priceFirstSections(result, 1).others.map(({ piece }) => piece.id)).toEqual(["l1", "l3"]);
  });

  it("sans wordsMatchedIds (ancien serveur, résultat relu) : la première reçue, « Meilleure proposition »", () => {
    const old = toSpotResult(launched([match("l1", 1, null), match("l2", 2, 305)], { sortedByWords: true }));
    expect(bestProposalIndex(old, "fr")).toBe(0);
    expect(bigCardLabel(0, 0, allPieces(old)[0], pieceMatchesWords(old, 0))).toBe("best");
  });

  it("correction du tour 1 : la proposition marquée n'est plus là (retirée à la relecture) — la suivante, la veste, n'est jamais marquée", () => {
    const shifted = toSpotResult(launched([match("l2", 2, 305, "Black leather jacket"), match("l3", 3, null)], { sortedByWords: true, wordsMatchedIds: ["l1"] }));
    expect(pieceMatchesWords(shifted, 0)).toBe(false);
    expect(bigCardLabel(0, 0, allPieces(shifted)[0], pieceMatchesWords(shifted, 0))).toBe("best");
    expect(bestProposalIndex(shifted, "fr")).toBe(0);
  });

  it("un identifiant marqué n'importe où dans la liste compte, pas seulement en tête ; une forme inconnue ne compte pas", () => {
    const middle = toSpotResult(launched([match("l1", 1, 305), match("l2", 2, null, "Pink trousers"), match("l3", 3, null)], { sortedByWords: true, wordsMatchedIds: ["l2"] }));
    expect(bestProposalIndex(middle, "fr")).toBe(1);
    const odd = toSpotResult(launched([match("l1", 1, 305)], { sortedByWords: true, wordsMatchedIds: 3 as unknown as string[] }));
    expect(odd.wordsMatchedIds).toBeUndefined();
  });

  it("deux pleines : la première dans l'ordre reçu, même sans prix (30 décembre 2026) ; un mauvais lien laisse sa place", () => {
    const both = toSpotResult(launched([match("l1", 1, null), match("l2", 2, 49), match("l3", 3, 305)], { sortedByWords: true, wordsMatchedIds: ["l1", "l2"] }));
    expect(bestProposalIndex(both, "fr")).toBe(0);
    expect(bestProposalIndex({ ...both, pieces: both.pieces.map((piece, index) => (index === 0 ? { ...piece, badLink: true as const } : piece)) }, "fr")).toBe(1);
    // 31 décembre 2026 : les deux ont un mauvais lien, une vraie page passe devant ; sans aucune vraie page, la première nommée.
    const bad = (count: number) => ({ ...both, pieces: both.pieces.map((piece, index) => (index < count ? { ...piece, badLink: true as const } : piece)) });
    expect(bestProposalIndex(bad(2), "fr")).toBe(2);
    expect(bestProposalIndex(bad(3), "fr")).toBe(0);
  });
});

describe("ce que les mots ont donné (wordsOutcome)", () => {
  const unmatched = toSpotResult(launched([match("l1", 1, 305, "Orten Leather Bomber Jacket Black")], { sortedByWords: false, wordsUnmatched: true }));

  it("refusé : résultat rouvert depuis l'historique, sans mots, en échec", () => {
    expect(wordsOutcome(unmatched, "pantalon rose", false)).toBeNull();
    expect(wordsOutcome(unmatched, "  ", true)).toBeNull();
    expect(wordsOutcome(unmatched, null, true)).toBeNull();
    expect(wordsOutcome(toSpotResult(launched([], { status: "failed", errorMessage: "Aucun produit identifié sur cette image." })), "pantalon rose", true)).toBeNull();
  });

  it("refusé : mots sans pièce, ancien serveur (aucun des deux champs)", () => {
    expect(wordsOutcome(toSpotResult(launched([match("l1", 1, 305)])), "rose", true)).toBeNull();
  });

  it("« matched » quand des propositions nomment la pièce (le composant ne montre rien de plus)", () => {
    expect(wordsOutcome(toSpotResult(launched([match("l1", 1, 49)], { sortedByWords: true, wordsMatchedIds: ["l1"] })), "pantalon rose", true)).toBe("matched");
  });

  it("aucune ne correspond : la ligne honnête ; place réservée seulement si le serveur annonce la recherche avec les mots", () => {
    expect(wordsOutcome(unmatched, "pantalon rose", true, false)).toBe("unmatched");
    expect(wordsOutcome(unmatched, "pantalon rose", true, true)).toBe("unmatched-pending");
  });

  it("boutiques trouvées avec les mots : en tête, avec leurs indices ; la section du bas n'est pas répétée", () => {
    const shops = launched([match("l1", 1, 305, "Orten Leather Bomber Jacket Black"), match("w1", 2, 59, "Pink wide leg jeans", "words")], {
      complement: { status: "shown", suggestText: false, textStatus: null, fromWords: true },
    });
    const next = withShops(unmatched, shops);
    expect(next.complement?.fromWords).toBe(true);
    expect(wordsOutcome(next, "pantalon rose", true, true)).toBe("unmatched-found");
    expect(wordsShopPieces(next)).toEqual([{ piece: next.complement!.words[0], index: 1 }]);
    expect(allPieces(next)[1]!.id).toBe("w1");
    expect(bottomWordsSectionHidden(next)).toBe(true);
    expect(bottomWordsSectionHidden(unmatched)).toBe(false);
    // La recherche automatique « lien vidéo sans prix » ne repart pas : les mots ont servi.
    expect(autoTextSearchDue(next)).toBe(false);
  });

  it("rien trouvé non plus : « unmatched-empty »", () => {
    const next = withShops(unmatched, launched([match("l1", 1, 305)], { complement: { status: "empty", suggestText: false, textStatus: null, fromWords: true } }));
    expect(wordsOutcome(next, "pantalon rose", true, true)).toBe("unmatched-empty");
  });

  it("après « Que cherchez-vous ? », ce que les mots disaient de la recherche visuelle reste", () => {
    const kept = withTextSearch({ ...unmatched, complement: { ...unmatched.complement!, fromWords: true } }, launched([match("l1", 1, 305)], { complement: { status: "shown", suggestText: false, textStatus: "shown" } }));
    expect(kept.wordsUnmatched).toBe(true);
    expect(kept.complement?.fromWords).toBe(true);
  });

  it("la demande des boutiques n'emporte les mots que s'ils ont été tapés (source)", () => {
    const api = code("src/lib/api.ts");
    expect(api).toContain("const body: SearchComplementRequest | null = trimmed ? { words: trimmed } : null;");
    expect(api).toContain("fetchShops(search.id, shopsSignal, shopWords)");
  });
});

describe("le cas du fondateur rejoué de bout en bout (fonctions réelles de l'app et du serveur)", () => {
  // Ce que Lens a pu rendre pour toute la personne : des blousons et un jean bleu.
  const lens = [
    match("l1", 1, 305, "Orten Leather Bomber Jacket Black | Boutique Cuir"),
    match("l2", 2, 180, "Black leather biker jacket"),
    match("l3", 3, 59, "Slim jeans blue denim"),
    match("l4", 4, 120, "Rose quartz bomber jacket"),
  ];

  it("zone d'une personne entière → le champ ; « pantalon rose » → pas de faux tri, « aucune correspondance » ; interrupteur allumé → les boutiques avec ses mots, un seul appel", () => {
    // 1. « Entourez la pièce » : sa zone sur sa capture propose le champ.
    expect(zoneLooksWide(FOUNDER_ZONE, CAPTURE_16)).toBe(true);
    expect(photoWordsMode({ fieldAlways: false, whenWide: SPOT_WORDS_WHEN_WIDE })).toBe("field");
    // 2. Le serveur trie par pièce : rien ne nomme un pantalon rose, l'ordre ne bouge pas.
    const sorted = sortByPiece(lens, "pantalon rose");
    expect(sorted).toMatchObject({ sorted: false, unmatched: true, fullCount: 0 });
    const response = launched(sorted.matches, { sortedByWords: sorted.sorted, ...(sorted.unmatched ? { wordsUnmatched: true } : {}) });
    const result = toSpotResult(response);
    // 3. L'écran : la grande carte reste celle de l'image (le blouson), sans « Triées selon vos mots », avec la ligne honnête.
    const best = bestProposalIndex(result, "fr");
    expect(best).toBe(0);
    expect(wordsSortNote(result, best)).toBe(false);
    expect(wordsOutcome(result, "pantalon rose", true, false)).toBe("unmatched");
    // 4. Interrupteur allumé : la place réservée, puis les pantalons roses trouvés avec ses mots (une seule demande des boutiques).
    expect(wordsOutcome(result, "pantalon rose", true, true)).toBe("unmatched-pending");
    const shops = launched([...sorted.matches, match("w1", 5, 69, "Pink wide leg jeans", "words")], { complement: { status: "shown", suggestText: false, textStatus: null, fromWords: true } });
    const after = withShops(result, shops);
    expect(wordsOutcome(after, "pantalon rose", true, true)).toBe("unmatched-found");
    expect(wordsShopPieces(after).map(({ piece }) => piece.name)).toEqual(["Pink wide leg jeans"]);
    // La grande carte ne change pas à l'arrivée des boutiques.
    expect(bestProposalIndex(after, "fr")).toBe(0);
  });
});

// Correction du tour 1 (points 5 et 6) : les mots ne partent vers les
// boutiques que si la note qui l'annonce était affichée au lancement, et
// jamais pour la description d'un lien analysé par l'IA.
describe("les mots vers les boutiques : seulement quand la note l'a annoncé", () => {
  it("refusé : note non affichée, brouillon sans le drapeau, lien analysé (textSearchIfNoPrice), pas de mots", () => {
    expect(shopWordsAllowed({ words: "pantalon rose", wordsShopAnnounced: false })).toBe(false);
    expect(shopWordsAllowed({ words: "pantalon rose" })).toBe(false);
    expect(shopWordsAllowed({ words: "Le manteau camel", wordsShopAnnounced: true, textSearchIfNoPrice: true })).toBe(false);
    expect(shopWordsAllowed({ words: "  ", wordsShopAnnounced: true })).toBe(false);
    expect(shopWordsAllowed({ words: null, wordsShopAnnounced: true })).toBe(false);
  });

  it("permis : mots tapés et note de la recherche avec les mots affichée", () => {
    expect(shopWordsAllowed({ words: "pantalon rose", wordsShopAnnounced: true })).toBe(true);
  });

  it("le drapeau est posé au lancement depuis la note affichée, effacé par « Entourer une autre pièce », passé à runSearch", () => {
    const launch = code("src/lib/spot-launch.ts");
    expect(launch).toContain("wordsShopAnnounced: typed !== null && shopsNoteShown");
    const screen = code("src/lib/use-spot-question.ts");
    expect(screen).toContain('const shopsNoteShown = wordsMode === "field" && noteShown && wordsPrompt?.shopsNote === true && media.draft?.textSearchIfNoPrice !== true;');
    // Croquis 48 (16 décembre 2026) : « Entourer à nouveau » et l'image d'une vidéo de la galerie passent par le même bloc
    // que la photo : le drapeau y est recalculé au lancement (faux sans la note affichée), jamais gardé d'avant.
    expect(code("src/app/(app)/spot/ciblage.tsx")).toContain("<SpotQuestion question={question} photoShown />");
    expect(code("src/app/(app)/spot/ciblage.tsx")).not.toContain("wordsShopAnnounced: true");
    expect(code("src/lib/spot-identify.ts")).toContain("shopWords: shopWordsAllowed(draft)");
    expect(code("src/lib/api.ts")).toContain("const shopWords = params.shopWords === true ? params.words : null;");
  });
});

// Correction du tour 1 (point 7) : la note de l'interrupteur allumé dit ce
// que le serveur fait vraiment — les mots PEUVENT partir, sous conditions.
describe("la note « boutiques » : conditionnelle, comme le serveur", () => {
  it("refusé : une promesse sans condition (« ils sont envoyés », « they are sent ») ; permis : « peuvent être envoyés », « may be sent »", () => {
    expect(fr.launch.photoWordsShopNote).not.toContain("ils sont envoyés");
    expect(en.launch.photoWordsShopNote).not.toContain("they are sent");
    expect(fr.launch.photoWordsShopNote).toBe(
      "Vos mots trient les propositions : ils ne partent pas avec l'image vers la recherche. Si aucune proposition ne nomme la pièce, ils peuvent être envoyés à Google Shopping par notre prestataire SerpApi pour chercher la pièce, sans votre nom ni votre e-mail."
    );
    expect(en.launch.photoWordsShopNote).toBe(
      "Your words sort the suggestions: they aren't sent with the image to the search. If no suggestion names the piece, they may be sent to Google Shopping through our provider SerpApi to look for the piece, without your name or email address."
    );
  });
});

// Correction du tour 1, écrans (points B2 et B3), refaite aux retours du build 5 : la taille de la photo sur
// « Entourez la pièce ». Hauteurs utiles : 390 × 844 avec les marges d'un iPhone (47 + 34) = 763 ; 375 × 667 (20 + 0)
// = 647 ; 320 × 568 (20 + 0) = 548. Deux lignes (40), note de l'avocat sur 4 lignes (76) ; à 320 : 70 et 94.
// La règle dure du fondateur (le bouton toujours visible) : preciser-la-piece.test.ts.
describe("la photo ne change pas de taille sous le doigt (photoFrameHeight, photoLevel)", () => {
  const at = (available: number, level: "none" | "field" | "noted", note = 76, lines = 40, consent = 0) => photoFrameHeight({ available, level, context: 0, hint: 0, lines, note, consent });

  it("refusé : un tracé (rien → petite zone → zone large → toute l'image) change le niveau — il ne dépend que de la note", () => {
    for (const noteShown of [false, true]) {
      const levels = [0, 1, 2].map(() => photoLevel({ fieldAlways: false, whenWide: true, noteShown }));
      expect(new Set(levels).size).toBe(1);
    }
  });

  it("permis : la note apparaît (champ touché, ou des mots) — un niveau de plus ; champ quitté vide, la photo reprend sa taille", () => {
    expect(photoLevel({ fieldAlways: false, whenWide: true, noteShown: false })).toBe("field");
    expect(photoLevel({ fieldAlways: false, whenWide: true, noteShown: true })).toBe("noted");
    // Interrupteur du lot éteint : l'écran du lot 5 ; champ toujours là (build 4, note toujours affichée).
    expect(photoLevel({ fieldAlways: false, whenWide: false, noteShown: false })).toBe("none");
    expect(photoLevel({ fieldAlways: true, whenWide: false, noteShown: false })).toBe("noted");
  });

  it("au repos : le bouton reste visible avec les deux lignes et le champ ; photo ≥ 220 sur un écran ordinaire, ≥ 120 sur le petit", () => {
    expect(at(763, "field") + 283 + 40).toBeLessThanOrEqual(763);
    expect(at(647, "field")).toBeGreaterThanOrEqual(220);
    expect(at(647, "field") + 283 + 40).toBeLessThanOrEqual(647);
    const small = at(548, "field", 94, 70);
    expect(small).toBeGreaterThanOrEqual(120);
    expect(small + 283 + 70 + 20).toBeLessThanOrEqual(548);
    // Refusé : la photo sous 220 au repos sur un écran ordinaire ; jamais plus de 480.
    expect(at(647, "field", 76, 300)).toBe(220);
    expect(at(1200, "field")).toBe(480);
    // Sans le bloc (lot 5) : l'écart 8 et le champ 44 rendus à la photo.
    expect(at(700, "none") - at(700, "field")).toBe(52 + 40);
  });

  it("note affichée : la photo rétrécit d'autant (plancher 80) ; refusé : la photo qui garde sa taille de repos", () => {
    expect(at(763, "noted")).toBe(at(763, "field") - 76);
    expect(at(647, "noted", 112, 40, 124)).toBeLessThan(at(647, "field"));
    expect(at(548, "noted", 300, 70, 124)).toBe(80);
  });

  it("à l'écran : la hauteur animée d'un seul mouvement (Animated) quand le niveau change, et un défilement de secours vers le bouton", () => {
    const launch = code("src/lib/use-spot-question.ts");
    // La grammaire commune du mouvement (theme/motion.ts : `standard`, 240 ms, décélération « out cubic ») ; « Réduire les
    // animations » lu à l'instant du mouvement, suivi en direct (lib/use-reduce-motion.ts).
    expect(launch).toContain("const PHOTO_RESIZE_MS = duration.standard;");
    expect(launch).toContain("Animated.timing(value, { toValue: target, duration: PHOTO_RESIZE_MS, easing: easing.standard, useNativeDriver: false }).start();");
    expect(launch).toContain("const smooth = lastKey.current !== smoothKey && !reduceMotionNow();");
    // Où aller (descendre, ou remonter quand tout tient de nouveau) : lib/words-outcome.ts, tests/retours-simulateur-look.test.ts.
    expect(launch).toContain("pageForButton({ overflow: y + height - screenBottom, scrollY: scrollY.current, moved: movedForButton.current })");
    expect(launch).toContain("scrollRef.current?.scrollTo({ y: next, animated: !reduceMotionNow() });");
    // Les lignes, la note et l'accord sont mesurés d'avance, invisibles (jamais lus par VoiceOver).
    const views = code("src/components/spot-launch-views.tsx");
    expect(views).toContain("function PhotoWordsMeasure(");
    expect(views).toContain('importantForAccessibility="no-hide-descendants"');
  });
});

// Correction du tour 1, écrans (point B4) : le bloc « ce que les mots ont
// donné » ne fait pas sauter la grande carte à l'arrivée des boutiques.
describe("le bloc des mots tient la place de l'issue « trouvé » (components/words-outcome.tsx)", () => {
  const component = code("src/components/words-outcome.tsx");

  it("pendant l'attente : le titre, quatre vraies cartes invisibles (deux rangées) et la place de « Voir plus » ; refusé : une seule rangée de tuiles", () => {
    expect(component).toContain("{t.result.wordsFoundTitle(quoted)}");
    expect(component).toContain("{[0, 1, 2, 3].map((position) => (");
    expect(component).toContain("<ProposalCard key={position} piece={GHOST_PIECE}");
    // Charte d'homogénéité (R9, 16 décembre 2026) : la place du bouton secondaire commun (sa hauteur, size.button).
    expect(component).toContain('<View style={[styles.moreGhost, styles.invisible]} />');
    // Invisible et jamais lue par VoiceOver, jamais touchable.
    expect(component).toContain('<View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents="none">');
    // La carte fictive ne charge aucune image et n'ouvre aucun lien réel.
    expect(component).toContain('imageUrl: "",');
    expect(component).toContain('merchantUrl: "https://boutique.invalid/attente",');
  });

  it("à l'arrivée : la place est tenue puis refermée d'UN seul mouvement (Animated) ; mouvements réduits : aussitôt", () => {
    expect(component).toContain("held.setValue(pendingHeight.current);");
    expect(component).toContain("Animated.timing(held, { toValue: 0, duration: reduceMotionNow() ? 0 : CLOSE_GAP_MS, easing: easing.standard, useNativeDriver: false }).start();");
    expect(component).toContain("const CLOSE_GAP_MS = duration.standard;");
    expect(component).toContain("style={[styles.block, { minHeight: pending ? undefined : held }]}");
  });
});

// Build 11 (décision du fondateur du 15 décembre 2026, « il faut régler ce souci ») : il a entouré des escarpins,
// écrit « talons », et a eu les mêmes jupes sans un mot. Désormais « talons » est une pièce (la ligne honnête si rien
// ne la nomme), et des mots qui n'ont rien changé le disent en UNE ligne (wordsIgnored du serveur), jamais le silence.
describe("build 11 : jamais des mots ignorés en silence (« talons »)", () => {
  const skirts = [match("l1", 1, 49, "Pleated midi skirt"), match("l2", 2, 59, "Jupe plissée noire")];
  const ignored = toSpotResult(launched(skirts, { sortedByWords: false, wordsIgnored: true }));

  it("le cas du fondateur rejoué avec le vrai tri du serveur : « talons » sur des jupes → la ligne honnête (« unmatched »)", () => {
    const sorted = sortByPiece(skirts, "talons");
    expect(sorted).toMatchObject({ sorted: false, unmatched: true, fullCount: 0 });
    const result = toSpotResult(launched(sorted.matches, { sortedByWords: false, wordsUnmatched: true }));
    expect(wordsOutcome(result, "talons", true, false)).toBe("unmatched");
    // Des escarpins parmi les jupes : ils passent en tête (« Triées selon vos mots »).
    expect(sortByPiece([...skirts, match("l3", 3, 120, "Black stiletto pumps")], "talons")).toMatchObject({ sorted: true, fullCount: 1 });
  });

  it("« ignored » : le serveur dit que les mots n'ont rien changé ; seulement au lancement, avec des mots, en succès", () => {
    expect(ignored.wordsIgnored).toBe(true);
    expect(wordsOutcome(ignored, "Exemplor", true)).toBe("ignored");
    expect(wordsOutcome(ignored, "Exemplor", true, true)).toBe("ignored");
    expect(wordsOutcome(ignored, "Exemplor", false)).toBeNull();
    expect(wordsOutcome(ignored, "  ", true)).toBeNull();
    expect(wordsOutcome(toSpotResult(launched([], { status: "failed", errorMessage: "Aucun produit identifié sur cette image.", wordsIgnored: true })), "Exemplor", true)).toBeNull();
  });

  it("refusé : un ancien serveur (aucun champ), un faux « true », ou des mots qui ont servi (tri, IA) → rien de plus", () => {
    expect(wordsOutcome(toSpotResult(launched(skirts, { sortedByWords: false })), "Exemplor", true)).toBeNull();
    expect(toSpotResult(launched(skirts, { wordsIgnored: "true" as unknown as boolean })).wordsIgnored).toBeUndefined();
    expect(wordsOutcome({ ...ignored, sortedByWords: true }, "Exemplor", true)).toBeNull();
    expect(wordsOutcome({ ...ignored, pieceFoundByAi: true }, "Exemplor", true)).toBeNull();
  });

  it("après « Que cherchez-vous ? », ce que les mots disaient de la recherche visuelle reste", () => {
    expect(withTextSearch(ignored, launched(skirts, { complement: { status: "shown", suggestText: false, textStatus: "shown" } })).wordsIgnored).toBe(true);
  });

  it("textes FR et EN, en « vous », une ligne courte (espaces insécables du français)", () => {
    expect(fr.result.wordsIgnored("talons")).toBe("« talons » n'a rien changé : entourez seulement la pièce, ou essayez un autre mot.");
    expect(en.result.wordsIgnored("heels")).toBe("“heels” changed nothing: circle only the piece, or try another word.");
  });

  it("à l'écran (components/words-outcome.tsx) : UNE ligne, lue par VoiceOver une fois, sans place réservée ni bouton", () => {
    const component = code("src/components/words-outcome.tsx");
    const branch = component.slice(component.indexOf('if (outcome === "ignored") {'), component.indexOf("const { visible, hiddenCount }"));
    expect(branch).toContain('<View style={styles.block} accessibilityLiveRegion="polite" testID="words-ignored">');
    expect(branch).toContain("<Text style={styles.unmatched}>{t.result.wordsIgnored(quoted)}</Text>");
    expect(branch).not.toContain("Pressable");
    expect(component).toContain('outcome === "ignored"\n        ? t.result.wordsIgnored(quoted)');
  });
});
