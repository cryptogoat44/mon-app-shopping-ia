// Build 9, lot « recherche précise » (essai Google Lens du 8 décembre 2026 :
// avec q=« sac », le sac cherché passe du rang 5 au rang 3, avec quatre
// offres à prix dans les dix premiers). L'app peut envoyer avec l'image UNE
// catégorie de la liste fermée (LENS_CATEGORY_IDS, types partagés), déduite
// sur le téléphone des mots qu'iOS joint à une capture ; jamais ces mots.
// Ce fichier tient le mot envoyé à Google Lens pour chaque catégorie, lit
// l'interrupteur LENS_CATEGORY_ENABLED et contrôle la valeur reçue.
// Rappel : les mots TAPÉS par une personne ne partent toujours jamais vers
// Lens (série du 24 octobre 2026 : ils faisaient baisser les résultats) ;
// seule une catégorie de cette liste, mesurée d'abord, peut partir.
import { isLensCategory, type LensCategory } from "@monapp/shared-types";
import { env } from "../env.js";

/** Le mot envoyé à Google Lens (paramètre q) pour chaque catégorie, en français et en anglais. */
export const LENS_CATEGORY_WORDS: Readonly<Record<LensCategory, { fr: string; en: string }>> = {
  bag: { fr: "sac", en: "bag" },
  shoes: { fr: "chaussures", en: "shoes" },
  dress: { fr: "robe", en: "dress" },
  jacket: { fr: "veste", en: "jacket" },
  coat: { fr: "manteau", en: "coat" },
  trousers: { fr: "pantalon", en: "trousers" },
  jeans: { fr: "jean", en: "jeans" },
  skirt: { fr: "jupe", en: "skirt" },
  shorts: { fr: "short", en: "shorts" },
  shirt: { fr: "chemise", en: "shirt" },
  top: { fr: "haut", en: "top" },
  tshirt: { fr: "t-shirt", en: "t-shirt" },
  sweater: { fr: "pull", en: "sweater" },
  glasses: { fr: "lunettes", en: "glasses" },
  hat: { fr: "chapeau", en: "hat" },
  cap: { fr: "casquette", en: "cap" },
  jewelry: { fr: "bijou", en: "jewelry" },
  watch: { fr: "montre", en: "watch" },
  belt: { fr: "ceinture", en: "belt" },
  scarf: { fr: "écharpe", en: "scarf" },
  swimwear: { fr: "maillot de bain", en: "swimsuit" },
};

/** Interrupteur du serveur (src/env.ts) : éteint par défaut, seul "true" exact l'allume. */
export function lensCategoryEnabled(): boolean {
  return env.LENS_CATEGORY_ENABLED;
}

/** Au-delà, la valeur n'est même pas comparée (le plus long identifiant fait 8 caractères). */
const CATEGORY_MAX_LENGTH = 32;

/** La catégorie reçue de l'app, ou null : absente, vide, trop longue, hors de la liste fermée (casse comprise),
 * caractères étranges. Jamais une erreur 400 : les apps installées n'envoient rien, et une valeur inattendue est
 * simplement ignorée (la recherche part sans catégorie, comme avant). */
export function parseLensCategory(value: unknown): LensCategory | null {
  if (typeof value !== "string" || value.length === 0 || value.length > CATEGORY_MAX_LENGTH) return null;
  return isLensCategory(value) ? value : null;
}

/** Le mot envoyé à Lens : en français si la recherche est en français (hl=fr), sinon en anglais. */
export function lensCategoryQuery(category: LensCategory, hl: string): string {
  const words = LENS_CATEGORY_WORDS[category];
  return hl === "fr" ? words.fr : words.en;
}
