import { useRef } from "react";
import { Animated, Platform } from "react-native";
import { useRouter } from "expo-router";
import { space } from "@/theme/tokens";
import { duration, easing } from "@/theme/motion";
import { t } from "@/i18n";
import { FIRST_RUN_GUIDE_STEPS, trackFirstRunGuide } from "@/lib/first-run-guide";
import { EXAMPLE_ROUTE } from "@/lib/example-guide";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { Button } from "@/components/button";
import { GestureSteps, SHARE_STEPS } from "@/components/how-it-works";
import { SectionTitle } from "@/components/section-title";
import { themedStyles } from "@/theme/themed-styles";

// Guide de la première recherche (lot « recherche confiance »), montré une seule fois par appareil
// (lib/first-run-guide.ts), avec nos propres dessins (jamais une image ni une vidéo d'un tiers).
// Croquis 36 « Spotter le premier jour » (validé par le fondateur le 16 décembre 2026) :
// - les outils d'abord, toujours visibles : le guide se pose SOUS le champ du lien et les tuiles Vidéo, Photo et
//   Appareil photo, à la place de « Comment ça marche » (l'écran vide de Spotter), au lieu de les pousser hors de
//   l'écran (avant : une carte de 390 pt au-dessus d'eux ; sur un iPhone SE, les tuiles passaient sous la barre) ;
// - un bloc court, d'un coup : son titre, les trois étapes, et « Compris », le texte seul (R16 : une seule action, jamais un bouton plein dans un écran vide). Plus de pages
//   « Étape 1 sur 3 », « Suivant », « Passer » ;
// - les trois façons de commencer restent celles d'aujourd'hui (décision du fondateur du 16 décembre 2026) ;
// - « Compris » : la carte s'efface (fondu court commun), sans fondu avec « Réduire les animations ».
// Croquis 49 « Un exemple guidé au premier lancement » (validé par le fondateur le 16 décembre 2026) : le guide finit sur
// « Essayez sur cet exemple » (le bouton gris commun, jamais noir : R16), qui ouvre l'exemple (app/(app)/exemple.tsx :
// une photo où entourer une écharpe, puis un résultat préparé, sans recherche comptée ni lien). Le guide s'efface derrière
// lui comme avec « Compris » : au retour (« À vous »), Spotter montre ses trois façons d'entrer, sans le guide.
// Version 6 : posé sur la page, sans cadre ; les trois gestes ont le dessin de « Comment ça marche » (une icône nue et une
// phrase chacun, components/how-it-works.tsx) à la place du dessin de 72 pt ; « Compris » à la suite de l'exemple.
// Accessibilité : les icônes sont muettes ; le titre est un en-tête ; aucune hauteur fixe sur un texte (grandes tailles de
// texte de l'iPhone). Couleurs du thème : clair et sombre.

const useNativeDriver = Platform.OS !== "web";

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
    <Animated.View style={{ opacity }} testID="guide-premiere-recherche">
      <SectionTitle title={t.firstRunGuide.title} />
      <GestureSteps steps={steps} icons={SHARE_STEPS} numbered />
      <Button variant="secondary" label={t.exampleGuide.title} onPress={tryExample} accessibilityHint={t.exampleGuide.openHint} testID="guide-exemple" fullWidth style={styles.tryExample} />
      <Button variant="tertiary" label={t.firstRunGuide.done} onPress={close} accessibilityHint={t.firstRunGuide.doneHint} fullWidth style={styles.done} />
    </Animated.View>
  );
}

const styles = themedStyles(() => ({
  // « Essayez sur cet exemple » : le bouton gris, toute la largeur, un peu d'air sous les étapes ; « Compris » dessous.
  tryExample: { marginTop: space.page },
  done: { marginTop: space.xs },
}));
