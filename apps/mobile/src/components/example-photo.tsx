import { Text, View, useWindowDimensions } from "react-native";
import { Image } from "expo-image";
import { t } from "@/i18n";
import { FadeInImage } from "@/components/fade-in-image";
import { PhotoEdge } from "@/components/photo-edge";
import { EXAMPLE_PIECE } from "@/lib/example-guide";
import { PAIR_JOINT, seenPair } from "@/lib/seen-pair";
import { contentWidth } from "@/lib/text-fit";
import { color, font, lineHeight, radius, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Version 6 : l'exemple guidé (app/(app)/exemple.tsx) montre une vraie photo, plus une silhouette dessinée : une
// écharpe à carreaux nouée sur un mannequin, une seule photo, ni montée ni retouchée ; aucune marque, aucun visage, aucun
// réseau. Même repère que le dessin (300 × 380 ; la place de l'écharpe : lib/example-guide.json).
// Photo : Martha W McQuade, CC BY 2.0 (à créditer, ou à remplacer par une photo de Spotto, avant de publier). L'astuce « capture, entourer » garde le dessin (example-art.tsx).

const SCENE = require("../../assets/images/exemple/echarpe.webp");
const PIECE = require("../../assets/images/exemple/echarpe-resultat.webp");
/** La taille du fichier de la photo entourée, en pixels. */
const SCENE_SIZE = { width: 663, height: 840 };

/** La photo où l'on entoure l'écharpe : remplit son parent. Décorative (la couche du tracé porte son nom). */
export function ExampleScenePhoto() {
  return <FadeInImage source={SCENE} corner="photo" style={styles.fill} />;
}

/** Le résultat préparé, comme le vrai (components/result-photo.tsx) : la paire, à gauche la photo où l'on vient d'entourer
 * l'écharpe, à droite l'écharpe trouvée ; dessous, « Votre image ». Mêmes mesures (lib/seen-pair.ts) ; au très grand texte,
 * pas de paire : l'écharpe seule, en grand. Une photo de l'écharpe à plat, sans mannequin, irait mieux à droite. */
export function ExamplePiecePhoto({ label }: { label: string }) {
  const { width, height, fontScale } = useWindowDimensions();
  const pair = seenPair({ size: SCENE_SIZE, crop: EXAMPLE_PIECE }, contentWidth(width), height, fontScale);
  if (!pair) {
    return (
      <View style={styles.hero}>
        <FadeInImage source={PIECE} label={label} corner="photo" style={styles.fill} />
      </View>
    );
  }
  return (
    <View>
      <View style={styles.pair}>
        <View style={[styles.half, styles.seenCorners, { width: pair.frame.seen, height: pair.frame.height }]}>
          {/* Le décalage est porté par une View : sur le web, expo-image ignore un décalage négatif posé sur l'image. */}
          <View style={[styles.absolute, pair.seen]}>
            <Image source={SCENE} style={styles.fill} contentFit="fill" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
          </View>
          <PhotoEdge corner={radius.photo} style={styles.seenCorners} />
        </View>
        <View style={[styles.half, styles.foundCorners, { width: pair.frame.shop, height: pair.frame.height }]}>
          <Image source={PIECE} style={styles.fill} contentFit="cover" accessible accessibilityLabel={label} />
          <PhotoEdge corner={radius.photo} style={styles.foundCorners} />
        </View>
      </View>
      <Text style={styles.caption}>{t.result.seen.yourImage}</Text>
    </View>
  );
}

const styles = themedStyles(() => ({
  fill: { width: "100%", height: "100%" },
  hero: { width: "100%", aspectRatio: 35 / 32 },
  pair: { flexDirection: "row", columnGap: PAIR_JOINT },
  half: { overflow: "hidden", backgroundColor: color.plinthe },
  absolute: { position: "absolute" },
  // 18 dehors, 8 au joint.
  seenCorners: { borderTopLeftRadius: radius.photo, borderBottomLeftRadius: radius.photo, borderTopRightRadius: radius.vignette, borderBottomRightRadius: radius.vignette, borderCurve: "continuous" },
  foundCorners: { borderTopLeftRadius: radius.vignette, borderBottomLeftRadius: radius.vignette, borderTopRightRadius: radius.photo, borderBottomRightRadius: radius.photo, borderCurve: "continuous" },
  caption: { marginTop: space.sm, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
}));
