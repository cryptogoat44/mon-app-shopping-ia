import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  HISTORY_ROW,
  PROFILE_GRID_MAX_WIDTH,
  TWO_COLUMN_GAP,
  fractionCellWidth,
  frameInnerWidth,
  gridCellWidth,
  historyRowTextWidth,
  historyRowWidth,
  rowWidth,
  textButtonMaxWidth,
  twoColumnCellWidth,
} from "../src/lib/cell-width";
import { PIECE_GRID, PIECE_GRID_SMALL, pieceCellWidth, pieceSmallCellWidth, pieceSmallGap } from "../src/lib/piece-grid";
import { space } from "../src/theme/tokens";
import { appSources } from "./charte-sources";

// Retours du build 12 dans le simulateur iPhone (point 41, IMPORTANT, 17 décembre 2026) : dans les cases de « Récemment
// spottées », un nom long était tranché sans « … » et le PRIX disparaissait ; dans la recherche de l'historique, titre et
// date sortaient de l'écran et la flèche « › » disparaissait. Le correctif du build 12 (largeur MESURÉE après coup autour
// du menu d'appui long d'iOS, components/native-menu.ios.tsx) n'avait aucun effet sur l'iPhone. Voulu : une largeur
// certaine, CALCULÉE (largeur de l'écran, colonnes, écarts et marges des jetons), jamais mesurée.

const SRC = join(__dirname, "../src");
const read = (path: string) => readFileSync(join(SRC, path), "utf8");
/** Le corps d'un style (`name: { … }`) dans un fichier. */
const styleOf = (source: string, name: string) => source.match(new RegExp(`\\n  ${name}: \\{([^}]*)\\}`))?.[1] ?? "";

/** Les largeurs d'iPhone (points) : SE de 1re génération, SE et mini, 14/15, 15/16, 16 Pro, Plus, 16 Pro Max ; et le site. */
const WIDTHS = [320, 375, 390, 393, 402, 430, 440, 1280] as const;

describe("les largeurs calculées (lib/cell-width.ts) : au point près, vers le bas", () => {
  it("une case de « Récemment spottées » ou une carte de proposition : la moitié de (écran, 480 au plus, moins 2 × 16) moins 4", () => {
    expect(WIDTHS.map(twoColumnCellWidth)).toEqual([140, 167, 175, 176, 181, 195, 200, 220]);
    expect(TWO_COLUMN_GAP).toBe(8);
  });

  it("la ligne de la recherche dans l'historique et son texte (ligne moins vignette de 52, flèche de 14, deux écarts de 12)", () => {
    expect(WIDTHS.map(historyRowWidth)).toEqual([288, 343, 358, 361, 370, 398, 408, 448]);
    expect(WIDTHS.map(historyRowTextWidth)).toEqual([198, 253, 268, 271, 280, 308, 318, 358]);
    expect(HISTORY_ROW).toEqual({ thumb: 52, gap: 12, chevron: 14 });
  });

  // Ménage avant le build 16 : les cases à 31 % et 32 % (`profileGridCellWidth`) n'existent plus à l'écran depuis la version
  // 6 ; les grilles d'aujourd'hui sont vérifiées juste dessous.
  it("les grilles du profil et des Envies : 640 au plus ; la carte sans colonne : 48 % de (écran, 480 au plus, moins 2 × 16)", () => {
    expect(PROFILE_GRID_MAX_WIDTH).toBe(640);
    // La carte sans colonne (48 %), sur l'écran Résultat.
    expect(WIDTHS.map((width) => fractionCellWidth(width, { fraction: 0.48 }))).toEqual([138, 164, 171, 173, 177, 191, 195, 215]);
  });

  // Nouveau look (version 6) : les grilles de pièces ont les mêmes mesures partout (lib/piece-grid.ts). Les Envies passent
  // à deux colonnes (le nom, le prix et l'état se lisent) ; le profil garde trois colonnes, 6 pt entre elles.
  it("les grilles d'aujourd'hui : deux colonnes à 16 pt (Envies, Enregistrements), trois colonnes à 6 pt (profil, publications enregistrées), sur 640 au plus à marges de 16", () => {
    expect(PIECE_GRID).toEqual({ columns: 2, gap: 16, rowGap: 28, margin: 16 });
    expect(PIECE_GRID_SMALL).toEqual({ columns: 3, gap: 6, rowGap: 6, margin: 16 });
    expect(WIDTHS.map((width) => pieceCellWidth(width, PROFILE_GRID_MAX_WIDTH))).toEqual([136, 163, 171, 172, 177, 191, 196, 296]);
    expect(WIDTHS.map((width) => pieceSmallCellWidth(width, PROFILE_GRID_MAX_WIDTH))).toEqual([92, 110, 115, 116, 119, 128, 132, 198]);
    for (let width = 280; width <= 1400; width += 0.5) {
      const inner = Math.min(width, 640) - 32;
      expect(pieceCellWidth(width, 640), `${width}`).toBeLessThanOrEqual((inner - 16) / 2);
      expect(pieceSmallCellWidth(width, 640), `${width}`).toBeLessThanOrEqual((inner - 12) / 3);
      // Trois cases et leurs deux écarts font exactement la rangée : la troisième ne passe jamais à la ligne.
      const gap = pieceSmallGap(width, 640);
      expect(3 * pieceSmallCellWidth(width, 640) + 2 * gap, `${width}`).toBeCloseTo(inner, 6);
      expect(gap).toBeGreaterThanOrEqual(6);
      expect(gap).toBeLessThan(7.5);
    }
  });

  it("jamais plus large que la vraie case (sinon le texte déborderait à nouveau), jamais un point de moins qu'elle", () => {
    for (let width = 280; width <= 1400; width += 0.5) {
      const inner = Math.min(width, 480) - 32;
      const exact = (inner - 8) / 2;
      expect(twoColumnCellWidth(width), `${width}`).toBeLessThanOrEqual(exact);
      expect(twoColumnCellWidth(width), `${width}`).toBeGreaterThan(exact - 1);
      expect(historyRowTextWidth(width), `${width}`).toBeLessThanOrEqual(inner - 52 - 14 - 24);
      expect(fractionCellWidth(width, { fraction: 0.48 }), `${width}`).toBeLessThanOrEqual(inner * 0.48);
    }
  });

  it("valeurs illisibles : 0, jamais négatif ; les aides générales", () => {
    expect(twoColumnCellWidth(Number.NaN)).toBe(0);
    expect(historyRowTextWidth(0)).toBe(0);
    expect(frameInnerWidth(-5)).toBe(0);
    expect(frameInnerWidth(393)).toBe(361);
    expect(frameInnerWidth(393, { sideMargin: 0, maxWidth: 640 })).toBe(393);
    expect(gridCellWidth(393, { columns: 3, gap: 8 })).toBe(115);
    expect(rowWidth(393, { beside: 44 })).toBe(317);
    // Un bouton dont la largeur suit son texte : une borne haute (marges + 0,7 × taille par lettre, texte agrandi compris).
    expect(textButtonMaxWidth("Suivre", { fontSize: 15, fontScale: 1, padding: 16 })).toBe(95);
    expect(textButtonMaxWidth("Suivre", { fontSize: 15, fontScale: 2, padding: 16 })).toBe(158);
    expect(textButtonMaxWidth("Suivre", { fontSize: 15, fontScale: 0.8, padding: 16 })).toBe(95);
  });
});

