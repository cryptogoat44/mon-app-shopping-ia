import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Retour du fondateur du 30 décembre 2026 : « parfois le lien qu'on a retenu ne renvoie pas vers la pièce directement ».
// Une annonce retirée par la boutique renvoie vers une page de liste. L'iPhone donne l'adresse d'arrivée ; la fiche le
// dit, et propose « Retrouver cette pièce » avec la photo gardée. Boutiques et liens inventés.
const { platform, native, storage } = vi.hoisted(() => ({
  platform: { OS: "ios" },
  native: { open: vi.fn() },
  storage: new Map<string, string>(),
}));
vi.mock("react-native", () => ({ Platform: platform }));
vi.mock("expo", () => ({ requireOptionalNativeModule: (name: string) => (name === "ShopBrowser" ? native : null) }));
vi.mock("expo-web-browser", () => ({ openBrowserAsync: vi.fn(async () => ({ type: "cancel" })) }));
vi.mock("@react-native-async-storage/async-storage", () => ({
  default: { getItem: async (key: string) => storage.get(key) ?? null, setItem: async (key: string, value: string) => void storage.set(key, value), removeItem: async (key: string) => void storage.delete(key) },
}));
vi.mock("../src/lib/api", async () => ({ ApiError: (await import("../src/lib/api-error")).ApiError, trackProductMatchClick: vi.fn(async () => ({ url: "" })), prepareSearch: vi.fn(), recordVideoSpot: vi.fn(), runSearch: vi.fn(), fetchSearch: vi.fn() }));
vi.mock("../src/lib/error-tracking", () => ({ reportUnexpectedError: vi.fn() }));
vi.mock("../src/lib/analytics", () => ({ track: vi.fn() }));
vi.mock("../src/lib/image-import", () => ({ prepareSharedPhoto: vi.fn() }));
vi.mock("../src/lib/video-frames", () => ({ discardLocalFile: vi.fn() }));

import * as WebBrowser from "expo-web-browser";
import { track } from "../src/lib/analytics";
import { startFindAgain } from "../src/lib/find-again";
import { createGoneListings, GONE_LISTINGS_KEY, GONE_LISTINGS_MAX, linkMark, parseGoneListings } from "../src/lib/gone-listings";
import { goneListings } from "../src/lib/gone-listings-store";
import { prepareSharedPhoto } from "../src/lib/image-import";
import { openMerchantLink } from "../src/lib/merchant-links";
import { pendingVideoLinks } from "../src/lib/pending-video-link-store";
import { shopArrival } from "../src/lib/shop-arrival";
import { getDraft } from "../src/lib/spot-draft";
import { redirectedToOtherPage } from "../../backend/src/lib/shopPage";

