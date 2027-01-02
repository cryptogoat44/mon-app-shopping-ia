import { useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, Animated, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions, type StyleProp, type ViewStyle } from "react-native";
import { useInSheet } from "@/lib/in-sheet";
import { useLook } from "@/lib/on-night";
import { useOnWater } from "@/lib/on-water";
import { pressOnce } from "@/lib/press-lock";
import { EdgeSilk, SILK_KEPT } from "@/components/silk";
import { usePlayerScreen } from "@/lib/use-player-screen";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { PRESSED_SCALE, PRESS_MS, easing } from "@/theme/motion";
import { HOVERED_OPACITY, PRESSED_OPACITY } from "@/theme/pressed";
import { color, font, lineHeight, radius, size, space, weight, type Palette } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// LE bouton de l'app (charte d'homogénéité, règle R9 ; décision du 16 décembre 2026 tirée des croquis 9, 13, 16 et 25
// validés par le fondateur : « une application homogène, élégante… Je ne veux que tu rates aucun endroit »). Avant,
// chaque écran dessinait les siens : six hauteurs (32 à 56 pt), quatre rayons, des libellés de 13 à 17 pt.
// Version 6 : une capsule, un seul bouton noir par écran, aucun bouton au contour.
// - « primary » : plein, noir le jour, ivoire la nuit : UN par écran ; « tertiary » : le texte seul,
//   l'action suivante (16 demi-gras, 44 pt sous le doigt) ; « secondary » : la même capsule, gris plein ;
//   « destructive » : le texte seul, en rouge.
// - La soie du logo au bout du grand bouton principal (choix du fondateur, 25 décembre 2026 : « ça donnait du
//   caractère ») : jamais sous le libellé, jamais dans l'écran du lecteur (voir `Silk`). Sur toute la largeur
//   (`fullWidth`), sa place est gardée : un nom de boutique long se décale un peu à gauche, encore gris il a son filigrane
//   (fondateur, 26 décembre 2026 : « qu'il y ait bien ça partout »).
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
  /** Un reflet traverse sa soie, une fois, tant de millisecondes après son arrivée (« Voir chez … » d'un nouveau résultat). */
  glint?: number;
  /** Sans la soie : deux réponses côte à côte pèsent pareil, alors qu'elle ne tient qu'à côté du libellé le plus court. */
  plain?: boolean;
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
/** Le dernier cran ordinaire du texte agrandi d'iOS (1,353) ; au-delà, ceux d'accessibilité. */
const SILK_KEPT_MAX_SCALE = 1.36;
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
  glint,
  plain = false,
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
  // La soie du logo au bout droit des barres longues : bronze sur le bouton principal qui peut servir, ton sur ton sur le gris.
  const long = !plain && (!compact || fullWidth);
  const silk = !long ? null : variant === "primary" ? (disabled && !busy ? "ton" : "bronze") : variant === "secondary" ? "ton" : null;
  // Sa place est gardée sur toute la largeur, sauf quand le texte est très agrandi : les mots passent d'abord.
  const { fontScale } = useWindowDimensions();
  const silkKept = fullWidth && fontScale <= SILK_KEPT_MAX_SCALE;
  const textOnly = variant === "tertiary" || variant === "destructive";
  const { look, paint } = useLook(styles);
  const tint = labelColor(variant, disabled && !busy, paint);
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
        look.base,
        compact ? look.compact : textOnly ? look.textRegular : look.regular,
        variant === "primary" ? (disabled && !busy ? (onWater ? look.grayOnWater : look.primaryDisabled) : look.primary) : null,
        variant === "secondary" ? (inPlayer ? look.secondaryPlayer : onWater ? look.grayOnWater : ground === "block" || inSheet ? look.secondaryOnBlock : look.secondary) : null,
        silk ? look.withSilk : null,
        fullWidth ? look.fullWidth : null,
        quiet ? look.quiet : null,
        style,
        {
          opacity: press.interpolate({ inputRange: [0, 1], outputRange: [hovered ? HOVERED_OPACITY : 1, pressedOpacity] }),
          transform: [{ scale: press.interpolate({ inputRange: [0, 1], outputRange: [1, textOnly || reduceMotion || inPlayer ? 1 : PRESSED_SCALE] }) }],
        },
      ]}
    >
      {silk ? <View style={look.side} /> : null}
      {/* Occupé : le libellé reste là, invisible, et tient la largeur ; la roue se pose par-dessus. */}
      <View style={[look.content, compact ? look.contentCompact : null, busy ? look.hidden : null]}>
        {icon ? icon(tint) : null}
        <Text style={[look.label, compact ? look.labelCompact : null, { color: tint }, quiet ? look.labelQuiet : null]} numberOfLines={numberOfLines} maxFontSizeMultiplier={maxFontSizeMultiplier}>
          {label}
        </Text>
        {trailingIcon ? <View style={look.trailing}>{trailingIcon(tint)}</View> : null}
      </View>
      {silk ? <SideSilk tone={silk} compact={compact} kept={silkKept} glint={glint} /> : null}
      {busy ? <ActivityIndicator style={StyleSheet.absoluteFill} color={labelColor(variant, false, paint)} /> : null}
    </AnimatedPressable>
  );
}

/** La soie du logo au bout droit d'une barre (components/silk.tsx). Le libellé reste au centre, entre deux côtés égaux ; elle prend
 * la place qui reste à droite de lui. `kept` : 44 pt au moins lui sont gardés, et c'est le libellé qui se décale ; sinon un petit
 * bouton ou un très grand texte la raccourcissent, puis la font disparaître. */
function SideSilk({ tone, compact, kept, glint }: { tone: "bronze" | "ton"; compact: boolean; kept: boolean; glint?: number }) {
  const { look } = useLook(styles);
  return (
    <View style={[look.side, kept ? (compact ? look.sideKeptCompact : look.sideKept) : null]} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={[look.silkRoom, compact ? look.silkRoomCompact : null]}>
        <EdgeSilk tone={tone} glint={glint} />
      </View>
    </View>
  );
}

/** La couleur du libellé (et de l'icône, et de la roue). Désactivé : `surInactif` sur le fond plein, acier ailleurs
 * (AA sur le fond de l'app dans les deux thèmes). */
function labelColor(variant: ButtonVariant, disabled: boolean, paint: Readonly<Palette>): string {
  if (variant === "primary") return disabled ? paint.surInactif : paint.surAction;
  if (disabled) return paint.acier;
  return variant === "destructive" ? paint.danger : paint.encre;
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
  // 44 pt de soie, bord compris : les 8 pt après le libellé en plus, la marge du bouton en moins.
  sideKept: { minWidth: SILK_KEPT + space.sm - space.lg },
  sideKeptCompact: { minWidth: SILK_KEPT + space.sm - space.md },
  // Jusqu'au bord du bouton (ses marges comprises), à 8 pt du libellé.
  silkRoom: { position: "absolute", top: -space.sm, bottom: -space.sm, left: space.sm, right: -space.lg, alignItems: "flex-end" },
  silkRoomCompact: { top: -space.xs, bottom: -space.xs, right: -space.md },
  content: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.sm, flexShrink: 1 },
  contentCompact: { gap: 6 },
  trailing: { flexShrink: 0 },
  hidden: { opacity: 0 },
  label: { fontSize: font.button, lineHeight: lineHeight.button, fontWeight: weight.semibold, textAlign: "center", flexShrink: 1 },
  quiet: { paddingHorizontal: 0 },
  labelQuiet: { fontWeight: weight.regular, color: color.acier },
  labelCompact: { fontSize: font.secondary, lineHeight: lineHeight.secondary },
}));
