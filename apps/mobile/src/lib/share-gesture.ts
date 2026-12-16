// Croquis 50 « Apprendre à mettre Spotto en favori du partage » (validé par le fondateur le 16 décembre 2026 ; analyse
// « expérience », n° 16) : une carte dessinée et animée, montrée UNE fois, après la première pièce trouvée (un
// historique non vide : chaque recherche de l'historique a sa pièce). Elle apprend le chemin le plus court depuis
// TikTok ou Instagram : Partager, « Plus », ajouter l'app aux favoris de la feuille de partage d'iOS (elle y sera
// toujours en premier). Seulement sur l'app iPhone : la feuille de partage et son extension n'existent pas sur le site.
// Même convention que l'astuce de la recherche d'image (components/visual-search-tip.tsx) et que le guide
// (lib/first-run-guide.ts) : une marque rangée sur l'appareil dès que la carte s'affiche ; stockage indisponible : la
// carte n'est pas montrée, plutôt que de revenir sans fin.
// Logique pure, testée ; imports relatifs (fichier lu par vitest).
import type { GuideStore } from "./first-run-guide";

export const SHARE_GESTURE_KEY = "spotto.partage-un-geste";

/** La carte a-t-elle un sens ici ? L'app iPhone seulement (l'extension de partage d'iOS). */
export function supportsShareGesture(os: string): boolean {
  return os === "ios";
}

/** La carte se montrera-t-elle à cette visite ? Lu sans rien marquer : jamais vue (true), déjà vue (false) ; lecture
 * impossible : false (jamais une carte qui reviendrait à chaque ouverture). */
export async function shareGestureDue(store: Pick<GuideStore, "getItem">): Promise<boolean> {
  try {
    return (await store.getItem(SHARE_GESTURE_KEY)) === null;
  } catch {
    return false;
  }
}

/** La carte peut-elle s'afficher maintenant ? Oui une seule fois par appareil : la marque est rangée aussitôt.
 * Lecture ou écriture impossible : non. */
export async function claimShareGesture(store: GuideStore): Promise<boolean> {
  try {
    if (await store.getItem(SHARE_GESTURE_KEY)) return false;
    await store.setItem(SHARE_GESTURE_KEY, "1");
    return true;
  } catch {
    return false;
  }
}
