import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

// Croquis 44 « Un historique qui raconte » (validé par le fondateur le 16 décembre 2026 ; analyse « expérience » n° 24) :
// chaque case de « Récemment spottées » montre son prix et où elle en est (« Nouveau », « Achetée », « −20 % »,
// « Gardée ») ; l'appui long : « Rouvrir · Garder · Envoyer · Supprimer ». Logique pure et lecture des sources, comme les
// autres tests de l'app (pas de rendu). Une règle : un cas refusé, un cas permis. Pièces et boutiques fictives.
vi.mock("../src/lib/analytics", () => ({ track: vi.fn(), isAnalyticsActive: () => true }));

import type { WishAlertNews } from "@monapp/shared-types";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import { setActiveLocale } from "../src/i18n";
import { readNewsItem } from "../src/lib/wish-alert-news";
import { priceDropFor, recentTileBadge, recentTilePrice, recentTileSpoken, recentTileState } from "../src/lib/recent-search-state";

const SRC = join(__dirname, "../src");
const read = (path: string) => readFileSync(join(SRC, path), "utf8");
const NBSP = " ";

const MATCH = "0b000000-0000-4000-8000-000000000001";
const OTHER = "0b000000-0000-4000-8000-000000000002";
const WISH = "0e000000-0000-4000-8000-000000000001";
const NEWS = "0a000000-0000-4000-8000-000000000001";

function drop(extra: Partial<WishAlertNews> = {}): WishAlertNews {
  return { id: NEWS, wishlistItemId: WISH, kind: "price_drop", title: "Mocassins", merchantName: "Boutique Exemple", price: 151, threshold: 189, currency: "EUR", seenOn: "2026-12-15", productMatchId: MATCH, ...extra };
}
const facts = { fresh: false, kept: false, bought: false, drop: null };

afterEach(() => setActiveLocale("fr"));

describe("la mention de la case : une seule, dans l'ordre Nouveau, Achetée, baisse de prix, Gardée", () => {
  it("refusé : une mention sans rien de connu (jamais un faux « non ») ; permis : chacune quand elle est vraie", () => {
    expect(recentTileState(facts)).toBeNull();
    expect(recentTileState({ ...facts, kept: true })).toEqual({ kind: "kept" });
    expect(recentTileState({ ...facts, bought: true })).toEqual({ kind: "bought" });
    expect(recentTileState({ ...facts, fresh: true })).toEqual({ kind: "new" });
    // −20 % : l'écart avec VOTRE seuil (189 → 151), comme dans Activité (lib/wish-alert-news.ts, dropPercent).
    expect(recentTileState({ ...facts, kept: true, drop: drop() })).toEqual({ kind: "drop", percent: 20, price: 151, currency: "EUR" });
  });

  it("l'ordre : « Nouveau » d'abord (pas encore ouverte), « Achetée » avant la baisse (aucune alerte n'y part), la baisse avant « Gardée »", () => {
    expect(recentTileState({ fresh: true, kept: true, bought: true, drop: drop() })?.kind).toBe("new");
    expect(recentTileState({ fresh: false, kept: true, bought: true, drop: drop() })?.kind).toBe("bought");
    expect(recentTileState({ fresh: false, kept: true, bought: false, drop: drop() })?.kind).toBe("drop");
    // Une baisse de moins de 1 % ne se dit pas : l'Envie existe, la case reste « Gardée ».
    expect(recentTileState({ ...facts, drop: drop({ price: 188.5, threshold: 189 }) })).toEqual({ kind: "kept" });
  });

  it("la baisse de la case : la nouveauté « baisse de prix » de SA proposition ; refusé : une autre pièce, un retour en stock, un serveur qui ne la relie pas", () => {
    expect(priceDropFor([drop()], MATCH)?.id).toBe(NEWS);
    expect(priceDropFor([drop()], OTHER)).toBeNull();
    expect(priceDropFor([drop({ kind: "restock", price: null, threshold: null, currency: null })], MATCH)).toBeNull();
    const { productMatchId: _ignored, ...older } = drop();
    expect(priceDropFor([older], MATCH)).toBeNull();
  });
});

