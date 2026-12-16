// Petit dictionnaire de la mode, français ↔ anglais (petit lot 2, décision du
// fondateur du 27 octobre 2026). Les mots tapés sous une photo sont souvent en
// français, les noms des propositions souvent en anglais : un mot compte aussi
// pour ses traductions courantes, dans les deux sens. Aucun appel extérieur.
// - Il ne fait que remonter des propositions (lib/wordSort.ts), jamais en écarter.
// - Les marques n'y sont pas : elles passent telles quelles.
// - Formes en minuscules, sans accents ; une traduction compte telle quelle ou
//   au pluriel (-s, -es, -x), jamais au début d'un mot plus long (« sac » ne
//   trouve pas « baggy »).

/** [formes françaises, traductions anglaises]. */
export const FASHION_GROUPS: readonly (readonly [readonly string[], readonly string[]])[] = [
  // Vêtements
  [["veste"], ["jacket", "blazer"]],
  [["blouson"], ["jacket", "bomber"]],
  [["manteau"], ["coat"]],
  [["doudoune"], ["puffer"]],
  [["impermeable"], ["raincoat"]],
  [["pull"], ["sweater", "jumper", "pullover"]],
  [["gilet"], ["cardigan", "vest"]],
  [["sweat"], ["sweatshirt", "hoodie"]],
  [["chemise"], ["shirt"]],
  [["chemisier"], ["blouse"]],
  [["debardeur"], ["tank"]],
  [["robe"], ["dress", "gown"]],
  [["jupe"], ["skirt"]],
  [["pantalon"], ["trousers", "pants"]],
  [["jean"], ["jeans", "denim"]],
  [["combinaison"], ["jumpsuit"]],
  [["costume", "tailleur"], ["suit"]],
  [["maillot"], ["swimsuit"]],
  [["survetement"], ["tracksuit"]],
  [["pyjama"], ["pyjamas", "pajamas"]],
  [["chaussette"], ["sock"]],
  [["collant"], ["tights"]],
  // Chaussures
  [["chaussure"], ["shoe"]],
  [["basket"], ["sneaker", "trainer"]],
  [["botte", "bottine"], ["boot"]],
  [["sandale"], ["sandal"]],
  [["escarpin"], ["pump", "heel"]],
  [["mocassin"], ["loafer"]],
  // Accessoires
  [["sac"], ["bag", "handbag", "tote"]],
  [["pochette"], ["clutch", "pouch"]],
  [["portefeuille"], ["wallet"]],
  [["ceinture"], ["belt"]],
  [["echarpe", "foulard"], ["scarf"]],
  [["chapeau"], ["hat"]],
  [["casquette"], ["cap"]],
  [["bonnet"], ["beanie"]],
  [["gant"], ["glove"]],
  [["lunette"], ["glasses", "sunglasses"]],
  [["montre"], ["watch"]],
  [["bijou"], ["jewelry", "jewellery"]],
  [["collier"], ["necklace"]],
  [["bague"], ["ring"]],
  [["boucle"], ["earring"]],
  [["valise"], ["suitcase"]],
  // Matières
  [["cuir"], ["leather"]],
  [["daim"], ["suede"]],
  [["laine"], ["wool"]],
  [["cachemire"], ["cashmere"]],
  [["coton"], ["cotton"]],
  [["lin"], ["linen"]],
  [["soie"], ["silk"]],
  [["velours"], ["velvet", "corduroy"]],
  [["fourrure"], ["fur"]],
  [["maille", "tricot"], ["knit", "knitted", "knitwear"]],
  // Build 11 (décision du fondateur du 15 décembre 2026, « talons ») : le
  // cuir verni, comme les autres matières (MATERIAL_WORDS). Les nouveaux mots
  // de PIÈCE (talons, mules, tongs, banane…) ne sont pas ajoutés ici : un mot
  // de pièce passe par PIECE_FAMILIES (tri par pièce), jamais par ces
  // traductions, qui ne servent qu'aux mots sans pièce (couleurs, matières…).
  [["verni", "vernie"], ["patent"]],
  // Couleurs
  [["noir", "noire"], ["black"]],
  [["blanc", "blanche"], ["white"]],
  [["gris", "grise"], ["grey", "gray"]],
  [["bleu", "bleue"], ["blue"]],
  [["marine"], ["navy"]],
  [["rouge"], ["red"]],
  [["vert", "verte"], ["green"]],
  [["jaune"], ["yellow"]],
  [["rose"], ["pink"]],
  [["marron", "brun", "brune"], ["brown"]],
  [["kaki"], ["khaki"]],
  [["bordeaux"], ["burgundy"]],
  [["violet", "violette"], ["purple"]],
  [["dore", "doree"], ["gold", "golden"]],
  [["argente", "argentee"], ["silver"]],
  [["creme"], ["cream"]],
  // Motifs et finitions
  [["raye", "rayee"], ["striped"]],
  [["fleuri", "fleurie"], ["floral"]],
  [["carreaux"], ["plaid", "checked"]],
  [["imprime", "imprimee"], ["print", "printed"]],
  [["matelasse", "matelassee"], ["quilted"]],
  [["capuche"], ["hood", "hooded"]],
];

