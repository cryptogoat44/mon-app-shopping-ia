import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { SearchCapacityStatus } from "@monapp/shared-types";
import type { Piece } from "../src/api/types";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import { aboutFacts, aboutSections, type AboutFacts } from "../src/lib/about-results";
import { limitsNotice, remainingNotice } from "../src/lib/search-limits";

// Croquis 47 « Une seule explication » et 48 « Un seul écran, un seul verbe » (validés par le fondateur le 16 décembre
// 2026 ; analyse « expérience » n° 15 et n° 18).

const SRC = join(__dirname, "../src");
const read = (path: string) => readFileSync(join(SRC, path), "utf8");
const NB = "\u00a0";

const base = { offerMark: undefined, brandShop: undefined, inStock: undefined, stockReadOnSite: undefined, shopOffer: undefined, priceFrom: 89, currency: "EUR", priceReadOnSite: undefined, affiliateUrl: null, merchantUrl: "https://shop.example/p" } as unknown as Piece;
const piece = (overrides: Partial<Piece>): Piece => ({ ...base, ...overrides }) as Piece;
const NONE = { verdict: false, resale: false, sort: "relevance" as const };

describe("croquis 47 : quelles sections de « À propos » s'appliquent", () => {
  // 30 décembre 2026 (relecture juridique, « À propos ⓘ » reste la seule explication) : la feuille commence par le classement,
  // les boutiques écartées et la commission. « Ressemblance » et « Liens affiliés » y sont fondues : rien n'est dit deux fois.
  it("toujours le classement et « Prix et stock », dans l'ordre du croquis ; rien d'autre sans raison", () => {
    const facts = aboutFacts([piece({})], NONE);
    expect(facts).toEqual({ priceSort: false, verdict: false, marks: false, brandFirst: false, otherShops: false, stock: false, readSince: null, resale: false });
    expect(aboutSections(facts)).toEqual(["ranking", "removed", "commission", "prices"]);
    // Résultat vide : les sections générales restent (rien n'est caché).
    expect(aboutSections(aboutFacts([], NONE))).toEqual(["ranking", "removed", "commission", "prices"]);
  });

  it("une mention de boutique, la seconde main : leurs sections, à leur place ; le tri choisi et les autres boutiques : dits dans le classement", () => {
    const facts = aboutFacts([piece({ offerMark: "known_shop" }), piece({ origin: "shopping" })], { verdict: true, resale: true, sort: "price_asc" });
    expect(facts.marks).toBe(true);
    expect(facts.priceSort).toBe(true);
    expect(facts.otherShops).toBe(true);
    expect(facts.verdict).toBe(true);
    expect(aboutSections(facts)).toEqual(["ranking", "removed", "commission", "marks", "prices", "resale"]);
  });

  it("la boutique de la marque en premier, le stock, la plus ancienne lecture d'un prix lu sur le site", () => {
    const early = "2026-12-16T13:02:00.000Z";
    const late = "2026-12-16T14:32:00.000Z";
    const read1 = piece({ priceFrom: null, shopOffer: { price: 40, currency: "EUR", readAt: late } });
    const read2 = piece({ priceFrom: 41, priceReadOnSite: true, shopOffer: { price: 41, currency: "EUR", readAt: early } });
    const facts = aboutFacts([read1, read2, piece({ brandShop: true, inStock: true })], NONE);
    expect(facts.brandFirst).toBe(true);
    expect(facts.stock).toBe(true);
    expect(facts.readSince).toBe(early);
    // Un prix de Google (pas lu sur le site) : aucune lecture à dater.
    expect(aboutFacts([piece({ shopOffer: { price: 40, currency: "EUR", readAt: late } })], NONE).readSince).toBeNull();
  });
});

