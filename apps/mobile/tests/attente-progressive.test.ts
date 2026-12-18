import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { ProductMatch, ProductSearch, SearchComplement } from "@monapp/shared-types";
import { cheapestIndex, priceSummary } from "../src/lib/result-sort";
import {
  INFO_FADE_MS,
  INFO_LINE_HEIGHT,
  INFO_LINE_MIN_LINES,
  infoLineContent,
  infoLineFadeKey,
  marksRowReserved,
  priceMarksHeld,
  reservedInfoHeight,
  reservedMarksHeight,
  shopsArrivalAnnouncement,
} from "../src/lib/shops-wave";
import { marksPullUp } from "../src/lib/price-row";
import { toSpotResult } from "../src/lib/spot-result";
import { afterShops } from "../src/lib/spot-shops";
import { fadeMs, REDUCED_FADE_MS } from "../src/lib/waiting-timeline";

// Build 8 (lot « attente », temps 2 et 3 ; étude etude-attente-progressive.md § 4, planche validée par le fondateur) :
// la page de résultats paraît dès la réponse de Google ; tant que les autres boutiques sont attendues, la ligne grise dit
// « Recherche dans d'autres boutiques… », sans « N offres · à partir de … » ni « Le moins cher » qu'elles pourraient
// démentir ; elle garde deux lignes de hauteur ; à leur arrivée, un seul fondu vers le verdict (ou le résumé des prix,
// désormais juste) et une annonce de VoiceOver. D'abord la logique seule, puis l'écran, lu dans le code.
const MOBILE = join(__dirname, "..");
const read = (path: string) => readFileSync(join(MOBILE, path), "utf8");
const screen = read("src/app/(app)/spot/result.tsx");
const bar = read("src/components/result-sort-bar.tsx");
const skeleton = read("src/components/results-skeleton.tsx");

