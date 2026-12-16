import { useRef, useState } from "react";
import { Pressable, Text } from "react-native";
import type { Piece } from "@/api/types";
import { color, font, lineHeight, size, space } from "@/theme/tokens";
import { getActiveLocale, t } from "@/i18n";
import { formatReadAt } from "@/lib/format";
import { shownStock } from "@/lib/shop-offer";
import { Button } from "@/components/button";
import { Sheet, type SheetHandle } from "@/components/sheet";
import { withPressed } from "@/theme/pressed";
import { themedStyles } from "@/theme/themed-styles";

// Stock affiché (lot « stock visible ») : « En stock » ou « Épuisée », quand
// Google le disait au moment de la recherche (apps/backend, migration 0056) ;
// rien quand c'est inconnu. Discrète, sous la proposition, à côté de sa
// mention de boutique (components/offer-mark.tsx), et de la même façon :
// touchée, une feuille d'une phrase dit d'où et de quand vient
// l'information. Zone à part, jamais dans celle qui met la carte en grand ;
// son libellé lu par VoiceOver dit déjà la source.

export function StockNote({ piece, withReadStock = true }: { piece: Pick<Piece, "inStock"> & Partial<Pick<Piece, "shopOffer" | "stockReadOnSite">>; withReadStock?: boolean }) {
  const [open, setOpen] = useState(false);
  // Retours du build 5 : le stock lu par notre serveur sur la page de la boutique, seulement si Google n'a rien dit
  // (lib/shop-offer.ts) — avec sa propre phrase, jamais « d'après Google ».
  // Cartes de grille (withReadStock à faux) : le stock lu n'y est pas montré (la carte est étroite : « Prix lu sur le
  // site » seul y tient sur une ligne) ; il l'est en grand.
  const found = shownStock(piece);
  const stock = found && (withReadStock || !found.read) ? found : null;
  if (!stock) return null;
  const label = stock.inStock ? t.result.stock.inStock : t.result.stock.soldOut;
  const readAt = stock.read ? piece.shopOffer?.readAt : undefined;
  const source = stock.read ? t.result.shopPrice.stockSource : t.result.stock.source;
  const explanation = stock.read && readAt ? t.result.shopPrice.stockExplanation(formatReadAt(readAt, getActiveLocale()) ?? "") : t.result.stock.explanation;
  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        // 32 points + 12 : la zone tactile minimale (44), sans mordre sur le lien de la boutique.
        hitSlop={{ top: 6, bottom: 6, left: 8, right: 8 }}
        style={withPressed(styles.note)}
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${source}`}
        accessibilityHint={t.result.stock.hint}
        testID="mention-stock"
      >
        <Text style={stock.inStock ? [styles.label, styles.inStock] : styles.label}>
          {label} <Text style={styles.more}>ⓘ</Text>
        </Text>
      </Pressable>
      {open ? <StockSheet title={label} body={explanation} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

// Build 11 (troisième vague, 15 décembre 2026) : la feuille partagée (components/sheet.tsx) ; montée seulement
// ouverte, elle se ferme par sa référence pour garder son mouvement.
// Charte d'homogénéité (croquis 27 « La feuille type », R9 ; décision du fondateur du 16 décembre 2026) : le titre
// centré de la feuille commune, la phrase, et UN bouton principal commun en bas (« OK », glossaire R30).
/** La feuille d'une phrase : l'état touché, d'où et de quand il vient, « OK ». */
function StockSheet({ title, body, onClose }: { title: string; body: string; onClose: () => void }) {
  const sheet = useRef<SheetHandle>(null);
  return (
    <Sheet ref={sheet} visible onClose={onClose} style={styles.sheet} title={title} footer={<Button label={t.result.stock.close} onPress={() => sheet.current?.close()} fullWidth testID="mention-stock-fermer" />}>
      <Text style={styles.body}>{body}</Text>
    </Sheet>
  );
}

// Mêmes mesures et mêmes couleurs que la mention de boutique (contrastes déjà vérifiés).
const styles = themedStyles(() => ({
  note: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", minHeight: 32 },
  // Charte (R21) : le jeton des petits libellés de 12 pt (croquis validés), plus une taille écrite à la main.
  label: { fontSize: font.label, color: color.acier, flexShrink: 1 },
  inStock: { color: color.vert },
  more: { fontSize: font.label },
  // Sur un grand écran (site), la feuille garde la largeur du contenu ; 16 pt de marge (croquis 27).
  sheet: { width: "100%", maxWidth: size.contentMaxWidth, alignSelf: "center" },
  body: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier, paddingHorizontal: space.md, textAlign: "center" },
}));
