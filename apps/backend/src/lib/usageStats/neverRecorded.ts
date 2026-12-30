// Statistiques sur les pièces : ce qui n'est JAMAIS noté (avis de l'avocat du 30
// décembre 2026, point 16). Fonctions pures.
//
// La ligne entière est abandonnée, pas seulement la pièce : une ligne « recherche,
// sans pièce » au bon jour dirait déjà qu'il y avait quelque chose à cacher.
// Doute = rien :
// - un mot ou une marque de la liste (listes/piecesJamaisNotees.ts) dans le titre,
//   l'adresse ou le nom du site ;
// - la lecture la plus sévère du filtre de l'essayage dit lingerie ou maillot ;
// - un titre écrit dans un alphabet que ces listes ne savent pas lire ;
// - une pièce dont ni la catégorie ni la marque n'est reconnue.
import { PIECES_JAMAIS_NOTEES } from "../../listes/piecesJamaisNotees.js";
import { livePieceRefusal } from "../tryon/intimateWear.js";
import { sameWord, wordsOf } from "../tryon/wornPiece.js";
import type { PieceFacts, UsagePiece } from "./pieceFacts.js";

/** En dessous, un nom collé dans une adresse serait trop souvent un hasard. */
const GLUED_MIN = 5;

const THEMES = Object.values(PIECES_JAMAIS_NOTEES);
const asWords = (text: string) => wordsOf(text.replace(/œ/giu, "oe"));
const EXPRESSIONS = THEMES.flatMap((theme) => [...theme.mots, ...theme.marques]).map(asWords);
/** Dans le nom d'un site, les mots se touchent : « enviedefraise.com », « hijabstore.fr ». */
const GLUED = EXPRESSIONS.map((words) => words.join("")).filter((text) => text.length >= GLUED_MIN);

const names = (words: readonly string[]) =>
  EXPRESSIONS.some((expression) => words.some((_, at) => at + expression.length <= words.length && expression.every((word, offset) => sameWord(words[at + offset]!, word))));

/** Le nom du site, et le reste de l'adresse, lus comme des mots. */
function addressOf(merchantUrl: string): { host: string; rest: string } | null {
  try {
    const url = new URL(merchantUrl);
    return { host: url.hostname, rest: decodeURIComponent(`${url.pathname}${url.search}`) };
  } catch {
    return null;
  }
}

/** Un nom ou une adresse parle-t-il d'une pièce de la liste ? */
export function namesSensitivePiece(name: string | null, merchantUrl: string | null): boolean {
  if (names(asWords(name ?? ""))) return true;
  if (merchantUrl === null) return livePieceRefusal(name, "") === "intimate";
  const address = addressOf(merchantUrl);
  if (address === null) return true;
  const host = asWords(address.host);
  const glued = host.join("");
  return names(host) || GLUED.some((text) => glued.includes(text)) || names(asWords(address.rest)) || livePieceRefusal(name, merchantUrl) === "intimate";
}

/** Cette pièce ne doit-elle laisser aucune ligne ? `facts` : ce qui serait noté. */
export function neverRecorded(piece: UsagePiece, facts: PieceFacts): boolean {
  const letters = (piece.name ?? "").match(/\p{L}/gu) ?? [];
  if (letters.length === 0 || letters.some((letter) => !/\p{Script=Latin}/u.test(letter))) return true;
  return (facts.brand === null && facts.category === null) || namesSensitivePiece(piece.name, piece.merchantUrl);
}
