import { useSyncExternalStore } from "react";
import { AppState, Dimensions } from "react-native";
import { createFontScaleStore } from "./font-scale";

// Point 62 de la recette du build 12 (18 décembre 2026) : la taille du texte de l'appareil, suivie EN DIRECT
// (lib/font-scale.ts). Relue quand iOS annonce de nouvelles dimensions (il le fait quand la taille du texte change,
// et de nouveau au retour au premier plan si elle a changé entre-temps) et quand l'app redevient active (Centre de
// contrôle refermé, retour des Réglages d'iOS) : une annonce manquée ne laisse jamais une taille périmée.
// `Dimensions.get("window").fontScale` est la valeur de useWindowDimensions() et de PixelRatio.getFontScale() ; sur
// le site, react-native-web y écrit 1 (rien ne change jamais).
const store = createFontScaleStore({
  read: () => Dimensions.get("window").fontScale,
  listen: (onMaybeChanged) => {
    const dimensions = Dimensions.addEventListener("change", onMaybeChanged);
    const app = AppState.addEventListener("change", (state) => {
      if (state === "active") onMaybeChanged();
    });
    return () => {
      dimensions.remove();
      app.remove();
    };
  },
});

/** Avance de 1 chaque fois qu'une nouvelle taille du texte est posée : la clé qui fait recréer les textes, mesurés à
 * cette taille (lib/preferences-context.tsx). 0 au démarrage. */
export function useTextSizeEpoch(): number {
  return useSyncExternalStore(store.subscribe, store.epoch, store.epoch);
}
