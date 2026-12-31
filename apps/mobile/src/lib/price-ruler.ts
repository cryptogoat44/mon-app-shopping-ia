// La réglette du prix (components/price-ruler.tsx ; retour du fondateur sur le build 15, point 10 : « on voit pas
// directement la possibilité de fixer un prix » ; croquis validé le 28 décembre 2026) : ses prix, purs et testés
// (tests/alerte-page.test.ts). Import relatif : fichier testé par vitest.
import { discountedTarget } from "./wish-alerts";

/** Jusqu'à la moitié du prix de la boutique. */
const FLOOR = 0.5;
const STEPS = [1, 5, 10, 50, 100, 500, 1000, 5000, 10000] as const;
/** Au plus ce nombre de traits : au-delà, l'écart entre deux prix grandit. */
const MOST_TICKS = 70;
/** Le prix proposé d'abord : 10 % de moins que celui de la boutique. */
const FIRST_DISCOUNT = 10;

/** Les prix de la réglette, du plus bas à celui de la boutique (le dernier). `saved` : le seuil déjà enregistré, à sa
 * place même s'il ne tombe pas sur un trait, ou s'il est plus bas que la réglette. */
export function rulerPrices(shopPrice: number, saved: number | null | undefined = null): number[] {
  const step = STEPS.find((one) => (shopPrice * (1 - FLOOR)) / one <= MOST_TICKS) ?? STEPS[STEPS.length - 1]!;
  const prices: number[] = [];
  for (let price = Math.max(step, Math.ceil((shopPrice * FLOOR) / step) * step); price < shopPrice; price += step) prices.push(price);
  prices.push(shopPrice);
  if (typeof saved === "number" && saved > 0 && saved < shopPrice && !prices.includes(saved)) prices.push(saved);
  return prices.sort((a, b) => a - b);
}

/** Le prix proposé à l'ouverture : le seuil enregistré, sinon le trait juste sous 10 % de moins. */
export function firstPrice(prices: readonly number[], shopPrice: number, saved: number | null = null): number {
  if (saved !== null && prices.includes(saved)) return saved;
  const wanted = discountedTarget(shopPrice, FIRST_DISCOUNT);
  return prices.filter((price) => price <= wanted).pop() ?? prices[0]!;
}

/** De combien ce prix est sous celui de la boutique, en pour cent entier (jamais 0 % pour un prix plus bas). */
export function shareBelow(price: number, shopPrice: number): number {
  return Math.max(1, Math.round((1 - price / shopPrice) * 100));
}

/** Le trait d'un prix : le sien, ou le suivant ; le dernier au-delà du prix de la boutique. */
export function priceIndex(prices: readonly number[], value: number): number {
  const found = prices.findIndex((price) => price >= value);
  return found < 0 ? prices.length - 1 : found;
}

/** Le trait le plus proche d'une place de la réglette (élan et rebond compris : jamais hors des prix). */
export function priceAt(prices: readonly number[], place: number): number {
  return Math.min(prices.length - 1, Math.max(0, Math.round(place)));
}
