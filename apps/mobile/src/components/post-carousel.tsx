import { useRef, useState } from "react";
import { FlatList, Platform, Pressable, Text, View, type GestureResponderEvent, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import type { PostPhoto } from "@monapp/shared-types";
import { SpotImage } from "@/components/spot-image";
import { PostedPhoto } from "@/components/tryon-photo";
import { carouselFrameAccessibility, clampIndex, counterText, indexFromOffset, stepIndex } from "@/lib/carousel";
import { photoKey } from "@/lib/photo-source";
import { TRYON_PHOTO_RATIO } from "@/lib/tryon-publish";
import { t } from "@/i18n";
import { color, font, radius, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";
import { pressedStyle } from "@/theme/pressed";
import { reduceMotionNow } from "@/lib/use-reduce-motion";
import { ChevronIcon } from "@/components/icons";
import { menuAccessibilityActions, menuActionByName, type MenuAction } from "@/lib/native-menus";

// Plusieurs photos d'une publication (lot « vie sociale », migration 0047) :
// une liste horizontale, page par page, des points et un compteur « 2/5 ».
// Sur le site, « Photo précédente » et « Photo suivante » en boutons (pas de
// glissement à la souris). Sans glisser non plus avec VoiceOver : sur
// l'iPhone, le carrousel est « réglable » (balayer vers le haut ou le bas
// change de photo), et chaque photo a son libellé « Photo 2 sur 5 ». Sur le
// site, un simple groupe qui laisse les deux boutons aux lecteurs d'écran
// (lib/carousel.ts, carouselFrameAccessibility). Le toucher passe à
// `onPress` (double toucher : « j'aime », comme pour une seule photo).
// Logique de position : lib/carousel.ts.

// Analyse VoiceOver du 16 décembre 2026 (R4) : une publication d'une seule photo porte les actions de « ••• » sur sa
// photo ; celle de plusieurs photos ne les avait pas. `menuActions` (les mêmes) s'ajoutent, pour VoiceOver, après
// « photo suivante / précédente » ; pour le doigt, « ••• » reste au-dessus (un appui long dans une liste qui glisse
// de côté est à essayer sur l'iPhone avant d'être ajouté).
export function PostCarousel({
  photos,
  label,
  recyclingKey,
  onPress,
  menuActions = [],
  tryon = false,
}: {
  photos: PostPhoto[];
  label: string;
  recyclingKey: string;
  onPress: (event?: GestureResponderEvent) => void;
  menuActions?: readonly MenuAction[];
  /** Des essais publiés (quatre ou cinq) : leur cadre, sans la bande du serveur (components/tryon-photo.tsx). */
  tryon?: boolean;
}) {
  const [width, setWidth] = useState(0);
  const [index, setIndex] = useState(0);
  const listRef = useRef<FlatList<PostPhoto>>(null);
  const count = photos.length;
  const current = clampIndex(index, count);

  function goTo(next: number) {
    const target = clampIndex(next, count);
    setIndex(target);
    // « Réduire les animations » (le réglage commun, lu à cet instant) : la photo change d'un coup.
    if (width > 0) listRef.current?.scrollToOffset({ offset: target * width, animated: !reduceMotionNow() });
  }

  function onScroll(event: NativeSyntheticEvent<NativeScrollEvent>) {
    const next = indexFromOffset(event.nativeEvent.contentOffset.x, width, count);
    if (next !== current) setIndex(next);
  }

  return (
    <View
      style={tryon ? [styles.frame, styles.tryonFrame] : styles.frame}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      {...carouselFrameAccessibility(Platform.OS === "web", label, t.carousel.position(current + 1, count))}
      accessibilityValue={{ text: t.carousel.position(current + 1, count) }}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }, { name: "activate" }, ...menuAccessibilityActions(menuActions)]}
      onAccessibilityAction={(event) => {
        const name = event.nativeEvent.actionName;
        if (name === "increment") goTo(stepIndex(current, 1, count));
        else if (name === "decrement") goTo(stepIndex(current, -1, count));
        else if (name === "activate") onPress();
        else menuActionByName(menuActions, name)?.onPress?.();
      }}
      testID="carrousel-photos"
    >
      {width > 0 ? (
        <FlatList
          ref={listRef}
          data={photos}
          horizontal
          // Retours du build 4 : le toucher de l'heure remonte le fil, jamais ce carrousel (une seule liste candidate par écran sur iPhone).
          scrollsToTop={false}
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          keyExtractor={(photo, position) => `${position}-${photoKey(photo.url)}`}
          // Fluidité (30 décembre 2026) : dès qu'une publication entrait dans le Fil, toutes ses photos se chargeaient en grand,
          // pendant le défilement. La première d'abord, puis sa voisine ; les autres à mesure qu'on les fait passer.
          initialNumToRender={1}
          maxToRenderPerBatch={1}
          windowSize={3}
          getItemLayout={(_, position) => ({ length: width, offset: width * position, index: position })}
          onScroll={onScroll}
          scrollEventThrottle={32}
          renderItem={({ item, index: position }) => (
            <Pressable onPress={onPress} style={{ width }} accessible={false}>
              {tryon ? (
                <PostedPhoto photo={item} recyclingKey={`${recyclingKey}-${position}`} />
              ) : (
                <SpotImage
                  hdUri={item.url}
                  fallbackUri={item.thumbUrl}
                  style={styles.media}
                  fit="cover"
                  recyclingKey={`${recyclingKey}-${position}`}
                  accessibilityLabel={t.carousel.position(position + 1, count)}
                />
              )}
            </Pressable>
          )}
          showsVerticalScrollIndicator={false}
        />
      ) : null}
      <View style={styles.counter} pointerEvents="none">
        <Text style={styles.counterText}>{counterText(current, count)}</Text>
      </View>
      <View style={styles.dots} pointerEvents="none">
        {photos.map((photo, position) => (
          <View key={`${position}-${photoKey(photo.url)}`} style={[styles.dot, position === current ? styles.dotActive : null]} />
        ))}
      </View>
      {/* Site : des boutons, la souris ne fait pas glisser une liste. */}
      {Platform.OS === "web" && current > 0 ? (
        <Pressable onPress={() => goTo(current - 1)} style={({ pressed }) => [styles.arrow, styles.arrowLeft, pressed ? pressedStyle : null]} accessibilityRole="button" accessibilityLabel={t.carousel.previous}>
          <ChevronIcon size={22} direction="left" tint={color.surImage} strokeWidth={2} />
        </Pressable>
      ) : null}
      {Platform.OS === "web" && current < count - 1 ? (
        <Pressable onPress={() => goTo(current + 1)} style={({ pressed }) => [styles.arrow, styles.arrowRight, pressed ? pressedStyle : null]} accessibilityRole="button" accessibilityLabel={t.carousel.next}>
          <ChevronIcon size={22} direction="right" tint={color.surImage} strokeWidth={2} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = themedStyles(() => ({
  frame: { width: "100%", aspectRatio: 1, backgroundColor: color.plinthe, borderRadius: radius.photo, borderCurve: "continuous", overflow: "hidden" },
  media: { width: "100%", aspectRatio: 1 },
  tryonFrame: { aspectRatio: TRYON_PHOTO_RATIO },
  counter: { position: "absolute", top: space.sm, right: space.sm, backgroundColor: color.voileImage, borderRadius: radius.full, paddingHorizontal: 9, paddingVertical: 3 },
  // Charte (R21) : le jeton des petits libellés de 12 pt (croquis validés), plus une taille écrite à la main.
  counterText: { fontSize: font.label, fontWeight: "600", color: color.surImage },
  dots: { position: "absolute", bottom: space.sm, left: 0, right: 0, flexDirection: "row", justifyContent: "center", gap: 5 },
  dot: { width: 6, height: 6, borderRadius: radius.full, backgroundColor: color.surImage, opacity: 0.5 },
  dotActive: { opacity: 1 },
  // Charte (R31, R23) : le chevron de la famille d'icônes (plus les signes « ‹ » « › » écrits en texte) ; touché, il pâlit.
  arrow: {
    position: "absolute",
    top: "50%",
    marginTop: -22,
    width: 44,
    height: 44,
    borderRadius: radius.full,
    backgroundColor: color.voileImage,
    alignItems: "center",
    justifyContent: "center",
  },
  arrowLeft: { left: space.sm },
  arrowRight: { right: space.sm },
}));
