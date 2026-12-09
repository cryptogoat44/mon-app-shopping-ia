// Build 9, lot « recherche précise » : les règles de la mesure de l'effet d'une
// catégorie de la liste fermée (« sac », « robe »…) envoyée avec l'image à
// Google Lens, pièce par pièce, AVANT d'allumer LENS_CATEGORY_ENABLED (les
// mots tapés envoyés de la même façon avaient fait baisser les résultats le
// 24 octobre 2026). Logique pure, testée (tests/mesureCategorie.test.ts) ;
// l'outil : scripts/mesure-categorie.ts.
import { z } from "zod";
import { LENS_CATEGORY_IDS, type LensCategory } from "@monapp/shared-types";
import { CURRENT_LENS_SETTINGS, type SearchLocale } from "../../src/services/lensSettings.js";
import { lensCategoryQuery } from "../../src/services/lensCategories.js";
import type { VisualMatch } from "../../src/services/visualSearch.js";
import { analyserZone, type Essai } from "./essai-photo.js";

/** Plafond de crédits SerpApi d'un passage (accord à demander au fondateur avant tout --confirmer). */
export const CREDITS_CATEGORIE_MAX = 12;
/** Deux recherches par pièce : l'image seule, puis l'image et le mot de sa catégorie. */
export const RECHERCHES_PAR_PIECE = 2;
/** Donc 6 pièces au plus par passage. */
export const PIECES_MAX = CREDITS_CATEGORIE_MAX / RECHERCHES_PAR_PIECE;
/** Pas de verdict « allumer » sur moins de 5 pièces. */
export const PIECES_VERDICT_MIN = 5;
/** Les propositions regardées : les 10 premières, comme le premier écran de l'app et l'essai du 8 décembre. */
export const RANG_MAX = 10;
/** Part des pièces dont le rang avec catégorie doit être meilleur ou égal. */
export const PART_MEILLEURE_MIN = 0.8;
/** Recul permis, en rangs, pour une pièce (au-delà : « laisser éteint »). */
export const RECUL_MAX = 2;

const ZONE = z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() });

/** Une pièce du manifeste (fichier hors de Git) : un nom simple, sa catégorie dans la liste fermée, sa photo (ou
 * capture), la zone facultative (absente : toute l'image, comme une capture déjà entourée dans iOS), et les mots
 * attendus dans le site ou le titre de la bonne proposition (marque, site : rien de personnel). */
export const PIECE_CATEGORIE = z
  .object({
    nom: z.string().regex(/^[a-z0-9-]+$/, "nom en minuscules, chiffres et tirets"),
    categorie: z.enum(LENS_CATEGORY_IDS),
    image: z.string().min(1),
    zone: ZONE.optional(),
    attendu: z.array(z.string().trim().min(2).max(60)).min(1).max(5),
  })
  .strict();
export type PieceCategorie = z.infer<typeof PIECE_CATEGORIE>;

/** Les pièces d'un manifeste (son contenu JSON déjà lu) : contrôlées, noms uniques, zones dans l'image, 6 au plus
 * (plafond de 12 crédits). Toute erreur arrête l'outil avant le moindre appel. */
export function lirePiecesCategorie(manifeste: unknown): PieceCategorie[] {
  const pieces = z.array(PIECE_CATEGORIE).min(1).parse(manifeste);
  if (pieces.length > PIECES_MAX) throw new Error(`${pieces.length} pièces : plus de ${CREDITS_CATEGORIE_MAX} crédits (${PIECES_MAX} pièces au plus par passage).`);
  const noms = new Set(pieces.map((piece) => piece.nom));
  if (noms.size !== pieces.length) throw new Error("Deux pièces portent le même nom.");
  for (const piece of pieces) if (piece.zone) analyserZone(piece.zone);
  return pieces;
}

export type Langue = "fr" | "en";

/** Une recherche du plan : la pièce, l'essai (réglages de l'app, langue choisie) et le mot envoyé (null : aucun). */
export interface EtapeMesure {
  piece: PieceCategorie;
  essai: Essai;
  mot: string | null;
}

export interface PlanMesure {
  langue: Langue;
  /** Pays et langue de la recherche : France ; la langue de l'app (essai du 8 décembre : « fr », puis « en »). */
  locale: SearchLocale;
  pieces: PieceCategorie[];
  etapes: EtapeMesure[];
  credits: number;
}

/** Les recherches de la mesure : pour chaque pièce, l'image seule puis l'image et le mot de sa catégorie (celui que
 * le serveur enverrait : services/lensCategories.ts), mêmes réglages que l'app. */
