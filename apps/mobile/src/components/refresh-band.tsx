import { Image } from "expo-image";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Animated, Platform, Text, View, useWindowDimensions } from "react-native";
import { FadeSwap } from "@/components/fade-swap";
import { CheckIcon } from "@/components/icons";
import { BAR_TEXT_MAX_SCALE, TITLE_FIT_MIN_SCALE } from "@/components/screen-header";
import { t } from "@/i18n";
import { BAND_HEIGHT } from "@/lib/refresh-band";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { REDUCED_FADE_MS, duration, easing, refreshBand } from "@/theme/motion";
import { color, font, getActiveScheme, lineHeight, size, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// La bande de rechargement (validée par le fondateur le 26 décembre 2026) : les mots à gauche, la soie du logo qui ondule à droite.
// On la découvre en tirant (« Tirez pour actualiser ») ; assez tiré, la soie s'étend et se met à bouger (« Actualisation… ») ;
// c'est arrivé : elle se retire, la coche se dessine et la bande dit ce qu'il y a de neuf. La même, au premier chargement d'une liste
// (« Chargement… »). Dessinée ici, posée par components/refresh-control.tsx ; durées dans theme/motion.ts (`refreshBand`).
// Muette pour VoiceOver : le résultat est annoncé par le geste, le premier chargement par son repère.

const useNativeDriver = Platform.OS !== "web";
const CHECK = 18;

/** La soie : les vagues du logo, bords fondus, à fond transparent ; 7,2 s qui bouclent. Largeur en points. */
const SILK_WIDTH = 200;
/** Ce que les mots laissent à la soie : au très grand texte, ils rétrécissent au lieu de passer sur ses plis. */
const SILK_ROOM = 100;
const SILKS = {
  light: { moving: require("../../assets/marque/eau/bande-jour.webp") as number, still: require("../../assets/marque/eau/bande-fixe-jour.webp") as number },
  dark: { moving: require("../../assets/marque/eau/bande-nuit.webp") as number, still: require("../../assets/marque/eau/bande-fixe-nuit.webp") as number },
} as const;

export type BandPhase = { readonly name: "pull" } | { readonly name: "busy" } | { readonly name: "done"; readonly text: string };

/** `playing` : elle ondule. L'image est la même immobile et en mouvement (elle repart d'où elle s'est arrêtée) : rien ne saute. */
function BandSilk({ playing }: { playing: boolean }) {
  const reduceMotion = useReduceMotion();
  const image = useRef<Image>(null);
  const moves = playing && !reduceMotion;
  useEffect(() => {
    // Le site joue l'image de lui-même.
    if (Platform.OS === "web" || reduceMotion) return;
    const turn = moves ? image.current?.startAnimating() : image.current?.stopAnimating();
    turn?.catch(() => {});
  }, [moves, reduceMotion]);
  const source = SILKS[getActiveScheme() === "dark" ? "dark" : "light"][reduceMotion ? "still" : "moving"];
  return <Image ref={image} source={source} style={styles.silkImage} autoplay={moves} contentFit="fill" transition={0} cachePolicy="memory" useAppleWebpCodec={false} allowDownscaling={false} accessible={false} />;
}

/** La soie de la bande qu'on tire : au bout droit, elle gagne la moitié de la bande pendant le travail, puis se retire. */
function ReachingSilk({ working }: { working: boolean }) {
  const reduceMotion = useReduceMotion();
  const [reach] = useState(() => new Animated.Value(0));
  const extended = working && !reduceMotion;
  useEffect(() => {
    const move = Animated.timing(reach, { toValue: extended ? 1 : 0, duration: extended ? refreshBand.extend : refreshBand.retract, easing: easing.standard, useNativeDriver });
    move.start();
    return () => move.stop();
  }, [extended, reach]);
  const translateX = reach.interpolate({ inputRange: [0, 1], outputRange: [refreshBand.reach, 0] });
  return (
    <Animated.View style={[styles.silk, { transform: [{ translateX }] }]}>
      <BandSilk playing={working} />
    </Animated.View>
  );
}

/** La coche se dessine : découverte de gauche à droite, sans que son trait bouge. */
function DrawnCheck() {
  const reduceMotion = useReduceMotion();
  const [drawn] = useState(() => new Animated.Value(reduceMotion ? 1 : 0));
  useEffect(() => {
    const draw = Animated.timing(drawn, { toValue: 1, duration: refreshBand.check, easing: easing.standard, useNativeDriver });
    draw.start();
    return () => draw.stop();
  }, [drawn]);
  return (
    <View style={styles.check}>
      <Animated.View style={[styles.check, { transform: [{ translateX: drawn.interpolate({ inputRange: [0, 1], outputRange: [-CHECK, 0] }) }] }]}>
        <Animated.View style={{ transform: [{ translateX: drawn.interpolate({ inputRange: [0, 1], outputRange: [CHECK, 0] }) }] }}>
          <CheckIcon size={CHECK} tint={color.encre} strokeWidth={2.2} />
        </Animated.View>
      </Animated.View>
    </View>
  );
}

/** Les mots de la bande : une seule ligne. Très grand texte : la taille des titres de barre, et ils rétrécissent pour tenir. */
function BandWords({ children, strong = false }: { children: string; strong?: boolean }) {
  return (
    <Text style={[styles.words, strong ? styles.wordsStrong : null]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={TITLE_FIT_MIN_SCALE} maxFontSizeMultiplier={BAR_TEXT_MAX_SCALE}>
      {children}
    </Text>
  );
}

function Band({ silk, children }: { silk: ReactNode; children: ReactNode }) {
  return (
    <View style={styles.band} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {silk}
      {children}
    </View>
  );
}

/** La bande du geste « tirer pour rafraîchir ». */
export function RefreshBand({ phase }: { phase: BandPhase }) {
  const reduceMotion = useReduceMotion();
  return (
    <Band silk={<ReachingSilk working={phase.name === "busy"} />}>
      <FadeSwap swapKey={phase.name} durationMs={reduceMotion ? REDUCED_FADE_MS : duration.standard} style={styles.line}>
        <View style={styles.row}>
          {phase.name === "done" ? <DrawnCheck /> : null}
          <BandWords strong={phase.name === "done"}>{phase.name === "done" ? phase.text : phase.name === "busy" ? t.refresh.busy : t.refresh.pull}</BandWords>
        </View>
      </FadeSwap>
    </Band>
  );
}

/** La même bande, posée dans une liste qui se charge pour la première fois. Elle prend toute la largeur de l'écran, même dans une
 * liste qui a ses marges ; les mots restent sur la colonne du contenu (`maxWidth`, sur le site). Elle paraît en fondu : un
 * chargement très court ne fait rien clignoter. */
export function LoadingBand({ maxWidth = size.contentMaxWidth }: { maxWidth?: number }) {
  const { width } = useWindowDimensions();
  const [opacity] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const appear = Animated.timing(opacity, { toValue: 1, duration: duration.large, easing: easing.standard, useNativeDriver });
    appear.start();
    return () => appear.stop();
  }, [opacity]);
  return (
    <Animated.View style={[styles.loading, { width, opacity }]}>
      <Band
        silk={
          <View style={styles.silk}>
            <BandSilk playing />
          </View>
        }
      >
        <View style={[styles.line, { paddingLeft: Math.max(0, (width - maxWidth) / 2) }]}>
          <BandWords>{t.common.loading}</BandWords>
        </View>
      </Band>
    </Animated.View>
  );
}

const styles = themedStyles(() => ({
  band: { height: BAND_HEIGHT, justifyContent: "center", overflow: "hidden" },
  loading: { alignSelf: "center" },
  silk: { position: "absolute", top: 0, bottom: 0, right: 0, width: SILK_WIDTH },
  silkImage: { width: SILK_WIDTH, height: BAND_HEIGHT },
  line: { marginLeft: space.page, marginRight: SILK_ROOM },
  row: { flexDirection: "row", alignItems: "center", gap: space.sm },
  words: { flexShrink: 1, fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier },
  wordsStrong: { fontWeight: weight.semibold, color: color.encre },
  check: { width: CHECK, height: CHECK, overflow: "hidden" },
}));
