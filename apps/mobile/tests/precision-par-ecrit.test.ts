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
import { bestProposalIndex, bigCardLabel, priceFirstSections, wordsSortNote } from "../src/lib/price-first";
import { autoTextSearchDue } from "../src/lib/auto-text-search";
import { toSpotResult, withTextSearch } from "../src/lib/spot-result";
import { withShops } from "../src/lib/spot-shops";
import { allPieces } from "../src/lib/result-sections";
import { bottomWordsSectionHidden, photoWordsMode, wordsOutcome, wordsShopPieces, type PhotoWordsState } from "../src/lib/words-outcome";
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

describe("le champ des mots sur « Entourez la pièce » : seulement quand il sert", () => {
  const base: PhotoWordsState = { fieldAlways: false, whenWide: true, traced: true, wide: false, typed: false, opened: false };

  it("interrupteur du lot allumé ; le champ du build 4 reste éteint", () => {
    expect(SPOT_WORDS_WHEN_WIDE).toBe(true);
    expect(SPOT_WORDS_FIELD).toBe(false);
  });

  it("zone large : le champ ; petite zone : le seul lien « Préciser la pièce » ; touché, le champ", () => {
    expect(photoWordsMode({ ...base, wide: true })).toBe("field");
    expect(photoWordsMode(base)).toBe("link");
    expect(photoWordsMode({ ...base, opened: true })).toBe("field");
  });

  it("refusé : rien de tracé, toute l'image ou le cadre de l'IA — ni lien ni champ", () => {
    expect(photoWordsMode({ ...base, traced: false })).toBe("none");
    expect(photoWordsMode({ ...base, traced: false, opened: true })).toBe("none");
  });

  it("des mots tapés ne disparaissent jamais : le champ reste, même si la zone rétrécit ou devient toute l'image", () => {
    expect(photoWordsMode({ ...base, typed: true })).toBe("field");
    expect(photoWordsMode({ ...base, traced: false, typed: true })).toBe("field");
  });

  it("interrupteur éteint : l'écran du lot 5 (rien) ; SPOT_WORDS_FIELD : le champ toujours (build 4)", () => {
    expect(photoWordsMode({ ...base, whenWide: false, wide: true, typed: true })).toBe("none");
    expect(photoWordsMode({ ...base, fieldAlways: true, traced: false })).toBe("field");
  });

  it("le cas du fondateur de bout en bout sur l'écran : sa zone sur sa capture → la question et le champ", () => {
    const wide = zoneLooksWide(FOUNDER_ZONE, CAPTURE_16);
    expect(photoWordsMode({ ...base, wide })).toBe("field");
  });
});

