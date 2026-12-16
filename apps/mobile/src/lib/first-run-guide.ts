// Guide de la première recherche (lot « recherche confiance ») : trois étapes
// illustrées sur Spotter, la toute première fois seulement, pour une
// personne qui n'a encore rien spotté — sur l'app comme sur le site.
// Même convention que la carte « Astuce » (components/visual-search-tip.tsx) :
// une marque rangée sur l'appareil (AsyncStorage, localStorage sur le site)
// dès que le guide s'affiche ; il ne revient jamais, fermé ou non. Stockage
// indisponible : il n'est pas montré, plutôt que de revenir sans fin.
// Logique pure, testée : le stockage est passé en paramètre. Imports
// relatifs : fichier testé par vitest.
import { track } from "./analytics";

export const FIRST_RUN_GUIDE_KEY = "spotto.guide-premiere-recherche";
/** Partager ou coller le lien, entourer la pièce, comparer et créer une alerte. */
export const FIRST_RUN_GUIDE_STEPS = 3;

/** Ce qu'il faut du stockage (AsyncStorage dans l'app). */
export interface GuideStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

/** Le guide peut-il s'afficher maintenant ? Oui une seule fois par appareil :
 * la marque est rangée aussitôt. Lecture ou écriture impossible : non. */
export async function claimFirstRunGuide(store: GuideStore): Promise<boolean> {
  try {
    if (await store.getItem(FIRST_RUN_GUIDE_KEY)) return false;
    await store.setItem(FIRST_RUN_GUIDE_KEY, "1");
    return true;
  } catch {
    return false;
  }
}

/** Une personne qui a déjà spotté (historique non vide) : jamais le guide,
 * la marque est rangée sans rien montrer. Stockage indisponible : rien. */
export async function skipFirstRunGuide(store: GuideStore): Promise<void> {
  try {
    if (!(await store.getItem(FIRST_RUN_GUIDE_KEY))) await store.setItem(FIRST_RUN_GUIDE_KEY, "1");
  } catch {
    // Rien à faire : le guide n'est montré qu'à un historique vide.
  }
}

/** Mesure du parcours (« first_search_guide ») : le guide montré, ou terminé (« Compris », qui le ferme ; croquis 36,
 * 16 décembre 2026 : les trois étapes se lisent d'un coup, il n'y a plus de « Passer » ni de pages). `step` : l'étape
 * où la personne termine (0 = la première, envoyée 1) ; « skipped » reste reconnu pour les anciennes versions. */
export function trackFirstRunGuide(action: "shown"): void;
export function trackFirstRunGuide(action: "skipped" | "finished", step: number): void;
export function trackFirstRunGuide(action: "shown" | "skipped" | "finished", step?: number): void {
  track("first_search_guide", step === undefined ? { action } : { action, step: step + 1 });
}

/** Les aides de l'accueil au premier lancement (lot « simplicité ») : une seule à la fois. Croquis 50 (validé par le
 * fondateur le 16 décembre 2026) : « shareGesture », la carte qui apprend à mettre l'app en favori du partage. */
export type FirstRunHelp = "guide" | "howItWorks" | "tip" | "latestVideoQuestion" | "shareGesture";

/** Quelles aides afficher sur Spotter.
 * - `historyEmpty` : historique vide (true), non vide (false), pas encore lu (null : rien) ;
 * - `guide` : l'état du guide (« unknown » tant qu'il n'est pas décidé) ;
 * - `guideClosedThisVisit` : le guide a été fermé pendant cette visite ;
 * - `tipDue` : l'astuce d'iOS 26 (components/visual-search-tip.tsx) va se montrer à cette visite (true), non (false :
 *   déjà vue, ou pas iOS 26), pas encore su (null).
 * Historique vide : le guide seul ; fermé dans la visite : rien d'autre ; une
 * visite suivante : « Comment ça marche » seul. L'astuce et la question sur la
 * dernière vidéo attendent la première recherche (historique non vide).
 * Analyse « premier lancement » (16 décembre 2026) : là aussi, UNE aide par visite, dans un ordre fixe — l'astuce
 * d'abord ; la question sur la dernière vidéo à une visite suivante (avant, les deux cartes arrivaient d'un coup).
 * La question garde ensuite sa propre condition (réponse déjà donnée).
 * - `shareDue` : la carte du croquis 50 (lib/share-gesture.ts) va se montrer à cette visite (true), non (false : déjà
 *   vue, ou pas l'app iPhone), pas encore su (null). Après la première pièce trouvée, elle passe la première (le geste
 *   du partage sert à tous) ; l'astuce d'iOS 26, dessinée de la même façon, à une visite suivante ; puis la question. */
export function firstRunHelps(
  historyEmpty: boolean | null,
  guide: "unknown" | "shown" | "hidden",
  guideClosedThisVisit: boolean,
  tipDue: boolean | null = false,
  shareDue: boolean | null = false
): FirstRunHelp[] {
  if (historyEmpty === null) return [];
  if (!historyEmpty) {
    if (tipDue === null || shareDue === null) return [];
    if (shareDue) return ["shareGesture"];
    return tipDue ? ["tip"] : ["latestVideoQuestion"];
  }
  if (guide === "shown") return ["guide"];
  if (guide === "unknown" || guideClosedThisVisit) return [];
  return ["howItWorks"];
}
