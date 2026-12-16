import { Image, type ImageProps } from "expo-image";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { color, radius } from "@/theme/tokens";
import { duration } from "@/theme/motion";
import { themedStyles } from "@/theme/themed-styles";

// Les images de l'app (charte d'homogénéité, règle R27 ; décision du fondateur du 16 décembre 2026 : « une
// application homogène, élégante… »). Avant, chaque écran réglait la sienne : tantôt un fondu, tantôt rien, un fond
// blanc ou gris selon l'écran, six rayons différents.
// - Un fond neutre (`plinthe`, celui des pièces photographiées) tant que l'image n'est pas là, puis un fondu court ;
//   « Réduire les animations » : l'image paraît d'un coup.
// - UN rayon par rôle : `thumb` (vignettes et tuiles, `radius.thumb`), `piece` (grandes images, `radius.piece`), ou
//   `none` (plein cadre) ; la courbe continue de l'iPhone.
// - Proportions gardées : l'image remplit son cadre sans se déformer (`contentFit`, « cover » par défaut).
// - Une image qui dit quelque chose a un nom (`label`), lu par VoiceOver ; sans nom, elle est décorative et muette.

/** La durée du fondu (millisecondes) : celle de l'image d'une pièce (lib/piece-image.ts, HD_FADE_MS), le fondu court
 * commun (theme/motion.ts). */
export const IMAGE_FADE_MS = duration.quick;

export type FadeInImageProps = Omit<ImageProps, "transition" | "accessible" | "accessibilityLabel" | "alt"> & {
  /** Le nom de l'image pour VoiceOver ; absent : décorative, muette. */
  label?: string | null;
  /** Le rayon de son rôle (R27). */
  corner?: "thumb" | "piece" | "none";
};

export function FadeInImage({ label, corner = "thumb", style, contentFit = "cover", ...image }: FadeInImageProps) {
  const reduceMotion = useReduceMotion();
  const named = !!label;
  return (
    <Image
      {...image}
      contentFit={contentFit}
      transition={reduceMotion ? 0 : IMAGE_FADE_MS}
      style={[styles.placeholder, corner === "thumb" ? styles.thumb : corner === "piece" ? styles.piece : null, style]}
      accessible={named}
      accessibilityLabel={label ?? undefined}
      accessibilityElementsHidden={!named}
      importantForAccessibility={named ? "yes" : "no-hide-descendants"}
    />
  );
}

const styles = themedStyles(() => ({
  placeholder: { backgroundColor: color.plinthe },
  thumb: { borderRadius: radius.thumb, borderCurve: "continuous", overflow: "hidden" },
  piece: { borderRadius: radius.piece, borderCurve: "continuous", overflow: "hidden" },
}));