/** Mot → ses traductions (et, en français, ses autres formes : « noir » ↔ « noire »). */
const TRANSLATIONS: ReadonlyMap<string, ReadonlySet<string>> = (() => {
  const map = new Map<string, Set<string>>();
  const add = (word: string, others: readonly string[]) => {
    const set = map.get(word) ?? new Set<string>();
    for (const other of others) if (other !== word) set.add(other);
    map.set(word, set);
  };
  for (const [french, english] of FASHION_GROUPS) {
    for (const word of french) add(word, [...english, ...french]);
    for (const word of english) add(word, french);
  }
  return map;
})();

/** Le mot, puis ses singuliers possibles (« bottes » → « botte », « bijoux » → « bijou », « dresses » → « dress »,
 * « derbies » → « derby »). */
function lookupForms(word: string): string[] {
  const forms = [word];
  if (word.length > 3 && word.endsWith("s")) forms.push(word.slice(0, -1));
  if (word.length > 3 && word.endsWith("x")) forms.push(word.slice(0, -1));
  if (word.length > 4 && word.endsWith("es")) forms.push(word.slice(0, -2));
  if (word.length > 4 && word.endsWith("ies")) forms.push(`${word.slice(0, -3)}y`);
  return forms;
}

/** Les traductions d'un mot tapé (minuscules, sans accents), au singulier comme au pluriel. */
export function translationsOf(word: string): Set<string> {
  const found = new Set<string>();
  for (const form of lookupForms(word)) for (const translation of TRANSLATIONS.get(form) ?? []) found.add(translation);
  found.delete(word);
  return found;
}

/** Un mot du nom est-il cette traduction, telle quelle ou au pluriel ? */
export function isTranslationForm(nameWord: string, translation: string): boolean {
  return nameWord === translation || nameWord === `${translation}s` || nameWord === `${translation}es` || nameWord === `${translation}x`;
}

// ---- Précision par écrit (retours du build 4, lot 7A, 29 novembre 2026) ----
// Le tri « par pièce » (lib/wordSort.ts, sortByPiece) : quand le membre nomme
// une PIÈCE (« pantalon rose »), seule une proposition dont la pièce
// PRINCIPALE est de la même famille — et qui nomme chaque couleur et chaque
// matière demandées — remonte. Un mot de couleur seul ne remonte plus une
// autre pièce (« rose » ne remonte plus un blouson rose). Aucun appel extérieur.
// - Formes en minuscules, sans accents, au singulier (le pluriel est lu par
//   sortByPiece : -s, -es, -x).
// - Les matières qui servent aussi de pièce (« denim », « cuir ») n'y sont
//   pas : « Pink denim jacket » n'est pas un pantalon.
// - Un mot générique (« chaussure », « shoe ») est dans chaque famille de
//   chaussures : « chaussures roses » trouve des baskets roses.
// - Doudoune, parka : vestes ET manteaux.
// Build 11 (décision du fondateur du 15 décembre 2026, « il faut régler ce
// souci ») : il a entouré des escarpins, écrit « talons », et rien n'a changé
// — « talons » n'était dans aucune famille, donc ni tri, ni message, ni IA.
// Les mots que les membres tapent vraiment sont ajoutés, français et anglais,
// pour chaque sorte de pièce (chaussures surtout, puis sacs, hauts, bas,
// robes, manteaux, accessoires). Règles des voisins : singulier sans accent
// (pluriels lus par sortByPiece : -s, -x, -es, -ies), les mots composés
// collés par lib/wordSort.ts (« flip-flops », « nu-pieds », « talons
// hauts »…), un mot générique dans chaque famille de sa sorte (« chaussure »,
// « bijou »). Pièges écartés : « oxford » (aussi une chemise), « slide »
// (aussi une barrette), la couleur « jaune banane » et les marques « Polo
// Ralph Lauren », « U.S. Polo Assn. » (BRAND_PHRASES, wordSort.ts).

