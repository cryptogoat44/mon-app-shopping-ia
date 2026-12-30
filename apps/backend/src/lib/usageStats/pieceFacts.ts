// Statistiques d'usage : ce qui est noté d'une pièce, tiré de sa fiche de
// boutique (titre, lien, prix) et de rien d'autre. Fonctions pures.
// - La clé « même page » (lib/videoMemory.ts) : une empreinte, la même pour tous
//   les membres ; ni l'adresse ni la boutique ne sont écrites.
// - La marque et la catégorie viennent de listes FERMÉES. Dans le doute : null.
import { alertCurrency } from "@monapp/shared-types";
import { MARQUES_STATISTIQUES } from "../../listes/marquesStatistiques.js";
import { MAISONS_DE_LUXE, type MaisonDeLuxe } from "../../listes/secondeMainDeLuxe.js";
import { PIECE_FAMILIES } from "../fashionWords.js";
import { isHouseSite, namesHouse } from "../luxuryResale.js";
import { webUrlOrNull } from "../validation.js";
import { productKeyOf } from "../videoMemory.js";
import { requestedPiece } from "../wordSort.js";

/** Une pièce, telle que la boutique la montre. */
export interface UsagePiece {
  name: string | null;
  merchantUrl: string | null;
  price: number | string | null;
  currency: string | null;
}

export interface PieceFacts {
  key: string | null;
  name: string | null;
  brand: string | null;
  category: string | null;
  price: number | null;
  currency: string | null;
}

export const PIECE_NAME_MAX = 200;
const PRICE_MAX = 1_000_000;

/** Les catégories des tendances : le nom montré, et un mot de chaque famille
 * de lib/fashionWords.ts qu'elle réunit. */
export const USAGE_CATEGORIES: Readonly<Record<string, readonly string[]>> = {
  "Pantalons et jeans": ["pantalon"],
  "Vestes et manteaux": ["veste", "manteau"],
  Robes: ["robe"],
  Jupes: ["jupe"],
  Shorts: ["short"],
  Chemises: ["chemise"],
  "T-shirts et hauts": ["tshirt"],
  "Pulls et sweats": ["pull", "sweat"],
  Combinaisons: ["combinaison"],
  "Costumes et tailleurs": ["costume"],
  "Maillots de bain": ["maillot"],
  Survêtements: ["survetement"],
  Pyjamas: ["pyjama"],
  Chaussures: ["chaussure"],
  Sacs: ["sac"],
  "Petite maroquinerie": ["portefeuille"],
  Bagages: ["valise"],
  Ceintures: ["ceinture"],
  "Écharpes et foulards": ["echarpe"],
  "Chapeaux, casquettes et bonnets": ["chapeau", "casquette", "bonnet"],
  Lunettes: ["lunette"],
  Montres: ["montre"],
  Bijoux: ["bijou"],
  Gants: ["gant"],
  "Chaussettes et collants": ["chaussette", "collant"],
};

/** La catégorie de chaque famille, dans l'ordre de PIECE_FAMILIES (null : aucune, un test le refuse). */
export const FAMILY_CATEGORIES: readonly (string | null)[] = PIECE_FAMILIES.map(
  (family) => Object.entries(USAGE_CATEGORIES).find(([, words]) => words.some((word) => family.includes(word)))?.[0] ?? null
);

/** La catégorie de la pièce que nomme le titre ; aucune, ou plusieurs : null. */
export function categoryOf(name: string | null): string | null {
  const families = requestedPiece(name)?.families;
  if (!families) return null;
  const found = new Set([...families].map((family) => FAMILY_CATEGORIES[family] ?? null));
  const [only] = found;
  return found.size === 1 ? (only ?? null) : null;
}

const BRANDS: readonly MaisonDeLuxe[] = [...MAISONS_DE_LUXE, ...MARQUES_STATISTIQUES];

/** La marque : celle du site officiel, sinon la seule que nomme le titre. */
export function brandOf(name: string | null, merchantUrl: string | null): string | null {
  const official = merchantUrl === null ? undefined : BRANDS.find((brand) => isHouseSite(merchantUrl, brand));
  if (official) return official.nom;
  const named = name === null ? [] : BRANDS.filter((brand) => brand.siteRequis !== true && namesHouse(name, brand));
  return named.length === 1 ? named[0]!.nom : null;
}

/** Ce qui est noté de la pièce. `country` : pays du téléphone, pour lire « $ ». */
export function pieceFacts(piece: UsagePiece | null, country: string | null): PieceFacts {
  const name = [...(piece?.name ?? "").replace(/\s+/gu, " ").trim()].slice(0, PIECE_NAME_MAX).join("").trim() || null;
  const url = webUrlOrNull(piece?.merchantUrl ?? null);
  const amount = piece?.price == null || piece.price === "" ? NaN : Math.round(Number(piece.price) * 100) / 100;
  const currency = Number.isFinite(amount) && amount > 0 && amount < PRICE_MAX ? alertCurrency(piece?.currency, country?.toLowerCase() ?? null) : null;
  return {
    key: url === null ? null : productKeyOf(url),
    name,
    brand: brandOf(name, url),
    category: categoryOf(name),
    price: currency === null ? null : amount,
    currency,
  };
}