const read = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");
const sentElsewhere = (asked: string, arrived: string) => shopArrival(asked, arrived) === "elsewhere";
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("la boutique a-t-elle renvoyé ailleurs ?", () => {
  it("mêmes cas que le serveur (apps/backend/tests/shopPage.test.ts, « redirection »)", () => {
    expect(sentElsewhere("https://shop.example/products/veste-a", "https://www.shop.example/collections/vestes")).toBe(true);
    expect(sentElsewhere("https://shop.example/products/veste-a", "https://shop.example/")).toBe(true);
    expect(sentElsewhere("https://shop.example/products/veste-a", "https://www.shop.example/fr/products/veste-a/?v=1")).toBe(false);
    expect(sentElsewhere("https://shop.example/veste-a.html", "https://shop.example/fr-fr/veste-a.html")).toBe(false);
    expect(sentElsewhere("https://go.redirect.example/r?u=1", "https://shop.example/products/veste-b")).toBe(false);
  });

  it("une annonce retirée : la page de la référence, du modèle, du rayon, de la recherche", () => {
    const ad = "https://www.montres.example/marque/modele-date-cadran-rubis--id40123456.htm";
    for (const page of ["/marque/ref-118238.htm", "/marque/modele-date--mod25.htm", "/marque/index.htm", "/search/index.htm?query=modele"]) {
      expect(sentElsewhere(ad, `https://www.montres.example${page}`), page).toBe(true);
    }
    expect(sentElsewhere("https://shop.example/femme/robes/robe-lin-12345678.html", "https://shop.example/femme/robes")).toBe(true);
    expect(sentElsewhere("https://shop.example/fr/products/robe-lin", "https://shop.example/fr")).toBe(true);
    expect(sentElsewhere("https://shop.example/fr/products/robe-lin", "https://shop.example/en/collections")).toBe(true);
  });

  it("refusé : un simple changement de langue ou de pays du même site", () => {
    const piece = "https://shop.example/fr/produits/robe-lin";
    for (const page of ["https://shop.example/en/products/linen-dress", "https://shop.example/en/produits/robe-lin", "https://shop.example/us", "https://shop.example/us/en", "https://shop.example/en-us/", "https://shop.co.uk/", "https://us.shop.example/"]) {
      expect(sentElsewhere(piece, page), page).toBe(false);
    }
    // Sans langue au départ, l'accueil d'un pays : la boutique a choisi le pays, elle n'a rien dit de la pièce.
    expect(sentElsewhere("https://shop.example/products/robe-lin", "https://shop.example/en_US")).toBe(false);
  });

  it("refusé : une étape du chemin (connexion, contrôle, choix du pays), jamais une arrivée", () => {
    const ad = "https://shop.example/items/1234567890-robe-lin";
    for (const page of ["/login", "/sign-in?next=1", "/session-refresh?ref=1", "/splashui/captcha", "/checkpoint/verify", "/cookie-consent", "/choose?returnUrl=%2Fitems%2F1234567890-robe-lin"]) {
      expect(sentElsewhere(ad, `https://shop.example${page}`), page).toBe(false);
    }
  });

  it("refusé : la même annonce sous un autre titre, une fiche renommée", () => {
    expect(sentElsewhere("https://shop.example/items/1234567890", "https://shop.example/items/1234567890-robe-lin")).toBe(false);
    expect(sentElsewhere("https://shop.example/listing/1234567890/robe-lin", "https://shop.example/listing/1234567890/robe-lin-ecru")).toBe(false);
    expect(sentElsewhere("https://shop.example/products/robe-lin-ecru", "https://shop.example/products/robe-lin-ecru-2")).toBe(false);
    // Une tout autre fiche : la pièce n'est plus là.
    expect(sentElsewhere("https://shop.example/products/robe-lin-ecru", "https://shop.example/products/sac-cuir-noir")).toBe(true);
  });

  it("jamais plus sévère que le serveur : ce qu'il tient pour la même page l'est ici aussi", () => {
    const paths = ["/", "/fr", "/fr/products/robe-lin", "/products/robe-lin", "/products/sac-noir", "/collections/robes", "/collections/ete/products/robe-lin", "/robe-lin.html", "/fr-fr/robe-lin.html", "/items/1234567890", "/items/1234567890-robe", "/marque/index.htm"];
    const links = ["https://shop.example", "https://www.shop.example", "https://autre.example"].flatMap((host) => paths.map((path) => host + path));
    for (const asked of links) for (const arrived of links) if (!redirectedToOtherPage(asked, arrived)) expect(sentElsewhere(asked, arrived), `${asked} → ${arrived}`).toBe(false);
  });

  it("refusé : une adresse illisible, ou un lien qui ne désignait aucune pièce", () => {
    expect(sentElsewhere("pas une adresse", "https://shop.example/")).toBe(false);
    expect(sentElsewhere("https://shop.example/", "https://shop.example/collections/robes")).toBe(false);
  });
});

describe("ce que le téléphone retient", () => {
  const memory = (seed: string | null = null) => {
    let value = seed;
    return { getItem: async () => value, setItem: async (_key: string, next: string) => void (value = next), value: () => value };
  };
  const AD = "https://shop.example/items/1234567890-robe-lin";

  it("une envie à soi est gardée ; le lien d'une amie, le temps de la visite ; jamais une adresse écrite", async () => {
    const disk = memory();
    const store = createGoneListings(disk);
    store.note(AD, true, true);
    store.note(`${AD}-amie`, true, false);
    await settled();
    expect([store.isGone(AD), store.isGone(`${AD}-amie`)]).toEqual([true, true]);
    expect(disk.value()).toBe(JSON.stringify([linkMark(AD)]));
    expect(disk.value()).not.toContain("shop.example");

    // L'app rouverte : l'envie à soi seulement.
    const next = createGoneListings(disk);
    const heard = vi.fn();
    next.subscribe(heard);
    await settled();
    expect(heard).toHaveBeenCalledTimes(1);
    expect([next.isGone(AD), next.isGone(`${AD}-amie`)]).toEqual([true, false]);
  });

  it("rouverte et bien arrivée : oubliée, même apprise avant la lecture du téléphone", async () => {
    const disk = memory(JSON.stringify([linkMark(AD), "abc"]));
    const store = createGoneListings(disk);
    store.note(AD, false, true);
    store.subscribe(() => {});
    await settled();
    expect(store.isGone(AD)).toBe(false);
    expect(disk.value()).toBe(JSON.stringify(["abc"]));
  });

  it("bornée, et un stockage illisible ou en panne ne bloque rien", async () => {
    expect(parseGoneListings("{")).toEqual([]);
    expect(parseGoneListings(JSON.stringify(["abc", 3, "https://shop.example", null]))).toEqual(["abc"]);
    expect(parseGoneListings(JSON.stringify(Array.from({ length: 300 }, (_, i) => i.toString(36))))).toHaveLength(GONE_LISTINGS_MAX);
    const broken = createGoneListings({ getItem: () => Promise.reject(new Error("panne")), setItem: () => Promise.reject(new Error("panne")) });
    broken.note(AD, true, true);
    await settled();
    expect(broken.isGone(AD)).toBe(true);
  });

  it("deux liens voisins n'ont jamais la même empreinte", () => {
    const marks = new Set(Array.from({ length: 5000 }, (_, i) => linkMark(`https://shop.example/items/${i}`)));
    expect(marks.size).toBe(5000);
  });
});

