import { useEffect, useLayoutEffect, useRef } from "react";
import * as Haptics from "expo-haptics";
import { REPORT_REASONS, type ReportReason } from "@monapp/shared-types";
import { ApiError, blockUser, reportContent } from "@/lib/api";
import { t } from "@/i18n";
import { useToast } from "@/lib/toast-context";
import { useAuth } from "@/lib/auth-context";
import { forgetBlockedProfile } from "@/lib/recent-profiles-store";
import { reportReasonLabel } from "@/lib/moderation-labels";
import { isContentReport, reportMenuLabel, reportRequest, type ReportTarget } from "@/lib/report-target";
import { confirmDestructive } from "@/lib/confirm";
import type { MenuAction } from "@/lib/native-menus";
import { ActionSheet } from "@/components/action-menu";

// « Signaler » et « Bloquer » (règle 1.2 d'Apple), les mêmes partout : publication, profil, résultat de recherche,
// commentaire, pièce reçue, collection d'un ami, message.
// Charte d'homogénéité (16 décembre 2026, règles R2, R3 et R4 ; croquis 24 « Publication », validé par le fondateur le
// même jour : « « ••• » ou appui long sur la publication → ce menu d'iOS (le même partout : profils, commentaires,
// pièces reçues). Bloquer → alerte au centre. ») :
// - `useReportBlock().actionsFor(…)` donne les actions du menu « ••• » d'iOS (components/action-menu.tsx, ActionMenu)
//   et de l'appui long (ActionContextMenu) : l'action propre à l'écran en tête (« Retirer ma mention »), puis
//   « Signaler › » et ses motifs en sous-menu, puis « Bloquer » en rouge ;
// - « Bloquer » ne bloque rien tout de suite : l'alerte au centre (lib/confirm.ts) pose la question courte, et seul son
//   bouton rouge bloque ;
// - `ReportBlockMenu` (la feuille) reste pour les écrans qui l'ouvrent eux-mêmes (messagerie, pièces reçues,
//   collections d'un ami) : la feuille commune des menus, mêmes actions ; ouverte sur « Bloquer », l'alerte seule.

/** La clé du sous-menu « Signaler › ». */
export const REPORT_MENU_KEY = "report";

export interface ReportBlockOptions {
  /** Le nom du compte (« Bloquer atelier.nora », croquis 24) ; absent : « Bloquer ce compte ». */
  name?: string;
  onBlocked?: (userId: string) => void;
  /** Chantier 3 (règle 1.2 d'Apple) : le contenu signalé (publication, commentaire, pièce reçue) disparaît aussitôt
   * de ce que voit la personne qui l'a signalé ; le serveur ne le lui renvoie plus. */
  onReported?: () => void;
  /** Une action de plus, en tête du menu (migration 0046 : « Retirer ma mention » sur un commentaire qui mentionne le
   * lecteur). */
  extraAction?: { label: string; onPress: () => void };
}

