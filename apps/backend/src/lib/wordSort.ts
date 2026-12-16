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

import { BRAND_PHRASES, COLOUR_SHADES, COLOUR_WORDS, DESCRIPTOR_WORDS, ENGLISH_PIECE_WORDS, FRENCH_MARKERS, FRENCH_PIECE_WORDS, isTranslationForm, MATERIAL_WORDS, PIECE_FAMILIES, translationsOf } from "./fashionWords.js";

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
// leur pièce PRINCIPALE est de la même famille, et elles nomment chaque
// couleur et chaque matière données. Rien n'est retiré ; sans pleine,
// l'ordre ne bouge pas et l'app le dit honnêtement (wordsUnmatched). Sans mot
// de pièce (« rose » seul, une marque) : le tri d'avant (sortByWords).
// La pièce principale d'un nom (ou des mots du membre) :
// - seulement avant « with / avec / and / et / featuring / & / + » (« Black
//   sneakers with white sole » : des baskets noires ; « Skirt and top set » :
//   une jupe) — sauf « et / and » entre deux couleurs (« noire et blanche ») ;
// - en français, la première pièce nommée (« veste en jean » : une veste ;
//   « robe chemise » : une robe) ; en anglais, la dernière de son morceau
//   (« shirt dress » : une robe ; « Tommy … pink jacket » : une veste ; « short
//   sleeve shirt » : une chemise). Français : un petit mot français (« de »,
//   « en »…) ou un premier mot de pièce seulement français ;
// - « jean » suivi de « paul », « Pull&Bear », « pull-on », « rose gold »,
//   « off-white »… ne sont ni une pièce ni une couleur (fashionWords.ts).

type Token = { word: string } | { boundary: "soft" | "hard" };

const HARD_WORDS: ReadonlySet<string> = new Set(["with", "avec", "featuring", "and", "et"]);