describe("les textes de la case (FR « vous », EN), et ce que lit VoiceOver", () => {
  it("pastilles : « Nouveau », « Achetée », « −20 % » (espace insécable), « Gardée » ; VoiceOver : « Baisse de prix de 20 % »", () => {
    expect(recentTileBadge({ kind: "new" })).toBe("Nouveau");
    expect(recentTileBadge({ kind: "bought" })).toBe("Achetée");
    expect(recentTileBadge({ kind: "kept" })).toBe("Gardée");
    const down = { kind: "drop", percent: 20, price: 151, currency: "EUR" } as const;
    expect(recentTileBadge(down)).toBe(`−20${NBSP}%`);
    expect(recentTileSpoken(down)).toBe(`Baisse de prix de 20${NBSP}%`);
    expect(recentTileSpoken({ kind: "kept" })).toBe("Gardée");
    setActiveLocale("en");
    expect([recentTileBadge({ kind: "new" }), recentTileBadge({ kind: "bought" }), recentTileBadge({ kind: "kept" }), recentTileBadge(down)]).toEqual(["New", "Bought", "Saved", "−20%"]);
    expect(recentTileSpoken(down)).toBe("Price drop of 20%");
  });

  it("mêmes clés, au même endroit, dans les deux catalogues", () => {
    const keys = ["tileNew", "tileBought", "tileDrop", "tileDropSpoken"];
    const order = (catalog: Record<string, unknown>) => Object.keys(catalog).filter((key) => keys.includes(key));
    expect(order(fr.retrouverPieces)).toEqual(keys);
    expect(order(en.retrouverPieces)).toEqual(keys);
    expect(Object.keys(fr.retrouverPieces).indexOf("tileNew")).toBe(Object.keys(en.retrouverPieces).indexOf("tileNew"));
  });
});

describe("le prix de la case", () => {
  it("refusé : un prix inconnu écrit (rien) ; permis : le prix de la proposition, ou, avec une baisse, le prix vu aujourd'hui", () => {
    expect(recentTilePrice({ priceFrom: null, currency: null }, null, "fr")).toBeNull();
    expect(recentTilePrice({ priceFrom: 0, currency: "EUR" }, null, "fr")).toBeNull();
    expect(recentTilePrice({ priceFrom: 375, currency: "EUR" }, null, "fr")?.replace(/\s/g, " ")).toBe("375 €");
    expect(recentTilePrice({ priceFrom: 189, currency: "EUR" }, { kind: "drop", percent: 20, price: 151, currency: "EUR" }, "fr")?.replace(/\s/g, " ")).toBe("151 €");
    expect(recentTilePrice({ priceFrom: 95, currency: "EUR" }, { kind: "kept" }, "en")).toBe("€95");
  });
});

describe("ce que dit le serveur, sans rien changer pour une app ou un serveur plus anciens", () => {
  it("les nouveautés : la proposition d'origine gardée seulement si elle est lisible ; absente, la forme d'avant", () => {
    const body = { id: NEWS, wishlistItemId: WISH, kind: "price_drop", title: "Mocassins", merchantName: null, price: 151, threshold: 189, currency: "EUR", seenOn: "2026-12-15" };
    expect(readNewsItem({ ...body, productMatchId: MATCH })?.productMatchId).toBe(MATCH);
    expect(readNewsItem({ ...body, productMatchId: "pas-un-numéro" })).not.toHaveProperty("productMatchId");
    expect(readNewsItem({ ...body, productMatchId: null })).not.toHaveProperty("productMatchId");
    expect(readNewsItem(body)).not.toHaveProperty("productMatchId");
  });

  it("l'historique : « Gardée » / « Achetée » seulement pour la proposition montrée, et seulement un vrai oui", () => {
    const client = read("api/client.ts");
    expect(client).toContain("piece: matchToPiece(shown), ...shownOwnership(search, shown.id), ");
    expect(client).toContain("const has = (ids: unknown) => Array.isArray(ids) && ids.includes(shownId);");
    expect(client).toContain('...(has(search.wishlistMatchIds) ? { kept: true as const } : {}), ...(has(search.vaultMatchIds) ? { bought: true as const } : {})');
    // Retour du fondateur sur le build 15 (29 décembre 2026) : l'alerte allumée de cette proposition, de la même façon.
    expect(client).toContain("...(has(search.alertMatchIds) ? { alerted: true as const } : {}) };");
    expect(read("lib/use-search-history.ts")).toMatch(/export interface HistoryEntry \{[^}]*kept\?: true;\s+bought\?: true;\s+alerted\?: true;/);
  });
});

