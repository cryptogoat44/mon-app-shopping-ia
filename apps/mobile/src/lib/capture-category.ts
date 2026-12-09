// Build 9, lot « recherche précise » (essai Google Lens du 8 décembre 2026 : « sac » envoyé avec l'image fait remonter
// le bon sac). Des mots qu'iOS joint à une capture de sa recherche d'image (au plus 5, gardés sur le téléphone :
// visual-search-link.ts), l'app déduit UNE catégorie d'une liste fermée (LENS_CATEGORY_IDS, types partagés). Seule
// cette catégorie peut partir avec l'image (champ « category », interrupteur CAPTURE_CATEGORY_SENT, éteint) ; les mots
// eux-mêmes ne sortent jamais de ce fichier. Logique pure, testée. Imports relatifs : fichier testé par vitest.
import { LENS_CATEGORY_IDS, isLensCategory, type CropRect, type LensCategory } from "@monapp/shared-types";
import { CAPTURE_CATEGORY_SENT } from "./spot-flags";
import type { VisualCaptureFacts } from "./visual-search-link";

/** Les mots d'iOS reconnus pour chaque catégorie. iOS les donne surtout en anglais (en-tête de
 * plugins/recherche-image/SpottoRechercheImage.swift) ; quelques formes françaises en plus. Écrits au singulier, sans
 * accents, un tiret à la place des espaces et apostrophes des mots français (la comparaison les ignore : « sac à main »
 * et « boucles d'oreilles » sont reconnus) ; le pluriel simple aussi (« bags », « dresses », « chaussures »), comme les
 * majuscules. Point de départ, à ajuster d'après les mots réels que montre la ligne de diagnostic de « Votre pièce »
 * (appui long). */
export const CATEGORY_WORDS: Readonly<Record<LensCategory, readonly string[]>> = {
  bag: ["bag", "handbag", "purse", "tote", "tote bag", "clutch", "backpack", "shoulder bag", "crossbody bag", "satchel", "sac", "sac-a-main", "pochette"],
  shoes: ["shoe", "sneaker", "boot", "heel", "high heels", "sandal", "loafer", "pump", "mule", "footwear", "chaussure", "basket", "botte", "escarpin"],
  dress: ["dress", "gown", "robe"],
  jacket: ["jacket", "blazer", "bomber jacket", "denim jacket", "jean jacket", "veste"],
  coat: ["coat", "overcoat", "trench coat", "parka", "manteau"],
  trousers: ["trousers", "pants", "slacks", "pantalon"],
  jeans: ["jeans", "denim jeans", "jean"],
  skirt: ["skirt", "jupe"],
  shorts: ["shorts", "short"],
  shirt: ["shirt", "blouse", "button-down shirt", "chemise", "chemisier"],
  top: ["top", "tank top", "camisole", "crop top", "haut", "debardeur"],
  tshirt: ["t-shirt", "tshirt", "tee", "tee shirt"],
  sweater: ["sweater", "jumper", "pullover", "cardigan", "hoodie", "sweatshirt", "knitwear", "pull", "gilet"],
  glasses: ["glasses", "sunglasses", "eyeglasses", "eyewear", "spectacles", "lunettes"],
  hat: ["hat", "beanie", "beret", "fedora", "bucket hat", "chapeau", "bonnet"],
  cap: ["cap", "baseball cap", "casquette"],
  jewelry: ["jewelry", "jewellery", "necklace", "ring", "earring", "bracelet", "pendant", "bijou", "bijoux", "collier", "bague", "boucle-d-oreille"],
  watch: ["watch", "wristwatch", "montre"],
  belt: ["belt", "ceinture"],
  scarf: ["scarf", "foulard", "echarpe"],
  swimwear: ["swimsuit", "bikini", "swimwear", "maillot-de-bain"],
};

/** Mots trop généraux, sans effet : ils ne désignent aucune pièce précise (« leather handbag » compte comme
 * « handbag »). Les couleurs aussi. */
export const IGNORED_WORDS: readonly string[] = [
  "clothing",
  "clothes",
  "apparel",
  "fashion",
  "outfit",
  "garment",
  "accessory",
  "accessories",
  "person",
  "people",
  "woman",
  "women",
  "man",
  "men",
  "girl",
  "boy",
  "model",
  "style",
  "textile",
  "fabric",
  "leather",
  "cotton",
  "black",
  "white",
  "grey",
  "gray",
  "brown",
  "beige",
  "red",
  "pink",
  "blue",
  "navy",
  "green",
  "yellow",
  "orange",
  "purple",
  "gold",
  "silver",
  "noir",
  "blanc",
  "gris",
  "marron",
  "rouge",
  "rose",
  "bleu",
  "vert",
  "jaune",
  "violet",
  "dore",
  "argente",
];

/** Minuscules, accents retirés, tout ce qui n'est ni lettre ni chiffre devient une espace (tiret, apostrophe,
 * ponctuation, caractères de contrôle), espaces resserrées. */