function match(id: string, rank: number, price: number | null, origin?: ProductMatch["origin"]): ProductMatch {
  return {
    id,
    rank,
    productName: `Pièce ${id}`,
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
const launched = (complement: SearchComplement = PENDING): ProductSearch => ({
  id: "s1",
  sourceUrl: null,
  sourcePlatform: "photo",
  method: "manual_screenshot",
  status: "completed",
  errorMessage: null,
  query: null,
  createdAt: "2026-12-06T10:00:00.000Z",
  matches: [match("l1", 1, 120), match("l2", 2, 95)],
  complement,
});
const shopsReply = (extra: Partial<ProductSearch> = {}): ProductSearch => ({
  ...launched(),
  matches: [match("l1", 1, 120), match("l2", 2, 95), match("b1", 3, 79, "shopping")],
  complement: { status: "shown", query: "pantalon cargo noir", suggestText: false, textStatus: null },
  ...extra,
});

describe("temps 2 : la pièce, sans rien que les boutiques pourraient démentir", () => {
  it("boutiques attendues : la ligne dit « Recherche dans d'autres boutiques… », même si un résumé pourrait s'écrire", () => {
    expect(infoLineContent({ awaited: true, verdict: false, summary: "2 offres · à partir de 95 €" })).toBe("awaited");
    expect(infoLineContent({ awaited: true, verdict: true, summary: null })).toBe("awaited");
  });

  it("refusé : « N offres · à partir de … » et « Le moins cher » pendant l'attente des boutiques ; permis : sans boutiques attendues (ancien serveur)", () => {
    expect(priceMarksHeld(toSpotResult(launched()))).toBe(true);
    const oldServer = toSpotResult(launched({ status: null, suggestText: false, textStatus: null }));
    expect(priceMarksHeld(oldServer)).toBe(false);
    expect(infoLineContent({ awaited: priceMarksHeld(oldServer), verdict: false, summary: "2 offres · à partir de 95 €" })).toBe("summary");
    expect(priceMarksHeld(null)).toBe(false);
  });

  it("deux lignes de hauteur au moins, à la taille du texte de l'appareil — la même place que le squelette de l'attente", () => {
    expect(INFO_LINE_MIN_LINES).toBe(2);
    expect(reservedInfoHeight(1, 0)).toBe(36);
    expect(reservedInfoHeight(1.5, 0)).toBe(54);
    // Croquis 29 (validé par le fondateur le 16 décembre 2026) : la ligne grise est passée sous le prix de la grande carte,
    // où elle garde ces deux lignes pendant l'attente des boutiques ; le squelette n'en réserve plus sous les pastilles.
    expect(skeleton).not.toContain("RESERVED_INFO");
    // Retours du fondateur sur le build 11 (point 33) : sous le prix, la ligne des offres de CETTE pièce, dans sa devise.
    expect(screen).toContain("<View style={styles.infoUnderPrice}>\n              <ResultInfoLine summary={heroSummaryText} verdict={verdictNode} shopsAwaited={shopsAwaited} />");
    // Charte d'homogénéité (R21, 16 décembre 2026) : 18, par le jeton de la légende (lineHeight.caption).
    expect(bar).toMatch(/\n  summary: \{ fontSize: font\.caption, lineHeight: lineHeight\.caption, /);
    expect(INFO_LINE_HEIGHT).toBe(18);
    // Valeurs illisibles : deux lignes, jamais rien.
    expect(reservedInfoHeight(Number.NaN, Number.NaN)).toBe(36);
    expect(reservedInfoHeight(0, -4)).toBe(36);
  });

  it("refusé : la ligne qui remonte pendant la visite ; permis : elle grandit une fois, vers le bas (verdict de trois lignes, 320 points, grand texte)", () => {
    let tallest = 0;
    const heights: number[] = [];
    for (const measured of [36, 54, 36, 18]) {
      tallest = Math.max(tallest, measured);
      heights.push(reservedInfoHeight(1, tallest));
    }
    expect(heights).toEqual([36, 54, 54, 54]);
  });
});

describe("temps 3 : les autres boutiques arrivent", () => {
  const pending = toSpotResult(launched());

  it("avec un verdict : la ligne passe au verdict ; « Le moins cher » vient, boutiques comprises (dans la même image)", () => {
    const after = afterShops(pending, "s1", { kind: "added", search: shopsReply({ verdict: { level: "close" } }) });
    expect(priceMarksHeld(after)).toBe(false);
    expect(infoLineContent({ awaited: priceMarksHeld(after), verdict: Boolean(after.verdict), summary: "x" })).toBe("verdict");
    expect(after.pieces.map((piece) => piece.id)).toEqual(["l1", "l2"]);
    // Le moins cher est celui d'une boutique arrivée ensuite : jamais écrit avant elle.
    expect(cheapestIndex(after, "FR")).toBe(2);
  });

  it("sans verdict : le résumé des prix, boutiques comprises ; sans réponse des boutiques : celui des seules propositions de Google, sans message", () => {
    const added = afterShops(pending, "s1", { kind: "added", search: shopsReply() });
    expect(infoLineContent({ awaited: priceMarksHeld(added), verdict: Boolean(added.verdict), summary: "3 offres" })).toBe("summary");
    expect(priceSummary(added, "FR")).toMatchObject({ count: 3, cheapest: { index: 2 } });
    const none = afterShops(pending, "s1", { kind: "none" });
    expect(priceMarksHeld(none)).toBe(false);
    expect(priceSummary(none, "FR")).toMatchObject({ count: 2, cheapest: { index: 1 } });
    expect(infoLineContent({ awaited: false, verdict: false, summary: null })).toBe("empty");
  });

  it("un seul fondu : seulement au passage « attendues → arrivées » ; 240 ms (le fondu commun sous « Réduire les animations »)", () => {
    expect(infoLineFadeKey(true)).toBe("awaited");
    expect(infoLineFadeKey(false)).toBe("arrived");
    expect(INFO_FADE_MS).toBe(240);
    expect(fadeMs(INFO_FADE_MS, false)).toBe(240);
    expect(fadeMs(INFO_FADE_MS, true)).toBe(REDUCED_FADE_MS);
  });

  it("VoiceOver, une annonce : le nombre seulement sans verdict (le verdict s'annonce lui-même) ; jamais hors de ce passage, ni écran caché", () => {
    const arrival = { wasAwaited: true, awaited: false, verdictShown: false, count: 3, focused: true };
    expect(shopsArrivalAnnouncement(arrival)).toBe("count");
    expect(shopsArrivalAnnouncement({ ...arrival, verdictShown: true })).toBeNull();
    expect(shopsArrivalAnnouncement({ ...arrival, focused: false })).toBeNull();
    expect(shopsArrivalAnnouncement({ ...arrival, count: 0 })).toBeNull();
    expect(shopsArrivalAnnouncement({ ...arrival, wasAwaited: false })).toBeNull();
    expect(shopsArrivalAnnouncement({ ...arrival, awaited: true })).toBeNull();
    // La phrase du verdict s'annonce en paraissant (components/verdict-line.tsx).
    expect(read("src/components/verdict-line.tsx")).toContain("AccessibilityInfo.announceForAccessibilityWithOptions(sentence, { queue: true });");
  });
});

// Relecture du lot : au temps 3, « Le moins cher » arrivait sur la grande carte dans une rangée qui n'existait pas encore
// (aucune autre mention) : le bouton « Voir chez … » et tout le bas descendaient de 18 points.
describe("temps 3 : la rangée des mentions de la grande carte, où arrive « Le moins cher »", () => {
  /** Une visite : la rangée réservée à chaque image, comme l'écran la garde (marksKeptBefore ne repasse jamais à faux). */
  function visit(frames: { awaited: boolean; priceSort: boolean }[]): boolean[] {
    let before = false;
    return frames.map((frame) => (before = marksRowReserved({ reservedBefore: before, ...frame })));
  }
  /** Hauteur que la rangée ajoute sous le prix (spot/result.tsx : zone `marks`, marges -pull en haut et -8 en bas) ; la
   * pastille : une ligne de 12 points (au plus 1,2 fois sa taille sur l'iPhone comme sur le site) et 2 points de marge. */
  function addedHeight(scale: number, row: { shown: boolean; kept: boolean; badge: boolean }): number {
    if (!row.shown) return 0;
    const content = row.badge ? 12 * 1.2 * scale + 4 : 0;
    const zone = row.kept ? reservedMarksHeight(scale) : 32;
    return Math.max(zone, content) - marksPullUp(scale, row.badge || row.kept) - 8;
  }
  const SCALES = [0.85, 1, 1.15, 1.3, 1.5, 1.75, 2, 2.35, 2.76, 3.1];

  it("refusé : la rangée qui paraît avec la pastille (22 points de plus sous le prix) ou disparaît quand elle va ailleurs ; permis : réservée dès le temps 2, gardée toute la visite", () => {
    // Le défaut relevé : sans réservation, la rangée naissait avec la pastille. Point 45 (retours du build 12,
    // 17 décembre 2026) : 4 points de vide gardés au-dessus de la pastille (22 points au lieu de 18).
    expect(addedHeight(1, { shown: true, kept: false, badge: true }) - addedHeight(1, { shown: false, kept: false, badge: false })).toBe(22);
    // Boutiques attendues, puis arrivées : la rangée reste, quelle que soit la suite.
    expect(visit([{ awaited: true, priceSort: false }, { awaited: true, priceSort: false }, { awaited: false, priceSort: false }, { awaited: false, priceSort: false }])).toEqual([true, true, true, true]);
    expect(marksRowReserved({ reservedBefore: true, awaited: false, priceSort: true })).toBe(true);
    for (const scale of SCALES) {
      const waiting = addedHeight(scale, { shown: true, kept: true, badge: false });
      // La pastille arrive sur la grande carte, ou va sur une autre proposition : rien ne bouge, à toute taille du texte.
      expect(addedHeight(scale, { shown: true, kept: true, badge: true }), `${scale}`).toBe(waiting);
      expect(addedHeight(scale, { shown: true, kept: true, badge: false }), `${scale}`).toBe(waiting);
    }
    // Au texte normal, la place exacte de la rangée avec « Le moins cher » : 22 points (4 de vide au-dessus de la pastille).
    expect(addedHeight(1, { shown: true, kept: true, badge: false })).toBe(22);
  });

  it("permis : en tri par prix, rien n'est réservé (« Le moins cher » est dans le surtitre) ; sans boutiques attendues (ancien serveur, historique), la rangée comme avant", () => {
    expect(visit([{ awaited: true, priceSort: true }, { awaited: false, priceSort: true }])).toEqual([false, false]);
    expect(visit([{ awaited: false, priceSort: false }, { awaited: false, priceSort: false }])).toEqual([false, false]);
    // Le tri par prix quitté pendant l'attente : réservée dès ce geste.
    expect(visit([{ awaited: true, priceSort: true }, { awaited: true, priceSort: false }, { awaited: false, priceSort: false }])).toEqual([false, true, true]);
    // La zone de 32 points au texte normal ; au très grand texte, la pastille entière ; valeurs illisibles : 32.
    expect(reservedMarksHeight(1)).toBe(32);
    expect(reservedMarksHeight(1.3)).toBe(32);
    expect(reservedMarksHeight(3.1)).toBe(51);
    expect(reservedMarksHeight(Number.NaN)).toBe(32);
    expect(reservedMarksHeight(0)).toBe(32);
  });
});

describe("l'écran Résultat (source)", () => {
  it("les marques de prix tenues pendant l'attente des boutiques, en un seul endroit (ligne grise, « Le moins cher », « Le plus cher »)", () => {
    expect(screen).toContain("const shopsAwaited = shopsPending(result);");
    expect(screen).toContain("const priceMarks = priceMarksHeld(result)\n    ? { summary: null, cheapest: null, mostExpensive: null }");
    expect(screen).toContain("const cheapest = priceMarks.cheapest;");
    expect(screen).toContain("const cheapestBadge = !priceSort && bigIndex === cheapest;");
    expect(screen).toContain("const lowest = priceMarks.summary ? priceMarks.summary.cheapest.piece : null;");
  });

  it("la rangée des mentions de la grande carte : réservée tant que les boutiques sont attendues (hors tri par prix), jamais retirée pendant la visite", () => {
    expect(screen).toContain("const [marksKeptBefore, setMarksKeptBefore] = useState(false);");
    expect(screen).toContain("const marksKept = marksRowReserved({ reservedBefore: marksKeptBefore, awaited: shopsAwaited, priceSort: priceSort !== null });");
    expect(screen).toContain("if (marksKept) setMarksKeptBefore(true);");
    // Refusé : la rangée qui repart pendant la visite.
    expect(screen).not.toContain("setMarksKeptBefore(false)");
    // Avant tout retour anticipé de l'écran (règle des crochets de React).
    expect(screen.indexOf("const [marksKeptBefore, setMarksKeptBefore] = useState(false);")).toBeLessThan(screen.indexOf('if (state.kind === "loading") {'));
    // La rangée existe, même vide, avec le décalage et la hauteur qu'elle a avec « Le moins cher ».
    expect(screen).toContain("{marksKept || cheapestBadge || piece.offerMark || shownStock(piece) !== null || shownPrice(piece)?.read ? (");
    expect(screen).toContain("{ marginTop: -marksPullUp(fontScale, cheapestBadge || marksKept) }, marksKept ? { minHeight: reservedMarksHeight(fontScale) } : null]}>");
    // La pastille elle-même ne change pas : seulement en « Pertinence », seulement sur la moins chère.
    expect(screen).toContain("{cheapestBadge ? <CheapestBadge inline /> : null}");
  });

  it("la ligne grise reçoit l'attente des boutiques ; le nombre du titre suit la même liste, dans la même image", () => {
    expect(screen).toContain("<ResultInfoLine summary={summaryText} verdict={verdictNode} shopsAwaited={shopsAwaited} />");
    // Croquis 29 : la barre des résultats porte la pastille « prix · Voir chez … » (buyPill), avec ou sans décompte.
    expect(screen).toContain("{total > 0 ? renderNav(t.result.count(total, null), t.result.count(total, result.query), buyPill) : renderNav(t.result.title, undefined, buyPill)}");
  });

  it("l'annonce du temps 3 : à l'arrivée des boutiques, écran devant, en file d'attente", () => {
    const effect = screen.slice(screen.indexOf("const shopsWereAwaited = useRef(shopsAwaited);"), screen.indexOf("}, [shopsAwaited]);"));
    expect(effect).toContain("shopsArrivalAnnouncement({ wasAwaited, awaited: shopsAwaited, verdictShown: verdictLineShown(result?.verdict), count: shown, focused: resultNavigation.isFocused() })");
    expect(effect).toContain('if (announce === "count" && Platform.OS === "ios") AccessibilityInfo.announceForAccessibilityWithOptions(t.result.count(shown, result?.query), { queue: true });');
    // Avant tout retour anticipé de l'écran (règle des crochets de React).
    expect(screen.indexOf("const shopsWereAwaited = useRef(shopsAwaited);")).toBeLessThan(screen.indexOf('if (state.kind === "loading") {'));
  });

  it("inchangé : la pièce chez sa marque arrivée avec les boutiques (BRAND_SHOP_FIRST), la roue du bas pour qui y descend, aucun défilement", () => {
    expect(screen).toContain("brandArrivalRef.current(shopsSearchId, outcome);");
    expect(screen).toContain("if (startAfter && startAfter.brandShop === true && startAfter.id !== startBefore?.id) setTimeout(() => heroReveal.revealHero(startAfter.name), 0);");
    expect(screen.match(/\{result\.complement\?\.pending \? <ShopsPending \/> : null\}/g)).toHaveLength(2);
    expect(screen.slice(screen.indexOf("const shopsWereAwaited"), screen.indexOf("}, [shopsAwaited]);"))).not.toMatch(/scrollTo|revealHero/);
  });
});

describe("la ligne grise (components/result-sort-bar.tsx)", () => {
  const info = bar.slice(bar.indexOf("export function ResultInfoLine("), bar.indexOf("/** La pastille du tri"));

  it("« Recherche dans d'autres boutiques… » (texte existant), 13/18 acier, sans roue", () => {
    expect(info).toMatch(/\{content === "awaited" \? \(\s*<Text style=\{styles\.summary\} testID="shops-awaited">\s*\{t\.result\.shopsPending\}/);
    expect(info).not.toContain("ActivityIndicator");
  });

  it("la place réservée : deux lignes au moins, jamais moins que la plus haute déjà montrée", () => {
    // Retour du fondateur du 14 décembre 2026 (« l'écart a grandi ») : la place n'est réservée que si la ligne a attendu
    // les boutiques sur cet écran ; une recherche rouverte (historique) prend la hauteur de sa ligne, sans vide.
    expect(info).toContain("style={awaitedHere ? { minHeight: reservedInfoHeight(fontScale, tallest) } : null}");
    expect(info).toContain("const [awaitedHere, setAwaitedHere] = useState(shopsAwaited);");
    expect(info).toContain("if (shopsAwaited && !awaitedHere) setAwaitedHere(true);");
    // Point 62 (recette du build 12) : la plus haute est retenue pour la taille du texte où on l'a mesurée ; la taille
    // change, l'app ouverte, elle repart de zéro (lib/shops-wave.ts, tallestAtScale / keepTallest).
    expect(info).toContain("const tallest = tallestAtScale(seen, fontScale);");
    expect(info).toContain("setSeen((previous) => keepTallest(previous, height, fontScale));");
    // La zone annoncée et le repère du tri par prix restent les mêmes (lib/result-scroll.ts).
    expect(info).toContain('<View style={styles.infoLine} collapsable={false} accessibilityLiveRegion="polite" testID="info-line">');
  });

  it("le fondu : FadeSwap, clé « attendues / arrivées » seulement (un filtre change la ligne sans fondu, comme avant)", () => {
    expect(info).toContain("<FadeSwap swapKey={infoLineFadeKey(shopsAwaited)} durationMs={fadeMs(INFO_FADE_MS, reduceMotion)}>");
  });
});
