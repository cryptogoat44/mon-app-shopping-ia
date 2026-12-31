import { Image } from "expo-image";
import { View } from "react-native";
import { themedStyles } from "@/theme/themed-styles";

// L'icône de l'app, la vraie (le « S » ivoire sur l'eau noire), à la taille demandée. Son image est une petite copie de
// assets/images/icon.png, produite par le même script (apps/backend/scripts/images-marque.ts) : 180 pixels, assez pour
// 48 points sur un écran ×3 (144). La grande, de 1024 pixels et 317 Ko, reste pour app.json.
// Recette dans le simulateur iPhone (retours du fondateur sur le build 11, point 32, 17 décembre 2026) : la carte qui
// apprend le partage depuis TikTok (et celle de l'astuce d'iOS) montrait un rond noir à la place de l'icône ; une
// tuile dessinée à l'encre, que ses coins de 10 points arrondissaient en disque aux petites tailles. Ces cartes
// montrent désormais l'icône telle qu'on la voit sur l'écran d'accueil de l'iPhone et dans la feuille de partage.
// Seulement l'icône de Spotto : jamais le logo ni la capture d'une autre app (tests/exemple-et-partage-un-geste).
// Décorative : ces dessins sont cachés à VoiceOver, le nom de l'app est écrit à côté.

const ICON = require("../../assets/images/icon-petite.png") as number;

/** La part du côté qui fait l'arrondi d'une icône d'iOS (masque « squircle », coins continus). */
const ICON_CORNER = 0.225;

export function AppIcon({ size }: { size: number }) {
  return (
    <View style={[styles.mask, { width: size, height: size, borderRadius: size * ICON_CORNER }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Image source={ICON} style={styles.image} contentFit="cover" accessible={false} />
    </View>
  );
}

const styles = themedStyles(() => ({
  mask: { overflow: "hidden", borderCurve: "continuous" },
  image: { width: "100%", height: "100%" },
}));
