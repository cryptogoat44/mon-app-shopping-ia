// Croquis 49 « Un exemple guidé au premier lancement » (validé par le fondateur le 16 décembre 2026 ; analyse
// « expérience », n° 5) : le guide de la première recherche finit sur « Essayez sur cet exemple ». Un dessin qui
// appartient à Spotto (components/example-art.tsx : aucune photo, aucune image d'un tiers), le membre entoure le sac,
// et « Voir le résultat » montre un résultat PRÉPARÉ, rangé dans l'app (example-guide.json) : aucune demande au
// serveur, aucune recherche comptée, aucun lien (ni boutique réelle, ni lien affilié). Les boutiques et les prix sont
// fictifs et dits comme tels à l'écran ; leurs noms viennent des catalogues de langue (exampleGuide.shops). Puis
// « À vous » ramène aux trois façons d'entrer de Spotter (décision du fondateur du 16 décembre 2026).
// Logique pure, testée ; imports relatifs (fichier lu par vitest).
import type { CropRect } from "@monapp/shared-types";
import data from "./example-guide.json";

/** L'écran de l'exemple (app/(app)/exemple.tsx). */
export const EXAMPLE_ROUTE = "/exemple" as const;

/** Le repère du dessin de l'exemple (points), donc la forme du cadre où l'on entoure. */
export const EXAMPLE_IMAGE: { width: number; height: number } = { width: data.image.width, height: data.image.height };

/** Où est le sac dans le dessin, en proportions de l'image (0 à 1), comme la zone entourée. */
export const EXAMPLE_PIECE: CropRect = { x: data.piece.x, y: data.piece.y, width: data.piece.width, height: data.piece.height };

/** Le tracé doit couvrir au moins cette part du sac… */
export const EXAMPLE_MIN_COVER = 0.6;
/** … sans prendre plus de ce quart de l'image (toute la silhouette n'est pas « le sac »). */
export const EXAMPLE_MAX_AREA = 0.25;

/** Une boutique du résultat préparé : son rang dans `exampleGuide.shops` (catalogues), son prix. */
export interface ExampleOffer {
  shop: number;
  price: number;
  currency: string;
}

function overlap(a: CropRect, b: CropRect): number {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return width > 0 && height > 0 ? width * height : 0;
}

/** La zone entourée convient-elle pour l'essai ? Elle couvre l'essentiel du sac, sans englober toute la silhouette.
 * Sinon l'écran le dit (« entourez le sac, au plus près ») et « Voir le résultat » attend. */
export function exampleZoneFits(crop: CropRect): boolean {
  const piece = EXAMPLE_PIECE.width * EXAMPLE_PIECE.height;
  if (!(piece > 0)) return false;
  return overlap(crop, EXAMPLE_PIECE) / piece >= EXAMPLE_MIN_COVER && crop.width * crop.height <= EXAMPLE_MAX_AREA;
}

/** Les boutiques du résultat préparé, de la moins chère à la plus chère ; seulement des prix lisibles et des rangs
 * connus (`shopCount` : le nombre de noms du catalogue). La première est la « meilleure proposition ». */
export function exampleOffers(shopCount: number): ExampleOffer[] {
  return data.offers
    .filter((offer) => Number.isInteger(offer.shop) && offer.shop >= 0 && offer.shop < shopCount && Number.isFinite(offer.price) && offer.price > 0)
    .map((offer) => ({ shop: offer.shop, price: offer.price, currency: data.currency }))
    .sort((a, b) => a.price - b.price);
}
