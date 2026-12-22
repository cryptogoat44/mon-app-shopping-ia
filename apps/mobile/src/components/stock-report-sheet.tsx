import { useEffect, useRef } from "react";
import { ActionLine } from "@/components/action-line";
import { t } from "@/i18n";
import { reportStockGone } from "@/lib/api";
import { confirmDestructive } from "@/lib/confirm";
import { useToast } from "@/lib/toast-context";
import { isAlertsUnavailable, stockReportErrorMessage, stockReportRequest, type StockReportTarget } from "@/lib/wish-alerts";

// Lot 2 — « Plus disponible » : un lien discret, en gris, sous une
// proposition (grande carte, sections, liste triée par prix) ou sur la fiche
// d'une envie, puis une confirmation. Le serveur marque la pièce épuisée pour
// les membres qui la suivent, SANS leur envoyer d'alerte ; son retour en
// stock, plus tard, pourra les prévenir. Personne ne sait qui a signalé.

/** « Plus disponible ? » : la ligne d'action commune (version 6), à poser dans <ActionLines>, séparée de la carte (jamais
 * dans la zone qui la met en grand). Le nom de la pièce est lu par VoiceOver. En très grand texte, elle passe à la ligne
 * entre ses mots (« disponible ? » reste entier : espace insécable), jamais coupée ni plus large que la page. */
export function StockReportLink({ pieceName, onPress }: { pieceName: string; onPress: () => void }) {
  return <ActionLine label={t.wishAlerts.reportLink} accessibilityLabel={t.wishAlerts.reportLinkLabel(pieceName)} onPress={onPress} testID="plus-disponible" />;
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
