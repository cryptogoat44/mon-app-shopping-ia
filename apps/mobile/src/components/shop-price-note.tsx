import { useRef, useState } from "react";
import { Pressable, Text } from "react-native";
import type { Piece } from "@/api/types";
import { color, font, radius, space } from "@/theme/tokens";
import { getActiveLocale, t } from "@/i18n";
import { formatReadAt } from "@/lib/format";
import { shownPrice } from "@/lib/shop-offer";
import { Sheet, type SheetHandle } from "@/components/sheet";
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
        style={styles.note}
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
/** La feuille d'une phrase (prix ou stock lu sur la page) : ce qui a été lu, quand, « J'ai compris ». */
export function ReadSheet({ title, body, onClose }: { title: string; body: string; onClose: () => void }) {
  const sheet = useRef<SheetHandle>(null);
  return (
    <Sheet ref={sheet} visible onClose={onClose} style={styles.sheet}>
      <Text style={styles.title} accessibilityRole="header">
        {title}
      </Text>
      <Text style={styles.body}>{body}</Text>
      <Pressable style={styles.close} onPress={() => sheet.current?.close()} accessibilityRole="button" testID="mention-prix-lu-fermer">
        <Text style={styles.closeLabel}>{t.result.shopPrice.close}</Text>
      </Pressable>
    </Sheet>
  );
}

// Mêmes mesures et mêmes couleurs que les mentions de boutique et de stock (contrastes déjà vérifiés).
const styles = themedStyles(() => ({
  note: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", minHeight: 32 },
  label: { fontSize: 12, color: color.acier, flexShrink: 1 },
  more: { fontSize: 12 },
  sheet: {
    paddingHorizontal: space.lg,
    paddingBottom: space.xl,
    width: "100%",
    maxWidth: 560,
    alignSelf: "center",
  },
  title: { fontSize: font.body, fontWeight: "600", color: color.encre, textAlign: "center" },
  body: { fontSize: font.secondary, color: color.acier, lineHeight: 21, marginTop: space.sm, textAlign: "center" },
  close: { marginTop: space.lg, minHeight: 48, borderRadius: radius.md, backgroundColor: color.vert, alignItems: "center", justifyContent: "center" },
  closeLabel: { fontSize: font.body, fontWeight: "600", color: color.blanc },
}));
