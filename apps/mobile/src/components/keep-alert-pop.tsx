import { useEffect, useRef, useState } from "react";
import { Animated, PanResponder, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { AlertLineChoice } from "@/lib/keep-alert";
import { KEEP_ALERT_REST_MS, KEEP_ALERT_SAVED_MS } from "@/lib/keep-alert-pop";
import { ACCESSIBILITY_TEXT_SCALE_FROM } from "@/lib/text-fit";
import { useToastKeepClear } from "@/lib/toast-context";
import { reduceMotionNow } from "@/lib/use-reduce-motion";
import { useScreenReader } from "@/lib/use-screen-reader";
import { t } from "@/i18n";
import { AlertSwitches } from "@/components/alert-switches";
import { CloseIcon } from "@/components/icons";
import { SpotImage } from "@/components/spot-image";
import { duration, easing, spring } from "@/theme/motion";
import { withPressed } from "@/theme/pressed";
import { color, font, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// La carte qui paraît juste après « Garder », là où on est dans la page (retour du fondateur sur le build 16, 1er janvier 2027 :
// « on doit descendre pour voir l'alerte, ce serait bien qu'elle pope directement là où on est, sinon l'utilisateur ne va pas
// la voir, et en plus de ça on ne peut mettre « retour en stock » »). Elle se pose au-dessus de la barre du bas, sur la page
// (jamais un voile : on continue de défiler derrière), et dit les deux alertes de la pièce : « Baisse de prix », que « Garder »
// vient d'allumer, et « Retour en stock ».
// Sa règle reste celle du 28 décembre 2026 (« je veux pas que ce soit une contrainte, il doit pouvoir l'ignorer ») : elle s'en
// va toute seule, d'une croix, ou glissée vers le bas ; rien n'est demandé. Un doigt dessus la retient ; la réglette ouverte
// aussi ; avec VoiceOver, elle attend la croix.

const useNativeDriver = Platform.OS !== "web";
/** D'où elle monte, et jusqu'où elle redescend (points). */
const TRAVEL = 28;
/** Le glissé vers le bas : à partir d'où il compte, et d'où il la renvoie. */
const SWIPE_START = 6;
const SWIPE_DISMISS = 48;
const SWIPE_VELOCITY = 0.6;

export interface KeepAlertPopPiece {
  name: string;
  imageUrl: string;
  imageHdUrl?: string | null;
  price: number | null;
  currency: string | null;
}

export function KeepAlertPop({ piece, below, priceOn, restockOn, bottom, onChoose, onClose }: { piece: KeepAlertPopPiece; below: number | null; priceOn: boolean; restockOn: boolean; bottom: number; onChoose: (choice: AlertLineChoice) => Promise<string | null>; onClose: () => void }) {
  const { height: windowHeight, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const screenReader = useScreenReader();
  const keepToastClear = useToastKeepClear();
  const [shown] = useState(() => new Animated.Value(reduceMotionNow() ? 1 : 0));
  const [drag] = useState(() => new Animated.Value(0));
  const [held, setHeld] = useState(false);
  const [ruler, setRuler] = useState(false);
  /** Un choix vient d'être enregistré : le temps de le lire, puis elle s'en va. */
  const [saved, setSaved] = useState(0);
  const leaving = useRef(false);

  useEffect(() => {
    if (reduceMotionNow()) return;
    Animated.spring(shown, { toValue: 1, ...spring.sheet, useNativeDriver }).start();
  }, [shown]);

  function leave() {
    if (leaving.current) return;
    leaving.current = true;
    Animated.timing(shown, { toValue: 0, duration: duration.quick, easing: easing.standard, useNativeDriver }).start(() => onClose());
  }
  const leaveRef = useRef(leave);
  useEffect(() => {
    leaveRef.current = leave;
  });

  useEffect(() => {
    if (held || ruler || screenReader) return;
    const timer = setTimeout(() => leaveRef.current(), saved > 0 ? KEEP_ALERT_SAVED_MS : KEEP_ALERT_REST_MS);
    return () => clearTimeout(timer);
  }, [held, ruler, screenReader, saved]);

  const [swipe] = useState(() => {
    const settle = () => Animated.timing(drag, { toValue: 0, duration: duration.quick, easing: easing.standard, useNativeDriver }).start();
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_event, gesture) => gesture.dy > SWIPE_START && Math.abs(gesture.dy) > Math.abs(gesture.dx),
      onPanResponderMove: (_event, gesture) => drag.setValue(Math.max(0, gesture.dy)),
      onPanResponderRelease: (_event, gesture) => {
        setHeld(false);
        if (gesture.dy > SWIPE_DISMISS || gesture.vy > SWIPE_VELOCITY) leaveRef.current();
        else settle();
      },
      onPanResponderTerminate: () => {
        setHeld(false);
        settle();
      },
    });
  });

  async function choose(choice: AlertLineChoice): Promise<string | null> {
    setHeld(true);
    const failed = await onChoose(choice);
    setHeld(false);
    if (failed === null) setSaved((count) => count + 1);
    return failed;
  }

  return (
    <View style={[styles.place, { bottom }]} pointerEvents="box-none">
      <Animated.View
        ref={keepToastClear}
        {...swipe.panHandlers}
        onTouchStart={() => setHeld(true)}
        onTouchEnd={() => setHeld(false)}
        onTouchCancel={() => setHeld(false)}
        style={[styles.card, { opacity: shown, transform: [{ translateY: Animated.add(drag, shown.interpolate({ inputRange: [0, 1], outputRange: [TRAVEL, 0] })) }] }]}
        testID="alerte-apres-garder"
      >
        <View style={styles.head}>
          <View style={styles.thumb}>
            <SpotImage hdUri={piece.imageHdUrl ?? null} fallbackUri={piece.imageUrl} style={styles.fill} fit="cover" size="small" />
          </View>
          <View style={styles.headText}>
            <Text style={styles.title} maxFontSizeMultiplier={1.6}>
              {t.alertCard.popTitle}
            </Text>
            <Text style={styles.name} numberOfLines={1} maxFontSizeMultiplier={1.6}>
              {piece.name}
            </Text>
          </View>
          <Pressable onPress={leave} style={withPressed(styles.close)} accessibilityRole="button" accessibilityLabel={t.common.close} testID="alerte-apres-garder-fermer">
            <CloseIcon size={16} tint={color.acier} />
          </Pressable>
        </View>
        {/* Très grand texte : la carte s'arrête sous le haut de l'écran, et son contenu défile. */}
        <ScrollView style={[styles.scroll, { maxHeight: Math.max(size.sheetRow, windowHeight - bottom - insets.top - 120) }]} contentContainerStyle={styles.body} bounces={false} scrollEnabled={fontScale >= ACCESSIBILITY_TEXT_SCALE_FROM} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
          <AlertSwitches price={piece.price} currency={piece.currency} below={below} priceOn={priceOn} restockOn={restockOn} onChoose={choose} onRuler={setRuler} />
        </ScrollView>
      </Animated.View>
    </View>
  );
}

const styles = themedStyles(() => ({
  place: { position: "absolute", left: space.page, right: space.page, alignItems: "center", zIndex: 10 },
  // La même carte flottante que le bandeau d'annonces (components/notice-banner.tsx), un peu plus détachée de la page.
  card: {
    width: "100%",
    maxWidth: size.contentMaxWidth,
    backgroundColor: color.surface,
    borderColor: color.filet,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.photo,
    borderCurve: "continuous",
    shadowColor: color.ombre,
    shadowOpacity: 0.18,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 8 },
  },
  head: { flexDirection: "row", alignItems: "center", gap: space.sm, paddingLeft: space.sm, paddingTop: space.sm },
  thumb: { width: 40, aspectRatio: 4 / 5, backgroundColor: color.plinthe, borderRadius: radius.thumb, borderCurve: "continuous", overflow: "hidden" },
  fill: { width: "100%", height: "100%" },
  headText: { flex: 1 },
  title: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
  name: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  close: { width: size.touchTarget, height: size.touchTarget, alignItems: "center", justifyContent: "center" },
  scroll: { flexGrow: 0 },
  body: { paddingHorizontal: space.page, paddingBottom: space.xs },
}));
