import { useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, Animated, Platform, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { Image } from "expo-image";
import { useInSheet } from "@/lib/in-sheet";
import { useOnWater } from "@/lib/on-water";
import { pressOnce } from "@/lib/press-lock";
import { usePlayerScreen } from "@/lib/use-player-screen";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { PRESSED_SCALE, PRESS_MS, easing } from "@/theme/motion";
import { HOVERED_OPACITY, PRESSED_OPACITY } from "@/theme/pressed";
import { color, font, getActiveScheme, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// LE bouton de l'app (charte d'homogénéité, règle R9 ; décision du 16 décembre 2026 tirée des croquis 9, 13, 16 et 25
// validés par le fondateur : « une application homogène, élégante… Je ne veux que tu rates aucun endroit »). Avant,
// chaque écran dessinait les siens : six hauteurs (32 à 56 pt), quatre rayons, des libellés de 13 à 17 pt.
// Version 6 : une capsule, un seul bouton noir par écran, aucun bouton au contour.
// - « primary » : plein, noir le jour, ivoire la nuit : UN par écran ; « tertiary » : le texte seul,
//   l'action suivante (16 demi-gras, 44 pt sous le doigt) ; « secondary » : la même capsule, gris plein ;
//   « destructive » : le texte seul, en rouge.
// - La soie du logo au bout du grand bouton principal (choix du fondateur, 25 décembre 2026 : « ça donnait du
//   caractère ») : jamais sous le libellé, jamais dans l'écran du lecteur (voir `Silk`).
// - Taille « regular » : 50 pt de haut au moins, 16 pt demi-gras ; « compact » (les rangées : « Suivre »,
//   « Message ») : 36 pt dessinés, 44 pt sous le doigt, 15 pt demi-gras.
// - Hauteurs minimales : le texte agrandi (« Texte plus grand » d'iOS) fait grandir le bouton et passe à la ligne (R20).
// - Occupé (`loading`, ou l'action qui rend une promesse) : une roue À LA PLACE du libellé, le bouton garde sa largeur,
//   ne se touche plus, et le dit à VoiceOver (busy) ; jamais deux départs (lib/press-lock.ts, R25).
// - Désactivé : il en a l'air (fond `inactif`, ou libellé acier) et le dit à VoiceOver (disabled, R23).
// - Touché : la capsule s'enfonce à peine (0,98) en 120 ms, sans rien redessiner (pilote natif) ; le texte seul pâlit
//   (l'appui commun, theme/pressed.ts), comme la capsule sous « Réduire les animations ».
// - L'écran du lecteur vidéo garde le filet du bouton secondaire et l'appui qui pâlit (lib/use-player-screen.ts) ; sa forme est la
//   capsule de partout (décision du fondateur, 24 décembre 2026 : « Arrondis le bouton »).
// - Site, à la souris (revue « site web » du 16 décembre 2026) : survolé, il pâlit un peu, moins que touché (le survol
//   commun, theme/pressed.ts) ; rien sur l'iPhone.

export type ButtonVariant = "primary" | "secondary" | "tertiary" | "destructive";
export type ButtonSize = "regular" | "compact";

export interface ButtonProps {
  /** Le libellé écrit (et lu par VoiceOver, sauf `accessibilityLabel`). */
  label: string;
  /** L'action. Si elle rend une promesse, le bouton reste occupé (la roue) jusqu'à sa fin. */
  onPress: () => unknown;
  /** Le doigt se pose (avant `onPress`) : noter un instant au toucher (« Spotter ce moment », le lecteur). Ajout
   * compatible du groupe « spotter », 16 décembre 2026. */
  onPressIn?: () => void;
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** « tertiary » seulement : un état (« Suivi ») ou un geste rare (« Retirer ») dans une liste : gris, sans gras, sans
   * marge sur les côtés (le mot finit sur la marge de l'écran). */
  quiet?: boolean;
  /** `block` : posé dans un bloc blanc des Réglages ; la nuit, le bouton gris y prend un cran de plus (`poseBloc`), comme
   * dans une feuille (lib/in-sheet.ts). Sur l'ivoire de l'accueil et de la connexion (lib/on-water.ts), ses gris en
   * prennent la chaleur. */
  ground?: "page" | "block";
  /** Occupé : la roue à la place du libellé, même largeur, plus touchable. */
  loading?: boolean;
  disabled?: boolean;
  /** Une icône devant le libellé, dessinée de la couleur donnée (celle du libellé). */
  icon?: (tint: string) => ReactNode;
  /** Un signe APRÈS le libellé, de la même couleur : le carré fléché de « Voir chez … » (on quitte l'app). Il ne rétrécit
   * jamais : un nom trop long se coupe, le signe reste. Tailles : 16 (regular), 14 (compact). */
  trailingIcon?: (tint: string) => ReactNode;
  /** Toute la largeur de son parent (colonne). Dans une rangée, l'écran passe `style={{ flex: 1 }}`. */
  fullWidth?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  /** Un bouton qui déplie une section (« Afficher les N propositions sans prix ») : dit déplié ou replié à VoiceOver
   * (et au site, aria-expanded). Ajout compatible du groupe « spotter », 16 décembre 2026. */
  expanded?: boolean;
  testID?: string;
  /** Le libellé sur N lignes au plus, raccourci par « … » (lu en entier par VoiceOver). Seulement là où le bouton ne
   * peut pas grandir (R20) : la pastille « prix · Voir chez … » posée dans la barre du haut des résultats, de 44 points.
   * Ajout compatible de la recette du build 12 (17 décembre 2026) ; sans lui, le libellé passe à la ligne. */
  numberOfLines?: number;
  /** Le plafond du texte agrandi du libellé (R20 : au moins 1,4), là où le bouton ne doit pas grandir sans fin : « Voir
   * chez … » du résultat (point 60), l'action d'un écran vide dont un mot ne tiendrait plus (point 61). Ajout compatible
   * de la recette du build 12 (18 décembre 2026) ; sans lui, le libellé grandit avec le texte de l'iPhone. */
  maxFontSizeMultiplier?: number;
  /** Placement seulement (marges, flex, alignSelf) : l'aspect est celui du bouton commun. */
  style?: StyleProp<ViewStyle>;
}

/** 36 pt dessinés + 4 au-dessus et au-dessous : 44 pt sous le doigt (R13). */
const COMPACT_HIT_SLOP = { top: 4, bottom: 4 };
/** Le mot gris n'a pas de marge à lui : le doigt en a de chaque côté. */
const QUIET_HIT_SLOP = { top: 4, bottom: 4, left: space.sm, right: space.sm };
/** Une capsule touchée pâlit à peine en s'enfonçant ; davantage quand elle ne s'enfonce pas (animations réduites),
 * et sur le site, où la souris posée dessus la pâlit déjà (0,85 : l'appui doit se voir plus que le survol). */
const PRESSED_SHAPE_OPACITY = Platform.OS === "web" ? 0.75 : 0.88;
const PRESSED_STILL_OPACITY = 0.75;
/** L'appui d'avant, gardé dans l'écran du lecteur. */
const PRESSED_PLAYER_OPACITY = 0.8;
/** La soie du bout du bouton : 92 × 50 pt (image de 276 × 150). */
const SILK_WIDTH = 92;
const useNativeDriver = Platform.OS !== "web";
const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export function Button({
  label,
  onPress,
  onPressIn,
  variant = "primary",
  size: buttonSize = "regular",
  quiet = false,
  ground = "page",
  loading = false,
  disabled = false,
  icon,
  trailingIcon,
  fullWidth = false,
  accessibilityLabel,
  accessibilityHint,
  expanded,
  testID,
  numberOfLines,
  maxFontSizeMultiplier,
  style,
}: ButtonProps) {
  const lock = useRef(false);
  const [pending, setPending] = useState(false);
  const busy = loading || pending;
  const compact = buttonSize === "compact";
  const inPlayer = usePlayerScreen();
  // Le grand bouton principal qui peut servir : la soie du logo à son bout droit.
  const silk = variant === "primary" && !compact && !inPlayer && !(disabled && !busy);
  const textOnly = variant === "tertiary" || variant === "destructive";
  const tint = labelColor(variant, disabled && !busy);
  const reduceMotion = useReduceMotion();
  const inSheet = useInSheet();
  const onWater = useOnWater();
  // L'appui : 0 au repos, 1 sous le doigt.
  const [press] = useState(() => new Animated.Value(0));
  const [hovered, setHovered] = useState(false);
  const pressTo = (toValue: number) => Animated.timing(press, { toValue, duration: PRESS_MS, easing: easing.standard, useNativeDriver }).start();
  const pressedOpacity = textOnly ? PRESSED_OPACITY : inPlayer ? PRESSED_PLAYER_OPACITY : reduceMotion ? PRESSED_STILL_OPACITY : PRESSED_SHAPE_OPACITY;
  return (
    <AnimatedPressable
      onPress={() => {
        if (!busy && !disabled) pressOnce(lock, onPress, setPending);
      }}
      onPressIn={() => {
        pressTo(1);
        onPressIn?.();
      }}
      onPressOut={() => pressTo(0)}
      // Le site, à la souris ; jamais appelés sur l'iPhone.
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      disabled={disabled || busy}
      hitSlop={compact ? (quiet ? QUIET_HIT_SLOP : COMPACT_HIT_SLOP) : undefined}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: disabled || busy, busy }}
      // Le site ne lit pas accessibilityState (react-native-web) : « occupé » passe par aria-busy. « Déplié » passe par
      // aria-expanded, que React Native joint aussi à l'état lu par VoiceOver sur l'iPhone.
      aria-busy={busy}
      aria-expanded={expanded}
      testID={testID}
      style={[
        styles.base,
        compact ? styles.compact : textOnly ? styles.textRegular : styles.regular,
        variant === "primary" ? (disabled && !busy ? (onWater ? styles.grayOnWater : styles.primaryDisabled) : styles.primary) : null,
        variant === "secondary" ? (inPlayer ? styles.secondaryPlayer : onWater ? styles.grayOnWater : ground === "block" || inSheet ? styles.secondaryOnBlock : styles.secondary) : null,
        silk ? styles.withSilk : null,
        fullWidth ? styles.fullWidth : null,
        quiet ? styles.quiet : null,
        style,
        {
          opacity: press.interpolate({ inputRange: [0, 1], outputRange: [hovered ? HOVERED_OPACITY : 1, pressedOpacity] }),
          transform: [{ scale: press.interpolate({ inputRange: [0, 1], outputRange: [1, textOnly || reduceMotion || inPlayer ? 1 : PRESSED_SCALE] }) }],
        },
      ]}
    >
      {silk ? <View style={styles.side} /> : null}
      {/* Occupé : le libellé reste là, invisible, et tient la largeur ; la roue se pose par-dessus. */}
      <View style={[styles.content, compact ? styles.contentCompact : null, busy ? styles.hidden : null]}>
        {icon ? icon(tint) : null}
        <Text style={[styles.label, compact ? styles.labelCompact : null, { color: tint }, quiet ? styles.labelQuiet : null]} numberOfLines={numberOfLines} maxFontSizeMultiplier={maxFontSizeMultiplier}>
          {label}
        </Text>
        {trailingIcon ? <View style={styles.trailing}>{trailingIcon(tint)}</View> : null}
      </View>
      {silk ? <Silk /> : null}
      {busy ? <ActivityIndicator style={StyleSheet.absoluteFill} color={labelColor(variant, false)} /> : null}
    </AnimatedPressable>
  );
}

const SILK = {
  light: require("../../assets/marque/eau/soie-bouton-noir.webp") as number,
  dark: require("../../assets/marque/eau/soie-bouton-ivoire.webp") as number,
} as const;

/** Les plis du logo, au bout droit du grand bouton, peints sur sa couleur exacte (`action`) : à refaire si elle change.
 * Le libellé reste au centre, entre deux côtés égaux ; la soie n'a que la place qui reste à droite de lui (92 pt au plus) :
 * un nom de boutique long, un petit bouton ou un très grand texte la raccourcissent, puis la font disparaître. Elle garde
 * son bord gauche, qui se fond dans le bouton. Décorative. */
function Silk() {
  return (
    <View style={styles.side} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={styles.silkRoom}>
        <View style={styles.silk}>
          <Image source={SILK[getActiveScheme() === "dark" ? "dark" : "light"]} style={styles.silkImage} contentFit="cover" contentPosition="left" transition={0} cachePolicy="memory" accessible={false} />
        </View>
      </View>
    </View>
  );
}

/** La couleur du libellé (et de l'icône, et de la roue). Désactivé : `surInactif` sur le fond plein, acier ailleurs
 * (AA sur le fond de l'app dans les deux thèmes). */
function labelColor(variant: ButtonVariant, disabled: boolean): string {
  if (variant === "primary") return disabled ? color.surInactif : color.surAction;
  if (disabled) return color.acier;
  return variant === "destructive" ? color.danger : color.encre;
}

const styles = themedStyles(() => ({
  base: { flexDirection: "row", alignItems: "center", justifyContent: "center", borderRadius: radius.button, borderCurve: "continuous" },
  regular: { minHeight: size.button, paddingHorizontal: space.lg, paddingVertical: space.sm },
  // Le texte seul : 44 pt sous le doigt, presque sans marge (il s'aligne sur le texte voisin).
  textRegular: { minHeight: size.touchTarget, paddingHorizontal: space.sm, paddingVertical: space.xs },
  compact: { minHeight: size.buttonCompact, paddingHorizontal: space.md, paddingVertical: space.xs },
  primary: { backgroundColor: color.action },
  primaryDisabled: { backgroundColor: color.inactif },
  secondary: { backgroundColor: color.pose },
  secondaryOnBlock: { backgroundColor: color.poseBloc },
  grayOnWater: { backgroundColor: color.eauPose },
  secondaryPlayer: { borderWidth: 1, borderColor: color.filet },
  fullWidth: { alignSelf: "stretch" },
  withSilk: { overflow: "hidden" },
  // Les deux côtés du libellé : la même place, prise seulement sur ce qu'il laisse.
  side: { flexGrow: 1, flexShrink: 1, flexBasis: 0, alignSelf: "stretch" },
  // Jusqu'au bord du bouton (ses marges comprises), à 8 pt du libellé.
  silkRoom: { position: "absolute", top: -space.sm, bottom: -space.sm, left: space.sm, right: -space.lg, alignItems: "flex-end" },
  silk: { flexGrow: 1, width: "100%", maxWidth: SILK_WIDTH, overflow: "hidden" },
  silkImage: { position: "absolute", top: 0, bottom: 0, left: 0, width: SILK_WIDTH },
  content: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.sm, flexShrink: 1 },
  contentCompact: { gap: 6 },
  trailing: { flexShrink: 0 },
  hidden: { opacity: 0 },
  label: { fontSize: font.button, lineHeight: lineHeight.button, fontWeight: weight.semibold, textAlign: "center", flexShrink: 1 },
  quiet: { paddingHorizontal: 0 },
  labelQuiet: { fontWeight: weight.regular, color: color.acier },
  labelCompact: { fontSize: font.secondary, lineHeight: lineHeight.secondary },
}));
