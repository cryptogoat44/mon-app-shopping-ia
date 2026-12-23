import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Animated, Platform, Pressable, Text, View, useWindowDimensions } from "react-native";
import { Image } from "expo-image";
import * as Haptics from "expo-haptics";
import { videoPlatformName, type ShopOffer } from "@monapp/shared-types";
import { t } from "@/i18n";
import { CorrectionsLink } from "@/components/spot-corrections";
import { heroCorners } from "@/components/hero-photo";
import type { ZoomState } from "@/components/image-viewer";
import { PhotoEdge } from "@/components/photo-edge";
import { PieceGallery } from "@/components/piece-gallery";
import { YourPieceThumb, useSeenGestures, type YourPieceAction } from "@/components/your-piece";
import { PAIR_JOINT, heroFrame, momentClock, seenPair, type SeenPair } from "@/lib/seen-pair";
import { textWidthEm } from "@/lib/letter-widths";
import { boldWidth } from "@/lib/result-hero";
import { contentWidth } from "@/lib/text-fit";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { ARRIVAL_LATE_MS, ARRIVAL_SCALE, ARRIVAL_WORDS_MS } from "@/lib/waiting-timeline";
import type { SeenSource, YourPieceImage } from "@/lib/your-piece";
import { REDUCED_FADE_MS, duration, easing, spring } from "@/theme/motion";
import { pressedStyle } from "@/theme/pressed";
import { color, font, lineHeight, radius, size, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Version 6 : le haut du Résultat. Juste après une recherche, la paire : à gauche l'image que la personne a vue, centrée
// sur sa pièce, à droite la photo de la boutique, d'un seul bloc (mesures : lib/seen-pair.ts). Sinon (résultat rouvert,
// image trop petite, très grand texte) : la grande photo 4:5, la suivante qui dépasse ; « Votre pièce », petite, dessous.
// Rien n'est écrit sur les photos : la légende, les points et « Ce n'est pas la bonne pièce ? » sont dessous.

const useNativeDriver = Platform.OS !== "web";

/** D'où vient l'image vue : « Vidéo, à 0:08 », « Vidéo TikTok », « Votre image »… Jamais le nom d'un créateur. */
export function seenCaption(source: SeenSource): string {
  const texts = t.result.seen;
  switch (source.kind) {
    case "moment":
      return texts.moment(momentClock(source.seconds));
    case "video":
      return texts.video(videoPlatformName(source.platform));
    case "photo":
      return texts.photo(videoPlatformName(source.platform));
    case "yourVideo":
      return texts.yourVideo;
    case "yourImage":
      return texts.yourImage;
  }
}

/** L'image vue dans son cadre : sur toute la hauteur, centrée sur la zone entourée. `alone` : sans photo à côté. */
export function SeenPicture({ uri, pair, alone = false, onFailed }: { uri: string; pair: SeenPair; alone?: boolean; onFailed?: () => void }) {
  const corners = alone ? styles.aloneCorners : styles.seenCorners;
  return (
    <View style={[styles.seen, corners, { width: pair.frame.seen, height: pair.frame.height }]}>
      {/* Le décalage est porté par une View : sur le web, expo-image ignore un décalage négatif posé sur l'image. */}
      <View style={[styles.absolute, pair.seen]}>
        <Image source={{ uri }} style={styles.fill} contentFit="fill" cachePolicy="memory" onError={onFailed} accessibilityIgnoresInvertColors />
      </View>
      <PhotoEdge corner={radius.photo} style={corners} />
    </View>
  );
}

/** La paire de cette image sur cet écran, ou null (lib/seen-pair.ts). */
export function useSeenPair(image: YourPieceImage | null, give = 0): SeenPair | null {
  const { width, height, fontScale } = useWindowDimensions();
  return seenPair(image, contentWidth(width), height, fontScale, give);
}

/** L'arrivée de la pièce, une fois par recherche : les mots de l'attente partis, la page paraît en fondu
 * (components/spot-waiting.tsx) et la photo de la boutique se pose dans son cadre. Pas encore chargée : la page ne l'attend
 * pas, elle paraît après, dans son propre fondu ; très en retard, sans mouvement. « Réduire les animations » : aucun. */
function useArrival(arriving: boolean, pieceId: string) {
  const reduceMotion = useReduceMotion();
  const [first] = useState(pieceId);
  const [shown] = useState(() => new Animated.Value(arriving ? 0 : 1));
  const [scale] = useState(() => new Animated.Value(arriving && !reduceMotion ? ARRIVAL_SCALE : 1));
  const [start] = useState(() => Date.now());
  const played = useRef(!arriving);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  // Une autre pièce touchée avant la fin : elle est montrée d'un coup.
  useLayoutEffect(() => {
    if (pieceId === first) return;
    played.current = true;
    if (timer.current) clearTimeout(timer.current);
    shown.setValue(1);
    scale.setValue(1);
  }, [pieceId]);
  const play = () => {
    if (played.current) return;
    played.current = true;
    const waited = Date.now() - start;
    const settle = () => {
      if (reduceMotion || waited > ARRIVAL_LATE_MS) return scale.setValue(1);
      Animated.spring(scale, { ...spring.settle, toValue: 1, useNativeDriver }).start();
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    };
    // Prête avant la page : elle est déjà là, dessous, et paraît avec elle.
    if (waited < ARRIVAL_WORDS_MS) {
      shown.setValue(1);
      timer.current = setTimeout(settle, ARRIVAL_WORDS_MS - waited);
      return;
    }
    Animated.timing(shown, { toValue: 1, duration: reduceMotion ? REDUCED_FADE_MS : duration.standard, easing: easing.standard, useNativeDriver }).start();
    settle();
  };
  return { shown, scale, play };
}

export function ResultPhoto({
  piece,
  seen,
  source,
  action,
  arriving,
  onNotRight,
  onZoomStateChange,
  onOffer,
  dimmed = false,
  give = 0,
}: {
  piece: { id: string; matchId: string | null; hdUri?: string | null; fallbackUri: string; edgeColor?: string | null };
  /** L'image vue de cette recherche (lib/your-piece.ts, seenImage) ; null : inconnue ou déjà effacée. */
  seen: YourPieceImage | null;
  source: SeenSource | null;
  /** Le toucher de l'image vue : la vidéo rouverte, ou « Entourer à nouveau ». */
  action?: YourPieceAction;
  /** Venue de l'attente : la pièce arrive (une fois). */
  arriving: boolean;
  onNotRight: (() => void) | null;
  onZoomStateChange: (state: ZoomState) => void;
  onOffer: (matchId: string, offer: ShopOffer) => void;
  dimmed?: boolean;
  /** Écran court : la hauteur que la photo laisse au nom et aux faits (lib/seen-pair.ts, heroGive). */
  give?: number;
}) {
  const { width: windowWidth, height: windowHeight, fontScale } = useWindowDimensions();
  const [failed, setFailed] = useState(false);
  const image = failed ? null : seen;
  const pair = useSeenPair(image, give);
  const gestures = useSeenGestures(image, action);
  const arrival = useArrival(arriving && pair !== null, piece.id);
  const [zoomed, setZoomed] = useState(false);
  const room = contentWidth(windowWidth);
  const notRight = onNotRight ? <CorrectionsLink onPress={onNotRight} /> : null;
  const gallery = {
    matchId: piece.matchId,
    hdUri: piece.hdUri,
    fallbackUri: piece.fallbackUri,
    edgeColor: piece.edgeColor,
    label: t.result.heroPhotoLabel,
    onOffer,
    dimmed,
    onZoomStateChange: (state: ZoomState) => {
      setZoomed(state !== "idle");
      onZoomStateChange(state);
    },
  };

  if (pair && image) {
    const caption = gestures.diagnostic ?? seenCaption(source ?? { kind: "yourImage" });
    // Une photo de boutique étroite (écran court) : la question prend toute la ligne sous la légende, sans se couper.
    const wideLink = boldWidth(t.result.notRight, font.caption, fontScale) > pair.frame.shop && textWidthEm(caption) * font.caption * fontScale <= pair.frame.seen;
    return (
      <View style={styles.pair}>
        <View style={{ width: pair.frame.seen }}>
          <Pressable {...gestures.press} style={({ pressed }) => (pressed ? pressedStyle : null)} testID="votre-piece">
            <SeenPicture uri={image.uri} pair={pair} onFailed={() => setFailed(true)} />
          </Pressable>
          <Text style={styles.caption}>{caption}</Text>
        </View>
        <View style={[{ width: pair.frame.shop }, zoomed ? styles.lifted : null]}>
          {/* La place de la photo, tant qu'elle n'est pas arrivée. */}
          <Animated.View
            pointerEvents="none"
            style={[styles.place, heroCorners("half"), { width: pair.frame.shop, height: pair.frame.height, opacity: arrival.shown.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) }]}
          />
          <Animated.View style={{ opacity: arrival.shown }}>
            <PieceGallery
              {...gallery}
              frame={{ width: pair.frame.shop, height: pair.frame.height }}
              onShown={arrival.play}
              settle={arrival.scale}
              footer={(dots) => (
                // Les points, et dessous « Ce n'est pas la bonne pièce ? » : leur place ne dépend jamais de l'autre.
                <View style={styles.under}>
                  <View style={styles.dotsPlace}>{dots}</View>
                  {onNotRight ? (
                    <View style={wideLink ? { width: room, marginLeft: pair.frame.shop - room, alignItems: "flex-end" } : null}>
                      <CorrectionsLink onPress={onNotRight} tight />
                    </View>
                  ) : null}
                </View>
              )}
            />
          </Animated.View>
        </View>
      </View>
    );
  }

  return (
    <PieceGallery
      {...gallery}
      frame={heroFrame(room, windowHeight, fontScale, give)}
      room={room}
      bleed={Math.max(0, (windowWidth - room) / 2)}
      footer={(dots) => (
        <>
          {/* Avec « Votre pièce » : les points au-dessus de sa ligne, leur place toujours gardée. */}
          {image ? <View style={styles.dotsAbove}>{dots}</View> : null}
          <View style={styles.line}>
            {image ? <YourPieceThumb image={image} gestures={gestures.press} word={gestures.diagnostic ?? t.result.yourPiece} onFailed={() => setFailed(true)} /> : <View>{dots}</View>}
            {notRight}
          </View>
        </>
      )}
    />
  );
}

