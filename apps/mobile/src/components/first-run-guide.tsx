import { useRef } from "react";
import { Animated, Platform, StyleSheet, Text, View } from "react-native";
import Svg, { Path, Rect } from "react-native-svg";
import { useRouter } from "expo-router";
import { color, font, lineHeight, radius, serifFont, serifLineHeight, space } from "@/theme/tokens";
import { duration, easing } from "@/theme/motion";
import { t } from "@/i18n";
import { FIRST_RUN_GUIDE_STEPS, trackFirstRunGuide } from "@/lib/first-run-guide";
import { EXAMPLE_ROUTE } from "@/lib/example-guide";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { Button } from "@/components/button";
import { themedStyles } from "@/theme/themed-styles";

// Guide de la première recherche (lot « recherche confiance »), montré une seule fois par appareil
// (lib/first-run-guide.ts), avec nos propres dessins (jamais une image ni une vidéo d'un tiers).
// Croquis 36 « Spotter le premier jour » (validé par le fondateur le 16 décembre 2026) :
// - les outils d'abord, toujours visibles : le guide se pose SOUS le champ du lien et les tuiles Vidéo, Photo et
//   Appareil photo, à la place de « Comment ça marche » (l'écran vide de Spotter), au lieu de les pousser hors de
//   l'écran (avant : une carte de 390 pt au-dessus d'eux ; sur un iPhone SE, les tuiles passaient sous la barre) ;
// - une carte courte, d'un coup : son titre, les trois étapes numérotées (le dessin de 72 pt à côté de la première),
//   et « Compris », le texte seul (R16 : une seule action, jamais un bouton plein dans un écran vide). Plus de pages
//   « Étape 1 sur 3 », « Suivant », « Passer » ;
// - les trois façons de commencer restent celles d'aujourd'hui (décision du fondateur du 16 décembre 2026) ;
// - « Compris » : la carte s'efface (fondu court commun), sans fondu avec « Réduire les animations ».
// Croquis 49 « Un exemple guidé au premier lancement » (validé par le fondateur le 16 décembre 2026) : le guide finit sur
// « Essayez sur cet exemple » (le bouton encadré commun, jamais plein : R16), qui ouvre l'exemple (app/(app)/exemple.tsx :
// un dessin de l'app à entourer, puis un résultat préparé, sans recherche comptée ni lien). La carte s'efface derrière
// lui comme avec « Compris » : au retour (« À vous »), Spotter montre ses trois façons d'entrer, sans le guide.
// Accessibilité : le dessin, décoratif, est caché à VoiceOver ; le titre est un en-tête ; aucune hauteur fixe sur un
// texte (grandes tailles de texte de l'iPhone). Couleurs du thème : clair et sombre.

const ART = 72;
const useNativeDriver = Platform.OS !== "web";

/** 1. Partager depuis TikTok ou Instagram, ou coller le lien : un téléphone qui lit une vidéo, la flèche du partage, un
 * maillon (dessiné dans un repère de 160 × 100, posé au milieu de la vignette de 72 pt). */
function ShareArt() {
  return (
    <Svg width={ART} height={ART} viewBox="0 0 160 100" fill="none">
      <Rect x={28} y={6} width={46} height={88} rx={9} stroke={color.encre} strokeWidth={2} />
      <Rect x={34} y={16} width={34} height={62} rx={3} fill={color.porcelaine} />
      <Path d="M46 37l14 10-14 10z" fill={color.encre} />
      <Path d="M45 86h12" stroke={color.encre} strokeWidth={2} strokeLinecap="round" />
      <Path d="M82 42c14-14 30-16 42-6" stroke={color.vert} strokeWidth={2} strokeLinecap="round" />
      <Path d="M117 30l8 6-9 4" stroke={color.vert} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Rect x={96} y={60} width={24} height={12} rx={6} stroke={color.vert} strokeWidth={2} />
      <Rect x={112} y={68} width={24} height={12} rx={6} stroke={color.vert} strokeWidth={2} />
    </Svg>
  );
}

export function FirstRunGuide({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const reduceMotion = useReduceMotion();
  const opacity = useRef(new Animated.Value(1)).current;
  // Un seul « Compris » compte (un double toucher pendant le fondu ne ferme pas deux fois).
  const closing = useRef(false);
  const steps = t.firstRunGuide.steps;

  // Mesure du parcours : le guide lu jusqu'au bout (lib/first-run-guide.ts) ; puis l'accueil le retire.
  function close() {
    if (closing.current) return;
    closing.current = true;
    trackFirstRunGuide("finished", FIRST_RUN_GUIDE_STEPS - 1);
    if (reduceMotion) return onClose();
    Animated.timing(opacity, { toValue: 0, duration: duration.quick, easing: easing.standard, useNativeDriver }).start(() => onClose());
  }

  // Croquis 49 : l'exemple s'ouvre, et le guide se termine comme avec « Compris » (compté une seule fois).
  function tryExample() {
    if (closing.current) return;
    router.push(EXAMPLE_ROUTE);
    close();
  }

  return (
    <Animated.View style={[styles.card, { opacity }]} testID="guide-premiere-recherche">
      <Text style={styles.title} accessibilityRole="header">
        {t.firstRunGuide.title}
      </Text>
      {steps.map((text, index) => (
        <View key={index} style={index === 0 ? styles.firstStep : null}>
          {index === 0 ? (
            <View style={styles.art} accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
              <ShareArt />
            </View>
          ) : null}
          <Text style={styles.stepText}>{`${index + 1}. ${text}`}</Text>
        </View>
      ))}
      <Button variant="secondary" label={t.exampleGuide.title} onPress={tryExample} accessibilityHint={t.exampleGuide.openHint} testID="guide-exemple" style={styles.tryExample} />
      <Button variant="tertiary" label={t.firstRunGuide.done} onPress={close} accessibilityHint={t.firstRunGuide.doneHint} style={styles.done} />
    </Animated.View>
  );
}

const styles = themedStyles(() => ({
  // Charte (R27) : le rayon des encadrés ; un filet fin, sans fond (comme « Comment ça marche », à la même place).
  card: {
    marginTop: space.xl,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.filet,
    borderRadius: radius.card,
    borderCurve: "continuous",
    paddingHorizontal: space.md,
    paddingTop: space.md,
    paddingBottom: space.xs,
    gap: space.sm + space.xs,
  },
  // Charte (R21) : la police éditoriale pour le titre d'un écran vide (comme components/empty-state.tsx), à gauche.
  title: { fontFamily: serifFont, fontWeight: "500", fontSize: font.title, lineHeight: serifLineHeight.title, color: color.encre },
  firstStep: { flexDirection: "row", alignItems: "center", gap: space.sm + space.xs },
  // La vignette du dessin : le rayon de toutes les vignettes (R27), le fond des tuiles.
  art: { width: ART, height: ART, borderRadius: radius.thumb, borderCurve: "continuous", backgroundColor: color.plinthe, alignItems: "center", justifyContent: "center" },
  stepText: { flexShrink: 1, fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.encre },
  // « Essayez sur cet exemple » : toute la largeur de la carte, un peu d'air au-dessus des étapes.
  tryExample: { marginTop: space.xs },
  // Le texte seul du bouton commun, aligné sur le bord du texte.
  done: { alignSelf: "flex-start", marginLeft: -space.sm },
}));
