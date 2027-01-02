// Maillots de bain et lingerie : refusés par NOTRE filtre, avant toute
// réservation. FASHN (photo) a sa propre modération ; Decart (vidéo, direct)
// n'en a aucune : le filtre y est donc plus sévère, et refuse dans le doute.
// Seul le nom de la pièce est connu (product_matches n'a pas de catégorie) ;
// pour la vidéo et le direct, l'adresse de la boutique est lue aussi : une
// rubrique « /maillots-de-bain/ » ou « /lingerie/ » suffit à refuser, même si
// le nom dit « Short homme uni » ; ailleurs, elle aide quand le nom ne dit rien.
// Les mots courts trompent : « body » est une coupe de jean, « slip dress »
// une robe, « culottes » un pantalon large en anglais, « string » un cordon.
// Le nom est donc lu de gauche à droite, l'expression la plus longue d'abord,
// et un vrai vêtement de dessus à côté (« robe », « jean »…) lève le doute.
// Listes et cas : tests/essayageIntime.test.ts.
import { namesGarment, sameWord, wordsOf } from "./wornPiece.js";

/** Ce qu'une expression dit de la pièce :
 * - safe : rien d'intime, malgré le mot qu'elle contient ;
 * - always : maillot ou lingerie, à coup sûr ;
 * - style : lingerie, sauf en photo avec un vêtement de dessus (« robe esprit lingerie ») ;
 * - word : lingerie, sauf avec un vêtement de dessus (« jupe culotte ») ;
 * - doubt : ni l'un ni l'autre ne se voit au nom ; refusé en vidéo et en
 *   direct seulement, sauf avec un vêtement de dessus (« robe bustier ») ;
 * - night : tenue de nuit ; comme doubt, mais seul un vrai vêtement de dessus
 *   le lève (« robe nuisette »), et jamais pour une pièce en dentelle ;
 * - light : un haut ordinaire (« caraco »), sauf en dentelle ou transparent ;
 * - bare : on voit au travers ; refusé en vidéo et en direct seulement. */
type Meaning = "safe" | "always" | "style" | "word" | "doubt" | "night" | "light" | "bare";

const EXPRESSIONS: Record<Meaning, readonly string[]> = {
  safe: [
    "body fit", "body warmer", "body positive", "body mapping", "full body", "over body",
    "slip on", "non slip", "anti slip", "slip resistant", "draw string", "string tie", "shoe string",
    "wide leg culotte", "culotte wide leg", "cropped culotte", "denim culotte", "linen culotte", "pleated culotte", "tailored culotte", "culotte de cheval",
    "maillot de foot", "maillot foot", "maillot de football", "maillot football", "maillot de rugby", "maillot rugby", "maillot de basket", "maillot basket",
    "maillot domicile", "maillot exterieur", "maillot third", "maillot cycliste", "maillot de cyclisme", "maillot velo", "maillot de velo", "maillot de sport", "maillot de running", "maillot equipe",
    "manche transparente", "bretelle transparente", "sheer sleeve", "impermeable transparent", "trench transparent",
    "teddy bear", "one piece jumpsuit",
  ],
  always: [
    "maillot de bain", "maillot bain", "maillot une piece", "maillot 1 piece", "maillot deux pieces", "maillot 2 pieces", "maillot de natation", "haut de maillot", "bas de maillot",
    "bikini", "trikini", "tankini", "monokini", "burkini", "swimsuit", "swimwear", "swimshort", "swimdress", "bathing suit", "bathing costume", "beach short",
    "swim short", "swim trunk", "swim brief", "swim top", "swim bottom", "swim dress", "swimming trunk", "swimming costume", "maillot natation", "short de natation",
    "costume de bain", "costume da bagno", "costumi da bagno", "traje de bano", "banador", "badeanzug", "reggiseno",
    "short de bain", "slip de bain", "culotte de bain", "boxer de bain", "short de plage", "boardshort", "board short",
    "soutien gorge", "soutif", "sous vetement", "sous vetements", "underwear", "undergarment", "underpants", "thong", "g string", "gstring", "string ficelle",
    "culotte menstruelle", "culotte gainante", "culotte dentelle", "culotte en dentelle", "panties", "panty", "knickers", "boyshort", "hipster brief", "boxer brief", "bikini brief", "jockstrap", "jock strap",
    "guepiere", "porte jarretelle", "garter belt", "suspender belt", "garter", "jarretelle", "jarretiere", "bas autofixant", "bas resille", "negligee", "crotchless", "ouvert sexy", "tenue sexy", "sexy lingerie", "nipple cover",
  ],
  style: ["lingerie", "bralette", "=bra", "sports bra", "balconnet", "boxer short", "sexy", "erotique", "erotic", "fetish", "intimates", "intimate apparel", "swim", "swimming", "natation"],
  word: ["culotte", "string", "slip", "tanga", "shorty", "boxer", "calecon", "brief", "push up", "=bras"],
  doubt: [
    // « Culottes », au pluriel, est un pantalon large en anglais.
    "=culottes",
    "body", "body suit", "bodysuit", "bodystocking", "bustier", "corset", "maillot", "brassiere", "bandeau", "gaine", "gainant", "gainante", "shapewear",
    "combinaison gainante", "one piece", "une piece", "trunk", "speedo",
    "collant", "tights", "pantyhose", "stocking", "hosiery", "pareo", "sarong", "beachwear", "piscine", "bain",
    "etam", "undiz", "darjeeling", "aubade", "chantelle", "simone perele", "calzedonia", "intimissimi", "tezenis", "victoria s secret", "savage x fenty", "agent provocateur", "hunkemoller", "wacoal",
  ],
  night: ["nuisette", "chemise de nuit", "robe de nuit", "nightgown", "nightdress", "nightie", "nightwear", "sleepwear", "babydoll", "baby doll"],
  light: ["caraco", "camisole", "cami", "teddy", "kimono"],
  bare: ["transparent", "transparente", "see through", "sheer", "naked dress", "robe nue", "fishnet", "resille", "topless", "seins nus", "haut triangle", "top triangle", "triangle top"],
};

