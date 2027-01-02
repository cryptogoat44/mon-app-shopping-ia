import { useState } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { Image, type ImageProps } from "expo-image";
import { PhotoEdge } from "@/components/photo-edge";
import { photoKey, photoSource } from "@/lib/photo-source";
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
//   `none` (plein cadre) ; la courbe continue de l'iPhone. Version 6, à préférer partout sauf dans le lecteur : `vignette`
//   (8), `tile` (affiche, couverture : 14), `tileSmall` (12), `photo` (18) : la photo remplit sa case, le trait
//   très fin (components/photo-edge.tsx) est posé par-dessus. Une pièce détourée (`contentFit` « contain ») perd le fond
//   neutre quand elle est là ; une photo pleine le garde dessous, caché : aucun rendu de plus à son arrivée.
// - Proportions gardées : l'image remplit son cadre sans se déformer (`contentFit`, « cover » par défaut).
// - Une image qui dit quelque chose a un nom (`label`), lu par VoiceOver ; sans nom, elle est décorative et muette.

/** La durée du fondu (millisecondes) : celle de l'image d'une pièce (lib/piece-image.ts, HD_FADE_MS), le fondu court
 * commun (theme/motion.ts). */
export const IMAGE_FADE_MS = duration.quick;

export type FadeInImageProps = Omit<ImageProps, "transition" | "accessible" | "accessibilityLabel" | "alt"> & {
  /** Le nom de l'image pour VoiceOver ; absent : décorative, muette. */
  label?: string | null;
  /** Le rayon de son rôle (R27). */
  corner?: "vignette" | "tile" | "tileSmall" | "photo" | "thumb" | "piece" | "none";
};

export function FadeInImage({ label, corner = "thumb", style, contentFit = "cover", ...props }: FadeInImageProps) {
  const image = { ...props, source: keptSource(props.source) };
  const reduceMotion = useReduceMotion();
  const named = !!label;
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const cutout = contentFit === "contain";
  if (isPosed(corner)) {
    const key = imageKey(image);
    return (
      <View style={[styles[corner], cutout && loadedKey === key ? null : styles.placeholder, style as StyleProp<ViewStyle>]}>
        <Image
          {...image}
          onLoad={(event) => {
            if (cutout) setLoadedKey(key);
            image.onLoad?.(event);
          }}
          contentFit={contentFit}
          transition={reduceMotion ? 0 : IMAGE_FADE_MS}
          style={StyleSheet.absoluteFill}
          accessible={named}
          accessibilityLabel={label ?? undefined}
          accessibilityElementsHidden={!named}
          importantForAccessibility={named ? "yes" : "no-hide-descendants"}
        />
        <PhotoEdge corner={radius[corner]} />
      </View>
    );
  }
  return (
    <Image
      {...image}
      contentFit={contentFit}
      transition={reduceMotion ? 0 : IMAGE_FADE_MS}
      style={[styles.placeholder, corner === "none" ? null : styles[corner], style]}
      accessible={named}
      accessibilityLabel={label ?? undefined}
      accessibilityElementsHidden={!named}
      importantForAccessibility={named ? "yes" : "no-hide-descendants"}
    />
  );
}

type PosedCorner = "vignette" | "tile" | "tileSmall" | "photo";
const isPosed = (corner: NonNullable<FadeInImageProps["corner"]>): corner is PosedCorner => corner === "vignette" || corner === "tile" || corner === "tileSmall" || corner === "photo";

/** Une photo de membre garde le même nom dans le téléphone quand son adresse signée change (lib/photo-source.ts). */
function keptSource(source: ImageProps["source"]): ImageProps["source"] {
  if (typeof source === "string") return photoSource(source);
  return source && typeof source === "object" && "uri" in source && source.uri ? { ...photoSource(source.uri), ...source } : source;
}

/** Ce qui distingue une image d'une autre dans une case réutilisée. */
function imageKey({ source, recyclingKey }: Pick<ImageProps, "source" | "recyclingKey">): string {
  if (recyclingKey) return recyclingKey;
  if (source && typeof source === "object" && "uri" in source) return photoKey(source.uri ?? "");
  return String(source);
}

const posed = (rounded: number) => ({ borderRadius: rounded, borderCurve: "continuous", overflow: "hidden" }) as const;

const styles = themedStyles(() => ({
  vignette: posed(radius.vignette),
  tile: posed(radius.tile),
  tileSmall: posed(radius.tileSmall),
  photo: posed(radius.photo),
  placeholder: { backgroundColor: color.plinthe },
  thumb: { borderRadius: radius.thumb, borderCurve: "continuous", overflow: "hidden" },
  piece: { borderRadius: radius.piece, borderCurve: "continuous", overflow: "hidden" },
}));
