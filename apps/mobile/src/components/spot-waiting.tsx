import { useEffect, useRef, useState, type RefObject } from "react";
import { AccessibilityInfo, Animated, Easing, Platform, StyleSheet, View, findNodeHandle, type Text } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { CropRect } from "@monapp/shared-types";
import { color } from "@/theme/tokens";
import { t } from "@/i18n";
import type { ImageSize } from "@/lib/spot-draft";
import type { FramePreview } from "@/lib/video-timeline";
import type { YourPieceImage } from "@/lib/your-piece";
import { useReduceMotion } from "@/lib/use-hero-reveal";
import { entryOverlayShown, fadeMs, FADE_IN_MS, OVERLAY_FADE_MS, OVERLAY_GUARD_MS, OVERLAY_START_MS, waitingThumbnail } from "@/lib/waiting-timeline";
import { ResultsSkeleton } from "@/components/results-skeleton";
import { themedStyles } from "@/theme/themed-styles";

/** Image connue pendant l'attente : la vidéo (son aperçu), puis la zone
 * analysée dès qu'elle est connue (taille et cadre). Elle ne sert plus qu'à la
 * vignette nette « Votre pièce » (build 7) : jamais agrandie. */
export interface WaitingImage {
  source: FramePreview;
  size?: ImageSize | null;
  crop?: CropRect | null;
}

/** Ce que l'attente montrait au moment d'ouvrir les résultats : l'écran Résultat le reprend tel quel dans son calque
 * d'entrée, pour un fondu enchaîné sans saut. En mémoire seulement, lu une fois. */
export interface WaitingLook {
  sentence: string;
  query: string;
  note: string;
  thumbnail: YourPieceImage | "pending";
}
let lastLook: WaitingLook | null = null;

/** Le calque d'entrée des résultats le lit à son ouverture ; il est oublié quand le calque s'est retiré. */
export function currentWaitingLook(): WaitingLook | null {
  return lastLook;
}

function useSlow(afterMs: number): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), afterMs);
    return () => clearTimeout(timer);
  }, [afterMs]);
  return slow;
}

/** VoiceOver : le bouton touché a disparu ; le focus va sur la phrase d'attente (sans cela, il se perdrait). */
function useFocusOnSentence(sentence: RefObject<Text | null>) {
  useEffect(() => {
    if (Platform.OS !== "ios") return;
    const timer = setTimeout(() => {
      const tag = sentence.current ? findNodeHandle(sentence.current) : null;
      if (tag) AccessibilityInfo.setAccessibilityFocus(tag);
    }, 250);
    return () => clearTimeout(timer);
  }, []);
}

/** Attente d'une recherche (build 7, croquis 3) : la page de résultats paraît aussitôt, en squelette, sur la
 * porcelaine du thème du membre, puis les résultats prennent sa place (calque d'entrée de spot/result.tsx).
 * Plus de zone agrandie, plus de ligne qui balaie, plus de barre d'état forcée en clair. Le fondu d'apparition
 * (180 ms) est porté ici. Props inchangées pour les deux écrans qui l'affichent (spot/lancer.tsx,
 * spot/analysis.tsx) : `image` ne sert plus qu'à la vignette ; `onClose` est accepté et ignoré (« Annuler »
 * suffit, en haut à gauche, à la place de « Fermer »). `query` : seulement pendant l'analyse d'une vidéo par
 * l'IA ; jamais pendant l'identification, où les mots ne partent plus (petit lot). */
export function SpotWaitingScreen({
  image,
  title,
  query = "",
  usual,
  slowAfterMs,
  onCancel,
}: {
  image: WaitingImage | null;
  title: string;
  query?: string;
  /** Durée habituelle, dite à la personne. */
  usual: string;
  slowAfterMs: number;
  onCancel: () => void;
  /** Accepté pour les appels d'avant ; plus de « Fermer » pendant l'attente. */
  onClose?: () => void;
}) {
  const slow = useSlow(slowAfterMs);
  const reduceMotion = useReduceMotion();
  const opacity = useRef(new Animated.Value(0)).current;
  const sentence = useRef<Text | null>(null);
  const thumbnail = waitingThumbnail(image);
  const note = slow ? t.analysis.slow : usual;
  useFocusOnSentence(sentence);

  useEffect(() => {
    const fade = Animated.timing(opacity, { toValue: 1, duration: fadeMs(FADE_IN_MS, reduceMotion), easing: Easing.out(Easing.quad), useNativeDriver: true });
    fade.start();
    return () => fade.stop();
  }, []);

  // « C'est plus long que d'habitude… » : annoncé une fois par VoiceOver (iOS ignore les zones annoncées).
  useEffect(() => {
    if (slow && Platform.OS === "ios") AccessibilityInfo.announceForAccessibilityWithOptions(t.analysis.slow, { queue: true });
  }, [slow]);

  // Ce que montre l'attente, pour le calque d'entrée des résultats.
  useEffect(() => {
    lastLook = { sentence: title, query: query.trim(), note, thumbnail };
  });

  return (
    <Animated.View style={[styles.screen, { opacity }]}>
      <SafeAreaView style={styles.fill}>
        <ResultsSkeleton sentence={title} query={query} note={note} thumbnail={thumbnail} onCancel={onCancel} sentenceRef={sentence} />
      </SafeAreaView>
    </Animated.View>
  );
}

/** Le calque d'entrée de l'écran Résultat quand il s'ouvre depuis l'attente : le même squelette, posé par-dessus
 * toute la page (barre du bas comprise), fixe, qui s'efface une image plus tard (240 ms). Il absorbe les touchers
 * (un « Annuler » touché à cet instant ne devient pas un « Fermer ») et reste caché à VoiceOver. Il se retire
 * TOUJOURS : à la fin du fondu, ou au délai de garde, quoi que montre la page dessous. */
export function WaitingEntryOverlay({ look }: { look: WaitingLook }) {
  const opacity = useRef(new Animated.Value(1)).current;
  const reduceMotion = useRef(false);
  const [fadeEnded, setFadeEnded] = useState(false);
  const [guardPassed, setGuardPassed] = useState(false);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => (reduceMotion.current = value))
      .catch(() => {});
    const start = setTimeout(() => {
      Animated.timing(opacity, { toValue: 0, duration: fadeMs(OVERLAY_FADE_MS, reduceMotion.current), easing: Easing.out(Easing.quad), useNativeDriver: true }).start(() => {
        if (alive) setFadeEnded(true);
      });
    }, OVERLAY_START_MS);
    const guard = setTimeout(() => alive && setGuardPassed(true), OVERLAY_GUARD_MS);
    return () => {
      alive = false;
      clearTimeout(start);
      clearTimeout(guard);
      opacity.stopAnimation();
    };
  }, []);
  const shown = entryOverlayShown({ fromWaiting: true, fadeEnded, guardPassed });
  useEffect(() => {
    if (!shown) lastLook = null;
  }, [shown]);
  if (!shown) return null;
  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, styles.screen, { opacity }]}
      onStartShouldSetResponder={() => true}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID="attente-calque"
    >
      <SafeAreaView style={styles.fill}>
        <View style={styles.fill} pointerEvents="none">
          <ResultsSkeleton sentence={look.sentence} query={look.query} note={look.note} thumbnail={look.thumbnail} onCancel={noop} breathing={false} />
        </View>
      </SafeAreaView>
    </Animated.View>
  );
}

const noop = () => {};

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  fill: { flex: 1 },
}));
