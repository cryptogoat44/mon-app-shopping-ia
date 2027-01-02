import { useEffect, useState } from "react";
import { Animated, Platform, View } from "react-native";
import { HeroPhoto } from "@/components/hero-photo";
import { EnlargeableImage, type ZoomState } from "@/components/image-viewer";
import { PieceTile } from "@/components/piece-tile";
import type { Size } from "@/lib/crop-geometry";
import { twoStepSources } from "@/lib/piece-image";
import { photoKey } from "@/lib/photo-source";
import { piecePhotoFrame, samePhotoShape, type PiecePhotoPlace } from "@/lib/piece-photo";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { duration, easing } from "@/theme/motion";
import { size } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// L'image d'une pièce (décision du fondateur, lot 5 : « image entière,
// cadre 4:5 »). Deux usages :
// - une publication qui montre une pièce (envie republiée, « achat » venu
//   du Spotter : lib/post-media.ts) : la grande tuile 4:5
//   (components/piece-tile.tsx), aussi large que le texte ;
// - la fiche d'une envie et celle d'un achat (`place`, lib/piece-photo.ts) :
//   version 6, la photo seule du Résultat (components/hero-photo.tsx). Sa
//   taille connue, le cadre prend sa forme, au milieu de la page (retour du
//   fondateur sur le build 15, 29 décembre 2026 : « elle va à gauche »), sans
//   retrait. La grande photo de la boutique a une autre forme que sa
//   vignette : le cadre la prend, elle reste entière, et la page suit.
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
  verified,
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
  /** Achat vérifié : sa marque sur la photo (components/verified-mark.tsx). */
  verified?: boolean;
}) {
  const reduceMotion = useReduceMotion();
  const [natural, setNatural] = useState<{ uri: string; size: Size } | null>(null);
  // La hauteur que la photo vient de rendre, à refermer sous elle (ClosingRoom).
  const [room, setRoom] = useState<{ id: number; height: number } | null>(null);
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
        verified={verified}
        style={styles.frame}
      />
    );
  }
  const honest = twoStepSources("large", hdUri, fallbackUri) === null;
  const known = natural?.uri === photoKey(fallbackUri) ? natural.size : null;
  const frame = piecePhotoFrame(known, place, honest);
  function measured(next: Size) {
    if (!place || (known && samePhotoShape(known, next))) return;
    // Une autre place que celle d'avant (habituelle, ou celle de la vignette) : la photo la prend d'un coup ; ce qui la suit
    // remonte en douceur.
    const given = frame.height - piecePhotoFrame(next, place, honest).height;
    if (given > 0 && !reduceMotion && Platform.OS !== "web") setRoom((previous) => ({ id: (previous?.id ?? 0) + 1, height: given }));
    else setRoom(null);
    setNatural({ uri: photoKey(fallbackUri), size: next });
  }
  const photo = <HeroPhoto hdUri={hdUri} fallbackUri={fallbackUri} edgeColor={edgeColor} frame={frame} place="single" onSize={measured} verified={verified} />;
  return (
    <>
      {enlargeable ? (
        <EnlargeableImage hdUri={hdUri} fallbackUri={fallbackUri} label={accessibilityLabel ?? ""} style={[frame, styles.middle]} onZoomStateChange={onZoomStateChange}>
          {photo}
        </EnlargeableImage>
      ) : (
        <View style={styles.middle}>{photo}</View>
      )}
      {room ? <ClosingRoom key={room.id} height={room.height} /> : null}
    </>
  );
}

/** Le vide laissé sous une photo moins haute que sa place : il se referme en douceur, et la page remonte.
 * Rapport du simulateur sur 5780d0f (27 décembre 2026, iPhone 17e : « la grande photo est vide, vue apparaître puis
 * disparaître ») : la page entière se réglait par LayoutAnimation, la photo comprise. Or, sur iPhone, une vue dont la
 * taille change reprend l'opacité que React lui connaît (RCTViewComponentView, invalidateLayer) : 0 pour une photo dont le
 * fondu, piloté par le téléphone, n'est pas encore rendu à React. Elle restait donc invisible. Désormais rien ne bouge
 * autour de la photo : seul ce vide, sous elle, change de hauteur. */
function ClosingRoom({ height }: { height: number }) {
  const [shown] = useState(() => new Animated.Value(height));
  useEffect(() => {
    // Une hauteur : jamais pilotée par le téléphone.
    const close = Animated.timing(shown, { toValue: 0, duration: duration.standard, easing: easing.standard, useNativeDriver: false });
    close.start();
    return () => close.stop();
  }, [shown]);
  return <Animated.View pointerEvents="none" style={{ height: shown }} />;
}

const styles = themedStyles(() => ({
  frame: { maxWidth: size.contentMaxWidth, alignSelf: "center" },
  middle: { alignSelf: "center" },
}));
