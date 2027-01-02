import { useState } from "react";
import { Pressable, Text, useWindowDimensions } from "react-native";
import * as WebBrowser from "expo-web-browser";
import type { MerchantLinkContext } from "@monapp/shared-types";
import { color, font, lineHeight, space, weight } from "@/theme/tokens";
import { buttonLabelMaxScale, contentWidth, TEXT_SIGN, wordSafeMaxScale } from "@/lib/text-fit";
import { t } from "@/i18n";
import { openMerchantLink } from "@/lib/merchant-links";
import { useShopWatch } from "@/lib/use-purchase-question";
import { AffiliateMention } from "@/components/affiliate-mention";
import { useAffiliateNow } from "@/lib/use-rewards";
import { Button } from "@/components/button";
import { ExternalLinkIcon } from "@/components/icons";
import { PieceShopLink } from "@/components/piece-caption";
import { SignedText } from "@/components/text-signs";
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
const EXTERNAL_ICON_SIZE = 16;
/** Une carte autour du bouton (16 points de marge et un filet de chaque côté), comptée quand l'écran ne donne pas la
 * largeur du bouton. */
const SHOP_BUTTON_CARD_INSET = 2 * (space.md + 1);

export function MerchantLinkButton({
  url,
  pieceUrl,
  merchantName,
  matchId,
  context,
  isAffiliate: known,
  compact = false,
  primary = false,
  externalIcon = false,
  explain = true,
  maxWidth,
  tight = false,
  cell = false,
  shopOnly = false,
}: {
  url: string;
  /** Quand `url` est affiliée : le lien de la pièce chez la boutique, jamais ouvert, pour savoir si l'annonce est toujours
   * en ligne (lib/merchant-links.ts). */
  pieceUrl?: string | null;
  merchantName: string | null;
  matchId: string | null;
  context: MerchantLinkContext;
  isAffiliate: boolean;
  compact?: boolean;
  /** Bouton principal de l'écran (plein, vert) : la fiche d'une envie, où
   * acheter est le geste attendu (lot « Retrouver ses pièces »). */
  primary?: boolean;
  /** Pas dans la forme compacte : la flèche « s'ouvre hors de l'app » (lot « fidélité aux maquettes »). Elle reste quand le
   * bouton passe en gris, l'annonce retirée (components/gone-listing.tsx). */
  externalIcon?: boolean;
  /** false là où la place manque pour déplier l'explication (vignette de la
   * grille des envies) : la mention reste visible, seule. */
  explain?: boolean;
  /** Forme compacte : la largeur de la case où le lien est posé, quand l'écran la connaît. Recette à la plus grande taille du
   * texte (point 69 : « Voir ch… » posé sur sa flèche dans les cases étroites) : le libellé et sa flèche ne grandissent que
   * tant que le plus large mot du libellé tient à côté de la flèche (lib/text-fit.ts ; aucun effet à la taille normale).
   * Bouton plein ou encadré : sa largeur, quand l'écran la connaît (sinon, celle de l'écran moins une carte, plus bas). */
  maxWidth?: number;
  /** Version 6, forme compacte sous un nom et un prix (une envie partagée dans une conversation) : le lien et sa mention
   * au pas des lignes qui les précèdent (21, puis 18) ; la zone à toucher ne change pas. */
  tight?: boolean;
  /** Version 6 : sous une case à deux colonnes, le nom de la boutique seul et son carré fléché (PieceShopLink) ;
   * VoiceOver lit toujours « Voir chez … ». Demande `maxWidth`, la largeur de la case. */
  cell?: boolean;
  /** Forme compacte : la boutique seule est écrite (« Maison Rivière », le carré fléché), comme dans les cases du Résultat ;
   * VoiceOver lit la phrase entière. */
  shopOnly?: boolean;
}) {
  const [blockedUrl, setBlockedUrl] = useState<string | null>(null);
  // Parcours 3 : la fiche d'une Envie guette le retour de la boutique
  // (« Vous l'avez achetée ? », lib/use-purchase-question.ts) ; ailleurs
  // (grille des Envies, Vault, publications…), aucun écran ne guette : rien
  // ne change.
  const shop = useShopWatch();
  const isAffiliate = useAffiliateNow(known, url);
  const label = t.merchant.viewAt(merchantName);
  const written = shopOnly && merchantName ? merchantName : label;
  const compactCap =
    compact && maxWidth !== undefined
      ? wordSafeMaxScale(written, font.caption, maxWidth - TEXT_SIGN.leave - TEXT_SIGN.gap)
      : undefined;

  // Recette du lot 9 (plus grande taille du texte, fiche d'une envie : « Voir chez Maroquine / rie ») : le libellé du bouton
  // ne grandit que tant que chacun de ses mots tient entier dans le bouton (marges, filet et flèche ôtés). Largeur : celle
  // donnée par l'écran, sinon celle des écrans de pièce moins une carte posée dedans (16 points de marge et un filet de
  // chaque côté : dans le doute, la plus étroite). Aucun effet à la taille normale (jamais sous 1,4).
  const { width: windowWidth } = useWindowDimensions();
  const fullCap = compact ? undefined : buttonLabelMaxScale(label, maxWidth ?? contentWidth(windowWidth) - SHOP_BUTTON_CARD_INSET, "regular", externalIcon ? EXTERNAL_ICON_SIZE : 0);

  async function handlePress() {
    setBlockedUrl(null);
    const outcome = await shop.open(context, () => openMerchantLink({ matchId, url, context, pieceUrl }));
    if (outcome.blocked) setBlockedUrl(outcome.url);
  }

  return (
    <>
      {cell && maxWidth !== undefined ? (
        <PieceShopLink label={merchantName ?? label} accessibilityLabel={isAffiliate ? `${label}, ${t.result.affiliateDisclosure}` : label} onPress={() => void handlePress()} width={maxWidth} />
      ) : compact ? (
        <Pressable onPress={handlePress} hitSlop={10} style={withPressed(tight ? [styles.compact, styles.tight] : styles.compact)} accessibilityRole="link" accessibilityLabel={isAffiliate ? `${label}, ${t.result.affiliateDisclosure}` : label}>
          {/* Point 55 (17 décembre 2026) : le carré fléché ne disparaît jamais. Version 6 : il suit le dernier mot du
              libellé (SignedText), au lieu de rester seul au bout de la case quand le nom passe à la ligne ; le nom de la
              boutique s'écrit en entier. */}
          <SignedText text={written} sign="leave" style={styles.compactLabel} maxFontSizeMultiplier={compactCap} />
        </Pressable>
      ) : (
        <Button
          variant={primary ? "primary" : "secondary"}
          label={label}
          onPress={handlePress}
          icon={externalIcon ? (tint) => <ExternalLinkIcon size={EXTERNAL_ICON_SIZE} tint={tint} /> : undefined}
          maxFontSizeMultiplier={fullCap}
          accessibilityLabel={isAffiliate ? `${label}, ${t.result.affiliateDisclosure}` : label}
          fullWidth
        />
      )}
      {tight ? (
        <AffiliateMention isAffiliate={isAffiliate} explain={explain} tight />
      ) : (
        <AffiliateMention isAffiliate={isAffiliate} explain={explain} centered={!compact && !cell} />
      )}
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
  // 3 points de plus au-dessus qu'au-dessous : le prix ne touche plus le lien (recette au simulateur du 24 décembre 2026).
  tight: { marginTop: -2, marginBottom: -5 },
  compactLabel: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.encre, fontWeight: weight.semibold },
  blocked: { fontSize: font.caption, lineHeight: lineHeight.caption, fontWeight: weight.semibold, color: color.encre, marginTop: space.xs, alignSelf: "flex-start" },
}));
