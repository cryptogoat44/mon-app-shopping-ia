// Consigne donnée à Decart avec l'image de la pièce (vidéo et direct) : en
// anglais, 20 à 30 mots, sur le modèle conseillé par Decart (« Substitute the
// current top with… »). La zone du corps vient du nom de la pièce ; le nom
// lui-même n'y entre jamais (il vient d'une boutique : rien ne doit pouvoir
// s'y glisser comme une consigne).
import { sameWord, wordsOf } from "./wornPiece.js";

/** Dans l'ordre où elles l'emportent : une « robe chemise » est une robe, une
 * « veste de costume » une veste, une « chemise en jean » un haut. */
const AREAS: readonly { area: string; garment: string; words: readonly string[] }[] = [
  { area: "outfit", garment: "outfit", words: ["ensemble", "combinaison", "jumpsuit", "salopette", "overall", "combishort", "pyjama"] },
  { area: "outfit", garment: "dress", words: ["robe", "dress", "gown"] },
  { area: "outer layer", garment: "jacket", words: ["manteau", "coat", "veste", "jacket", "blazer", "blouson", "bomber", "doudoune", "puffer", "parka", "trench", "caban", "cape", "poncho"] },
  { area: "bottoms", garment: "skirt", words: ["jupe", "skirt"] },
  { area: "top", garment: "top", words: ["haut", "top", "chemise", "shirt", "tshirt", "tee", "chemisier", "blouse", "pull", "sweater", "jumper", "pullover", "cardigan", "gilet", "sweat", "sweatshirt", "hoodie", "polo", "debardeur", "tank", "tunique"] },
  { area: "bottoms", garment: "pants", words: ["pantalon", "trouser", "pant", "jean", "legging", "chino", "jogging", "jogger", "cargo"] },
  { area: "bottoms", garment: "shorts", words: ["short", "bermuda", "pantacourt"] },
  { area: "outfit", garment: "outfit", words: ["costume", "tailleur", "suit", "survetement", "tracksuit"] },
];

/** La consigne pour cette pièce ; un haut quand le nom ne dit rien de plus précis. */
export function garmentPrompt(name: string | null | undefined): string {
  const words = wordsOf(name ?? "");
  const found = AREAS.find((area) => area.words.some((expected) => words.some((word) => sameWord(word, expected))));
  const { area, garment } = found ?? { area: "top", garment: "top" };
  return `Substitute the current ${area} with the ${garment} shown in the reference image, matching its color, fabric, pattern and cut. Keep the person, the pose and the background unchanged.`;
}