/** Mots génériques des chaussures : dans chaque famille de chaussures. */
const SHOE = ["chaussure", "shoe"] as const;
/** Mots génériques des bijoux : dans chaque famille de bijoux (« bijoux » trouve colliers, bagues, bracelets…). */
const JEWEL = ["bijou", "jewelry", "jewellery"] as const;

/** Familles de mots qui désignent une pièce (français et anglais mêlés). */
export const PIECE_FAMILIES: readonly (readonly string[])[] = [
  ["pantalon", "jean", "jeans", "trousers", "pants", "chino", "jogging", "jogger", "legging", "jegging", "slacks", "sweatpants", "trackpants", "cargo", "pantacourt"],
  ["veste", "blouson", "jacket", "blazer", "bomber", "perfecto", "doudoune", "puffer", "parka", "veston", "anorak", "windbreaker", "coupevent"],
  ["manteau", "coat", "trench", "impermeable", "raincoat", "doudoune", "puffer", "parka", "caban", "peacoat", "pardessus", "overcoat"],
  ["robe", "dress", "gown", "sundress"],
  ["jupe", "skirt", "minijupe", "miniskirt"],
  ["short", "shorts", "bermuda"],
  ["chemise", "chemisier", "shirt", "blouse", "overshirt", "surchemise", "chemisette"],
  ["tshirt", "tee", "top", "debardeur", "tank", "haut", "body", "bodysuit", "polo", "tunique", "tunic", "caraco", "camisole", "cami", "mariniere"],
  ["pull", "pullover", "sweater", "jumper", "cardigan", "gilet", "turtleneck"],
  ["sweat", "sweatshirt", "hoodie", "hoody"],
  ["combinaison", "jumpsuit", "salopette", "overalls", "dungarees", "combishort", "playsuit", "romper"],
  ["costume", "tailleur", "suit", "smoking", "tuxedo"],
  ["maillot", "swimsuit", "bikini"],
  ["survetement", "tracksuit"],
  ["pyjama", "pajama"],
  // Chaussures : une famille par forme ; « talons », « heels », « stilettos » : des escarpins.
  [...SHOE, "basket", "sneaker", "trainer", "tennis"],
  [...SHOE, "botte", "bottine", "boot", "bootie", "cuissarde", "santiag"],
  [...SHOE, "sandale", "sandal", "nupieds"],
  [...SHOE, "escarpin", "pump", "heel", "talon", "stiletto", "slingback"],
  [...SHOE, "mocassin", "loafer", "moccasin"],
  [...SHOE, "derby", "richelieu", "brogue"],
  [...SHOE, "ballerine", "flat", "maryjane"],
  [...SHOE, "compensee", "wedge"],
  [...SHOE, "mule", "sabot", "clog"],
  [...SHOE, "tong", "flipflop", "claquette"],
  [...SHOE, "espadrille"],
  // Sacs et petite maroquinerie (« sac à dos », « sac banane » : un sac, le premier mot à la française).
  ["sac", "bag", "handbag", "tote", "pochette", "clutch", "backpack", "cabas", "besace", "sacoche", "banane", "fannypack", "crossbody", "satchel", "purse"],
  ["portefeuille", "wallet", "portemonnaie"],
  ["valise", "suitcase"],
  // Accessoires
  ["ceinture", "belt"],
  ["echarpe", "foulard", "scarf", "etole"],
  ["chapeau", "hat", "bob", "beret", "fedora", "capeline"],
  ["casquette", "cap"],
  ["bonnet", "beanie"],
  ["lunette", "glasses", "sunglasses"],
  ["montre", "watch"],
  [...JEWEL, "collier", "necklace", "pendentif", "pendant", "sautoir", "choker", "chaine", "chain"],
  [...JEWEL, "bague", "ring"],
  [...JEWEL, "boucle", "earring", "creole", "hoop"],
  [...JEWEL, "bracelet", "jonc", "bangle", "gourmette"],
  [...JEWEL, "broche", "brooch"],
  ["gant", "glove", "moufle", "mitten"],
  ["chaussette", "sock"],
  ["collant", "tights"],
];

/** Mots de pièce seulement français : un nom qui commence par l'un d'eux se lit
 * à la française (la pièce d'abord : « robe chemise » est une robe). */