describe("le champ à l'écran (source)", () => {
  const views = code("src/components/spot-launch-views.tsx");
  const launch = code("src/app/(app)/spot/lancer.tsx");
  const ask = views.slice(views.indexOf("export function AskView("), views.indexOf("export function ConsentView("));
  const words = views.slice(views.indexOf("function PhotoWords("), views.indexOf("export interface AskProps {"));

  it("dans la question, AVANT « Chercher cette pièce » ; refusé : après le bouton", () => {
    const placed = ask.indexOf("{p.wordsPrompt ? <PhotoWords prompt={p.wordsPrompt} ask={p} /> : null}");
    expect(placed).toBeGreaterThan(-1);
    expect(placed).toBeLessThan(ask.indexOf("<Pressable\n        style={[styles.primary"));
  });

  it("jamais de clavier d'office ; refusé : autoFocus sur ce champ", () => {
    expect(words).toContain('testID="spot-photo-words"');
    expect(words).not.toMatch(/autoFocus/);
  });

  it("la question seulement sur une zone large, en région polie, annoncée une fois à VoiceOver", () => {
    expect(words).toContain('const question = prompt.mode === "field" && prompt.wide;');
    expect(words).toContain('accessibilityLiveRegion="polite"');
    expect(words).toContain('if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(t.launch.wordsWideQuestion);');
  });

  it("le lien « Préciser la pièce » : un bouton de 44 pt, le style commun des liens", () => {
    expect(words).toContain('<Pressable onPress={prompt.onOpen} style={styles.nameLink} accessibilityRole="button"');
    expect(views).toContain("nameLink: { alignSelf: \"center\", minHeight: size.touchTarget, justifyContent: \"center\" },");
    expect(views).toContain("nameLinkLabel: { ...lienSouligne,");
  });

  it("la note : celle de l'avocat, mot pour mot, tant que le serveur n'annonce pas la recherche avec les mots ; refusé : la nouvelle note sans l'annonce", () => {
    expect(words).toContain("{ask.linkWords ? t.launch.linkWordsNote : prompt.shopsNote ? t.launch.photoWordsShopNote : t.launch.photoWordsNote}");
    expect(launch).toContain("shopsNote: limits.wordsShop");
    expect(code("src/lib/use-search-limits.ts")).toContain("wordsShop: status?.wordsShop === true");
    expect(fr.launch.photoWordsNote).toBe(
      "Vos mots servent seulement à trier les propositions : ils ne partent pas avec l'image vers la recherche. Ils ne sont envoyés à un moteur de recherche que si vous lancez vous-même une recherche avec vos mots."
    );
  });

  it("l'annonce du serveur : seulement un vrai true (compteur des recherches)", () => {
    const base = { user: { used: 0, limit: 8, remaining: 8, resetsAt: "2026-11-30T00:00:00.000Z" }, service: { status: "open" }, remainingToday: 8 };
    expect(parseSearchCapacity({ ...base, wordsShop: true })?.wordsShop).toBe(true);
    expect(parseSearchCapacity({ ...base, wordsShop: "true" })?.wordsShop).toBeUndefined();
    expect(parseSearchCapacity(base)?.wordsShop).toBeUndefined();
  });

  it("jamais sur le cadre de l'IA ; le bouton n'est jamais bloqué par la zone large", () => {
    expect(launch).toContain("const memberZone = !zoneFromAi && zone !== null && zone.trace !== null;");
    expect(launch).toContain("canLaunch: enoughWords && !linkInQuery && (!photoWords || zoneReady(zone)),");
  });

  it("textes FR et EN, en « vous », courts", () => {
    expect(fr.launch.wordsWideQuestion).toBe("Plusieurs pièces dans la zone ? Précisez laquelle.");
    expect(en.launch.wordsWideQuestion).toBe("Several pieces in the area? Say which one.");
    expect(fr.launch.photoWordsExample).toBe("ex. le pantalon rose");
    expect(en.launch.photoWordsExample).toBe("e.g. the pink trousers");
    expect(fr.launch.nameThePiece).toBe("Préciser la pièce");
    expect(en.launch.nameThePiece).toBe("Name the piece");
    expect(fr.result.wordsUnmatched("pantalon rose")).toBe("Aucune proposition ne correspond à « pantalon rose » dans ce que l'image a donné.");
    expect(en.result.wordsUnmatched("pink trousers")).toBe("No suggestion matches “pink trousers” in what the image found.");
    expect(fr.result.wordsFoundTitle("pantalon rose")).toBe("Trouvé avec vos mots : « pantalon rose »");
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

describe("prix d'abord : une proposition qui nomme la pièce n'est jamais repliée", () => {
  // Une pleine sans prix en tête, puis la recherche visuelle avec prix.
  const result = toSpotResult(launched([match("l1", 1, null, "Pink wide leg jeans"), match("l2", 2, 305), match("l3", 3, null)], { sortedByWords: true, wordsMatched: 1 }));

  it("permis : la pleine sans prix passe en grand, avec « Correspond à vos mots »", () => {
    expect(result.wordsMatched).toBe(1);
    const best = bestProposalIndex(result, "fr");
    expect(best).toBe(0);
    expect(bigCardLabel(best, best, 0, allPieces(result)[best], result.wordsMatched)).toBe("words");
    expect(wordsSortNote(result, best)).toBe("words");
  });

  it("jamais dans « Sans prix », même quand une autre carte est en grand", () => {
    const sections = priceFirstSections(result, 1);
    expect(sections.others.map(({ piece }) => piece.id)).toEqual(["l1"]);
    expect(sections.withoutPrice.map(({ piece }) => piece.id)).toEqual(["l3"]);
  });

  it("refusé : sans wordsMatched (ancien serveur, résultat relu), « prix d'abord » d'avant", () => {
    const old = toSpotResult(launched([match("l1", 1, null), match("l2", 2, 305)], { sortedByWords: true }));
    expect(bestProposalIndex(old, "fr")).toBe(1);
    expect(priceFirstSections(old, 1).withoutPrice.map(({ piece }) => piece.id)).toEqual(["l1"]);
    expect(bigCardLabel(1, 1, 0, allPieces(old)[1], old.wordsMatched)).toBe("bestWithPrice");
  });

  it("une pleine avec prix passe devant une pleine sans prix", () => {
    const both = toSpotResult(launched([match("l1", 1, null), match("l2", 2, 49), match("l3", 3, 305)], { sortedByWords: true, wordsMatched: 2 }));
    expect(bestProposalIndex(both, "fr")).toBe(1);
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
    expect(wordsOutcome(toSpotResult(launched([match("l1", 1, 49)], { sortedByWords: true, wordsMatched: 1 })), "pantalon rose", true)).toBe("matched");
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
    expect(api).toContain("fetchShops(search.id, shopsSignal, params.words)");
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
    expect(photoWordsMode({ fieldAlways: false, whenWide: SPOT_WORDS_WHEN_WIDE, traced: true, wide: zoneLooksWide(FOUNDER_ZONE, CAPTURE_16), typed: false, opened: false })).toBe("field");
    // 2. Le serveur trie par pièce : rien ne nomme un pantalon rose, l'ordre ne bouge pas.
    const sorted = sortByPiece(lens, "pantalon rose");
    expect(sorted).toMatchObject({ sorted: false, unmatched: true, fullCount: 0 });
    const response = launched(sorted.matches, { sortedByWords: sorted.sorted, ...(sorted.unmatched ? { wordsUnmatched: true } : {}) });
    const result = toSpotResult(response);
    // 3. L'écran : la grande carte reste celle de l'image (le blouson), sans « Triées selon vos mots », avec la ligne honnête.
    const best = bestProposalIndex(result, "fr");
    expect(best).toBe(0);
    expect(wordsSortNote(result, best)).toBeNull();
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
