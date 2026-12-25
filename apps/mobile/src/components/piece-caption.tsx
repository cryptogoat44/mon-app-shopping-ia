import type { ReactNode } from "react";
import { Pressable, Text, View, useWindowDimensions } from "react-native";
import { BookmarkIcon } from "@/components/icons";
import { cappedType } from "@/lib/capped-type";
import { PIECE_CAPTION, type PieceCaptionLayout, type PieceCaptionText } from "@/lib/piece-caption";
import { TEXT_SIGN, wordSafeMaxScale } from "@/lib/text-fit";
import { SignedText } from "@/components/text-signs";
import { withPressed } from "@/theme/pressed";
import { color, font, lineHeight, size, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Version 6 : la légende d'une case de pièce, la même partout (Spotter, Résultat, Enregistrements, achats, envies d'un
// ami). Sous la photo : le nom (15, deux lignes au plus), le prix (15, demi-gras) et l'état juste après (un mot, ou le
// signet bronze), le détail en gris à droite, puis la boutique, jamais coupée. Rien n'est posé sur la photo.
// La mise en page (`layout`) est décidée d'avance pour les deux cases d'une rangée (lib/piece-caption.ts) : les prix
// voisins sont à la même hauteur, sans rien mesurer. À poser dans le Pressable de la case, qui porte seul le libellé de
// VoiceOver ; la cloche (PieceCaptionAction) et le lien de la boutique (PieceShopLink) se posent À CÔTÉ de ce Pressable,
// jamais dedans : VoiceOver ne verrait pas un bouton dans un bouton.
// Les plafonds dépendent de la case voisine : les tailles sont écrites en clair (lib/capped-type.ts), sinon le même prix dans
// deux rangées pourrait être coupé en très grand texte.

export function PieceCaption({ text, layout, shop }: { text: PieceCaptionText; layout: PieceCaptionLayout; shop?: string | null }) {
  const { width } = layout;
  const { fontScale } = useWindowDimensions();
  const detail = text.detail ? (
    <Text style={[styles.detail, cappedType(font.caption, lineHeight.caption, fontScale, layout.detailCap)]} allowFontScaling={false}>
      {text.detail}
    </Text>
  ) : null;
  return (
    <View style={[styles.caption, { maxWidth: width }]}>
      {/* Toujours deux lignes au plus ; `layout.nameLines` ne sert qu'à la hauteur réservée (jamais « … » après un nom
          estimé trop court d'un point). */}
      <Text style={[styles.name, cappedType(font.secondary, lineHeight.secondary, fontScale, layout.nameCap), { minHeight: layout.nameHeight }]} numberOfLines={2} allowFontScaling={false}>
        {text.name}
      </Text>
      {text.price || text.state || text.kept || detail ? (
        <View style={[styles.priceRow, { minHeight: layout.priceHeight }, text.action ? styles.beforeAction : null]}>
          {text.price || text.state || text.kept ? (
            <View style={styles.lead}>
              {text.price ? (
                // Sans `numberOfLines` : un prix ne se termine jamais par « … » ; le plafond le garde sur une ligne.
                <Text style={[styles.price, cappedType(font.secondary, lineHeight.secondary, fontScale, layout.priceCap)]} allowFontScaling={false}>
                  {text.price}
                </Text>
              ) : null}
              {text.kept ? (
                <BookmarkIcon size={PIECE_CAPTION.kept} tint={color.signeMot} filled />
              ) : text.state ? (
                <Text style={styles.state} maxFontSizeMultiplier={wordSafeMaxScale(text.state, font.caption, width)}>
                  {text.state}
                </Text>
              ) : null}
            </View>
          ) : null}
          {layout.detailBelow ? null : detail}
        </View>
      ) : null}
      {layout.detailBelow ? detail : null}
      {shop ? (
        <Text style={styles.detail} maxFontSizeMultiplier={wordSafeMaxScale(shop, font.caption, width)}>
          {shop}
        </Text>
      ) : null}
    </View>
  );
}

/** La cloche d'une case, à droite de la ligne du prix : une zone de 44 points posée par-dessus, le dessin au ras du bord de
 * la photo. `children` : le bouton (44 × 44), à côté du Pressable de la case, dans la vue qui les entoure. La légende
 * reçoit `action: true` (sa place est gardée). `photoHeight` : la hauteur de la photo (largeur × 5 / 4 par défaut). */
export function PieceCaptionAction({ layout, photoHeight = (layout.width * 5) / 4, children }: { layout: PieceCaptionLayout; photoHeight?: number; children: ReactNode }) {
  const top = photoHeight + PIECE_CAPTION.top + layout.nameHeight + PIECE_CAPTION.price + (layout.priceHeight - size.touchTarget) / 2;
  return <View style={[styles.action, { top }]}>{children}</View>;
}

/** Le lien vers la boutique, sous la légende : 13 demi-gras et le carré fléché (on quitte l'app). Le nom passe à la ligne
 * entre ses mots, il n'est jamais coupé ; le signe reste collé à son dernier mot. 44 points sous le doigt. */
export function PieceShopLink({
  label,
  onPress,
  width,
  accessibilityLabel,
  testID,
}: {
  /** Ce qui est écrit (« Maison Rivière »). */
  label: string;
  onPress: () => void;
  /** La largeur de la case. */
  width: number;
  /** Ce que VoiceOver lit (« Voir chez Maison Rivière, lien affilié ») ; absent : le nom écrit. */
  accessibilityLabel?: string;
  testID?: string;
}) {
  const cap = wordSafeMaxScale(label, font.caption, width - TEXT_SIGN.leave - TEXT_SIGN.gap);
  return (
    <Pressable onPress={onPress} style={withPressed([styles.shopLink, { maxWidth: width }])} accessibilityRole="link" accessibilityLabel={accessibilityLabel ?? label} testID={testID}>
      <SignedText text={label} sign="leave" style={styles.shopLabel} maxFontSizeMultiplier={cap} />
    </Pressable>
  );
}

const styles = themedStyles(() => ({
  caption: { marginTop: PIECE_CAPTION.top },
  name: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.encre },
  // Le détail va à droite ; s'il ne tenait pas (estimation trop juste), il passe à la ligne, à gauche.
  priceRow: { marginTop: PIECE_CAPTION.price, flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", justifyContent: "space-between", columnGap: PIECE_CAPTION.detail },
  beforeAction: { paddingRight: PIECE_CAPTION.action },
  lead: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: PIECE_CAPTION.beside, flexShrink: 1 },
  price: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
  state: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.signeMot },
  detail: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  // 13 à droite de la case : une icône de 18 au milieu de 44 arrive au ras du bord.
  action: { position: "absolute", right: -(size.touchTarget - 18) / 2, width: size.touchTarget, height: size.touchTarget, alignItems: "center", justifyContent: "center" },
  // 44 points sous le doigt pour une ligne de 18, sans rien décaler : l'air est pris dans l'écart entre deux rangées.
  shopLink: { alignSelf: "flex-start", paddingTop: 6, marginTop: -6, paddingBottom: 20, marginBottom: -20 },
  shopLabel: { fontSize: font.caption, lineHeight: lineHeight.caption, fontWeight: weight.semibold, color: color.encre },
}));