export const FRENCH_PIECE_WORDS: ReadonlySet<string> = new Set([
  "pantalon", "jogging", "veste", "blouson", "doudoune", "manteau", "impermeable", "robe", "jupe", "chemise", "chemisier", "debardeur", "pull", "gilet",
  "combinaison", "salopette", "costume", "tailleur", "maillot", "survetement", "chaussure", "basket", "botte", "bottine", "sandale", "escarpin", "mocassin",
  "sac", "pochette", "ceinture", "echarpe", "foulard", "chapeau", "casquette", "bonnet", "lunette", "montre", "collier", "bague", "boucle", "gant",
  "chaussette", "collant",
  // Build 11 (15 décembre 2026).
  "pantacourt", "veston", "coupevent", "caban", "pardessus", "minijupe", "surchemise", "chemisette", "haut", "tunique", "caraco", "mariniere", "combishort",
  "smoking", "cuissarde", "santiag", "nupieds", "talon", "richelieu", "ballerine", "compensee", "sabot", "tong", "claquette", "cabas", "besace", "sacoche",
  "banane", "portefeuille", "portemonnaie", "valise", "etole", "capeline", "bijou", "pendentif", "sautoir", "chaine", "creole", "jonc", "gourmette", "broche",
  "moufle",
]);

/** Mots de pièce seulement anglais : un nom qui commence par l'un d'eux se lit
 * à l'anglaise (la pièce à la fin : « shirt dress » est une robe). */
export const ENGLISH_PIECE_WORDS: ReadonlySet<string> = new Set([
  "trousers", "pants", "jogger", "slacks", "sweatpants", "trackpants", "jacket", "coat", "raincoat", "dress", "gown", "skirt", "shirt", "overshirt", "tee", "tank",
  "sweater", "jumper", "jumpsuit", "overalls", "suit", "swimsuit", "tracksuit", "shoe", "sneaker", "trainer", "boot", "sandal", "pump", "heel", "loafer",
  "bag", "handbag", "tote", "clutch", "backpack", "belt", "scarf", "hat", "cap", "beanie", "glasses", "sunglasses", "watch", "necklace", "ring", "earring",
  "glove", "sock", "tights",
  // Build 11 (15 décembre 2026).
  "windbreaker", "peacoat", "overcoat", "sundress", "miniskirt", "bodysuit", "tunic", "camisole", "cami", "turtleneck", "dungarees", "playsuit", "romper",
  "tuxedo", "pajama", "bootie", "stiletto", "slingback", "moccasin", "brogue", "flat", "maryjane", "wedge", "clog", "flipflop", "fannypack", "crossbody",
  "satchel", "purse", "wallet", "suitcase", "fedora", "jewelry", "jewellery", "pendant", "choker", "chain", "bangle", "brooch", "mitten", "hoop",
]);

/** Petits mots qui disent qu'un nom est en français (la pièce y vient d'abord). */
export const FRENCH_MARKERS: ReadonlySet<string> = new Set(["de", "du", "des", "d", "en", "avec", "pour", "la", "le", "les", "sans", "et", "femme", "homme", "fille", "garcon", "enfant", "taille"]);

/** Groupes de couleurs (les mêmes que FASHION_GROUPS), français et anglais mêlés. */
export const COLOUR_WORDS: readonly (readonly string[])[] = [
  ["noir", "noire", "black"],
  ["blanc", "blanche", "white"],
  ["gris", "grise", "grey", "gray"],
  ["bleu", "bleue", "blue"],
  ["marine", "navy"],
  ["rouge", "red"],
  ["vert", "verte", "green"],
  ["jaune", "yellow"],
  ["rose", "pink"],
  ["marron", "brun", "brune", "brown"],
  ["kaki", "khaki"],
  ["bordeaux", "burgundy"],
  ["violet", "violette", "purple"],
  ["beige"],
  ["orange"],
  ["dore", "doree", "gold", "golden"],
  ["argente", "argentee", "silver"],
  ["creme", "cream"],
];

/** Nuances : [groupe de la nuance, groupe de base], par mots repères. « bleu
 * marine » est UNE couleur (marine ou bleu suffit), et une couleur de base
 * demandée accepte ses nuances (« jean bleu » trouve un jean marine). */
export const COLOUR_SHADES: readonly (readonly [string, string])[] = [
  ["marine", "bleu"],
  ["kaki", "vert"],
  ["bordeaux", "rouge"],
];

/** Groupes de matières (les mêmes que FASHION_GROUPS), et le denim : une
 * matière demandée doit être nommée (« veste en cuir » ne trouve pas une
 * doudoune). « jean » compte comme denim quand il n'est pas la pièce
 * (« veste en jean »). */
