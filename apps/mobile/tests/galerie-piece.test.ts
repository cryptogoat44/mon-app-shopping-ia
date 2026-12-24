import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PRODUCT_MATCH_PHOTOS_MAX } from "@monapp/shared-types";

// Galerie de photos d'une pièce, côté app (retours du build 4, demande 7,
// lot 9b) : la logique pure (lib/piece-gallery.ts), l'appel de la route et ce
// que l'écran fait de la galerie (lecture du code). Un cas refusé et un cas
// permis par règle. Sans rendu ; `fetch` est simulé.
vi.hoisted(() => {
  process.env.EXPO_PUBLIC_API_URL = "https://api.exemple.test";
});
vi.mock("../src/lib/supabase", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { access_token: "jeton-factice" } } }) } } }));
vi.mock("../src/lib/analytics", () => ({ track: vi.fn(), setAnalyticsConsent: vi.fn() }));
vi.mock("../src/lib/image-file", () => ({ imageFileFromUri: vi.fn(async () => new Blob(["photo"], { type: "image/jpeg" })) }));

import {
  GALLERY_MAX_RATIO,
  GALLERY_MIN_SIDE,
  PIECE_GALLERY,
  createPhotoAsker,
  firstPosition,
  galleryPages,
  galleryRequestKey,
  galleryShown,
  pageDrawn,
  pageId,
  photoKey,
  photoVerdict,
  photosToCheck,
  readPhotosResponse,
  rememberBounded,
  resolveCurrent,
  type GalleryPage,
  type PhotoVerdict,
} from "../src/lib/piece-gallery";
import { ANALYTICS_EVENTS, sanitizeProps } from "../src/lib/analytics-events";

const read = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");
const MATCH = "c1000000-0000-4000-8000-000000000001";
const SHOWN = { hdUri: "https://boutique.test/veste-grande.jpg", fallbackUri: "https://encrypted-tbn0.gstatic.com/vignette" };
const shop = (name: string) => `https://boutique.test/${name}.jpg`;
const verdicts = (entries: [string, PhotoVerdict][] = []) => new Map<string, PhotoVerdict>(entries);
const ids = (pages: GalleryPage[]) => pages.map(pageId);

describe("la réponse de la route, revérifiée", () => {
  it("permis : des adresses https, dans l'ordre, sans doublon (le fragment ne compte pas)", () => {
    expect(readPhotosResponse({ photos: [shop("a"), shop("b"), `${shop("a")}#zoom`, shop("c")] })).toEqual([shop("a"), shop("b"), shop("c")]);
  });
  it("refusé : http, data:, autre chose qu'un texte, adresse géante ; forme inconnue → aucune photo", () => {
    expect(readPhotosResponse({ photos: ["http://boutique.test/a.jpg", "data:image/png;base64,AAAA", 42, null, `https://boutique.test/${"x".repeat(2100)}`] })).toEqual([]);
    expect(readPhotosResponse(null)).toEqual([]);
    expect(readPhotosResponse({ photos: "https://boutique.test/a.jpg" })).toEqual([]);
    expect(readPhotosResponse({ error: "product_match_not_found" })).toEqual([]);
  });
  it("jamais plus que PRODUCT_MATCH_PHOTOS_MAX", () => {
    const many = Array.from({ length: 10 }, (_, index) => shop(`p${index}`));
    expect(readPhotosResponse({ photos: many })).toHaveLength(PRODUCT_MATCH_PHOTOS_MAX);
  });
});

describe("les pages : l'image déjà affichée d'abord, sans doublon", () => {
  it("permis : [image affichée, puis les photos reçues sans elle]", () => {
    expect(ids(galleryPages(SHOWN, [SHOWN.hdUri, shop("dos"), shop("detail")], verdicts()))).toEqual(["shown", shop("dos"), shop("detail")]);
  });
  it("refusé : l'image affichée (grande image ou vignette, fragment compris) et les doublons ne reviennent pas", () => {
    expect(ids(galleryPages(SHOWN, [`${SHOWN.hdUri}#1`, SHOWN.fallbackUri, shop("dos"), shop("dos")], verdicts()))).toEqual(["shown", shop("dos")]);
  });
  it("une photo retirée au chargement disparaît avec sa page ; jamais plus de PRODUCT_MATCH_PHOTOS_MAX pages", () => {
    expect(ids(galleryPages(SHOWN, [shop("a"), shop("b")], verdicts([[shop("a"), "refused"]])))).toEqual(["shown", shop("b")]);
    const many = Array.from({ length: 6 }, (_, index) => shop(`p${index}`));
    expect(galleryPages(SHOWN, many, verdicts())).toHaveLength(PRODUCT_MATCH_PHOTOS_MAX);
    // Sans grande image : la vignette seule est l'image affichée.
    expect(ids(galleryPages({ hdUri: null, fallbackUri: shop("vignette") }, [shop("vignette"), shop("b")], verdicts()))).toEqual(["shown", shop("b")]);
  });
});

