import { useEffect, useState, type ReactNode } from "react";
import { Modal, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { color, font, space } from "@/theme/tokens";
import { t } from "@/i18n";
import type { MessageAction } from "@/lib/conversations";
import { menuBottom, menuPlacement } from "@/lib/message-thread";
import { useKeyboardHeight } from "@/lib/toast-context";
import { FeedIcon, HeartIcon } from "@/components/icons";
import { BlockIcon, FlagIcon, ReplyIcon, TrashIcon } from "@/components/message-icons";
import { GlassSurface, useMessageGlass } from "@/components/message-glass";
import { themedStyles } from "@/theme/themed-styles";

// Ce qu'on peut faire d'un message (lot « messages, plus de confort ») :
// l'aimer, y répondre, le supprimer (confirmé ici), le signaler ou bloquer la
// personne. « Signaler » et « Bloquer » passent la main au menu existant
// (règle 1.2 d'Apple : son chemin ne change pas ; ce menu ne s'ouvre qu'une
// fois celui-ci fermé, `onDismissed`). « Voir la publication » : pour
// VoiceOver, qui ne peut pas toucher la carte dans la bulle. La liste des
// actions vient de lib/conversations.ts (messageActionsFor).
// Build 11 (croquis « Menu en verre » validé par le fondateur le 14 décembre
// 2026 : « le menu en verre sur les messages seulement ») : plus de feuille
// qui monte du bas. Un appui long sur le message pose un menu en verre dépoli
// juste sous lui ; le message est soulevé (`preview`, sa copie, une ombre
// légère), la conversation reste visible derrière, voilée, et dépolie au
// travers du menu par le verre de l'iPhone (iOS 26). « Réduire la
// transparence », ou pas de verre : un menu plein, comme le croquis
// « Transparence et mouvements réduits ». Il apparaît en fondu, ce que demande
// aussi « Réduire les animations ». Fermer : toucher à côté (VoiceOver :
// « Annuler », ou le geste d'échappement). Après la revue : appui long en
// écrivant, le clavier reste ouvert au-dessus du menu ; le menu se pose donc
// au-dessus de lui (menuBottom), jamais dessous.

/** Libellés lus à l'affichage (la langue peut changer pendant que l'app est ouverte). */
export function actionLabel(action: MessageAction): string {
  const labels: Record<MessageAction, string> = {
    openPost: t.messageActions.viewPost,
    like: t.messageActions.like,
    unlike: t.messageActions.unlike,
    reply: t.messageActions.reply,
    delete: t.messageActions.delete,
    report: t.messageActions.report,
    block: t.messageActions.block,
  };
  return labels[action];
}

/** En rouge, dans le second groupe du menu (le croquis : « Signaler », « Bloquer »). */
const DESTRUCTIVE: readonly MessageAction[] = ["delete", "report", "block"];

/** Le message touché, dans la fenêtre (measureInWindow). */
export interface MessageMenuAnchor {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Largeur du menu, comme le croquis. */
const MENU_WIDTH = 250;
/** Hauteur d'une ligne du menu, et l'espace entre ses deux groupes : la hauteur attendue avant la première mesure. */
const ITEM_HEIGHT = 48;
const GROUP_GAP = 6;
/** Entre le message soulevé et le menu. */
const ANCHOR_GAP = 10;

function ActionIcon({ action }: { action: MessageAction }) {
  if (action === "like" || action === "unlike") return <HeartIcon size={20} tint={color.encre} filled={action === "unlike"} />;
  if (action === "reply") return <ReplyIcon />;
  if (action === "openPost") return <FeedIcon size={20} />;
  if (action === "delete") return <TrashIcon />;
  if (action === "report") return <FlagIcon />;
  return <BlockIcon />;
}

export function MessageActionsSheet({
  visible,
  actions,
  onClose,
  onDismissed,
  onAction,
  anchor,
  mine = false,
  preview,
  confirmDeleteFirst = false,
}: {
  visible: boolean;
  actions: readonly MessageAction[];
  onClose: () => void;
  /** Le menu a fini de se fermer (iPhone) : une autre fenêtre peut alors s'ouvrir. */
  onDismissed?: () => void;
  /** L'action choisie ; « Supprimer » n'arrive ici qu'une fois confirmé. */
  onAction: (action: MessageAction) => void;
  /** Le message touché ; absent (action de VoiceOver) : le menu au milieu de l'écran, sans message soulevé. */
  anchor?: MessageMenuAnchor | null;
  /** Le menu se range du côté de l'auteur du message (à droite pour les vôtres). */
  mine?: boolean;
  /** La copie du message, posée au-dessus du voile, à sa place. */
  preview?: ReactNode;
  /** « Supprimer » choisi par VoiceOver sur la bulle : la confirmation tout de suite. */
  confirmDeleteFirst?: boolean;
}) {
  const glass = useMessageGlass();
  const insets = useSafeAreaInsets();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const keyboardHeight = useKeyboardHeight();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [menuHeight, setMenuHeight] = useState(0);
  useEffect(() => {
    if (visible) setConfirmDelete(confirmDeleteFirst);
  }, [visible, confirmDeleteFirst]);

  function choose(action: MessageAction) {
    if (action === "delete" && !confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    onClose();
    onAction(action);
  }

  const groups = [actions.filter((action) => !DESTRUCTIVE.includes(action)), actions.filter((action) => DESTRUCTIVE.includes(action))].filter(
    (group) => group.length > 0
  );
  // Avant la première mesure : la hauteur attendue ; ensuite, la vraie (texte agrandi compris).
  const height = menuHeight > 0 ? menuHeight : actions.length * ITEM_HEIGHT + Math.max(0, groups.length - 1) * GROUP_GAP;
  const cardWidth = Math.min(MENU_WIDTH, screenWidth - 2 * space.md);
  // Le bas utilisable : au-dessus du bord sûr, ou du clavier s'il est ouvert.
  const bottom = menuBottom({ windowHeight: screenHeight, insetBottom: insets.bottom, keyboardHeight, margin: space.md });
  const place = anchor
    ? menuPlacement({
        anchorTop: anchor.y,
        anchorHeight: anchor.height,
        menuHeight: height,
        top: insets.top + space.sm,
        bottom,
        gap: ANCHOR_GAP,
      })
    : null;
  const side = anchor
    ? mine
      ? { right: Math.max(space.md, screenWidth - anchor.x - anchor.width) }
      : { left: Math.max(space.md, anchor.x) }
    : { left: (screenWidth - cardWidth) / 2 };
  // Sans message soulevé (VoiceOver, « ••• » du site) : au milieu de l'écran, sans descendre sous le clavier.
  const top = place ? place.menuTop : Math.max(insets.top + space.sm, Math.min((screenHeight - height) / 2, bottom - height));

  return (
    <Modal visible={visible} animationType="fade" transparent onRequestClose={onClose} onDismiss={onDismissed}>
      <View style={styles.root} accessibilityViewIsModal onAccessibilityEscape={onClose}>
        {/* La conversation derrière : voilée (le voile des feuilles). Pas un second verre plein écran :
            un verre posé sur un autre verre ne le dépolit pas, le menu perdrait son effet. */}
        <View style={[StyleSheet.absoluteFill, styles.voile]} pointerEvents="none" />
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel={t.moderation.cancel} />
        {preview && anchor && place ? (
          <View
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[
              styles.preview,
              { left: anchor.x, width: anchor.width, top: place.previewTop },
              place.previewHeight < anchor.height ? { height: place.previewHeight, overflow: "hidden" } : null,
            ]}
          >
            {preview}
          </View>
        ) : null}
        <View style={[styles.menu, side, { top, width: cardWidth }]} onLayout={(event) => setMenuHeight(event.nativeEvent.layout.height)} testID="actions-message">
          {/* Réactions (plusieurs emojis, demandées par un testeur) : leur croquis est en attente.
              Leur rangée viendra ici, au-dessus des actions, dans sa propre capsule de verre. */}
          <GlassSurface glass={glass} solid={styles.cardSolid} style={styles.card}>
            {confirmDelete ? (
              <>
                <Text style={styles.confirmText} accessibilityRole="alert">
                  {t.messageActions.deleteConfirm}
                </Text>
                <View style={styles.lineFull} />
                <Pressable
                  style={({ pressed }) => [styles.item, pressed ? styles.itemPressed : null]}
                  onPress={() => choose("delete")}
                  accessibilityRole="button"
                  accessibilityLabel={t.messageActions.delete}
                  testID="action-message-delete-confirm"
                >
                  <Text style={[styles.itemLabel, styles.itemLabelDestructive]}>{t.messageActions.delete}</Text>
                  <TrashIcon />
                </Pressable>
                <View style={styles.line} />
                <Pressable
                  style={({ pressed }) => [styles.item, pressed ? styles.itemPressed : null]}
                  onPress={onClose}
                  accessibilityRole="button"
                  accessibilityLabel={t.moderation.cancel}
                >
                  <Text style={styles.itemLabel}>{t.moderation.cancel}</Text>
                </Pressable>
              </>
            ) : (
              groups.map((group, groupIndex) => (
                <View key={group[0]}>
                  {groupIndex > 0 ? <View style={styles.groupGap} /> : null}
                  {group.map((action, index) => (
                    <View key={action}>
                      {index > 0 ? <View style={styles.line} /> : null}
                      <Pressable
                        style={({ pressed }) => [styles.item, pressed ? styles.itemPressed : null]}
                        onPress={() => choose(action)}
                        accessibilityRole="button"
                        accessibilityLabel={actionLabel(action)}
                        testID={`action-message-${action}`}
                      >
                        <Text style={[styles.itemLabel, DESTRUCTIVE.includes(action) ? styles.itemLabelDestructive : null]}>{actionLabel(action)}</Text>
                        <ActionIcon action={action} />
                      </Pressable>
                    </View>
                  ))}
                </View>
              ))
            )}
          </GlassSurface>
        </View>
      </View>
    </Modal>
  );
}

const styles = themedStyles(() => ({
  root: { flex: 1 },
  voile: { backgroundColor: color.voile },
  preview: { position: "absolute" },
  menu: { position: "absolute" },
  // Coins du croquis (18). Sans verre : une carte pleine, avec une ombre légère comme le bandeau (notice-banner),
  // d'une couleur d'ombre dans les deux thèmes (`ombre` ; l'encre faisait un halo ivoire en sombre).
  // Rien n'est peint dans les coins (lignes et bande sont à l'intérieur) : pas de découpe, qui couperait l'ombre.
  card: { borderRadius: 18, borderCurve: "continuous" },
  cardSolid: {
    backgroundColor: color.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.filet,
    shadowColor: color.ombre,
    shadowOpacity: 0.12,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 10 },
    elevation: 6,
  },
  item: {
    minHeight: ITEM_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
  },
  itemPressed: { opacity: 0.5 },
  itemLabel: { flexShrink: 1, fontSize: font.body, color: color.encre },
  itemLabelDestructive: { color: color.danger },
  line: { height: StyleSheet.hairlineWidth, backgroundColor: color.filet, marginLeft: space.md },
  lineFull: { height: StyleSheet.hairlineWidth, backgroundColor: color.filet },
  groupGap: { height: GROUP_GAP, backgroundColor: color.filet, opacity: 0.5 },
  confirmText: { fontSize: font.secondary, color: color.encre, lineHeight: 20, paddingHorizontal: space.md, paddingTop: space.md, paddingBottom: space.sm + 4 },
}));
