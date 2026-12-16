import { View } from "react-native";
import Svg, { Defs, Ellipse, G, Path, RadialGradient, Rect, Stop } from "react-native-svg";
import { color } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";
import { WELCOME_VISUAL_HEIGHT } from "@/lib/welcome-layout";

// Image du premier écran (build 11, croquis 16 « Premier écran », validé par le fondateur le 14 décembre 2026) :
// trois tuiles arrondies empilées, celle de devant montre une pièce (un sac) entourée d'un trait fin doré — le geste
// de l'app. Dessinée ici (react-native-svg), sans fichier d'image, avec les couleurs du thème : en sombre, la tuile de
// devant est ivoire sur des tuiles brunes (le croquis) ; en clair, elle est à l'encre sur des tuiles claires.
// L'or est celui du logo (`dorure`), comme le « + » de la barre du bas. Purement décorative : VoiceOver la saute.

/** Le dessin, dans ce repère ; l'image se réduit d'un bloc (mêmes proportions) quand la hauteur manque. */
const VIEW_BOX = "-12 -4 324 244";
const HEIGHT = WELCOME_VISUAL_HEIGHT;
const MAX_WIDTH = 324;

/** L'ombre douce sous la tuile de devant : une ellipse qui s'efface vers ses bords (dégradé), en partie cachée par la tuile. */
const SHADOW_ID = "ombre-tuile-bienvenue";

/** `height` : la hauteur que lui laisse le premier écran, mesurée (lib/welcome-layout.ts) ; l'écran défile, l'image ne
 * cède plus sa hauteur d'elle-même. Sans elle : la hauteur du dessin, cédée sur un écran fixe. */
export function WelcomeVisual({ height }: { height?: number } = {}) {
  return (
    <View style={[styles.visual, height === undefined ? null : { height, flexBasis: height }]} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
      <Svg width="100%" height="100%" viewBox={VIEW_BOX}>
        <Defs>
          <RadialGradient id={SHADOW_ID} cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={color.ombre} stopOpacity={0.3} />
            <Stop offset="1" stopColor={color.ombre} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect x={0} y={40} width={130} height={190} rx={16} fill={color.filet} transform="rotate(-6 65 135)" />
        {/* Bordée d'un filet : en clair, la plinthe se distingue à peine du fond. */}
        <Rect x={170} y={30} width={130} height={190} rx={16} fill={color.plinthe} stroke={color.filet} strokeWidth={1} transform="rotate(6 235 125)" />
        <Ellipse cx={150} cy={214} rx={100} ry={24} fill={`url(#${SHADOW_ID})`} />
        <Rect x={75} y={0} width={150} height={220} rx={18} fill={color.encre} />
        {/* La pièce, posée au milieu de la tuile, à la couleur d'un signe sur un fond plein. */}
        <G transform="translate(102 62) scale(0.8)">
          <Path d="M30 48h60l-6 52H36z" fill={color.blanc} />
          <Path d="M45 48c0-12 6-20 15-20s15 8 15 20" fill="none" stroke={color.blanc} strokeWidth={4} />
          <Rect x={54} y={60} width={12} height={7} rx={2} fill={color.dorure} />
        </G>
        {/* Le trait qui l'entoure, à main levée. */}
        <Path
          d="M30 120c-6-34 22-58 50-56 30 2 44 26 40 52-4 30-34 44-60 38-18-4-28-16-30-30"
          transform="translate(75 0)"
          fill="none"
          stroke={color.dorure}
          strokeWidth={3}
          strokeLinecap="round"
        />
      </Svg>
    </View>
  );
}

const styles = themedStyles(() => ({
  // Haute de 244 pt ; sur un petit écran (iPhone SE), elle cède sa hauteur la première, jusqu'à la moitié.
  visual: { width: "100%", maxWidth: MAX_WIDTH, flexBasis: HEIGHT, flexShrink: 1, minHeight: HEIGHT / 2 },
}));
