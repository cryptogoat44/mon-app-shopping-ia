import { useState, type ReactNode } from "react";
import { Animated, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CameraView } from "expo-camera";
import { Button } from "@/components/button";
import { CloseIcon } from "@/components/icons";
import { SafeAreaView } from "@/components/safe-area";
import { BAR_TEXT_MAX_SCALE } from "@/components/screen-header";
import { CABIN_FOOT_MIN, CabinBar } from "@/components/tryon-cabin";
import { CabinPill, type Room } from "@/components/tryon-cabin-frame";
import type { CabinHandle } from "@/components/tryon-cabin-modes";
import { ModeIntro } from "@/components/tryon-mode-screen";
import { Countdown } from "@/components/tryon-video-countdown";
import { TakeLine, TopShade, filmFrame, useFilmFade } from "@/components/tryon-video-frame";
import { t } from "@/i18n";
import { tryonLiveText } from "@/i18n/tryon-live";
import { ACCESSIBILITY_TEXT_SCALE_FROM } from "@/lib/text-fit";
import { clock } from "@/lib/tryon-left";
import { canStop, onAir } from "@/lib/tryon-video";
import { RECORD_BITS_PER_SECOND, type FilmingHandle } from "@/lib/use-tryon-video";
import { duration } from "@/theme/motion";
import { withPressed } from "@/theme/pressed";
import { color, font, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Devant la caméra (croquis « vcompte » et « vfilme », validés par le fondateur le 30 décembre 2026) : elle s'allume dans la
// glace, à la place où sera la vidéo ; le minuteur et la prise prennent tout l'écran, puis elle rend la main.
// UNE caméra du début à la fin : la retirer de sa place l'éteint (expo-camera). Elle est donc posée sur l'écran, hors de la
// page, et seule sa taille change, d'un coup ; le reste paraît et s'efface autour d'elle.
// Muette : jamais de micro, jamais de session audio (tests/essayage-video-miroir.test.ts).

const FRAME_MIN = 220;
const FRAME_MIN_LARGE = 320;

export function FilmingStage({ filming, cabin, foot, dark }: { filming: FilmingHandle; cabin: CabinHandle; /** Sous la glace, avant de filmer. */ foot: ReactNode; /** La caméra ne répond pas : dit dans la glace, à la place d'un cadre vide. */ dark: { title: string; body: string } | null }) {
  const { state, tell, present, camera, mode, onReady, onDead } = filming;
  const { step, session, facing, live } = state;
  const { ready, shoot } = tryonLiveText.video;
  const { width, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const large = fontScale >= ACCESSIBILITY_TEXT_SCALE_FROM;
  const [stage, setStage] = useState<(Room & { top: number }) | null>(null);
  const full = onAir(step);
  const room = stage ? { width: Math.min(width, size.contentMaxWidth) - 2 * space.page, height: stage.height } : null;
  const frame = room ? filmFrame(room) : null;
  const place = full ? StyleSheet.absoluteFill : frame && stage ? { position: "absolute" as const, left: (width - frame.width) / 2, top: stage.top + (stage.height - frame.height) / 2, ...frame } : null;
  const curtain = useFilmFade(live ? 0 : 1, live ? duration.large : duration.quick);

  return (
    <View style={styles.screen}>
      <View style={[styles.fill, full ? styles.gone : null]} pointerEvents={full ? "none" : "auto"} accessibilityElementsHidden={full} importantForAccessibility={full ? "no-hide-descendants" : "auto"}>
        <SafeAreaView style={styles.fill} edges={["top", "left", "right", "bottom"]}>
          <CabinBar onClose={cabin.askLeave} />
          <View
            style={[styles.fill, { minHeight: large ? FRAME_MIN_LARGE : FRAME_MIN }]}
            onLayout={({ nativeEvent: { layout } }) => setStage({ width: Math.floor(layout.width), height: Math.floor(layout.height), top: layout.y })}
          />
          <ScrollView style={styles.under} contentContainerStyle={[styles.foot, large ? null : styles.footRoom]} alwaysBounceVertical={false} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
            {foot}
          </ScrollView>
          {cabin.row}
        </SafeAreaView>
      </View>

      {place ? (
        <View style={[styles.lens, full ? null : styles.lensRound, place]} collapsable={false}>
          {present ? (
            <CameraView
              key={session}
              ref={camera}
              mute
              mode={mode}
              facing={facing}
              pictureSize="1280x720"
              videoQuality="720p"
              videoBitrate={RECORD_BITS_PER_SECOND}
              videoStabilizationMode="off"
              animateShutter={false}
              onCameraReady={onReady}
              onMountError={onDead}
              style={StyleSheet.absoluteFill}
            />
          ) : null}
          <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: curtain }]}>
            <View style={styles.curtain} />
          </Animated.View>
          {full ? null : <View pointerEvents="none" style={styles.edge} />}
          {step === "ready" && live ? (
            <CabinPill label={facing === "front" ? ready.toBack : ready.toFront} onPress={() => tell({ kind: "flip" })} style={styles.flip} testID="retourner-camera" />
          ) : null}
        </View>
      ) : null}

      {/* Par-dessus la caméra, qui reste en place : elle peut encore revenir. */}
      {dark && room && stage && !full ? (
        <ScrollView style={[styles.dark, room, { left: (width - room.width) / 2, top: stage.top }]} alwaysBounceVertical={false} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
          <ModeIntro room={room} {...dark} />
        </ScrollView>
      ) : null}

      {full ? (
        <View style={StyleSheet.absoluteFill} accessibilityViewIsModal onAccessibilityEscape={() => tell({ kind: "cancel" })}>
          {step === "countdown" ? <CountdownVeil /> : null}
          {step === "countdown" && live ? <Countdown seconds={state.seconds} advice={shoot.stepBack} /> : null}
          <TopShade height={insets.top + size.touchTarget + 2 * space.xl} style={{ paddingTop: insets.top }}>
            <View style={styles.bar}>
              <Pressable onPress={() => tell({ kind: "cancel" })} style={withPressed(styles.cross)} accessibilityRole="button" accessibilityLabel={t.common.cancel} testID="annuler-prise">
                <CloseIcon size={22} tint={color.surNuit} />
              </Pressable>
              <Text style={styles.barText} accessibilityRole="header" numberOfLines={1} maxFontSizeMultiplier={BAR_TEXT_MAX_SCALE}>
                {step === "countdown" ? tryonLiveText.modes.video : shoot.turn}
              </Text>
              <View style={styles.time}>
                {step === "recording" ? (
                  <Text style={styles.timeText} maxFontSizeMultiplier={BAR_TEXT_MAX_SCALE} testID="temps-restant">
                    {clock(state.seconds)}
                  </Text>
                ) : null}
              </View>
            </View>
            {step === "recording" ? (
              <View style={styles.line}>
                <TakeLine />
              </View>
            ) : null}
          </TopShade>
          {canStop(state) ? (
            <View style={[styles.finish, { bottom: insets.bottom + space.lg }]} pointerEvents="box-none">
              <Button variant="secondary" label={shoot.finish} onPress={() => tell({ kind: "stop" })} testID="terminer-prise" />
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/** L'image s'assombrit à peine sous le grand chiffre. */
function CountdownVeil() {
  const opacity = useFilmFade(1, duration.large, 0);
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity }]}>
      <View style={styles.veil} />
    </Animated.View>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.nuit },
  fill: { flex: 1 },
  gone: { opacity: 0 },
  under: { flexGrow: 0, flexShrink: 1 },
  foot: { width: "100%", maxWidth: size.contentMaxWidth, alignSelf: "center", paddingHorizontal: space.page, paddingTop: space.cell, paddingBottom: space.sm, gap: space.cell },
  footRoom: { minHeight: CABIN_FOOT_MIN },
  lens: { overflow: "hidden", backgroundColor: color.nuitCadre },
  lensRound: { borderRadius: radius.photo, borderCurve: "continuous" },
  curtain: { flex: 1, backgroundColor: color.nuitCadre },
  dark: { position: "absolute" },
  edge: { ...StyleSheet.absoluteFill, borderRadius: radius.photo, borderCurve: "continuous", borderWidth: StyleSheet.hairlineWidth, borderColor: color.nuitFilet },
  // En bas : sur un petit iPhone, en haut, elle cacherait le visage.
  flip: { bottom: space.cell, right: space.cell },
  veil: { flex: 1, backgroundColor: color.nuit, opacity: 0.3 },
  bar: { minHeight: 48, flexDirection: "row", alignItems: "center", paddingHorizontal: space.page - space.cell },
  cross: { width: size.touchTarget, height: size.touchTarget, alignItems: "center", justifyContent: "center" },
  barText: { flex: 1, textAlign: "center", fontSize: font.caption, lineHeight: lineHeight.caption, color: color.surNuit },
  // La même place des deux côtés : le mot reste au milieu.
  time: { minWidth: size.touchTarget, paddingRight: space.cell, alignItems: "flex-end" },
  timeText: { fontSize: font.caption, lineHeight: lineHeight.caption, fontWeight: weight.semibold, fontVariant: ["tabular-nums"], color: color.surNuit },
  line: { marginTop: space.xs, marginHorizontal: space.page },
  finish: { position: "absolute", left: 0, right: 0, alignItems: "center" },
}));
