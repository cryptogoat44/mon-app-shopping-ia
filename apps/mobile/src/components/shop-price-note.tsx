import { Text, View } from "react-native";
import type { Piece } from "@/api/types";
import { color, font } from "@/theme/tokens";
import { wordSafeMaxScale } from "@/lib/text-fit";
import { getActiveLocale, t } from "@/i18n";
import { formatReadAt } from "@/lib/format";
import { useDayStart } from "@/lib/use-clock";
import { shownPrice } from "@/lib/shop-offer";
import { themedStyles } from "@/theme/themed-styles";

// Retours du build 5 (demande 10 du fondateur : « pourquoi est-ce que j'ai
// encore des sites qui sont dits sans prix ») : « Prix lu sur le site », à
// côté du prix que notre serveur a lu sur la page de la boutique
// (lib/shop-offer.ts). Même forme que « En stock » (components/stock-note.tsx).
// Zone à part, jamais dans celle qui met la carte en grand. Sans prix lu : rien.
// Croquis 47 « Une seule explication » (validé par le fondateur le 16 décembre 2026) : plus de « ⓘ » ni de feuille à
// elle ; ce qu'est un prix lu, quand il l'a été et pourquoi le vérifier est dit dans « À propos »
// (components/about-results.tsx, section « Prix et stock »). VoiceOver entend toujours l'heure de SA lecture.

/** `maxWidth` : la largeur où la mention est posée (une carte de la grille), quand l'écran la connaît : à la plus grande
 * taille du texte, la mention ne grandit que tant que ses mots y tiennent (recette AX5, point 69 ; lib/text-fit.ts). */
export function ShopPriceNote({ piece, maxWidth }: { piece: Pick<Piece, "priceFrom" | "currency" | "shopOffer" | "priceReadOnSite">; maxWidth?: number }) {
  // Point 74 des retours du build 12 : « aujourd'hui à 14 h 32 » devient la date passé minuit, écran ouvert ou au retour
  // (le jour de l'horloge commune, lib/use-clock.ts ; la carte compilée gardait sinon le texte de son premier affichage).
  const dayStart = useDayStart();
  const price = shownPrice(piece);
  if (!price?.read || !piece.shopOffer) return null;
  const label = t.result.shopPrice.label;
  const when = formatReadAt(piece.shopOffer.readAt, getActiveLocale(), new Date(dayStart));
  return (
    <View style={styles.note} accessible accessibilityLabel={when ? `${label}, ${when}` : label} testID="mention-prix-lu">
      <Text style={styles.label} maxFontSizeMultiplier={maxWidth === undefined ? undefined : wordSafeMaxScale(label, font.label, maxWidth)}>
        {label}
      </Text>
    </View>
  );
}

// Mêmes mesures et mêmes couleurs que les mentions de boutique et de stock (contrastes déjà vérifiés).
const styles = themedStyles(() => ({
  // Recette du lot 9 (« En stock » débordait de sa carte à la plus grande taille du texte) : comme les deux autres
  // mentions, jamais plus large que sa carte ; trop longue, elle passe à la ligne entre ses mots.
  note: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", flexShrink: 1, maxWidth: "100%", minHeight: 32 },
  // Charte (R21) : le jeton des petits libellés de 12 pt (croquis validés), plus une taille écrite à la main.
  label: { fontSize: font.label, color: color.acier, flexShrink: 1 },
}));
