// Relire sans bruit ce qui est affiché quand il a pu changer (build 11, erreurs, approfondir/erreurs.md point 14) :
// - retour dans l'app après un long moment ailleurs (5 min ou plus) : avant, le Fil, Activité, le profil, Spotter,
//   les pastilles des onglets restaient tels quels jusqu'au prochain changement d'écran ;
// - connexion revenue (lib/connectivity.ts, la capsule « Pas de connexion » part) : l'écran se met à jour tout seul.
// La relecture garde ce qui est affiché (jamais un squelette ni une erreur à la place), et ne touche pas à ce que le
// membre écrit. Écran recouvert au moment du retour : relu quand il revient au premier plan.
import { useEffect, useRef } from "react";
import { AppState, type AppStateStatus } from "react-native";
import { useIsFocused } from "expo-router";
import { connectivity } from "./connectivity";
import { RESUME_REFRESH_AFTER_MS, resumeRefreshDue } from "./resume-refresh";

export { RESUME_REFRESH_AFTER_MS };

/** `refresh` : la relecture silencieuse de l'écran (la dernière passée est appelée). `focusAware` : false pour ce qui
 * n'est pas un écran (pastilles de la barre d'onglets). */
export function useResumeRefresh(refresh: () => void, options: { focusAware?: boolean } = {}): void {
  const focusAware = options.focusAware !== false;
  const focused = useIsFocused();
  const visible = !focusAware || focused;
  const latest = useRef(refresh);
  const visibleRef = useRef(visible);
  const pending = useRef(false);
  useEffect(() => {
    latest.current = refresh;
    visibleRef.current = visible;
  });

  useEffect(() => {
    const trigger = () => {
      if (visibleRef.current) latest.current();
      else pending.current = true;
    };
    let previous: AppStateStatus = AppState.currentState;
    let leftAt: number | null = null;
    const app = AppState.addEventListener("change", (next) => {
      if (previous === "active" && next !== "active") leftAt = Date.now();
      if (next === "active" && previous !== "active") {
        if (resumeRefreshDue(leftAt, Date.now())) trigger();
        leftAt = null;
      }
      previous = next;
    });
    const stopRecovered = connectivity.onRecovered(trigger);
    return () => {
      app.remove();
      stopRecovered();
    };
  }, []);

  // Revenu au premier plan après un retour ou une reconnexion manqués : relu maintenant.
  useEffect(() => {
    if (!visible || !pending.current) return;
    pending.current = false;
    latest.current();
  }, [visible]);
}
