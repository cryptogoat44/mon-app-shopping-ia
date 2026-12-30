// PROGRAMMES D'AFFILIATION — liste que le fondateur peut faire compléter.
//
// À quoi elle sert : quand une boutique a accepté Spotto dans son programme
// d'affiliation, « Voir chez … » passe par le lien de son réseau, qui compte
// l'achat. La règle entière est dans src/lib/affiliation/programmes.ts.
//
// AWIN N'A PAS BESOIN DE CETTE LISTE : le serveur lit lui-même, toutes les
// 6 heures, les programmes Awin qui ont accepté Spotto (lib/affiliation/awin.ts).
// Cette liste sert aux autres réseaux (Rakuten, CJ, Partnerize, impact.com,
// Tradedoubler, Kwanko, Effinity…).
//
// Comment ajouter une boutique :
// 1. Attendre l'accord écrit de la boutique dans le tableau de bord du réseau.
// 2. Y fabriquer un lien vers une page de la boutique (« lien profond », ou
//    « deep link ») et le copier.
// 3. Une ligne par boutique :
//    - boutique : son nom ;
//    - adresses : ses noms de site, sans « https:// » ni « www. », en
//      minuscules (les sous-domaines sont compris ; chaque pays est une
//      adresse à part) ;
//    - reseau : le nom du réseau, pris dans RESEAUX ci-dessous ;
//    - lien : le lien copié, où l'adresse de la page est remplacée par {page}
//      et la référence du clic par {ref} (facultative) ; {piece}, la référence
//      de la pièce, si le réseau accepte une deuxième référence.
//    Exemple :
//    { boutique: "Exemple", adresses: ["exemple.com"], reseau: "partnerize", lien: "https://prf.hn/click/camref:1234abcde/pubref:{ref}/destination:{page}" },
// 4. Ces numéros ne sont pas des secrets : ils se lisent dans chaque lien.
//    Une clé d'accès (API), elle, ne va JAMAIS ici.
// 5. Programme arrêté ou en pause : retirer la ligne aussitôt. Selon le
//    réseau, un lien arrêté peut mener à une page sans issue.
//
// Jamais dans cette liste : un site de « Seconde main de luxe »
// (secondeMainDeLuxe.ts), dont la feuille dit qu'aucun lien n'est affilié.
// Une commission ne change JAMAIS l'ordre des propositions.
//
// Les tests (pnpm run test:hors-base, tests/affiliation.test.ts) vérifient
// chaque ligne : adresse du réseau, {page} présent une fois, sites permis.

/** Un réseau de cette liste : à quoi ressemblent ses liens (relevé dans la
 * documentation des réseaux le 30 décembre 2026 ; ⚠️ à comparer au premier
 * lien copié du tableau de bord). */
export const RESEAUX = {
  rakuten: /^https:\/\/click\.linksynergy\.com\/deeplink\?/,
  cj: /^https:\/\/www\.(?:anrdoezrs\.net|dpbolvw\.net|jdoqocy\.com|kqzyfj\.com|tkqlhce\.com)\/click-\d+-\d+\?/,
  partnerize: /^https:\/\/prf\.hn\/click\/camref:[A-Za-z0-9]+\//,
  // Chaque marque a son propre nom de site chez impact.com : c'est la forme du chemin qui compte.
  impact: /^https:\/\/[a-z0-9.-]+\/c\/\d+\/\d+\/\d+\?/,
  tradedoubler: /^https:\/\/clk\.tradedoubler\.com\/click\?/,
  kwanko: /^https:\/\/action\.metaffiliation\.com\/trk\.php\?/,
  effinity: /^https:\/\/track\.effiliation\.com\/servlet\/effi\.redir\?/,
  awin: /^https:\/\/www\.awin1\.com\/cread\.php\?/,
} as const;

export type Reseau = keyof typeof RESEAUX;

/** Leur nom, écrit dans la question « Ouvrir avec un lien affilié » : le membre sait qui reçoit son clic. */
export const NOMS_DES_RESEAUX: Record<Reseau, string> = {
  rakuten: "Rakuten Advertising",
  cj: "CJ",
  partnerize: "Partnerize",
  impact: "impact.com",
  tradedoubler: "Tradedoubler",
  kwanko: "Kwanko",
  effinity: "Effinity",
  awin: "Awin",
};

export interface ProgrammeAffilie {
  boutique: string;
  adresses: readonly string[];
  reseau: Reseau;
  lien: string;
}

/** Aucun programme rejoint pour l'instant (30 décembre 2026). */
export const PROGRAMMES_AFFILIATION: readonly ProgrammeAffilie[] = [];

/** Après un refus, au bout de combien de mois la question « Ouvrir avec un lien
 * affilié » peut se reposer (une seule fois à chaque fois). Décision du
 * fondateur, 30 décembre 2026, après l'avis de l'avocat : 1 mois (la CNIL
 * recommande 6 mois). C'est le seul endroit à changer. */
export const REPOSER_LA_QUESTION_APRES_MOIS = 1;