export const MATERIAL_WORDS: readonly (readonly string[])[] = [
  ["cuir", "leather"],
  ["daim", "suede"],
  ["laine", "wool"],
  ["cachemire", "cashmere"],
  ["coton", "cotton"],
  ["lin", "linen"],
  ["soie", "silk"],
  ["velours", "velvet", "corduroy"],
  ["fourrure", "fur"],
  ["maille", "tricot", "knit", "knitted", "knitwear"],
  ["denim", "jean", "jeans"],
  // Build 11 (15 décembre 2026) : « escarpins vernis » demande du verni (« patent » en anglais).
  ["verni", "vernie", "patent"],
];

/** Noms de marques faits de mots de pièce ou de couleur, lus comme rien
 * (jamais un ordre ni une préférence : seulement ne pas les prendre pour une
 * pièce ou une couleur). Écrits sur le texte en minuscules sans accents. */
export const BRAND_PHRASES: readonly RegExp[] = [
  // Build 11 : la marque entière (« Jean Paul Gaultier » seul ne nomme ni pièce, ni mot inconnu).
  /\bjean[\s-]+paul(?:[\s-]+gaultier)?\b/g,
  /\bpull\s*(?:&|and|n|\+)?\s*bear\b/g,
  /\brobe\s+di\s+kappa\b/g,
  /\bmarine\s+serre\b/g,
  /\boff[\s-]?white\b/g,
  /\btommy\s+jeans?\b/g,
  // Build 11 (15 décembre 2026) : « polo » est devenu une pièce (un haut).
  /\bpolo\s+ralph\s+lauren\b/g,
  /\bu\.?\s?s\.?\s+polo\s+assn\b/g,
];

// ---- Build 11 (décision du fondateur du 15 décembre 2026) : les mots qui précisent sans nommer de pièce ----
// L'IA qui resserre la zone (lib/namedPieceAi.ts) est demandée aussi pour un
// mot que ce dictionnaire ne connaît pas (un nom de modèle comme « Birkin »,
// un mot rare, une tournure libre : l'IA comprend la langue courante, ce
// dictionnaire ne sera jamais complet). Elle reste sautée pour des mots qui ne font
// que préciser — couleurs (COLOUR_WORDS et les nuances ci-dessous), matières
// (MATERIAL_WORDS), motifs, tailles et pointures, pour qui, coupe — : ils ne
// désignent aucune pièce à isoler (« rose » seul : plusieurs pièces peuvent
// l'être), comme avant (décision du lot 7B), et la politique le dit.

/** Mots qui précisent sans nommer de pièce (minuscules, sans accents, au singulier ou tels quels). */
export const DESCRIPTOR_WORDS: ReadonlySet<string> = new Set([
  // Nuances et couleurs rarement écrites seules dans un nom (jamais exigées dans un nom, voir COLOUR_WORDS).
  "clair", "claire", "fonce", "foncee", "pale", "vif", "vive", "pastel", "fluo", "neon", "poudre", "poudree", "chine", "chinee", "mat", "mate", "brillant",
  "brillante", "metallise", "metallisee", "metallic", "light", "dark", "bright", "camel", "ecru", "nude", "taupe", "fuchsia", "turquoise", "corail", "coral",
  "anthracite", "multicolore", "multicolor", "multicolour", "cognac", "moutarde", "mustard", "lilas", "lilac", "lavande", "lavender", "menthe", "mint",
  "olive", "sable", "sand", "chocolat", "chocolate", "ivoire", "ivory", "saumon", "salmon", "prune", "plum", "rouille", "rust", "emeraude", "emerald",
  "ciel", "sky", "or", "argent", "bronze", "cuivre", "copper", "champagne", "transparent", "transparente",
  // Motifs et finitions (ceux de FASHION_GROUPS, et quelques autres).
  "raye", "rayee", "striped", "fleuri", "fleurie", "floral", "carreaux", "plaid", "checked", "imprime", "imprimee", "print", "printed", "matelasse",
  "matelassee", "quilted", "pois", "dot", "dots", "leopard", "zebre", "zebra", "camouflage", "camo", "uni", "unie", "plain", "brode", "brodee", "embroidered",
  // Tailles et pointures.
  "taille", "size", "pointure", "xxs", "xs", "xl", "xxl", "xxxl", "eu", "uk", "us", "tu",
  // Pour qui.
  "femme", "homme", "fille", "garcon", "enfant", "bebe", "woman", "women", "man", "men", "girl", "boy", "kid", "kids", "unisexe", "unisex", "mixte",
  // Coupe et longueur.
  "long", "longue", "court", "courte", "large", "slim", "ample", "moulant", "moulante", "oversize", "oversized", "mini", "midi", "maxi", "petit", "petite",
  "grand", "grande",
]);
