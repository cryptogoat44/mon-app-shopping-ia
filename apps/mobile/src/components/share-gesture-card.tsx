import { useEffect, useState } from "react";
import { Animated, Platform, StyleSheet, Text, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { APP_NAME_DISPLAY } from "@/constants/brand";
import { t } from "@/i18n";
import { AppIcon } from "@/components/app-icon";
import { GestureLessonCard, hiddenFrom, shownFrom, useLessonTimeline } from "@/components/gesture-lesson";
import { CheckIcon, MoreIcon } from "@/components/icons";
import { claimShareGesture, shareGestureDue, supportsShareGesture } from "@/lib/share-gesture";
import { color, font, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Croquis 50 « Apprendre à mettre Spotto en favori du partage » (validé par le fondateur le 16 décembre 2026) : une
// fois, après la première pièce trouvée, sur l'app iPhone (lib/share-gesture.ts). Le dessin rejoue le geste en trois
// étapes : 1. « Plus » est entouré au bout de la rangée des apps ; 2. la ligne « Favoris » paraît, l'app cochée ;
// 3. la rangée change : l'app passe en premier, où elle restera. Une feuille de partage DESSINÉE : les autres apps
// sont des tuiles neutres sans nom ni logo (jamais l'icône ou la marque d'une autre app, jamais une vraie capture).
// Recette dans le simulateur (retours du fondateur sur le build 11, point 32) : notre app, elle, a sa vraie icône
// (components/app-icon.tsx), plus une tuile noire.

/** Les étapes du dessin (useLessonTimeline). */
const STEPS = 3;
/** La tuile d'une app dans la rangée du dessin (assez petite pour quatre tuiles sur un iPhone de 320 points). */
const TILE = 48;
/** Les petits mots du dessin grandissent avec le texte de l'iPhone, jusqu'à ce plafond (R20 : jamais sous 1,4). */
const ART_TEXT_MAX_SCALE = 1.4;

/** La carte se montrera-t-elle à cette visite de Spotter ? (App iPhone, jamais vue.) Lue une fois, sans rien
 * marquer ; null tant que le téléphone n'a pas répondu (lib/first-run-guide.ts : une aide par visite). */
export function useShareGestureDue(): boolean | null {
  const [due, setDue] = useState<boolean | null>(() => (supportsShareGesture(Platform.OS) ? null : false));
  useEffect(() => {
    if (!supportsShareGesture(Platform.OS)) return;
    let alive = true;
    void shareGestureDue(AsyncStorage).then((value) => {
      if (alive) setDue(value);
    });
    return () => {
      alive = false;
    };
  }, []);
  return due;
}

/** Une app quelconque de la feuille : une tuile neutre, son nom en simple trait. */
function NeutralApp() {
  return (
    <View style={styles.app}>
      <View style={styles.neutralTile} />
      <View style={styles.nameBar} />
    </View>
  );
}

/** L'app, sa tuile et son nom. */
function OurApp() {
  return (
    <View style={styles.app}>
      <AppIcon size={TILE} />
      <Text style={styles.appName} numberOfLines={1} maxFontSizeMultiplier={ART_TEXT_MAX_SCALE}>
        {APP_NAME_DISPLAY}
      </Text>
    </View>
  );
}

/** La feuille de partage dessinée, et le geste rejoué. */
function ShareSheetArt() {
  const progress = useLessonTimeline(STEPS);
  // 1. « Plus » entouré (le cercle s'efface quand la rangée change) ; 2. la ligne « Favoris » ; 3. l'app en premier.
  const ring = progress.interpolate({ inputRange: [0, 1, 2, 3], outputRange: [0, 1, 1, 0], extrapolate: "clamp" });
  const favorites = shownFrom(progress, 2);
  const favoritesRise = progress.interpolate({ inputRange: [1, 2], outputRange: [space.sm, 0], extrapolate: "clamp" });
  const before = hiddenFrom(progress, 3);
  const after = shownFrom(progress, 3);
  return (
    <View>
      <Text style={styles.sheetLabel} maxFontSizeMultiplier={ART_TEXT_MAX_SCALE}>
        {t.shareGesture.shareTo}
      </Text>
      <View style={styles.rows}>
        <Animated.View style={[styles.row, { opacity: before }]}>
          <NeutralApp />
          <NeutralApp />
          <NeutralApp />
          <View style={styles.app}>
            <View>
              <View style={styles.neutralTile}>
                <MoreIcon size={22} tint={color.encre} />
              </View>
              <Animated.View style={[styles.ring, { opacity: ring }]} />
            </View>
            <Text style={styles.appName} numberOfLines={1} maxFontSizeMultiplier={ART_TEXT_MAX_SCALE}>
              {t.shareGesture.more}
            </Text>
          </View>
        </Animated.View>
        <Animated.View style={[styles.row, styles.rowOver, { opacity: after }]}>
          <OurApp />
          <NeutralApp />
          <NeutralApp />
          <NeutralApp />
        </Animated.View>
      </View>
      <Animated.View style={[styles.favorites, { opacity: favorites, transform: [{ translateY: favoritesRise }] }]}>
        <Text style={styles.favoritesLabel} maxFontSizeMultiplier={ART_TEXT_MAX_SCALE}>
          {t.shareGesture.favorites}
        </Text>
        <View style={styles.favoritesApp}>
          <AppIcon size={20} />
          <Text style={styles.favoritesName} numberOfLines={1} maxFontSizeMultiplier={ART_TEXT_MAX_SCALE}>
            {APP_NAME_DISPLAY}
          </Text>
          <CheckIcon size={14} tint={color.encre} strokeWidth={2.4} />
        </View>
      </Animated.View>
    </View>
  );
}

/** La carte, une seule fois par appareil : la marque est rangée dès qu'elle s'affiche (stockage indisponible : rien). */
export function ShareGestureCard() {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!supportsShareGesture(Platform.OS)) return;
    let alive = true;
    void claimShareGesture(AsyncStorage).then((claimed) => {
      if (alive) setShown(claimed);
    });
    return () => {
      alive = false;
    };
  }, []);
  if (!shown) return null;
  return (
    <GestureLessonCard
      title={t.shareGesture.title}
      body={t.shareGesture.body}
      art={<ShareSheetArt />}
      doneLabel={t.shareGesture.done}
      doneHint={t.shareGesture.doneHint}
      testID="carte-partage-un-geste"
    />
  );
}