/** Le texte en minuscules sans accents, marques et mots composés réglés, découpé en mots et séparateurs. */
function tokensOf(text: string): Token[] {
  let flat = text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  for (const brand of BRAND_PHRASES) flat = flat.replace(brand, " ");
  flat = flat
    .replace(/\bt[\s-]?shirts?\b/g, (m) => (m.endsWith("s") ? " tshirts " : " tshirt "))
    .replace(/\btee[\s-]shirts?\b/g, " tshirt ")
    .replace(/\bpull[\s-]+on\b/g, " pullon ")
    .replace(/\bpull[\s-]+over(s?)\b/g, " pullover$1 ")
    .replace(/\bboot[\s-]+cut\b/g, " bootcut ")
    .replace(/\brose[\s-]+(gold|golden|dore|doree)\b/g, " $1 ")
    // Build 11 (décision du fondateur du 15 décembre 2026) : mots composés lus comme UNE pièce
    // (« talons hauts » : des talons, jamais un « haut ») ; « jaune banane » est une couleur, pas un sac.
    .replace(/\btalons?[\s-]+(?:hauts?|aiguilles?)\b/g, " talons ")
    .replace(/\b(?:hauts?|petits?)[\s-]+talons?\b/g, " talons ")
    .replace(/\bjaune[\s-]+banane\b/g, " jaune ")
    .replace(/\bflip[\s-]?flops?\b/g, " flipflop ")
    .replace(/\bnu[\s-]+pieds?\b/g, " nupieds ")
    .replace(/\bmary[\s-]+janes?\b/g, " maryjane ")
    .replace(/\bcoupe[\s-]+vents?\b/g, " coupevent ")
    .replace(/\bporte[\s-]+monnaies?\b/g, " portemonnaie ")
    .replace(/\bfanny[\s-]+packs?\b/g, " fannypack ")
    .replace(/\bpolo[\s-]+shirts?\b/g, " polo ")
    .replace(/\bw\//g, " with ");
  const tokens: Token[] = [];
  // Séparateurs : « - », « | », « , », parenthèses… (morceaux) ; « & », « + » (fin de la pièce principale).
  for (const part of flat.split(/(\s[-–—|·•/]\s|[,;()[\]|]|&|\+)/u)) {
    if (part === undefined || part === "") continue;
    if (/^(?:&|\+)$/.test(part)) tokens.push({ boundary: "hard" });
    else if (/^(?:\s[-–—|·•/]\s|[,;()[\]|])$/u.test(part)) tokens.push({ boundary: "soft" });
    else for (const word of part.split(/[^\p{L}\p{N}]+/u).filter(Boolean)) tokens.push({ word });
  }
  return tokens;
}

/** Le mot, puis ses singuliers possibles (« jeans » → « jean », « dresses » → « dress », « derbies » → « derby »). */
function singularForms(word: string): string[] {
  const forms = [word];
  if (word.length > 3 && (word.endsWith("s") || word.endsWith("x"))) forms.push(word.slice(0, -1));
  if (word.length > 4 && word.endsWith("es")) forms.push(word.slice(0, -2));
  if (word.length > 4 && word.endsWith("ies")) forms.push(`${word.slice(0, -3)}y`);
  return forms;
}

/** Les groupes (familles de pièces, couleurs ou matières) auxquels le mot appartient, par indice. */
function groupsOf(word: string, groups: readonly (readonly string[])[]): number[] {
  const forms = singularForms(word);
  const found: number[] = [];
  groups.forEach((group, index) => {
    if (forms.some((form) => group.includes(form))) found.push(index);
  });
  return found;
}

const isPieceWord = (word: string) => groupsOf(word, PIECE_FAMILIES).length > 0;
const isColourWord = (word: string) => groupsOf(word, COLOUR_WORDS).length > 0;
const inSet = (word: string, set: ReadonlySet<string>) => singularForms(word).some((form) => set.has(form));

/** Build 11 : les mots qui disent « à talons » dans un nom, et la famille des talons (celle de « talon »). */
const HEEL_WORDS: ReadonlySet<string> = new Set(["talon", "heel", "heeled", "stiletto"]);
const HEEL_FAMILIES: readonly number[] = groupsOf("talon", PIECE_FAMILIES);

const colourGroupOf = (marker: string) => COLOUR_WORDS.findIndex((group) => group.includes(marker));
/** Nuance → groupe de base (« marine » → « bleu »), par indice. */
const SHADE_TO_BASE: ReadonlyMap<number, number> = new Map(COLOUR_SHADES.map(([shade, base]) => [colourGroupOf(shade), colourGroupOf(base)]));

interface ParsedName {
  /** Familles de la pièce principale (vide : aucune pièce nommée). */
  families: Set<number>;
  /** Couleurs, dans l'ordre : chaque suite de mots de couleur liés par une nuance forme une seule couleur. */
  colours: Set<number>[];
  materials: Set<number>[];
  /** Build 11 : « à talons », « heeled », « high heel » ailleurs que dans la pièce principale (« Heeled sandals »). */
  heeled: boolean;
}

/** Lit un nom de proposition, ou les mots du membre : sa pièce principale, ses couleurs, ses matières. */
function parseName(text: string): ParsedName {
  const tokens = tokensOf(text);
  // La partie principale : jusqu'au premier séparateur fort qui suit une pièce (« et/and » entre deux couleurs n'en est pas un).
  const clause: Token[] = [];
  let pieceSeen = false;
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]!;
    const hard =
      ("boundary" in token && token.boundary === "hard") ||
      ("word" in token && HARD_WORDS.has(token.word) && !((token.word === "et" || token.word === "and") && isColourAround(tokens, index)));
    if (hard) {
      if (pieceSeen) break;
      clause.push({ boundary: "soft" });
      continue;
    }
    if ("word" in token && isPieceWord(token.word)) pieceSeen = true;
    clause.push(token);
  }
  const words = clause.flatMap((token) => ("word" in token ? [token.word] : []));
  const french = tokens.some((token) => "word" in token && FRENCH_MARKERS.has(token.word)) || (() => {
    const first = words.find((word) => isPieceWord(word) && (inSet(word, FRENCH_PIECE_WORDS) || inSet(word, ENGLISH_PIECE_WORDS)));
    return first !== undefined && inSet(first, FRENCH_PIECE_WORDS);
  })();
  let head: string | undefined;
  if (french) {
    head = words.find(isPieceWord);
  } else {
    // Anglais : la dernière pièce du premier morceau qui en nomme une.
    let segment: string[] = [];
    for (const token of [...clause, { boundary: "soft" } as Token]) {
      if ("word" in token) segment.push(token.word);
      else if (segment.some(isPieceWord)) break;
      else segment = [];
    }
    head = [...segment].reverse().find(isPieceWord);
  }
  const families = new Set(head ? groupsOf(head, PIECE_FAMILIES) : []);

  const colours: Set<number>[] = [];
  let previous: Set<number> | null = null;
  for (const word of words) {
    const groups = groupsOf(word, COLOUR_WORDS);
    if (groups.length === 0) {
      previous = null;
      continue;
    }
    const linked = previous !== null && groups.some((group) => [...previous!].some((other) => SHADE_TO_BASE.get(group) === other || SHADE_TO_BASE.get(other) === group));
    if (linked) for (const group of groups) previous!.add(group);
    else {
      previous = new Set(groups);
      colours.push(previous);
    }
  }

  const materials: Set<number>[] = [];
  for (const word of words) {
    // « jean » est la pièce quand il est la pièce principale ; ailleurs (« veste en jean »), la matière.
    if (word === head && isPieceWord(word)) continue;
    const groups = groupsOf(word, MATERIAL_WORDS);
    if (groups.length > 0) materials.push(new Set(groups));
  }
  const heeled = words.some((word) => word !== head && singularForms(word).some((form) => HEEL_WORDS.has(form)));
  return { families, colours, materials, heeled };
}

