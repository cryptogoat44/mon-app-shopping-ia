// Les mots qui rangent une pièce achetée dans « Maison » (lib/vaultCategory.ts).
// À modifier librement : en minuscules, sans accents, au singulier. Un mot
// aussi porté comme vêtement (« pull », « gant ») n'a rien à faire ici.
export const MOTS_MAISON: ReadonlySet<string> = new Set([
  // Meubles
  "chaise", "chair", "fauteuil", "armchair", "canape", "sofa", "couch", "table", "bureau", "desk", "etagere", "shelf", "bibliotheque", "bookcase", "commode", "dresser",
  "buffet", "sideboard", "armoire", "wardrobe", "tabouret", "stool", "banc", "bench", "pouf", "lit", "bed", "matelas", "mattress", "chevet", "nightstand",
  // Lumière et décor
  "lampe", "lamp", "lampadaire", "luminaire", "lustre", "chandelier", "miroir", "mirror", "vase", "bougie", "candle", "bougeoir", "photophore", "tapis", "rug", "carpet",
  "coussin", "cushion", "pillow", "plaid", "rideau", "curtain", "affiche", "poster", "horloge", "clock", "pendule",
  // Table et cuisine
  "assiette", "tasse", "mug", "bol", "bowl", "carafe", "casserole", "saucepan", "cocotte", "theiere", "teapot", "cafetiere", "nappe", "tablecloth", "vaisselle", "tableware",
  // Linge
  "couette", "duvet", "drap", "bedding", "serviette", "towel",
]);