describe("la case (source)", () => {
  const tiles = read("components/recent-searches.tsx");
  const tile = tiles.slice(tiles.indexOf("export const RecentSearchTile = memo(function RecentSearchTile("), tiles.indexOf("export function HistorySearchField("));
  const styleOf = (name: string) => tiles.match(new RegExp(`\\n  ${name}: \\{([^}]*)\\}`))?.[1] ?? "";

  it("le prix à droite du nom, sur la même ligne (même hauteur pour toutes les cases) ; le nom se coupe avant lui", () => {
    // Point 41 (retours du build 12 dans le simulateur, 17 décembre 2026) : la rangée et le nom ont la largeur maximale
    // calculée de la case (lib/cell-width.ts), jamais mesurée : le nom se coupe dans la case, le prix reste à sa droite.
    expect(tile).toMatch(/<View style=\{\[styles\.nameRow, \{ maxWidth: tileWidth \}\]\}>\s+<Text style=\{\[styles\.name, \{ maxWidth: tileWidth \}\]\} numberOfLines=\{1\}>/);
    expect(tile).toContain("const tileWidth = twoColumnCellWidth(windowWidth);");
    expect(tile).toContain("<ActionContextMenu actions={actions} width={tileWidth}>");
    expect(tile).toMatch(/<Text style=\{styles\.price\} numberOfLines=\{1\}>\s+\{price\}/);
    expect(styleOf("nameRow")).toContain('flexDirection: "row"');
    expect(styleOf("name")).toContain("flex: 1, minWidth: 0");
    expect(styleOf("price")).toContain("flexShrink: 0");
    expect(styleOf("price")).toContain("lineHeight: lineHeight.secondary");
  });

  it("la pastille sur la photo : jetons seulement, 12 pt clair sur le voile ; la baisse par la couleur des nouveautés (jamais le vert du logo) ; cachée à VoiceOver", () => {
    expect(tile).toContain("{state ? <TileBadge state={state} /> : null}");
    expect(styleOf("badge")).toContain("backgroundColor: color.voileImage");
    // Le vert du croquis est celui du logo, réservé au « + » (tests/couleurs-et-logo.test.ts). La baisse prend la
    // couleur de ce qui est nouveau dans toute l'app (demande du fondateur, 23 décembre 2026 ; components/notice-fill.tsx,
    // ivoire qui tourne au bronze), son texte à l'encre dessus (contraste : tests/contrast.test.ts) ; à la place du voile, pas par-dessus.
    expect(tiles).toContain('{state.kind === "drop" ? <NoticeFill /> : null}');
    expect(tiles).toContain('style={[styles.badge, state.kind === "drop" ? styles.badgeDrop : null]}');
    expect(styleOf("badgeDrop").trim()).toBe('backgroundColor: "transparent"');
    expect(styleOf("badgeDropLabel")).toContain("color: color.surSigne");
    expect(tiles).not.toContain("vertAnglais");
    expect(styleOf("badgeLabel")).toContain("fontSize: font.label, lineHeight: lineHeight.label");
    expect(styleOf("badgeLabel")).toContain("color: color.surImage");
    expect(tile).toContain('accessibilityElementsHidden importantForAccessibility="no-hide-descendants"');
  });

  // Retour du fondateur sur le build 15 (29 décembre 2026) : « qu'on voit directement avec une petite cloche pour montrer que
  // celle-ci, elle est alertée ». La même cloche que dans les Envies ; elle ne se touche pas (la case entière ouvre la page).
  it("la petite cloche : seulement quand le serveur dit l'alerte allumée, jamais sur une pièce retirée ici ; lue par VoiceOver dans le nom de la case", () => {
    expect(tile).toContain("const alertOn = pieceActions.alertOn(entry);");
    expect(tile).toMatch(/\{alertOn \? \(\s+<View style=\{styles\.bell\} testID="cloche-historique">\s+<BellMark on \/>\s+<\/View>\s+\) : null\}/);
    expect(tile).toContain("state ? recentTileSpoken(state) : null, alertOn ? t.wishAlerts.cellOn : null, spoken]");
    expect(styleOf("bell").trim()).toBe('position: "absolute", right: space.sm, top: space.sm');
    expect(read("components/wish-alert-sheet.tsx")).toContain("<BellMark on={on} />");
    expect(read("components/bell-mark.tsx")).toContain("bellOn: { backgroundColor: color.signe");
    const actions = read("components/recent-search-actions.tsx");
    expect(actions).toContain("alertOn: (entry) => entry.alerted === true && !unkeptHere.has(entry.piece.id),");
    // Gardée depuis la case : l'historique est relu dès que l'alerte est allumée, la cloche vient toute seule.
    expect(actions).toContain(".then((alert) => (alert ? reload() : undefined));");
    expect([fr.wishAlerts.cellOn, en.wishAlerts.cellOn].every((text) => text.length > 0)).toBe(true);
  });

  it("le menu : « Garder » seulement pour une pièce ni gardée ni achetée ; « Envoyer » et « Garder » viennent de l'accueil", () => {
    expect(tile).toContain('const owned = state?.kind === "kept" || state?.kind === "bought" || state?.kind === "drop";');
    expect(tile).toContain("send: pieceActions.send ? () => pieceActions.send?.(entry) : undefined,");
    const home = read("app/(app)/(tabs)/index.tsx");
    expect(home).toContain("const pieceActions = useRecentSearchActions(history);");
    expect(home).toContain("<RecentSearchActionsContext.Provider value={pieceActions.context}>");
    expect(home).toContain("{pieceActions.sheet}");
  });

  it("« Garder » de la case : comme « Garder » d'un résultat (l'Envie, l'alerte si permise, la vibration « enregistré »), tout de suite, et défait si le serveur refuse", () => {
    const actions = read("components/recent-search-actions.tsx");
    expect(actions).toContain("setKeptHere((previous) => new Set(previous).add(piece.id));");
    // Lot 7 (fluidité, 18 décembre 2026) : seule la demande dans le `try` ; la vibration et le message, une fois l'Envie
    // enregistrée (jamais avant la réponse du serveur).
    expect(actions).toContain("let wish: Awaited<ReturnType<typeof addToWishlist>>;");
    expect(actions).toContain("wish = await addToWishlist(piece);");
    expect(actions.indexOf("Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)")).toBeGreaterThan(actions.indexOf("showToast(t.result.keepError);"));
    expect(actions).toContain("Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)");
    expect(actions).toContain('void turnOnKeepAlert(wish.id, piece, { country: searchCountryFrom(acceptLanguage()), bought: false }, "save")');
    expect(actions).toContain("next.delete(piece.id);");
    expect(actions).toContain("showToast(t.result.keepError);");
  });

  it("« Envoyer » de la case : la feuille commune du croquis 39 pour cette proposition (Messages, publier, copier, partager)", () => {
    const actions = read("components/recent-search-actions.tsx");
    expect(actions).toContain('card={shown?.real ? { kind: "match", id: shown.id } : null}');
    expect(actions).toContain('const link = linkToShare(piece);\n    const message = t.result.shareMessage(piece.name, link.url ?? "", link.affiliate);');
    expect(actions).toContain("await republishWish(wishId, privacy);");
    // Relecture finale (16 décembre 2026) : publier une pièce déjà gardée ne rallume jamais son alerte en douce.
    // Retours du fondateur sur le build 11 (point 7) : une case retirée des Envies pendant la visite ne compte plus.
    expect(actions).toContain("const keptNow = (entry: HistoryEntry) => (entry.kept === true || keptHere.has(entry.piece.id)) && !unkeptHere.has(entry.piece.id);");
    expect(actions).toContain("sendKept.current = entry.bought === true || keptNow(entry);");
    // Point 7 (retours du build 11) : retirée il y a moins de 4 s, la publier annule d'abord le retrait (elle est déjà gardée).
    expect(actions).toContain("const wishId = await keepPiece(piece, true, sendKept.current || restored);");
    expect(actions).toContain('const restored = pendingWish ? removals.cancel("wish", pendingWish) : false;');
    expect(actions).toContain("if (wish && !alreadyKept) void turnOnKeepAlert(");
    // Jamais montée seulement à l'ouverture : la suite (partage, message court) attend la fin de sa fermeture.
    expect(actions).toContain("visible={sendTarget !== null}");
  });
});
