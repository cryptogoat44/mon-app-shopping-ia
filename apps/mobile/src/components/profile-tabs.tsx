import { useEffect, useRef, useState, type ReactNode } from "react";
import { Animated, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import * as Haptics from "expo-haptics";
import { color, font, lineHeight, size, space, weight } from "@/theme/tokens";
import { REDUCED_FADE_MS, duration, easing } from "@/theme/motion";
import { pressedStyle } from "@/theme/pressed";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { themedStyles } from "@/theme/themed-styles";

// Les onglets du Profil (croquis 34 « Profil : onglets et premier jour », validé par le fondateur le 16 décembre 2026) :
// Mes achats · Lifestyle · Envies, sur toute la largeur, comme sur Instagram :
// - chaque onglet prend sa part de la largeur, 44 pt de haut au moins (R13 ; le texte agrandi le fait grandir, R20) ;
//   l'onglet ouvert est à l'encre, en demi-gras ; les autres en acier ;
// - un trait de 2 pt sous l'onglet ouvert, qui GLISSE vers le nouvel onglet (pilote natif, la courbe commune
//   theme/motion.ts) ; avec « Réduire les animations », il ne glisse pas : il paraît sous le nouvel onglet en fondu ;
// - un filet fin sous la rangée ;
// - VoiceOver : une rangée d'onglets (« tablist »), chaque onglet un « tab » avec son état « sélectionné » ; le site
//   reçoit role="tab" et aria-selected ;
// - changer d'onglet donne le petit toucher de la barre du bas (R17), jamais sur l'onglet déjà ouvert.
// Une marque après un libellé (`badge`, la pastille des nouveautés des Envies) reste cachée à VoiceOver : le nom lu de
// l'onglet (`accessibilityLabel`) la dit.

/** Le trait commence et finit à 24 pt des bords de son onglet (croquis 34). */
const UNDERLINE_INSET = space.lg;
const useNativeDriver = Platform.OS !== "web";

/** Sous quel onglet était le trait de chaque rangée (par son nom). Le Profil redessine son en-tête, onglets compris,
 * dans la liste de l'onglet choisi (une liste par onglet) : la rangée qui paraît part de là où était l'ancienne, et le
 * trait glisse quand même jusqu'au nouvel onglet. */
const lastIndexOf = new Map<string, number>();

export function ProfileTabs<V extends string>({
  label,
  options,
  value,
  onChange,
  testID,
}: {
  /** Le nom de la rangée pour VoiceOver (« Sections du profil »). */
  label: string;
  options: readonly { value: V; label: string; accessibilityLabel?: string; badge?: ReactNode }[];
  value: V;
  onChange: (value: V) => void;
  testID?: string;
}) {
  const reduceMotion = useReduceMotion();
  const [width, setWidth] = useState(0);
  const index = Math.max(0, options.findIndex((option) => option.value === value));
  const tabWidth = options.length > 0 ? width / options.length : 0;
  // Le trait : sa place (depuis le bord gauche de la rangée) et son opacité (le fondu de « Réduire les animations »).
  const x = useRef(new Animated.Value(0)).current;
  const opacity = useRef(new Animated.Value(1)).current;
  // La largeur d'onglet pour laquelle le trait a été posé : une nouvelle largeur le pose d'un coup, sans glisser.
  const placedFor = useRef(0);
  // Où va le trait (ou où il est) ; null après une animation interrompue.
  const heading = useRef<number | null>(null);
  const key = testID ?? label;

  useEffect(() => {
    if (tabWidth <= 0) return;
    const to = index * tabWidth;
    const before = lastIndexOf.get(key);
    lastIndexOf.set(key, index);
    if (placedFor.current !== tabWidth) {
      const fresh = placedFor.current === 0;
      placedFor.current = tabWidth;
      if (!fresh || before === undefined || before === index) {
        x.setValue(to);
        heading.current = to;
        return;
      }
      // Une rangée qui paraît juste après un changement d'onglet : le trait part de l'ancien onglet.
      x.setValue(before * tabWidth);
    }
    if (heading.current === to) return;
    heading.current = to;
    let animation: Animated.CompositeAnimation;
    if (reduceMotion) {
      // « Réduire les animations » : le trait est posé sous le nouvel onglet, et paraît en fondu.
      x.setValue(to);
      opacity.setValue(0);
      animation = Animated.timing(opacity, { toValue: 1, duration: REDUCED_FADE_MS, easing: easing.standard, useNativeDriver });
    } else {
      animation = Animated.timing(x, { toValue: to, duration: duration.standard, easing: easing.standard, useNativeDriver });
    }
    animation.start();
    return () => {
      animation.stop();
      heading.current = null;
    };
  }, [index, tabWidth, reduceMotion, x, opacity, key]);

  return (
    <View style={styles.row} onLayout={(event) => setWidth(event.nativeEvent.layout.width)} accessibilityRole="tablist" accessibilityLabel={label} testID={testID}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            aria-selected={selected}
            accessibilityLabel={option.accessibilityLabel ?? option.label}
            onPress={() => {
              if (selected) return;
              if (Platform.OS === "ios") Haptics.selectionAsync().catch(() => {});
              onChange(option.value);
            }}
            style={({ pressed }) => [styles.tab, pressed && !selected ? pressedStyle : null]}
          >
            <Text style={[styles.label, selected ? styles.labelActive : null]}>{option.label}</Text>
            {option.badge ? (
              <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                {option.badge}
              </View>
            ) : null}
          </Pressable>
        );
      })}
      {tabWidth > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[styles.underline, { width: Math.max(0, tabWidth - 2 * UNDERLINE_INSET), opacity, transform: [{ translateX: x }] }]}
        />
      ) : null}
    </View>
  );
}

const styles = themedStyles(() => ({
  row: { flexDirection: "row", borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.filet },
  tab: { flex: 1, minHeight: size.touchTarget, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.xs, paddingHorizontal: space.xs, paddingVertical: space.xs },
  label: { flexShrink: 1, fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.medium, color: color.acier, textAlign: "center" },
  labelActive: { fontWeight: weight.semibold, color: color.encre },
  // Le trait de 2 pt, bouts arrondis, posé sur le filet ; il se déplace (translateX), sa largeur suit celle d'un onglet.
  underline: { position: "absolute", bottom: 0, left: UNDERLINE_INSET, height: 2, borderRadius: 1, backgroundColor: color.encre },
}));