describe("l'ouverture de la boutique", () => {
  let n = 0;
  const link = () => `https://shop.example/items/${7000000 + n++}-robe-lin`;
  beforeEach(() => {
    native.open.mockReset();
    vi.mocked(WebBrowser.openBrowserAsync).mockClear();
    storage.clear();
  });

  it("par notre écran Safari ; renvoyée vers une liste : l'annonce n'est plus en ligne", async () => {
    const url = link();
    native.open.mockResolvedValue({ type: "cancel", loaded: true, redirectedTo: "https://shop.example/catalog/robes" });
    expect(await openMerchantLink({ url, context: "wishlist" })).toEqual({ blocked: false });
    expect(native.open).toHaveBeenCalledWith(url);
    expect(WebBrowser.openBrowserAsync).not.toHaveBeenCalled();
    expect(goneListings.isGone(url)).toBe(true);
    await settled();
    expect(storage.get(GONE_LISTINGS_KEY)).toContain(linkMark(url));
  });

  it("le lien d'une amie : connu le temps de la visite, rien d'écrit sur le téléphone", async () => {
    const url = link();
    native.open.mockResolvedValue({ type: "cancel", loaded: true, redirectedTo: "https://shop.example/catalog/robes" });
    await openMerchantLink({ url, context: "received" });
    await settled();
    expect(goneListings.isGone(url)).toBe(true);
    expect(storage.has(GONE_LISTINGS_KEY)).toBe(false);
  });

  it("chargée sans être renvoyée : en ligne ; fermée avant d'avoir chargé : rien n'est appris", async () => {
    const url = link();
    goneListings.note(url, true, false);
    native.open.mockResolvedValue({ type: "cancel", loaded: false });
    await openMerchantLink({ url, context: "received" });
    expect(goneListings.isGone(url)).toBe(true);
    native.open.mockResolvedValue({ type: "cancel", loaded: true });
    // Une autre proposition ouvre le même lien (le garde-fou des deux secondes suit la proposition).
    await openMerchantLink({ url, matchId: "autre", context: "received" });
    expect(goneListings.isGone(url)).toBe(false);
  });

  it("arrivée douteuse (contrôle, connexion, autre pays) : ce qu'on savait ne change pas", async () => {
    const url = link();
    goneListings.note(url, true, false);
    native.open.mockResolvedValue({ type: "cancel", loaded: true, redirectedTo: "https://shop.example/captcha" });
    await openMerchantLink({ url, context: "received" });
    expect(goneListings.isGone(url)).toBe(true);
    // La même annonce sous un autre titre, elle, est bien là.
    native.open.mockResolvedValue({ type: "cancel", loaded: true, redirectedTo: `${url}-ecru` });
    await openMerchantLink({ url, matchId: "titre", context: "received" });
    expect(goneListings.isGone(url)).toBe(false);
  });

  it("lien affilié : l'arrivée est comparée au lien de la pièce, jamais au service de redirection", async () => {
    const url = "https://reseau.example/clic?id=1";
    const pieceUrl = "https://shop.example/items/99887766-robe-lin";
    native.open.mockResolvedValue({ type: "cancel", loaded: true, redirectedTo: "https://shop.example/items/99887766-robe-lin?src=1" });
    await openMerchantLink({ url, pieceUrl, context: "wishlist" });
    expect(goneListings.isGone(pieceUrl)).toBe(false);
    native.open.mockResolvedValue({ type: "cancel", loaded: true, redirectedTo: "https://shop.example/catalog/robes?src=1" });
    await openMerchantLink({ url, pieceUrl, matchId: "m", context: "wishlist" });
    // Gardé sous le lien de la pièce : le lien affilié change chaque mois.
    expect(goneListings.isGone(pieceUrl)).toBe(true);
    expect(goneListings.isGone(url)).toBe(false);
  });
});

