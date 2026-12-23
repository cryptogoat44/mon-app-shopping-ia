import { View } from "react-native";
import { FadeInImage } from "@/components/fade-in-image";
import { themedStyles } from "@/theme/themed-styles";

// Version 6 : l'exemple guidé (app/(app)/exemple.tsx) montre une vraie photo, plus une silhouette dessinée : une
// écharpe à carreaux nouée sur un mannequin, une seule photo, ni montée ni retouchée ; aucune marque, aucun visage, aucun
// réseau. Même repère que le dessin (300 × 380 ; la place de l'écharpe : lib/example-guide.json).
// Photo : Martha W McQuade, CC BY 2.0 (à créditer, ou à remplacer par une photo de Spotto, avant de publier). L'astuce « capture, entourer » garde le dessin (example-art.tsx).

/** La photo où l'on entoure l'écharpe : remplit son parent. Décorative (la couche du tracé porte son nom). */
export function ExampleScenePhoto() {
  return (
    <FadeInImage source={require("../../assets/images/exemple/echarpe.webp")} corner="photo" style={styles.fill} />
  );
}

/** L'écharpe de plus près, la grande photo du résultat préparé. */
export function ExamplePiecePhoto({ label }: { label: string }) {
  return (
    <View style={styles.hero}>
      <FadeInImage source={require("../../assets/images/exemple/echarpe-resultat.webp")} label={label} corner="photo" style={styles.fill} />
    </View>
  );
}

const styles = themedStyles(() => ({
  fill: { width: "100%", height: "100%" },
  hero: { width: "100%", aspectRatio: 35 / 32 },
}));
