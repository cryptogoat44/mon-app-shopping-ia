import { useState } from "react";
import { Pressable, Text, View, useWindowDimensions } from "react-native";
import * as WebBrowser from "expo-web-browser";
import type { MerchantLinkContext } from "@monapp/shared-types";
import { color, font, lineHeight, space, weight } from "@/theme/tokens";
import { buttonLabelMaxScale, contentWidth, TEXT_SIGN, wordSafeMaxScale } from "@/lib/text-fit";
import { lienSouligne } from "@/theme/accent";
import { t } from "@/i18n";
import { openMerchantLink } from "@/lib/merchant-links";
import { useShopWatch } from "@/lib/use-purchase-question";
import { AffiliateMention } from "@/components/affiliate-mention";
import { Button } from "@/components/button";
import { ExternalLinkIcon } from "@/components/icons";
import { LeaveSign } from "@/components/text-signs";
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
// depuis le 16 décembre 2026 : « Voir chez … » et le carré fléché), à
// la taille des légendes (13 pt).
/** La flèche « s'ouvre hors de l'app » du bouton plein. */
const EXTERNAL_ICON_SIZE = 18;
/** Une carte autour du bouton (16 points de marge et un filet de chaque côté), comptée quand l'écran ne donne pas la
 * largeur du bouton. */
const SHOP_BUTTON_CARD_INSET = 2 * (space.md + 1);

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
   * texte (point 69 : « Voir ch… » posé sur sa flèche dans les cases étroites) : le libellé et sa flèche ne grandissent que
   * tant que le plus large mot du libellé tient à côté de la flèche (lib/text-fit.ts ; aucun effet à la taille normale).
   * Bouton plein ou encadré : sa largeur, quand l'écran la connaît (sinon, celle de l'écran moins une carte, plus bas). */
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
      ? wordSafeMaxScale(label, font.caption, maxWidth - TEXT_SIGN.leave - TEXT_SIGN.gap)
      : undefined;

  // Recette du lot 9 (plus grande taille du texte, fiche d'une envie : « Voir chez Maroquine / rie ») : le libellé du bouton
  // ne grandit que tant que chacun de ses mots tient entier dans le bouton (marges, filet et flèche ôtés). Largeur : celle
  // donnée par l'écran, sinon celle des écrans de pièce moins une carte posée dedans (16 points de marge et un filet de
  // chaque côté : dans le doute, la plus étroite). Aucun effet à la taille normale (jamais sous 1,4).
  const { width: windowWidth } = useWindowDimensions();
  const fullCap = compact ? undefined : buttonLabelMaxScale(label, maxWidth ?? contentWidth(windowWidth) - SHOP_BUTTON_CARD_INSET, "regular", primary && externalIcon ? EXTERNAL_ICON_SIZE : 0);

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
              sa flèche dans les Envies). La flèche était au bout du MÊME texte : raccourci par « … », elle partait avec la
              fin. Version 6 : le carré fléché (components/text-signs.tsx : on quitte l'app). Il est à côté du texte, à part, jamais rétréci : le libellé seul se raccourcit (deux lignes au
              plus dans les cases étroites), le signe reste à sa droite, au niveau de sa dernière ligne. Même règle que
              le lien des cartes de propositions (components/proposal-card.tsx, ShopLink). */}
          <View style={styles.compactLine}>
            <Text style={styles.compactLabel} numberOfLines={2} maxFontSizeMultiplier={compactCap}>
              {label}
            </Text>
            <LeaveSign maxFontSizeMultiplier={compactCap} />
          </View>
        </Pressable>
      ) : (
        <Button
          variant={primary ? "primary" : "secondary"}
          label={label}
          onPress={handlePress}
          icon={primary && externalIcon ? (tint) => <ExternalLinkIcon size={EXTERNAL_ICON_SIZE} tint={tint} /> : undefined}
          maxFontSizeMultiplier={fullCap}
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
  blocked: { ...lienSouligne, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.vert, marginTop: space.xs, alignSelf: "flex-start" },
}));
