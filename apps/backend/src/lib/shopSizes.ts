// Tailles d'une pièce, lues sur la page de la boutique (demande du fondateur,
// 27 décembre 2026 : « récupérer les tailles disponibles pour chaque pièce »).
// Fonctions pures, SANS réseau. Deux sources, déjà lues pour les photos (aucune
// lecture de plus) : les variantes du produit décrites par la page (JSON-LD,
// lib/shopPage.ts) et le fichier public d'un produit Shopify (/products/<nom>.js),
// qui dit pour chaque variante si elle est en vente (`available`).
//
// « Rien au moindre doute », comme le prix : une taille n'est rendue que pour
// la MÊME pièce (même couleur, même matière) ; plusieurs couleurs et aucune
// désignée par l'adresse de la page : rien. Aucune disponibilité connue : rien
// (une liste de tailles sans savoir lesquelles restent n'aide personne).

/** Tailles gardées au plus : au-delà, la page est douteuse, rien. */
export const SHOP_SIZES_MAX = 40;
/** Longueur au plus d'une taille (« 38 1/3 », « W32 L34 », « Taille unique »). */
export const SHOP_SIZE_LABEL_MAX = 20;
/** Variantes lues au plus dans un fichier Shopify (100 par produit, 2 048 au plus). */
const VARIANTS_MAX = 2_048;

/** Une taille lue ; `inStock` null : la boutique ne dit rien de celle-ci. */
export interface SizeRead {
  label: string;
  inStock: boolean | null;
}

type Node = Record<string, unknown>;

function isNode(value: unknown): value is Node {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

const SIZE_WORDS = new Set([
  "size", "sizes", "taille", "tailles", "pointure", "pointures", "talla", "tallas", "taglia", "taglie", "misura", "größe", "grosse", "groesse", "maat", "maten", "tamanho", "storlek", "rozmiar",
]);
/** Mots permis autour (« EU size », « Taille (FR) », « Shoe size », « Select size »). */
const AROUND_SIZE = new Set(["eu", "uk", "us", "fr", "it", "eur", "int", "shoe", "clothing", "select", "choose", "votre", "your", "chaussure", "chaussures", "vetement", "vêtement", "de"]);

/** Vrai si ce nom d'option désigne la taille (jamais « Longueur », « Couleur »…). */
export function isSizeName(raw: unknown): boolean {
  if (typeof raw !== "string" || raw.length > 40) return false;
  const words = raw.toLowerCase().split(/[^\p{L}]+/u).filter(Boolean);
  return words.some((word) => SIZE_WORDS.has(word)) && words.every((word) => SIZE_WORDS.has(word) || AROUND_SIZE.has(word));
}

/** Une taille écrite proprement, ou null (vide, trop longue, caractères
 * inattendus, « Default Title » de Shopify). */
export function sizeLabel(raw: unknown): string | null {
  const text = typeof raw === "number" && Number.isFinite(raw) ? String(raw) : typeof raw === "string" ? raw : null;
  if (text === null) return null;
  const label = text.replace(/\s+/g, " ").trim();
  if (!label || label.length > SHOP_SIZE_LABEL_MAX || label.toLowerCase() === "default title") return null;
  return /^[\p{L}\p{N}][\p{L}\p{N} .,/\-–+()&½¼¾⅓⅔'’"]*$/u.test(label) ? label : null;
}

/** Les tailles sans doublon, dans l'ordre de la boutique : la même taille lue
 * plusieurs fois est en stock dès qu'une l'est. null : aucune, trop, ou aucune
 * dont on sache si elle reste. */
export function mergeSizes(entries: readonly SizeRead[]): SizeRead[] | null {
  const sizes = new Map<string, SizeRead>();
  for (const { label, inStock } of entries) {
    const key = label.toLowerCase();
    const known = sizes.get(key);
    if (!known) sizes.set(key, { label, inStock });
    else if (known.inStock !== true && inStock !== null) known.inStock = inStock;
  }
  const list = [...sizes.values()];
  if (list.length === 0 || list.length > SHOP_SIZES_MAX || list.every((size) => size.inStock === null)) return null;
  return list;
}

/** Une variante : sa taille, sa disponibilité, et ce qui la distingue à part
 * la taille (couleur, matière, longueur…), en un seul texte. */
export interface SizedVariant extends SizeRead {
  other: string;
  designated: boolean;
}

/** Les tailles de LA pièce : celles des variantes qui ont le même reste
 * (couleur…) que la variante désignée par la page ; sans variante désignée,
 * seulement si toutes ont le même reste. */
export function sizesOfVariants(variants: readonly SizedVariant[]): SizeRead[] | null {
  const designated = new Set(variants.filter((variant) => variant.designated).map((variant) => variant.other));
  const others = designated.size > 0 ? designated : new Set(variants.map((variant) => variant.other));
  if (others.size !== 1) return null;
  const [other] = [...others];
  return mergeSizes(variants.filter((variant) => variant.other === other));
}

/** Les tailles du fichier public d'un produit Shopify, pour la variante
 * désignée par `variantId` (paramètre `variant` de la page) ou, sans elle,
 * pour un produit d'une seule couleur. JSON illisible, aucune option
 * « taille » : null. */
export function readShopifySizes(text: string, variantId: string | null): SizeRead[] | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isNode(data) || !Array.isArray(data.options) || !Array.isArray(data.variants)) return null;
  // Le nom de chaque option, dans l'ordre d'option1, option2, option3.
  const names = data.options.slice(0, 3).map((option) => (isNode(option) ? option.name : option));
  const at = names.findIndex(isSizeName);
  if (at === -1) return null;
  const variants: SizedVariant[] = [];
  for (const variant of data.variants.slice(0, VARIANTS_MAX)) {
    if (!isNode(variant)) continue;
    const options = [variant.option1, variant.option2, variant.option3].map((value) => (typeof value === "string" ? value : ""));
    const label = sizeLabel(options[at]);
    if (!label) continue;
    variants.push({
      label,
      inStock: typeof variant.available === "boolean" ? variant.available : null,
      other: options.filter((_, index) => index !== at).join("\n"),
      designated: variantId !== null && String(variant.id) === variantId,
    });
  }
  return sizesOfVariants(variants);
}
