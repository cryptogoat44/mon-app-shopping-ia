// Version 6 : la largeur vraie d'un texte, lettre par lettre, pour décider d'une mise en page AVANT de dessiner. Plus fin
// que lib/text-fit.ts (wordWidthEm), qui compte chaque lettre au plus large de sa famille pour ne jamais couper un mot :
// ici, compter large passerait une rangée sur deux lignes, ou laisserait une ligne vide, alors que tout tient.
// Logique pure ; fichier lu par vitest.

type Letters = readonly (readonly [number, string])[];

/** La police de l'app (Inter 400, mesurée ; celle du téléphone est un peu plus étroite : juste ou à peine large). */
const SYSTEM: Letters = [
  [0.24, "ijl"],
  [0.28, "I\u2019'\u02bc .,:;!|\u00b7\u00a0\u202f"],
  [0.33, "t"],
  [0.37, "/()fr"],
  [0.41, "1"],
  [0.46, "-"],
  [0.53, "s"],
  [0.56, "kxzavy"],
  [0.58, "ceJL7?"],
  [0.6, "hnuoFE"],
  [0.62, "bdgpq2356890"],
  [0.64, "ZPRS&BT4"],
  [0.68, "\u2212+KXY\u20ac$\u00a3"],
  [0.7, "AV"],
  [0.74, "DCHUGN"],
  [0.77, "OQ"],
  [0.82, "w"],
  [0.89, "mM"],
  [1, "%W\u0153\u00e6"],
];

/** La police éditoriale (Bodoni Moda Medium, lue dans son fichier) : la même partout. */
const SERIF: Letters = [
  [0.23, "'\u2019"],
  [0.25, " \u00a0"],
  [0.31, "ij"],
  [0.35, "lt-"],
  [0.41, "fI"],
  [0.45, "s1"],
  [0.47, "rz"],
  [0.49, "J"],
  [0.52, "c57"],
  [0.54, "ea3v"],
  [0.56, "oy28"],
  [0.58, "69xS"],
  [0.61, "hnFguL4Z"],
  [0.63, "bdkpqE0"],
  [0.68, "PBT"],
  [0.74, "CKRUDY"],
  [0.78, "GOQHwANVX"],
  [0.88, "mM"],
  [1.05, "W\u0153\u00e6"],
];

const table = (letters: Letters) => new Map(letters.flatMap(([em, chars]) => [...chars].map((letter) => [letter, em] as const)));
const WIDTHS = { system: table(SYSTEM), serif: table(SERIF) } as const;
/** Une capitale inconnue, une autre lettre, un émoji. */
const OTHER_EM = { capital: 0.78, letter: 0.62, wide: 1.3 } as const;

/** Largeur d'un texte d'une ligne, en fois la taille de la police. */
export function textWidthEm(text: string, family: keyof typeof WIDTHS = "system"): number {
  const widths = WIDTHS[family];
  let em = 0;
  // Une lettre accentuée a la largeur de sa lettre : l'accent, à part, ne compte pas.
  for (const letter of text.normalize("NFD").replace(/[\u0300-\u036f]/g, "")) {
    em += widths.get(letter) ?? ((letter.codePointAt(0) ?? 0) >= 0x2600 ? OTHER_EM.wide : letter !== letter.toLowerCase() ? OTHER_EM.capital : OTHER_EM.letter);
  }
  return em;
}
