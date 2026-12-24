import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { __resetWishlistCache, cachedWishlist, forgetWishlist, keepWishlist } from "../src/lib/wishlist-cache";

// Build 11 (point 8, décision du fondateur du 14 décembre 2026) : Profil › Envies, changer de puce (« Toutes »,
// « Montres »…) remontrait un squelette et une roue pendant 2 s à chaque fois. Les puces déjà vues s'affichent
// tout de suite, relues sans bruit derrière ; le squelette, seulement à la toute première lecture.
const page = (...ids: string[]) => ({ items: ids.map((id) => ({ id })), nextCursor: null });

describe("les envies déjà lues, gardées en mémoire (lib/wishlist-cache.ts)", () => {
  beforeEach(() => __resetWishlistCache());

  it("chaque puce garde sa dernière lecture ; une puce jamais lue : rien (le squelette)", () => {
    expect(cachedWishlist("moi", null)).toBeNull();
    keepWishlist("moi", null, page("a", "b"));
    keepWishlist("moi", "montres", page("b"));
    expect(cachedWishlist("moi", null)).toEqual(page("a", "b"));
    expect(cachedWishlist("moi", "montres")).toEqual(page("b"));
    expect(cachedWishlist("moi", "sacs")).toBeNull();
    keepWishlist("moi", "montres", page("b", "c"));
    expect(cachedWishlist("moi", "montres")).toEqual(page("b", "c"));
  });

  it("refusé : les envies d'un compte montrées à un autre ; un autre compte efface tout ce qui était gardé", () => {
    keepWishlist("moi", null, page("a"));
    expect(cachedWishlist("autre", null)).toBeNull();
    keepWishlist("autre", "montres", page("z"));
    expect(cachedWishlist("moi", null)).toBeNull();
    expect(cachedWishlist("autre", "montres")).toEqual(page("z"));
    // Sans compte : rien de gardé, rien de rendu.
    keepWishlist(null, null, page("x"));
    expect(cachedWishlist(null, null)).toBeNull();
  });

  it("une collection supprimée : sa liste gardée aussi", () => {
    keepWishlist("moi", "montres", page("b"));
    forgetWishlist("moi", "montres");
    expect(cachedWishlist("moi", "montres")).toBeNull();
  });

  it("rien n'est écrit sur l'appareil", () => {
    const source = readFileSync(join(__dirname, "../src/lib/wishlist-cache.ts"), "utf8");
    expect(source).not.toMatch(/AsyncStorage|localStorage|SecureStore/);
  });
});

describe("Profil › Envies : une puce déjà vue s'affiche tout de suite", () => {
  const panel = readFileSync(join(__dirname, "../src/components/wishlist-panel.tsx"), "utf8");

  it("à l'ouverture et au changement de puce : la liste gardée, sinon rien (squelette) ; relue derrière", () => {
    // Croquis 40 (16 décembre 2026) : la puce Collections d'Enregistrements attend sa première collection (squelette) ;
    // ailleurs, toutes les envies gardées s'affichent tout de suite.
    // Croquis 57 (16 décembre 2026) : la puce Collections ouverte sur une collection donnée (une carte de la rangée « Mes
    // collections ») affiche tout de suite ce qui en est gardé.
    // Version 6 : une collection a son propre écran (`place="collection"`) ; même règle.
    expect(panel).toContain('const inOneCollection = place === "collection";');
    expect(panel).toContain("inOneCollection ? (initialCollectionId ? cachedWishlist<WishlistItem>(userId, initialCollectionId) : null) : cachedWishlist<WishlistItem>(userId, null)");
    const choose = panel.slice(panel.indexOf("function choose("), panel.indexOf("function changeSort("));
    // Sans plus aucune collection, cet écran n'affiche jamais toutes les envies.
    expect(choose).toContain("setList(inOneCollection && collectionId === null ? null : cachedWishlist<WishlistItem>(userId, collectionId));");
    expect(choose).not.toContain("setList(null);");
    // La relecture garde la liste affichée jusqu'à la fin, puis la garde pour la puce.
    expect(panel).toContain("onFirstPage: (page) => setList((current) => current ?? page),");
    expect(panel).toContain("keepWishlist(userId, selectedKey, all);");
    // Relecture en échec : les envies affichées restent, le message s'ajoute.
    expect(panel).toContain("setList((current) => current ?? { items: [], nextCursor: null });");
    // Le squelette : seulement sans aucune liste.
    expect(panel).toContain("const loading = list === null;");
    expect(panel).toContain("forgetWishlist(userId, id);");
  });
});