describe("la même photo en une autre taille est un doublon (assemblage 5, relecture galerie-app tour 1)", () => {
  const veste = "https://shop.test/cdn/shop/files/veste.jpg?v=1700";
  it("refusé : même chemin, autre largeur (Shopify) → une seule page, aucune galerie", () => {
    const shown = { hdUri: `${veste}&width=1200`, fallbackUri: "https://encrypted-tbn0.gstatic.com/x" };
    const received = [`${veste}&width=1920`];
    const seen = verdicts([[received[0]!, "ok"]]);
    const pages = galleryPages(shown, received, seen);
    expect(ids(pages)).toEqual(["shown"]);
    expect(galleryShown(pages, seen)).toBe(false);
    // Dans la réponse de la route aussi : og:image et l'image du JSON-LD en 1920, une seule gardée (la première, telle quelle).
    expect(readPhotosResponse({ photos: [veste, `${veste}&width=1920`, `${veste}&w=800&h=800&crop=center&q=80&format=webp#zoom`] })).toEqual([veste]);
  });
  it("permis : deux chemins différents → deux pages ; l'adresse d'origine reste celle chargée", () => {
    const dos = "https://shop.test/cdn/shop/files/veste-dos.jpg?v=1700&width=1920";
    const shown = { hdUri: `${veste}&width=1200`, fallbackUri: "https://encrypted-tbn0.gstatic.com/x" };
    expect(ids(galleryPages(shown, [`${veste}&width=1920`, dos], verdicts()))).toEqual(["shown", dos]);
    // Un autre paramètre que la taille (une autre variante) n'est pas un doublon.
    expect(photoKey(`${veste}&variant=2`)).not.toBe(photoKey(veste));
    expect(photoKey(`${veste}&WIDTH=10#a`)).toBe(veste);
    expect(photoKey("https://shop.test/a.jpg?width=10")).toBe("https://shop.test/a.jpg");
  });
});

describe("photo trop petite, en bannière, ou qui ne se charge pas : retirée", () => {
  it("permis : 400 px de grand côté, rapport 2,5 tout juste", () => {
    expect(photoVerdict({ width: GALLERY_MIN_SIDE, height: 300 })).toBe("ok");
    expect(photoVerdict({ width: 1000, height: 1000 / GALLERY_MAX_RATIO })).toBe("ok");
    expect(photoVerdict({ width: 800, height: 1200 })).toBe("ok");
  });
  it("refusé : moins de 400 px, plus de 2,5, taille absente (chargement raté)", () => {
    expect(photoVerdict({ width: 399, height: 399 })).toBe("refused");
    expect(photoVerdict({ width: 1300, height: 500 })).toBe("refused");
    expect(photoVerdict({ width: 400, height: 1100 })).toBe("refused");
    expect(photoVerdict(null)).toBe("refused");
    expect(photoVerdict({ width: 0, height: 900 })).toBe("refused");
  });
});

describe("galerie seulement à partir de deux photos", () => {
  const two = galleryPages(SHOWN, [shop("dos")], verdicts());
  it("refusé : une seule photo (l'image affichée) → la grande image d'avant", () => {
    expect(galleryShown(galleryPages(SHOWN, [], verdicts()), verdicts())).toBe(false);
    expect(galleryShown(galleryPages(SHOWN, [SHOWN.hdUri], verdicts()), verdicts())).toBe(false);
  });
  it("refusé : la suivante pas encore chargée, ou retirée → pas de points qui apparaissent pour disparaître", () => {
    expect(galleryShown(two, verdicts())).toBe(false);
    const refused = verdicts([[shop("dos"), "refused"]]);
    expect(galleryShown(galleryPages(SHOWN, [shop("dos")], refused), refused)).toBe(false);
  });
  it("permis : deux photos, la suivante bien chargée", () => {
    expect(galleryShown(two, verdicts([[shop("dos"), "ok"]]))).toBe(true);
  });
});

