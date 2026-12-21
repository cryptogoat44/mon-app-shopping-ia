import { useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { pressOnce } from "@/lib/press-lock";
import { HOVERED_OPACITY, PRESSED_OPACITY, type PressableWebState } from "@/theme/pressed";
import { color, font, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// LE bouton de l'app (charte d'homogénéité, règle R9 ; décision du 16 décembre 2026 tirée des croquis 9, 13, 16 et 25
// validés par le fondateur : « une application homogène, élégante… Je ne veux que tu rates aucun endroit »). Avant,
// chaque écran dessinait les siens : six hauteurs (32 à 56 pt), quatre rayons, des libellés de 13 à 17 pt.
// - « primary » : plein, à l'encre (l'accent), libellé blanc du thème ; « secondary » : même forme, un filet autour ;
//   « tertiary » : le texte seul (un lien d'action, 44 pt sous le doigt) ; « destructive » : le texte seul, en rouge.
// - Taille « regular » : 50 pt de haut au moins, 16 pt demi-gras ; « compact » (les rangées : « Suivre »,
//   « Message ») : 36 pt dessinés, 44 pt sous le doigt, 15 pt demi-gras. Rayon `radius.md` (10), courbe continue.
// - Hauteurs minimales : le texte agrandi (« Texte plus grand » d'iOS) fait grandir le bouton et passe à la ligne (R20).
// - Occupé (`loading`, ou l'action qui rend une promesse) : une roue À LA PLACE du libellé, le bouton garde sa largeur,
//   ne se touche plus, et le dit à VoiceOver (busy) ; jamais deux départs (lib/press-lock.ts, R25).
// - Désactivé : il en a l'air (fond `inactif`, ou libellé acier) et le dit à VoiceOver (disabled, R23).
// - Touché : il pâlit (le sien, plus doux sur un fond plein ; le texte seul prend l'appui commun, theme/pressed.ts).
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
  /** Occupé : la roue à la place du libellé, même largeur, plus touchable. */
  loading?: boolean;
  disabled?: boolean;
  /** Une icône devant le libellé, dessinée de la couleur donnée (celle du libellé). */
  icon?: (tint: string) => ReactNode;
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
/** Un bouton plein ou encadré touché : il pâlit moins qu'un texte seul (le fond reste lisible). */
const PRESSED_SHAPE_OPACITY = 0.8;

export function Button({
  label,
  onPress,
  onPressIn,
  variant = "primary",
  size: buttonSize = "regular",
  loading = false,
  disabled = false,
  icon,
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
  const textOnly = variant === "tertiary" || variant === "destructive";
  const tint = labelColor(variant, disabled && !busy);
  return (
    <Pressable
      onPress={() => {
        if (!busy && !disabled) pressOnce(lock, onPress, setPending);
      }}
      onPressIn={onPressIn}
      disabled={disabled || busy}
      hitSlop={compact ? COMPACT_HIT_SLOP : undefined}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: disabled || busy, busy }}
      // Le site ne lit pas accessibilityState (react-native-web) : « occupé » passe par aria-busy. « Déplié » passe par
      // aria-expanded, que React Native joint aussi à l'état lu par VoiceOver sur l'iPhone.
      aria-busy={busy}
      aria-expanded={expanded}
      testID={testID}
      style={({ pressed, hovered }: PressableWebState) => [
        styles.base,
        compact ? styles.compact : textOnly ? styles.textRegular : styles.regular,
        variant === "primary" ? (disabled && !busy ? styles.primaryDisabled : styles.primary) : null,
        variant === "secondary" ? styles.secondary : null,
        fullWidth ? styles.fullWidth : null,
        style,
        pressed ? (textOnly ? styles.pressedText : styles.pressedShape) : null,
        hovered && !pressed ? styles.hovered : null,
      ]}
    >
      {/* Occupé : le libellé reste là, invisible, et tient la largeur ; la roue se pose par-dessus. */}
      <View style={[styles.content, busy ? styles.hidden : null]}>
        {icon ? icon(tint) : null}
        <Text style={[styles.label, compact ? styles.labelCompact : null, { color: tint }]} numberOfLines={numberOfLines} maxFontSizeMultiplier={maxFontSizeMultiplier}>
          {label}
        </Text>
      </View>
      {busy ? <ActivityIndicator style={StyleSheet.absoluteFill} color={labelColor(variant, false)} /> : null}
    </Pressable>
  );
}

/** La couleur du libellé (et de l'icône, et de la roue). Désactivé : `surInactif` sur le fond plein, acier ailleurs
 * (AA sur le fond de l'app dans les deux thèmes). */
function labelColor(variant: ButtonVariant, disabled: boolean): string {
  if (variant === "primary") return disabled ? color.surInactif : color.blanc;
  if (disabled) return color.acier;
  return variant === "destructive" ? color.danger : color.encre;
}

const styles = themedStyles(() => ({
  base: { flexDirection: "row", alignItems: "center", justifyContent: "center", borderRadius: radius.md, borderCurve: "continuous" },
  regular: { minHeight: size.button, paddingHorizontal: space.lg, paddingVertical: space.sm },
  // Le texte seul : 44 pt sous le doigt, presque sans marge (il s'aligne sur le texte voisin).
  textRegular: { minHeight: size.touchTarget, paddingHorizontal: space.sm, paddingVertical: space.xs },
  compact: { minHeight: size.buttonCompact, paddingHorizontal: space.md, paddingVertical: space.xs },
  primary: { backgroundColor: color.vert },
  primaryDisabled: { backgroundColor: color.inactif },
  secondary: { borderWidth: 1, borderColor: color.filet },
  fullWidth: { alignSelf: "stretch" },
  content: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.sm, flexShrink: 1 },
  hidden: { opacity: 0 },
  label: { fontSize: font.button, lineHeight: lineHeight.button, fontWeight: weight.semibold, textAlign: "center", flexShrink: 1 },
  labelCompact: { fontSize: font.secondary, lineHeight: lineHeight.secondary },
  pressedShape: { opacity: PRESSED_SHAPE_OPACITY },
  pressedText: { opacity: PRESSED_OPACITY },
  hovered: { opacity: HOVERED_OPACITY },
}));
