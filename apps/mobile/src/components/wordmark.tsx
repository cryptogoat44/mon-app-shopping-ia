import { useEffect, useState } from "react";
import { Animated, Platform, StyleSheet, Text, View } from "react-native";
import { APP_NAME_DISPLAY, APP_WORDMARK } from "@/constants/brand";
import { wordmarkMetrics, type WordmarkSize } from "@/lib/wordmark";
import { color, serifFont } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";
import { easing, water } from "@/theme/motion";
import { afterOpening } from "@/lib/opening";
import { useReduceMotion } from "@/lib/use-reduce-motion";

// Mot-symbole de l'app (logo « Maison », choisi par le fondateur le
// 2026-11-17) : le nom en capitales très espacées, dans la police éditoriale.
// Le nom n'est jamais écrit ici : il vient de constants/brand.ts (MARQUE.md).
//
// Lu à voix haute, c'est le nom tel qu'on le prononce : sans libellé,
// VoiceOver épellerait les capitales une à une. `heading` : le mot est le
// titre de l'écran (écran Bienvenue) ; sinon il est annoncé comme une image
// qui porte ce nom, la façon d'annoncer un logo sur l'iPhone comme sur le site.
//
// `maxFontSizeMultiplier` : avec les grandes tailles de texte de l'iPhone
// (réglage Accessibilité), les capitales grossissent mais pas l'espace entre
// elles ; au-delà de 1,25 fois, le mot ne tient plus sur une ligne d'un écran
// de 320 points et l'iPhone le couperait en deux (« SPOTT » / « O »).

const METRICS = {
  large: wordmarkMetrics("large", APP_WORDMARK.length),
  small: wordmarkMetrics("small", APP_WORDMARK.length),
} as const;

const MAX_FONT_SIZE_MULTIPLIER = 1.25;

/** Le mot est déjà sorti de sa ligne depuis que l'app est ouverte. Gardé hors du composant : changer de langue ou de thème
 * remonte tous les écrans (lib/preferences-context.tsx), et le mot ne doit pas recommencer. */
let alreadyRisen = false;

// `rising` (version 9, écran Bienvenue) : les capitales sortent de leur ligne l'une après l'autre, une seule fois, comme
// le « S » du logo sort de l'eau, puis redeviennent un seul mot ; « Réduire les animations » : le mot est là d'emblée.
// `onWater` : sur l'ivoire de l'accueil, la couleur du « S » du logo.
export function Wordmark({ size = "large", heading = false, rising = false, onWater = false }: { size?: WordmarkSize; heading?: boolean; rising?: boolean; onWater?: boolean }) {
  const reduceMotion = useReduceMotion();
  const [risen, setRisen] = useState(() => alreadyRisen);
  if (rising && !risen && !reduceMotion) return <RisingWordmark size={size} heading={heading} onWater={onWater} onRisen={() => setRisen(true)} />;
  return (
    <Text
      style={[styles.mark, METRICS[size], onWater ? styles.onWater : null]}
      maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
      accessibilityRole={heading ? "header" : "image"}
      accessibilityLabel={APP_NAME_DISPLAY}
    >
      {APP_WORDMARK}
    </Text>
  );
}

const useNativeDriver = Platform.OS !== "web";
const nothing = () => {};

/** Le nom sous le « S », dans l'ouverture d'un membre connecté (components/opening.tsx) : le même mouvement qu'à l'accueil, quand
 * le film le dit (`play`). Il ne compte pas comme joué : l'accueil, après une déconnexion, garde le sien. */
export function OpeningWordmark({ play }: { play: boolean }) {
  return <RisingWordmark size="large" heading={false} onWater onRisen={nothing} play={play} />;
}

/** `play` absent : il part à la fin de l'ouverture, ou tout de suite si aucune ne joue. */
function RisingWordmark({ size, heading, onWater, onRisen, play }: { size: WordmarkSize; heading: boolean; onWater: boolean; onRisen: () => void; play?: boolean }) {
  const letters = [...APP_WORDMARK];
  const { paddingLeft, ...metrics } = METRICS[size];
  const [rises] = useState(() => letters.map(() => new Animated.Value(0)));
  useEffect(() => {
    if (play === false) return;
    const rise = Animated.stagger(
      water.letterStep,
      rises.map((value) => Animated.timing(value, { toValue: 1, duration: water.letter, easing: easing.standard, useNativeDriver }))
    );
    const start = () => rise.start(({ finished }) => finished && onRisen());
    const cancel = play
      ? nothing
      : afterOpening(() => {
          alreadyRisen = true;
          start();
        });
    if (play) start();
    return () => {
      cancel();
      rise.stop();
    };
  }, [play]);
  return (
    <View accessible accessibilityRole={heading ? "header" : "image"} accessibilityLabel={APP_NAME_DISPLAY} style={[layout.letters, { paddingLeft }]}>
      {letters.map((letter, index) => (
        <View key={index} style={layout.letter}>
          <Animated.Text
            style={[styles.mark, metrics, onWater ? styles.onWater : null, { opacity: rises[index], transform: [{ translateY: rises[index]!.interpolate({ inputRange: [0, 1], outputRange: [metrics.lineHeight * 0.8, 0] }) }] }]}
            maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
          >
            {letter}
          </Animated.Text>
        </View>
      ))}
    </View>
  );
}

const layout = StyleSheet.create({
  letters: { flexDirection: "row", justifyContent: "center" },
  letter: { overflow: "hidden" },
});

// Couleur du texte principal : clair sur sombre, sombre sur clair, selon le thème.
const styles = themedStyles(() => ({
  mark: { fontFamily: serifFont, fontWeight: "500", color: color.encre, textAlign: "center" },
  onWater: { color: color.eauMot },
}));