describe("la boutique ne voit une demande que pour ce que le membre regarde", () => {
  const pages = galleryPages(SHOWN, [shop("a"), shop("b"), shop("c"), shop("d")], verdicts());
  it("permis : seulement la photo en cours et la suivante (jamais l'image déjà affichée)", () => {
    expect(photosToCheck(pages, 0, verdicts())).toEqual([shop("a")]);
    expect(photosToCheck(pages, 2, verdicts([[shop("a"), "ok"]]))).toEqual([shop("b"), shop("c")]);
  });
  it("refusé : jamais toutes d'avance, jamais deux fois la même", () => {
    expect(photosToCheck(pages, 0, verdicts())).not.toContain(shop("c"));
    expect(photosToCheck(pages, 0, verdicts([[shop("a"), "ok"]]))).toEqual([]);
  });
  it("une page ne dessine sa photo que bonne et voisine de la photo en cours ; la première toujours", () => {
    const seen = verdicts([[shop("a"), "ok"], [shop("b"), "ok"], [shop("c"), "ok"]]);
    expect(pageDrawn(pages, 0, 3, seen)).toBe(true);
    expect(pageDrawn(pages, 2, 1, seen)).toBe(true);
    expect(pageDrawn(pages, 3, 1, seen)).toBe(false);
    expect(pageDrawn(pages, 4, 3, seen)).toBe(false); // pas encore vérifiée
  });
});

describe("la photo en cours", () => {
  const key = MATCH;
  const pages = galleryPages(SHOWN, [shop("a"), shop("b"), shop("c")], verdicts());
  it("nouvelle pièce → retour à la première photo", () => {
    expect(firstPosition("autre")).toEqual({ key: "autre", id: "shown", index: 0 });
    expect(resolveCurrent(pages, true, firstPosition("autre"))).toBe(0);
  });
  it("permis : une photo retirée AVANT elle ne change pas la photo regardée", () => {
    const after = galleryPages(SHOWN, [shop("a"), shop("b"), shop("c")], verdicts([[shop("a"), "refused"]]));
    expect(resolveCurrent(after, true, { key, id: shop("c"), index: 3 })).toBe(2);
    expect(after[2]).toEqual({ kind: "photo", url: shop("c") });
  });
  it("retirée elle-même : celle qui prend sa place, ou la dernière", () => {
    const withoutB = galleryPages(SHOWN, [shop("a"), shop("b"), shop("c")], verdicts([[shop("b"), "refused"]]));
    expect(resolveCurrent(withoutB, true, { key, id: shop("b"), index: 2 })).toBe(2);
    const withoutC = galleryPages(SHOWN, [shop("a"), shop("b"), shop("c")], verdicts([[shop("c"), "refused"]]));
    expect(resolveCurrent(withoutC, true, { key, id: shop("c"), index: 3 })).toBe(2);
  });
  it("refusé : sans galerie, jamais une autre photo que la première", () => {
    expect(resolveCurrent(pages, false, { key, id: shop("b"), index: 2 })).toBe(0);
  });
});

