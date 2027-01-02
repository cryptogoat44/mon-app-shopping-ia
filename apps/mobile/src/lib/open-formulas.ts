import { router } from "expo-router";

/** « Voir les formules », depuis la cabine de l'essayage (photo, vidéo, miroir). À appeler une fois la cabine fermée
 * (components/tryon-window.tsx) : sinon l'écran s'ouvrirait derrière elle. Quand le proposer : lib/formulas-for-sale.ts. */
export function openFormulas(): void {
  router.push("/formules");
}