function normalized(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const tokensOf = (text: string): string[] => normalized(text).split(" ").filter((token) => token !== "");

const KNOWN_TOKENS: ReadonlySet<string> = new Set(LENS_CATEGORY_IDS.flatMap((category) => CATEGORY_WORDS[category].flatMap(tokensOf)));
const IGNORED: ReadonlySet<string> = new Set(IGNORED_WORDS.flatMap(tokensOf));

/** Pluriel simple : « heels » → « heel », « dresses » → « dress », seulement vers un mot connu (« glasses » reste). */
function singular(token: string): string {
  if (token.endsWith("s") && KNOWN_TOKENS.has(token.slice(0, -1))) return token.slice(0, -1);
  if (token.endsWith("es") && KNOWN_TOKENS.has(token.slice(0, -2))) return token.slice(0, -2);
  return token;
}

interface Phrase {
  tokens: readonly string[];
  length: number;
  category: LensCategory;
}

/** Tous les mots connus, du plus long au plus court : le plus long l'emporte (« t-shirt » avant « shirt »). */
const PHRASES: readonly Phrase[] = LENS_CATEGORY_IDS.flatMap((category) =>
  CATEGORY_WORDS[category].map((word) => {
    const tokens = tokensOf(word).map(singular);
    return { tokens, length: tokens.join(" ").length, category };
  })
).sort((a, b) => b.length - a.length);

/** Au-delà, un mot d'iOS (ou une liste) n'est plus lu : le Swift en garde 5 de 40 caractères. */
const WORDS_READ_MAX = 10;
const WORD_READ_MAX_LENGTH = 100;

/** Les catégories d'un mot d'iOS : chaque mot connu présent comme mot entier, le plus long d'abord ; un mot connu
 * contenu dans un plus long déjà trouvé ne compte pas (« t-shirt » ne donne jamais « shirt »). */
function categoriesOfWord(word: string): LensCategory[] {
  const tokens = tokensOf(word.slice(0, WORD_READ_MAX_LENGTH))
    .filter((token) => !IGNORED.has(token))
    .map(singular);
  const covered = tokens.map(() => false);
  const found: LensCategory[] = [];
  for (const phrase of PHRASES) {
    const size = phrase.tokens.length;
    for (let start = 0; start + size <= tokens.length; start += 1) {
      const span = covered.slice(start, start + size);
      if (span.some(Boolean) || !phrase.tokens.every((token, index) => tokens[start + index] === token)) continue;
      covered.fill(true, start, start + size);
      found.push(phrase.category);
    }
  }
  return found;
}

/** La catégorie que désignent les mots d'iOS : une seule trouvée → elle ; aucune, ou plusieurs (« dress » et « shoe »)
 * → null. Ne rend jamais autre chose qu'un identifiant de LENS_CATEGORY_IDS. */
export function categoryFromIosWords(words: readonly unknown[] | null | undefined): LensCategory | null {
  if (!Array.isArray(words)) return null;
  const found = new Set<LensCategory>();
  for (const word of words.slice(0, WORDS_READ_MAX)) {
    if (typeof word !== "string") continue;
    for (const category of categoriesOfWord(word)) found.add(category);
  }
  if (found.size !== 1) return null;
  const [only] = [...found];
  return isLensCategory(only) ? only : null;
}

/** Marge sur chaque bord pour dire que la zone est toute l'image (1 %). */
export const WHOLE_IMAGE_MARGIN = 0.01;

/** La recherche porte sur toute l'image : aucune zone, ou le rectangle entier à 1 % près. */
export function coversWholeImage(crop: CropRect | null): boolean {
  if (crop === null) return true;
  const { x, y, width, height } = crop;
  return x <= WHOLE_IMAGE_MARGIN && y <= WHOLE_IMAGE_MARGIN && x + width >= 1 - WHOLE_IMAGE_MARGIN && y + height >= 1 - WHOLE_IMAGE_MARGIN;
}

/** La catégorie à envoyer avec l'image, ou null (rien ne part, comme avant) : interrupteur éteint ; brouillon qui ne
 * vient pas de la recherche d'image d'iOS (photo partagée ou choisie, lecteur, vidéo) ; zone trouvée par l'IA ; zone
 * entourée par la personne (« Entourez la pièce », « Entourer à nouveau ») — les mots décrivaient l'image d'iOS, pas
 * cette zone ; mots inconnus, absents ou qui désignent plusieurs pièces ; mots écrits par la personne dans le champ
 * (« Plusieurs pièces dans la zone ? Précisez laquelle. ») — ses mots passent avant ceux d'iOS, qui pourraient
 * désigner une autre pièce (« le sac » écrit, « Dress » d'iOS). */
export function captureCategoryFor(
  draft: { crop: CropRect | null; zoneByAi?: boolean; words?: string | null; visualCapture?: VisualCaptureFacts | null },
  enabled: boolean = CAPTURE_CATEGORY_SENT
): LensCategory | null {
  if (!enabled || !draft.visualCapture || draft.zoneByAi === true || !coversWholeImage(draft.crop)) return null;
  if ((draft.words?.trim() ?? "") !== "") return null;
  return categoryFromIosWords(draft.visualCapture.words);
}
