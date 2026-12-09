// Le carrousel unique (croquis v3, planche 4 ; décisions du fondateur du 8 décembre 2026) : on change de photo SOUS la
// photo, jamais en glissant dessus (ce geste est celui du tracé). « ‹ 3 / 8 › » (52 pt), les boutons de pas de la barre
// (même dessin) ; rien ne boucle. Le même pour TikTok et Instagram, sans vignettes ni points (build 9 : la bande des
// vignettes du lecteur des builds 7-8, prises sur les fichiers téléchargés, est retirée avec lui).
import { Pressable, Text, View } from "react-native";
import { color, font, space } from "@/theme/tokens";
import { t } from "@/i18n";
import { STEPPER_HEIGHT, positionText } from "@/lib/viewer-state";
import { photoPositionText } from "@/lib/official-layout";
import { ChevronIcon } from "@/components/player-controls";
import { themedStyles } from "@/theme/themed-styles";

export interface PhotoStepperProps {
  index: number;
  /** Build 9 (lecteur officiel de TikTok) : null quand le nombre de photos n'est pas connu — « 3 » sans total, et
   * « › » éteint par l'appelant (`forwardDisabled`). Un nombre : le rendu d'avant. */
  count: number | null;
  onStep: (delta: 1 | -1) => void;
  /** Que des photos : « Photo précédente / suivante » ; publication mêlée : « Élément précédent / suivant ». */
  photosOnly: boolean;
  /** Nombre inconnu : « › » éteint (la photo suivante n'a pas répondu). */
  forwardDisabled?: boolean;
}

export function PhotoStepper({ index, count, onStep, photosOnly, forwardDisabled = false }: PhotoStepperProps) {
  const canBack = index > 0;
  const canForward = !forwardDisabled && (count === null || index < count - 1);
  return (
    <View style={styles.stepper}>
      <Pressable
        onPress={() => onStep(-1)}
        disabled={!canBack}
        style={styles.stepButton}
        accessibilityRole="button"
        accessibilityLabel={photosOnly ? t.carousel.previous : t.player.photos.previous}
        accessibilityState={{ disabled: !canBack }}
      >
        <ChevronIcon back stroke={canBack ? color.encre : color.acier} />
      </Pressable>
      <Text style={styles.counter} numberOfLines={1} maxFontSizeMultiplier={1.3} importantForAccessibility="no" accessibilityElementsHidden>
        {count === null ? photoPositionText(index, null) : positionText(index, count)}
      </Text>
      <Pressable
        onPress={() => onStep(1)}
        disabled={!canForward}
        style={styles.stepButton}
        accessibilityRole="button"
        accessibilityLabel={photosOnly ? t.carousel.next : t.player.photos.next}
        accessibilityState={{ disabled: !canForward }}
      >
        <ChevronIcon back={false} stroke={canForward ? color.encre : color.acier} />
      </Pressable>
    </View>
  );
}

const styles = themedStyles(() => ({
  stepper: { height: STEPPER_HEIGHT, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.md },
  stepButton: { width: 52, height: 44, borderRadius: 22, borderWidth: 1, borderColor: color.filet, alignItems: "center", justifyContent: "center" },
  counter: { minWidth: 64, textAlign: "center", fontSize: font.body, fontWeight: "600", color: color.encre, fontVariant: ["tabular-nums"] },
}));
