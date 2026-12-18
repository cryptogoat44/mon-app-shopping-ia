import type { ComponentType } from "react";
import { Text, View, useWindowDimensions } from "react-native";
import Svg, { Path } from "react-native-svg";
import { color, font, lineHeight, radius, space } from "@/theme/tokens";
import { surtitre } from "@/theme/surtitre";
import { t } from "@/i18n";
import { TagIcon, VideoIcon } from "@/components/icons";
import { isPlayerAvailable } from "@/lib/player-access";
import { contentWidth, overlineMaxScale, wordSafeMaxScale } from "@/lib/text-fit";
import { themedStyles } from "@/theme/themed-styles";

/** Un rond tracé à main levée, qui se chevauche : « entourez la pièce » (lot entourer la pièce). */
function LoopIcon({ size = 18, tint }: { size?: number; tint: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 18 18" fill="none">
      <Path d="M6.6 4.2A6.5 5 0 1 1 3.6 6.5C4.6 4 7.8 2.4 11.8 2.9" stroke={tint} strokeWidth={1.3} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

// Pause et capture, tracé autour de la pièce, boutique : une icône par étape.
const STEP_ICONS: ComponentType<{ size?: number; tint: string }>[] = [VideoIcon, LoopIcon, TagIcon];
/** Le rond de l'icône d'une étape (points). */
const STEP_ICON = 36;

/** Tant qu'aucune pièce n'a été spottée (lot « premier essai ») : le geste en
 * trois étapes, avec des icônes et du texte seulement — jamais d'image
 * d'exemple, ni de vraie recherche (chaque recherche coûte). */
export function HowItWorksCard() {
  // Plus grande taille du texte (retours du build 11, point 69) : le surtitre et chaque étape ne grandissent que tant que
  // chacun de leurs mots tient dans la carte (16 pt de marge et le filet ; l'icône de 36 et son écart de 16 à côté des
  // étapes). Aucun effet à la taille normale.
  const { width } = useWindowDimensions();
  const inner = contentWidth(width) - 2 * space.md - 2;
  return (
    <View style={styles.card}>
      <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={overlineMaxScale(t.firstTry.howItWorks.title, inner)}>
        {t.firstTry.howItWorks.title}
      </Text>
      {(isPlayerAvailable() ? t.player.howItWorksSteps(t.player.spot) : t.firstTry.howItWorks.steps(t.spotter.tilePhoto)).map((text, index) => {
        const Icon = STEP_ICONS[index] ?? TagIcon;
        return (
          <View key={index} style={styles.step} accessible accessibilityLabel={`${index + 1}. ${text}`}>
            <View style={styles.icon}>
              <Icon size={18} tint={color.vert} />
            </View>
            <Text style={styles.text} maxFontSizeMultiplier={wordSafeMaxScale(text, font.secondary, inner - STEP_ICON - space.md)}>
              {text}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = themedStyles(() => ({
  // Charte (R27) : UN rayon pour les cartes et encadrés (radius.card, 12 ; croquis 28).
  card: { marginTop: space.xxl - space.xs, borderWidth: 1, borderColor: color.filet, borderRadius: radius.card, borderCurve: "continuous", padding: space.md, gap: space.md },
  // Charte (R21) : la police éditoriale seulement pour les grands titres ; un titre de section prend le surtitre commun
  // (comme « Autres propositions » des résultats, croquis 10, et les sections des Messages).
  title: { ...surtitre, color: color.acier },
  step: { flexDirection: "row", alignItems: "center", gap: space.md },
  icon: { width: STEP_ICON, height: STEP_ICON, borderRadius: radius.full, borderWidth: 1, borderColor: color.filet, alignItems: "center", justifyContent: "center" },
  text: { flex: 1, fontSize: font.secondary, color: color.encre, lineHeight: lineHeight.secondary },
}));
