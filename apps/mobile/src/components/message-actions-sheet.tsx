import { useEffect, useRef, useState, type ReactNode } from "react";
import { Animated, Modal, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { MESSAGE_REACTION_KINDS, type MessageReactionKind } from "@monapp/shared-types";
import { color, font, space } from "@/theme/tokens";
import { t } from "@/i18n";
import { REACTION_GLYPHS, reactionActionLabel, type MessageAction } from "@/lib/conversations";
import { menuBottom, menuPlacement, type MenuPlacement } from "@/lib/message-thread";
import { useKeyboardHeight } from "@/lib/toast-context";
import { useReduceMotion } from "@/lib/use-reduce-motion";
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
// Lot réactions (croquis 12 « Réactions », validé par le fondateur le 14
// décembre 2026) : une capsule de verre au-dessus du message soulevé porte les
// six réactions (❤️ 😂 😮 😢 😡 👍) ; la vôtre est surlignée, la toucher de
// nouveau la retire. Le cœur remplace « Aimer » dans le menu. Sans les six
// réactions sur le serveur (migration 0060), pas de capsule : « Aimer » reste.
// La capsule et le menu sont deux verres côte à côte, jamais l'un sur l'autre.
// Retour du fondateur du 15 décembre 2026 (capture : appui long sur le dernier
// message, le menu posé sous lui, sur la zone d'écriture, « ça rend mal ») :
// sans la place sous le message (au-dessus de la zone d'écriture, du clavier
// ou du bord sûr), le menu s'ouvre AU-DESSUS de lui, la capsule restant collée
// au message, qui ne bouge pas (croquis 19, lib/message-thread.ts,
// menuPlacement). Le menu grandit depuis le message : vers le haut quand il
// est au-dessus, vers le bas sinon (« Réduire les animations » : le fondu
// seul). Avec la place dessous, rien ne change. Le message soulevé ne passe
// jamais sous l'en-tête de la conversation (`headerHeight`).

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
/** Entre le message soulevé et le menu (et entre la capsule des réactions et le message, ou le menu au-dessus d'elle). */
const ANCHOR_GAP = 10;
/** Le menu grandit depuis le message (retour du fondateur du 15 décembre 2026) : sa taille de départ, et le ressort. */
const GROW_FROM = 0.86;
const GROW_SPRING = { stiffness: 340, damping: 28, mass: 1 } as const;
/** « Supprimer ? » avant sa première mesure : la phrase (environ une ligne de menu) et ses deux lignes. */
const CONFIRM_ROWS = 3;
/** La capsule des réactions (le croquis) : 52 de haut, six ronds de 44 points à toucher, 2 points entre eux. */
const CAPSULE_HEIGHT = 52;
const REACTION_SIZE = 44;
const REACTION_GAP = 2;
const CAPSULE_PADDING = 6;
const CAPSULE_WIDTH = MESSAGE_REACTION_KINDS.length * REACTION_SIZE + (MESSAGE_REACTION_KINDS.length - 1) * REACTION_GAP + 2 * CAPSULE_PADDING;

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
  reactions = null,
  onReact,
  headerHeight = 0,
  composerHeight = 0,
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
  /** Lot réactions : la capsule des six réactions, avec la vôtre (`mine`, null : aucune) ; null : pas de capsule
   * (serveur sans la migration 0060, conversation pas ouverte, message supprimé). */
  reactions?: { mine: MessageReactionKind | null } | null;
  /** La réaction touchée (la vôtre une seconde fois : la retirer, décidé par l'écran). */
  onReact?: (kind: MessageReactionKind) => void;
  /** L'en-tête de l'écran, zone de l'heure comprise : le message soulevé ne passe jamais dessous. */
  headerHeight?: number;
  /** La zone d'écriture, posée sur le clavier ou le bas de l'écran : le menu ne se pose jamais sur elle. */
  composerHeight?: number;
}) {
  const glass = useMessageGlass();
  const insets = useSafeAreaInsets();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const keyboardHeight = useKeyboardHeight();
  const reduceMotion = useReduceMotion();
  const [confirmDelete, setConfirmDelete] = useState(false);
  // Le côté du menu quand « Supprimer ? » le remplace : gardé, la confirmation ne saute pas de l'autre côté du message.
  const [confirmSide, setConfirmSide] = useState<MenuPlacement["side"] | null>(null);
  // La hauteur mesurée du menu, avec ce qu'il montrait : celle d'un autre menu (message précédent, ou avant
  // « Supprimer ? ») ne sert pas, le premier dessin prend la hauteur attendue.
  const [measured, setMeasured] = useState<{ content: string; height: number } | null>(null);
  // 0 : le menu à sa taille de départ, contre le message ; 1 : à sa taille.
  const grow = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!visible) return;
    setConfirmDelete(confirmDeleteFirst);
    setConfirmSide(null);
  }, [visible, confirmDeleteFirst]);
  useEffect(() => {
    if (!visible) return;
    if (reduceMotion) {
      grow.setValue(1);
      return;
    }
    grow.setValue(0);
    // Sur le site, sans animation native, react-native-web le fait tourner en JavaScript (rien de propre au site
    // dans ce menu : mêmes actions partout).
    Animated.spring(grow, { toValue: 1, useNativeDriver: true, ...GROW_SPRING }).start();
  }, [visible, reduceMotion, grow]);

  function choose(action: MessageAction) {
    if (action === "delete" && !confirmDelete) {
      setConfirmSide(place?.side ?? null);
      setConfirmDelete(true);
      return;
    }
    onClose();
    onAction(action);
  }

  function react(kind: MessageReactionKind) {
    onClose();
    onReact?.(kind);
  }

  const groups = [actions.filter((action) => !DESTRUCTIVE.includes(action)), actions.filter((action) => DESTRUCTIVE.includes(action))].filter(
    (group) => group.length > 0
  );
  // Avant la première mesure : la hauteur attendue ; ensuite, la vraie (texte agrandi compris).
  const content = confirmDelete ? "confirm" : actions.join(" ");
  const expected = confirmDelete ? CONFIRM_ROWS * ITEM_HEIGHT : actions.length * ITEM_HEIGHT + Math.max(0, groups.length - 1) * GROUP_GAP;
  const height = measured?.content === content ? measured.height : expected;
  const cardWidth = Math.min(MENU_WIDTH, screenWidth - 2 * space.md);
  const capsuleWidth = Math.min(CAPSULE_WIDTH, screenWidth - 2 * space.md);
  // Le bas utilisable : au-dessus de la zone d'écriture, posée sur le bord sûr ou sur le clavier s'il est ouvert.
  const bottom = menuBottom({ windowHeight: screenHeight, insetBottom: insets.bottom, keyboardHeight, composerHeight, margin: space.md });
  // Le haut utilisable : sous la zone de l'heure. La place de la capsule des réactions, collée au haut du message, est
  // gardée pendant la confirmation de « Supprimer » : rien ne saute.
  const usableTop = insets.top + space.sm;
  const capsuleRoom = reactions ? CAPSULE_HEIGHT + ANCHOR_GAP : 0;
  // Sous le message quand le menu y tient ; sinon au-dessus de lui (le message reste à sa place), jamais sur la zone
  // d'écriture ; le message soulevé jamais sous l'en-tête.
  const place = anchor
    ? menuPlacement({
        anchorTop: anchor.y,
        anchorHeight: anchor.height,
        menuHeight: height,
        top: usableTop,
        bottom,
        gap: ANCHOR_GAP,
        capsuleHeight: reactions ? CAPSULE_HEIGHT : 0,
        messageTop: headerHeight + space.sm,
        side: confirmDelete ? (confirmSide ?? undefined) : undefined,
      })
    : null;
  const side = anchor
    ? mine
      ? { right: Math.max(space.md, screenWidth - anchor.x - anchor.width) }
      : { left: Math.max(space.md, anchor.x) }
    : { left: (screenWidth - cardWidth) / 2 };
  // Sans message soulevé (VoiceOver, « ••• » du site) : au milieu de l'écran, sans descendre sous le clavier.
  const top = place ? place.menuTop : Math.max(usableTop + capsuleRoom, Math.min((screenHeight - height) / 2, bottom - height));
  // Au-dessus du message, le menu est tenu par son bas (contre la capsule, ou le message) : quand sa hauteur change
  // (« Supprimer ? », première mesure, texte agrandi), il grandit vers le haut, son bas ne bouge pas.
  const menuEdge = place?.side === "above" ? { bottom: screenHeight - (top + height) } : { top };
  // La capsule : juste au-dessus du message soulevé, que le menu soit dessous ou au-dessus d'elle (sans message, au-dessus
  // du menu), du côté de son auteur, dans l'écran.
  const capsuleTop = (place ? place.previewTop : top) - ANCHOR_GAP - CAPSULE_HEIGHT;
  // Le menu grandit depuis son bord contre le message (ou la capsule), du côté de l'auteur ; sans message, depuis son
  // centre.
  const growOrigin = place ? `${place.side === "above" ? "bottom" : "top"} ${mine ? "right" : "left"}` : "center";
  const growScale = grow.interpolate({ inputRange: [0, 1], outputRange: [GROW_FROM, 1] });
  const capsuleInset = Math.max(space.md, screenWidth - capsuleWidth - space.md);
  const capsuleSide = anchor
    ? mine
      ? { right: Math.min(capsuleInset, Math.max(space.md, screenWidth - anchor.x - anchor.width)) }
      : { left: Math.min(capsuleInset, Math.max(space.md, anchor.x)) }
    : { left: (screenWidth - capsuleWidth) / 2 };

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
        {/* Les réactions (croquis 12) : leur capsule de verre, au-dessus du message soulevé ; pas pendant « Supprimer ? ».
            Lues avant le menu par VoiceOver (même quand le menu s'ouvre au-dessus d'elle) ; la vôtre est « sélectionnée »
            et son bouton dit qu'il la retire. */}
        {reactions && !confirmDelete ? (
          <GlassSurface glass={glass} solid={styles.capsuleSolid} style={[styles.capsule, capsuleSide, { top: capsuleTop, width: capsuleWidth }]} testID="reactions-message">
            {MESSAGE_REACTION_KINDS.map((kind) => {
              const chosen = reactions.mine === kind;
              return (
                <Pressable
                  key={kind}
                  style={({ pressed }) => [styles.reaction, chosen ? styles.reactionChosen : null, pressed ? styles.itemPressed : null]}
                  onPress={() => react(kind)}
                  accessibilityRole="button"
                  accessibilityLabel={reactionActionLabel(kind, reactions.mine)}
                  accessibilityState={{ selected: chosen }}
                  testID={`reaction-${kind}`}
                >
                  {/* Un dessin, comme une icône : sa taille ne suit pas le texte agrandi (le nom est lu par VoiceOver). */}
                  <Text style={styles.reactionGlyph} allowFontScaling={false}>
                    {REACTION_GLYPHS[kind]}
                  </Text>
                </Pressable>
              );
            })}
          </GlassSurface>
        ) : null}
        <Animated.View
          style={[styles.menu, side, menuEdge, { width: cardWidth, transformOrigin: growOrigin, transform: [{ scale: growScale }] }]}
          onLayout={(event) => setMeasured({ content, height: event.nativeEvent.layout.height })}
          testID="actions-message"
        >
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
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = themedStyles(() => ({
  root: { flex: 1 },
  voile: { backgroundColor: color.voile },
  preview: { position: "absolute" },
  menu: { position: "absolute" },
  // La capsule des réactions (le croquis) : la même matière que le menu, en pilule ; la vôtre sur un rond plus marqué
  // (le filet, visible sur le verre comme sur la surface, dans les deux thèmes).
  capsule: {
    position: "absolute",
    height: CAPSULE_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: CAPSULE_PADDING,
    borderRadius: CAPSULE_HEIGHT / 2,
    borderCurve: "continuous",
  },
  capsuleSolid: {
    backgroundColor: color.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.filet,
    shadowColor: color.ombre,
    shadowOpacity: 0.12,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 10 },
    elevation: 6,
  },
  reaction: { width: REACTION_SIZE, height: REACTION_SIZE, borderRadius: REACTION_SIZE / 2, alignItems: "center", justifyContent: "center" },
  reactionChosen: { backgroundColor: color.filet },
  reactionGlyph: { fontSize: 26, lineHeight: 32 },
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
