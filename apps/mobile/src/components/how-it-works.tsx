import type { ComponentType } from "react";
import { Text, View, useWindowDimensions } from "react-native";
import Svg, { Path } from "react-native-svg";
import { color, font, lineHeight, space } from "@/theme/tokens";
import { t } from "@/i18n";
import { iconStroke, ShareIcon, TagIcon, VideoIcon } from "@/components/icons";
import { SectionTitle } from "@/components/section-title";
import { isPlayerAvailable } from "@/lib/player-access";
import { contentWidth, wordSafeMaxScale } from "@/lib/text-fit";
import { themedStyles } from "@/theme/themed-styles";

// Version 6 : « Comment ça marche » et le guide du premier jour (components/first-run-guide.tsx) ont le même dessin : le
// titre d'une partie, puis trois gestes, une icône nue et une phrase chacun, posés sur la page, sans cadre ni rond.

type StepIcon = ComponentType<{ size?: number; tint: string }>;

/** Un trait à main levée, qui se chevauche : « entourez la pièce » (lot entourer la pièce). */
export function LoopIcon({ size = 24, tint }: { size?: number; tint: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 18 18" fill="none">
      <Path d="M6.6 4.2A6.5 5 0 1 1 3.6 6.5C4.6 4 7.8 2.4 11.8 2.9" stroke={tint} strokeWidth={iconStroke(size, 18)} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

/** Une icône par geste : la vidéo (en pause, ou à partager), le tracé autour de la pièce, la boutique. */
export const PAUSE_STEPS: readonly StepIcon[] = [VideoIcon, LoopIcon, TagIcon];
export const SHARE_STEPS: readonly StepIcon[] = [ShareIcon, LoopIcon, TagIcon];
const STEP_ICON = 24;

/** Trois gestes l'un sous l'autre. VoiceOver lit « 1. … », « 2. … ». */
export function GestureSteps({ steps, icons }: { steps: readonly string[]; icons: readonly StepIcon[] }) {
  // Plus grande taille du texte (retours du build 11, point 69) : chaque mot reste entier à côté de son icône.
  const { width } = useWindowDimensions();
  const room = contentWidth(width) - STEP_ICON - space.md;
  return (
    <View style={styles.steps}>
      {steps.map((text, index) => {
        const Icon = icons[index] ?? TagIcon;
        return (
          <View key={index} style={styles.step} accessible accessibilityLabel={`${index + 1}. ${text}`}>
            <Icon size={STEP_ICON} tint={color.encre} />
            <Text style={styles.text} maxFontSizeMultiplier={wordSafeMaxScale(text, font.secondary, room)}>
              {text}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

/** Tant qu'aucune pièce n'a été spottée (lot « premier essai ») : le geste en
 * trois étapes, avec des icônes et du texte seulement — jamais d'image
 * d'exemple, ni de vraie recherche (chaque recherche coûte). */
export function HowItWorksCard() {
  const steps = isPlayerAvailable() ? t.player.howItWorksSteps(t.player.spot) : t.firstTry.howItWorks.steps(t.spotter.tilePhoto);
  return (
    <View>
      <SectionTitle title={t.firstTry.howItWorks.title} />
      <GestureSteps steps={steps} icons={PAUSE_STEPS} />
    </View>
  );
}

const styles = themedStyles(() => ({
  steps: { gap: space.md },
  // L'icône en face de la première ligne de sa phrase.
  step: { flexDirection: "row", alignItems: "flex-start", gap: space.md },
  text: { flex: 1, marginTop: (STEP_ICON - lineHeight.secondary) / 2, fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.encre },
}));