/** Un point de la galerie (components/piece-gallery.tsx). */
const DOT = 6;
/** Entre le haut de la page et ses photos. */
export const RESULT_TOP = space.sm;
/** Sous la paire, jusqu'au nom : la légende et les points, puis « Ce n'est pas la bonne pièce ? » (la même place gardée
 * pendant l'attente, components/results-skeleton.tsx). */
export const PHOTO_NOTES_HEIGHT = space.sm + lineHeight.caption + space.xs + lineHeight.caption + space.cell;
/** Sous la grande photo : la place des points, au-dessus de la ligne « Votre pièce ». */
export const DOTS_ABOVE_HEIGHT = space.sm + DOT;

const styles = themedStyles(() => ({
  pair: { flexDirection: "row", alignItems: "flex-start", columnGap: PAIR_JOINT },
  lifted: { zIndex: 10 },
  seen: { overflow: "hidden", backgroundColor: color.plinthe },
  seenCorners: { borderTopLeftRadius: radius.photo, borderBottomLeftRadius: radius.photo, borderTopRightRadius: radius.vignette, borderBottomRightRadius: radius.vignette, borderCurve: "continuous" },
  aloneCorners: { borderRadius: radius.photo, borderCurve: "continuous" },
  absolute: { position: "absolute" },
  fill: { width: "100%", height: "100%" },
  place: { position: "absolute", top: 0, left: 0, backgroundColor: color.plinthe },
  caption: { marginTop: space.sm, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, fontVariant: ["tabular-nums"] },
  under: { paddingTop: space.sm, paddingBottom: space.cell, rowGap: space.xs },
  dotsPlace: { minHeight: lineHeight.caption, justifyContent: "center" },
  line: { minHeight: size.touchTarget, flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", columnGap: space.md },
  dotsAbove: { height: DOTS_ABOVE_HEIGHT, justifyContent: "flex-end" },
}));