/** « et / and » entre deux mots de couleur (« noire et blanche ») : pas une fin de pièce. */
function isColourAround(tokens: readonly Token[], index: number): boolean {
  const before = tokens[index - 1];
  const after = tokens[index + 1];
  return before !== undefined && after !== undefined && "word" in before && "word" in after && isColourWord(before.word) && isColourWord(after.word);
}

/** Une couleur demandée accepte ses nuances (« bleu » : marine aussi). */
function withShades(colour: ReadonlySet<number>): Set<number> {
  const accepted = new Set(colour);
  for (const [shade, base] of SHADE_TO_BASE) if (colour.has(base)) accepted.add(shade);
  return accepted;
}

// ---- Build 11 (décision du fondateur du 15 décembre 2026) : les mots que le vocabulaire ne connaît pas ----
// L'IA qui resserre la zone (lib/namedPieceAi.ts) n'était demandée qu'avec
// un mot de pièce connu : « talons », inconnu, la coupait aussi. Elle l'est
// désormais pour tout mot inconnu ; seuls des mots qui ne font que préciser
// (couleur, matière, motif, taille, pour qui, coupe : DESCRIPTOR_WORDS) ou les
// petits mots la sautent encore. Même lecture que le tri : marques faites de
// mots de pièce effacées, mots composés collés.

const isDescriptorWord = (word: string) =>
  /^\p{N}+$/u.test(word) || isColourWord(word) || groupsOf(word, MATERIAL_WORDS).length > 0 || inSet(word, DESCRIPTOR_WORDS);

/** Les mots du membre qui ne sont ni une pièce, ni une précision connue, ni un petit mot (vide : tout est connu). */
export function unknownWords(text: string | null | undefined): string[] {
  const words = tokensOf(text ?? "").flatMap((token) => ("word" in token ? [token.word] : []));
  return [...new Set(words.filter((word) => word.length >= 2 && !SMALL_WORDS.has(word) && !FRENCH_MARKERS.has(word) && !isPieceWord(word) && !isDescriptorWord(word)))];
}

export interface PieceRequest {
  families: ReadonlySet<number>;
  colours: readonly ReadonlySet<number>[];
  materials: readonly ReadonlySet<number>[];
}

/** Ce que les mots demandent : la famille de la pièce principale, ses
 * couleurs (nuances comprises) et ses matières. Aucune pièce : null. */
export function requestedPiece(text: string | null | undefined): PieceRequest | null {
  const parsed = parseName(text ?? "");
  if (parsed.families.size === 0) return null;
  return { families: parsed.families, colours: parsed.colours.map(withShades), materials: parsed.materials };
}

/** La pièce principale du nom est-elle de la même famille, et le nom nomme-t-il chaque couleur et chaque matière demandées ? */
export function nameIsFullMatch(name: string, request: PieceRequest): boolean {
  const parsed = parseName(name);
  // Build 11 (« talons », 15 décembre 2026) : une sandale, une mule ou une bottine à talons est aussi « des talons »
  // — du côté du NOM seulement (les mots « sandales à talons » ne trouvent pas des escarpins).
  const families = parsed.heeled ? new Set([...parsed.families, ...HEEL_FAMILIES]) : parsed.families;
  if (![...families].some((family) => request.families.has(family))) return false;
  const named = (wanted: ReadonlySet<number>, found: readonly Set<number>[]) => found.some((set) => [...set].some((group) => wanted.has(group)));
  return request.colours.every((colour) => named(colour, parsed.colours)) && request.materials.every((material) => named(material, parsed.materials));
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
