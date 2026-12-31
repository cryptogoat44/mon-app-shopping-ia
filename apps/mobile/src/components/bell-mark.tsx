import { View } from "react-native";
import { BellIcon } from "@/components/icons";
import { color, radius } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

/** La cloche d'une pièce, au coin haut droit de sa photo : un rond de 32 pt, au bronze et la cloche pleine quand une alerte est
 * allumée, clair et en trait sinon. La même sur une case des Envies (components/wish-alert-sheet.tsx, où elle se touche) et
 * sur une case de « Récemment spottées » (components/recent-searches.tsx, où elle dit seulement que l'alerte est allumée). */
export function BellMark({ on }: { on: boolean }) {
  return (
    <View style={[styles.bell, on ? styles.bellOn : null]}>
      <BellIcon size={17} tint={on ? color.surSigne : color.encre} strokeWidth={1.5} filled={on} />
    </View>
  );
}

const styles = themedStyles(() => ({
  bell: { width: 32, height: 32, borderRadius: radius.full, backgroundColor: color.surface, boxShadow: `0 0 0 0.5px ${color.filet}`, alignItems: "center", justifyContent: "center" },
  bellOn: { backgroundColor: color.signe, boxShadow: "none" },
}));
