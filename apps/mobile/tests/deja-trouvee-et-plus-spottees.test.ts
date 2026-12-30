import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { en } from "../src/i18n/en";
import { fr } from "../src/i18n/fr";
import { ApiError } from "../src/lib/api-error";
import { emptyTraceIndex, libraryKey, ownPiecesApart, ownPiecesOf, type TraceMoment } from "../src/lib/media-library-rules";
import { MOST_SPOTTED_SHOWN_MAX, mostSpottedOff, mostSpottedPieceRoute, readMostSpotted, readMostSpottedPiece } from "../src/lib/most-spotted";

// Build 11 : croquis 46 « Déjà trouvée » (la réponse de la communauté d'abord : l'aperçu sous le lecteur, sa feuille,
// « Garder » sur chaque pièce) et croquis 52 « Les plus spottées cette semaine » (sur Spotter, rien tant que le serveur
// ne la donne pas), validés par le fondateur le 16 décembre 2026. Le serveur : apps/backend/tests/plusSpotteesEtGarder.test.ts.

const MOBILE = join(__dirname, "..");
const read = (...parts: string[]) => readFileSync(join(MOBILE, ...parts), "utf8");
const KEY = "a".repeat(64);
const piece = (overrides: Record<string, unknown> = {}) => ({
  productKey: KEY,
  productName: "Mini sac noir",
  brand: null,
  imageUrl: "https://images.example/sac.jpg",
  priceMin: 375,
  currency: "EUR",
  merchantName: "Maison",
  merchantUrl: "https://boutique.example/sac",
  isAffiliate: false,
  members: 128,
  videoUrl: "https://www.tiktok.com/@compte/video/7300000000000000000",
  ...overrides,
});

