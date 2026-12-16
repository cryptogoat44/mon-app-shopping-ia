import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Animated, PanResponder, Platform, type StyleProp, type ViewStyle } from "react-native";
import * as Haptics from "expo-haptics";
import { color, space } from "@/theme/tokens";
import { duration, easing, spring } from "@/theme/motion";
import { reduceMotionNow } from "@/lib/use-reduce-motion";
import { SWIPE_REPLY, replySwipeOffset, replySwipeReached, startsReplySwipe } from "@/lib/swipe-reply";
import { ReplyIcon } from "@/components/message-icons";
import { themedStyles } from "@/theme/themed-styles";

// Croquis 43 « Messages plus simples » (validé par le fondateur le 16 décembre 2026 ; analyse « expérience », point
// 22 ; la note du croquis : « Glisser un message vers la droite = y répondre (petit retour haptique), comme
// Instagram ») : la bulle d'un message suit le doigt vers la droite ; la flèche « Répondre » paraît à sa gauche à mesure
// qu'elle avance ; au seuil, le petit retour haptique (le même toucher léger que la barre du bas, R17) ; lâchée
// au-delà, la bulle revient à sa place et la réponse s'ouvre au-dessus du champ (`onReply`). La logique pure du geste
// est dans lib/swipe-reply.ts.
// - Seulement Animated et PanResponder de React Native (ni reanimated, ni gesture-handler), comme la feuille partagée.
// - Le geste ne prend le doigt que franchement vers la droite : défiler la conversation, l'appui long (menu en verre)
//   et les deux appuis (le cœur) ne changent pas. Une fois pris, il le garde jusqu'au bout ; `onSwiping` dit à l'écran
//   de suspendre le défilement pendant ce temps.
// - Le geste de retour de l'iPhone part du BORD gauche seulement (lib/back-gesture.ts) : il ne prend pas celui-ci.
// - « Réduire les animations » (R13) : la bulle suit le doigt (c'est la main qui la bouge, comme la feuille partagée
//   qu'on tire vers le bas), mais elle revient à sa place par un mouvement court et sans rebond, jamais un ressort.
// - VoiceOver ne glisse pas : « Répondre » reste une action de la bulle (accessibilityActions, écran de la
//   conversation) ; la flèche est cachée à VoiceOver.
// - L'écran seul décide où le geste existe (pas sur le site, qui garde son « ••• ») : sans `onReply`, rien ne bouge.

const useNativeDriver = Platform.OS !== "web";
/** La flèche « Répondre » (la taille des icônes de rangée, R31) et sa place, juste à gauche de la bulle. */
const ARROW_SIZE = 24;
const ARROW_BOX = ARROW_SIZE + space.sm;

export function SwipeToReply({
  onReply,
  onSwiping,
  style,
  children,
}: {
  /** Lâchée au-delà du seuil : répondre à ce message. Absent : le message ne glisse pas. */
  onReply?: () => void;
  /** Le geste commence (true) ou finit (false) : l'écran suspend le défilement de la conversation pendant ce temps. */
  onSwiping?: (active: boolean) => void;
  /** La place de la bulle (sa largeur la plus grande) ; le geste la déplace tout entière, pastille comprise. */
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const [offset] = useState(() => new Animated.Value(0));
  // La flèche paraît à mesure que la bulle approche du seuil.
  const arrowOpacity = useMemo(() => offset.interpolate({ inputRange: [0, SWIPE_REPLY.threshold], outputRange: [0, 1], extrapolate: "clamp" }), [offset]);
  const reached = useRef(false);
  // Un glissé en cours (l'écran a suspendu le défilement de la conversation).
  const active = useRef(false);
  // Le geste est créé une fois ; il lit les valeurs à jour ici.
  const latest = useRef({ onReply, onSwiping });
  useLayoutEffect(() => {
    latest.current = { onReply, onSwiping };
  });
  // La bulle quitte l'écran pendant le glissé (un message supprimé à la relecture) : le défilement est rendu.
  useEffect(
    () => () => {
      if (active.current) latest.current.onSwiping?.(false);
    },
    []
  );

  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_event, gesture) => latest.current.onReply !== undefined && startsReplySwipe(gesture.dx, gesture.dy),
        onPanResponderGrant: () => {
          offset.stopAnimation();
          reached.current = false;
          active.current = true;
          latest.current.onSwiping?.(true);
        },
        onPanResponderMove: (_event, gesture) => {
          const x = replySwipeOffset(gesture.dx);
          offset.setValue(x);
          const now = replySwipeReached(x);
          // Une fois, au moment où le seuil est franchi (pas à chaque point au-delà).
          if (now && !reached.current) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
          reached.current = now;
        },
        onPanResponderRelease: () => settle(true),
        // Une fois pris, le geste garde le doigt (la conversation ne défile pas en même temps).
        onPanResponderTerminationRequest: () => false,
        // Le doigt repris quand même (le système, un appel) : la bulle revient, sans répondre.
        onPanResponderTerminate: () => settle(false),
      }),
    // Créé une fois : tout ce qui change est lu dans `latest` et les références.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  /** La bulle revient à sa place ; lâchée au-delà du seuil, la réponse s'ouvre. */
  function settle(released: boolean) {
    const reply = released && reached.current;
    reached.current = false;
    active.current = false;
    latest.current.onSwiping?.(false);
    const back = reduceMotionNow()
      ? Animated.timing(offset, { toValue: 0, duration: duration.quick, easing: easing.standard, useNativeDriver })
      : Animated.spring(offset, { toValue: 0, ...spring.settle, useNativeDriver });
    back.start();
    if (reply) latest.current.onReply?.();
  }

  return (
    <Animated.View style={[style, { transform: [{ translateX: offset }] }]} {...pan.panHandlers}>
      {onReply ? (
        <Animated.View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.arrow, { opacity: arrowOpacity }]}>
          <ReplyIcon size={ARROW_SIZE} tint={color.acier} />
        </Animated.View>
      ) : null}
      {children}
    </Animated.View>
  );
}

const styles = themedStyles(() => ({
  // À gauche de la bulle, centrée sur sa hauteur : elle avance avec elle et paraît dans la place qu'elle laisse.
  arrow: { position: "absolute", top: 0, bottom: 0, left: -ARROW_BOX, width: ARROW_SIZE, alignItems: "center", justifyContent: "center" },
}));