const styles = themedStyles(() => ({
  sheetLabel: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  // Les deux rangées l'une sur l'autre (avant, après) : la seconde se pose exactement sur la première.
  rows: { marginTop: space.sm + space.xs },
  row: { flexDirection: "row", justifyContent: "space-between" },
  rowOver: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  app: { flex: 1, alignItems: "center", gap: space.xs + 2 },
  neutralTile: {
    width: TILE,
    height: TILE,
    borderRadius: radius.thumb,
    borderCurve: "continuous",
    backgroundColor: color.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.filet,
    alignItems: "center",
    justifyContent: "center",
  },
  // Le cercle autour de « Plus » : à l'encre, à 4 points de la tuile.
  ring: { position: "absolute", top: -space.xs, left: -space.xs, right: -space.xs, bottom: -space.xs, borderRadius: radius.thumb + space.xs, borderWidth: 2, borderColor: color.encre },
  // Le nom d'une app quelconque : un trait, pas un mot (aucune app réelle n'est nommée).
  nameBar: { width: TILE * 0.66, height: 6, marginVertical: (lineHeight.label - 6) / 2, borderRadius: radius.sm, backgroundColor: color.filet },
  appName: { fontSize: font.label, lineHeight: lineHeight.label, color: color.encre, maxWidth: TILE + space.md },
  favorites: {
    marginTop: space.md,
    minHeight: size.touchTarget,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.sm,
    paddingHorizontal: space.sm + space.xs,
    borderRadius: radius.thumb,
    borderCurve: "continuous",
    backgroundColor: color.surface,
  },
  favoritesLabel: { flexShrink: 1, fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.encre },
  favoritesApp: { flexDirection: "row", alignItems: "center", gap: space.xs + 2 },
  favoritesName: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.medium, color: color.encre },
}));
