// SITES DE GROS — liste que le fondateur peut modifier lui-même.
//
// À quoi elle sert : les propositions de ces sites ne sont JAMAIS montrées aux
// membres. On n'y achète pas une pièce : on y commande en grande quantité à
// une usine, ou il faut être un commerce inscrit (décision du fondateur du
// 30 décembre 2026 : « des sites qui permettent l'achat », pas « un truc qu'on
// pouvait commander en grosse quantité, une sorte d'usine »).
//
// Ce qui n'y est PAS, exprès :
// - AliExpress vend à l'unité, à tout le monde : il reste dans les résultats ;
//   ses pages de recherche sont rangées à la fin (src/lib/listingPage.ts) ;
// - un site de gros inconnu de cette liste est reconnu sur sa page, quand elle
//   le dit clairement (src/lib/wholesalePage.ts).
//
// Comment ajouter ou retirer un site :
// 1. Un site par ligne : son adresse, sans « https:// » ni « www. », en
//    minuscules, entre guillemets droits, suivie d'une virgule.
//    Exemple :   "site-de-gros-exemple.com",
// 2. Les sous-domaines sont compris : "exemple.com" vaut aussi pour
//    fr.exemple.com.
// 3. Une ligne qui commence par // est une note : elle ne compte pas.
// Les tests (pnpm run test:hors-base, dans apps/backend) vérifient
// l'écriture de chaque adresse.
export const SITES_DE_GROS: readonly string[] = [
  // Usines et fournisseurs, commandes en quantité (vérifiés le 30 décembre 2026).
  "alibaba.com",
  "1688.com",
  "made-in-china.com",
  "globalsources.com",
  "indiamart.com",
  "tradeindia.com",
  "exportersindia.com",
  "ec21.com",

  // Vente en gros aux boutiques et aux revendeurs (vérifiés le 30 décembre 2026 ;
  // Faire : écarté depuis septembre 2026).
  "faire.com",
  "ankorstore.com",
  "orderchamp.com",
  "creoate.com",
  "joor.com",
  "nuorder.com",
  "fashiongo.net",
  "parisfashionshops.com",
  "efashion-paris.com",
];
