import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { setActiveLocale } from "../src/i18n";
import { ACTION_CELL_PADDING, ACTION_ICON_SIZE, ACTION_LABEL_SIZE, SYSTEM_FONT_MARGIN, actionLabelsMaxScale, actionsInTwoRows, estimatedTextWidth, pairStacked, placeholderFor, textWords } from "../src/lib/text-fit";
import { textWidthEm } from "../src/lib/letter-widths";
import { font } from "../src/theme/tokens";
import { rowHasMarksAt } from "../src/lib/result-sections";
import { recentDayLabel, recentDayShort } from "../src/lib/recent-searches";
import { marksPullUp } from "../src/lib/price-row";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";

// Lot « finitions de l'œil » (retours3/lots/lot-12-finitions.md) : ce qu'un
// regard exigeant voyait encore sur les vrais écrans.
const read = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");

// Retours du build 4 (lot « photos sans bandes ») : les « bords prolongés » de ce lot sont retirés (traînées floues
// et fines lignes des captures 02, 12, 14 et 15) ; leurs règles sont remplacées par celles de tests/piece-image.test.ts
// (« photos sans bandes »). Ici, le garde-fou : ils ne reviennent pas.
describe("1 · plus de bords prolongés (retirés au build 4)", () => {
  const tile = read("src/components/piece-tile.tsx");
  const rules = read("src/lib/piece-image.ts");

  it("refusé : une copie étirée ou floue de la photo autour d'elle ; permis : la photo seule, et un fond uni", () => {
    expect(rules).not.toMatch(/export function edgeBands|EDGE_STRIP|EDGE_BLUR|EDGE_INSET/);
    expect(tile).not.toMatch(/edgeBands|bands\.map|blurRadius|contentFit="fill"|scaleX|scaleY/);
    expect(tile).not.toContain('from "expo-image"');
    expect(tile.match(/<SpotImage/g)).toHaveLength(1);
    expect(tile).toContain("{ backgroundColor: background }");
  });
});