describe("croquis 46 : l'aperçu « Déjà trouvée » et sa feuille", () => {
  const products = read("src", "components", "video-products.tsx");

  it("les textes du croquis, FR et EN, avec l'accord du nombre ; VoiceOver sans « · »", () => {
    expect(fr.videoLink.peekTitle(3)).toBe("Déjà trouvée · 3 pièces");
    expect(fr.videoLink.peekTitle(1)).toBe("Déjà trouvée · 1 pièce");
    expect(fr.videoLink.peekLead).toBe("par la communauté, sans nouvelle recherche");
    expect(en.videoLink.peekTitle(3)).toBe("Already found · 3 pieces");
    expect(en.videoLink.peekTitle(1)).toBe("Already found · 1 piece");
    for (const texts of [fr, en]) expect(texts.videoLink.peekLabel(3)).not.toContain("·");
    expect(fr.videoLink.peekLabel(3)).toBe("Déjà trouvée, 3 pièces, par la communauté, sans nouvelle recherche");
  });

  it("l'aperçu (trois vignettes, le nombre, la flèche de la famille) ouvre la feuille commune, titrée comme la liste d'avant", () => {
    expect(products).toContain("const PEEK_THUMBS = 3;");
    expect(products).toContain("thumbs.slice(0, PEEK_THUMBS)");
    expect(products).toContain("<PiecesPeek thumbs={thumbs} count={thumbs.length} lead={lead} onOpen={browse} />");
    // 30 décembre 2026 : l'ouvrir dit aussi à la porte de ne pas mettre la vidéo à la place de la feuille.
    expect(products).toMatch(/const browse = \(\) => \{\s+onBrowse\?\.\(\);\s+setOpen\(true\);\s+\};/);
    expect(products).toContain('accessibilityLabel={t.videoLink.peekLabel(count, lead)}');
    expect(products).toContain("<ChevronIcon direction=\"right\" size={18} tint={color.acier} />");
    expect(products).not.toContain("›");
    // R1 : la feuille commune, jamais une Modal.
    expect(products).toMatch(/<Sheet ref=\{sheet\} visible=\{open\} onClose=\{\(\) => setOpen\(false\)\} title=\{post \? t\.videoLink\.productsTitlePost : t\.videoLink\.productsTitle\}/);
    expect(products).not.toContain("<Modal");
    // Sur la page de secours seulement : sous le lecteur, l'onglet et sa page (26 décembre 2026, tests/onglet-sous-le-lecteur.test.ts).
    expect(read("src", "components", "official-gate.tsx")).toContain("{lookup || own.length > 0 ? <VideoProducts products={products} own={own} onOpenOwn={openOwn} onBrowse={() => setElsewhere(\"away\")} videoUrl={canonicalUrl} showEmpty={showEmpty} post={post} /> : null}");
  });

  it("« Garder » sur chaque carte : gardée tout de suite (R26), la vibration après la réponse (R17), une phrase si le serveur refuse", () => {
    expect(products).toContain("label={kept ? t.result.kept : t.result.keep}");
    expect(products).toContain("<BookmarkIcon size={22} tint={tint} filled={kept} />");
    // Fin du morceau : la sortie « aucune pièce » compte aussi les siennes (retour du build 13).
    const keepEnd = products.indexOf("if (products.length === 0 && mine.length === 0)");
    expect(keepEnd).toBeGreaterThan(-1);
    const keep = products.slice(products.indexOf("async function keep(product: VideoProduct)"), keepEnd);
    const optimistic = keep.indexOf('set(product.productKey, { kind: "kept" })');
    const call = keep.indexOf("await keepVideoProduct(videoUrl, product);");
    const haptic = keep.indexOf("Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)");
    expect(optimistic).toBeGreaterThan(-1);
    expect(call).toBeGreaterThan(optimistic);
    expect(haptic).toBeGreaterThan(call);
    expect(keep).toContain('set(product.productKey, { kind: "failed", message })');
    expect(keep).toContain('error.body?.error === "wishlist_full" ? error.message : t.result.keepError');
    // Les cartes gardent « Voir chez … » (mention « Lien affilié » comprise) et « C'est bien cette pièce ».
    expect(products).toContain("isAffiliate={product.isAffiliate}");
    expect(products).toContain("{done ? t.videoLink.thanks : t.videoLink.confirm}");
  });

  it("feuille fermée puis rouverte : « Merci » reste, comme « Gardée » (la feuille démonte ses cartes) ; jamais renvoyé", () => {
    // L'état de « C'est bien cette pièce » vit au-dessus de la feuille, jamais dans la carte.
    const card = products.slice(products.indexOf("function ProductCard("), products.indexOf("function PiecesPeek("));
    expect(card.length).toBeGreaterThan(0);
    expect(card).not.toContain("useState");
    expect(products).toContain('const confirmState = (product: VideoProduct): ConfirmState => confirms.get(product.productKey) ?? (product.confirmedByMe ? "done" : "idle");');
    const confirm = products.slice(products.indexOf("async function confirm(product: VideoProduct)"), products.indexOf("async function keep(product: VideoProduct)"));
    expect(confirm).toContain('if (current === "done" || current === "sending") return;');
    expect(confirm).toContain("await confirmVideoProduct({ url: videoUrl, productKey: product.productKey });");
    expect(products).toContain("state={found.confirmState(product)}");
  });

  it("la requête ne porte que le lien et la clé (le serveur relit tout) ; repli d'un serveur plus ancien seulement sans lien affilié", () => {
    const api = read("src", "lib", "api.ts");
    const keep = api.slice(api.indexOf("export async function keepVideoProduct"), api.indexOf("export async function fetchMostSpotted"));
    expect(keep).toContain("const request: VideoKeepRequest = { url, productKey: product.productKey };");
    expect(keep).toContain('authorizedFetch("/api/video-links/keep", { method: "POST", body: JSON.stringify(request) })');
    expect(keep).toContain('const olderServer = error instanceof ApiError && error.status === 404 && error.body?.error === "Not Found";');
    expect(keep).toContain("if (!olderServer || product.isAffiliate) throw error;");
    // Jamais la proposition d'un autre membre dans une envie.
    expect(keep).not.toContain("productMatchId");
  });
});

