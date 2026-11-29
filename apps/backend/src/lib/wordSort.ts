// Tri par les mots d'une photo (petit lot 2, décision du fondateur du 27
// octobre 2026). Les mots tapés sous la photo ne partent jamais vers Google
// Lens et ne sont pas enregistrés avec la recherche : ils servent seulement à
// remonter en tête les propositions dont le nom contient un des mots.
// - Accents et majuscules ignorés ; un mot compte aussi au début d'un mot plus
//   long (« noir » trouve « noire », « veste » trouve « vestes »).
// - Rien n'est retiré, caché ni marqué : les autres propositions gardent leur
//   ordre, juste après. Si aucune ne correspond, l'ordre ne change pas.
// - Les petits mots courants (« la », « en », « the »…) ne comptent pas.
// - Un mot compte aussi pour ses traductions courantes (lib/fashionWords.ts :
//   « veste en cuir noir » trouve « Black leather jacket ») ; les marques
//   passent telles quelles.

import { COLOUR_WORDS, isTranslationForm, PIECE_FAMILIES, translationsOf } from "./fashionWords.js";

/** Petits mots qui ne désignent pas une pièce (français et anglais). Exportés
 * pour le tri léger de la voie C (lib/lightSort.ts). */
export const SMALL_WORDS: ReadonlySet<string> = new Set([
  "le", "la", "les", "un", "une", "des", "de", "du", "en", "et", "au", "aux", "avec", "pour", "sur", "dans", "par", "ma", "mon", "mes", "ce", "cette", "ces", "qui", "que",
  "the", "an", "of", "with", "and", "for", "in", "on", "my", "this", "that",
]);

/** Minuscules, sans accents, découpé en mots (lettres et chiffres). Même
 * découpage pour le tri léger et les contrôles de la requête de la voie C. */
