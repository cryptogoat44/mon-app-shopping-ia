import { useEffect, useId, useState } from "react";
import { Animated, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { CloseIcon } from "@/components/icons";
import { BAR_TEXT_MAX_SCALE } from "@/components/screen-header";
import { LiveTray } from "@/components/tryon-mirror-tray";
import { LiveView } from "@/components/tryon-mirror-view";
import { Countdown } from "@/components/tryon-video-countdown";
import { TopShade, useFilmFade } from "@/components/tryon-video-frame";
import { t } from "@/i18n";
import { tryonLiveText } from "@/i18n/tryon-live";
import { useAnnounce } from "@/lib/accessibility";
import { useToast, useToastKeepClear } from "@/lib/toast-context";
import { clock, spokenSeconds } from "@/lib/tryon-left";
import { PICTURES_MAX, WARN_AT, type Mirror, type MirrorState } from "@/lib/tryon-mirror";
import { takeMirrorPicture } from "@/lib/tryon-mirror-picture";
import type { TrayPiece } from "@/lib/tryon-mirror-pieces";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { duration, easing } from "@/theme/motion";
import { withPressed } from "@/theme/pressed";
import { color, font, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Le miroir en plein écran (croquis « mcompte » et « direct », validés par le fondateur le 30 décembre 2026) : sa propre image
// d'abord, sous le grand chiffre ; puis, le temps que le direct s'ouvre, la même, avec « Le miroir s'allume… » ; puis l'image
// avec la pièce paraît par-dessous, en fondu. « Image modifiée par IA » est en haut de l'écran tant qu'elle y est, et le temps
// qui reste à côté.

const useNativeDriver = Platform.OS !== "web";
const SHUTTER = 66;
const SHUTTER_RING = 5;

/** `cap` : combien de temps le miroir restera allumé, s'il s'éteint avant la fin du temps du mois. */
export function LiveMirror({ mirror, state, tray, cap }: { mirror: Mirror; state: MirrorState; tray: readonly TrayPiece[]; cap: string | null }) {
  const { phase, count, local, remote, shown, itemId, changing, left, shooting } = state;
  const text = tryonLiveText.mirror;
  const insets = useSafeAreaInsets();
  const { showToast } = useToast();
  const keepToastClear = useToastKeepClear();
  const [flashes, setFlashes] = useState(0);
  const counting = phase === "countdown";
  const screen = useFilmFade(1, duration.standard, 0);
  const own = useFilmFade(shown ? 0 : 1, duration.large);
  const tools = useFilmFade(shown ? 1 : 0, duration.large);
  // La caméra n'est plus montrée une fois l'image modifiée bien en place.
  const [covered, setCovered] = useState(false);
  useEffect(() => {
    if (!shown) return setCovered(false);
    const timer = setTimeout(() => setCovered(true), duration.large);
    return () => clearTimeout(timer);
  }, [shown]);

  // La pièce portée, dite à l'allumage, puis à chaque changement réussi.
  const worn = tray.find((piece) => piece.itemId === itemId)?.piece.name ?? "";
  useAnnounce(counting ? text.countdown.spoken : changing ? text.live.changing : shown ? `${text.live.on} ${worn}` : (cap ?? text.live.lighting));
  useEffect(() => {
    if (counting) Haptics.selectionAsync().catch(() => {});
  }, [counting, count]);
  useEffect(() => {
    if (shown) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  }, [shown]);

  async function shoot() {
    if (changing || shooting) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    setFlashes((now) => now + 1);
    const said = await mirror.takePicture();
    if (said === "kept") showToast(text.live.kept);
    else if (said === "full") showToast(text.live.full(PICTURES_MAX));
    else if (said === "failed") showToast(text.live.failed);
  }

  const last = left !== null && left <= WARN_AT[0];
  return (
    <Animated.View style={[styles.screen, { opacity: screen }]} accessibilityViewIsModal onAccessibilityEscape={() => void mirror.turnOff()} testID="miroir-en-direct">
      <View style={StyleSheet.absoluteFill} accessible accessibilityRole="image" accessibilityLabel={shown ? `${text.live.you}. ${text.modified}` : text.live.you}>
        {remote ? <LiveView key={remote} feed={remote} onPicture={mirror.pictureShown} /> : null}
        {local && !covered ? (
          <Animated.View style={[StyleSheet.absoluteFill, { opacity: own }]} pointerEvents="none">
            <LiveView key={local} feed={local} onPicture={mirror.cameraShown} />
            <View style={styles.veil} />
          </Animated.View>
        ) : null}
      </View>

      {counting ? <Countdown seconds={count} advice={text.countdown.advice} /> : null}
      {counting || shown ? null : (
        <View style={styles.lighting} pointerEvents="none">
          <Text style={styles.lightingText} testID="miroir-s-allume">
            {text.live.lighting}
          </Text>
          {cap ? <Text style={styles.cap}>{cap}</Text> : null}
        </View>
      )}

      <Animated.View style={[styles.bottom, { opacity: tools, paddingBottom: insets.bottom + space.page }]} pointerEvents={shown ? "box-none" : "none"} accessibilityElementsHidden={!shown} importantForAccessibility={shown ? "auto" : "no-hide-descendants"}>
        <BottomShade />
        <View ref={keepToastClear} collapsable={false} style={styles.tools}>
          <LiveTray tray={tray} worn={itemId} changing={changing} onWear={(next) => void mirror.wear(next)} />
          {takeMirrorPicture ? (
            <Pressable
              onPress={() => void shoot()}
              disabled={changing !== null}
              accessibilityRole="button"
              accessibilityLabel={text.live.takePicture}
              accessibilityState={{ disabled: changing !== null, busy: shooting }}
              style={withPressed([styles.shutterRing, changing ? styles.shutterOff : null])}
              testID="prendre-une-photo"
            >
              <View style={styles.shutter} />
            </Pressable>
          ) : null}
        </View>
      </Animated.View>
      {flashes > 0 ? <Flash key={flashes} /> : null}

      <TopShade height={insets.top + size.touchTarget + 2 * space.xl} style={{ paddingTop: insets.top }}>
        <View style={styles.bar}>
          <Pressable onPress={() => void mirror.turnOff()} style={withPressed(styles.cross)} accessibilityRole="button" accessibilityLabel={counting ? t.common.cancel : text.live.turnOff} testID="eteindre-le-miroir">
            <CloseIcon size={22} tint={color.surNuit} />
          </Pressable>
          <Text style={styles.barText} numberOfLines={1} maxFontSizeMultiplier={BAR_TEXT_MAX_SCALE} testID={shown ? "mention-ia" : undefined}>
            {shown ? text.modified : tryonLiveText.modes.miroir}
          </Text>
          <View style={styles.time}>
            {left !== null ? (
              <Text style={[styles.timeText, last ? styles.timeLast : null]} maxFontSizeMultiplier={BAR_TEXT_MAX_SCALE} accessibilityLabel={text.live.soon(spokenSeconds(left))} testID="temps-restant">
                {clock(left)}
              </Text>
            ) : null}
          </View>
        </View>
      </TopShade>
    </Animated.View>
  );
}

/** Le voile du bas : les pièces et le déclencheur se lisent sur une image claire. */
function BottomShade() {
  const gradient = `voile-bas-${useId().replace(/:/g, "")}`;
  return (
    <Svg width="100%" height="100%" style={StyleSheet.absoluteFill} preserveAspectRatio="none" pointerEvents="none">
      <Defs>
        <LinearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={color.nuit} stopOpacity={0} />
          <Stop offset="1" stopColor={color.nuit} stopOpacity={0.78} />
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${gradient})`} />
    </Svg>
  );
}

/** L'éclair d'une photo. « Réduire les animations » : aucun, la vibration et le message suffisent. */
function Flash() {
  const reduceMotion = useReduceMotion();
  const [light] = useState(() => new Animated.Value(0.85));
  useEffect(() => {
    const fade = Animated.timing(light, { toValue: 0, duration: duration.large, easing: easing.standard, useNativeDriver });
    fade.start();
    return () => fade.stop();
  }, []);
  return reduceMotion ? null : (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: light }]}>
      <View style={styles.flash} />
    </Animated.View>
  );
}

const styles = themedStyles(() => ({
  screen: { ...StyleSheet.absoluteFill, backgroundColor: color.nuit },
  veil: { ...StyleSheet.absoluteFill, backgroundColor: color.nuit, opacity: 0.3 },
  // À la place du conseil du minuteur : la phrase change, rien ne bouge.
  lighting: { ...StyleSheet.absoluteFill, top: "62%", paddingHorizontal: space.lg, gap: space.xs },
  lightingText: { fontSize: font.body, lineHeight: lineHeight.body, color: color.surNuit, textAlign: "center" },
  cap: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.surNuit, textAlign: "center" },
  bottom: { position: "absolute", left: 0, right: 0, bottom: 0, paddingTop: 44 },
  tools: { alignItems: "center", gap: 14 },
  shutterRing: { width: SHUTTER + 2 * SHUTTER_RING, height: SHUTTER + 2 * SHUTTER_RING, borderRadius: radius.full, borderWidth: 2, borderColor: color.surNuit, alignItems: "center", justifyContent: "center", backgroundColor: color.voileImage },
  shutter: { width: SHUTTER, height: SHUTTER, borderRadius: radius.full, backgroundColor: color.surNuit },
  shutterOff: { opacity: 0.4 },
  flash: { flex: 1, backgroundColor: color.surNuit },
  bar: { minHeight: 48, flexDirection: "row", alignItems: "center", paddingHorizontal: space.page - space.cell },
  cross: { width: size.touchTarget, height: size.touchTarget, alignItems: "center", justifyContent: "center" },
  barText: { flex: 1, textAlign: "center", fontSize: font.caption, lineHeight: lineHeight.caption, color: color.surNuit },
  // La même place des deux côtés : les mots restent au milieu.
  time: { minWidth: size.touchTarget, paddingRight: space.cell, alignItems: "flex-end" },
  timeText: { fontSize: font.caption, lineHeight: lineHeight.caption, fontWeight: weight.semibold, fontVariant: ["tabular-nums"], color: color.surNuit },
  timeLast: { color: color.avisIvoire },
}));
