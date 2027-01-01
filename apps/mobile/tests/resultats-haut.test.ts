// Croquis 29 « Résultats : le prix tout de suite » (validé par le fondateur le 16 décembre 2026, « Okay très bien ») et
// analyse « expérience » du 16 décembre 2026 (n° 1 et n° 14) : la grande image plafonnée en hauteur, « Votre pièce » en
// pastille sur elle, la ligne grise sous le prix, la pastille « prix · Voir chez … » dans la barre du haut quand le bouton
// est passé sous la rangée collée, et « Prix vus le … » sur une recherche rouverte un autre jour.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buyPillShown, buyPillText, heroAspectRatio, HERO_MAX_RATIO, HERO_SCREEN_SHARE, pricesSeenDay } from "../src/lib/result-hero";
import { yourPieceChipView } from "../src/lib/your-piece";
import { barBottom, FLOATING_BAR } from "../src/lib/tab-bar-metrics";
import { font, lineHeight, serifLineHeight, size, space } from "../src/theme/tokens";
import { surtitre } from "../src/theme/surtitre";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";

const read = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");
const screen = read("src/app/(app)/spot/result.tsx");
const skeleton = read("src/components/results-skeleton.tsx");
const chip = read("src/components/your-piece.tsx");
const hook = read("src/lib/use-hero-reveal.ts");

function styleOf(source: string, name: string): string {
  const match = source.match(new RegExp(`\\n  ${name}: \\{([^\\n]*)\\}`));
  return match ? match[1] : "";
}

/** Hauteur de la grande image pour un écran (largeur de cadre = écran − 2 × 16, 480 au plus). */
function heroHeight(windowWidth: number, windowHeight: number): number {
  const width = Math.min(windowWidth, size.contentMaxWidth) - 2 * space.md;
  return width / heroAspectRatio(width, windowHeight);
}

describe("la grande image plafonnée (lib/result-hero.ts)", () => {
  it("270 points sur un iPhone de 844 (la mesure du croquis), 213 sur un SE, un carré quand l'écran est assez haut", () => {
    expect(HERO_SCREEN_SHARE).toBe(0.32);
    expect(heroHeight(390, 844)).toBeCloseTo(270, 6);
    expect(heroHeight(375, 667)).toBeCloseTo(213, 6);
    expect(heroHeight(440, 956)).toBeCloseTo(306, 6);
    // Fenêtre très haute (site) : le carré d'avant, jamais plus haut que large.
    expect(heroAspectRatio(358, 2000)).toBe(1);
  });

  // Recette du build 12 dans le simulateur (point 51, 17 décembre 2026) : au très grand texte, la barre du bas recouvrait
  // « Voir chez … ». L'image cède de la hauteur quand le texte grandit (part de l'écran divisée par la taille du texte),
  // jamais sous la forme la plus large ; au texte normal ou plus petit, rien ne change.
  it("au grand texte, l'image cède de la hauteur (jamais sous deux fois plus large que haute) ; texte normal : inchangée", () => {
    const width = 358;
    const height = (scale: number) => width / heroAspectRatio(width, 844, scale);
    expect(height(1)).toBeCloseTo(270, 6);
    expect(height(0.85)).toBeCloseTo(270, 6);
    expect(height(Number.NaN)).toBeCloseTo(270, 6);
    expect(heroAspectRatio(width, 844)).toBe(heroAspectRatio(width, 844, 1));
    expect(height(1.353)).toBeCloseTo(200, 6);
    // Tailles d'accessibilité d'iOS (1,786 et plus) : la forme la plus large, 179 points (91 de gagnés sur 844).
    for (const scale of [1.786, 2.143, 3.571]) expect(height(scale), String(scale)).toBeCloseTo(width / HERO_MAX_RATIO, 6);
    // Refusé : une image qui grandirait avec le texte, ou plus large que deux fois sa hauteur.
    for (const scale of [1, 1.2, 1.5, 2, 3]) {
      expect(height(scale)).toBeLessThanOrEqual(height(1));
      expect(heroAspectRatio(width, 844, scale)).toBeLessThanOrEqual(HERO_MAX_RATIO);
    }
    // Sur 844 au texte d'accessibilité le plus petit : « Voir chez … » remonte de 91 points (le prix et le bouton grandissent).
    expect(height(1) - height(1.786)).toBe(91);
  });

  it("jamais plus de deux fois plus large que haute ; mesures inconnues ou illisibles : le carré", () => {
    expect(HERO_MAX_RATIO).toBe(2);
    expect(heroAspectRatio(358, 300)).toBe(2);
    for (const [width, height] of [[0, 844], [358, 0], [Number.NaN, 844], [358, Number.POSITIVE_INFINITY], [-1, 844]]) {
      expect(heroAspectRatio(width, height), `${width} × ${height}`).toBe(1);
    }
  });

  // Estimation tirée des mesures du code (à confirmer sur l'iPhone) : barre de 44, pastilles de 44, rangée des liens de
  // 44 + 4, image, surtitre (8 + 14), titre de deux lignes (4 + 2 × 34), prix (4 + 28), ligne grise de deux lignes
  // (4 + 36 + 4), « Voir chez … » (12 + 50) ; la barre du bas flotte à barBottom() du bas, haute de 60.
  function belowHero(): { price: number; button: number } {
    const price = space.sm + (surtitre.lineHeight ?? 0) + 4 + 2 * serifLineHeight.title + space.xs + 28;
    return { price, button: price + space.xs + 2 * lineHeight.caption + space.xs + 12 + size.button };
  }
  function above(topInset: number): number {
    return topInset + 44 + 1 + size.touchTarget + 44 + space.xs;
  }

  it("iPhone 390 × 844 (île dynamique, 59 en haut, 34 en bas) : le prix, la boutique et « Voir chez … » au-dessus de la barre du bas", () => {
    const barTop = 844 - barBottom(34) - FLOATING_BAR.height;
    const top = above(59) + heroHeight(390, 844);
    expect(top + belowHero().button).toBeLessThanOrEqual(barTop);
    // Avant (carré de 358) : le bouton commençait sous la barre.
    expect(above(59) + 358 + belowHero().button).toBeGreaterThan(barTop);
  });

  it("iPhone SE 375 × 667 (20 en haut, rien en bas) : au moins le prix au-dessus de la barre du bas", () => {
    const barTop = 667 - barBottom(0) - FLOATING_BAR.height;
    expect(above(20) + heroHeight(375, 667) + belowHero().price).toBeLessThanOrEqual(barTop);
  });

  it("l'écran et sa place pendant l'attente prennent la même forme, à la même largeur", () => {
    const formula = "const heroRatio = heroAspectRatio(Math.min(windowWidth, size.contentMaxWidth) - 2 * space.page, windowHeight, fontScale);";
    expect(screen).toContain(formula);
    expect(skeleton).toContain(formula);
    expect(screen).toMatch(/<PieceGallery[^/]*aspectRatio=\{heroRatio\}/);
    expect(skeleton).toContain("style={[styles.hero, { aspectRatio: heroRatio }, shapesOnly && !heroPlace ? { opacity: breath } : null]}");
  });
});