export function wordsOf(text: string): string[] {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/** Les mots qui comptent pour le tri : 2 lettres au moins, hors petits mots courants. */
export function significantWords(text: string): string[] {
  return [...new Set(wordsOf(text).filter((word) => word.length >= 2 && !SMALL_WORDS.has(word)))];
}

/** Le nom contient-il un des mots (au début d'un de ses mots), ou une de ses traductions ? */
export function nameMatches(name: string, words: readonly string[]): boolean {
  const nameWords = wordsOf(name);
  return words.some((word) => {
    const translations = [...translationsOf(word)];
    return nameWords.some((nameWord) => nameWord.startsWith(word) || translations.some((translation) => isTranslationForm(nameWord, translation)));
  });
}

/** Remonte en tête, dans leur ordre, les propositions dont le nom contient un
 * des mots ; les autres suivent, dans leur ordre. `sorted` : au moins une
 * proposition correspond (l'app l'indique alors au-dessus des résultats). */
export function sortByWords<T extends { productName: string }>(matches: readonly T[], text: string | null | undefined): { matches: T[]; sorted: boolean } {
  const words = significantWords(text ?? "");
  if (words.length === 0) return { matches: [...matches], sorted: false };
  const first = matches.filter((match) => nameMatches(match.productName, words));
  if (first.length === 0) return { matches: [...matches], sorted: false };
  return { matches: [...first, ...matches.filter((match) => !nameMatches(match.productName, words))], sorted: true };
}

// ---- Tri par pièce (retours du build 4, lot 7A, 29 novembre 2026) ----
// Le cas du fondateur : toute une personne entourée, « pantalon rose » écrit,
// et un blouson en tête. Un seul mot suffisait à remonter une proposition
// (« Rose quartz bomber jacket » passait devant pour « pantalon rose »). Quand
// les mots nomment une PIÈCE, seules comptent les propositions « pleines » :
// leur nom nomme une pièce de la même famille ET chaque couleur donnée. Rien
// n'est retiré ; sans pleine, l'ordre ne bouge pas et l'app le dit
// honnêtement (wordsUnmatched). Sans mot de pièce (« rose » seul, une
// marque) : le tri d'avant (sortByWords), à l'identique.

/** Les mots d'un texte, « t-shirt » lu comme un seul mot (« tshirt »). */
function pieceWordsOf(text: string): string[] {
  const words = wordsOf(text);
  const merged: string[] = [];
  for (let index = 0; index < words.length; index += 1) {
    if ((words[index] === "t" || words[index] === "tee") && words[index + 1]?.startsWith("shirt")) {
      merged.push(`tshirt${words[index + 1]!.slice("shirt".length)}`);
      index += 1;
    } else {
      merged.push(words[index]!);
    }
  }
  return merged;
}

/** Le mot, puis ses singuliers possibles (« jeans » → « jean », « dresses » → « dress »). */
function singularForms(word: string): string[] {
  const forms = [word];
  if (word.length > 3 && (word.endsWith("s") || word.endsWith("x"))) forms.push(word.slice(0, -1));
  if (word.length > 4 && word.endsWith("es")) forms.push(word.slice(0, -2));
  return forms;
}

/** Les groupes (familles de pièces ou couleurs) auxquels le mot appartient, par indice. */
function groupsOf(word: string, groups: readonly (readonly string[])[]): number[] {
  const forms = singularForms(word);
  const found: number[] = [];
  groups.forEach((group, index) => {
    if (forms.some((form) => group.includes(form))) found.push(index);
  });
  return found;
}

/** Ce que les mots demandent : les familles de pièces nommées, et une liste
 * de couleurs (chacune : les groupes où le mot se trouve). Aucune pièce : null. */
export function requestedPiece(text: string | null | undefined): { families: Set<number>; colours: Set<number>[] } | null {
  const families = new Set<number>();
  const colours: Set<number>[] = [];
  for (const word of pieceWordsOf(text ?? "")) {
    for (const family of groupsOf(word, PIECE_FAMILIES)) families.add(family);
    const colourGroups = groupsOf(word, COLOUR_WORDS);
    if (colourGroups.length > 0) colours.push(new Set(colourGroups));
  }
  return families.size > 0 ? { families, colours } : null;
}

/** Le nom nomme-t-il une pièce de la même famille, et chaque couleur demandée ? */
export function nameIsFullMatch(name: string, request: { families: ReadonlySet<number>; colours: readonly ReadonlySet<number>[] }): boolean {
  const nameWords = pieceWordsOf(name);
  const piece = nameWords.some((word) => groupsOf(word, PIECE_FAMILIES).some((family) => request.families.has(family)));
  if (!piece) return false;
  return request.colours.every((colour) => nameWords.some((word) => groupsOf(word, COLOUR_WORDS).some((group) => colour.has(group))));
}

export interface PieceSortResult<T> {
  matches: T[];
  /** Au moins une proposition remontée (l'app l'indique au-dessus des résultats). */
  sorted: boolean;
  /** Avec un mot de pièce : nombre de propositions pleines, en tête. 0 sinon. */
  fullCount: number;
  /** Les mots nomment une pièce, et aucune proposition ne la nomme. */
  unmatched: boolean;
}

/** Tri par pièce : avec un mot de pièce, les pleines en tête dans leur ordre,
 * le reste ensuite dans son ordre ; sans pleine, l'ordre ne change pas.
 * Sans mot de pièce : sortByWords, à l'identique. */
export function sortByPiece<T extends { productName: string }>(matches: readonly T[], text: string | null | undefined): PieceSortResult<T> {
  const request = requestedPiece(text);
  if (!request) return { ...sortByWords(matches, text), fullCount: 0, unmatched: false };
  const full = matches.filter((match) => nameIsFullMatch(match.productName, request));
  if (full.length === 0) return { matches: [...matches], sorted: false, fullCount: 0, unmatched: true };
  return { matches: [...full, ...matches.filter((match) => !full.includes(match))], sorted: true, fullCount: full.length, unmatched: false };
}
