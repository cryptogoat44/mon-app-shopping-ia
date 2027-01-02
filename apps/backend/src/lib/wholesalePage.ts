// Une page où l'on n'achète pas UNE pièce (décision du fondateur du 30
// décembre 2026 : « c'était pas un truc qu'on pouvait faire un achat, c'était
// un truc qu'on pouvait commander en grosse quantité, une sorte d'usine »).
// Les sites de gros connus sont écartés par leur adresse
// (src/listes/sitesDeGros.ts) ; ici, les autres, d'après ce que la page dit
// elle-même, dans son texte visible :
// - une quantité minimum d'au moins 10 pièces (« MOQ : 100 », « Commande
//   minimum : 50 pièces ») ;
// - une demande de prix (« Request a quote », « Demander un devis »,
//   « Contacter le fournisseur ») ;
// - des mots de gros (« wholesale price », « prix de gros », « OEM/ODM ») ;
// - un prix caché aux particuliers (« Connectez-vous pour voir les prix »).
// Prudence : jamais sur un seul mot. Beaucoup de boutiques pour particuliers
// ont un lien « Prix de gros » ou « Demander un devis » en bas de page, un
// minimum de commande en euros, ou une option « logo à partir de 50 pièces ».
// - sans prix à l'unité lisible : la quantité minimum ET un autre signe, ou
//   les prix cachés aux particuliers ;
// - avec un prix lisible : la quantité minimum, la demande de prix ET les
//   mots de gros, tous les trois.
// Logique pure, sans réseau, testée (tests/sitesDeGros.test.ts).
import { decodeEntities } from "./shopPage.js";

/** En dessous, une quantité minimum peut être celle d'un lot de chaussettes. */
export const WHOLESALE_MIN_QUANTITY = 10;
/** Texte visible lu au plus. */
const MAX_TEXT = 200_000;

const UNIT = "(?:pcs?|pieces?|units?|unites?|sets?|pairs?|paires?|stuck|unidades|pezzi)";
const MINIMUM = "(?:moq|minimum order(?: quantity| qty)?|min\\.? ?order(?: quantity| qty)?|minimum de commande|commande minimum|quantite min(?:imum|imale)(?: de commande)?|mindestbestellmenge)";
const QUANTITY = "(\\d{1,3}(?:[ ,.]\\d{3})+|\\d{1,7})(?:[.,]\\d{1,2})?";
// « Min. order: 100 pieces », « Commande minimum : 50 pièces ».
const MINIMUM_THEN_UNITS = new RegExp(`\\b${MINIMUM}[^0-9a-z]{0,6}${QUANTITY} ?${UNIT}\\b`, "g");
// « MOQ: 100 » (le mot ne sert qu'aux quantités), jamais « MOQ 100 € ».
const MOQ_ALONE = new RegExp(`\\bmoq[^0-9a-z]{0,6}${QUANTITY}(?![\\d.,]| ?(?:€|\\$|£|eur|usd))`, "g");
// « 100 pieces (MOQ) », « 200 pcs min. order ».
const UNITS_THEN_MINIMUM = new RegExp(`\\b${QUANTITY} ?${UNIT} ?\\(? ?(?:moq|min\\.? ?order|minimum order)\\b`, "g");

const QUOTE = /\b(?:request (?:a |for )?quot(?:e|ation)|get (?:a )?quot(?:e|ation)|get (?:the )?(?:latest|best) price|demander un devis|demande de devis|send (?:an )?inquiry|contact(?:er)? (?:the |le )?(?:supplier|manufacturer|fournisseur|fabricant)|angebot anfordern)\b/;
const TRADE = /\b(?:wholesale prices?|factory prices?|fob price|bulk orders?|prix de gros|tarif de gros|prix d.usine|grosshandelspreis|oem ?(?:\/|&|and|et) ?odm)\b/;
const HIDDEN_PRICE =
  /\b(?:connectez.vous pour voir (?:les|nos|le) (?:prix|tarifs?)|(?:log ?in|sign ?in|register) (?:to|for) (?:see|view) (?:wholesale )?pric(?:e|es|ing)|(?:prix|tarifs?) reserves? aux (?:professionnels|revendeurs))\b/;

const HIDDEN_BLOCK = /^<(script|style|noscript|template)\b/i;

/** Le texte visible d'une page, en minuscules et sans accents : ni scripts,
 * ni styles, ni commentaires, ni balises. Une seule avancée dans la page : un
 * bloc jamais fermé arrête la lecture (aucune relecture depuis le début). */
export function visibleText(html: string): string {
  const parts: string[] = [];
  let at = 0;
  while (at < html.length) {
    const open = html.indexOf("<", at);
    if (open === -1) {
      parts.push(html.slice(at));
      break;
    }
    parts.push(html.slice(at, open));
    if (html.startsWith("<!--", open)) {
      const end = html.indexOf("-->", open + 4);
      if (end === -1) break;
      at = end + 3;
      continue;
    }
    const block = HIDDEN_BLOCK.exec(html.slice(open, open + 12));
    if (block) {
      const closing = new RegExp(`</${block[1]}`, "gi");
      closing.lastIndex = open;
      const found = closing.exec(html);
      if (!found) break;
      at = found.index + 1;
      // La balise fermante elle-même est sautée au tour suivant, comme une autre.
      const end = html.indexOf(">", at);
      if (end === -1) break;
      at = end + 1;
      continue;
    }
    const end = html.indexOf(">", open);
    if (end === -1) break;
    at = end + 1;
  }
  return decodeEntities(parts.join(" "))
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .slice(0, MAX_TEXT);
}

function asksForManyPieces(text: string): boolean {
  return [MINIMUM_THEN_UNITS, MOQ_ALONE, UNITS_THEN_MINIMUM].some((pattern) =>
    [...text.matchAll(pattern)].some((match) => Number(match[1]!.replace(/[ ,.]/g, "")) >= WHOLESALE_MIN_QUANTITY)
  );
}

/** Cette page ne vend-elle qu'en quantité, ou qu'aux professionnels ?
 * `unitPrice` : un prix à l'unité a été lu sur la page (lib/shopPage.ts).
 * Faux dans le doute. */
export function isWholesalePage(html: string, unitPrice: boolean): boolean {
  const text = visibleText(html);
  const quote = QUOTE.test(text);
  const trade = TRADE.test(text);
  const hidden = HIDDEN_PRICE.test(text);
  if (hidden && !unitPrice) return true;
  if (!quote && !trade) return false;
  if (!asksForManyPieces(text)) return false;
  return !unitPrice || (quote && trade);
}
