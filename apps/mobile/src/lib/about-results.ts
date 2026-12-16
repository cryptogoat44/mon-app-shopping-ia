// Croquis 47 « Une seule explication » (validé par le fondateur le 16 décembre 2026, analyse « expérience » n° 15) :
// sur l'écran Résultat, les ⓘ éparpillés (verdict, mention de boutique, stock, prix lu sur le site, lien affilié) ne
// s'ouvrent plus chacun sur leur paragraphe ; UN « À propos ⓘ » ouvre une feuille aux sections courtes
// (components/about-results.tsx). Ici, la règle seule : quelles sections s'appliquent à CE résultat, d'après ce qu'il
// montre. Les mentions courtes restent écrites à côté de chaque lien (« Lien affilié », « Prix lu sur le site »,
// « En stock »…). Logique pure, testée. Imports relatifs : fichier lu par vitest.
import type { Piece } from "../api/types";
import { isAffiliateLink } from "./affiliate-link";
import { shownPrice, shownStock } from "./shop-offer";

/** Les sections, dans l'ordre de la feuille (croquis 47) : la ressemblance et les prix toujours, le reste s'il s'applique. */
export type AboutSection = "likeness" | "marks" | "prices" | "affiliate" | "resale";

/** Ce que montre le résultat, et que la feuille doit expliquer. */
export interface AboutFacts {
  /** La phrase du verdict est affichée (components/verdict-line.tsx). */
  verdict: boolean;
  /** Au moins une mention de boutique (« Boutique officielle de la marque », « Boutique connue », « Prix inhabituellement bas »). */
  marks: boolean;
  /** Une pièce chez la boutique de sa marque (lib/price-first.ts) : la règle « en premier dans Pertinence » est dite. */
  brandFirst: boolean;
  /** Au moins un « En stock » ou « Épuisée ». */
  stock: boolean;
  /** La plus ancienne lecture d'un « Prix lu sur le site » (ISO) ; null : aucun prix lu. */
  readSince: string | null;
  /** Au moins un lien affilié (la règle unique, lib/affiliate-link.ts ; aucun aujourd'hui). */
  affiliate: boolean;
  /** « Seconde main de luxe » est proposée (une seule maison retenue par le serveur). */
  resale: boolean;
}

type FactPiece = Pick<Piece, "offerMark" | "brandShop" | "inStock" | "stockReadOnSite" | "shopOffer" | "priceFrom" | "currency" | "priceReadOnSite" | "affiliateUrl" | "merchantUrl">;

/** Les faits d'un résultat : ses propositions (toutes sections), la phrase du verdict, la seconde main. */
export function aboutFacts(pieces: readonly FactPiece[], shown: { verdict: boolean; resale: boolean }): AboutFacts {
  let readSince: string | null = null;
  for (const piece of pieces) {
    // Même règle que la mention « Prix lu sur le site » (components/shop-price-note.tsx).
    const at = shownPrice(piece)?.read && piece.shopOffer ? piece.shopOffer.readAt : null;
    if (at !== null && Number.isFinite(Date.parse(at)) && (readSince === null || Date.parse(at) < Date.parse(readSince))) readSince = at;
  }
  return {
    verdict: shown.verdict,
    marks: pieces.some((piece) => Boolean(piece.offerMark)),
    brandFirst: pieces.some((piece) => piece.brandShop === true),
    stock: pieces.some((piece) => shownStock(piece) !== null),
    readSince,
    affiliate: pieces.some((piece) => isAffiliateLink(piece)),
    resale: shown.resale,
  };
}

/** Les sections de la feuille, seulement celles qui s'appliquent ; « Ressemblance » et « Prix et stock » toujours. */
export function aboutSections(facts: AboutFacts): AboutSection[] {
  const sections: AboutSection[] = ["likeness"];
  if (facts.marks) sections.push("marks");
  sections.push("prices");
  if (facts.affiliate) sections.push("affiliate");
  if (facts.resale) sections.push("resale");
  return sections;
}
