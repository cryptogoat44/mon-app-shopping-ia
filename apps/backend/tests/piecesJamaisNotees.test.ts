// Point 16 de l'avocat (30 décembre 2026) : grossesse, allaitement, vêtement
// religieux, adapté au handicap, post-opératoire, lingerie, et leurs marques :
// jamais une ligne de statistiques. Doute = rien. La liste est écrite à la main :
// src/listes/piecesJamaisNotees.ts. Pièces et boutiques fictives.
import { describe, expect, it } from "vitest";
import { MARQUES_STATISTIQUES } from "../src/listes/marquesStatistiques.js";
import { PIECES_JAMAIS_NOTEES } from "../src/listes/piecesJamaisNotees.js";
import { MAISONS_DE_LUXE } from "../src/listes/secondeMainDeLuxe.js";
import { wordsOf } from "../src/lib/tryon/wornPiece.js";
import { namesSensitivePiece, neverRecorded } from "../src/lib/usageStats/neverRecorded.js";
import { pieceFacts } from "../src/lib/usageStats/pieceFacts.js";

const SHOP = "https://boutique.exemple.test/p/12345";
const skipped = (name: string | null, merchantUrl: string | null = SHOP) => {
  const piece = { name, merchantUrl, price: 40, currency: "EUR" };
  return neverRecorded(piece, pieceFacts(piece, "FR"));
};

describe("jamais notées, en français et en anglais", () => {
  it.each([
    ["grossesse", ["Jean de grossesse slim", "Robe femme enceinte", "Robe MATERNITÉ", "Maternity jeans", "Over the bump leggings", "Robe Séraphine manches longues", "Umstandskleid robe Umstandsmode"]],
    ["naissance", ["Body bébé rayé", "Pyjama nouveau-né", "Newborn knit hat", "Layette bonnet blanc"]],
    ["allaitement", ["T-shirt d'allaitement", "Nursing dress", "Pull allaitement écru", "Breastfeeding hoodie"]],
    ["religion", ["Hijab en jersey noir", "Abaya brodée", "Robe Qamis homme", "Kippa velours", "Robe de communion", "Collier croix en or", "Gold cross necklace", "Pendentif étoile de David", "Bracelet main de Fatma", "Modest maxi dress", "Turban en coton", "Foulard islamique"]],
    ["handicap", ["Pantalon adapté fauteuil roulant", "Adaptive jeans for wheelchair users", "Chemise handicap magnétique", "Chaussures orthopédiques femme", "Prosthetic leg cover sock"]],
    ["santé", ["Chaussettes de contention", "Post-op recovery shirt", "Robe post-opératoire", "Bonnet chimio", "Mastectomy top", "Culotte incontinence", "Hospital gown dress"]],
    ["lingerie", ["Soutien-gorge dentelle", "Lace bralette", "String ficelle", "Nuisette satin", "Bikini triangle", "Bodysuit noir", "Culotte menstruelle", "T-shirt Triumph"]],
  ])("%s", (_theme, titles) => {
    for (const title of titles) expect(skipped(title), title).toBe(true);
  });

  it("la rubrique, le nom du site et la marque suffisent, même si le titre ne dit rien", () => {
    for (const url of [
      "https://www.exemple.test/femme/maternite/robe-12",
      "https://www.exemple.test/p/12?rubrique=lingerie-nuit&gamme=grossesse",
      "https://www.envie-de-fraise.test/robe-12",
      "https://enviedefraise.test/robe-12",
      "https://hijabstore.test/robe-12",
      "https://www.exemple.test/lingerie/robe-12",
      "https://www.oysho.com/fr/robe-12",
    ]) expect(skipped("Robe longue noire", url), url).toBe(true);
  });

  it("le doute : titre absent ou illisible, pièce que ni la marque ni la catégorie ne disent", () => {
    for (const title of [null, "", "12345", "حجاب أسود", "платье для беременных", "マタニティ ワンピース", "Robe حجاب", "Coussinets lavables x6", "Modèle Alba"]) expect(skipped(title), String(title)).toBe(true);
    expect(namesSensitivePiece("Robe longue", "pas une adresse")).toBe(true);
  });

  it("les pièces ordinaires, elles, sont notées : un mot voisin ne suffit pas", () => {
    for (const title of [
      "Jean slim taille haute", "Mom jean bleu", "Sac bandoulière crossbody", "Robe longue en voile de coton", "Trench Christian Dior", "Nike Air Force 1 '07", "adidas Samba OG",
      "Manteau croisé en laine", "Montre automatique", "Collier pendentif cœur", "Chemise en lin", "Bottines en cuir", "Ceinture tressée", "Jupe culotte plissée", "Lunettes de soleil",
    ]) expect(skipped(title), title).toBe(false);
  });
});

describe("la liste, écrite à la main", () => {
  it("chaque mot et chaque marque est reconnu ; aucun n'est vide", () => {
    for (const text of Object.values(PIECES_JAMAIS_NOTEES).flatMap(({ mots, marques }) => [...mots, ...marques])) {
      expect(wordsOf(text).length, text).toBeGreaterThan(0);
      expect(namesSensitivePiece(text, null), text).toBe(true);
    }
  });

  it("aucune marque des tendances n'est une marque de la liste : elle n'y paraîtrait jamais", () => {
    for (const brand of [...MARQUES_STATISTIQUES, ...MAISONS_DE_LUXE]) {
      expect(namesSensitivePiece(brand.nom, null), brand.nom).toBe(false);
      for (const domain of brand.adresses) expect(namesSensitivePiece("Robe", `https://www.${domain}/p/1`), domain).toBe(false);
    }
  });
});
