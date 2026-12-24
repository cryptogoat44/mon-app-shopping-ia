import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AppState, Animated, PanResponder, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import { color, font, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { duration, easing, REDUCED_FADE_MS } from "@/theme/motion";
import { withPressed } from "@/theme/pressed";
import { themedStyles } from "@/theme/themed-styles";
import { getActiveLocale, t } from "@/i18n";
import { setLastSpotResult } from "@/api/spotSession";
import { announce } from "@/lib/accessibility";
import { useAuth } from "@/lib/auth-context";
import {
  backgroundSnapshot,
  dismissReady,
  forgetBackgroundSearches,
  markSearchOpened,
  onBackgroundArrival,
  READY_BANNER_MS,
  readyTexts,
  subscribeBackground,
  type ReadySearch,
} from "@/lib/background-search";
import { listenToSearchReady, notifySearchReady } from "@/lib/search-ready-notification";
import { notifyAppForeground } from "@/lib/spot-recovery";
import { useForegroundReturn } from "@/lib/use-foreground-return";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { useScreenReader } from "@/lib/use-screen-reader";
import { FadeInImage } from "@/components/fade-in-image";
import { Rise } from "@/components/rise";
import { ACCESSIBILITY_TEXT_SCALE_FROM, oneLineWidth, wordSafeMaxScale } from "@/lib/text-fit";

// Croquis 45 « Ne plus attendre sans rien faire » (validé par le fondateur le 16 décembre 2026 : « Pendant la recherche
// on peut partir ; une bannière (et un petit retour haptique) prévient quand c'est prêt, n'importe où dans l'app ») :
// posée une fois au-dessus de toute l'app connectée (app/(app)/_layout.tsx), sous l'en-tête des écrans, comme le croquis.
// - « Votre pièce est trouvée » · « 37 propositions · dès 298 € » · « Voir » (la vignette de la première proposition) ;
//   rien trouvé, échec ou issue encore inconnue : la même bannière, avec ses mots (lib/background-search.ts) ;
// - toucher la bannière (ou « Voir ») ouvre le résultat ; la glisser vers le haut la range ; seule, elle s'en va au bout
//   de 6 s (sauf avec VoiceOver, qui l'annonce et la garde jusqu'à un geste ; « Masquer » est une action) ;
// - à l'arrivée : le petit retour haptique de la barre du bas (R17), l'annonce de VoiceOver ; l'app en arrière-plan, la
//   notification locale, seulement si iOS la permet déjà (lib/search-ready-notification.ts) ;
// - une carte pleine (surface, filet, ombre douce), jamais du verre (R15 : le verre reste à la barre et aux messages) ;
//   « Réduire les animations » : elle paraît et s'en va en fondu, sans glisser.
// Elle garde aussi la recherche confiée vivante : au retour dans l'app, la requête en cours relit son issue (le rôle de
// l'écran d'attente, lib/spot-recovery.ts) ; un autre compte, ou la déconnexion, oublie tout.

const useNativeDriver = Platform.OS !== "web";
/** Le geste vers le haut qui range la bannière (points). */
const SWIPE_AWAY = 24;
/** La bannière part d'un peu plus haut que sa place (points), comme une bannière d'iOS. */
const ENTRY_RISE = 16;
/** Le côté de la vignette (points). */
const THUMB = 40;

export function SearchReadyBanner() {
  const background = useSyncExternalStore(subscribeBackground, backgroundSnapshot, backgroundSnapshot);
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const router = useRouter();

  // Un autre compte, ou la déconnexion : rien de ce qui appartenait au précédent.
  const owner = useRef(userId);
  useEffect(() => {
    if (owner.current !== userId) forgetBackgroundSearches();
    owner.current = userId;
  }, [userId]);

  // Retour dans l'app pendant qu'une recherche confiée tourne : sa requête relit l'issue (gratuit), comme l'aurait fait
  // l'écran d'attente.
  const running = background.running;
  useForegroundReturn(() => {
    if (running > 0) notifyAppForeground();
  });

  // L'arrivée : un petit retour haptique, VoiceOver, et la notification locale si l'app n'est plus à l'écran.
  useEffect(
    () =>
      onBackgroundArrival((ready) => {
        const texts = readyTexts(ready, getActiveLocale());
        if (AppState.currentState !== "active") {
          void notifySearchReady({ title: texts.title, body: texts.detail, searchId: ready.searchId });
          return;
        }
        if (Platform.OS !== "web") Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        announce([texts.title, texts.detail].filter(Boolean).join(". "));
      }),
    []
  );

  /** Ouvre le résultat d'une recherche confiée (la bannière, ou sa notification touchée) ; issue encore inconnue :
   * l'accueil de Spotter, où sa case paraîtra. Toujours la dernière version (le routeur du moment). */
  function open(ready: ReadySearch | null, searchId: string | null) {
    if (searchId) markSearchOpened(searchId);
    if (ready) dismissReady(ready.id);
    if (ready?.kind === "running") {
      router.navigate("/");
      return;
    }
    // La copie du lancement : la page s'affiche sans relire (comme depuis l'attente) ; sinon, elle relit la recherche.
    if (ready?.result) setLastSpotResult(ready.result);
    router.push({ pathname: "/spot/result", params: searchId ? { searchId } : {} });
  }
  const openRef = useRef(open);
  useEffect(() => {
    openRef.current = open;
  });

  // La notification locale touchée : le même résultat.
  useEffect(() => {
    let stop: () => void = () => {};
    let cancelled = false;
    listenToSearchReady((searchId) => {
      const ready = backgroundSnapshot().ready;
      openRef.current(ready?.searchId === searchId ? ready : null, searchId);
    })
      .then((unsubscribe) => {
        if (cancelled) unsubscribe();
        else stop = unsubscribe;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      stop();
    };
  }, []);

  const ready = background.ready;
  return ready ? <Banner key={ready.id} ready={ready} onOpen={() => open(ready, ready.searchId)} /> : null;
}

/** Recette du lot 8 au simulateur (point 73) : la largeur des textes de la bannière, calculée : la carte (12 points des
 * bords, 480 au plus), ses marges (12), la vignette et son écart (40 + 12), l'écart et « Voir » à la taille du texte. */
export function readyBannerTextWidth(windowWidth: number, fontScale: number, thumb: boolean, view: string): number {
  const card = Math.min(windowWidth - 2 * (space.sm + space.xs), size.contentMaxWidth);
  return card - 2 * 12 - (thumb ? 40 + 12 : 0) - 12 - oneLineWidth(view, font.secondary, fontScale);
}

function Banner({ ready, onOpen }: { ready: ReadySearch; onOpen: () => void }) {
  const insets = useSafeAreaInsets();
  const reduceMotion = useReduceMotion();
  const screenReader = useScreenReader();
  const texts = readyTexts(ready, getActiveLocale());
  // Point 73 : « 12 propositions · dès 49 € » n'est jamais coupé. Jusqu'à la plus grande taille ordinaire, ses deux
  // lignes suffisent (rien ne change) ; aux tailles d'accessibilité, il prend les lignes qu'il lui faut. Point 75 : les
  // textes ne grandissent que tant que chacun de leurs mots tient sur leur largeur (jamais « propo / sitions »).
  const { width: windowWidth, fontScale } = useWindowDimensions();
  const textWidth = readyBannerTextWidth(windowWidth, fontScale, Boolean(ready.imageUrl), t.searchReady.view);
  const detailLines = fontScale >= ACCESSIBILITY_TEXT_SCALE_FROM ? undefined : 2;
  const [shown] = useState(() => new Animated.Value(0));
  const [drag] = useState(() => new Animated.Value(0));
  const leaving = useRef(false);

  useEffect(() => {
    const appear = Animated.timing(shown, { toValue: 1, duration: reduceMotion ? REDUCED_FADE_MS : duration.standard, easing: easing.standard, useNativeDriver });
    appear.start();
    return () => appear.stop();
  }, []);

  /** S'en va en fondu, puis laisse sa place (seulement cette issue). */
  function leave() {
    if (leaving.current) return;
    leaving.current = true;
    Animated.timing(shown, { toValue: 0, duration: REDUCED_FADE_MS, easing: easing.standard, useNativeDriver }).start(() => dismissReady(ready.id));
  }
  const leaveRef = useRef(leave);
  useEffect(() => {
    leaveRef.current = leave;
  });

  // Seule, elle s'en va au bout de 6 s passées À L'ÉCRAN (arrivée app en arrière-plan : le compte part au retour) ; avec
  // VoiceOver, elle attend un geste (un temps trop court pour l'écouter et agir).
  const [onScreen, setOnScreen] = useState(AppState.currentState === "active");
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => setOnScreen(next === "active"));
    return () => subscription.remove();
  }, []);
  useEffect(() => {
    if (screenReader || !onScreen) return;
    const timer = setTimeout(() => leaveRef.current(), READY_BANNER_MS);
    return () => clearTimeout(timer);
  }, [screenReader, onScreen]);

  // Glisser vers le haut la range ; un geste trop court la remet en place.
  const [pan] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponder: (_event, gesture) => gesture.dy < -6 && Math.abs(gesture.dy) > Math.abs(gesture.dx),
      onPanResponderMove: (_event, gesture) => drag.setValue(Math.min(0, gesture.dy)),
      onPanResponderRelease: (_event, gesture) => {
        if (gesture.dy < -SWIPE_AWAY) leaveRef.current();
        else Animated.timing(drag, { toValue: 0, duration: duration.quick, easing: easing.standard, useNativeDriver }).start();
      },
      onPanResponderTerminate: () => {
        Animated.timing(drag, { toValue: 0, duration: duration.quick, easing: easing.standard, useNativeDriver }).start();
      },
    })
  );

  const rise = reduceMotion ? 0 : shown.interpolate({ inputRange: [0, 1], outputRange: [-ENTRY_RISE, 0] });
  const label = [texts.title, texts.detail].filter(Boolean).join(", ");
  return (
    <View pointerEvents="box-none" style={[styles.layer, { top: insets.top + size.touchTarget }]}>
      <Animated.View style={[styles.place, { opacity: shown, transform: [{ translateY: rise }, { translateY: drag }] }]} {...pan.panHandlers}>
        <Pressable
          onPress={onOpen}
          style={withPressed(styles.card)}
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityHint={ready.kind === "running" ? t.searchReady.spotterHint : t.searchReady.viewHint}
          accessibilityLiveRegion="polite"
          accessibilityActions={[{ name: "escape", label: t.searchReady.dismiss }]}
          onAccessibilityEscape={() => leaveRef.current()}
          onAccessibilityAction={(event) => event.nativeEvent.actionName === "escape" && leaveRef.current()}
          testID="recherche-prete"
        >
          {/* Version 9 : la pièce sort de l'eau, elle monte dans son cadre une fois la bannière posée. */}
          {ready.imageUrl ? (
            <View style={styles.thumb}>
              <Rise delay={duration.standard} shift={THUMB}>
                <FadeInImage source={{ uri: ready.imageUrl }} corner="none" style={styles.photo} />
              </Rise>
            </View>
          ) : null}
          <View style={styles.texts}>
            <Text style={styles.title} numberOfLines={2} maxFontSizeMultiplier={wordSafeMaxScale(texts.title, font.secondary, textWidth)}>
              {texts.title}
            </Text>
            {texts.detail ? (
              <Text style={styles.detail} numberOfLines={detailLines} maxFontSizeMultiplier={wordSafeMaxScale(texts.detail, font.caption, textWidth)}>
                {texts.detail}
              </Text>
            ) : null}
          </View>
          <Text style={styles.view}>{t.searchReady.view}</Text>
        </Pressable>
      </Animated.View>
    </View>
  );
}

const styles = themedStyles(() => ({
  // Au-dessus de tout l'écran, sans prendre les touchers à côté de la carte ; à 12 pt des bords (croquis 45), la largeur
  // du contenu au plus (site).
  layer: { position: "absolute", left: 0, right: 0, alignItems: "center", paddingHorizontal: space.sm + space.xs },
  place: { width: "100%", maxWidth: size.contentMaxWidth },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 64,
    paddingHorizontal: 12,
    paddingVertical: space.sm,
    borderRadius: radius.photo,
    borderCurve: "continuous",
    backgroundColor: color.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.filet,
    shadowColor: color.ombre,
    shadowOpacity: 0.18,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  thumb: { width: THUMB, height: THUMB, borderRadius: radius.thumb, borderCurve: "continuous", overflow: "hidden", backgroundColor: color.plinthe },
  photo: { width: THUMB, height: THUMB },
  texts: { flex: 1, minWidth: 0 },
  title: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
  detail: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  view: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre, flexShrink: 0 },
}));