describe("3 · le haut du Résultat : une seule ligne grise sous les pastilles", () => {
  const bar = read("src/components/result-sort-bar.tsx");
  const screen = read("src/app/(app)/spot/result.tsx");
  const verdict = read("src/components/verdict-line.tsx");

  it("verdict présent : lui seul à l'œil, le résumé des prix reste lu par VoiceOver (nom de la pastille du tri)", () => {
    // Retours du build 4 : la ligne grise est son propre élément (ResultInfoLine), sous la rangée de pastilles collée.
    // Build 8 (l'attente qui se remplit) : avant, quand les boutiques sont attendues, « Recherche dans d'autres boutiques… » ;
    // puis le verdict seul, sinon le résumé, comme avant.
    const info = bar.slice(bar.indexOf("verdict ? ("), bar.indexOf("</View>\n  );\n}", bar.indexOf("verdict ? (")));
    expect(info).toMatch(/^verdict \? \(\s*verdict\s*\) : \(\s*<Text style=\{styles\.summary\}/);
    expect(bar).toMatch(/\{content === "awaited" \? \(\s*<Text style=\{styles\.summary\} testID="shops-awaited">\s*\{t\.result\.shopsPending\}\s*<\/Text>\s*\) : verdict \? \(/);
    expect(bar).toContain("<SortMenuButton view={view} onChange={onChange} hiddenSummary={verdict ? summary : null} />");
    // Build 11, troisième vague (croquis 17) : le même nom pour la pastille du site et le menu d'iOS de l'iPhone.
    expect(bar).toContain("const label = hiddenSummary ? `${t.result.sortMenuLabel(current.label)}. ${hiddenSummary}` : t.result.sortMenuLabel(current.label);");
    expect(bar).toContain("accessibilityLabel={label}");
    expect(bar).toContain("label={label}");
  });

  it("refusé : la phrase du verdict ET le résumé rendus ensemble ; une seule phrase du verdict dans l'écran", () => {
    // Le résumé n'est rendu que dans la branche « pas de verdict ».
    expect(bar.match(/testID="price-summary"/g)).toHaveLength(1);
    expect(bar.indexOf('testID="price-summary"')).toBeGreaterThan(bar.indexOf(") : ("));
    expect(screen.match(/<VerdictLine /g)).toHaveLength(1);
    expect(screen).toContain("const verdictNode = verdictLineShown(result.verdict) ? <VerdictLine verdict={result.verdict} /> : null;");
    expect(screen).toContain("<ResultInfoLine summary={summaryText} verdict={verdictNode} shopsAwaited={shopsAwaited} />");
  });

  // Croquis 47 « Une seule explication » (validé par le fondateur le 16 décembre 2026) : la phrase n'a plus de « ⓘ » ;
  // celui de « À propos » est lié à son mot par une espace insécable (jamais seul sur une ligne).
  it("le « ⓘ » de « À propos » est lié à son mot par une espace insécable ; les mots du verdict ne changent pas", () => {
    expect(read("src/components/about-results.tsx")).toContain('{t.result.about.link}\n          {"\\u00A0"}ⓘ');
    expect(verdict).toContain("<Text style={styles.sentence}>{sentence}</Text>");
    expect(verdict).toContain("return Boolean(verdict && verdictSentence(verdict, t.result.verdict, getActiveLocale()));");
  });

  it("deux lignes de 36 points (la même place qu'avant, rien ne bouge dessous) ; les mentions ne réservent plus leur marge vide", () => {
    expect(verdict).toContain('box: { minHeight: 36, justifyContent: "center" }');
    // Croquis 47 : la phrase n'est plus touchable ; « À propos ⓘ » garde 44 points sous le doigt.
    expect(verdict).not.toContain("hitSlop");
    expect(read("src/components/about-results.tsx")).toContain("link: { minHeight: size.touchTarget, minWidth: size.touchTarget,");
    // Point 57 (recette du build 12, lot 3) : `alignContent: "center"` centre vraiment « Le moins cher » seul dans sa zone.
    expect(screen).toContain('marks: { flexDirection: "row", flexWrap: "wrap", columnGap: space.sm, alignItems: "center", alignContent: "center", alignSelf: "flex-start", minHeight: 32, marginVertical: -8 }');
    // Refusé : la rangée vide des mentions qui tirerait le bouton sur le prix.
    // Retours du build 5 : le stock lu sur la page et « Prix lu sur le site » sont aussi des mentions de la rangée.
    // Build 8 (temps 3) : seule exception, la rangée réservée pendant l'attente des boutiques (marksKept), là où
    // « Le moins cher » peut arriver ; elle garde sa zone de 32 points (18 de plus sous le prix), jamais une marge qui tire.
    expect(screen).toContain('{marksKept || cheapestBadge || piece.offerMark || shownStock(piece) !== null || shownPrice(piece)?.read ? (\n              <View');
  });
});

// Retours du build 5 (capture 11, « ça fait cheap ») : le lien a quitté la ligne du prix (rangée de « Votre pièce », en
// haut) ; la ligne du prix ne porte plus que le prix, en grand, et la boutique. Ce que le correctif protégeait reste vrai :
// le lien garde sa boîte de 44 points, les mentions ne descendent jamais, et rien ne se mesure après coup.
describe("3 · le prix en grand, le lien des corrections hors de la ligne du prix, les mentions à leur place", () => {
  const screen = read("src/app/(app)/spot/result.tsx");
  const link = read("src/components/spot-corrections.tsx");
  const style = (source: string, name: string) => source.match(new RegExp(`\\n  ${name}: \\{([^}]*)\\}`))?.[1] ?? "";

  it("refusé : le lien dans la ligne du prix, une marge négative, un zIndex ; permis : une boîte de 44 points dans la rangée du haut", () => {
    const block = screen.slice(screen.indexOf("<Text style={styles.rankLabel}"), screen.indexOf("<ForeignShopNote piece={piece} />"));
    expect(block).not.toContain("CorrectionsLink");
    expect(screen).not.toContain("<CorrectionsLink inline");
    expect(link).not.toContain("CORRECTIONS_LINK_OVERFLOW_UP");
    expect(style(link, "link")).toContain("minHeight: 44");
    expect(style(link, "link")).not.toMatch(/margin\w*: -/);
    expect(style(link, "linkTrailing")).not.toMatch(/margin\w*: -/);
    expect(screen).not.toContain('pointerEvents="box-none"');
    // Le seul zIndex de l'écran : l'enveloppe de la grande image pendant un zoom (croquis 29 : « Votre pièce » posée sur
    // elle), jamais pour le lien.
    expect(screen.match(/zIndex: /g)).toEqual(["zIndex: "]);
    expect(style(screen, "heroLifted")).toContain("zIndex: 10");
  });

  it("le prix en grand, à l'encre, la boutique à sa suite dans le même texte ; refusé : le prix en petit gris ; sans prix, toute la ligne en gris", () => {
    expect(style(screen, "price")).toContain("fontSize: font.title");
    expect(style(screen, "price")).toContain("color: color.encre");
    expect(style(screen, "price")).not.toContain("font.caption");
    expect(style(screen, "priceShop")).toContain("color: color.acier");
    expect(style(screen, "noPrice")).toContain("fontSize: font.secondary");
    expect(style(screen, "noPrice")).toContain("color: color.acier");
    // Retours du build 5 : le prix de Google ou celui lu sur le site (cardPriceText), à la même place, en grand.
    expect(screen).toContain("const heroPrice = cardPriceText(piece);");
    expect(screen).toMatch(/<Text style=\{styles\.price\}[^>]*>\s*\{heroPrice\}\s*\{piece\.merchantName \? <Text style=\{styles\.priceShop\}>/);
    // Le « · » reste avec la boutique (espace insécable après lui) : jamais seul au bout de la ligne du prix.
    expect(screen).toContain("{` ·\\u00a0${piece.merchantName}`}");
    // Refusé : l'espace ordinaire après le « · », où la ligne pouvait se couper.
    expect(screen).not.toContain("{` · ${piece.merchantName}`}");
    // Jamais coupé : aucune limite de lignes sur le prix.
    const priceLine = screen.slice(screen.indexOf("<Text style={styles.price}"), screen.indexOf("<ForeignShopNote piece={piece} />"));
    expect(priceLine).not.toContain("numberOfLines");
  });

  it("« Le moins cher » sur la rangée des mentions : pas de ligne de plus sous le prix", () => {
    const card = screen.slice(screen.indexOf("<Text style={styles.price}"), screen.indexOf("{piece.merchantUrl ? (\n              <Pressable style={styles.primary}"));
    expect(card.indexOf("<CheapestBadge inline />")).toBeGreaterThan(card.indexOf("<View style={[styles.marks"));
    expect(card.match(/<CheapestBadge/g)).toHaveLength(1);
  });

  it("refusé : les mentions descendues ou mesurées après coup ; permis : elles remontent du vide libre au-dessus de leur texte", () => {
    expect(screen).not.toContain("marksUnderLink");
    expect(screen).not.toContain("setMarksRight");
    expect(read("src/lib/text-fit.ts")).not.toContain("marksUnderLink");
    // Build 8 (temps 3) : boutiques attendues, la rangée réservée prend déjà le décalage de « Le moins cher » (marksKept).
    expect(screen).toContain("<View style={[styles.marks, { marginTop: -marksPullUp(fontScale, cheapestBadge || marksKept) }, marksKept ? { minHeight: reservedMarksHeight(fontScale) } : null]}>");
    expect(style(screen, "marks")).toContain("marginVertical: -8");
    expect(marksPullUp(1, false)).toBe(8);
    // Point 45 (retours du build 12 dans le simulateur, 17 décembre 2026) : avec « Le moins cher », 4 points de vide
    // gardés sous la boutique (2 points de remontée au texte normal, au lieu de 6).
    expect(marksPullUp(1, true)).toBe(2);
    expect(screen).not.toContain("marksWithBadge");
    // Croquis 47 : sur le Résultat, les mentions sont écrites (plus touchables) ; la mention de boutique garde sa zone de
    // 44 points là où elle ouvre encore sa feuille (page look, pièce d'une vidéo).
    expect(read("src/components/stock-note.tsx")).not.toContain("hitSlop");
    expect(read("src/components/offer-mark.tsx")).toContain("hitSlop={{ top: 6, bottom: 6, left: 8, right: 8 }}");
  });
});

describe("5 · le prix n'est jamais coupé ; 4 · le rythme d'« Autres propositions »", () => {
  const card = read("src/components/proposal-card.tsx");
  const style = (name: string) => card.match(new RegExp(`\\n  ${name}: \\{([^}]*)\\}`))?.[1] ?? "";

  it("refusé : un seul texte « boutique · prix » tronqué ; permis : la boutique rétrécit (une ligne), le prix ne rétrécit pas", () => {
    expect(card).not.toContain('{[piece.merchantName, price].filter(Boolean).join(" · ")}');
    // Retours du build 5 : un prix « à partir de » passe sous la boutique (stacked), jamais coupé ; sinon la même ligne.
    // Point 41 (retours du build 12, 17 décembre 2026) : jamais plus large que la carte (sa largeur calculée).
    // Point 76 (recette du lot 8) : aussi sous la boutique aux tailles d'accessibilité quand les deux ne tiennent plus.
    expect(card).toContain("<ShopAndPrice shop={piece.merchantName} price={price} stacked={stacked} maxWidth={cardWidth} />");
    expect(card).toMatch(/<Text style=\{\[styles\.cardMeta, styles\.cardShop\]\} numberOfLines=\{1\}>/);
    expect(style("cardShop")).toContain("flexShrink: 1");
    expect(style("cardPrice")).toContain("flexShrink: 0");
    expect(style("cardMetaRow")).toContain('flexDirection: "row"');
  });

  it("« Voir chez … › » sur une ligne : le libellé souligné raccourci, le chevron hors du texte raccourci et du soulignement", () => {
    const link = card.slice(card.indexOf("<View style={styles.shopLinkLine}>"), card.indexOf("</Pressable>", card.indexOf("<View style={styles.shopLinkLine}>")));
    // Plus grande taille du texte (retours du build 11, point 69) : le libellé et sa flèche au même plafond (linkCap).
    expect(link).toContain("<Text style={[styles.shopLinkLabel, linkType]} numberOfLines={1} allowFontScaling={false}>");
    expect(link).toMatch(/<\/Text>\s*<Text style=\{\[styles\.shopLinkChevron, linkType\]\} allowFontScaling=\{false\}>\s*\{"\\u00a0›"\}\s*<\/Text>/);
    expect(card).not.toContain("<Text numberOfLines={2}>");
    expect(style("shopLinkLabel")).toContain("flexShrink: 1");
    expect(style("shopLinkChevron")).toContain("flexShrink: 0");
    expect(style("shopLinkChevron")).not.toContain("lienSouligne");
  });

  it("« Le moins cher » posé sur la photo (les lignes de la carte ne bougent plus), bornée à la tuile ; ailleurs, la pastille d'avant", () => {
    expect(card).toContain("{cheapest ? <CheapestBadge onTile /> : null}");
    // Refusé (correctif) : une pastille absolue sans bord droit, qui débordait de la tuile au grand texte.
    expect(style("badgeOnTile")).not.toContain('position: "absolute"');
    // Permis : une zone posée à 8 points des deux bords, la pastille à sa largeur de contenu dedans.
    expect(style("badgeOnTileZone")).toContain('position: "absolute", top: space.sm, left: space.sm, right: space.sm, alignItems: "flex-start"');
    expect(style("badgeOnTile")).toContain('maxWidth: "100%"');
    expect(card).toContain('<View style={styles.badgeOnTileZone} pointerEvents="none">');
    // Retours du build 5 : la ligne triée par prix a disparu ; la seule pastille d'une carte est celle posée sur la photo.
    expect(card).not.toContain("{cheapest ? <CheapestBadge /> : null}");
    expect(card.match(/<CheapestBadge /g)).toHaveLength(1);
  });

  // Retours du build 11, point 68 (capture au texte ×1,8 : « Le moins c… ») : une pastille posée sur une photo ne se
  // coupe jamais. Son texte grandit jusqu'à 1,4 fois (R20 : la tuile ne grandit pas avec lui) et passe à la ligne,
  // dans la tuile, s'il ne tient pas ; de même pour ses sœurs (« Récemment spottées », l'envie fantôme).
  it("« Le moins cher » et les pastilles sœurs ne se coupent plus : plafond de 1,4 et retour à la ligne dans la tuile", () => {
    const badge = card.slice(card.indexOf("export function CheapestBadge("), card.indexOf("/** Même lien et même libellé que le bouton de la grande carte"));
    expect(badge).not.toContain("numberOfLines");
    expect(card).toContain("const TILE_BADGE_MAX_SCALE = 1.4;");
    expect(badge).toContain("<Text style={styles.badgeLabel} maxFontSizeMultiplier={TILE_BADGE_MAX_SCALE}>");
    // La grande carte : sa rangée grandit avec le texte, la pastille suit le réglage sans plafond.
    expect(badge).toContain("<Text style={styles.badgeLabel}>{t.result.cheapestBadge}</Text>");
    const recent = read("src/components/recent-searches.tsx");
    const tileBadge = recent.slice(recent.indexOf("function TileBadge("), recent.indexOf("/** Recherche dans l'historique"));
    expect(tileBadge).not.toContain("numberOfLines");
    expect(tileBadge).toContain("maxFontSizeMultiplier={TILE_BADGE_MAX_SCALE}");
    expect(recent).toContain("const TILE_BADGE_MAX_SCALE = 1.4;");
    expect(recent).toContain('maxWidth: "80%",');
    // Nouveau look (version 6) : plus de pastille sur l'envie fantôme ; « −20 % » est un mot à côté du trait du prix, avec le
    // même plafond et sans limite de lignes. Il a toute la place : 136 moins le trait (34 %) et l'écart de 8.
    const ghost = read("src/components/wish-ghost-card.tsx");
    expect(ghost).not.toMatch(/numberOfLines|styles\.badge/);
    expect(ghost).toMatch(/<Text style=\{styles\.drop\} maxFontSizeMultiplier=\{DROP_MAX_SCALE\}>\s+\{t\.retrouverPieces\.tileDrop\(GHOST_DROP_PERCENT\)\}/);
    expect(ghost).toContain("const DROP_MAX_SCALE = 1.4;");
    expect(ghost).toContain('linePrice: { width: "34%" },');
    expect(estimatedTextWidth(fr.retrouverPieces.tileDrop(20), font.caption, 1.4)).toBeLessThanOrEqual(136 * 0.66 - 8);
  });

  it("rythme : mention remontée vers le prix, lien vers la mention ; rangée des mentions absente quand il n'y a rien à dire (ni chez la voisine)", () => {
    expect(style("marks")).toContain("marginTop: -5, marginBottom: -8");
    expect(style("shopLinkTight")).toContain("marginTop: -6");
    // Plus grande taille du texte (point 69) : les marges négatives réduites seulement quand le texte agrandi remplit les zones.
    expect(card).toContain("{marksRow ? (\n        <View style={[styles.marks, marksPull(fontScale)]}>");
    expect(card).toContain("const marksRow = hasMarks(piece) || rowHasMarks === true;");
    // Correctif : la marge négative du lien seulement sans rangée de mentions au-dessus.
    expect(card).toContain("<ShopLink piece={piece} placement={placement} tight={!marksRow} width={cardWidth} />");
    expect(card).toContain("tight ? [styles.shopLinkTight, linkPull(fontScale)] : null");
    // Zones touchables gardées.
    expect(style("shopLink")).toContain("minHeight: size.touchTarget");
  });

  it("refusé (correctif) : « Voir chez … » qui recouvre le texte de « En stock » ; permis : les marges négatives restent dans le vide sous ce texte", () => {
    // Mentions de 32 points, texte de 12 centré : environ 8 points vides sous le texte.
    const noteHeight = 32;
    const labelLine = 12 * 1.25;
    const emptyBelow = (noteHeight - labelLine) / 2;
    const marksBottom = Number(style("marks").match(/marginBottom: (-?\d+)/)?.[1]);
    const linkTop = card.includes("tight={!marksRow}") ? 0 : Number(style("shopLinkTight").match(/marginTop: (-?\d+)/)?.[1]);
    expect(-(marksBottom + linkTop)).toBeLessThanOrEqual(emptyBelow);
    expect(read("src/components/stock-note.tsx")).toContain('minHeight: 32 }');
    // L'ancien cumul (-8 puis -6) aurait mordu sur le texte.
    expect(8 + 6).toBeGreaterThan(emptyBelow);
  });

  it("deux cartes d'une rangée : la rangée des mentions réservée dans les deux dès que l'une en a (cartes alignées)", () => {
    const none = {};
    const stock = { inStock: true };
    // Permis : la voisine en a une, la rangée est réservée chez les deux (0 et 1) ; refusé : une rangée sans aucune mention.
    expect(rowHasMarksAt([stock, none, none, none], 1)).toBe(true);
    expect(rowHasMarksAt([stock, none, none, none], 0)).toBe(true);
    expect(rowHasMarksAt([stock, none, none, none], 2)).toBe(false);
    expect(rowHasMarksAt([stock, none, none, none], 3)).toBe(false);
    // Carte seule en fin de grille.
    expect(rowHasMarksAt([none, none, none], 2)).toBe(false);
    expect(rowHasMarksAt([none, none, { inStock: false }], 2)).toBe(true);
    expect(style("marks")).toContain("minHeight: 32");
    for (const path of ["src/app/(app)/spot/result.tsx", "src/components/result-complement.tsx", "src/components/no-price-section.tsx"]) {
      expect(read(path), path).toContain("rowHasMarks={rowHasMarksAt(list.map((entry) => entry.piece), i)}");
    }
  });
});

describe("6 · petites largeurs et grand texte (lib/text-fit.ts)", () => {
  const actions = [fr.result.keep, fr.result.markAsBought, fr.result.share, fr.result.moreShort];
  const actionsEn = [en.result.keep, en.result.markAsBought, en.result.share, en.result.moreShort];

  it("estimation large : « Je l'ai achetée » en 12 points au moins aussi large que mesuré sur le site (83 points)", () => {
    expect(estimatedTextWidth("Je l'ai achetée", 12, 1)).toBeGreaterThanOrEqual(83);
    expect(estimatedTextWidth("Je l'ai achetée", 12, 1.3)).toBeCloseTo(estimatedTextWidth("Je l'ai achetée", 12, 1) * 1.3, 6);
    // Un texte plus petit que la normale n'est jamais compté plus étroit.
    expect(estimatedTextWidth("abc", 12, 0.8)).toBe(estimatedTextWidth("abc", 12, 1));
  });

  // Nouveau look (version 6) : libellés de 13, pictogrammes de 24 ; « Je l'ai achetée » passe à la ligne entre ses mots dans
  // sa case. Deux rangées seulement quand un MOT ne tient plus entier.
  it("rangée d'actions : une rangée de quatre à 320 et à 390 pt, et à 390 pt texte × 1,3 ; deux rangées de deux à 320 pt texte × 1,3, et à 390 pt texte × 1,8", () => {
    expect([ACTION_LABEL_SIZE, ACTION_ICON_SIZE]).toEqual([13, 24]);
    expect(actionsInTwoRows(390, 1, actions)).toBe(false);
    expect(actionsInTwoRows(320, 1, actions)).toBe(false);
    expect(actionsInTwoRows(390, 1.3, actions)).toBe(false);
    expect(actionsInTwoRows(320, 1.3, actions)).toBe(true);
    expect(actionsInTwoRows(390, 1.786, actions)).toBe(true);
    // Anglais : « I bought it » tient à 390 comme à 375.
    expect(actionsInTwoRows(390, 1, actionsEn)).toBe(false);
    expect(actionsInTwoRows(375, 1, actionsEn)).toBe(false);
    // Jamais un mot coupé, à toutes les tailles : sur une rangée, chaque mot tient dans le quart de la largeur, moins 4 de
    // marge de chaque côté ; sur deux, dans la moitié, sous le plafond commun des libellés (components/action-row.tsx).
    expect(ACTION_CELL_PADDING).toBe(4);
    for (const labels of [actions, actionsEn]) {
      for (const width of [320, 375, 390, 393, 440]) {
        for (const scale of [1, 1.118, 1.235, 1.353, 1.786, 2.143, 2.643, 3.143, 3.571]) {
          const two = actionsInTwoRows(width, scale, labels);
          const cell = (width - 32) / (two ? 2 : 4) - 2 * ACTION_CELL_PADDING;
          const shown = Math.min(scale, actionLabelsMaxScale(width, labels, 4, two));
          for (const word of labels.flatMap((label) => textWords(label))) {
            expect(textWidthEm(word) * SYSTEM_FONT_MARGIN * ACTION_LABEL_SIZE * shown, `${word} · ${width} × ${scale}`).toBeLessThanOrEqual(cell);
          }
        }
      }
    }
    const row = read("src/components/action-row.tsx");
    expect(row).toContain("const twoPerRow = cells > 1 && actionsInTwoRows(width, fontScale, labels, cells);");
    expect(row).toContain("const labelCap = actionLabelsMaxScale(width, labels, cells, twoPerRow);");
    // Le site large (480 au plus) : une rangée.
    expect(actionsInTwoRows(1280, 1, actions)).toBe(false);
  });

  it("croquis 39 « Garder · Envoyer · Plus » : trois libellés courts, une rangée à 390 pt au texte doublé et à 320 pt jusqu'à × 1,6 ; « Partager le look » et « Je l'ai achetée » sont dans « Plus »", () => {
    const screen = read("src/app/(app)/spot/result.tsx");
    expect(screen).toContain("const actionLabels = [t.result.keep, t.sendSheet.title, t.result.moreShort];");
    expect(screen).not.toMatch(/const actionLabels = [^\n]*(t\.look\.share|t\.result\.markAsBought)/);
    const three = [fr.result.keep, fr.sendSheet.title, fr.result.moreShort];
    const threeEn = [en.result.keep, en.sendSheet.title, en.result.moreShort];
    // Nouveau look (version 6) : libellés de 13 au lieu de 12, avec 4 de marge dans la case.
    for (const [width, scale] of [[320, 1], [320, 1.353], [320, 1.6], [390, 1], [390, 1.3], [390, 2]] as const) {
      expect(actionsInTwoRows(width, scale, three, 3), `${width} × ${scale}`).toBe(false);
      expect(actionsInTwoRows(width, scale, threeEn, 3), `${width} × ${scale} (EN)`).toBe(false);
    }
    // Au-delà, « Envoyer » ne tiendrait plus entier : deux cases par rangée.
    expect(actionsInTwoRows(320, 2, three, 3)).toBe(true);
  });

  it("fiche d'une envie : côte à côte à 390 pt ; l'un sous l'autre à 320 pt et à 390 pt texte × 1,3 ; un seul bouton, jamais « empilé »", () => {
    const pair = [fr.result.markAsBought, fr.wishAlerts.bellOff];
    expect(pairStacked(390, 1, pair)).toBe(false);
    expect(pairStacked(320, 1, pair)).toBe(true);
    expect(pairStacked(390, 1.3, pair)).toBe(true);
    expect(pairStacked(320, 1, [fr.result.markAsBought])).toBe(false);
  });

  it("textes d'attente : le long s'il tient dans le champ mesuré, sinon le court ; largeur inconnue : le court si le texte est agrandi", () => {
    expect(placeholderFor(fr.player.linkLabel, fr.player.linkPlaceholderShort, 210, 16, 1)).toBe(fr.player.linkLabel);
    expect(placeholderFor(fr.player.linkLabel, fr.player.linkPlaceholderShort, 140, 16, 1)).toBe(fr.player.linkPlaceholderShort);
    expect(placeholderFor(fr.player.linkLabel, fr.player.linkPlaceholderShort, 210, 16, 1.3)).toBe(fr.player.linkPlaceholderShort);
    expect(placeholderFor(fr.player.linkLabel, fr.player.linkPlaceholderShort, 0, 16, 1)).toBe(fr.player.linkLabel);
    expect(placeholderFor(fr.player.linkLabel, fr.player.linkPlaceholderShort, 0, 16, 1.3)).toBe(fr.player.linkPlaceholderShort);
    // Recette du build 12 : mesurée à l'écran, la largeur réelle du texte long décide (2 points d'air), même quand
    // l'estimation se tromperait (texte agrandi que l'appareil ne dit pas, police plus large).
    expect(placeholderFor(fr.player.linkLabel, fr.player.linkPlaceholderShort, 210, 16, 1, 246)).toBe(fr.player.linkPlaceholderShort);
    expect(placeholderFor(fr.player.linkLabel, fr.player.linkPlaceholderShort, 210, 16, 1.3, 180)).toBe(fr.player.linkLabel);
    expect(placeholderFor(fr.player.linkLabel, fr.player.linkPlaceholderShort, 210, 16, 1, 209)).toBe(fr.player.linkPlaceholderShort);
    expect(placeholderFor(fr.player.linkLabel, fr.player.linkPlaceholderShort, 210, 16, 1, null)).toBe(fr.player.linkLabel);
    // Les textes courts tiennent là où les longs étaient coupés (captures du rapport des yeux : 320 pt).
    expect(estimatedTextWidth(fr.player.linkPlaceholderShort, 16, 1)).toBeLessThan(140);
    expect(estimatedTextWidth(fr.retrouverPieces.historySearchPlaceholderShort, 15, 1.3)).toBeLessThan(200);
    expect([en.player.linkPlaceholderShort, en.retrouverPieces.historySearchPlaceholderShort]).toEqual(["Video link", "Search"]);
    expect([fr.player.linkPlaceholderShort, fr.retrouverPieces.historySearchPlaceholderShort]).toEqual(["Lien de la vidéo", "Rechercher"]);
  });

  it("les écrans s'en servent : rangée d'actions, fiche d'une envie, trois champs (le nom lu reste le libellé entier)", () => {
    const screen = read("src/app/(app)/spot/result.tsx");
    // Charte d'homogénéité (16 décembre 2026) : le Résultat passe par la rangée commune (components/action-row.tsx),
    // qui fait la même mesure ; contenu calé en haut dans chaque case.
    expect(screen).toContain("<ActionRow labels={actionLabels} style={styles.actions}>");
    expect(screen).not.toContain("fontScale > 1.3");
    expect(read("src/components/action-row.tsx")).toMatch(/\n  inner: \{[^}]*justifyContent: "flex-start"/);
    const envie = read("src/app/(app)/envie.tsx");
    expect(envie).not.toContain("fontScale > 1.3");
    // Charte d'homogénéité (R7, 16 décembre 2026) : la fiche d'une envie a la rangée d'actions du Résultat
    // (components/action-row.tsx), qui passe à deux cases par rangée avec la même mesure.
    expect(envie).toContain("<ActionRow");
    expect(read("src/components/action-row.tsx")).toContain("const twoPerRow = cells > 1 && actionsInTwoRows(width, fontScale, labels, cells);");
    const link = read("src/components/link-entry.tsx");
    expect(link).toContain("accessibilityLabel={label}");
    expect(link).toContain("onLayout={(event) => setInputWidth(event.nativeEvent.layout.width)}");
    const history = read("src/components/recent-searches.tsx");
    // Recette du build 12 : la largeur réelle du texte long, mesurée dans le bloc du champ, décide quand elle est connue.
    expect(history).toContain("const waiting = placeholderFor(t.retrouverPieces.historySearchPlaceholder, t.retrouverPieces.historySearchPlaceholderShort, inputWidth, font.secondary, fontScale, longWidth);");
    expect(history).toContain("placeholder={waiting}");
    expect(history).toContain("<PlaceholderMeasure text={t.retrouverPieces.historySearchPlaceholder} style={styles.searchInput} onWidth={setLongWidth} />");
    expect(history).toContain("accessibilityLabel={t.retrouverPieces.historySearchLabel}");
    const views = read("src/components/spot-launch-views.tsx");
    expect(views).toContain("shortPlaceholder={t.launch.photoLabel}");
    expect(views).toContain("label={t.launch.photoLabel}");
  });

  it("Résultat : une seule rangée de pastilles qui défile ; titre de la barre à la taille de « Fermer », jamais sous lui", () => {
    const bar = read("src/components/result-sort-bar.tsx");
    expect(bar).toContain("<ScrollView horizontal showsHorizontalScrollIndicator={false}");
    const screen = read("src/app/(app)/spot/result.tsx");
    expect(screen).toMatch(/\n  navTitle: \{[^}]*fontSize: font\.body/);
    expect(screen).toMatch(/\n  close: \{[^}]*fontSize: font\.body/);
    // Retours du fondateur sur le build 11 (points 19 et 20) : « Fermer » est passé à droite (« ‹ » à gauche) ; le titre
    // s'en écarte de la même façon et, au grand texte, prend la place libre jusqu'au « ‹ ».
    expect(screen).toContain("{ left: titleLeft, right: titleInset }");
  });
});

describe("7 · l'accueil : la date courte des cases, le maillon du lien", () => {
  // Heure locale de l'appareil, comme l'écran (tests/retrouver-pieces.test.ts).
  const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).toISOString();
  const NOW = new Date(2026, 10, 26, 15);

  it("français : « Lun. 23 nov. » ; « Aujourd'hui » et « Hier » gardés ; « 1er » ; l'année d'une autre année", () => {
    expect(recentDayShort(at(2026, 11, 23), "fr", NOW)).toBe("Lun. 23 nov.");
    expect(recentDayShort(at(2026, 11, 26, 8), "fr", NOW)).toBe("Aujourd'hui");
    expect(recentDayShort(at(2026, 11, 25, 23), "fr", NOW)).toBe("Hier");
    expect(recentDayShort(at(2026, 11, 1), "fr", NOW)).toBe("Dim. 1er nov.");
    expect(recentDayShort(at(2025, 12, 30), "fr", NOW)).toBe("Mar. 30 déc. 2025");
  });

  afterEach(() => setActiveLocale("fr"));

  it("anglais : « Mon, Nov 23 » ; « Today » et « Yesterday » gardés", () => {
    setActiveLocale("en");
    expect(recentDayShort(at(2026, 11, 23), "en", NOW)).toBe("Mon, Nov 23");
    expect(recentDayShort(at(2026, 11, 26, 8), "en", NOW)).toBe("Today");
    expect(recentDayShort(at(2026, 11, 25, 9), "en", NOW)).toBe("Yesterday");
  });

  it("refusé : la date longue écrite sur la case ; permis : lue par VoiceOver ; la boutique raccourcie avant la date", () => {
    const tile = read("src/components/recent-searches.tsx");
    // Point 70 (retours du build 11) : « Aujourd'hui » / « Hier » d'après le jour de l'affichage (useDayStart), qui suit minuit ;
    // point 74 (retours du build 12) : celui de l'horloge commune, qui prévient la case (lib/use-clock.ts).
    expect(tile).toContain('import { useDayStart } from "@/lib/use-clock";');
    expect(tile).toContain("const dayStart = useDayStart();\n  const today = new Date(dayStart);");
    expect(tile).toContain("const day = recentDayShort(entry.createdAt, getActiveLocale(), today);");
    expect(tile).toContain("const spoken = [recentDayLabel(entry.createdAt, getActiveLocale(), today), piece.merchantName]");
    // Croquis 44 (validé par le fondateur le 16 décembre 2026) : le prix et la mention de la case, lus avant le jour.
    expect(tile).toContain("accessibilityLabel={[piece.name, price, state ? recentTileSpoken(state) : null, alertOn ? t.wishAlerts.cellOn : null, spoken].filter(Boolean).join(\", \")}");
    expect(tile).not.toMatch(/<Text style=\{styles\.meta\} numberOfLines=\{1\}>\s*\{meta\}/);
    // La date ne rétrécit pas avant la boutique, mais reste bornée à la case (refusé : elle débordait au grand texte).
    expect(tile).toMatch(/\n  metaDay: \{ flexShrink: 0, maxWidth: "100%" \}/);
    expect(tile).not.toMatch(/\n  metaDay: \{ flexShrink: 0 \}/);
    expect(tile).toMatch(/\n  metaShop: \{ flexShrink: 1 \}/);
    // La date longue reste celle d'avant (tests/retrouver-pieces.test.ts).
    expect(recentDayLabel(at(2026, 11, 23), "fr", NOW)).toBe("lundi 23 novembre");
  });

  it("l'icône du lien : le maillon de la maquette (refusé : l'ancien tracé en « S »)", () => {
    const icons = read("src/components/icons.tsx");
    const link = icons.slice(icons.indexOf("export function LinkIcon("), icons.indexOf("export function CameraIcon("));
    expect(link).toContain('d="M10 14a4 4 0 0 0 5.7 0l2.8-2.8a4 4 0 0 0-5.7-5.7L11.5 6.8M14 10a4 4 0 0 0-5.7 0l-2.8 2.8a4 4 0 0 0 5.7 5.7l1.3-1.3"');
    expect(link).toContain('viewBox="0 0 24 24"');
    expect(icons).not.toContain("M7 11l4-4M6.5 4.5");
  });
});

describe("8 · Réglages : les choix cohérents (maquette 7)", () => {
  const blocks = ["src/components/messages-from-setting.tsx", "src/components/mentions-from-setting.tsx", "src/components/piece-sends-setting.tsx"];
  const values = (source: string) => [...source.matchAll(/\{ value: "(everyone|following|nobody)", label: ([^ }]+) \}/g)].map((m) => [m[1], m[2]] as const);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const labelOf = (catalog: any, path: string) => path.split(".").slice(1).reduce((node: any, key) => node[key], catalog) as string;

  it("même ordre dans chaque bloc « Qui peut… » : du plus ouvert au plus fermé (refusé : « Comptes que je suis » en premier)", () => {
    for (const path of blocks) {
      expect(values(read(path)).map(([value]) => value), path).toEqual(["everyone", "following", "nobody"]);
    }
  });

  it("mêmes mots pour les mêmes choix (« Comptes que je suis »), sans changer le sens : « Mes amis seulement » reste pour « Qui peut m'écrire »", () => {
    for (const catalog of [fr, en]) {
      const seen = new Map<string, Set<string>>();
      for (const path of blocks) {
        for (const [value, key] of values(read(path))) {
          const words = labelOf(catalog, key);
          if (path.includes("messages-from") && value === "nobody") continue;
          seen.set(value, (seen.get(value) ?? new Set()).add(words));
        }
      }
      for (const [value, words] of seen) expect([...words], `${value}`).toHaveLength(1);
    }
    expect(fr.settings.messagesFromNobody).toBe("Mes amis seulement");
    expect(fr.commentThreads.following).toBe("Comptes que je suis");
  });

  // Nouveau look (version 6) : une ligne par réglage, le choix en cours écrit à droite ; toucher la ligne ouvre le menu.
  it("une ligne et son menu à cocher (refusé : les grosses pastilles qui s'empilent, une liste ouverte dans la page) ; 48 points, état coché sur le site", () => {
    for (const path of blocks) {
      expect(read(path), path).toMatch(/<SettingsRow\s+title=\{t\.settings\.whoCan\w+\}\s+detail=\{/);
      expect(read(path), path).toContain("value={options.find((option) => option.value === value)?.label}");
      expect(read(path), path).toMatch(/menu=\{\{ label: ([\w.]+), title: \1, actions: choiceActions\(options, value, \(next\) => void choose\(next\)\) \}\}/);
      expect(read(path), path).not.toMatch(/<SegmentedChoice|<SettingsChoice/);
    }
    const settings = read("src/app/(app)/settings.tsx");
    expect(settings).not.toMatch(/<SegmentedChoice|<SettingsChoice/);
    // Langue et Apparence : la même ligne, le même menu.
    expect(settings).toMatch(/title=\{t\.preferences\.language\} value=\{t\.preferences\.languageNames\[locale\]\} menu=\{/);
    expect(settings).toMatch(/title=\{t\.preferences\.appearance\}\s+value=\{t\.preferences\.themeNames\[themePreference\]\}\s+menu=\{/);
    // Un seul choix coché ; VoiceOver lit le nom du réglage et le choix en cours sur la ligne.
    const rows = read("src/components/settings-rows.tsx");
    expect(rows).toContain("checked: option.value === value,");
    expect(rows).toContain("label={value ? `${menu.label}, ${value}` : menu.label}");
    expect(rows).toContain("row: { minHeight: size.settingsRow,");
    // Le menu : la coche d'iOS sur l'iPhone ; ailleurs, la feuille commune, des boutons radio et leur état coché.
    expect(read("src/components/native-menu.ios.tsx")).toContain("isOn={action.checked}");
    expect(read("src/components/action-menu.tsx")).toContain("checked={action.checked}");
    const sheet = read("src/components/sheet.tsx");
    expect(sheet).toContain('accessibilityRole={accessibilityRole ?? (choice ? "radio" : "button")}');
    expect(sheet).toContain("aria-checked={choice ? checked : undefined}");
    // Les explications restent, dans « En savoir plus » du bloc.
    expect(read("src/components/messages-from-setting.tsx")).toContain("detail={t.settings.messagesFromHint}");
    expect(settings).toContain("more={{ order: [t.settings.whoCanMention, t.settings.whoCanSend, t.settings.whoCanWrite] }}");
  });
});

describe("9 · la famille visuelle", () => {
  it("l'écran « vidéo partagée » : gouttière de 16 points (refusé : 24) ; build 9 : l'analyse d'un lien et son champ sont retirés", () => {
    expect(existsSync(join(__dirname, "../src/components/video-link-analysis.tsx"))).toBe(false);
    const lecteur = read("src/app/(app)/spot/lecteur.tsx");
    expect(lecteur).toMatch(/\n  content: \{ paddingHorizontal: space\.md,/);
    expect(lecteur).not.toMatch(/\n  content: \{ paddingHorizontal: space\.lg,/);
  });

  it("« Voir chez … » : le même bouton sur le Résultat et sur la fiche d'une envie", () => {
    // Charte d'homogénéité (R9, 16 décembre 2026) : les deux sont le bouton principal commun (16 pt demi-gras).
    expect(read("src/app/(app)/spot/result.tsx")).toMatch(/<Button\s+label=\{opensOfferPage\(piece\) \? t\.result\.viewOffer : t\.result\.viewAt\(piece\.merchantName \?\? ""\)\}/);
    expect(read("src/components/merchant-link-button.tsx")).toContain('variant={primary ? "primary" : "secondary"}');
  });

  // Nouveau look (version 6) : le prix en grand au-dessus ; « Dernier prix vu » en gris dessous, et la valeur seulement quand
  // ce n'est pas déjà le prix du dessus.
  it("« Dernier prix vu » : le libellé en gris sous la valeur à l'encre ; la phrase entière quand le prix du dessus est un autre", () => {
    const envie = read("src/app/(app)/envie.tsx");
    expect(envie).toContain('const seen = details.lastPrice ? (dropped || details.lastPrice === t.wishAlerts.lastSeenPrice(kept ?? "") ? t.wishAlerts.lastSeenShort : details.lastPrice) : null;');
    expect(envie).toMatch(/<RollingPrice text=\{price\}[^>]*style=\{styles\.price\}/);
    expect(envie).toMatch(/<Text style=\{styles\.fact\}>[\s\S]*<Text testID="dernier-prix-vu">/);
    expect(envie).toMatch(/\n  price: \{[^\n]*color: color\.encre[ ,]/);
    expect(envie).toMatch(/\n  fact: \{[^\n]*color: color\.acier \}/);
    // Le libellé seul est bien le début de la phrase, en français et en anglais.
    for (const catalog of [fr, en]) expect(catalog.wishAlerts.lastSeenPrice("240 €").startsWith(catalog.wishAlerts.lastSeenShort)).toBe(true);
  });
});