/** Signaler et bloquer, pour un écran : les actions d'un menu, et les deux gestes eux-mêmes. */
export function useReportBlock() {
  const { showToast } = useToast();
  const owner = useAuth().session?.user.id;

  // Build 12, lot 7 (fluidité, audit du 18 décembre 2026) : seule la demande au serveur dans le `try` (le compilateur
  // React ne sait pas y lire une condition et laissait ce crochet de côté : ses actions, recréées à chaque rendu,
  // redessinaient toutes les publications du Fil) ; la suite, sans rien qui puisse échouer, après.
  async function handleReport(target: ReportTarget, reason: ReportReason, onReported?: () => void) {
    try {
      await reportContent(reportRequest(target, reason));
    } catch (e) {
      showToast(e instanceof ApiError ? e.message : t.moderation.reportError);
      return;
    }
    // Un contenu (pas un profil) signalé ne vous est plus montré.
    const content = isContentReport(target);
    showToast(content && onReported ? t.accountSafety.reportedHidden : t.moderation.reportSuccess);
    if (content) onReported?.();
  }

  async function handleBlock(userId: string, onBlocked?: (userId: string) => void) {
    try {
      await blockUser(userId);
    } catch (e) {
      showToast(e instanceof ApiError ? e.message : t.moderation.blockError);
      return;
    }
    // Build 11 : le compte bloqué quitte « Récents » de la recherche de profils (avant le retour à l'écran d'avant).
    forgetBlockedProfile(owner, userId);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    showToast(t.moderation.blockSuccess);
    onBlocked?.(userId);
  }

  /** « Bloquer » : l'alerte au centre (R3), une question courte et une ligne ; seul le bouton rouge bloque. */
  function askBlock(userId: string, options: Pick<ReportBlockOptions, "name" | "onBlocked"> = {}) {
    confirmDestructive({
      title: options.name ? t.moderation.blockConfirmNamed(options.name) : t.moderation.blockConfirm,
      message: t.moderation.blockConfirmLine,
      confirmLabel: t.moderation.blockConfirmCta,
      onConfirm: () => void handleBlock(userId, options.onBlocked),
    });
  }

  /** Les motifs de « Signaler › », lus à l'affichage (jamais figés au chargement du module : la langue change). */
  function reportReasons(target: ReportTarget, onReported?: () => void): MenuAction[] {
    return REPORT_REASONS.map((reason) => ({ key: reason, label: reportReasonLabel(reason), onPress: () => void handleReport(target, reason, onReported) }));
  }

  /** Les actions du menu « ••• » ou de l'appui long d'un compte ou d'un contenu. */
  function actionsFor(target: ReportTarget, options: ReportBlockOptions = {}): MenuAction[] {
    const { extraAction, name, onBlocked, onReported } = options;
    const actions: MenuAction[] = [];
    if (extraAction) actions.push({ key: "extra", label: extraAction.label, systemImage: "minus.circle", onPress: extraAction.onPress });
    actions.push({ key: REPORT_MENU_KEY, label: reportMenuLabel(target), systemImage: "flag", submenu: reportReasons(target, onReported) });
    actions.push({
      key: "block",
      label: name ? t.moderation.blockNamed(name) : t.moderation.block,
      systemImage: "hand.raised",
      destructive: true,
      onPress: () => askBlock(target.userId, { name, onBlocked }),
    });
    return actions;
  }

  return { actionsFor, askBlock, reportReasons };
}

type Step = "root" | "report" | "confirmBlock";

interface ReportBlockMenuProps extends ReportTarget {
  visible: boolean;
  onClose: () => void;
  name?: string;
  onBlocked?: (userId: string) => void;
  onReported?: () => void;
  extraAction?: { label: string; onPress: () => void };
  /** Lot « messages, plus de confort » : la feuille des actions d'un message a déjà fait choisir « Signaler » ou
   * « Bloquer » ; le menu s'ouvre alors sur la liste des motifs, ou c'est l'alerte du blocage, seule. */
  initialStep?: Step;
}

/** La feuille « Signaler / Bloquer » des écrans qui l'ouvrent eux-mêmes : la feuille commune des menus
 * (components/action-menu.tsx, ActionSheet), avec les actions de `useReportBlock`. */
export function ReportBlockMenu({ visible, onClose, name, onBlocked, onReported, extraAction, initialStep, ...target }: ReportBlockMenuProps) {
  const reportBlock = useReportBlock();
  // Ouverte sur « Bloquer » : pas de feuille, l'alerte au centre tout de suite, une fois par ouverture.
  const asking = visible && initialStep === "confirmBlock";
  const latest = useRef({ onClose, askBlock: () => reportBlock.askBlock(target.userId, { name, onBlocked }) });
  useLayoutEffect(() => {
    latest.current = { onClose, askBlock: () => reportBlock.askBlock(target.userId, { name, onBlocked }) };
  });
  useEffect(() => {
    if (!asking) return;
    latest.current.onClose();
    latest.current.askBlock();
  }, [asking]);

  const reportOnly = initialStep === "report";
  const actions = reportOnly ? reportBlock.reportReasons(target, onReported) : reportBlock.actionsFor(target, { name, onBlocked, onReported, extraAction });
  return <ActionSheet visible={visible && !asking} onClose={onClose} title={reportOnly ? reportMenuLabel(target) : undefined} actions={actions} />;
}
