import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Animated, Platform, Pressable, Text, View, useWindowDimensions } from "react-native";
import { Image } from "expo-image";
import * as Haptics from "expo-haptics";
import { videoPlatformName, type ShopOffer } from "@monapp/shared-types";
import { t } from "@/i18n";
import { CorrectionsLink } from "@/components/spot-corrections";
import { HeroHollow } from "@/components/hero-photo";
import type { ZoomState } from "@/components/image-viewer";
import { PhotoEdge } from "@/components/photo-edge";
import { PieceGallery } from "@/components/piece-gallery";
import { YourPieceThumb, useSeenGestures, type YourPieceAction } from "@/components/your-piece";
import { DOTS_ABOVE_HEIGHT, PAIR_JOINT, heroFrame, lineNotes, momentClock, pairNotes, seenPair, type LineNotes, type PairNotes, type SeenPair } from "@/lib/seen-pair";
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
// Rien n'est écrit sur les photos : sous la paire, une seule ligne, la légende, les points et « Pas la bonne pièce ? ». Sa
// hauteur est décidée avant de dessiner (lib/seen-pair.ts, pairNotes et lineNotes), la même pendant l'attente.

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
export function useSeenPair(image: YourPieceImage | null): SeenPair | null {
  const { width, height, fontScale } = useWindowDimensions();
  return seenPair(image, contentWidth(width), height, fontScale);
}

/** Ce qui tient sous la paire, et sa hauteur (le Résultat et l'attente). */
export function pairNotesFor(source: SeenSource | null, pair: SeenPair, fontScale: number): PairNotes {
  return pairNotes(t.result.notRightShort, seenCaption(source ?? { kind: "yourImage" }), pair.frame, fontScale);
}

/** Ce qui tient sous la grande photo, sans paire. `thumb` : avec la petite vignette « Votre pièce ». */
export function lineNotesFor(thumb: boolean, room: number, fontScale: number): LineNotes {
  return lineNotes({ full: t.result.notRight, short: t.result.notRightShort }, thumb ? t.result.yourPiece : null, room, fontScale);
}

/** L'arrivée de la pièce, une fois par recherche : les mots de l'attente partis, la page paraît en fondu
 * (components/spot-waiting.tsx) et la photo de la boutique se pose dans son cadre. Pas encore chargée : la page ne l'attend
 * pas, elle paraît après, dans son propre fondu ; très en retard, sans mouvement ; introuvable, ni pose ni vibration.
 * « Réduire les animations » : aucun. */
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
  const play = (loaded: boolean) => {
    if (played.current) return;
    played.current = true;
    if (!loaded) {
      shown.setValue(1);
      scale.setValue(1);
      return;
    }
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
}) {
  const { width: windowWidth, height: windowHeight, fontScale } = useWindowDimensions();
  const [failed, setFailed] = useState(false);
  const image = failed ? null : seen;
  const pair = useSeenPair(image);
  const gestures = useSeenGestures(image, action);
  const arrival = useArrival(arriving && pair !== null, piece.id);
  const [zoomed, setZoomed] = useState(false);
  const room = contentWidth(windowWidth);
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
    const shop = { width: pair.frame.shop, height: pair.frame.height };
    const notes = pairNotesFor(source, pair, fontScale);
    return (
      <View style={styles.pair}>
        <View style={{ width: pair.frame.seen }}>
          <Pressable {...gestures.press} style={({ pressed }) => (pressed ? pressedStyle : null)} testID="votre-piece">
            <SeenPicture uri={image.uri} pair={pair} onFailed={() => setFailed(true)} />
          </Pressable>
          <Text style={[styles.caption, { marginTop: notes.top }]}>{caption}</Text>
        </View>
        <View style={[{ width: pair.frame.shop }, zoomed ? styles.lifted : null]}>
          {/* La place de la photo, tant qu'elle n'est pas arrivée. */}
          <HeroHollow frame={shop} place="half" style={[styles.place, { opacity: arrival.shown.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) }]} />
          <PieceGallery
            {...gallery}
            frame={shop}
            onShown={arrival.play}
            arrival={arrival.shown}
            settle={arrival.scale}
            dotGap={notes.dotGap}
            footer={(dots) => (
              // Une seule ligne : les points, puis la question à droite. Elle n'y tient pas : les points au-dessus.
              <View style={{ minHeight: notes.height }}>
                <View style={{ height: notes.top }}>{notes.dotsAbove ? <View style={styles.dotsAbove}>{dots}</View> : null}</View>
                <View style={[styles.under, { marginLeft: -notes.reach }]}>
                  <View style={[styles.dots, { height: notes.line }]}>{notes.dotsAbove ? null : dots}</View>
                  {onNotRight ? <CorrectionsLink onPress={onNotRight} tight /> : null}
                </View>
              </View>
            )}
          />
        </View>
      </View>
    );
  }

  const notes = lineNotesFor(image !== null, room, fontScale);
  const notRight = onNotRight ? <CorrectionsLink onPress={onNotRight} short={notes.short} /> : null;
  return (
    <PieceGallery
      {...gallery}
      frame={heroFrame(room, windowHeight, fontScale)}
      room={room}
      bleed={Math.max(0, (windowWidth - room) / 2)}
      footer={(dots) => (
        <>
          {/* Avec « Votre pièce » : les points au-dessus de sa ligne, leur place toujours gardée. */}
          {image ? <View style={[styles.dotsAbove, styles.dotsOverThumb]}>{dots}</View> : null}
          {/* Ni image vue ni lien : la seule place des points. */}
          <View style={[styles.line, image || notRight ? styles.touchLine : null]}>
            {image ? <YourPieceThumb image={image} gestures={gestures.press} word={gestures.diagnostic ?? t.result.yourPiece} onFailed={() => setFailed(true)} /> : <View>{dots}</View>}
            {notes.below ? null : notRight}
          </View>
          {notes.below ? notRight : null}
        </>
      )}
    />
  );
}

/** Entre le haut de la page et ses photos. */
export const RESULT_TOP = space.sm;

const styles = themedStyles(() => ({
  pair: { flexDirection: "row", alignItems: "flex-start", columnGap: PAIR_JOINT },
  lifted: { zIndex: 10 },
  seen: { overflow: "hidden", backgroundColor: color.plinthe },
  seenCorners: { borderTopLeftRadius: radius.photo, borderBottomLeftRadius: radius.photo, borderTopRightRadius: radius.vignette, borderBottomRightRadius: radius.vignette, borderCurve: "continuous" },
  aloneCorners: { borderRadius: radius.photo, borderCurve: "continuous" },
  absolute: { position: "absolute" },
  fill: { width: "100%", height: "100%" },
  place: { position: "absolute", top: 0, left: 0 },
  caption: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, fontVariant: ["tabular-nums"] },
  under: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", columnGap: space.xs },
  dots: { justifyContent: "center" },
  line: { minHeight: space.sm + lineHeight.caption, flexDirection: "row", alignItems: "center", justifyContent: "space-between", columnGap: space.cell },
  touchLine: { minHeight: size.touchTarget },
  dotsAbove: { height: DOTS_ABOVE_HEIGHT, justifyContent: "flex-end" },
  // À égale distance de la photo et de la vignette.
  dotsOverThumb: { paddingBottom: 2 },
}));
