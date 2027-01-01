import { useId, type ReactNode } from "react";
import { StyleSheet, View, type ViewProps } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { GlassSurface } from "@/components/message-glass";
import { color, getActiveScheme, size } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Retour du fondateur du 1er janvier 2027 sur les messages (« pas assez beau », Spotto filmé à côté d'Instagram) : la zone d'écriture
// n'est plus une bande posée en travers de l'écran, avec son filet, mais une seule pièce qui flotte au-dessus de la conversation :
// le « + », les mots et l'envoi dedans, et au-dessus d'eux ce qui part avec (une réponse, une pièce). Sa forme est celle de la barre
// des onglets ; sa matière, le verre de la messagerie (components/message-glass.tsx), pleine ailleurs et avec « Réduire la transparence ».

/** Sa hauteur, vide. */
export const WRITING_HEIGHT = size.touchTarget + 4;

export function WritingCard({ glass, children, ...rest }: Omit<ViewProps, "style"> & { glass: boolean; children: ReactNode }) {
  return (
    <View {...rest} style={[styles.card, glass ? styles.cardGlass : null]}>
      {glass ? <GlassSurface glass solid={null} pointerEvents="none" style={styles.glass} /> : null}
      {children}
    </View>
  );
}

/** La conversation s'efface en passant sous la zone d'écriture : aucune ligne coupée net, aucun reste sous elle. */
export function WritingFade() {
  const id = `fondu${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width="100%" height="100%" viewBox="0 0 10 10" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={color.porcelaine} stopOpacity="0" />
            <Stop offset="0.35" stopColor={color.porcelaine} stopOpacity="0.7" />
            <Stop offset="0.75" stopColor={color.porcelaine} stopOpacity="1" />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width={10} height={10} fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}

const styles = themedStyles(() => ({
  card: {
    borderRadius: WRITING_HEIGHT / 2,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.filet,
    backgroundColor: color.surface,
    ...(getActiveScheme() === "light" ? { shadowColor: color.ombre, shadowOpacity: 0.08, shadowRadius: 16, shadowOffset: { width: 0, height: 6 } } : null),
  },
  // Le verre prélève ce qui est derrière lui : ni fond, ni ombre calculée sur son image (comme la barre des onglets).
  cardGlass: { backgroundColor: "transparent", shadowOpacity: 0 },
  glass: { position: "absolute", top: 0, bottom: 0, left: 0, right: 0, borderRadius: WRITING_HEIGHT / 2, borderCurve: "continuous" },
}));
