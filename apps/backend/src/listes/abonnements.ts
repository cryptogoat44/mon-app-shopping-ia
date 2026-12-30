// ABONNEMENTS EN VENTE — liste que le fondateur peut faire compléter.
//
// À quoi elle sert : l'App Store dit au serveur quel PRODUIT a été acheté ;
// cette liste dit quelle formule ce produit ouvre. Les prix ne sont PAS ici :
// ils se règlent dans App Store Connect, et l'app affiche ceux de l'App Store.
// Les quotas ne sont pas ici non plus : ils se règlent dans la table
// formula_settings de la base (migration 0063).
//
// Règles :
// 1. « produit » : le numéro du produit, recopié tel quel d'App Store Connect
//    (« Identifiant du produit »). Il ne change plus jamais une fois créé.
// 2. « formule » : « video » ou « miroir », rien d'autre.
// 3. Le premier produit d'une formule est celui que l'app propose à l'achat.
// 4. Produit retiré de la vente : laisser sa ligne tant que des abonnés l'ont
//    encore, sinon leurs renouvellements ne seraient plus reconnus. Un produit
//    qui le remplace se place au-dessus.
// 5. Les deux produits sont dans le MÊME groupe d'abonnements, sinon une
//    personne pourrait payer les deux à la fois.
//
// Les étapes dans App Store Connect : SETUP.md, « Abonnements ».

export interface ProduitAbonnement {
  produit: string;
  formule: "video" | "miroir";
}

export const ABONNEMENTS: readonly ProduitAbonnement[] = [
  { produit: "spotto.video.mensuel", formule: "video" },
  { produit: "spotto.miroir.mensuel", formule: "miroir" },
];
