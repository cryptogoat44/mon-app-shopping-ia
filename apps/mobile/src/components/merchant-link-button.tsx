import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import * as WebBrowser from "expo-web-browser";
import type { MerchantLinkContext } from "@monapp/shared-types";
import { color, font, lineHeight, space, weight } from "@/theme/tokens";
import { sideBySideMaxScale, widestWord } from "@/lib/text-fit";
import { lienSouligne } from "@/theme/accent";
import { t } from "@/i18n";
import { openMerchantLink } from "@/lib/merchant-links";
import { useShopWatch } from "@/lib/use-purchase-question";
import { AffiliateMention } from "@/components/affiliate-mention";
import { Button } from "@/components/button";
import { ExternalLinkIcon } from "@/components/icons";
import { withPressed } from "@/theme/pressed";
import { themedStyles } from "@/theme/themed-styles";
import { afterForeignScreen } from "@/lib/foreign-screen";

// « Voir chez le marchand » pour une pièce déjà gardée (Vault, Envies).
// Toujours via openMerchantLink (point de passage unique, contexte suivi).
// L'appelant n'affiche rien quand la pièce n'a pas de lien marchand (pièce
// ajoutée à la main). Le lien de secours (ouverture bloquée par le
// navigateur) est celui qu'openMerchantLink renvoie, donc déjà vérifié.
// La mention « Lien affilié » est affichée ici, sous le bouton, dans ses deux
// formes (plein et compact) : aucun appelant n'a à y penser, ni à la répéter.
// Charte d'homogénéité (R9 ; décision du fondateur du 16 décembre 2026) : le bouton commun (components/button.tsx),
// plein (`primary`) ou encadré d'un filet ; la forme compacte (cases des grilles) reste un lien d'action (demi-gras, sans trait
// depuis le 16 décembre 2026 : « Voir chez … › »), à
// la taille des légendes (13 pt).
export function MerchantLinkButton({
  url,
  merchantName,
  matchId,
  context,
  isAffiliate,
  compact = false,
  primary = false,
  externalIcon = false,
  explain = true,
  maxWidth,
}: {
  url: string;
  merchantName: string | null;
  matchId: string | null;
  context: MerchantLinkContext;
  isAffiliate: boolean;
  compact?: boolean;
  /** Bouton principal de l'écran (plein, vert) : la fiche d'une envie, où
   * acheter est le geste attendu (lot « Retrouver ses pièces »). */
  primary?: boolean;
  /** Variante pleine seulement : la flèche « s'ouvre hors de l'app » après le libellé (lot « fidélité aux maquettes »). */
  externalIcon?: boolean;
  /** false là où la place manque pour déplier l'explication (vignette de la
   * grille des envies) : la mention reste visible, seule. */
  explain?: boolean;
  /** Forme compacte : la largeur de la case où le lien est posé, quand l'écran la connaît. Recette à la plus grande taille du
   * texte (point 69 : « Voir ch… » posé sur le « › » dans les cases étroites) : le libellé et sa flèche ne grandissent que
   * tant que le plus large mot du libellé tient à côté de la flèche (lib/text-fit.ts ; aucun effet à la taille normale). */
  maxWidth?: number;
}) {
  const [blockedUrl, setBlockedUrl] = useState<string | null>(null);
  // Parcours 3 : la fiche d'une Envie guette le retour de la boutique
  // (« Vous l'avez achetée ? », lib/use-purchase-question.ts) ; ailleurs
  // (grille des Envies, Vault, publications…), aucun écran ne guette : rien
  // ne change.
  const shop = useShopWatch();
  const label = t.merchant.viewAt(merchantName);
  const compactCap =
    compact && maxWidth !== undefined
      ? sideBySideMaxScale(maxWidth, [
          { text: widestWord(label), size: font.caption },
          { text: "\u00a0›", size: font.caption },
        ])
      : undefined;

  async function handlePress() {
    setBlockedUrl(null);
    const outcome = await shop.open(context, () => openMerchantLink({ matchId, url, context }));
    if (outcome.blocked) setBlockedUrl(outcome.url);
  }

  return (
    <>
      {compact ? (
        <Pressable onPress={handlePress} hitSlop={10} style={withPressed(styles.compact)} accessibilityRole="link" accessibilityLabel={isAffiliate ? `${label}, ${t.result.affiliateDisclosure}` : label}>
          {/* Recette du build 12 dans le simulateur (point 55, 17 décembre 2026 : « Voir chez Une boutique au no… » sans
              sa flèche dans les Envies). Le « › » était au bout du MÊME texte : raccourci par « … », il partait avec la
              fin. Il est désormais à côté du texte, à part, jamais rétréci : le libellé seul se raccourcit (deux lignes au
              plus dans les cases étroites), la flèche reste à sa droite, au niveau de sa dernière ligne. Même règle que
              le lien des cartes de propositions (components/proposal-card.tsx, ShopLink). */}
          <View style={styles.compactLine}>
            <Text style={styles.compactLabel} numberOfLines={2} maxFontSizeMultiplier={compactCap}>
              {label}
            </Text>
            <Text style={styles.compactChevron} importantForAccessibility="no" accessibilityElementsHidden maxFontSizeMultiplier={compactCap}>
              {"\u00a0›"}
            </Text>
          </View>
        </Pressable>
      ) : (
        <Button
          variant={primary ? "primary" : "secondary"}
          label={label}
          onPress={handlePress}
          icon={primary && externalIcon ? (tint) => <ExternalLinkIcon size={18} tint={tint} /> : undefined}
          accessibilityLabel={isAffiliate ? `${label}, ${t.result.affiliateDisclosure}` : label}
          fullWidth
        />
      )}
      <AffiliateMention isAffiliate={isAffiliate} explain={explain} centered={!compact} />
      {blockedUrl ? (
        <Pressable
          onPress={() => {
            afterForeignScreen(WebBrowser.openBrowserAsync(blockedUrl)).catch(() => {});
            setBlockedUrl(null);
          }}
          accessibilityRole="link"
          style={withPressed()}
        >
          <Text style={styles.blocked}>{t.result.merchantLinkBlocked}</Text>
        </Pressable>
      ) : null}
    </>
  );
}

const styles = themedStyles(() => ({
  compact: { minHeight: 32, justifyContent: "center" },
  // Point 55 : le libellé et sa flèche côte à côte ; la flèche en bas, au niveau de la dernière ligne du libellé.
  compactLine: { flexDirection: "row", alignItems: "flex-end", alignSelf: "flex-start", maxWidth: "100%" },
  compactLabel: { ...lienSouligne, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.vert, fontWeight: weight.semibold, flexShrink: 1 },
  compactChevron: { ...lienSouligne, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.vert, fontWeight: weight.semibold, flexShrink: 0 },
  blocked: { ...lienSouligne, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.vert, marginTop: space.xs, alignSelf: "flex-start" },
}));
