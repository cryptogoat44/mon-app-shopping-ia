import { describe, expect, it } from "vitest";
import { chooseVaultCategory, vaultCategoryOf } from "../src/lib/vaultCategory.js";
import { USAGE_CATEGORIES } from "../src/lib/usageStats/pieceFacts.js";

// La catégorie d'une pièce achetée, lue dans les titres (30 décembre 2026) : plus rien à choisir dans l'app.
describe("vaultCategoryOf : le titre nomme la pièce", () => {
  it.each([
    ["Robe midi en satin", "clothing"],
    ["Men's puffer jacket black", "clothing"],
    ["Manteau long en laine", "clothing"],
    ["Bottines Chelsea en cuir", "shoes"],
    ["White leather sneakers", "shoes"],
    ["Sac à main en cuir bordeaux", "bags"],
    ["Valise cabine rigide", "bags"],
    ["Portefeuille en cuir", "accessories"],
    ["Lunettes de soleil papillon", "accessories"],
    ["Boucles d'oreilles dorées", "accessories"],
    ["Ceinture en cuir", "accessories"],
    ["Montre automatique 40 mm", "watches"],
    ["Lampe de chevet en laiton", "home"],
    ["Coussins en lin", "home"],
    ["Table basse en noyer", "home"],
  ])("%s → %s", (title, category) => expect(vaultCategoryOf(title)).toBe(category));

  it("rien de reconnu : null", () => {
    for (const title of ["", "Nike Dunk Low", "Objet sans nom"]) expect(vaultCategoryOf(title), title).toBeNull();
  });

  it("une pièce portée passe avant un mot de la maison (« Pull motif tapis »)", () => {
    expect(vaultCategoryOf("Pull motif tapis")).toBe("clothing");
  });
});

describe("chooseVaultCategory : l'avis des autres titres de la recherche", () => {
  it("permis : deux titres d'accord, et plus de la moitié de ceux qui disent quelque chose", () => {
    expect(chooseVaultCategory("Nike Dunk Low", ["Baskets Nike", "Nike sneakers", "Nike Dunk"])).toBe("shoes");
  });
  it("refusé : un seul titre, ou des avis partagés → « Autre »", () => {
    expect(chooseVaultCategory("Nike Dunk Low", ["Baskets Nike"])).toBe("other");
    expect(chooseVaultCategory("Ensemble", ["Robe noire", "Robe rouge", "Sac noir", "Sac rouge"])).toBe("other");
  });
  it("le titre de la pièce passe avant tous les autres", () => {
    expect(chooseVaultCategory("Sac en cuir", ["Baskets", "Baskets", "Baskets"])).toBe("bags");
  });
});

it("chaque sorte de pièce que Spotto connaît tombe au bon endroit (une nouvelle famille doit être placée ici)", () => {
  const placed = Object.fromEntries(Object.entries(USAGE_CATEGORIES).map(([name, words]) => [name, vaultCategoryOf(words[0]!)]));
  expect(placed).toEqual({
    "Pantalons et jeans": "clothing", "Vestes et manteaux": "clothing", Robes: "clothing", Jupes: "clothing", Shorts: "clothing", Chemises: "clothing",
    "T-shirts et hauts": "clothing", "Pulls et sweats": "clothing", Combinaisons: "clothing", "Costumes et tailleurs": "clothing", "Maillots de bain": "clothing",
    Survêtements: "clothing", Pyjamas: "clothing", "Chaussettes et collants": "clothing",
    Chaussures: "shoes", Sacs: "bags", Bagages: "bags", Montres: "watches",
    "Petite maroquinerie": "accessories", Ceintures: "accessories", "Écharpes et foulards": "accessories", "Chapeaux, casquettes et bonnets": "accessories",
    Lunettes: "accessories", Bijoux: "accessories", Gants: "accessories",
  });
});
