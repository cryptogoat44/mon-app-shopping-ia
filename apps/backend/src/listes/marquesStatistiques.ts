// MARQUES RECONNUES PAR LES STATISTIQUES — liste que le fondateur peut modifier lui-même.
//
// À quoi elle sert : dans les tendances (lib/usageStats/), le serveur écrit la
// marque d'une pièce seulement quand elle est dans cette liste ou dans les
// maisons de luxe (src/listes/secondeMainDeLuxe.ts, déjà comptées : ne pas les
// recopier ici). Une marque absente n'est pas perdue : la pièce est comptée,
// sans marque.
//
// La règle : la marque est retenue si le lien mène à son site officiel, ou si
// le titre de la boutique la nomme en entier (« Levi's 501 »). Deux marques
// dans le même titre, ou un doute : aucune.
//
// Comment ajouter une marque : une ligne, entre guillemets droits.
//   { nom: "Sézane", adresses: ["sezane.com"] },
// - nom : tel qu'il s'affichera dans les tendances ;
// - adresses : ses sites officiels, sans « https:// » ni « www. », un par pays ;
// - aussi (facultatif) : ses autres noms exacts ;
// - sauf (facultatif) : d'autres marques qui contiennent son nom ;
// - siteRequis: true quand son nom est aussi un mot courant ou un prénom
//   (« Mango », « Jules ») : seul son site officiel compte alors.
// Une ligne qui commence par // est une note : elle ne compte pas.
// Les tests (tests/statistiquesUsage.test.ts) vérifient l'écriture.
import type { MaisonDeLuxe } from "./secondeMainDeLuxe.js";

// Jamais ici : une marque de lingerie, de grossesse, de vêtement religieux ou médical (Etam, Oysho…). Ses pièces ne sont
// pas notées du tout : src/listes/piecesJamaisNotees.ts.
export const MARQUES_STATISTIQUES: readonly MaisonDeLuxe[] = [
  // Mode
  { nom: "Zara", adresses: ["zara.com"], sauf: ["Zara Home"] },
  { nom: "H&M", adresses: ["hm.com"], siteRequis: true },
  { nom: "Mango", adresses: ["mango.com"], siteRequis: true },
  { nom: "Uniqlo", adresses: ["uniqlo.com"] },
  { nom: "COS", adresses: ["cos.com"], siteRequis: true },
  { nom: "Arket", adresses: ["arket.com"] },
  { nom: "& Other Stories", adresses: ["stories.com"] },
  { nom: "Massimo Dutti", adresses: ["massimodutti.com"] },
  { nom: "Bershka", adresses: ["bershka.com"] },
  { nom: "Pull&Bear", adresses: ["pullandbear.com"], aussi: ["Pull and Bear"] },
  { nom: "Stradivarius", adresses: ["stradivarius.com"] },
  { nom: "Primark", adresses: ["primark.com"] },
  { nom: "Kiabi", adresses: ["kiabi.com"] },
  { nom: "Celio", adresses: ["celio.com"] },
  { nom: "Jules", adresses: ["jules.com"], siteRequis: true },
  { nom: "Promod", adresses: ["promod.fr"] },
  { nom: "Sézane", adresses: ["sezane.com"] },
  { nom: "ba&sh", adresses: ["ba-sh.com"] },
  { nom: "Maje", adresses: ["maje.com"] },
  { nom: "Sandro", adresses: ["sandro-paris.com"], siteRequis: true },
  { nom: "Claudie Pierlot", adresses: ["claudiepierlot.com"] },
  { nom: "Isabel Marant", adresses: ["isabelmarant.com"] },
  { nom: "Jacquemus", adresses: ["jacquemus.com"] },
  { nom: "Rouje", adresses: ["rouje.com"] },
  { nom: "Petit Bateau", adresses: ["petit-bateau.fr"] },
  { nom: "Lacoste", adresses: ["lacoste.com"] },
  { nom: "Levi's", adresses: ["levi.com"], aussi: ["Levis"] },
  { nom: "Ralph Lauren", adresses: ["ralphlauren.fr"] },
  { nom: "Tommy Hilfiger", adresses: ["tommy.com"], aussi: ["Tommy Jeans"] },
  { nom: "Calvin Klein", adresses: ["calvinklein.fr"] },

  // Sport
  { nom: "Nike", adresses: ["nike.com"] },
  { nom: "adidas", adresses: ["adidas.fr", "adidas.com"] },
  { nom: "Puma", adresses: ["puma.com"] },
  { nom: "New Balance", adresses: ["newbalance.fr"] },
  { nom: "Converse", adresses: ["converse.com"] },
  { nom: "Vans", adresses: ["vans.fr"] },
  { nom: "ASICS", adresses: ["asics.com"] },
  { nom: "Salomon", adresses: ["salomon.com"] },
  { nom: "The North Face", adresses: ["thenorthface.fr", "thenorthface.com"], aussi: ["North Face"] },
  { nom: "Patagonia", adresses: ["patagonia.com"] },
];
