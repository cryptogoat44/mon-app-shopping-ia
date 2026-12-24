// Les photos du mur d'accueil et de l'exemple guidé (assets/images/mur). Licence CC BY 2.0 : on peut s'en servir dans
// l'app, à condition de nommer chaque auteur, de renvoyer vers la licence et la photo d'origine, et de dire qu'elle a été
// retouchée. Une photo ajoutée ou retirée du mur : la même ligne ici, dans l'ordre des fichiers (01 à 18), vérifié par
// tests/credits-photos.test.ts.

export const PHOTO_LICENSE_URL = "https://creativecommons.org/licenses/by/2.0/";

export type CreditedPiece =
  | "jacket"
  | "ankleBoots"
  | "tote"
  | "camisole"
  | "satchel"
  | "hat"
  | "necklace"
  | "scarf"
  | "tartanDress"
  | "pumps"
  | "sunglasses"
  | "coat"
  | "loafers"
  | "watch"
  | "clutch"
  | "brogues"
  | "handbag"
  | "travelBag";

export interface PhotoCredit {
  piece: CreditedPiece;
  author: string;
  url: string;
}

const flickr = (path: string) => `https://www.flickr.com/photos/${path}`;

export const PHOTO_CREDITS: readonly PhotoCredit[] = [
  { piece: "jacket", author: "THOR", url: flickr("geishaboy500/3535062839") },
  { piece: "ankleBoots", author: "Eselsmann™", url: flickr("eselsmann/8006549427") },
  { piece: "tote", author: "Abi Porter", url: flickr("vanillaandlaceblog/15772382986") },
  { piece: "camisole", author: "Marco", url: flickr("scatto_felino/6317621189") },
  { piece: "satchel", author: "JooJoobs.Etsy.com", url: flickr("96753330@N02/8915685423") },
  { piece: "hat", author: "Alan Levine", url: flickr("cogdog/5022746748") },
  { piece: "necklace", author: "Meaghan O'Malley", url: flickr("ohmeaghan/7235339556") },
  { piece: "scarf", author: "Martha W McQuade", url: flickr("uniform-studio/3231281499") },
  { piece: "tartanDress", author: "Vanessa Porter", url: flickr("thevelvetbird/8245239919") },
  { piece: "pumps", author: "Jamie Pfister", url: flickr("spokenstill/5641281554") },
  { piece: "sunglasses", author: "Anil Chudasama", url: flickr("anilchudasama01/16943006542") },
  { piece: "coat", author: "tuggletree", url: flickr("74119772@N04/13330643925") },
  { piece: "loafers", author: "SPERA.de Designerschuhe, Taschen und Accessoires", url: flickr("spera-designerschuhe/20690885650") },
  { piece: "watch", author: "nishantcm", url: flickr("35283821@N06/8310097718") },
  { piece: "clutch", author: "Stephanie King", url: flickr("fairtradedesigns/8496155762") },
  { piece: "brogues", author: "SPERA.de Designerschuhe, Taschen und Accessoires", url: flickr("spera-designerschuhe/16434124235") },
  { piece: "handbag", author: "Semio", url: flickr("30416691@N00/6181072336") },
  { piece: "travelBag", author: "Linusblanket17", url: flickr("linusblanket17/19612775502") },
];