describe("une seule demande par pièce ; constante à faux → aucun appel", () => {
  it("permis : la même pièce rechoisie est servie par la mémoire ; deux demandes en même temps n'en font qu'une", async () => {
    const fetcher = vi.fn(async () => [shop("a")]);
    const ask = createPhotoAsker(fetcher);
    const key = galleryRequestKey(MATCH, SHOWN.hdUri)!;
    const [first, second] = await Promise.all([ask(key, MATCH), ask(key, MATCH)]);
    expect(await ask(key, MATCH)).toEqual([shop("a")]);
    expect(first).toEqual([shop("a")]);
    expect(second).toEqual([shop("a")]);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("une autre pièce, ou la grande image arrivée après coup : une nouvelle demande", async () => {
    const fetcher = vi.fn(async () => []);
    const ask = createPhotoAsker(fetcher);
    await ask(galleryRequestKey(MATCH, null)!, MATCH);
    await ask(galleryRequestKey(MATCH, SHOWN.hdUri)!, MATCH);
    await ask(galleryRequestKey("autre", null)!, "autre");
    expect(fetcher).toHaveBeenCalledTimes(3);
  });
  it("une panne n'est pas gardée : la pièce rechoisie redemande ; une liste vide l'est", async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce([]).mockRejectedValue(new Error("hors ligne"));
    const ask = createPhotoAsker(fetcher);
    const key = galleryRequestKey(MATCH, null)!;
    expect(await ask(key, MATCH)).toBeNull();
    expect(await ask(key, MATCH)).toEqual([]);
    expect(await ask(key, MATCH)).toEqual([]);
    expect(fetcher).toHaveBeenCalledTimes(2);
    const failing = createPhotoAsker(async () => {
      throw new Error("hors ligne");
    });
    expect(await failing("k", MATCH)).toBeNull();
  });
  it("refusé : interrupteur de l'app éteint, ou proposition sans résultat enregistré → aucune clé, donc aucune demande", () => {
    expect(galleryRequestKey(MATCH, null, false)).toBeNull();
    expect(galleryRequestKey(null, SHOWN.hdUri)).toBeNull();
    expect(galleryRequestKey(MATCH, null, true)).toBe(`${MATCH}\n`);
    expect(PIECE_GALLERY).toBe(true);
    const gallery = read("src/components/piece-gallery.tsx");
    expect(gallery).toContain("if (!requestKey || !matchId) return;");
    expect(read("src/app/(app)/spot/result.tsx")).toContain("matchId={piece.real ? piece.id : null}");
  });
  it("mémoire bornée : les plus anciennes oubliées d'abord", () => {
    const memory = new Map<string, number>();
    for (let index = 0; index < 5; index += 1) rememberBounded(memory, `k${index}`, index, 3);
    expect([...memory.keys()]).toEqual(["k2", "k3", "k4"]);
  });
});

describe("appel de la route", () => {
  function serveur(reponse: unknown, status = 200) {
    const chemins: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        chemins.push(`${init?.method ?? "GET"} ${url.replace("https://api.exemple.test", "")}`);
        return new Response(JSON.stringify(reponse), { status });
      })
    );
    return chemins;
  }
  beforeEach(() => vi.unstubAllGlobals());
  afterEach(() => vi.unstubAllGlobals());

  it("permis : GET /api/product-matches/:id/photos, la liste revérifiée", async () => {
    const { fetchProductMatchPhotos } = await import("../src/lib/api");
    const chemins = serveur({ photos: [shop("a"), "http://boutique.test/b.jpg"] });
    expect(await fetchProductMatchPhotos(MATCH)).toEqual([shop("a")]);
    expect(chemins).toEqual([`GET /api/product-matches/${MATCH}/photos`]);
  });
  it("refusé, en silence : 404 (serveur plus ancien ou résultat d'une autre personne), 400, réponse illisible, panne → null", async () => {
    const { fetchProductMatchPhotos } = await import("../src/lib/api");
    serveur({ error: "product_match_not_found", message: "Produit introuvable." }, 404);
    expect(await fetchProductMatchPhotos(MATCH)).toBeNull();
    serveur({ error: "invalid_params" }, 400);
    expect(await fetchProductMatchPhotos("pas-un-id")).toBeNull();
    serveur({ autre: true });
    expect(await fetchProductMatchPhotos(MATCH)).toBeNull();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Network request failed");
      })
    );
    expect(await fetchProductMatchPhotos(MATCH)).toBeNull();
  });
  it("interrupteur du serveur éteint : liste vide (aucune galerie)", async () => {
    const { fetchProductMatchPhotos } = await import("../src/lib/api");
    serveur({ photos: [] });
    expect(await fetchProductMatchPhotos(MATCH)).toEqual([]);
  });
});