export function planMesure(pieces: readonly PieceCategorie[], langue: Langue): PlanMesure {
  if (pieces.length > PIECES_MAX) throw new Error(`${pieces.length} pièces : plus de ${CREDITS_CATEGORIE_MAX} crédits.`);
  const locale: SearchLocale = { country: "fr", hl: langue };
  const reglages = { ...CURRENT_LENS_SETTINGS, locale };
  const etapes = pieces.flatMap((piece, index): EtapeMesure[] => {
    const mot = lensCategoryQuery(piece.categorie, langue);
    return [
      { piece, mot: null, essai: { numero: index * 2 + 1, titre: `${piece.nom} (${piece.categorie}) : image seule (1 crédit)`, zone: "vetement", texte: null, reglages } },
      { piece, mot, essai: { numero: index * 2 + 2, titre: `${piece.nom} (${piece.categorie}) : image + « ${mot} » (1 crédit)`, zone: "vetement", texte: mot, reglages } },
    ];
  });
  return { langue, locale, pieces: [...pieces], etapes, credits: etapes.length };
}

/** Ce que l'outil affiche avant tout appel : les pièces, les mots envoyés, le total des crédits. */
export function lignesDuPlan(plan: PlanMesure): string[] {
  return [
    `Mesure de la catégorie : ${plan.pieces.length} pièce(s), recherches en ${plan.langue === "fr" ? "français" : "anglais"} (pays fr, langue ${plan.locale.hl}), réglages de l'app.`,
    ...plan.etapes.map((etape) => `  ${etape.essai.titre}`),
    `Mots envoyés à Google Lens, en plus de l'image : ${[...new Set(plan.etapes.flatMap((etape) => (etape.mot ? [`« ${etape.mot} »`] : [])))].join(", ")} ; jamais d'autre mot.`,
    `Total : ${plan.credits} recherche(s), ${plan.credits} crédit(s) SerpApi au plus (plafond ${CREDITS_CATEGORIE_MAX}) ; aucun autre prestataire.`,
  ];
}

/** Ce que l'outil retient d'une proposition gardée par le serveur : son site, son titre, la présence d'un prix. */
export interface PropositionLue {
  site: string | null;
  titre: string;
  prix: boolean;
}

/** Les propositions gardées (filtres et ordre du serveur), réduites à ce que la mesure compare. */
export function propositionsDe(matches: readonly Pick<VisualMatch, "merchantUrl" | "productName" | "priceValue">[]): PropositionLue[] {
  return matches.map((match) => {
    let site: string | null = null;
    try {
      site = new URL(match.merchantUrl).hostname.toLowerCase().replace(/^www\./, "") || null;
    } catch {
      site = null;
    }
    return { site, titre: match.productName, prix: match.priceValue !== null };
  });
}

/** Minuscules, accents retirés. */
const simple = (texte: string): string => texte.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const estAttendue = (proposition: PropositionLue, attendu: readonly string[]): boolean => {
  const lieu = `${simple(proposition.site ?? "")} ${simple(proposition.titre)}`;
  return attendu.some((mot) => simple(mot.trim()) !== "" && lieu.includes(simple(mot.trim())));
};

/** Rang (1 à 10) de la première proposition dont le site ou le titre contient un mot attendu (accents et casse
 * ignorés) ; null hors des 10 premières. */
export function rangAttendu(propositions: readonly PropositionLue[], attendu: readonly string[]): number | null {
  const index = propositions.slice(0, RANG_MAX).findIndex((proposition) => estAttendue(proposition, attendu));
  return index === -1 ? null : index + 1;
}

/** Le bilan d'une pièce : le rang de la bonne proposition sans et avec catégorie, et, dans les 10 premières, combien
 * de propositions attendues et combien avec un prix. Rien de personnel (ni titre, ni site). */
export interface BilanPiece {
  nom: string;
  categorie: LensCategory;
  rangSans: number | null;
  rangAvec: number | null;
  attendusSans: number;
  attendusAvec: number;
  prixSans: number;
  prixAvec: number;
}

export function bilanPiece(piece: Pick<PieceCategorie, "nom" | "categorie" | "attendu">, sans: readonly PropositionLue[], avec: readonly PropositionLue[]): BilanPiece {
  const premieres = (liste: readonly PropositionLue[]) => liste.slice(0, RANG_MAX);
  return {
    nom: piece.nom,
    categorie: piece.categorie,
    rangSans: rangAttendu(sans, piece.attendu),
    rangAvec: rangAttendu(avec, piece.attendu),
    attendusSans: premieres(sans).filter((p) => estAttendue(p, piece.attendu)).length,
    attendusAvec: premieres(avec).filter((p) => estAttendue(p, piece.attendu)).length,
    prixSans: premieres(sans).filter((p) => p.prix).length,
    prixAvec: premieres(avec).filter((p) => p.prix).length,
  };
}

export interface VerdictCategorie {
  verdict: "allumer" | "laisser éteint";
  raison: string;
}

/** Hors des 10 premières : compté comme le rang 11 pour comparer. */
const rangComparable = (rang: number | null): number => rang ?? RANG_MAX + 1;

