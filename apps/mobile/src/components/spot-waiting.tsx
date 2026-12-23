import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { AccessibilityInfo, Animated, Platform, StyleSheet, View, findNodeHandle, type Text } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useIsFocused } from "expo-router";
import type { CropRect } from "@monapp/shared-types";
import { color } from "@/theme/tokens";
import { t } from "@/i18n";
import { getDraft, type ImageSize } from "@/lib/spot-draft";
import { getSpotVideo } from "@/lib/spot-video";
import { seenSource } from "@/lib/your-piece";
import type { FramePreview } from "@/lib/video-timeline";
import { reduceMotionNow, useReduceMotion } from "@/lib/use-reduce-motion";
import { easing } from "@/theme/motion";
import { entryOverlayShown, fadeMs, FADE_IN_MS, OVERLAY_FADE_MS, OVERLAY_GUARD_MS, OVERLAY_START_MS, WORDS_FADE_MS, rememberWaitingLook, takeWaitingLook, waitingThumbnail, type WaitingLook } from "@/lib/waiting-timeline";
import { currentUploadRun, onUploadStepChange, uploadStepSince } from "@/lib/upload-steps";
import { useSeenPair } from "@/components/result-photo";
import { ResultsSkeleton } from "@/components/results-skeleton";
import { themedStyles } from "@/theme/themed-styles";

/** Fondus sur le fil de l'affichage (le site n'en a pas). */
const useNativeDriver = Platform.OS !== "web";

/** Image connue pendant l'attente : la vidéo (son aperçu), puis la zone
 * analysée dès qu'elle est connue (taille et cadre). Elle ne sert plus qu'à la
 * vignette nette « Votre pièce » (build 7) : jamais agrandie. */
export interface WaitingImage {
  source: FramePreview;
  size?: ImageSize | null;
  crop?: CropRect | null;
}

export type { WaitingLook };

/** Le calque d'entrée des résultats le lit à son ouverture, et le consomme (lib/waiting-timeline.ts). */
export function currentWaitingLook(): WaitingLook | null {
  return takeWaitingLook();
}

/** Le compte à rebours de la phrase lente ne tourne que pendant que l'attente est l'écran de devant (`active`). */
function useSlow(afterMs: number, active: boolean): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(() => setSlow(true), afterMs);
    return () => clearTimeout(timer);
  }, [afterMs, active]);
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
  onLeave,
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
  /** Croquis 45 « Ne plus attendre sans rien faire » (validé par le fondateur le 16 décembre 2026) : « Continuer à
   * naviguer ». Montré seulement une fois la photo envoyée (« Photo envoyée ✓ ») : notre serveur a alors tout pour aller
   * au bout, même si l'iPhone suspend l'app ; avant, la quitter pourrait perdre l'envoi. Absent : pas de bouton. */
  onLeave?: () => void;
}) {
  // Les résultats s'ouvrent par-dessus (spot/lancer.tsx reste monté, en « working », dessous) : cachée, l'attente ne
  // compte plus, n'annonce plus, ne respire plus et ne note plus ce qu'elle montre.
  const focused = useIsFocused();
  const slow = useSlow(slowAfterMs, focused);
  const reduceMotion = useReduceMotion();
  const opacity = useRef(new Animated.Value(0)).current;
  const sentence = useRef<Text | null>(null);
  const thumbnail = waitingThumbnail(image);
  // D'où vient l'image vue (« Vidéo, à 0:08 ») : lu une fois, au lancement.
  const [source] = useState(() => seenSource(getDraft()?.video, getSpotVideo() !== null));
  const note = slow ? t.analysis.slow : usual;
  // Build 8 (1 bis) : l'envoi de la photo (lib/upload-steps.ts). Seule l'étape d'un lancement commencé après le premier
  // rendu de cette attente compte (`since`, lu à ce rendu) : dès sa première image, jamais « Photo envoyée » d'une
  // recherche d'avant — ni à l'écran, ni annoncé, ni passé au calque d'entrée ; le vrai « sent » reste à annoncer.
  const [since] = useState(currentUploadRun);
  const readUpload = () => uploadStepSince(since);
  const upload = useSyncExternalStore(onUploadStepChange, readUpload, readUpload);
  useFocusOnSentence(sentence);

  useEffect(() => {
    const fade = Animated.timing(opacity, { toValue: 1, duration: fadeMs(FADE_IN_MS, reduceMotion), easing: easing.standard, useNativeDriver });
    fade.start();
    return () => fade.stop();
  }, []);

  // « C'est plus long que d'habitude… » : annoncé une fois par VoiceOver (iOS ignore les zones annoncées).
  useEffect(() => {
    if (slow && focused && Platform.OS === "ios") AccessibilityInfo.announceForAccessibilityWithOptions(t.analysis.slow, { queue: true });
  }, [slow, focused]);

  // « Photo envoyée » : annoncé une fois par VoiceOver, en file d'attente, sans l'autre phrase.
  const sentAnnounced = useRef(false);
  useEffect(() => {
    if (upload !== "sent" || !focused || sentAnnounced.current) return;
    sentAnnounced.current = true;
    if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibilityWithOptions(t.analysis.uploadSent, { queue: true });
  }, [upload, focused]);

  const leave = onLeave !== undefined && upload === "sent";

  // Ce que montre l'attente, pour le calque d'entrée des résultats (le bouton compris : il s'efface avec lui, sans sauter).
  useEffect(() => {
    rememberWaitingLook({ sentence: title, query: query.trim(), note, thumbnail, source, upload, leave }, focused);
  });

  return (
    <Animated.View style={[styles.screen, { opacity }]}>
      <SafeAreaView style={styles.fill}>
        <ResultsSkeleton sentence={title} query={query} note={note} thumbnail={thumbnail} source={source} onCancel={onCancel} sentenceRef={sentence} breathing={focused} upload={upload} onLeave={leave ? onLeave : undefined} />
      </SafeAreaView>
    </Animated.View>
  );
}