describe("croquis 47 : la feuille et l'écran", () => {
  const screen = read("app/(app)/spot/result.tsx");
  const about = read("components/about-results.tsx");

  it("UN « À propos ⓘ » au bout de la rangée collée des pastilles ; les mentions écrites, sans feuille à elles, sur cet écran", () => {
    expect(screen.match(/<AboutResultsLink /g)).toHaveLength(1);
    expect(screen).toContain("trailing={<AboutResultsLink facts={about} />}");
    expect(screen).toContain("<AboutResultsContext.Provider value>");
    // Point 59 (recette du build 12) : à droite, hors de la partie qui défile, jusqu'à la plus grande taille ordinaire ; au
    // bout de la rangée qui défile aux tailles d'accessibilité. Jamais les deux : des conditions contraires.
    const bar = read("components/result-sort-bar.tsx");
    expect(bar).toContain("{trailing && !aboutScrolls ? <View style={styles.trailing}>{trailing}</View> : null}");
    expect(bar).toContain("{trailing && aboutScrolls ? <View style={styles.trailingInRow}>{trailing}</View> : null}");
    expect(bar.match(/\{trailing && !?aboutScrolls \? <View/g)).toHaveLength(2);
    // La zone touchable : 44 points, nommée pour VoiceOver, avec ce qu'elle explique.
    expect(about).toContain('accessibilityRole="button"');
    expect(about).toContain("accessibilityLabel={t.result.about.linkLabel}");
    expect(about).toContain("accessibilityHint={t.result.about.hint}");
    for (const file of ["components/stock-note.tsx", "components/shop-price-note.tsx", "components/verdict-line.tsx"]) {
      expect(read(file), file).not.toMatch(/<Pressable|<Sheet|<Text style=\{styles\.more\}>/);
    }
  });

  it("la feuille commune, son titre, ses sections (titres lus comme titres), le lien des conditions ; pas de bouton « OK » (croquis 47)", () => {
    expect(about).toContain('<Sheet ref={sheet} visible onClose={onClose} style={styles.sheet} title={texts.title} testID="a-propos-feuille">');
    expect(about).not.toContain("footer=");
    expect(about).toContain('<Text style={styles.sectionTitle} accessibilityRole="header">');
    // La feuille redescend, se dit fermée (sinon elle remonterait), puis les conditions s'ouvrent.
    expect(about).toMatch(/sheet\.current\?\.close\(\(\) => \{\s*onClose\(\);\s*router\.push\("\/conditions"\);/);
    // Tokens seulement (R12, R21).
    expect(about).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|fontSize: \d/);
  });

  it("VoiceOver entend encore ce que l'œil ne voit plus à côté de la mention : la source du stock, l'heure d'un prix lu", () => {
    expect(read("components/stock-note.tsx")).toContain("accessibilityLabel={[label, source, when].filter(Boolean).join(\", \")}");
    expect(read("components/shop-price-note.tsx")).toContain("accessibilityLabel={when ? `${label}, ${when}` : label}");
  });

  it("rien de perdu pour le membre : chaque explication d'une ancienne feuille ⓘ a sa phrase, en français et en anglais", () => {
    const facts: AboutFacts = { priceSort: false, verdict: true, marks: true, brandFirst: false, otherShops: true, stock: true, readSince: "2026-12-16T13:02:00.000Z", resale: true };
    expect(aboutSections(facts)).toEqual(["ranking", "removed", "commission", "marks", "prices", "resale"]);
    for (const texts of [{ ...fr.result.about, ...fr.result.ranking }, { ...en.result.about, ...en.result.ranking }]) {
      for (const key of ["criterion", "chosenPrice", "words", "brandFirst", "shops", "removed", "noPaidPlace", "verdict", "marks", "marksOfficial", "marksCheck", "prices", "stock", "affiliate", "resale"] as const) {
        expect(texts[key].length, key).toBeGreaterThan(30);
      }
      expect(texts.readPrice("x")).toContain("x");
    }
    // Les points que la loi ou la politique demandent, gardés mot à mot dans le sens :
    expect(fr.result.ranking.noPaidPlace).toContain("ne paie pour être mieux placée");
    expect(fr.result.about.marksOfficial).toContain("même quand elle porte la mention");
    expect(fr.result.about.verdict).toContain("ne change pas l'ordre");
    expect(fr.result.about.verdict).toContain("ni qu'une pièce est d'origine, ni son état");
    expect(fr.result.about.affiliate).toContain("sans surcoût pour vous");
    // 30 décembre 2026 : « Aucun programme d'affiliation n'est actif à ce jour. » serait devenu faux dans une app déjà
    // installée le jour où le serveur allume l'affiliation. La phrase dit ce qui reste vrai dans les deux cas.
    expect(fr.result.about.affiliate).toContain("Cela ne change ni les pièces proposées, ni leur ordre.");
    expect(fr.result.about.resale).toContain("aucun ne rémunère Spotto");
    expect(fr.result.about.readPrice("x")).toContain("taille, de la couleur ou du pays de livraison");
    // La seconde main de luxe garde ses phrases à côté de ses liens (rien n'est déplacé de sa feuille).
    expect(read("components/luxury-resale.tsx")).toContain("<Text style={styles.body}>{texts.leave}</Text>");
    // Typographie française : espaces insécables avant « : » et « ; », dans les guillemets.
    for (const text of [fr.result.about.marksOfficial, fr.result.about.verdict, fr.result.about.stock, fr.result.about.resale]) {
      expect(text, text).not.toMatch(/ [:;?!]|« | »/);
    }
    expect(fr.result.ranking.criterion).toContain(`«${NB}Pertinence${NB}»`);
  });
});

describe("croquis 48 : un seul écran pour entourer, un seul verbe", () => {
  it("« Spotter cette pièce » / « Spot this piece »", () => {
    expect(fr.launch.searchPiece).toBe("Spotter cette pièce");
    expect(en.launch.searchPiece).toBe("Spot this piece");
    expect(fr.spotter.latestVideoAskBody).toContain(`«${NB}Spotter cette pièce${NB}»`);
    expect(en.spotter.latestVideoAskBody).toContain("“Spot this piece”");
  });

  it("l'image d'une vidéo de la galerie et « Entourer à nouveau » : le bloc partagé de la photo (limites, mots, bouton, attente)", () => {
    const ciblage = read("app/(app)/spot/ciblage.tsx");
    for (const words of [
      "<SpotQuestionLimits question={question} style={styles.limits} />",
      "<SpotQuestion question={question} photoShown />",
      'if (question.flow.phase.kind === "working") return <SpotQuestionWaiting question={question} />;',
      "height={photoHeight}",
    ]) {
      expect(ciblage, words).toContain(words);
    }
    // Refusé : un bouton à part, qui laissait lancer sans recherche restante, puis l'écran d'attente séparé.
    expect(ciblage).not.toMatch(/t\.targeting\.launch|\/spot\/analysis|<Button /);
  });

  it("les recherches restantes, dites juste au-dessus du bouton, leur hauteur comptée", () => {
    const views = read("components/spot-launch-views.tsx");
    const line = views.indexOf('testID="recherches-restantes"');
    expect(line).toBeGreaterThan(-1);
    expect(line).toBeLessThan(views.indexOf("<Button label={p.launchLabel}"));
    // Version 8 : pendant qu'on entoure l'image en grand (rien à lancer encore), la ligne attend, mesurée d'avance ; la
    // pièce entourée, elle est là, au-dessus du bouton.
    expect(views).toMatch(/\{p\.remaining \? \(\s*<MeasuredAhead ahead=\{p\.circling === true\} onHeight=\{\(height\) => p\.onMeasure\?\.\("limits", height\)\} testID="recherches-restantes">\s*<SearchLimitsNotice notice=\{p\.remaining\} \/>/);
    const ahead = views.slice(views.indexOf("function MeasuredAhead("), views.indexOf("export function AskView("));
    expect(ahead).toContain("const measure = (event: LayoutChangeEvent) => onHeight(event.nativeEvent.layout.height);");
    expect(ahead).toMatch(/if \(!ahead\) \{\s*return \(\s*<View onLayout=\{measure\} testID=\{testID\}>\s*\{children\}/);
    expect(ahead).toContain("<View onLayout={measure}>{children}</View>");
    const question = read("lib/use-spot-question.ts");
    expect(question).toContain("const remaining = blocked ? null : limits.remaining;");
    expect(question).toContain('if (!remainingShown) measureAsk("limits", 0);');
  });
});

describe("croquis 48 : le nombre de recherches restantes, toujours dit avant de lancer", () => {
  const NOW = Date.parse("2026-12-16T12:00:00Z");
  const MIDNIGHT = "2026-12-16T23:00:00.000Z";
  const status = (remainingToday: number, overrides: Partial<SearchCapacityStatus> = {}): SearchCapacityStatus => ({
    user: { used: 8 - remainingToday, limit: 8, remaining: remainingToday, resetsAt: MIDNIGHT },
    service: { status: "open" },
    remainingToday,
    ...overrides,
  });

  it("permis : à 4 aussi (l'accueil, lui, attend 3 ou moins)", () => {
    expect(limitsNotice(status(4), NOW)).toBeNull();
    expect(remainingNotice(status(4), NOW)).toEqual({ kind: "low", remaining: 4 });
    expect(remainingNotice(status(2), NOW)).toEqual({ kind: "low", remaining: 2 });
  });

  it("la part du mois quand elle est plus petite que celle du jour", () => {
    const month = { used: 97, limit: 100, remaining: 3, resetsOn: "2027-01-01", resetsAt: "2026-12-31T23:00:00.000Z" } as SearchCapacityStatus["monthlyQuota"];
    expect(remainingNotice(status(6, { monthlyQuota: month }), NOW)).toEqual({ kind: "month_low", remaining: 3 });
  });

  it("refusé : une ligne quand le compteur est inconnu, périmé, Spotter en pause ou la part épuisée (l'encadré le dit)", () => {
    expect(remainingNotice(null, NOW)).toBeNull();
    expect(remainingNotice(status(4), Date.parse(MIDNIGHT) + 1)).toBeNull();
    expect(remainingNotice(status(0), NOW)).toBeNull();
    expect(remainingNotice(status(4, { service: { status: "paused", reason: "day", reopensAt: MIDNIGHT } }), NOW)).toBeNull();
  });
});
