// Réglages de la réflexion selon le modèle d'Anthropic (lot « Sonnet 5.6 »,
// 26 décembre 2026), communs aux deux appels du serveur : services/
// videoMoments.ts (pièce nommée, vidéos) et services/shoppingQueryAi.ts
// (requête Google Shopping).
//
// Pourquoi un fichier à part : `thinking: {type: "between_tools"}`, qui
// coupait la réflexion préalable avec Claude Sonnet 5.5, est REFUSÉ (400) par
// Claude Sonnet 5.6, qui réfléchit toujours. Changer seulement le nom du
// modèle couperait donc l'IA sans message : chaque appel échouerait, et la
// recherche partirait sur la zone du membre. Ici, le modèle choisit le
// réglage ; impossible de changer l'un sans l'autre.
//
// Documentation vérifiée le 26 décembre 2026 (guide de passage à Claude
// Sonnet 5.6) : mêmes prix (2 $ / 10 $ le million de jetons), effort « medium »
// par défaut (toujours écrit ici, « low »), réflexion comptée dans
// `max_tokens`, nouvel arrêt « schema_enforcement_failed » quand la réponse
// ne suit pas le format demandé (traité comme toute réponse coupée :
// « invalid_output »).

/** Le modèle du serveur : un seul endroit à changer. */
export const SERVER_AI_MODEL = "claude-sonnet-5-6";

/** Le modèle d'avant, gardé pour la comparaison (scripts/comparer-ia.ts) et
 * pour un retour en arrière d'une ligne. */
export const PREVIOUS_AI_MODEL = "claude-sonnet-5-5";

export type ThinkingSetting = { type: "between_tools" } | { type: "adaptive" };

/** Seul Claude Sonnet 5.5 accepte de couper la réflexion par « between_tools » ;
 * tout autre modèle réfléchit à sa mesure, tenu par l'effort. */
export function thinkingFor(model: string): ThinkingSetting {
  return model === PREVIOUS_AI_MODEL ? { type: "between_tools" } : { type: "adaptive" };
}

/** Place laissée à la réflexion en plus de la réponse. Un plafond, pas une
 * dépense : seuls les jetons vraiment écrits sont facturés, et le délai de
 * l'appel (3 s, 8 s ou 30 s) coupe bien avant. */
export const THINKING_RESERVE_TOKENS = 3_072;

/** Plafond de jetons écrits : la réponse, plus la réflexion quand le modèle réfléchit. */
export function maxTokensFor(model: string, answerTokens: number): number {
  return thinkingFor(model).type === "adaptive" ? answerTokens + THINKING_RESERVE_TOKENS : answerTokens;
}

/** Phrase conseillée par Anthropic, à la fin des consignes, quand le modèle
 * réfléchit trop pour le délai (recopiée mot pour mot). PAS utilisée par le
 * serveur : seulement par la comparaison, pour savoir si elle vaut la peine.
 * L'adopter pour la requête Shopping impose une nouvelle version de ses
 * consignes (clé du cache). */
export const QUICK_ANSWER_LINE =
  "Use zero thinking. Go on instinct and reply immediately. Even one line of thinking is too slow. The one exception is arithmetic that takes several steps: always work that out in your thinking, using only numbers. Your reply should still be complete. If you're missing information, look it up before you reply.";

/** Les consignes, avec ou sans la phrase « réponse immédiate ». */
export function withQuickAnswer(system: string, quickAnswer: boolean | undefined): string {
  return quickAnswer ? `${system}\n${QUICK_ANSWER_LINE}` : system;
}