describe("« Votre pièce » en pastille sur la grande image", () => {
  const image = { uri: "file:///photo.jpg", size: { width: 1200, height: 1600 }, crop: { x: 0.25, y: 0.5, width: 0.5, height: 0.25 } };

  it("la zone remplit le rond (recadrée au centre) ; taille inconnue : l'image entière recadrée par l'image elle-même", () => {
    const box = yourPieceChipView(image, 22)!;
    // Zone de 600 × 400 pixels : 22 de haut, 33 de large, centrée (5,5 de chaque côté).
    const scale = 22 / 400;
    expect(box.width).toBeCloseTo(1200 * scale, 6);
    expect(box.height).toBeCloseTo(1600 * scale, 6);
    expect(box.left).toBeCloseTo(-300 * scale - 5.5, 6);
    expect(box.top).toBeCloseTo(-800 * scale, 6);
    expect(yourPieceChipView({ ...image, size: null, crop: null }, 22)).toBeNull();
  });

  it("posée en bas à gauche de l'image, sur le voile des photos, cachée pendant un zoom ; 44 points de zone", () => {
    expect(screen).toContain('{yourPiece && zoomState === "idle" ? <YourPieceChip image={yourPiece} action={yourPieceAction} /> : null}');
    // L'enveloppe porte la mesure de la grande image (révéler la grande carte) et passe devant ce qui suit pendant un zoom.
    // Retours du fondateur sur le build 11 (point 21) : une vraie vue (collapsable={false}) : sous la cible du zoom (un seul
    // enfant natif), la pastille n'est plus laissée de côté.
    expect(screen).toContain('<Animated.View ref={landing.hero} collapsable={false} style={[zoomState !== "idle" ? styles.heroLifted : null, { opacity: photoSwap.heroShown }]} onLayout={heroReveal.onHeroLayout}>');
    expect(styleOf(chip, "zone")).toContain('position: "absolute", left: space.xs, bottom: space.xs, minHeight: 44');
    const chipStyle = chip.slice(chip.indexOf("\n  chip: {"), chip.indexOf("\n  },", chip.indexOf("\n  chip: {")));
    expect(chipStyle).toContain("backgroundColor: color.voileImage,");
    expect(chipStyle).toContain("minHeight: 30,");
    expect(styleOf(chip, "label")).toContain("fontSize: font.label");
    expect(font.label).toBe(12);
    // Aucune copie de la photo sur le disque ; rien n'est envoyé.
    expect(chip).toContain('cachePolicy="memory"');
    expect(chip).not.toMatch(/track\(|fetch\(|api\./);
  });

  it("la rangée du haut ne garde que les liens ; refusé : « Votre pièce » au-dessus de l'image", () => {
    const row = screen.slice(screen.indexOf("{videoLink || sheetActions.length > 0 || anotherPiece.pending ? ("), screen.indexOf("<WordsOutcome"));
    expect(row).not.toContain("YourPiece");
    expect(row).toContain("{videoLink ? <AnotherPieceButton");
    expect(row).toContain("<CorrectionsLink trailing={Boolean(videoLink)}");
    expect(screen).not.toContain("contextRowLinkOnly");
  });
});

describe("la ligne grise sous le prix, « Prix vus le … »", () => {
  it("sous le prix et les mentions, avant « Voir chez … » ; sa place vide reste le 4ᵉ enfant de la page", () => {
    const card = screen.slice(screen.indexOf("<Text style={styles.rankLabel}"), screen.indexOf("<ActionRow labels={actionLabels}"));
    // Point 33 (simulateur) : sous le prix, les offres de la pièce montrée, dans sa devise (heroSummaryText).
    const info = card.indexOf("<ResultInfoLine summary={heroSummaryText} verdict={verdictNode} shopsAwaited={shopsAwaited} />");
    expect(info).toBeGreaterThan(-1);
    expect(info).toBeGreaterThan(card.indexOf("<StockNote piece={piece} maxWidth={pageWidth} />"));
    expect(card.indexOf("<StockNote piece={piece} maxWidth={pageWidth} />")).toBeGreaterThan(-1);
    // Version 9 : le bouton monte à sa place à l'arrivée d'une recherche (components/rise.tsx) ; mesuré comme avant.
    expect(info).toBeLessThan(card.indexOf("<Rise active={arriving} order={2} delay={ARRIVAL_RISE_MS} style={styles.primary} ref={keepToastClear} onLayout={measureBuyButton}>"));
    expect(read("src/components/rise.tsx")).toContain("<Animated.View ref={ref} onLayout={onLayout} style={[style, ");
    expect(screen).toContain('{showBigCard ? <View collapsable={false} testID="info-line-top" /> : <ResultInfoLine summary={summaryText} verdict={verdictNode} shopsAwaited={shopsAwaited} />}');
  });

  it("« Prix vus le … » : rouverte et pas d'aujourd'hui seulement ; jamais juste après la recherche", () => {
    expect(pricesSeenDay("2026-12-03", "2026-12-16", true)).toBe("2026-12-03");
    expect(pricesSeenDay("2026-12-16", "2026-12-16", true)).toBeNull();
    expect(pricesSeenDay("2026-12-03", "2026-12-16", false)).toBeNull();
    expect(pricesSeenDay(null, "2026-12-16", true)).toBeNull();
    expect(pricesSeenDay("3 déc.", "2026-12-16", true)).toBeNull();
    // Point 70 (retours du build 11) : « aujourd'hui » d'après l'heure de l'affichage, qui suit le temps ; point 74 (retours
    // du build 12) : le jour à Paris de l'horloge commune, l'écran redessiné seulement quand ce jour change.
    expect(screen).toContain("const today = useClockText((now) => dayOf(new Date(now).toISOString()) ?? \"\");");
    expect(screen).toContain("const seenDay = pricesSeenDay(dayOf(result.createdAt), today, !fromLaunch.current);");
    expect(screen).toContain("{seenDay ? <Text style={styles.pricesSeen}>{t.result.pricesSeenOn(formatDayMonth(seenDay, getActiveLocale()))}</Text> : null}");
    expect(styleOf(screen, "pricesSeen")).toContain("color: color.acier");
  });

  it("textes FR et EN", () => {
    expect(fr.result.pricesSeenOn("3 décembre")).toBe("Prix vus le 3 décembre");
    expect(en.result.pricesSeenOn("December 3")).toBe("Prices seen on December 3");
  });
});

describe("la pastille « prix · Voir chez … » de la barre du haut", () => {
  it("seulement quand le bouton est entièrement passé sous la rangée collée ; bouton inconnu : jamais", () => {
    const button = { top: 600, height: 50 };
    expect(buyPillShown(0, button, 44)).toBe(false);
    expect(buyPillShown(605, button, 44)).toBe(false);
    expect(buyPillShown(606, button, 44)).toBe(true);
    // Rangée collée pas encore mesurée : le bouton doit avoir quitté le haut de la page.
    expect(buyPillShown(649, button)).toBe(false);
    expect(buyPillShown(650, button)).toBe(true);
    expect(buyPillShown(900, null, 44)).toBe(false);
    expect(buyPillShown(900, { top: 600, height: 0 }, 44)).toBe(false);
    expect(buyPillShown(Number.NaN, button, 44)).toBe(false);
  });

  it("le prix puis le libellé du bouton (espace insécable après le point) ; sans prix, le libellé seul", () => {
    const wide = 390 - 68;
    expect(buyPillText("375 €", "Voir chez Miu Miu", { shop: "Miu Miu", short: "Voir" }, wide, 1)).toBe("375 € ·\u00a0Voir chez Miu Miu");
    expect(buyPillText(null, "Voir l'offre", { shop: null, short: "Voir" }, wide, 1)).toBe("Voir l'offre");
  });

  // Simulateur du fondateur sur 5e8f1b9 (26 décembre 2026) : le nom d'une boutique coupé par « … » (iPhone SE et 17e).
  it("le nom de la boutique n'est jamais coupé : sans la place, « Voir chez » part, puis le nom", () => {
    const pill = (shop: string, screenWidth: number, scale = 1) => buyPillText("1 250 €", `Voir chez ${shop}`, { shop, short: "Voir" }, screenWidth - 68, scale);
    expect(pill("Maison Exemple", 375)).toBe("1 250 € ·\u00a0Maison Exemple");
    expect(pill("Comptoir Exemple", 390)).toBe("1 250 € ·\u00a0Comptoir Exemple");
    expect(pill("Comptoir Exemple Paris Rive Gauche", 390)).toBe("1 250 € ·\u00a0Voir");
    // Texte agrandi (la barre s'arrête à 1,4) : toujours un texte entier.
    for (const width of [375, 390, 402, 430]) {
      for (const scale of [1, 1.118, 1.235, 1.353, 1.4]) {
        const text = pill("Maison Exemple", width, scale);
        expect(text.endsWith("Maison Exemple") || text.endsWith("Voir"), text).toBe(true);
      }
    }
  });

  it("le même toucher et le même libellé que « Voir chez … » ; cachée, elle ne prend aucun toucher et n'est pas lue", () => {
    const pill = screen.slice(screen.indexOf("const buyPill ="), screen.indexOf("const seenDay ="));
    expect(pill).toContain("showBigCard && piece.merchantUrl ? (");
    // 30 décembre 2026 (l'avocat : la mention sur chaque lien affilié) : la pastille n'a pas la place de l'écrire, VoiceOver la dit.
    expect(pill).toContain('<Button size="compact" label={pillText} accessibilityLabel={[heroPrice, buyLabel, isAffiliateLink(piece) ? t.result.affiliateDisclosure : null].filter(Boolean).join(", ")} onPress={handleOpenMerchant}');
    expect(screen).toContain("{ shop: opensOfferPage(piece) ? null : piece.merchantName, short: t.result.viewShort }, pillWidth,");
    expect(pill).toContain('pointerEvents={pillShown ? "auto" : "none"}');
    expect(pill).toContain("accessibilityElementsHidden={!pillShown}");
    expect(screen).toContain('const buyLabel = opensOfferPage(piece) ? t.result.viewOffer : t.result.viewAt(piece.merchantName ?? "");');
    // Le bouton principal commun en taille compacte (R9 : jamais une gélule dessinée à la main), dans une zone de 44
    // points, à 16 du bord.
    expect(styleOf(screen, "pill")).toBe("");
    expect(styleOf(screen, "pillZone")).toContain("minHeight: 44");
    expect(styleOf(screen, "pillZone")).toContain("marginRight: space.sm");
  });

  it("sur le fil de l'affichage ; « Réduire les animations » : un fondu seul, sans montée ; décidée au passage du seuil", () => {
    expect(screen).toContain('useNativeDriver: Platform.OS !== "web",');
    expect(screen).toContain("duration: reduceMotion ? REDUCED_FADE_MS : duration.quick,");
    expect(screen).toContain("reduceMotion ? null : { transform: [{ translateY: pillProgress.interpolate({ inputRange: [0, 1], outputRange: [6, 0] }) }] }");
    expect(screen).toContain("if (next === pillShownRef.current) return;");
    // Chaque position lue de la page (défilement, fin d'un geste, page remise en haut) passe par l'écran.
    expect(hook).toContain("positionListener.current?.(viewport.current.scrollY, covered.current);");
    expect(screen).toContain("const heroReveal = useHeroReveal(scrollRef, updatePill);");
  });

  it("le titre s'efface quand elle paraît (et n'est plus lu) ; le filet sous la barre quand la page passe dessous (R32)", () => {
    expect(screen).toContain("const titleFade = pillProgress.interpolate({ inputRange: [0, 1], outputRange: [1, 0] });");
    expect(screen).toContain("accessibilityElementsHidden={Boolean(pill) && pillShown}");
    // Retours du fondateur sur le build 11 (points 19 et 20) : la pastille paraît à droite, à la place de « Fermer », qui
    // s'efface avec le titre (et n'est plus lu ni touché).
    expect(screen).toContain("{pill ?? null}");
    expect(screen).toContain('pointerEvents={pill && pillShown ? "none" : "auto"}');
    expect(screen).toContain("style={pill ? { opacity: titleFade } : null}");
    // Simulateur du fondateur sur 1e300bf (point B) : la pastille n'est jamais tranchée ; plus haute que la barre, la barre la suit.
    // 26 décembre 2026 : sa place dès le chargement (et dans l'attente), pour que la page ne bouge pas quand les résultats arrivent.
    expect(screen).toContain("style={[styles.nav, pill && heroReveal.scrolled ? styles.navEdgeShown : null, pill && pillHeight > NAV_MIN_HEIGHT ? { minHeight: pillHeight } : null]}>");
    expect(styleOf(screen, "nav")).toContain("borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.porcelaine");
    expect(styleOf(screen, "navEdgeShown")).toContain("borderBottomColor: color.filet");
  });
});

describe("analyse « expérience » n° 10 et n° 23 : « Garder » et les pastilles prennent un peu de vie (R13, R17)", () => {
  const pop = read("src/components/pop.tsx");

  it("le petit ressort commun, sur le fil de l'affichage ; rien sous « Réduire les animations » ; aucune vibration de plus", () => {
    expect(pop).toContain("Animated.spring(scale, { toValue: 1, ...spring.pop, useNativeDriver: Platform.OS !== \"web\" })");
    expect(pop).toMatch(/if \(!turnedOn \|\| reduceMotion\) \{\s+scale\.setValue\(1\);\s+return;\s+\}/);
    expect(pop).not.toMatch(/Haptics|expo-haptics/);
  });

  it("le signet de « Garder » quand la pièce est gardée (une autre grande carte repart sans ressort) ; la pastille d'un onglet qui paraît", () => {
    // Elle est d'abord remplie de bronze, comme par de l'eau (components/living-icons.tsx) ; elle bat ensuite.
    expect(screen).toMatch(/<Pop key=\{`\$\{piece\.id\} \$\{shelved\.has\(piece\.id\)\}`\} active=\{kept\.has\(piece\.id\)\} delay=\{keepFill\.fill\}>\s+<KeepIcon kept=\{kept\.has\(piece\.id\)\} size=\{ACTION_ROW_ICON_SIZE\} tint=\{tint\} strokeWidth=\{1\.5\} \/>/);
    // La pastille ronde, et le compteur de Messages (croquis 53) : le même petit ressort quand ils paraissent.
    expect(read("src/components/tab-bar.tsx")).toMatch(/\) : badge \? \(\s*<Pop active atMount from=\{0\.4\} style=\{\[styles\.badge, badgeStyle\]\}>\s*<NoticeFill alone \/>\s*<\/Pop>\s*\) : null\}/);
    expect(read("src/components/tab-bar.tsx")).toContain("<Pop active atMount from={0.4} style={styles.count}>");
    // Le cœur du bouton « J'aime » d'une publication (le cœur du double toucher avait déjà le sien).
    // 1er janvier 2027 (essai du build 16) : il se remplit de bronze d'abord, comme le signet ; il bat ensuite.
    expect(read("src/components/post-card.tsx")).toMatch(/<Pop key=\{post\.id\} active=\{reacted\} delay=\{keepFill\.fill\}>\s+<LikeIcon liked=\{reacted\} size=\{HEART_ICON\} tint=\{color\.encre\}/);
  });
});
