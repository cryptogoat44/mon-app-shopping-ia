import { View } from "react-native";
import { Image } from "expo-image";
import { FadeInImage } from "@/components/fade-in-image";
import { themedStyles } from "@/theme/themed-styles";

// Version 6 : l'exemple guidé (app/(app)/exemple.tsx) montre une vraie photo, plus une silhouette dessinée : une robe sur
// un mannequin et un sac accroché à côté, en noir et blanc comme le mur de l'accueil. Deux photos de ce même mur, réunies
// sur un seul fond : aucune image d'un tiers, aucune marque, aucun visage, aucun réseau. Même repère que le dessin (300 ×
// 380 ; la place du sac : lib/example-guide.json). L'astuce « capture, entourer » garde le dessin (example-art.tsx).

/** La scène où l'on entoure le sac : remplit son parent. Décorative (la couche du tracé porte son nom). */
export function ExampleScenePhoto() {
  return (
    <Image
      source={require("../../assets/images/exemple/scene.webp")}
      style={styles.fill}
      contentFit="cover"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    />
  );
}

/** Le sac seul, la grande photo du résultat préparé. */
export function ExampleBagPhoto({ label }: { label: string }) {
  return (
    <View style={styles.hero}>
      <FadeInImage source={require("../../assets/images/exemple/sac.webp")} label={label} corner="photo" style={styles.fill} />
    </View>
  );
}

const styles = themedStyles(() => ({
  fill: { width: "100%", height: "100%" },
  hero: { width: "100%", aspectRatio: 35 / 32 },
}));
