// Le champ « Date de naissance » de l'app (premier essayage, croquis « accord » validé par le fondateur le
// 30 décembre 2026) : huit chiffres tapés à la suite au pavé numérique, écrits « 14 / 05 / 1994 ». Les barres se
// posent toutes seules et s'effacent avec le chiffre qui les précède. Le jour vient toujours en premier, dans les
// deux langues. Rien n'est gardé : la date part une fois au serveur, qui ne retient que « majeur » ou « mineur ».
// Logique pure, testée (tests/tryon-cabin.test.ts).

const SEPARATOR = " / ";
const DIGITS = 8;

const digitsOf = (text: string): string => text.replace(/\D/g, "").slice(0, DIGITS);

/** Les chiffres, écrits « JJ / MM / AAAA » au fil de la frappe. La barre suit dès que le jour (ou le mois) est complet. */
function written(digits: string): string {
  const [day, month, year] = [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)];
  if (digits.length < 2) return day;
  if (digits.length < 4) return `${day}${SEPARATOR}${month}`;
  return `${day}${SEPARATOR}${month}${SEPARATOR}${year}`;
}

/** Ce que montre le champ après une frappe. `before` : ce qu'il montrait. Effacer une barre efface le chiffre d'avant. */
export function typeBirthDate(before: string, typed: string): string {
  const digits = digitsOf(typed);
  const erasedSeparator = typed.length < before.length && digits === digitsOf(before);
  return written(erasedSeparator ? digits.slice(0, -1) : digits);
}

/** « 14 / 05 / 1994 » → « 1994-05-14 », la forme du serveur ; vide tant que la date n'est pas entière. */
export function isoBirthDate(text: string): string {
  const digits = digitsOf(text);
  return digits.length === DIGITS ? `${digits.slice(4)}-${digits.slice(2, 4)}-${digits.slice(0, 2)}` : "";
}