describe("les écrans : leurs styles sont ceux d'où les largeurs sont calculées", () => {
  it("Spotter : marges de 16, 480 au plus ; deux cases de 50 % avec 4 pt de chaque côté (l'écart de 8)", () => {
    expect(styleOf(read("app/(app)/(tabs)/index.tsx"), "content")).toContain("paddingHorizontal: space.page, maxWidth: size.contentMaxWidth");
    // La marge des pages (`space.page`) : celle d'où les largeurs sont calculées.
    expect(space.page).toBe(16);
    expect(frameInnerWidth(375)).toBe(375 - 2 * space.page);
    const tiles = read("components/recent-searches.tsx");
    expect(styleOf(tiles, "cell")).toContain('width: "50%"');
    expect(tiles).toContain("const COLUMN_GAP = 4;");
    expect(tiles).toContain("cellLeft: { paddingRight: COLUMN_GAP }");
    expect(tiles).toContain("cellRight: { paddingLeft: COLUMN_GAP }");
  });

  it("la recherche dans l'historique : la liste a ses marges de 16 et 480 au plus ; vignette, écarts et flèche de HISTORY_ROW", () => {
    const mode = read("components/history-search-mode.tsx");
    expect(styleOf(mode, "list")).toContain("paddingHorizontal: space.page, maxWidth: size.contentMaxWidth");
    expect(mode).toContain("row: { minHeight: 68, flexDirection: \"row\", alignItems: \"center\", gap: HISTORY_ROW.gap, paddingVertical: space.sm },");
    expect(mode).toContain("thumb: { width: HISTORY_ROW.thumb, flexShrink: 0 },");
    expect(mode).toContain('<ChevronIcon direction="right" size={HISTORY_ROW.chevron}');
    // Le texte : flex 1, minWidth 0 ET la largeur maximale calculée ; la vignette et la flèche ne rétrécissent jamais.
    expect(mode).toContain("rowText: { flex: 1, minWidth: 0, gap: 2 },");
    expect(mode).toContain("<View style={[styles.rowText, { maxWidth: historyRowTextWidth(windowWidth) }]}>");
    expect(mode).toContain("chevron: { flexShrink: 0 },");
    expect(mode).toContain("<ActionContextMenu actions={actions} width={historyRowWidth(windowWidth)}>");
  });

  it("une case de « Récemment spottées » : la largeur au menu, au nom et à ses rangées ; le nom se coupe (flex 1, minWidth 0), le prix ne rétrécit jamais", () => {
    const tiles = read("components/recent-searches.tsx");
    expect(tiles).toContain("const tileWidth = twoColumnCellWidth(windowWidth);");
    expect(tiles).toContain("<ActionContextMenu actions={actions} width={tileWidth}>");
    expect(tiles).toContain("<View style={[styles.nameRow, { maxWidth: tileWidth }]}>");
    expect(tiles).toContain("<Text style={[styles.name, { maxWidth: tileWidth }]} numberOfLines={1}>");
    expect(tiles).toContain("<View style={[styles.metaRow, { maxWidth: tileWidth }]}>");
    expect(styleOf(tiles, "name")).toContain("flex: 1, minWidth: 0");
    expect(styleOf(tiles, "price")).toContain("flexShrink: 0");
  });

  it("l'écran Résultat (cartes de proposition) : marges de 16, 480 au plus ; la carte a sa largeur, son nom et sa boutique aussi", () => {
    expect(styleOf(read("app/(app)/spot/result.tsx"), "content")).toContain("paddingHorizontal: space.page, paddingBottom: space.xxl, maxWidth: size.contentMaxWidth");
    const card = read("components/proposal-card.tsx");
    expect(card).toContain("const cardWidth = column === undefined ? fractionCellWidth(windowWidth, { fraction: 0.48 }) : twoColumnCellWidth(windowWidth);");
    expect(card).toContain("<ActionContextMenu actions={actions} width={cardWidth}>");
    // Plus grande taille du texte (retours du build 11, point 69) : le nom ne grandit que tant que ses mots tiennent sur la carte.
    // Point 80 d des retours du build 12 : aux tailles d'accessibilité, au plus le plafond du nom de la carte voisine.
    expect(card).toContain("<Text style={[styles.cardName, { maxWidth: cardWidth }]} numberOfLines={2} maxFontSizeMultiplier={cardNameMaxScale(piece.name, cardWidth, fontScale, neighbour?.name)}>");
    expect(styleOf(card, "cardColumn")).toContain('width: "50%"');
    expect(styleOf(card, "card")).toContain('width: "48%"');
    expect(styleOf(card, "cardPrice")).toContain("flexShrink: 0");
  });

  it("Envies : deux colonnes d'une grille de 640 au plus à marges de 16 ; la légende (nom, prix, boutique) a la largeur de la case", () => {
    const wishes = read("components/wishlist-panel.tsx");
    expect(styleOf(wishes, "gridContent")).toContain("paddingHorizontal: space.page, paddingTop: space.sm, paddingBottom: space.xxl, maxWidth: PROFILE_GRID_MAX_WIDTH");
    expect(wishes).toContain("const cellWidth = pieceCellWidth(windowWidth, PROFILE_GRID_MAX_WIDTH);");
    // Vitesse (31 décembre 2026) : la rangée et la case sont mémorisées (WishRow, WishCell) ; l'écran leur donne la même largeur calculée.
    expect(wishes).toMatch(/<ActionContextMenu actions=\{wishActions\(item, [^\n]*, gestures\)\} width=\{width\}>/);
    expect(wishes).toMatch(/<WishRow\s+left=\{left!\}\s+right=\{right\}[^>]*\s+width=\{cellWidth\}\s+fontScale=\{fontScale\}/);
    expect(wishes).toMatch(/<PieceRow\s+width=\{common\.width\}\s+left=\{<WishCell item=\{left\} [^\n]* neighbour=\{right\} [^\n]*\{\.\.\.common\} \/>\}\s+right=\{right \? <WishCell item=\{right\} [^\n]* neighbour=\{left\} [^\n]*\{\.\.\.common\} \/> : undefined\}/);
    expect(wishes).toContain("const layout = pieceCaptionLayout(text, neighbour ? captionOf(neighbour, neighbourDrop) : null, width, fontScale);");
    expect(read("components/piece-grid.tsx")).toContain("<View style={{ width }}>{left}</View>");
    const caption = read("components/piece-caption.tsx");
    expect(caption).toContain("const { width } = layout;");
    expect(caption).toContain("<View style={[styles.caption, { maxWidth: width }]}>");
    // Le prix n'est jamais coupé d'un « … » : il n'a pas de nombre de lignes, et rien d'autre ne le pousse dehors.
    expect(caption).toMatch(/<Text style=\{\[styles\.price, cappedType\([^)]*layout\.priceCap\)\]\} allowFontScaling=\{false\}>/);
  });

  it("Mes achats, Lifestyle : trois colonnes d'une grille de 640 au plus à marges de 16 ; le nom a la largeur de la case", () => {
    const profile = read("app/(app)/(tabs)/profile/index.tsx");
    expect(profile).toMatch(/gridContent: \{\s+paddingHorizontal: space\.page,[^}]*maxWidth: 640,/);
    expect(profile).toMatch(/grid: \{\s+paddingHorizontal: space\.page,[^}]*maxWidth: 640,/);
    expect(profile).toContain("const cellWidth = pieceSmallCellWidth(windowWidth, PROFILE_GRID_MAX_WIDTH);");
    expect(profile).toContain("const cellGap = pieceSmallGap(windowWidth, PROFILE_GRID_MAX_WIDTH);");
    // Mes achats aux tailles d'accessibilité : deux colonnes, le nom se lit.
    expect(profile).toContain("const vaultCellWidth = largeText ? pieceCellWidth(windowWidth, PROFILE_GRID_MAX_WIDTH) : cellWidth;");
    expect(profile).toContain("<View key={item.id} style={{ width: vaultCellWidth }}>");
    expect(profile).toContain("<ActionContextMenu actions={vaultActions(item)} width={vaultCellWidth}>");
    expect(profile).toContain("<View key={post.id} style={{ width: cellWidth }}>");
    expect(profile).toContain("<ActionContextMenu actions={postActions(post)} width={cellWidth}>");
    expect(profile).toContain("<Text style={[styles.pname, { maxWidth: vaultCellWidth }]} numberOfLines={largeText ? 3 : 2} maxFontSizeMultiplier={vaultNameCap}>");
  });

  it("le profil d'un ami et les publications enregistrées : trois colonnes d'une grille de 640 au plus à marges de 16", () => {
    for (const [path, frame, box] of [
      ["app/(app)/profil.tsx", "maxWidth: 640", "<View key={post.id} style={[styles.cellBox, { width: cellWidth }]}>"],
      ["components/saved-posts-grid.tsx", "maxWidth: PROFILE_GRID_MAX_WIDTH", "<View key={post.id} style={{ width: cellWidth }}>"],
    ] as const) {
      const screen = read(path);
      expect(styleOf(screen, "content"), path).toContain(`paddingHorizontal: space.page, paddingBottom: space.xxl, ${frame}`);
      expect(screen, path).toContain("const cellWidth = pieceSmallCellWidth(windowWidth, PROFILE_GRID_MAX_WIDTH);");
      expect(screen, path).toContain("const cellGap = pieceSmallGap(windowWidth, PROFILE_GRID_MAX_WIDTH);");
      expect(screen, path).toContain(box);
      expect(screen, path).toContain("<ActionContextMenu actions={cellActions(post)} width={cellWidth}>");
    }
    const shelf = read("components/friend-shelf-grid.tsx");
    expect(shelf).toContain("const cellWidth = pieceSmallCellWidth(windowWidth, PROFILE_GRID_MAX_WIDTH);");
    expect(shelf).toContain("<View style={{ width: cellWidth }}>");
    expect(shelf).toContain("<ActionContextMenu actions={shelfCellActions(entry, onOpen)} width={cellWidth}>");
  });
});

