import { useEffect, useRef } from "react";
import { AccessibilityInfo, Platform, Pressable, Text, View, type LayoutChangeEvent } from "react-native";
import { color, font, space } from "@/theme/tokens";
import { lienSouligne } from "@/theme/accent";
import { t } from "@/i18n";
import type { KeptAlert } from "@/lib/keep-alert";
import { keptNoticeAnnounces, type AnnouncedNotice } from "@/lib/kept-notice-state";
import { themedStyles } from "@/theme/themed-styles";

/** Après « Garder » (lot « premier essai ») : où va la pièce, et le lien pour
 * l'y retrouver — les Envies sont le 3ᵉ onglet du Profil, qui s'ouvre sur le
 * Vault. Annoncé aussi sur iPhone (VoiceOver ignore les zones annoncées).
 * Parcours 3 : l'alerte de baisse de prix allumée par « Garder » (`alert`
 * « on ») le dit ; coupée, « Alerte désactivée » ; jamais allumée (« none »), le message d'avant.
 * Retour du fondateur sur le build 13 (26 décembre 2026 : « je peux pas régler l'alerte directement depuis mes résultats ») :
 * « Régler l'alerte » (`onEdit`) ouvre la feuille de la cloche, la même que dans les Envies, où elle se coupe aussi ;
 * `below` : le prix choisi par la personne, écrit dans la phrase.
 * `onLayout` : l'écran le fait voir quand il arrive derrière la barre du bas (lib/result-scroll.ts, noticeScrollTarget).
 * `pieceId` : la pièce de la grande carte ; le message n'est pas relu quand elle passe d'une pièce gardée à une autre
 * (lib/kept-notice-state.ts). */
export function KeptNotice({ pieceId, onOpen, alert = "none", below = null, onEdit, onLayout }: { pieceId: string; onOpen: () => void; alert?: KeptAlert; below?: string | null; onEdit?: () => void; onLayout?: (event: LayoutChangeEvent) => void }) {
  const text = alert === "on" ? (below ? t.firstTry.keptWithAlertBelow(below) : t.firstTry.keptWithAlert) : alert === "off" ? t.firstTry.alertTurnedOff : t.firstTry.kept;
  const announced = useRef<AnnouncedNotice | null>(null);
  useEffect(() => {
    const next = { pieceId, text };
    if (keptNoticeAnnounces(announced.current, next) && Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(text);
    announced.current = next;
  }, [pieceId, text]);

  return (
    <View accessibilityLiveRegion="polite" onLayout={onLayout}>
      <View style={styles.row}>
        <Text style={styles.text}>{text}</Text>
        {alert !== "none" && onEdit ? (
          <Pressable onPress={onEdit} hitSlop={8} style={styles.link} accessibilityRole="button" testID="regler-alerte">
            <Text style={styles.linkLabel}>{t.firstTry.editAlert}</Text>
          </Pressable>
        ) : null}
        <Pressable onPress={onOpen} hitSlop={8} style={styles.link} accessibilityRole="link">
          <Text style={styles.linkLabel}>{t.firstTry.viewWishlist}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = themedStyles(() => ({
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: space.md, marginTop: space.xs },
  text: { fontSize: font.caption, color: color.acier },
  link: { minHeight: 44, justifyContent: "center" },
  linkLabel: { ...lienSouligne, fontSize: font.caption, color: color.vert, fontWeight: "600" },
}));
