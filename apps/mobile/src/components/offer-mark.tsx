import { createContext, useContext, useRef, useState } from "react";
import { Pressable, Text } from "react-native";
import type { Piece } from "@/api/types";
import { color, font, radius, space } from "@/theme/tokens";
import { t } from "@/i18n";
import { VerifiedIcon } from "@/components/icons";
import { Sheet, type SheetHandle } from "@/components/sheet";
import { themedStyles } from "@/theme/themed-styles";

// Boutiques douteuses (lot « recherche confiance ») : la mention d'une offre,
// décidée par le serveur (apps/backend/src/lib/shopTrust.ts) — « Boutique
// officielle de la marque », « Boutique connue », ou « Prix inhabituellement bas », un constat, jamais une
// accusation. Discrète, sous la proposition ; touchée, une feuille d'une
// phrase dit ce que fait Spotto. Zone à part, jamais dans celle qui met la
// carte en grand (VoiceOver la lit juste après la carte). Sans mention
// (ancien serveur, offre ordinaire) : rien.

/** Retours du build 5 (boutique de la marque en premier, lib/price-first.ts) : le résultat affiché contient une pièce
 * chez sa marque (`brandShop`) — la feuille ⓘ dit alors la règle nouvelle ; sinon l'ancienne phrase, qui reste exacte. */
export const BrandShopFirstContext = createContext(false);

export function OfferMarkNote({ piece }: { piece: Pick<Piece, "offerMark"> }) {
  const [open, setOpen] = useState(false);
  const brandFirst = useContext(BrandShopFirstContext);
  const mark = piece.offerMark;
  if (!mark) return null;
  const label = t.result.offerMark[mark];
  const known = mark === "known_shop" || mark === "official_shop";
  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        // 32 points + 12 : la zone tactile minimale (44), sans mordre sur le lien de la boutique.
        hitSlop={{ top: 6, bottom: 6, left: 8, right: 8 }}
        style={styles.note}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={t.result.offerMark.hint}
        testID="mention-offre"
      >
        {known ? <VerifiedIcon size={12} tint={color.vert} /> : null}
        <Text style={known ? [styles.label, styles.known] : styles.label}>
          {label} <Text style={styles.more}>ⓘ</Text>
        </Text>
      </Pressable>
      {open ? <OfferMarkSheet title={label} body={brandFirst ? t.result.brandFirstExplanation : t.result.offerMark.explanation} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

// Build 11 (troisième vague, 15 décembre 2026) : la feuille partagée (components/sheet.tsx) ; montée seulement
// ouverte, elle se ferme par sa référence pour garder son mouvement.
/** La feuille d'une phrase : la mention touchée, ce que fait Spotto, « J'ai compris ». */
function OfferMarkSheet({ title, body, onClose }: { title: string; body: string; onClose: () => void }) {
  const sheet = useRef<SheetHandle>(null);
  return (
    <Sheet ref={sheet} visible onClose={onClose} style={styles.sheet}>
      <Text style={styles.title} accessibilityRole="header">
        {title}
      </Text>
      <Text style={styles.body}>{body}</Text>
      <Pressable style={styles.close} onPress={() => sheet.current?.close()} accessibilityRole="button" testID="mention-offre-fermer">
        <Text style={styles.closeLabel}>{t.result.offerMark.close}</Text>
      </Pressable>
    </Sheet>
  );
}

const styles = themedStyles(() => ({
  note: { flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-start", minHeight: 32 },
  label: { fontSize: 12, color: color.acier, flexShrink: 1 },
  known: { color: color.vert, fontWeight: "600" },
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
