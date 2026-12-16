import { useRef, useState } from "react";
import { Pressable, Text } from "react-native";
import type { Piece } from "@/api/types";
import { color, font, lineHeight, size, space } from "@/theme/tokens";
import { getActiveLocale, t } from "@/i18n";
import { formatReadAt } from "@/lib/format";
import { shownPrice } from "@/lib/shop-offer";
import { Button } from "@/components/button";
import { Sheet, type SheetHandle } from "@/components/sheet";
import { withPressed } from "@/theme/pressed";
import { themedStyles } from "@/theme/themed-styles";

// Retours du build 5 (demande 10 du fondateur : « pourquoi est-ce que j'ai
// encore des sites qui sont dits sans prix ») : « Prix lu sur le site ⓘ », à
// côté du prix que notre serveur a lu sur la page de la boutique
// (lib/shop-offer.ts). Même forme que « En stock ⓘ » (components/stock-note.tsx) :
// touchée, une feuille dit l'heure de la lecture et invite à vérifier le prix
// sur le site. Zone à part, jamais dans celle qui met la carte en grand.
// Sans prix lu : rien.

export function ShopPriceNote({ piece }: { piece: Pick<Piece, "priceFrom" | "currency" | "shopOffer" | "priceReadOnSite"> }) {
  const [open, setOpen] = useState(false);
  const price = shownPrice(piece);
  if (!price?.read || !piece.shopOffer) return null;
  const label = t.result.shopPrice.label;
  const when = formatReadAt(piece.shopOffer.readAt, getActiveLocale()) ?? "";
  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        // 32 points + 12 : la zone tactile minimale (44), sans mordre sur le lien de la boutique.
        hitSlop={{ top: 6, bottom: 6, left: 8, right: 8 }}
        style={withPressed(styles.note)}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={t.result.shopPrice.hint}
        testID="mention-prix-lu"
      >
        <Text style={styles.label}>
          {label} <Text style={styles.more}>ⓘ</Text>
        </Text>
      </Pressable>
      {open ? <ReadSheet title={label} body={t.result.shopPrice.explanation(when)} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

// Build 11 (troisième vague, 15 décembre 2026) : la feuille partagée (components/sheet.tsx) ; montée seulement
// ouverte, elle se ferme par sa référence pour garder son mouvement.
// Charte d'homogénéité (croquis 27 « La feuille type », R9 ; décision du fondateur du 16 décembre 2026) : le titre
// centré de la feuille commune, la phrase, et UN bouton principal commun en bas (« OK », glossaire R30).
/** La feuille d'une phrase (prix ou stock lu sur la page) : ce qui a été lu, quand, « OK ». */
export function ReadSheet({ title, body, onClose }: { title: string; body: string; onClose: () => void }) {
  const sheet = useRef<SheetHandle>(null);
  return (
    <Sheet ref={sheet} visible onClose={onClose} style={styles.sheet} title={title} footer={<Button label={t.result.shopPrice.close} onPress={() => sheet.current?.close()} fullWidth testID="mention-prix-lu-fermer" />}>
      <Text style={styles.body}>{body}</Text>
    </Sheet>
  );
}

// Mêmes mesures et mêmes couleurs que les mentions de boutique et de stock (contrastes déjà vérifiés).
const styles = themedStyles(() => ({
  note: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", minHeight: 32 },
  // Charte (R21) : le jeton des petits libellés de 12 pt (croquis validés), plus une taille écrite à la main.
  label: { fontSize: font.label, color: color.acier, flexShrink: 1 },
  more: { fontSize: font.label },
  // Sur un grand écran (site), la feuille garde la largeur du contenu ; 16 pt de marge (croquis 27).
  sheet: { width: "100%", maxWidth: size.contentMaxWidth, alignSelf: "center" },
  body: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier, paddingHorizontal: space.md, textAlign: "center" },
}));