describe("« Retrouver cette pièce »", () => {
  it("repart de la photo gardée, la plus nette qui se lit, jamais associée à une vidéo en attente", async () => {
    await pendingVideoLinks.hold({ url: "https://www.tiktok.com/@exemple/video/7000000000000000001", platform: "tiktok" });
    vi.mocked(prepareSharedPhoto).mockResolvedValueOnce({ kind: "unavailable" }).mockResolvedValueOnce({ kind: "picked", uri: "file:///photo.jpg", width: 800, height: 1000 });
    expect(await startFindAgain([null, "https://img.example/grande.jpg", "https://img.example/petite.jpg"])).toBe(true);
    expect(vi.mocked(prepareSharedPhoto).mock.calls.map((call) => call[0])).toEqual(["https://img.example/grande.jpg", "https://img.example/petite.jpg"]);
    expect(getDraft()).toMatchObject({ localImageUri: "file:///photo.jpg", imageSize: { width: 800, height: 1000 }, video: null, searchId: null });
    expect(getDraft()?.fromLibrary).toBeUndefined();
    expect(vi.mocked(track).mock.calls.at(-1)).toEqual(["journey_started", { entry: "photo_kept", link_platform: "none" }]);
  });

  it("aucune photo lisible : rien ne part", async () => {
    vi.mocked(track).mockClear();
    vi.mocked(prepareSharedPhoto).mockReset().mockResolvedValue({ kind: "unavailable" });
    expect(await startFindAgain(["https://img.example/a.jpg", "https://img.example/a.jpg", null])).toBe(false);
    expect(prepareSharedPhoto).toHaveBeenCalledTimes(1);
    expect(track).not.toHaveBeenCalled();
  });

  it("sur chaque fiche : la phrase et le bouton, et le lien d'origine toujours là, en second", () => {
    const wish = read("app/(app)/envie.tsx");
    expect(wish).toContain("const gone = useGoneListing(shopLink) && item?.inVault !== true;");
    expect(wish).toContain("primary={!gone}");
    // « Vous l'avez achetée ? » ne se demande pas d'une annonce retirée.
    expect(wish).toContain("(shopLink !== null && goneListings.isGone(shopLink))");
    // Jamais « disponible » au-dessus de « Cette annonce n'est plus en ligne. ».
    expect(wish).toContain("const stock = soldOut ? t.wishAlerts.stockNone : gone ? null : details.stock;");
    const friend = read("components/friend-shelf-grid.tsx");
    expect(friend).toContain("primary={!gone} externalIcon");
    for (const path of ["app/(app)/envie.tsx", "components/friend-shelf-grid.tsx", "components/received-pieces.tsx", "app/(app)/collection-ami.tsx", "app/(app)/pieces-echangees.tsx"]) {
      expect(read(path), path).toMatch(/\{gone \? \(?\s*<GoneListing/);
    }
  });
});

describe("le module de l'iPhone", () => {
  const swift = readFileSync(join(__dirname, "../modules/shop-browser/ios/ShopBrowserModule.swift"), "utf8");
  const code = swift.replace(/^\s*\/\/.*$/gm, "");

  it("le même écran qu'expo-web-browser avec ses réglages par défaut", () => {
    const options = readFileSync(join(__dirname, "../../../node_modules/expo-web-browser/ios/WebBrowserOptions.swift"), "utf8");
    // Une mise à jour d'Expo qui changerait ces défauts se voit ici.
    for (const line of ["var enableBarCollapsing: Bool = false", "var presentationStyle: PresentationStyle = .overFullScreen"]) expect(options).toContain(line);
    for (const line of ["configuration.barCollapsingEnabled = false", "configuration.entersReaderIfAvailable = false", "viewController.modalPresentationStyle = .overFullScreen", "viewController.dismissButtonStyle = .done"]) expect(code).toContain(line);
  });

  it("ne lit que l'adresse d'arrivée donnée par Apple : ni la page, ni la suite de la visite, aucun réseau", () => {
    expect(code).toContain("func safariViewController(_ controller: SFSafariViewController, initialLoadDidRedirectTo URL: URL)");
    expect(code).not.toMatch(/WKWebView|URLSession|evaluateJavaScript|UserDefaults|FileManager|activityItems|prewarm/);
  });

  it("module absent : expo-web-browser, exactement comme avant", () => {
    const links = read("lib/merchant-links.ts");
    expect(links).toMatch(/if \(!shopBrowser\) \{\s*await afterForeignScreen\(WebBrowser\.openBrowserAsync\(url\)\);\s*return;/);
    expect(read("lib/shop-browser.ts")).toContain('requireOptionalNativeModule<NativeShopBrowser>("ShopBrowser")');
    expect(read("lib/shop-browser.web.ts")).toContain("export const shopBrowser = null;");
  });
});
