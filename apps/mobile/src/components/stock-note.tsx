import { Text, View } from "react-native";
import type { Piece } from "@/api/types";
import { color, font } from "@/theme/tokens";
import { wordSafeMaxScale } from "@/lib/text-fit";
import { getActiveLocale, t } from "@/i18n";
import { formatReadAt } from "@/lib/format";
import { useDayStart } from "@/lib/use-clock";
import { shownStock } from "@/lib/shop-offer";
import { themedStyles } from "@/theme/themed-styles";

// Stock affiché (lot « stock visible ») : « En stock » ou « Épuisée », quand
// Google le disait au moment de la recherche (apps/backend, migration 0056) ;
// rien quand c'est inconnu. Discrète, sous la proposition, à côté de sa
// mention de boutique (components/offer-mark.tsx). Zone à part, jamais dans
// celle qui met la carte en grand ; son libellé lu par VoiceOver dit la source.
// Croquis 47 « Une seule explication » (validé par le fondateur le 16 décembre 2026) : plus de « ⓘ » ni de feuille à
// elle ; d'où et de quand vient le stock est dit dans « À propos » (components/about-results.tsx, section « Prix et
// stock »). VoiceOver entend toujours la source, et l'heure de la lecture pour un stock lu sur la page.

/** `maxWidth` : la largeur où la mention est posée (une carte de la grille), quand l'écran la connaît : à la plus grande
 * taille du texte, la mention ne grandit que tant que ses mots y tiennent (recette AX5, point 69 ; lib/text-fit.ts). */
export function StockNote({
  piece,
  withReadStock = true,
  maxWidth,
}: {
  piece: Pick<Piece, "inStock"> & Partial<Pick<Piece, "shopOffer" | "stockReadOnSite">>;
  withReadStock?: boolean;
  maxWidth?: number;
}) {
  // Retours du build 5 : le stock lu par notre serveur sur la page de la boutique, seulement si Google n'a rien dit
  // (lib/shop-offer.ts) — avec sa propre phrase, jamais « d'après Google ».
  // Cartes de grille (withReadStock à faux) : le stock lu n'y est pas montré (la carte est étroite : « Prix lu sur le
  // site » seul y tient sur une ligne) ; il l'est en grand.
  // Point 74 des retours du build 12 : « aujourd'hui à 14 h 32 » suit le jour (l'horloge commune, lib/use-clock.ts).
  const dayStart = useDayStart();
  const found = shownStock(piece);
  const stock = found && (withReadStock || !found.read) ? found : null;
  if (!stock) return null;
  const label = stock.inStock ? t.result.stock.inStock : t.result.stock.soldOut;
  const readAt = stock.read ? piece.shopOffer?.readAt : undefined;
  const when = readAt ? formatReadAt(readAt, getActiveLocale(), new Date(dayStart)) : null;
  const source = stock.read ? t.result.shopPrice.stockSource : t.result.stock.source;
  return (
    <View style={styles.note} accessible accessibilityLabel={[label, source, when].filter(Boolean).join(", ")} testID="mention-stock">
      <Text style={stock.inStock ? [styles.label, styles.inStock] : styles.label} maxFontSizeMultiplier={maxWidth === undefined ? undefined : wordSafeMaxScale(label, font.label, maxWidth)}>
        {label}
      </Text>
    </View>
  );
}

// Mêmes mesures et mêmes couleurs que la mention de boutique (contrastes déjà vérifiés) ; 32 points de haut, comme elle :
// les rangées des cartes voisines restent alignées.
const styles = themedStyles(() => ({
  // Recette du lot 9 (plus grande taille du texte, iPhone de 375 pt : « En stock » d'une carte de la grille débordait sur
  // la carte voisine, sur son « · » et sur « Voir chez … ») : comme la mention de boutique (components/offer-mark.tsx),
  // jamais plus large que sa carte ; trop longue, la mention passe à la ligne entre ses mots (R20). Sans effet à la
  // taille normale : la mention y tient toujours sur sa ligne.
  note: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", flexShrink: 1, maxWidth: "100%", minHeight: 18 },
  // Charte (R21) : le jeton des petits libellés de 12 pt (croquis validés), plus une taille écrite à la main.
  label: { fontSize: font.label, color: color.acier, flexShrink: 1 },
  inStock: { color: color.acier },
}));
