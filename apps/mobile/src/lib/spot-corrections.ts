// Corrections proposées sur l'écran Résultat (lot 4 ter). Avec des résultats :
// derrière un seul lien discret, « Ce n'est pas la bonne pièce ? ». Sans
// résultat : deux actions au plus, la plus utile d'abord. « Réessayer sans le
// texte » a été retiré au petit lot (décision du fondateur, 2026-10-25) : les
// mots ne partent plus avec l'image, il relancerait la même recherche.
// « Essayer un autre moment » (les autres moments trouvés par l'IA) a été
// retiré avec l'analyse automatique d'une vidéo (décision du fondateur du
// 16 décembre 2026, au soir) : le membre choisit un autre moment lui-même.
// Logique pure, testée.
import type { SpotFailReason } from "../api/types";

export type Correction = "reframe" | "choose_myself" | "retry" | "add_video";

export interface CorrectionContext {
  /** Image de la recherche encore en mémoire : elle peut être recadrée. */
  hasDraft: boolean;
  /** Vidéo encore ouverte : un autre moment, choisi au curseur. */
  hasVideo: boolean;
  /** Ancienne recherche par lien (analyse de la couverture, désactivée). */
  fromLink: boolean;
}

/** Sous des résultats ; liste vide : rien à proposer, aucun lien affiché
 * (résultat rouvert depuis « Récemment spottées », par exemple). */
export function successCorrections(context: CorrectionContext): Correction[] {
  const list: Correction[] = [];
  if (context.hasDraft) list.push("reframe");
  if (context.hasVideo) list.push("choose_myself");
  return list.length === 0 && context.fromLink ? ["add_video"] : list;
}

/** Une solution de la feuille « Ce n'est pas la bonne pièce ? » : décrire la pièce avec des mots, ou une correction. */
export type SheetAction = "describe" | Correction;

/** Ce que propose « Ce n'est pas la bonne pièce ? » sous des résultats.
 * Croquis 42 « Mauvais résultat : un seul endroit » (validé par le fondateur le 16 décembre 2026 ; analyse « expérience »
 * n° 13) : la recherche avec des mots (« Que cherchez-vous ? », proposée par le serveur, `describe`) est la première
 * solution de la feuille, gratuite (la recherche du jour est déjà comptée) ; elle suffit à montrer le lien, même sans
 * correction possible. Puis les corrections (1 recherche chacune). « Voir les pièces sans prix » n'y est plus : elles ne
 * sont plus repliées (décision du fondateur du 30 décembre 2026, lib/price-first.ts). */
export function successSheetActions(corrections: Correction[], describe: boolean = false): SheetAction[] {
  return describe ? ["describe", ...corrections] : corrections;
}

/** Ce que coûte une solution de la feuille : rien, ou une recherche du jour (une nouvelle recherche part). */
export function sheetActionCost(action: SheetAction): "free" | "search" {
  return action === "describe" ? "free" : "search";
}

const LIMIT_REASONS: readonly SpotFailReason[] = ["rate_limited", "capacity_day", "capacity_month", "capacity_user", "capacity_user_month"];

/** Après une recherche sans résultat ou qui n'a pas abouti. */
export function failureCorrections(reason: SpotFailReason, context: CorrectionContext): Correction[] {
  // Limite atteinte (personne ou service entier) : rien à proposer, un nouvel essai serait refusé.
  if (LIMIT_REASONS.includes(reason)) return [];
  // Encore en cours : rien à corriger, une autre recherche serait payée pour rien (lot recherche coupée).
  // En pause (fournisseur en panne, lot garde-fous) : un nouvel essai serait refusé jusqu'à la fin de la pause.
  // Compte suspendu : aucune recherche ne partirait.
  if (reason === "running" || reason === "paused" || reason === "suspended") return [];
  if (reason === "needs_photo" || !context.hasDraft) return context.fromLink ? ["add_video"] : [];
  // Panne, ou pas de réseau au lancement (build 11) : réessayer d'abord ; l'image reste la bonne.
  if (reason === "technical" || reason === "offline") return ["retry", context.hasVideo ? "choose_myself" : "reframe"];
  // Rien trouvé : une autre image vaut mieux qu'un nouvel essai à l'identique.
  if (!context.hasVideo) return ["reframe"];
  return ["reframe", "choose_myself"];
}
