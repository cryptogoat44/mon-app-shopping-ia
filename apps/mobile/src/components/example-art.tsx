import { StyleSheet, View } from "react-native";
import Svg, { Circle, Ellipse, Path, Rect } from "react-native-svg";
import { EXAMPLE_IMAGE } from "@/lib/example-guide";
import { color, radius } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Les dessins de l'exemple guidé (croquis 49) et des cartes qui apprennent un geste (croquis 50), validés par le
// fondateur le 16 décembre 2026. Aucune photo : le dépôt n'en a aucune qui appartienne à l'app et convienne (seulement
// des icônes et des logos), et jamais une image d'un tiers. Le « look » est donc dessiné ici, avec les couleurs du thème
// (clair et sombre), en « noir et ivoire » comme toute l'app (lot « couleurs et logo » : le vert et l'or de la marque
// restent au « + » de la barre du bas et à l'image du premier écran, tests/couleurs-et-logo.test.ts). Le sac est celui
// de l'image du premier écran (components/welcome-visual.tsx), à l'encre : la pièce la plus contrastée du dessin.
// Une vraie photo de l'app pourra remplacer ExampleLookArt plus tard, au même repère (lib/example-guide.json : la
// taille de l'image et la place du sac).
// Repère : 300 × 380 points ; le sac occupe x 184 → 236, y 149 → 232 (example-guide.json, « piece », avec sa marge).

const LOOK_BOX = `0 0 ${EXAMPLE_IMAGE.width} ${EXAMPLE_IMAGE.height}`;

/** Le sac seau : anse, corps, liseré et fermoir découpés dans la couleur du fond. Dessiné dans le repère du look. */
function Bag() {
  return (
    <>
      <Path d="M192 170 Q210 128 228 170" stroke={color.encre} strokeWidth={4} strokeLinecap="round" fill="none" />
      <Path d="M184 170 H236 L232 226 Q210 234 188 226 Z" fill={color.encre} />
      <Path d="M186 176 H234" stroke={color.plinthe} strokeWidth={1.5} strokeLinecap="round" />
      <Rect x={204} y={184} width={12} height={7} rx={2} fill={color.plinthe} />
    </>
  );
}

/** Le look de l'exemple : une silhouette en manteau sur un fond de studio, un sac à la main. Remplit son parent
 * (le cadre où l'on entoure a déjà la forme du repère). Décoratif : le nom est donné par la couche du tracé. */
export function ExampleLookArt() {
  return (
    <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" viewBox={LOOK_BOX} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Rect x={0} y={0} width={EXAMPLE_IMAGE.width} height={EXAMPLE_IMAGE.height} fill={color.plinthe} />
      {/* Le sol du studio et l'ombre sous les pieds. */}
      <Rect x={0} y={300} width={EXAMPLE_IMAGE.width} height={EXAMPLE_IMAGE.height - 300} fill={color.filet} opacity={0.55} />
      <Ellipse cx={140} cy={334} rx={50} ry={6} fill={color.filet} />
      {/* Jambes et chaussures. */}
      <Rect x={120} y={246} width={13} height={84} rx={5} fill={color.acierSurPlinthe} />
      <Rect x={147} y={246} width={13} height={84} rx={5} fill={color.acierSurPlinthe} />
      <Ellipse cx={127} cy={331} rx={12} ry={5} fill={color.encre} />
      <Ellipse cx={154} cy={331} rx={12} ry={5} fill={color.encre} />
      {/* Bras gauche, le long du manteau ; bras droit, qui tient l'anse du sac. */}
      <Path d="M110 108 Q98 150 102 200" stroke={color.acier} strokeWidth={14} strokeLinecap="round" fill="none" />
      <Path d="M170 106 Q188 128 199 150" stroke={color.acier} strokeWidth={14} strokeLinecap="round" fill="none" />
      {/* Le manteau : épaules arrondies ; le col en V, la ceinture et le bas de la fente découpés dans le fond. */}
      <Path d="M108 106 Q110 94 122 92 L158 92 Q170 94 172 106 L180 248 Q140 256 100 248 Z" fill={color.acier} />
      <Path d="M126 93 L140 120 L154 93" stroke={color.plinthe} strokeWidth={1.5} strokeLinejoin="round" fill="none" />
      <Path d="M106 162 H174" stroke={color.plinthe} strokeWidth={2.5} />
      <Path d="M140 212 V250" stroke={color.plinthe} strokeWidth={1.5} />
      {/* Cou et tête. */}
      <Rect x={133} y={80} width={14} height={14} rx={4} fill={color.acierSurPlinthe} />
      <Circle cx={140} cy={62} r={20} fill={color.acierSurPlinthe} />
      <Bag />
    </Svg>
  );
}

/** Le sac seul, en grand : l'image de la « meilleure proposition » du résultat préparé. Décoratif (le nom de la pièce
 * suit, écrit). */
export function ExampleBagArt() {
  return (
    <Svg width="100%" height="100%" viewBox="174 120 72 120" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Bag />
    </Svg>
  );
}

/** La tuile de l'app dans une feuille de partage dessinée (croquis 50) : une tuile pleine à l'encre, le rond tracé à
 * main levée du geste de l'app (« entourez la pièce », comme components/how-it-works.tsx). Ni le logo de l'app (son
 * vert et son or restent au « + » de la barre), ni celui d'une autre app. */
export function AppTileMark({ size }: { size: number }) {
  return (
    <View style={[styles.tile, { width: size, height: size }]}>
      <Svg width={size * 0.6} height={size * 0.6} viewBox="0 0 18 18" fill="none">
        <Path d="M6.6 4.2A6.5 5 0 1 1 3.6 6.5C4.6 4 7.8 2.4 11.8 2.9" stroke={color.blanc} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
    </View>
  );
}

const styles = themedStyles(() => ({
  // Le rayon des vignettes (R27) ; plein à l'encre, comme un bouton principal (le signe en `blanc` du thème).
  tile: { borderRadius: radius.thumb, borderCurve: "continuous", backgroundColor: color.encre, alignItems: "center", justifyContent: "center" },
}));