describe("le menu d'appui long d'iOS : une largeur certaine, jamais mesurée", () => {
  it("chaque <ActionContextMenu> de l'app reçoit sa largeur calculée (`width`) ou prend celle de son contenu (`hug`)", () => {
    const tags: string[] = [];
    for (const source of appSources()) {
      if (source.name === "components/action-menu.tsx") continue;
      for (const match of source.code.matchAll(/<ActionContextMenu\b(?:[^>=]|=(?!>)|=>)*?>/g)) tags.push(`${source.name}: ${match[0]}`);
    }
    expect(tags.length).toBeGreaterThanOrEqual(20);
    for (const tag of tags) expect(tag).toMatch(/\swidth=\{|\shug[\s>]/);
  });

  it("le menu pose la largeur sur la case dès le premier rendu ; refusé : une mesure (onLayout) autour du menu", () => {
    const ios = read("components/native-menu.ios.tsx");
    const contextMenu = ios.slice(ios.indexOf("export function NativeActionContextMenu("));
    expect(contextMenu).toContain("<View collapsable={false} style={{ width }}>");
    expect(contextMenu).not.toMatch(/onLayout|useState|LayoutChangeEvent/);
    // La largeur est obligatoire dans le type de ActionContextMenu (sauf `hug`) : tsc refuse un oubli.
    expect(read("components/action-menu.tsx")).toContain("export type ContextMenuWidth = { hug: true; width?: undefined } | { hug?: false; width: number };");
  });
});
