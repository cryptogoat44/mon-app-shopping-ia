import { useEffect, useRef, useState } from "react";
import { useNavigation } from "expo-router";
import { usePreventRemove } from "expo-router/react-navigation";
import { isOneStepBack, type NavigationActionLike } from "@/lib/back-step";

/** Retours du fondateur sur le build 11 (16 décembre 2026, point 19 : « Flèche retour… sur l'écran d'entourage : ramène
 * à l'accueil de Spotter au lieu de l'étape d'avant (la vidéo) ») : tant que `active` (la pièce est entourée sur le
 * lecteur, où la vidéo et le tracé sont le même écran), un retour d'UN écran — le geste depuis le bord gauche, le
 * retour d'Android — fait `stepBack` (revenir à la vidéo, au même moment) au lieu de quitter l'écran. Tout autre départ
 * (« Fermer », un partage qui arrive, la barre du bas) n'est jamais retenu : il repart tel quel, aussitôt. Sur l'iPhone,
 * le geste n'emporte alors plus l'écran : iOS le rend à l'app, qui fait l'étape (react-native-screens,
 * preventNativeDismiss). La règle (qu'est-ce qu'un retour d'un écran) est dans lib/back-step.ts, testée. */
export function useBackStep(active: boolean, stepBack: () => void): void {
  const navigation = useNavigation();
  // Un départ qui n'est pas un retour d'un écran : laissé partir (la retenue est levée, puis le départ refait).
  const [released, setReleased] = useState<NavigationActionLike | null>(null);
  const stepRef = useRef(stepBack);
  stepRef.current = stepBack;
  usePreventRemove(active && released === null, ({ data }) => {
    if (isOneStepBack(data.action)) stepRef.current();
    else setReleased(data.action);
  });
  useEffect(() => {
    if (!released) return;
    // La retenue est déjà levée (ce rendu) : le départ part pour de bon ; si l'écran reste (départ refusé ailleurs),
    // elle reprend aussitôt.
    navigation.dispatch(released as Parameters<typeof navigation.dispatch>[0]);
    setReleased(null);
  }, [released, navigation]);
}