/** Le calque d'entrée de l'écran Résultat quand il s'ouvre depuis l'attente : le même squelette, posé par-dessus
 * toute la page (barre du bas comprise), fixe, qui s'efface en 240 ms. Avec la paire : ses mots partent d'abord (90 ms),
 * puis tout le Résultat paraît d'un coup dessous, sans bouger : en-tête, nom, prix, bouton, lignes, barre ; l'image vue,
 * au même endroit dans les deux, ne change pas, et la photo de la pièce se pose. Il absorbe les touchers
 * (un « Annuler » touché à cet instant ne devient pas un « Fermer ») et reste caché à VoiceOver. Il se retire
 * TOUJOURS : à la fin du fondu, ou au délai de garde, quoi que montre la page dessous ; `onRetired` le dit alors à
 * l'écran Résultat (qui reprend l'animation normale pour en sortir). */
export function WaitingEntryOverlay({ look, onRetired }: { look: WaitingLook; onRetired?: () => void }) {
  const opacity = useRef(new Animated.Value(1)).current;
  const words = useRef(new Animated.Value(1)).current;
  const [fadeEnded, setFadeEnded] = useState(false);
  const [guardPassed, setGuardPassed] = useState(false);
  const paired = useSeenPair(look.thumbnail === "pending" ? null : look.thumbnail) !== null;
  useEffect(() => {
    let alive = true;
    const start = setTimeout(() => {
      // « Réduire les animations » : le réglage commun, lu au moment du fondu (suivi en direct, lib/use-reduce-motion.ts).
      const reduced = reduceMotionNow();
      const page = Animated.timing(opacity, { toValue: 0, duration: fadeMs(OVERLAY_FADE_MS, reduced), easing: easing.standard, useNativeDriver });
      const steps = paired && !reduced ? Animated.sequence([Animated.timing(words, { toValue: 0, duration: WORDS_FADE_MS, easing: easing.standard, useNativeDriver }), page]) : page;
      steps.start(() => {
        if (alive) setFadeEnded(true);
      });
    }, OVERLAY_START_MS);
    const guard = setTimeout(() => alive && setGuardPassed(true), OVERLAY_GUARD_MS);
    return () => {
      alive = false;
      clearTimeout(start);
      clearTimeout(guard);
      opacity.stopAnimation();
      words.stopAnimation();
    };
  }, []);
  const shown = entryOverlayShown({ fromWaiting: true, fadeEnded, guardPassed });
  useEffect(() => {
    if (!shown) onRetired?.();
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
          <ResultsSkeleton sentence={look.sentence} query={look.query} note={look.note} thumbnail={look.thumbnail} source={look.source} onCancel={noop} words={words} breathing={false} upload={look.upload} onLeave={look.leave ? noop : undefined} />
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
