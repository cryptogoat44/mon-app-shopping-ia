import { useState } from "react";
import { LayoutAnimation, Platform } from "react-native";
import { HeroPhoto } from "@/components/hero-photo";
import { EnlargeableImage, type ZoomState } from "@/components/image-viewer";
import { PieceTile } from "@/components/piece-tile";
import type { Size } from "@/lib/crop-geometry";
import { twoStepSources } from "@/lib/piece-image";
import { piecePhotoFrame, samePhotoShape, type PiecePhotoPlace } from "@/lib/piece-photo";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { duration } from "@/theme/motion";
import { size } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// L'image d'une pièce (décision du fondateur, lot 5 : « image entière,
// cadre 4:5 »). Deux usages :
// - une publication qui montre une pièce (envie republiée, « achat » venu
//   du Spotter : lib/post-media.ts) : la grande tuile 4:5
//   (components/piece-tile.tsx), aussi large que le texte ;
// - la fiche d'une envie et celle d'un achat (`place`, lib/piece-photo.ts) :
//   version 6, la photo seule du Résultat (components/hero-photo.tsx). Sa
//   taille connue, le cadre prend sa forme, calé sur la marge gauche, sans
//   retrait. La grande photo de la boutique a une autre forme que sa
//   vignette : le cadre la prend, en douceur, elle reste entière.
// `enlargeable` (les fiches seulement) : depuis les retours du
// build 3, on pince l'image sur place à deux doigts sur iPhone, elle revient
// au relâché ; plein écran au clic sur le site et par VoiceOver
// (components/image-viewer.tsx) ; jamais dans le fil.
export function ProductFrame({
  hdUri,
  fallbackUri,
  accessibilityLabel,
  recyclingKey,
  enlargeable = false,
  onZoomStateChange,
  fullResolution = false,
  edgeColor,
  place,
}: {
  hdUri?: string | null;
  fallbackUri: string;
  accessibilityLabel?: string;
  /** Dans une liste (fil) : voir SpotImage. */
  recyclingKey?: string;
  enlargeable?: boolean;
  /** Agrandissable seulement : l'écran bloque son défilement pendant « zooming ». */
  onZoomStateChange?: (state: ZoomState) => void;
  /** La grande image d'une fiche seulement : décodée en entier, nette au zoom. */
  fullResolution?: boolean;
  /** Couleur des bords mesurée par le serveur (lot « couleur des bords ») : voir PieceTile. */
  edgeColor?: string | null;
  /** Une fiche : la place de la photo sur cet écran (lib/piece-photo.ts) ; sans elle, 4:5. */
  place?: PiecePhotoPlace;
}) {
  const reduceMotion = useReduceMotion();
  const [natural, setNatural] = useState<{ uri: string; size: Size } | null>(null);
  if (!place) {
    return (
      <PieceTile
        variant="hero"
        hdUri={hdUri}
        fallbackUri={fallbackUri}
        accessibilityLabel={accessibilityLabel}
        recyclingKey={recyclingKey}
        enlargeable={enlargeable}
        onZoomStateChange={onZoomStateChange}
        fullResolution={fullResolution}
        edgeColor={edgeColor}
        style={styles.frame}
      />
    );
  }
  const honest = twoStepSources("large", hdUri, fallbackUri) === null;
  const known = natural?.uri === fallbackUri ? natural.size : null;
  const frame = piecePhotoFrame(known, place, honest);
  function measured(next: Size) {
    if (!place || (known && samePhotoShape(known, next))) return;
    // Une autre place que celle d'avant (habituelle, ou celle de la vignette) : la page se règle en douceur (comme
    // components/piece-gallery.tsx).
    const wanted = piecePhotoFrame(next, place, honest);
    if ((wanted.width !== frame.width || wanted.height !== frame.height) && !reduceMotion && Platform.OS !== "web") {
      LayoutAnimation.configureNext(LayoutAnimation.create(duration.standard, LayoutAnimation.Types.easeInEaseOut, LayoutAnimation.Properties.opacity));
    }
    setNatural({ uri: fallbackUri, size: next });
  }
  const photo = <HeroPhoto hdUri={hdUri} fallbackUri={fallbackUri} edgeColor={edgeColor} frame={frame} place="single" onSize={measured} />;
  return enlargeable ? (
    <EnlargeableImage hdUri={hdUri} fallbackUri={fallbackUri} label={accessibilityLabel ?? ""} style={frame} onZoomStateChange={onZoomStateChange}>
      {photo}
    </EnlargeableImage>
  ) : (
    photo
  );
}

const styles = themedStyles(() => ({
  frame: { maxWidth: size.contentMaxWidth, alignSelf: "center" },
}));
