import { Text, View } from "react-native";
import type { ShopSizes } from "@monapp/shared-types";
import { t } from "@/i18n";
import { shownSizes, sizesByStock } from "@/lib/shop-sizes";
import { color, font, lineHeight, radius, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Les tailles d'une pièce, sous son prix (demande du fondateur du 27 décembre 2026 ; présentation « B », de petites
// cases, validée le 30 décembre 2026). Une taille en vente : une case au bord fin ; épuisée : sans bord, grise et
// barrée ; dont la boutique ne dit rien : au bord fin, grise. Ce sont des informations : rien ne se touche, la taille se
// choisit chez la boutique. Grands textes : les cases grandissent avec l'écriture et passent à la ligne.
// VoiceOver lit une seule phrase (« Tailles disponibles : … Épuisées : … »), pas une case après l'autre.
export function ShopSizesNote({ sizes }: { sizes: ShopSizes }) {
  const { shown, more } = shownSizes(sizes.list);
  const { available, soldOut, unknown } = sizesByStock(sizes.list);
  return (
    <View style={styles.row} accessible accessibilityRole="text" accessibilityLabel={t.result.sizes.spoken(available, soldOut, unknown)} testID="tailles">
      <Text style={styles.title}>{sizes.list.length === 1 ? t.result.sizes.titleOne : t.result.sizes.title}</Text>
      {shown.map((size) => (
        <View key={size.label} style={[styles.box, size.inStock === false ? styles.boxOut : null]}>
          <Text style={[styles.size, size.inStock === true ? null : styles.grey, size.inStock === false ? styles.out : null]}>{size.label}</Text>
        </View>
      ))}
      {more > 0 ? <Text style={styles.title}>{t.result.sizes.more(more)}</Text> : null}
    </View>
  );
}

const styles = themedStyles(() => ({
  // Un vrai espace sous « En stock » (les mentions du dessus débordent de 8 points : styles.marks de l'écran Résultat).
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: space.sm, rowGap: space.sm, marginTop: space.cell, marginBottom: space.xs },
  title: { fontSize: font.label, color: color.acier, marginRight: space.xs },
  box: { minWidth: 34, minHeight: 28, paddingHorizontal: space.sm, borderRadius: radius.sm, borderWidth: 1, borderColor: color.filet, alignItems: "center", justifyContent: "center" },
  boxOut: { borderColor: "transparent", backgroundColor: color.plinthe },
  size: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.encre, fontWeight: "500", fontVariant: ["tabular-nums"] },
  grey: { color: color.acier, fontWeight: "400" },
  out: { textDecorationLine: "line-through" },
}));
