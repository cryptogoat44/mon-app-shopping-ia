import { useEffect, useRef, useState } from "react";
import { Animated, StyleSheet, View, type ViewStyle } from "react-native";
import { PhotoEdge } from "@/components/photo-edge";
import { SpotImage, type ImageNaturalSize } from "@/components/spot-image";
import { edgeBackground, twoStepSources } from "@/lib/piece-image";
import { heroPhotoPlace, type HeroPlace } from "@/lib/seen-pair";
import type { Size } from "@/lib/crop-geometry";
import { color, radius } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Version 6 : une grande photo du Résultat, posée dans sa place exacte (lib/seen-pair.ts, heroPhotoPlace) : elle la
// remplit quand elle a sa forme, sinon elle est entière, sans marge ni cadre gris. Elle reste cachée tant que sa taille
// n'est pas connue, puis paraît d'un coup à sa vraie place : jamais recadrée sous les yeux.

/** Une image qui ne dit jamais sa taille paraît quand même au bout de ce temps (comme components/piece-tile.tsx). */
const REVEAL_FALLBACK_MS = 15000;

/** Les coins : 18 dehors ; contre le joint de la paire, 8. */
export function heroCorners(place: HeroPlace): ViewStyle {
  return place === "half"
    ? { borderTopLeftRadius: radius.vignette, borderBottomLeftRadius: radius.vignette, borderTopRightRadius: radius.photo, borderBottomRightRadius: radius.photo, borderCurve: "continuous" }
    : { borderRadius: radius.photo, borderCurve: "continuous" };
}

export function HeroPhoto({
  hdUri,
  fallbackUri,
  edgeColor,
  frame,
  place,
  onShown,
  onSize,
  settle,
}: {
  hdUri?: string | null;
  fallbackUri: string;
  edgeColor?: string | null;
  frame: Size;
  place: HeroPlace;
  /** La photo est à l'écran, à sa place. */
  onShown?: () => void;
  /** Sa taille, dès qu'elle est connue : seule, sa place prend sa forme (lib/seen-pair.ts, heroSingle). */
  onSize?: (size: Size) => void;
  /** L'arrivée : l'échelle de la photo dans son cadre, qui ne bouge pas. */
  settle?: Animated.Value;
}) {
  const [natural, setNatural] = useState<{ uri: string; size: ImageNaturalSize } | null>(null);
  const [revealed, setRevealed] = useState<string | null>(null);
  const size = natural?.uri === fallbackUri ? natural.size : null;
  const visible = size !== null || revealed === fallbackUri;
  useEffect(() => {
    if (visible) return;
    const timer = setTimeout(() => setRevealed(fallbackUri), REVEAL_FALLBACK_MS);
    return () => clearTimeout(timer);
  }, [visible, fallbackUri]);
  const shown = useRef(onShown);
  shown.current = onShown;
  useEffect(() => {
    if (visible) shown.current?.();
  }, [visible, fallbackUri]);

  const edge = edgeBackground(edgeColor);
  const honest = twoStepSources("large", hdUri, fallbackUri) === null;
  const { box, ground, small } = heroPhotoPlace(size, frame, place, honest, edge !== null);
  const corners = heroCorners(place);
  const tile: ViewStyle = ground === null ? box : { left: 0, top: 0, width: frame.width, height: frame.height };
  return (
    <View style={frame}>
      <View style={[styles.tile, corners, tile, { backgroundColor: !visible ? color.plinthe : ground === "edge" ? (edge ?? "transparent") : ground === "soft" ? color.plinthe : "transparent" }]}>
        <Animated.View style={[StyleSheet.absoluteFill, settle ? { transform: [{ scale: settle }] } : null]}>
        <SpotImage
          hdUri={hdUri}
          fallbackUri={fallbackUri}
          fullResolution
          fadeIn
          fit={size === null ? "contain" : "cover"}
          style={[ground === null ? StyleSheet.absoluteFill : [styles.absolute, box], small ? styles.small : null, visible ? null : styles.hidden]}
          onImageSize={(measured) => {
            setNatural({ uri: fallbackUri, size: measured });
            onSize?.(measured);
          }}
          onImageLoadedWithoutSize={() => setRevealed(fallbackUri)}
        />
        </Animated.View>
        {visible ? <PhotoEdge corner={radius.photo} style={corners} /> : null}
      </View>
    </View>
  );
}

const styles = themedStyles(() => ({
  tile: { position: "absolute", overflow: "hidden" },
  absolute: { position: "absolute" },
  small: { borderRadius: radius.vignette, borderCurve: "continuous", overflow: "hidden" },
  hidden: { opacity: 0 },
}));
