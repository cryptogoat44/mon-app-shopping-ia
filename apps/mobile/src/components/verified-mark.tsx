import { View } from "react-native";
import { VerifiedIcon } from "@/components/icons";
import { VERIFIED_MARK } from "@/lib/verified-mark";
import { color, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

const SIZE = 20;

/** La marque d'un achat vérifié : une petite coche ronde, en bas à droite de la photo, partout où la pièce paraît (demande du
 * fondateur, 30 décembre 2026 : « un V dans un rond ; pour les autres, rien du tout »). Seulement quand la boutique a accepté
 * la vente (`verified`) : un achat signalé garde ses mots, sans marque ; refusé ou retourné, tout s'en va.
 * À poser après la photo, dans la vue qui la coupe. Les mêmes couleurs le jour et la nuit : elle est sur une photo. L'écran
 * dit « Achat vérifié » à VoiceOver (le libellé de la case, ou les mots écrits à côté). */
export function VerifiedMark() {
  const bronze = VERIFIED_MARK === "bronze";
  return (
    <View pointerEvents="none" style={styles.mark} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" testID="achat-verifie">
      <VerifiedIcon size={SIZE} disc={bronze ? color.signeFonce : color.avisIvoire} tint={bronze ? color.avisIvoire : color.surSigne} />
    </View>
  );
}

const styles = themedStyles(() => ({
  mark: { position: "absolute", right: space.sm, bottom: space.sm },
}));