describe("l'écran (lecture du code)", () => {
  const gallery = read("src/components/piece-gallery.tsx");
  const screen = read("src/app/(app)/spot/result.tsx");

  it("la grande image seulement : galerie quand la constante est vraie, sinon la tuile d'avant, telle quelle", () => {
    expect(screen.match(/<PieceGallery\b/g)).toHaveLength(1);
    expect(screen).toMatch(/\{PIECE_GALLERY \? \(\s*<PieceGallery/);
    // Croquis 29 (validé par le fondateur le 16 décembre 2026) : la tuile et la galerie prennent la même forme plafonnée.
    // Nouveau look (version 6) : `framed`, la grande photo garde ses coins et son bord fin (la tuile comme la galerie).
    expect(screen).toMatch(/\) : \(\s*<PieceTile\s+variant="hero"\s+framed\s+enlargeable\s+aspectRatio=\{heroRatio\}/);
    expect(screen).toMatch(/<PieceGallery[^/]*aspectRatio=\{heroRatio\}/);
    // Pas ailleurs : ni les cartes de la liste, ni les Envies, ni le Vault, ni les messages.
    for (const path of ["src/app/(app)/envie.tsx", "src/app/(app)/vault-item/[id].tsx", "src/components/proposal-card.tsx", "src/components/post-card.tsx"]) {
      expect(read(path), path).not.toContain("PieceGallery");
    }
  });

  it("la liste horizontale native, page par page, sans geste écrit à la main", () => {
    expect(gallery).toMatch(/<FlatList[\s\S]*horizontal\s+pagingEnabled/);
    expect(gallery).not.toContain("PanResponder");
    expect(gallery).not.toContain("react-native-gesture-handler");
    // L'heure touchée remonte la page des résultats, jamais cette liste.
    expect(gallery).toContain("scrollsToTop={false}");
  });

  it("refusé : la galerie ne bouge pas pendant un zoom tenu ; permis : au repos, elle défile (s'il y a une galerie)", () => {
    expect(gallery).toContain('scrollEnabled={shown && zoom === "idle"}');
    // Le zoom enveloppe la liste : deux doigts zooment la photo en cours ; l'écran reçoit toujours l'état du zoom.
    expect(gallery).toMatch(/<EnlargeableImage hdUri=\{viewed\.hdUri\} fallbackUri=\{viewed\.fallbackUri\}[^>]*onZoomStateChange=\{handleZoom\}>/);
    expect(gallery).toContain("onZoomStateChange(next);");
    expect(screen).toContain('scrollEnabled={zoomState !== "zooming"}');
    // Au début et à la fin d'un zoom : recalée sur la photo en cours, entière.
    expect(gallery).toMatch(/const handleZoom = [\s\S]*align\(current, false\);/);
  });

  // Point 71 des retours du build 12 (« glisser sur la photo ouvre le plein écran au lieu de montrer la photo suivante ») :
  // un bouton posé AUTOUR de la liste reste maître du toucher pendant le glissé (React Native ne demande jamais à la liste,
  // posée sous lui, de le reprendre) et s'ouvre au relâché. Le toucher est donc posé sur chaque page, sous la liste.
  it("refusé : un bouton autour de la liste ; permis : le toucher qui ouvre en grand sur chaque page, sous la liste", () => {
    const viewer = read("src/components/image-viewer.tsx");
    const inPlace = viewer.slice(viewer.indexOf("function PinchInPlace"), viewer.indexOf("export function ImageViewer"));
    // iPhone : une fonction reçoit le toucher (mêmes rôle, nom, aide et repère que l'image seule) au lieu d'un bouton autour.
    expect(inPlace).toContain('{typeof children === "function" ? (');
    expect(inPlace).toContain(
      'children({ onPress: onOpen, accessibilityRole: "imagebutton", accessibilityLabel: label, accessibilityHint: t.common.imageViewer.openHint, testID: "image-agrandir" })'
    );
    // Site : le clic reste sur l'enveloppe (la souris ne fait pas glisser la liste ; flèches à part).
    expect(viewer).toContain('{typeof children === "function" ? children(null) : children}');
    // La galerie passe une fonction ; la liste est dans la fonction, le toucher dans chaque page (comme le carrousel).
    expect(gallery).toMatch(/onZoomStateChange=\{handleZoom\}>\s*\{\(press\) => \(\s*<View style=\{\[styles\.frame, \{ aspectRatio \}\]\} onLayout=\{handleFrameLayout\}>\s*<FlatList/);
    const pages = gallery.slice(gallery.indexOf("renderItem={({ item, index }) => {"), gallery.indexOf("showsVerticalScrollIndicator={false}"));
    expect(pages).toMatch(/return press \? \(\s*<Pressable \{\.\.\.press\} style=\{\{ width \}\}>\s*\{page\}\s*<\/Pressable>\s*\) : \(\s*<View style=\{\{ width \}\}>\{page\}<\/View>\s*\);/);
    // Refusé : aucun bouton entre l'enveloppe et la liste.
    const around = gallery.slice(gallery.indexOf("<EnlargeableImage"), gallery.indexOf("<FlatList"));
    expect(around).not.toContain("Pressable");
    expect(read("src/components/post-carousel.tsx")).toContain("<Pressable onPress={onPress} style={{ width }} accessible={false}>");
    // Les autres images agrandissables n'ont aucune liste horizontale dedans : le bouton autour de la tuile reste.
    expect(read("src/components/piece-tile.tsx")).toMatch(/<EnlargeableImage[\s\S]*?>\s*\{tileView\}\s*<\/EnlargeableImage>/);
    expect(read("src/components/piece-tile.tsx")).not.toMatch(/<FlatList|<ScrollView|\bhorizontal\b/);
  });

  it("la hauteur de la carte est la même avec et sans galerie : un cadre de la forme donnée (carré par défaut), des points hors du flux", () => {
    expect(gallery).toContain('frame: { width: "100%", aspectRatio: 1, overflow: "hidden" }');
    // Croquis 29 : la forme donnée par l'écran (`aspectRatio`, carré par défaut) pour le cadre, chaque page et sa place.
    expect(gallery).toContain("  aspectRatio = 1,\n");
    expect(gallery).toContain("<View style={[styles.frame, { aspectRatio }]} onLayout={handleFrameLayout}>");
    expect(gallery).toContain("<View style={[styles.waiting, { aspectRatio }]} />");
    expect(gallery).toMatch(/dots: \{ position: "absolute"/);
    expect(gallery).toMatch(/arrow: \{\s*position: "absolute"/);
    expect(gallery).toMatch(/check: \{ position: "absolute"/);
    // La première page est la tuile d'avant (même cadrage « hero », carrée), toujours à la même place (clé « shown »).
    // Retours du build 5 : la grande image affichée est l'image vérifiée par le serveur une fois chargée (shownHd), sinon celle d'avant.
    expect(gallery).toContain('<PieceTile variant="hero" framed aspectRatio={aspectRatio} hdUri={shownHd} fallbackUri={fallbackUri} edgeColor={edgeColor} fullResolution />');
    expect(gallery).toContain('<PieceTile variant="hero" framed aspectRatio={aspectRatio} hdUri={null} fallbackUri={item.url} fullResolution />');
    expect(gallery).toContain("const shownHd = sharpReady ? sharp : hdUri;");
    expect(gallery).toContain("keyExtractor={pageId}");
    expect(pageId({ kind: "shown" })).toBe("shown");
    // Aucun compteur « 2/5 » écrit, aucun texte visible nouveau.
    expect(gallery).not.toContain("counterText");
  });

  it("points SOUS l'image, sans voile (relecture galerie-app tour 1, fiche décisions 2 et 5)", () => {
    // Permis : dans leur bande à eux entre la tuile et « Meilleure proposition », hors du flux.
    // Point 64 des retours du build 11 (capture : les points posés SUR « MEILLEURE PROPOSITION AVEC PRIX ») : la bande
    // de 8 points les collait au texte. Le point de 6 est centré dans une bande de 16 (5 points libres dessus et dessous),
    // et l'écran pose le surtitre sous cette bande : il ne grandit que vers le bas, les points ne le touchent à aucune
    // taille de texte.
    expect(gallery).toContain("export const GALLERY_DOTS_BAND = space.md;");
    expect(gallery).toContain('dots: { position: "absolute", left: 0, right: 0, top: "100%", height: GALLERY_DOTS_BAND,');
    expect(gallery).toContain('justifyContent: "center", alignItems: "center", gap: 5 },');
    expect(screen).toContain("rankLabel: { ...surtitre, color: color.acier, marginTop: PIECE_GALLERY ? GALLERY_DOTS_BAND : space.sm },");
    expect(screen).toContain('import { GALLERY_DOTS_BAND, PieceGallery } from "@/components/piece-gallery";');
    expect(gallery).toContain("dot: { width: 6, height: 6, borderRadius: radius.full, backgroundColor: color.acier }");
    expect(gallery).toContain("dotActive: { backgroundColor: color.encre }");
    // Refusé : posés sur l'image (le bas de la tuile, les chaussures d'une photo en pied), sur un voile.
    const dots = gallery.slice(gallery.indexOf("  dots: {"), gallery.indexOf("  arrow: {"));
    expect(dots).not.toMatch(/bottom: 0|justifyContent: "flex-end"|voileImage|surImage/);
    expect(gallery).not.toContain("dotsPill");
  });

  it("une page retirée → recalage sans condition ; site : encore une fois le glissement de la flèche fini", () => {
    // Permis : snap recale toujours sur current × largeur (pas de raccourci « moins d'un point »).
    const snap = gallery.slice(gallery.indexOf("const snap = () => {"), gallery.indexOf("// Site : un glissement lancé"));
    expect(snap).toContain("const target = currentRef.current * widthRef.current;");
    expect(snap).toContain("listRef.current?.scrollToOffset({ offset: target, animated: false });");
    expect(snap).not.toContain("< 1");
    expect(gallery).toMatch(/useEffect\(\(\) => \{\s*snap\(\);\s*if \(web && sliding\.current\) settleAfterSlide\(\);[\s\S]*?\}, \[signature, width\]\);/);
    // La flèche du site : le glissement est suivi, et recalé une fois fini (plus aucun défilement).
    expect(gallery).toMatch(/function goTo[\s\S]*?if \(web && !reduceMotion\) \{\s*sliding\.current = true;\s*settleAfterSlide\(\);/);
    expect(gallery).toContain("if (web && sliding.current) settleAfterSlide();");
    // Refusé : l'ancien recalage conditionnel après un retrait.
    expect(gallery).not.toContain("if (!dragging.current) align(current, false);");
    // Jamais pendant un balayage du membre.
    expect(snap).toContain("if (dragging.current) return;");
  });

  it("refusé : une couleur écrite en dur ; permis : les jetons du thème", () => {
    expect(gallery).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
    expect(gallery).toContain("backgroundColor: color.voileImage");
    expect(gallery).toContain("backgroundColor: color.acier");
  });

  it("nouvelle pièce → la liste revient au début ; même pièce → la photo en cours reste", () => {
    expect(gallery).toContain("const pieceKey = matchId ?? fallbackUri;");
    expect(gallery).toMatch(/useLayoutEffect\(\(\) => \{\s*offset\.current = 0;\s*listRef\.current\?\.scrollToOffset\(\{ offset: 0, animated: false \}\);\s*\}, \[pieceKey\]\);/);
    expect(gallery).toContain("const live = position.key === pieceKey ? position : firstPosition(pieceKey);");
  });

  it("VoiceOver : réglable avec « Photo 2 sur 5 », plein écran sur la photo en cours ; site : flèches", () => {
    expect(gallery).toContain("carouselFrameAccessibility(web, label, positionText)");
    expect(gallery).toContain("t.carousel.position(current + 1, count)");
    expect(gallery).toContain("<ImageViewer hdUri={viewed.hdUri} fallbackUri={viewed.fallbackUri}");
    expect(gallery).toContain("accessibilityLabel={t.carousel.previous}");
    expect(gallery).toContain("accessibilityLabel={t.carousel.next}");
    // Sans galerie : aucune propriété d'accessibilité à elle (l'image se lit comme avant).
    expect(gallery).toMatch(/const a11y = shown\s*\?/);
  });

  it("statistiques : un seul événement, sans aucune propriété, documenté", () => {
    expect(ANALYTICS_EVENTS.piece_gallery_swiped).toEqual({});
    expect(sanitizeProps("piece_gallery_swiped", { url: shop("a"), merchant: "Boutique", count: 3 })).toEqual({});
    expect(gallery).toContain('track("piece_gallery_swiped");');
    expect(read("STATISTIQUES.md")).toContain("**`piece_gallery_swiped`**");
  });
});
