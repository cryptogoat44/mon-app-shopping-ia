import { useEffect } from "react";
import { Animated, Platform, type AccessibilityRole, type StyleProp, type ViewStyle } from "react-native";
import { t } from "@/i18n";
import { color, getActiveScheme, radius } from "@/theme/tokens";
import { breath, easing } from "@/theme/motion";
import { useInSheet } from "@/lib/in-sheet";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { themedStyles } from "@/theme/themed-styles";

// Silhouette animée du contenu à venir, à la place d'une simple roue qui
// tourne — respecte "Réduire les animations" en restant fixe plutôt que de
// pulser.
// Analyse « mouvement » du 16 décembre 2026 (grammaire commune, theme/motion.ts) : avant, chaque silhouette avait sa
// propre boucle (1,3 s, de 0,5 à 1, aussitôt), lancée à son tour : les blocs d'une même liste pulsaient en décalé, et
// au rythme différent de celui de l'attente des résultats. Désormais UNE respiration pour toutes les silhouettes à
// l'écran (la même valeur, en phase), au rythme de l'attente (`breath` : 1,2 s par demi-souffle, de 1 à 0,6), qui ne
// commence qu'après 0,6 s (un chargement rapide ne montre aucun mouvement). « Réduire les animations » : suivi en
// direct (lib/use-reduce-motion.ts), fixes.

const useNativeDriver = Platform.OS !== "web";
/** La respiration commune, et le nombre de silhouettes qui la suivent. */
const pulse = new Animated.Value(1);
let breathing = 0;
let loop: Animated.CompositeAnimation | null = null;
let startTimer: ReturnType<typeof setTimeout> | null = null;

function joinBreath(): void {
  breathing += 1;
  if (breathing > 1) return;
  startTimer = setTimeout(() => {
    startTimer = null;
    loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: breath.low, duration: breath.half, easing: easing.loop, useNativeDriver }),
        Animated.timing(pulse, { toValue: 1, duration: breath.half, easing: easing.loop, useNativeDriver }),
      ])
    );
    loop.start();
  }, breath.delay);
}

function leaveBreath(): void {
  breathing = Math.max(0, breathing - 1);
  if (breathing > 0) return;
  if (startTimer) clearTimeout(startTimer);
  startTimer = null;
  loop?.stop();
  loop = null;
  pulse.setValue(1);
}

/** Le chargement dit à VoiceOver (analyse VoiceOver du 16 décembre 2026, règle R25) : les silhouettes seules sont
 * muettes, et une personne aveugle tombait sur un écran vide. À poser sur la vue qui les regroupe :
 * `<View style={styles.list} {...loadingAccessibility()}>` ; elle devient UN élément « Chargement… », occupé, lu comme
 * une barre de progression (« mise à jour fréquente » sur l'iPhone). `label` : un chargement plus précis. */
export function loadingAccessibility(label: string = t.common.loading): {
  accessible: true;
  accessibilityRole: AccessibilityRole;
  accessibilityLabel: string;
  accessibilityState: { busy: true };
} {
  return { accessible: true, accessibilityRole: "progressbar", accessibilityLabel: label, accessibilityState: { busy: true } };
}

export function Skeleton({ style }: { style?: StyleProp<ViewStyle> }) {
  const reduceMotion = useReduceMotion();
  const inSheet = useInSheet();

  useEffect(() => {
    if (reduceMotion) return;
    joinBreath();
    return leaveBreath;
  }, [reduceMotion]);

  return <Animated.View style={[styles.base, inSheet ? styles.inSheet : null, style, reduceMotion ? null : { opacity: pulse }]} />;
}

const styles = themedStyles(() => ({
  base: { backgroundColor: color.plinthe, borderRadius: radius.sm },
  // La nuit seulement (lib/in-sheet.ts).
  inSheet: getActiveScheme() === "dark" ? { backgroundColor: color.poseBloc } : {},
}));
