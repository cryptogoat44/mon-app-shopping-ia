import { useEffect, useRef } from "react";
import { Pressable, Text, useWindowDimensions, type StyleProp, type ViewStyle } from "react-native";
import { color, font, lineHeight } from "@/theme/tokens";
import { ACCESSIBILITY_TEXT_SCALE_FROM, contentWidth, wordSafeMaxScale } from "@/lib/text-fit";
import { ChevronIcon } from "@/components/icons";
import { t } from "@/i18n";
import { reportStockGone } from "@/lib/api";
import { confirmDestructive } from "@/lib/confirm";
import { useToast } from "@/lib/toast-context";
import { isAlertsUnavailable, stockReportErrorMessage, stockReportRequest, type StockReportTarget } from "@/lib/wish-alerts";
import { pressedStyle } from "@/theme/pressed";
import { themedStyles } from "@/theme/themed-styles";

// Lot 2 — « Plus disponible » : un lien discret, en gris, sous une
// proposition (grande carte, sections, liste triée par prix) ou sur la fiche
// d'une envie, puis une confirmation. Le serveur marque la pièce épuisée pour
// les membres qui la suivent, SANS leur envoyer d'alerte ; son retour en
// stock, plus tard, pourra les prévenir. Personne ne sait qui a signalé.

/** « Plus disponible ? » : zone séparée de la carte (jamais dans la zone qui
 * la met en grand). Le nom de la pièce est lu par VoiceOver.
 * Recette du lot 9 (plus grande taille du texte sur l'iPhone SE, retours du build 12, point 80 c : « Plus disponible ? »
 * raccourci ; sur le site, la ligne sortait de l'écran des deux côtés) : une ligne jusqu'à la plus grande taille
 * ordinaire, comme avant ; aux tailles d'accessibilité, le lien passe à la ligne entre ses mots (« disponible ? » reste
 * entier : espace insécable), centré, jamais plus large que la page, et ne grandit que tant que chaque mot tient sur la
 * largeur de la page (lib/text-fit.ts ; les deux écrans le posent au milieu de la page, 16 pt de marge). */
export function StockReportLink({ pieceName, onPress, style }: { pieceName: string; onPress: () => void; style?: StyleProp<ViewStyle> }) {
  const { width, fontScale } = useWindowDimensions();
  const wraps = fontScale >= ACCESSIBILITY_TEXT_SCALE_FROM;
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.link, style, pressed ? pressedStyle : null]} accessibilityRole="button" accessibilityLabel={t.wishAlerts.reportLinkLabel(pieceName)} testID="plus-disponible">
      <Text
        style={wraps ? [styles.linkLabel, styles.linkLabelWrapped] : styles.linkLabel}
        numberOfLines={wraps ? undefined : 1}
        maxFontSizeMultiplier={wordSafeMaxScale(t.wishAlerts.reportLink, font.caption, contentWidth(width))}
      >
        {t.wishAlerts.reportLink}
      </Text>
      <ChevronIcon direction="right" size={16} tint={color.acier} strokeWidth={1.6} />
    </Pressable>
  );
}

/** La confirmation. Posée dès que `target` n'est plus null ; `onReported` après un signalement accepté.
 * Charte d'homogénéité (règle R3 ; croquis 18 « Supprimer, alerte au centre », décision du fondateur du 16 décembre
 * 2026) : un signalement qu'on ne peut pas reprendre se confirme par l'alerte au centre commune (lib/confirm.ts) :
 * la question en titre, une ligne courte (ce que devient la pièce, et que personne ne saura qui l'a signalée),
 * « Annuler » et « Oui, plus disponible ». Plus de feuille : l'envoi se fait ensuite, et son issue se dit par un
 * message court (« Merci, c'est noté », ou l'erreur). Même nom et mêmes propriétés pour les écrans. */
export function StockReportSheet({ target, onClose, onReported }: { target: StockReportTarget | null; onClose: () => void; onReported?: (target: StockReportTarget) => void }) {
  const { showToast } = useToast();
  const sending = useRef(false);

  async function confirm(current: StockReportTarget) {
    // Jamais deux envois pour un seul signalement.
    if (sending.current) return;
    sending.current = true;
    try {
      await reportStockGone(stockReportRequest(current));
      showToast(t.wishAlerts.reportDone);
      onReported?.(current);
    } catch (e) {
      // Alertes devenues indisponibles : le lien disparaît, sans message.
      if (!isAlertsUnavailable(e)) showToast(stockReportErrorMessage(e));
    } finally {
      sending.current = false;
      onClose();
    }
  }

  // Une pièce visée (un toucher sur « Plus disponible ? ») : une question. Rien n'est envoyé sans le bouton de l'action.
  useEffect(() => {
    if (!target) return;
    confirmDestructive({
      title: t.wishAlerts.reportTitle,
      message: t.wishAlerts.reportBody,
      confirmLabel: t.wishAlerts.reportConfirm,
      onConfirm: () => void confirm(target),
      onCancel: onClose,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);

  return null;
}

const styles = themedStyles(() => ({
  // maxWidth : jamais plus large que la rangée qui le porte (recette du lot 9).
  link: { minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "space-between", alignSelf: "flex-start", maxWidth: "100%" },
  linkLabel: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.encre },
  linkLabelWrapped: { textAlign: "center" },
}));