describe("retour du build 13 : ses propres pièces, sous le lecteur où elles ont été spottées", () => {
  const POST = "https://www.tiktok.com/@compte/photo/7300000000000000000";
  const NOW = Date.UTC(2026, 11, 26, 12);
  const moment = (searchId: string, daysAgo: number, image: string | null): TraceMoment => ({
    searchId,
    itemIndex: 0,
    seconds: null,
    searchedAt: NOW - daysAgo * 24 * 60 * 60 * 1000,
    image: null,
    pieceImage: image ? { url: image, hdUrl: null } : null,
  });
  const indexOf = (moments: TraceMoment[]) => ({
    ...emptyTraceIndex("o"),
    entries: [{ key: libraryKey(POST)!.key, url: libraryKey(POST)!.url, platform: "tiktok" as const, creatorHandle: "compte", kind: "photos" as const, addedAt: NOW, lastOpenedAt: NOW, moments }],
  });

  it("permis : toutes ses recherches de cette publication qui ont trouvé une pièce, la plus récente d'abord", () => {
    const index = indexOf([moment("a", 3, "https://img.example/a.jpg"), moment("b", 1, "https://img.example/b.jpg"), moment("vide", 0, null)]);
    expect(ownPiecesOf(index, POST, NOW).map((one) => one.searchId)).toEqual(["b", "a"]);
    // Le même lien partagé avec ses paramètres de suivi : la même publication.
    expect(ownPiecesOf(index, `${POST}?_r=1&_t=abc`, NOW)).toHaveLength(2);
  });

  it("refusé : une autre publication, un lien court pas encore résolu, plus de 30 jours, la même pièce deux fois", () => {
    const index = indexOf([moment("vieux", 31, "https://img.example/a.jpg"), moment("hier", 1, "https://img.example/b.jpg"), moment("avant", 2, "https://img.example/b.jpg")]);
    expect(ownPiecesOf(index, POST, NOW).map((one) => one.searchId)).toEqual(["hier"]);
    expect(ownPiecesOf(index, "https://www.tiktok.com/@compte/photo/7300000000000000001", NOW)).toEqual([]);
    expect(ownPiecesOf(index, "https://vm.tiktok.com/ZM12345/", NOW)).toEqual([]);
  });

  it("une pièce déjà montrée par la communauté n'est pas montrée deux fois", () => {
    const own = ownPiecesOf(indexOf([moment("a", 3, "https://img.example/a.jpg"), moment("b", 1, "https://img.example/b.jpg")]), POST, NOW);
    expect(ownPiecesApart(own, [{ imageUrl: "https://img.example/b.jpg" }]).map((one) => one.searchId)).toEqual(["a"]);
    expect(ownPiecesApart(own, [])).toHaveLength(2);
  });

  it("dans le même aperçu et la même feuille ; « Aucune pièce… » jamais quand on en a une ; toucher rouvre les résultats une fois la feuille descendue", () => {
    const products = read("src", "components", "video-products.tsx");
    expect(products).toContain("if (products.length === 0 && mine.length === 0) return null;");
    expect(products).toContain("if (!found) return showEmpty ? <NothingFound post={post} /> : null;");
    expect(read("src", "components", "official-gate.tsx")).toContain("nothingFound: showEmpty ? <NothingFound post={post} /> : null");
    expect(read("src", "components", "official-spot.tsx")).toContain("{!circled && !found && nothingFound &&");
    expect(products).toMatch(/sheet\.current\?\.close\(\(\) => \{\s*setOpen\(false\);\s*onOpenOwn\?\.\(searchId\);/);
    const gate = read("src", "components", "official-gate.tsx");
    expect(gate).toContain("const own = useOwnPieces(canonicalUrl);");
    expect(gate).toContain('router.push({ pathname: "/spot/result", params: { searchId } });');
    // Relues quand une recherche s'ajoute ou s'efface ; rien n'est demandé au serveur.
    const hook = read("src", "lib", "use-own-pieces.ts");
    expect(hook).toContain("const stop = subscribeLibrary(read);");
    expect(hook).not.toMatch(/api"|fetch\(/);
    expect([fr.videoLink.peekLeadOwn, en.videoLink.peekLeadOwn]).toEqual(["par vous, sans nouvelle recherche", "by you, no new search"]);
    expect(fr.videoLink.peekLabel(2, fr.videoLink.peekLeadOwn)).toBe("Déjà trouvée, 2 pièces, par vous, sans nouvelle recherche");
  });
});

describe("croquis 52 : « Les plus spottées cette semaine »", () => {
  it("une pièce bien formée est gardée telle quelle ; une pièce mal formée est écartée", () => {
    expect(readMostSpottedPiece(piece())).toEqual(piece());
    for (const bad of [
      { productKey: "pas-une-cle" },
      { productName: "  " },
      { imageUrl: "javascript:alert(1)" },
      { merchantUrl: "ftp://boutique.example" },
      { videoUrl: "https://exemple.example/video" },
      { videoUrl: "http://www.tiktok.com/@compte/video/1" },
      { members: 0 },
      { members: 2.5 },
    ]) {
      expect(readMostSpottedPiece(piece(bad)), JSON.stringify(bad)).toBeNull();
    }
    expect(readMostSpottedPiece(piece({ priceMin: -1, isAffiliate: "oui" }))).toMatchObject({ priceMin: null, isAffiliate: false });
  });

  it("la réponse : dans l'ordre du serveur, 10 au plus ; illisible : rien", () => {
    const many = Array.from({ length: 14 }, (_, index) => piece({ productKey: index.toString(16).repeat(64) }));
    expect(MOST_SPOTTED_SHOWN_MAX).toBe(10);
    expect(readMostSpotted({ days: 7, pieces: many }).map((one) => one.productKey)).toEqual(many.slice(0, 10).map((one) => one.productKey));
    expect(readMostSpotted(null)).toEqual([]);
    expect(readMostSpotted({ pieces: "non" })).toEqual([]);
  });

  it("interrupteur coupé (réglage par défaut), mémoire absente, serveur plus ancien : rien à montrer ; une panne n'en est pas", () => {
    const off = (code: string, status = 404) => new ApiError(status, { error: code, message: "" });
    expect(mostSpottedOff(off("most_spotted_off"))).toBe(true);
    expect(mostSpottedOff(off("video_memory_unavailable"))).toBe(true);
    expect(mostSpottedOff(off("Not Found"))).toBe(true);
    expect(mostSpottedOff(off("internal_error", 500))).toBe(false);
    expect(mostSpottedOff(off("autre"))).toBe(false);
    expect(mostSpottedOff(new Error("réseau"))).toBe(false);
  });

  it("toucher une pièce ouvre sa page (ses boutiques, sans nouvelle recherche)", () => {
    expect(mostSpottedPieceRoute(piece())).toEqual({ pathname: "/spot/piece-video", params: { url: piece().videoUrl, key: KEY } });
  });

  it("les textes du croquis, FR et EN ; les grands nombres à la française", () => {
    expect(fr.spotter.mostSpottedTitle).toBe("Les plus spottées cette semaine");
    expect(fr.spotter.mostSpottedTimes(128)).toBe("128 fois");
    expect(fr.spotter.mostSpottedTimes(1280)).toMatch(/^1[  ]280 fois$/);
    expect(en.spotter.mostSpottedTimes(128)).toBe("128 times");
    expect(fr.spotter.mostSpottedLabel("Mini sac noir", "375 €", 128)).toBe("Mini sac noir, 375 €, spottée 128 fois cette semaine");
    expect(en.spotter.mostSpottedLabel("Mini black bag", null, 96)).toBe("Mini black bag, spotted 96 times this week");
  });

  it("sur Spotter : sous les outils et le guide, avant « Mes vidéos » ; relue au tirer-pour-actualiser ; aucune section sans pièce", () => {
    const spotter = read("src", "app", "(app)", "(tabs)", "index.tsx");
    const section = spotter.indexOf("<MostSpottedSection pieces={mostSpotted.pieces} />");
    expect(section).toBeGreaterThan(spotter.indexOf('{helps.includes("guide") ? <FirstRunGuide'));
    expect(section).toBeLessThan(spotter.indexOf("<MyVideosRow />"));
    expect(spotter).toContain("limits.refresh(), mostSpotted.refresh()]);");
    const component = read("src", "components", "most-spotted.tsx");
    expect(component).toContain("if (!pieces || pieces.length === 0) return null;");
    expect(component).toContain("const next = (await fetchMostSpotted()) ?? [];");
    expect(component).toContain("onOpen={() => router.push(mostSpottedPieceRoute(piece))}");
    // Un seul arrêt de VoiceOver par pièce, avec son nom, son prix et le nombre.
    expect(component).toContain("accessibilityLabel={t.spotter.mostSpottedLabel(piece.productName, price, piece.members)}");
  });
});
