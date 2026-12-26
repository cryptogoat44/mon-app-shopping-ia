// « Le prix baisse » (animation validée par le fondateur, 26 décembre 2026) : les chiffres du prix gardé descendent, chacun à
// sa place, jusqu'au nouveau prix. Logique pure, testée (tests/petits-gestes.test.ts).

export interface PriceColumn {
  /** Ce qui défile à cette place, du chiffre gardé au nouveau (« 2 », « 1 », « 0 ») ; un seul signe : il ne bouge pas. */
  steps: string[];
}

export interface PriceRoll {
  /** Le début du prix gardé que le nouveau n'a plus (le « 1 » de « 109 € » devenu « 89 € »). */
  lead: string;
  columns: PriceColumn[];
}

const isDigit = (sign: string) => /^\d$/.test(sign);

/** Les colonnes, du prix gardé (`from`) au nouveau (`to`), alignées par la droite. null : les deux ne s'écrivent pas pareil
 * (centimes d'un seul côté, prix plus long), le nouveau s'écrit simplement. */
export function priceColumns(from: string, to: string): PriceRoll | null {
  if (from === to || to === "" || to.length > from.length) return null;
  const shift = from.length - to.length;
  const columns: PriceColumn[] = [];
  for (let index = 0; index < to.length; index += 1) {
    const before = from[shift + index]!;
    const after = to[index]!;
    if (isDigit(before) !== isDigit(after) || (!isDigit(after) && before !== after)) return null;
    columns.push({ steps: isDigit(after) ? countdown(Number(before), Number(after)) : [after] });
  }
  return { lead: from.slice(0, shift), columns };
}

/** De `from` à `to` en descendant (3, 2, 1, 0, 9…). */
function countdown(from: number, to: number): string[] {
  const steps = (from - to + 10) % 10;
  return Array.from({ length: steps + 1 }, (_, index) => String((from - index + 10) % 10));
}

/** Les baisses déjà montrées depuis l'ouverture de l'app : revenir sur la fiche ne les rejoue pas. */
const shown = new Set<string>();

export function dropShown(id: string): boolean {
  return shown.has(id);
}

export function noteDropShown(id: string): void {
  shown.add(id);
}
