// Recherche d'image d'iOS (mission « liens vidéo ») : une carte « Astuce »,
// sur l'app iPhone sous iOS 26 ou suivant seulement, montrée une seule fois
// (marque rangée sur l'appareil dès qu'elle s'affiche ; stockage
// indisponible : elle n'est pas montrée, plutôt que de revenir sans fin).
// Croquis 50 (validé par le fondateur le 16 décembre 2026 : « même chose pour capture → entourer → Spotto avec Visual
// Intelligence ») : la carte est dessinée et animée comme celle du partage (components/gesture-lesson.tsx) : un
// téléphone montre le look de l'exemple (le dessin de l'app, components/example-art.tsx), 1. la capture (un éclair),
// 2. la pièce entourée d'un trait à l'encre (l'or du premier écran reste à lui : tests/couleurs-et-logo.test.ts),
// 3. l'app qu'on choisit.
// Sa place : sous les outils de Spotter, comme le guide (croquis 36), une aide par visite (lib/first-run-guide.ts).
import { useEffect, useState } from "react";
import { Animated, Platform, StyleSheet, Text, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Svg, { Ellipse } from "react-native-svg";
import { APP_NAME_DISPLAY } from "@/constants/brand";
import { color, font, lineHeight, radius, space, weight } from "@/theme/tokens";
import { t } from "@/i18n";
import { ExampleLookArt } from "@/components/example-art";
import { AppIcon } from "@/components/app-icon";
import { GestureLessonCard, shownFrom, useLessonTimeline } from "@/components/gesture-lesson";
import { EXAMPLE_IMAGE, EXAMPLE_PIECE } from "@/lib/example-guide";
import { VISUAL_SEARCH_TIP_KEY, supportsVisualSearch } from "@/lib/visual-search-link";
import { themedStyles } from "@/theme/themed-styles";

/** Les étapes du dessin : la capture, la pièce entourée, l'app choisie. */
const STEPS = 3;
/** La largeur de l'écran du téléphone dessiné ; sa hauteur suit le repère du look. */
const PHONE_WIDTH = 96;
/** Le nom de l'app sous sa tuile grandit avec le texte de l'iPhone, jusqu'à ce plafond (R20 : jamais sous 1,4). */
const ART_TEXT_MAX_SCALE = 1.4;

async function claimTip(): Promise<boolean> {
  try {
    if (await AsyncStorage.getItem(VISUAL_SEARCH_TIP_KEY)) return false;
    await AsyncStorage.setItem(VISUAL_SEARCH_TIP_KEY, "1");
    return true;
  } catch {
    return false;
  }
}

/** L'astuce se montrera-t-elle à cette visite de Spotter ? (iOS 26 et pas encore vue.) Lue une fois, sans rien
 * marquer : null tant que le téléphone n'a pas répondu. Sert à n'afficher qu'UNE aide par visite
 * (lib/first-run-guide.ts, firstRunHelps) : l'astuce d'abord, la question sur la dernière vidéo à une visite suivante. */
export function useVisualSearchTipDue(): boolean | null {
  const [due, setDue] = useState<boolean | null>(() => (supportsVisualSearch(Platform.OS, Platform.Version) ? null : false));
  useEffect(() => {
    if (!supportsVisualSearch(Platform.OS, Platform.Version)) return;
    let alive = true;
    AsyncStorage.getItem(VISUAL_SEARCH_TIP_KEY)
      .then((seen) => alive && setDue(seen === null))
      .catch(() => alive && setDue(false));
    return () => {
      alive = false;
    };
  }, []);
  return due;
}

/** Le geste rejoué : capture, pièce entourée, l'app choisie. */
function CaptureCircleArt() {
  const progress = useLessonTimeline(STEPS);
  // 1. L'éclair de la capture : il paraît puis s'efface dans la même étape.
  const flash = progress.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, 0.85, 0], extrapolate: "clamp" });
  const circled = shownFrom(progress, 2);
  const chosen = shownFrom(progress, 3);
  const chosenRise = progress.interpolate({ inputRange: [2, 3], outputRange: [space.sm, 0], extrapolate: "clamp" });
  // Le trait autour du sac, dans le repère du look (lib/example-guide.ts).
  const ring = {
    cx: (EXAMPLE_PIECE.x + EXAMPLE_PIECE.width / 2) * EXAMPLE_IMAGE.width,
    cy: (EXAMPLE_PIECE.y + EXAMPLE_PIECE.height / 2) * EXAMPLE_IMAGE.height,
    rx: EXAMPLE_PIECE.width * EXAMPLE_IMAGE.width * 0.75,
    ry: EXAMPLE_PIECE.height * EXAMPLE_IMAGE.height * 0.7,
  };
  return (
    <View style={styles.scene}>
      <View style={[styles.phone, { height: (PHONE_WIDTH * EXAMPLE_IMAGE.height) / EXAMPLE_IMAGE.width }]}>
        <ExampleLookArt />
        <Animated.View style={[StyleSheet.absoluteFill, styles.flash, { opacity: flash }]} />
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: circled }]}>
          <Svg width="100%" height="100%" viewBox={`0 0 ${EXAMPLE_IMAGE.width} ${EXAMPLE_IMAGE.height}`}>
            <Ellipse cx={ring.cx} cy={ring.cy} rx={ring.rx} ry={ring.ry} stroke={color.encre} strokeWidth={6} fill="none" />
          </Svg>
        </Animated.View>
      </View>
      <Animated.View style={[styles.choice, { opacity: chosen, transform: [{ translateY: chosenRise }] }]}>
        <AppIcon size={40} />
        <Text style={styles.choiceName} numberOfLines={1} maxFontSizeMultiplier={ART_TEXT_MAX_SCALE}>
          {APP_NAME_DISPLAY}
        </Text>
      </Animated.View>
    </View>
  );
}

export function VisualSearchTip() {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!supportsVisualSearch(Platform.OS, Platform.Version)) return;
    let alive = true;
    void claimTip().then((claimed) => alive && setShown(claimed));
    return () => {
      alive = false;
    };
  }, []);
  if (!shown) return null;
  return (
    <GestureLessonCard
      title={t.visualSearchTip.title}
      body={t.visualSearchTip.body}
      art={<CaptureCircleArt />}
      doneLabel={t.visualSearchTip.dismiss}
      testID="astuce-recherche-image"
    />
  );
}

const styles = themedStyles(() => ({
  scene: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.xl },
  // Le téléphone dessiné : un cadre à l'encre, aux coins des cartes, l'écran au repère du look.
  phone: { width: PHONE_WIDTH, borderRadius: radius.card, borderCurve: "continuous", borderWidth: 2, borderColor: color.encre, overflow: "hidden" },
  // L'éclair de la capture : la surface du thème, un instant.
  flash: { backgroundColor: color.surface },
  choice: { alignItems: "center", gap: space.xs + 2 },
  choiceName: { fontSize: font.label, lineHeight: lineHeight.label, fontWeight: weight.semibold, color: color.encre },
}));
