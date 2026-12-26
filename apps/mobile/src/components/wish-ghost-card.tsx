import { Text, View } from "react-native";
import { t } from "@/i18n";
import { BookmarkIcon } from "@/components/icons";
import { color, font, lineHeight, radius, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Croquis 51 « Envies vides : donner envie de garder » (validé par le fondateur le 16 décembre 2026) : à la place de
// l'icône de l'écran vide, une envie « fantôme », la case d'une pièce gardée sans sa photo.
// Version 6 : la case commune (4:5, coins de 14), le signet bronze d'une pièce gardée au milieu, le mot de la baisse à
// côté du prix ; plus de pointillés ni de pastille posée sur la case. Muette pour VoiceOver : le titre dit tout.

/** La baisse montrée sur l'envie fantôme (croquis 51). */
export const GHOST_DROP_PERCENT = 20;
/** La largeur de l'envie fantôme (la case a la forme 4:5 des cases de la grille). */
const GHOST_WIDTH = 136;
/** Le mot de la baisse grandit jusqu'à 1,4 fois : la case ne grandit pas avec lui (R20). */
const DROP_MAX_SCALE = 1.4;

export function WishGhostCard() {
  return (
    <View style={styles.ghost} testID="envie-fantome">
      <View style={styles.tile}>
        <BookmarkIcon size={28} tint={color.signeMot} filled />
      </View>
      <View style={[styles.line, styles.lineName]} />
      <View style={styles.priceRow}>
        <View style={[styles.line, styles.linePrice]} />
        <Text style={styles.drop} maxFontSizeMultiplier={DROP_MAX_SCALE}>
          {t.retrouverPieces.tileDrop(GHOST_DROP_PERCENT)}
        </Text>
      </View>
    </View>
  );
}

const styles = themedStyles(() => ({
  ghost: { width: GHOST_WIDTH, gap: space.sm },
  tile: { aspectRatio: 4 / 5, backgroundColor: color.plinthe, borderRadius: radius.tile, borderCurve: "continuous", alignItems: "center", justifyContent: "center" },
  // Deux traits à la place du nom et du prix.
  line: { height: 8, borderRadius: radius.full, backgroundColor: color.plinthe },
  lineName: { width: "74%" },
  linePrice: { width: "34%" },
  priceRow: { flexDirection: "row", alignItems: "center", gap: space.sm },
  drop: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.encre },
}));
