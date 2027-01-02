import { useEffect, useRef, useState } from "react";
import { Animated, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { PhotoEdge } from "@/components/photo-edge";
import { SpotImage, type ImageNaturalSize } from "@/components/spot-image";
import { VerifiedMark } from "@/components/verified-mark";
import { edgeBackground, twoStepSources } from "@/lib/piece-image";
import { photoKey } from "@/lib/photo-source";
import { heroPhotoPlace, type HeroPlace } from "@/lib/seen-pair";
import type { Size } from "@/lib/crop-geometry";
import { color, radius } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Version 6 : une grande photo du Résultat, posée dans sa place exacte (lib/seen-pair.ts, heroPhotoPlace) : elle la
// remplit quand elle a sa forme, sinon elle est entière, sans marge ni cadre gris. Elle reste cachée tant que sa taille
// n'est pas connue, puis paraît d'un coup à sa vraie place : jamais recadrée sous les yeux. Pas encore là, ou introuvable :
// sa place reste dessinée, douce, avec le même liseré que les photos (HeroHollow).

/** Une image qui ne dit jamais sa taille paraît quand même au bout de ce temps (comme components/piece-tile.tsx). */
const REVEAL_FALLBACK_MS = 15000;

/** Les coins : 18 dehors ; contre le joint de la paire, 8. */
export function heroCorners(place: HeroPlace): ViewStyle {
  return place === "half"
    ? { borderTopLeftRadius: radius.vignette, borderBottomLeftRadius: radius.vignette, borderTopRightRadius: radius.photo, borderBottomRightRadius: radius.photo, borderCurve: "continuous" }
    : { borderRadius: radius.photo, borderCurve: "continuous" };
}

/** La place d'une photo à venir, la même pendant l'attente et au Résultat : rien ne change de teinte au passage. */
export function HeroHollow({ frame, place, style, testID }: { frame: Size; place: HeroPlace; style?: Animated.WithAnimatedValue<StyleProp<ViewStyle>>; testID?: string }) {
  const corners = heroCorners(place);
  return (
    <Animated.View style={[styles.hollow, corners, frame, style]} pointerEvents="none" testID={testID} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <PhotoEdge corner={radius.photo} style={corners} />
    </Animated.View>
  );
}

export function HeroPhoto({
  hdUri,
  fallbackUri,
  edgeColor,
  frame,
  place,
  onShown,
  onSize,
  shown,
  settle,
  verified = false,
}: {
  hdUri?: string | null;
  fallbackUri: string;
  edgeColor?: string | null;
  frame: Size;
  place: HeroPlace;
  /** La photo est à l'écran, à sa place (`loaded`) ; ou elle ne viendra pas, et sa place reste. */
  onShown?: (loaded: boolean) => void;
  /** Sa taille, dès qu'elle est connue : seule, sa place prend sa forme (lib/seen-pair.ts, heroSingle). */
  onSize?: (size: Size) => void;
  /** L'arrivée : l'opacité de la photo (et d'elle seule : les points et le lien dessous sont là tout de suite). */
  shown?: Animated.Value;
  /** L'arrivée : l'échelle de la photo dans son cadre, qui ne bouge pas. */
  settle?: Animated.Value;
  /** Achat vérifié : sa marque, une fois la photo là (components/verified-mark.tsx). */
  verified?: boolean;
}) {
  // La même photo sous une nouvelle adresse signée (lib/photo-source.ts) garde sa place.
  const photo = photoKey(fallbackUri);
  const [natural, setNatural] = useState<{ uri: string; size: ImageNaturalSize } | null>(null);
  // Montrée sans sa taille : chargée sans la dire, ou plus rien à attendre (échec, délai).
  const [revealed, setRevealed] = useState<{ uri: string; loaded: boolean } | null>(null);
  const size = natural?.uri === photo ? natural.size : null;
  const visible = size !== null || revealed?.uri === photo;
  const loaded = size !== null || (revealed?.uri === photo && revealed.loaded);
  useEffect(() => {
    if (visible) return;
    const timer = setTimeout(() => setRevealed({ uri: photo, loaded: false }), REVEAL_FALLBACK_MS);
    return () => clearTimeout(timer);
  }, [visible, photo]);
  const report = useRef(onShown);
  report.current = onShown;
  useEffect(() => {
    if (visible) report.current?.(loaded);
  }, [visible, photo]);

  const edge = edgeBackground(edgeColor);
  const honest = twoStepSources("large", hdUri, fallbackUri) === null;
  const { box, ground, small } = heroPhotoPlace(size, frame, place, honest, edge !== null);
  const corners = heroCorners(place);
  const tile: ViewStyle = ground === null ? box : { left: 0, top: 0, width: frame.width, height: frame.height };
  return (
    <Animated.View style={[frame, shown ? { opacity: shown } : null]}>
      <View style={[styles.tile, corners, tile, { backgroundColor: !loaded ? color.pose : ground === "edge" ? (edge ?? "transparent") : ground === "soft" ? color.plinthe : "transparent" }]}>
        <Animated.View style={[StyleSheet.absoluteFill, settle ? { transform: [{ scale: settle }] } : null]}>
        <SpotImage
          hdUri={hdUri}
          fallbackUri={fallbackUri}
          fullResolution
          fadeIn
          placed={visible}
          fit={size === null ? "contain" : "cover"}
          style={[ground === null ? StyleSheet.absoluteFill : [styles.absolute, box], small ? styles.small : null, visible ? null : styles.hidden]}
          onImageSize={(measured) => {
            setNatural({ uri: photo, size: measured });
            onSize?.(measured);
          }}
          onImageLoadedWithoutSize={() => setRevealed({ uri: photo, loaded: true })}
          onImageFailed={() => setRevealed({ uri: photo, loaded: false })}
        />
        </Animated.View>
        <PhotoEdge corner={radius.photo} style={corners} />
        {verified && loaded ? <VerifiedMark /> : null}
      </View>
    </Animated.View>
  );
}

const styles = themedStyles(() => ({
  hollow: { backgroundColor: color.pose },
  tile: { position: "absolute", overflow: "hidden" },
  absolute: { position: "absolute" },
  small: { borderRadius: radius.vignette, borderCurve: "continuous", overflow: "hidden" },
  hidden: { opacity: 0 },
}));