/** « allumer » seulement si, sur au moins 5 pièces trouvées dans les 10 premières (avec ou sans catégorie), le rang
 * avec catégorie est meilleur ou égal pour au moins 80 % d'entre elles, jamais pire de plus de 2 rangs, et qu'aucune
 * pièce trouvée dans les 10 premières sans catégorie n'en sort avec ; sinon « laisser éteint », avec chaque raison.
 * Une pièce introuvable des deux côtés (mots attendus mal choisis, Lens vide) ne prouve rien : elle n'est comptée ni
 * pour le minimum de 5, ni pour les 80 %. */
export function verdictCategorie(bilans: readonly BilanPiece[]): VerdictCategorie {
  const raisons: string[] = [];
  const trouvees = bilans.filter((b) => b.rangSans !== null || b.rangAvec !== null);
  const introuvables = bilans.filter((b) => b.rangSans === null && b.rangAvec === null);
  const nonComptees = introuvables.length > 0 ? ` (introuvable(s) avec comme sans catégorie, non comptée(s) : ${introuvables.map((b) => b.nom).join(", ")} ; vérifiez leurs mots attendus)` : "";
  if (trouvees.length < PIECES_VERDICT_MIN) raisons.push(`${trouvees.length} pièce(s) trouvée(s) dans les ${RANG_MAX} premières sur ${bilans.length} mesurée(s), il en faut au moins ${PIECES_VERDICT_MIN}${nonComptees}`);
  const meilleures = trouvees.filter((b) => rangComparable(b.rangAvec) <= rangComparable(b.rangSans)).length;
  if (trouvees.length > 0 && meilleures < PART_MEILLEURE_MIN * trouvees.length) raisons.push(`rang meilleur ou égal pour ${meilleures} pièce(s) sur ${trouvees.length} trouvée(s), il en faut au moins 80 %`);
  const reculs = bilans.filter((b) => b.rangSans !== null && b.rangAvec !== null && b.rangAvec - b.rangSans > RECUL_MAX);
  if (reculs.length > 0) raisons.push(`recul de plus de ${RECUL_MAX} rangs : ${reculs.map((b) => `${b.nom} (${b.rangSans} → ${b.rangAvec})`).join(", ")}`);
  const sorties = bilans.filter((b) => b.rangSans !== null && b.rangAvec === null);
  if (sorties.length > 0) raisons.push(`sortie des ${RANG_MAX} premières avec la catégorie : ${sorties.map((b) => b.nom).join(", ")}`);
  if (raisons.length > 0) return { verdict: "laisser éteint", raison: raisons.join(" ; ") };
  return { verdict: "allumer", raison: `rang meilleur ou égal pour ${meilleures} pièce(s) sur ${trouvees.length} trouvée(s), aucun recul de plus de ${RECUL_MAX} rangs, aucune sortie des ${RANG_MAX} premières${nonComptees}` };
}

/** Une ligne de bilan dans le Terminal (nom de la pièce, catégorie, rangs et nombres ; jamais un titre ni un site). */
export function ligneBilan(bilan: BilanPiece): string {
  const rang = (valeur: number | null) => (valeur === null ? `hors des ${RANG_MAX} premières` : `rang ${valeur}`);
  return `  ${bilan.nom} (${bilan.categorie}) : sans catégorie ${rang(bilan.rangSans)}, ${bilan.attendusSans} attendue(s), ${bilan.prixSans} avec prix ; avec ${rang(bilan.rangAvec)}, ${bilan.attendusAvec} attendue(s), ${bilan.prixAvec} avec prix`;
}

export interface OptionsMesure {
  manifeste: string;
  langue: Langue;
  confirmer: boolean;
}

/** Les options de la ligne de commande : le manifeste, puis --langue fr|en (fr par défaut) et --confirmer. Une option
 * inconnue ou mal tapée arrête l'outil : jamais de retombée sur des appels réels. */
export function lireOptions(argv: readonly string[]): OptionsMesure {
  const [manifeste, ...reste] = argv;
  if (!manifeste || manifeste.startsWith("--")) throw new Error("Indiquez le fichier des pièces (pieces.json, hors de Git).");
  let langue: Langue = "fr";
  let confirmer = false;
  for (let index = 0; index < reste.length; index += 1) {
    const option = reste[index];
    if (option === "--confirmer") confirmer = true;
    else if (option === "--langue") {
      const valeur = reste[index + 1];
      if (valeur !== "fr" && valeur !== "en") throw new Error("--langue attend fr ou en. Aucun appel lancé.");
      langue = valeur;
      index += 1;
    } else throw new Error(`Option inconnue (« ${option} ») : seules --langue fr|en et --confirmer existent. Aucun appel lancé.`);
  }
  return { manifeste, langue, confirmer };
}