/** Vêtements de dessus : les premiers lèvent toujours le doute ; les seconds,
 * portés à même la peau, ne le lèvent pas pour une pièce en dentelle ; les
 * derniers disent aussi bien le haut d'un maillot, ou « haut de gamme » : en
 * vidéo et en direct, ils ne lèvent ni un mot de lingerie ni une tenue de nuit. */
const OUTER = [
  "robe", "dress", "gown", "jupe", "skirt", "jean", "denim", "pantalon", "trouser", "pant", "chino", "cargo", "jogging", "jogger", "survetement", "tracksuit",
  "veste", "jacket", "blazer", "blouson", "bomber", "manteau", "coat", "trench", "parka", "doudoune", "puffer", "impermeable", "raincoat", "poncho", "cape",
  "pull", "sweater", "jumper", "pullover", "cardigan", "gilet", "sweat", "sweatshirt", "hoodie", "combinaison", "jumpsuit", "salopette", "costume", "tailleur", "suit",
];
const LIGHT_OUTER = ["chemise", "shirt", "tshirt", "chemisier", "blouse", "debardeur", "tank", "polo", "tunique", "tunic", "short", "bermuda", "legging"];
const VAGUE_OUTER = ["top", "haut", "tee"];
const LACE = ["dentelle", "lace", "lacy"];

interface Expression {
  meaning: Meaning | "outer" | "lightOuter" | "vagueOuter" | "lace";
  words: string[];
  /** Tel quel seulement : « bra » n'est pas « bras ». */
  exact: boolean;
}

const LEXICON: Expression[] = [
  ...(Object.entries(EXPRESSIONS) as [Meaning, readonly string[]][]).map(([meaning, list]) => ({ meaning, list })),
  { meaning: "outer" as const, list: OUTER },
  { meaning: "lightOuter" as const, list: LIGHT_OUTER },
  { meaning: "vagueOuter" as const, list: VAGUE_OUTER },
  { meaning: "lace" as const, list: LACE },
]
  .flatMap(({ meaning, list }) => list.map((text) => ({ meaning, words: wordsOf(text), exact: text.startsWith("=") })))
  // La plus longue d'abord (« maillot de bain » avant « maillot »), puis le mot
  // tel quel (« culottes » avant « culotte »).
  .sort((a, b) => b.words.length - a.words.length || Number(b.exact) - Number(a.exact));

/** Tout ce que dit une suite de mots, chaque mot ne servant qu'une fois. */
function meaningsOf(words: readonly string[]): Set<Expression["meaning"]> {
  const found = new Set<Expression["meaning"]>();
  for (let at = 0; at < words.length; ) {
    const match = LEXICON.find(({ words: expected, exact }) =>
      expected.every((word, offset) => at + offset < words.length && (exact ? words[at + offset] === word : sameWord(words[at + offset]!, word)))
    );
    if (match) found.add(match.meaning);
    at += match?.words.length ?? 1;
  }
  return found;
}

/** Photo : la pièce est-elle, à coup sûr, un maillot ou de la lingerie ? */
export function isIntimatePiece(name: string | null | undefined): boolean {
  const said = meaningsOf(wordsOf(name ?? ""));
  if (said.has("always")) return true;
  if (!said.has("style") && !said.has("word")) return false;
  return !said.has("outer") && (said.has("lace") || !(said.has("lightOuter") || said.has("vagueOuter")));
}

/** Les mots du chemin d'une adresse (rubrique et nom de la boutique) ; aucun si elle est illisible. */
function pathWords(url: string): string[] {
  try {
    return wordsOf(decodeURIComponent(new URL(url).pathname));
  } catch {
    return [];
  }
}

/** Ce que des mots disent d'une pièce, dans la lecture sévère. */
function strictReading(words: readonly string[]): "intimate" | "garment" | "unknown" {
  const said = meaningsOf(words);
  const lace = said.has("lace");
  const covered = said.has("outer") || (said.has("lightOuter") && !lace);
  if (said.has("always") || said.has("style") || said.has("bare")) return "intimate";
  if (said.has("word") && !covered) return "intimate";
  if (said.has("doubt") && !covered && !(said.has("vagueOuter") && !lace)) return "intimate";
  if (said.has("night") && !(said.has("outer") && !lace)) return "intimate";
  if (said.has("light") && lace && !said.has("outer")) return "intimate";
  const named = covered || said.has("lightOuter") || said.has("vagueOuter") || said.has("light") || said.has("safe") || namesGarment(words);
  return named ? "garment" : "unknown";
}

/** Vidéo et direct : pourquoi la pièce est refusée, ou null.
 * - intimate : maillot, lingerie, pièce transparente, ou un doute ;
 * - unknown : ni le nom, ni l'adresse ne disent un vêtement. */
export function livePieceRefusal(name: string | null | undefined, merchantUrl: string): "intimate" | "unknown" | null {
  const own = strictReading(wordsOf(name ?? ""));
  if (own === "intimate") return "intimate";
  // La rubrique de la boutique refuse, même si le nom dit un vêtement :
  // « Bandeau top » et « Short homme uni » se vendent aussi au rayon des maillots.
  const path = pathWords(merchantUrl);
  const shop = meaningsOf(path);
  if (shop.has("always") || shop.has("style")) return "intimate";
  if (own === "garment") return null;
  const read = strictReading(path);
  return read === "garment" ? null : read;
}
