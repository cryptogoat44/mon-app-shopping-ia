import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  ActivityIndicator,
  Animated,
  LayoutAnimation,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
  type AccessibilityActionEvent,
  type GestureResponderEvent,
  type TextStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import * as Clipboard from "expo-clipboard";
import {
  MESSAGE_ACTIONS_ERRORS,
  MESSAGE_COUNTER_FROM,
  MESSAGE_MAX_LENGTH,
  type ChatMessage,
  type ConversationThread,
  type MessageQuote,
  type MessageReaction,
} from "@monapp/shared-types";
import { color, font, getActiveScheme, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { pressedStyle, withPressed } from "@/theme/pressed";
import { DOUBLE_TAP_MS, duration, easing, FADE_LAYOUT, MESSAGE_HOLD_MS, SEARCH_LAYOUT } from "@/theme/motion";
import { reduceMotionNow, useReduceMotion } from "@/lib/use-reduce-motion";
import { createPressSqueeze } from "@/lib/press-squeeze";
import { getActiveLocale, t } from "@/i18n";
import { tryonText } from "@/i18n/tryon";
import {
  ApiError,
  acceptInvitation,
  declineInvitation,
  deleteMessage,
  fetchConversation,
  fetchCollectionItem,
  fetchConversationWith,
  fetchMessagesStatus,
  fetchPost,
  fetchWishlistItem,
  markConversationRead,
  sendMessage,
  setMessageReaction,
} from "@/lib/api";
import {
  applyChanges,
  attachedLabels,
  attachmentFor,
  canReact,
  capsuleReactions,
  canSend,
  canWrite,
  composerField,
  composerNotice,
  copyableText,
  draftAfterSend,
  forwardedContent,
  hasNewFromOther,
  hasReactionBadge,
  likeLabel,
  mergeMessages,
  messageActionsFor,
  messageSpokenLabel,
  nextReaction,
  nextSyncedAt,
  notShownYet,
  pollAfter,
  quoteOf,
  quoteText,
  reactionActionLabel,
  reactionActionName,
  reactionGlyphs,
  reactionLabel,
  reactionOfAction,
  reactionsOf,
  readUpTo,
  replyTargetOf,
  withLike,
  withReaction,
  withoutContent,
  withoutOwnDeleted,
  type MessageAction,
  type ReplyTarget,
} from "@/lib/conversations";
import { bubbleCorners, endInView, joinedAbove, offsetAfterShift, REACTION_BADGE_OVERHANG, REACTION_GLYPH_ROOM, REACTION_HEART, reactionPillWidth, threadEndOffset, threadLayout, type BubblePosition, type ThreadSlot } from "@/lib/message-thread";
import { useDayStart } from "@/lib/use-clock";
import { keepMarksTogether } from "@/lib/format";
import { frameInnerWidth } from "@/lib/cell-width";
import { buttonPairMaxScale, wordSafeMaxScale } from "@/lib/text-fit";
import { useStableHandlers } from "@/lib/use-stable-handlers";
import { knownPeople, knownThreads, messagesAfterReload, threadToKeep } from "@/lib/known-content";
import { useMessagesStatus } from "@/lib/use-messages-status";
import { canUnsend, readReadReceipts, receiptMention, sameReceipts, threadAfterPoll, threadAfterReload, threadAfterRemoval, threadAfterSend } from "@/lib/read-receipts";
import { createReactionsUnderway } from "@/lib/reactions-underway";
import { afterSheetClose } from "@/lib/after-sheet-close";
import { track } from "@/lib/analytics";
import { forgetPieceToSend, pieceToSend } from "@/lib/send-to-friend";
import { errorKind, loadErrorMessage } from "@/lib/load-error";
import { outbox, outboxKey, withOutgoing, type Delivery } from "@/lib/outbox";
import { preparedMessages } from "@/lib/prepare-messages";
import { useToast, useToastKeepClear } from "@/lib/toast-context";
import { usePolling } from "@/lib/use-polling";
import { useAuth } from "@/lib/auth-context";
import { confirmDestructive } from "@/lib/confirm";
import { useCapsuleRoom } from "@/components/capsule-room";
import { HEADER_HEIGHT, HEADER_ICON_SIZE, HeaderHairline, useScrolledUnder } from "@/components/screen-header";
import { ChevronIcon, CloseIcon, HeartIcon, iconEdge, MoreIcon, PlusIcon, TagIcon } from "@/components/icons";
import { SendArrowIcon } from "@/components/message-icons";
import { Rise } from "@/components/rise";
import { GlassSurface, useMessageGlass } from "@/components/message-glass";
import { DockedBar, DockedThread, useTypingDock } from "@/components/typing-dock";
import { WRITING_HEIGHT, WritingCard, WritingFade } from "@/components/writing-card";
import { ErrorMessage } from "@/components/error-message";
import { ImageUnavailable } from "@/components/image-unavailable";
import { MessageActionsSheet, actionLabel, type MessageFlight, type MessageMenuAnchor } from "@/components/message-actions-sheet";
import { MESSAGE_MAX_SHARE, messageCardWidth, messagePhotoHeight } from "@/components/message-photo";
import { MessagePostCard } from "@/components/message-post-card";
import { MessageTryonCard, messageTryonFrame, messageTryonWidth, triedPieceContext } from "@/components/message-tryon-card";
import { MessageWishCard } from "@/components/message-wish-card";
import { FieldSilk } from "@/components/silk";
import { SwipeToReply } from "@/components/swipe-to-reply";
import { SpotImage } from "@/components/spot-image";
import { openTriedPiece, triedPieceLabel } from "@/components/tried-piece-line";
import { TryonFrame } from "@/components/tryon-photo";
import { ReportBlockMenu, useReportBlock } from "@/components/report-block-menu";
import { SendSheet } from "@/components/send-sheet";
import { useSheetContent } from "@/components/sheet";
import { ActionMenu } from "@/components/action-menu";
import { Button } from "@/components/button";
import { EmptyState } from "@/components/empty-state";
import { LoadFailure } from "@/components/load-failure";
import { LateLoading } from "@/components/refresh-control";
import { FadeInImage } from "@/components/fade-in-image";
import { WishPicker, type PickedWish } from "@/components/wish-picker";
import { usePushOffer } from "@/components/push-offer-sheet";
import { setOpenConversation } from "@/lib/push-state";
import { themedStyles } from "@/theme/themed-styles";
import { Avatar } from "@/components/avatar";

/** Juste après le chargement, la fin de la conversation s'affiche d'un coup (les bulles et leurs images se mesurent). */
const OPENING_SETTLE_MS = 600;
/** Le message envoyé part du champ : la hauteur d'une bulle, à peu près (points). 1er janvier 2027 (filmé à côté d'Instagram) : il
 * est à sa place en un quart de seconde, deux fois plus vite. */
const SENT_SHIFT = 44;
const SENT_RISE_MS = duration.standard;
/** Deux appuis en moins de ce délai : « j'aime » (comme sur une publication ; la fenêtre commune, theme/motion.ts). */
const DOUBLE_TAP_DELAY_MS = DOUBLE_TAP_MS;
/** Coins d'une bulle : arrondis, plus petits seulement là où deux bulles d'un groupe se touchent. */
const BUBBLE_RADIUS = radius.bubble;
// Recette à la plus grande taille du texte (point 69 : « Coucou ! » et « regardant » coupés, « Accepter » et « Refuser »
// qui se chevauchaient). Une bulle prend au plus 78 % de la conversation (16 pt de marge, 640 au plus), son texte 14 pt de
// marge de chaque côté : son texte ne grandit que tant que chacun de ses mots y tient (lib/text-fit.ts ; aucun effet à la
// taille normale). La copie soulevée au-dessus du menu est la même bulle : même plafond.
const BUBBLE_MAX_SHARE = MESSAGE_MAX_SHARE;
const BUBBLE_PADDING = 14;
function bubbleWidth(windowWidth: number): number {
  return frameInnerWidth(windowWidth, { maxWidth: 640 }) * BUBBLE_MAX_SHARE;
}
function bubbleTextWidth(windowWidth: number): number {
  return Math.floor(bubbleWidth(windowWidth)) - 2 * BUBBLE_PADDING;
}
const JOINED_RADIUS = 8;
/** Le portrait de l'autre membre, au pied de ses messages. */
const FACE = 28;
/** Sa place, l'écart avec la bulle compris : le menu d'un message reçu s'aligne sur la bulle, pas sur le portrait. */
const FACE_ROOM = FACE + space.sm;
/** Hauteur de l'en-tête, sous la zone de l'heure (au moins : avec le texte agrandi, il grandit et se mesure). */
const NAV_HEIGHT = HEADER_HEIGHT;
/** Le « + » dans son rond, au bout gauche de la zone d'écriture ; toute sa hauteur se touche. */
const PLUS_SIZE = 20;
const PLUS_DISC = 36;
/** Une croix de 20 points dans sa zone de 44. */
const CLOSE_SIZE = 20;
/** L'envoi, au bout droit : il paraît au premier caractère, en 150 ms (direction de la version 6) ; plus large que haut, comme la
 * zone d'écriture (1er janvier 2027). */
const SEND_WIDTH = 46;
const SEND_HEIGHT = 36;
const SEND_SLOP = (size.touchTarget - SEND_HEIGHT) / 2;
const SEND_INSET = (WRITING_HEIGHT - SEND_HEIGHT) / 2;
const SEND_RISE_MS = 150;
/** Le début du texte dans le champ : la ligne d'erreur s'y cale. */
const FIELD_TEXT = WRITING_HEIGHT + space.xs;
/** Ce qui s'écrit au-dessus du champ, dans la même pièce : à cette distance de ses bords. */
const WRITING_SIDE = 14;
/** Un partage soulevé par le menu : posé sur un plateau (la matière du menu), 12 points tout autour de lui. */
const PLATTER = space.cell;
/** Sur le site, un champ de plusieurs lignes n'en montre qu'une tant qu'il est vide, puis grandit avec le texte. */
const WEB_INPUT = Platform.OS === "web" ? { rows: 1 } : null;
const WEB_INPUT_STYLE = Platform.OS === "web" ? ({ fieldSizing: "content", outlineWidth: 0 } as unknown as TextStyle) : null;

// Charte d'homogénéité (R6, 16 décembre 2026 ; décision du fondateur : « une application homogène, élégante… Je ne
// veux que tu rates aucun endroit ») : le geste de retour depuis le bord gauche reste ouvert ici, comme « ‹ ». Pour
// que revenir ne perde rien, le message en cours d'écriture est gardé, par compte et par conversation, le temps que
// l'app reste ouverte (en mémoire seulement, jamais écrit sur l'iPhone) ; il revient quand la conversation se rouvre
// et part une fois envoyé.
const drafts = new Map<string, string>();

/** La clé du brouillon : le compte, puis la conversation (ou le membre, si elle n'existe pas encore). */
function draftKey(owner: string | undefined, conversation: string | undefined): string | null {
  return owner && conversation ? `${owner}/${conversation}` : null;
}

/** La conversation demandée : par son identifiant, sinon avec ce membre ; ni l'un ni l'autre : null. Lot 7 (fluidité,
 * audit du 18 décembre 2026) : hors du composant, car le compilateur React refuse ce choix écrit dans un `try`. */
async function readConversation(owner: string | undefined, id: string | undefined, userId: string | undefined): Promise<ConversationThread | null> {
  // Déjà partie quand le doigt s'est posé sur la ligne (lib/prepared-messages.ts) : la même lecture.
  return id ? (preparedMessages.take(owner, id) ?? fetchConversation(id)) : userId ? fetchConversationWith(userId) : null;
}

/** « Envoi… » sous un message qui part : tout de suite là où « Envoyé » va paraître (rien ne bouge), sinon seulement si ça dure. */
const LATE_SENDING_MS = 1_500;
function SendingLine({ late }: { late: boolean }) {
  const [shown, setShown] = useState(!late);
  useEffect(() => {
    if (!late) return;
    const timer = setTimeout(() => setShown(true), LATE_SENDING_MS);
    return () => clearTimeout(timer);
  }, [late]);
  return shown ? (
    <Text style={styles.receipt} numberOfLines={1} accessibilityLabel={t.messages.leavingLabel} testID="message-part">
      {t.messages.leaving}
    </Text>
  ) : null;
}

const lastIdOf = (messages: readonly ChatMessage[]): string | undefined => messages[messages.length - 1]?.id;

/** L'action de VoiceOver qui ouvre une pièce essayée. */
const pieceActionName = (index: number) => `piece-${index}`;

/** Un partage qui montre sa photo (une envie, une publication que vous pouvez voir). */
function sharesPhoto(message: ChatMessage): boolean {
  if (message.deleted) return false;
  if (message.tryon) return message.tryon.image !== null;
  return Boolean(message.wish || message.post?.available);
}

/** La largeur d'un partage, et la hauteur de sa photo : un essai a la forme de son image. */
function shareFrame(message: ChatMessage, windowWidth: number): { width: number; height: number } {
  if (message.tryon?.image) return messageTryonFrame(message.tryon.image, windowWidth);
  return { width: message.tryon ? messageTryonWidth(windowWidth) : messageCardWidth(windowWidth), height: messagePhotoHeight(windowWidth) };
}

/** Là où une bulle touche vraiment sa voisine (2 points) : elle seule a un petit coin, de ce côté. */
interface Joints {
  above: boolean;
  below: boolean;
}

/** Deux bulles de texte d'un même groupe se touchent ; un partage, un message supprimé ou la pastille d'une réaction les écarte. */
function jointsOf(messages: readonly ChatMessage[], index: number, layout: readonly ThreadSlot[]): Joints {
  const isBubble = (message: ChatMessage) => !message.deleted && !(message.post || message.wish);
  const touch = (upper: number) => {
    const above = messages[upper];
    const below = messages[upper + 1];
    return Boolean(above && below && joinedAbove(layout[upper + 1]?.position ?? "alone") && isBubble(above) && isBubble(below) && !hasReactionBadge(above));
  };
  return { above: touch(index - 1), below: touch(index) };
}

/** Le rond d'envoi paraît quand il y a quelque chose à envoyer, et s'en va avec le dernier caractère ; « Réduire les
 * animations » : un fondu, sans grandir. */
function SendRise({ shown, children }: { shown: boolean; children: ReactNode }) {
  const reduceMotion = useReduceMotion();
  const [rise] = useState(() => new Animated.Value(shown ? 1 : 0));
  useEffect(() => {
    Animated.timing(rise, { toValue: shown ? 1 : 0, duration: SEND_RISE_MS, easing: easing.standard, useNativeDriver: Platform.OS !== "web" }).start();
  }, [rise, shown]);
  const scale = useMemo(() => rise.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }), [rise]);
  return (
    <Animated.View
      style={[styles.sendPlace, { opacity: rise, transform: reduceMotion ? [] : [{ scale }] }]}
      pointerEvents={shown ? "auto" : "none"}
      accessibilityElementsHidden={!shown}
      importantForAccessibility={shown ? "auto" : "no-hide-descendants"}
    >
      {children}
    </Animated.View>
  );
}

/** Ce que le menu en verre montre, figé à son ouverture (il ne change pas pendant qu'il s'efface). */
interface MenuView {
  message: ChatMessage;
  actions: MessageAction[];
  anchor: MessageMenuAnchor | null;
  position: BubblePosition;
  /** Lot réactions : la capsule des six réactions au-dessus du message. */
  reacting: boolean;
}

/** Le bouton « ••• » d'un message, sur le site seulement (build 11, après la
 * revue). Le site n'a pas les actions de VoiceOver (react-native-web ignore
 * `accessibilityActions`) et son appui long ne se voit pas : sans ce bouton,
 * le clavier et les lecteurs d'écran n'atteignaient plus « Répondre »,
 * « Supprimer » ni « Signaler » sur un message. Il ouvre le même menu.
 * L'iPhone garde le croquis validé, sans « ••• ». */
function WebMessageOptions({ message, onPress }: { message: ChatMessage; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={styles.webOptions}
      testID={`message-options-${message.id}`}
      accessibilityRole="button"
      accessibilityLabel={t.messages.messageOptions}
      accessibilityHint={message.mine ? t.messageActions.optionsHint : t.messages.messageOptionsHint}
    >
      <MoreIcon size={16} tint={color.acier} />
    </Pressable>
  );
}

/** Le message cité : une barre fine, son auteur, ses premiers mots, plus discrets que la réponse. Dans une bulle
 * (`mine` : la vôtre, sur l'accent) ou, avec `width`, à même la page, au-dessus de la photo d'un partage sans texte. */
function Quote({ quote, otherName, mine = false, width }: { quote: MessageQuote; otherName: string; mine?: boolean; width?: number }) {
  const page = width !== undefined;
  const ink = page ? styles.quotePageText : mine ? styles.bubbleTextMine : null;
  return (
    <View style={[styles.quote, page ? [styles.quotePage, { width }] : styles.quoteQuiet, mine ? styles.quoteMine : null]} testID="message-cite">
      {quote.kind === "unavailable" ? null : (
        <Text style={[styles.quoteWho, ink]} numberOfLines={1}>
          {quote.mine ? t.messageActions.quoteFromYou : otherName}
        </Text>
      )}
      <Text style={[styles.quoteText, ink]} numberOfLines={page ? 1 : 2}>
        {keepMarksTogether(quoteText(quote))}
      </Text>
    </View>
  );
}

/** La place d'une citation posée au-dessus d'une photo : ses lignes (une chacune) et l'écart qui la suit. */
function pageQuoteRoom(quote: MessageQuote, fontScale: number): number {
  return (quote.kind === "unavailable" ? 1 : 2) * lineHeight.caption * (fontScale || 1) + space.sm;
}

// Un message. Lot « messages, plus de confort » : le message cité, la
// publication envoyée, un cœur quand il est aimé, la ligne « Message
// supprimé ». Deux appuis : « j'aime ». L'appui long ouvre les actions du
// message (`onOptions`) : toujours pour un message reçu (signaler, bloquer),
// et pour un des vôtres quand il y a quelque chose à faire (aimer, répondre,
// supprimer).
// Build 11 (croquis « Conversation » validé par le fondateur le 14 décembre
// 2026) : plus de bouton « ••• » à côté des bulles. L'appui long pose le menu
// en verre juste sous le message (components/message-actions-sheet.tsx).
// VoiceOver garde chaque action sur la bulle elle-même (`accessibilityActions`,
// dans le rotor : « Aimer », « Répondre », « Supprimer », « Signaler »,
// « Bloquer »…) ; l'en-tête garde « Signaler ou bloquer » la personne,
// toujours visible (règle 1.2 d'Apple). Les bulles d'un même membre se
// groupent, avec un coin plus petit du côté où elles se touchent ; l'heure
// n'est plus dans chaque bulle : une ligne « Aujourd'hui · 14 h 28 »
// s'intercale (lib/message-thread.ts). Le cœur d'un message aimé est une
// petite pastille posée sur le coin de la bulle. Bulle reçue : la surface et
// un filet (le croquis) ; la vôtre : l'accent, comme avant. Sur le site, le
// bouton « ••• » (`moreButton`, WebMessageOptions) se pose à côté de la bulle,
// côté milieu de l'écran ; l'écran seul décide de la plateforme. Il ouvre le
// menu contre le message, comme l'appui long (1er janvier 2027, retour du
// fondateur : « pourquoi les réactions sont en plein milieu »).
// Lot réactions (croquis 12, validé par le fondateur le 14 décembre 2026) :
// la pastille montre l'émoji de la réaction de chacun des deux membres
// (`reactionKinds`, le serveur a les six réactions ; sinon le cœur d'avant) ;
// VoiceOver a une action par réaction sur la bulle (« Réagir : Rire », ou
// « Retirer votre réaction : Rire » pour la vôtre), avant celles du menu,
// comme la capsule est au-dessus de lui. Deux appuis : le cœur, posé ou retiré.
// Croquis 43 « Messages plus simples » (validé par le fondateur le 16 décembre 2026) : glisser la bulle vers la droite
// y répond (components/swipe-to-reply.tsx : la flèche paraît, le petit retour haptique au seuil), comme Instagram ;
// l'appui long, les deux appuis et l'action « Répondre » de VoiceOver ne changent pas.
function Bubble({
  message,
  otherName,
  position,
  joints,
  opening = false,
  covered = false,
  separator,
  actions,
  onOptions,
  onAction,
  onLike,
  onOpenPost,
  lifted = false,
  moreButton = false,
  reactionKinds = false,
  onReact,
  onSwipeReply,
  onSwiping,
  previewLines = null,
  flight,
  face = null,
}: {
  message: ChatMessage;
  otherName: string;
  position: BubblePosition;
  /** Les côtés où sa bulle en touche une autre. */
  joints: Joints;
  /** Le premier message affiché : sa date se pose près de l'en-tête. */
  opening?: boolean;
  /** Sa copie est soulevée au-dessus du menu : l'original s'efface dessous (le portrait et la date restent, floutés). */
  covered?: boolean;
  /** « Aujourd'hui · 14 h 28 », au-dessus du message ; null : rien. */
  separator: string | null;
  /** Ce que la personne peut faire de ce message ; vide : ni appui long, ni actions pour VoiceOver. */
  actions: readonly MessageAction[];
  /** Appui long : le menu des actions, sous le message mesuré dans la fenêtre (null : mesure impossible). */
  onOptions: (anchor: MessageMenuAnchor | null) => void;
  /** Une action choisie par VoiceOver sur la bulle. */
  onAction: (action: MessageAction) => void;
  /** Deux appuis : le cœur, posé ou retiré. Absent : ce message ne peut pas être aimé (supprimé, invitation, serveur plus ancien). */
  onLike?: () => void;
  onOpenPost: (postId: string) => void;
  /** La copie soulevée au-dessus du voile du menu : ni marge, ni ligne de date, ni geste. */
  lifted?: boolean;
  /** Le bouton « ••• » à côté de la bulle (le site) : il ouvre le menu contre elle. */
  moreButton?: boolean;
  /** Lot réactions : le serveur a les six réactions (migration 0060) ; la pastille montre leurs émojis. */
  reactionKinds?: boolean;
  /** Une réaction choisie par VoiceOver sur la bulle ; absent : pas de réaction possible (le cœur d'avant, ou rien). */
  onReact?: (kind: MessageReaction) => void;
  /** Croquis 43 : la bulle glissée vers la droite au-delà du seuil ; absent : elle ne glisse pas (pas de réponse
   * possible, le site, la copie soulevée au-dessus du menu). */
  onSwipeReply?: () => void;
  /** Le glissé commence ou finit : l'écran suspend le défilement de la conversation pendant ce temps. */
  onSwiping?: (active: boolean) => void;
  /** La copie soulevée d'un long message (recette du lot 8, point 77) : seulement ses premières lignes, terminées par
   * « … », à la taille du texte de la conversation ; null : tout le texte. */
  previewLines?: number | null;
  /** Ce que la copie soulevée suit pendant que le menu s'ouvre et se referme. */
  flight?: MessageFlight;
  /** Le portrait de l'autre membre, au pied de chaque groupe de ses messages (1er janvier 2027, comme Instagram) ; null : sa place
   * seule (la copie soulevée au-dessus du menu). */
  face?: { uri: string | null; id: string; handle: string | null } | null;
}) {
  const lastTap = useRef(0);
  const row = useRef<View>(null);
  /** La hauteur de son texte, telle qu'elle est posée (mesurée dans la fenêtre, elle serait celle de la bulle resserrée). */
  const textHeight = useRef(0);
  const { width: windowWidth, fontScale } = useWindowDimensions();
  // Qui a réagi, et comment (lu par VoiceOver sur la pastille) ; sans les six réactions, qui aime le message.
  const liked = reactionKinds ? reactionLabel(message, otherName) : likeLabel(message, otherName);
  const mineReaction = reactionsOf(message).mine;
  const quote = message.replyTo ?? null;
  const corners = bubbleCorners(position);
  const foot = position === "last" || position === "alone";
  // Version 6 : un partage (publication, envie) n'a jamais de bulle autour de lui ; les mots écrits avec lui ont la
  // leur, dessous. Un message cité sans texte se pose à même la page, au-dessus de la photo : une bulle pleine ferait
  // croire que vous avez écrit ses mots.
  const card = !message.deleted && Boolean(message.post || message.wish);
  const quoteFirst = card && Boolean(quote) && !message.text;
  const words = Boolean(quote || message.text) && !quoteFirst;
  // La pastille des réactions : au coin de la photo d'un partage, sinon au coin de la bulle.
  const onPhoto = sharesPhoto(message);
  const frame = shareFrame(message, windowWidth);
  const smallTop = corners.smallTop && joints.above && !card;
  const smallBottom = corners.smallBottom && joints.below;
  const joined = [smallTop ? (message.mine ? styles.joinTopMine : styles.joinTopTheirs) : null, smallBottom ? (message.mine ? styles.joinBottomMine : styles.joinBottomTheirs) : null];
  // Soulevés par le menu, une photo ou des mots posés sur la page prennent un plateau.
  const platter = onPhoto || quoteFirst || Boolean(!message.deleted && message.tryon);

  function handlePress() {
    const now = Date.now();
    if (onLike && now - lastTap.current < DOUBLE_TAP_DELAY_MS) {
      onLike();
      // Les deux appuis sont une bascule (relecture du build 11) : un troisième appui rapide commence un nouveau
      // double appui, il ne retire pas aussitôt le cœur qui vient d'être posé.
      lastTap.current = 0;
      return;
    }
    lastTap.current = now;
  }

  // Le texte du message, plafonné pour qu'aucun mot ne se coupe ; la hauteur d'une de ses lignes à cette taille (iOS
  // agrandit l'interligne comme le texte) : le menu en garde les premières lignes quand le message ne tient pas (point 77).
  const shownText = message.text ? keepMarksTogether(message.text) : "";
  const textCap = wordSafeMaxScale(shownText, font.body, bubbleTextWidth(windowWidth));
  const textLine = lineHeight.body * Math.min(fontScale || 1, textCap);

  // Sous le doigt qui reste, la bulle se resserre juste avant que le menu s'ouvre (lib/press-squeeze.ts).
  const [pressed] = useState(createPressSqueeze);
  useEffect(() => {
    if (covered) pressed.settle();
  }, [covered, pressed]);

  /** Le menu, contre ce message : sa place est mesurée dans la fenêtre. `finger` : où l'appui long a eu lieu. */
  function openMenu(finger: Pick<MessageMenuAnchor, "touchX" | "squeezed"> = {}) {
    const node = row.current;
    if (!node) {
      onOptions(null);
      return;
    }
    node.measureInWindow((x, y, width, height) => {
      if (!(width > 0 && height > 0)) {
        onOptions(null);
        return;
      }
      // Point 77 : la hauteur du texte dans la bulle, mesurée elle aussi (sans texte : la bulle seule, comme avant ; un
      // partage et ses mots : réduits ensemble quand la place manque, comme une photo).
      const lead = message.mine ? 0 : FACE_ROOM;
      if (!words || !message.text || card) {
        const around = platter ? PLATTER : 0;
        // Le plateau de la copie déborde de chaque côté : elle part décalée d'autant, photo sur photo.
        onOptions({ x: x + (message.mine ? around : -around), y: y - around, width, height: height + 2 * around, lead, ...finger });
        return;
      }
      onOptions({ x, y, width, height, lead, text: textHeight.current > 0 ? { height: textHeight.current, line: textLine } : undefined, ...finger });
    });
  }

  function handleLongPress(event?: GestureResponderEvent) {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    openMenu({ touchX: event?.nativeEvent.pageX, squeezed: pressed.held() });
  }

  const aside = moreButton ? <WebMessageOptions message={message} onPress={() => openMenu()} /> : null;

  // L'appui long : seulement s'il y a une action à proposer, jamais sur la copie soulevée au-dessus du menu.
  const holds = actions.length > 0 && !lifted;
  const longPress = holds ? handleLongPress : undefined;

  // Lot réactions : une action de VoiceOver par réaction, avant celles du menu (la capsule est au-dessus de lui).
  const reactionActions = onReact ? capsuleReactions(mineReaction).map((kind) => ({ name: reactionActionName(kind), label: reactionActionLabel(kind, mineReaction) })) : [];

  // La bulle se lit d'un bloc : chaque pièce essayée s'ouvre par une action de VoiceOver.
  const triedPieces = message.deleted ? [] : (message.tryon?.pieces ?? []).filter((piece) => piece.merchantUrl);

  function handleAccessibilityAction(event: AccessibilityActionEvent) {
    const action = actions.find((entry) => entry === event.nativeEvent.actionName);
    if (action) onAction(action);
    const kind = reactionOfAction(event.nativeEvent.actionName);
    if (kind) onReact?.(kind);
    const piece = triedPieces.find((_, index) => pieceActionName(index) === event.nativeEvent.actionName);
    if (piece) void openTriedPiece(piece, triedPieceContext(message.mine));
  }

  return (
    // Un partage garde l'écart d'un groupe à l'autre, au-dessus et au-dessous : seules deux bulles se touchent.
    <View
      style={
        lifted
          ? null
          : [
              joinedAbove(position) && !card ? styles.blockJoined : opening ? null : styles.blockGroup,
              card && corners.smallBottom && position !== "alone" ? styles.blockCard : null,
              liked && !onPhoto ? (corners.smallBottom && position !== "alone" ? styles.blockLikedJoined : styles.blockLiked) : null,
            ]
      }
    >
      {separator && !lifted ? (
        <Text style={styles.separator} accessibilityRole="header">
          {separator}
        </Text>
      ) : null}
      <View ref={row} collapsable={false} style={[styles.bubbleRow, message.mine ? styles.rowMine : styles.rowTheirs]} testID={lifted ? undefined : `message-${message.id}`}>
        {message.mine ? aside : <View style={styles.face}>{face && foot ? <Avatar uri={face.uri} userId={face.id} displayName={otherName} username={face.handle} size={FACE} /> : null}</View>}
        <SwipeToReply style={[styles.bubbleWrap, lifted && platter ? { maxWidth: bubbleWidth(windowWidth) + 2 * PLATTER } : null, covered ? styles.covered : null]} onReply={lifted || covered ? undefined : onSwipeReply} onSwiping={onSwiping}>
          <Animated.View
            style={{ transform: [{ scale: lifted ? (flight?.squeeze ?? 1) : pressed.scale }] }}
            onTouchStart={holds ? pressed.down : undefined}
            onTouchMove={holds ? pressed.move : undefined}
            onTouchEnd={holds ? pressed.up : undefined}
            onTouchCancel={holds ? pressed.up : undefined}
          >
            <Pressable
              onPress={handlePress}
              onLongPress={longPress}
              delayLongPress={MESSAGE_HOLD_MS}
              style={[styles.message, message.mine ? styles.messageMine : null, lifted && platter ? [styles.platter, { minWidth: frame.width + 2 * PLATTER, alignSelf: message.mine ? "flex-end" : "flex-start" }] : null]}
              accessible
              // Qui l'a écrit, le contenu et l'heure, en une phrase (analyse VoiceOver du 16 décembre 2026) : à l'écran,
              // seuls le côté, la couleur et la ligne de date le disent (lib/conversations.ts, messageSpokenLabel).
              accessibilityLabel={messageSpokenLabel(message, otherName, getActiveLocale())}
              accessibilityActions={lifted ? undefined : [...triedPieces.map((piece, index) => ({ name: pieceActionName(index), label: triedPieceLabel(piece) })), ...reactionActions, ...actions.map((action) => ({ name: action, label: actionLabel(action) }))]}
              onAccessibilityAction={handleAccessibilityAction}
            >
              {lifted && platter ? <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.platterCard, { opacity: flight?.platter ?? 1 }]} /> : null}
              {message.deleted ? (
                <Text style={styles.gone}>{t.messageActions.deleted}</Text>
              ) : (
                <>
                  {quoteFirst && quote ? <Quote quote={quote} otherName={otherName} width={frame.width} /> : null}
                  {message.post ? <MessagePostCard card={message.post} onOpen={onOpenPost} onLongPress={longPress} /> : null}
                  {/* « Avis » : un essai porte ses pièces lui-même (`wish` y répète la première, pour les apps plus anciennes). */}
                  {message.tryon ? (
                    <MessageTryonCard messageId={message.id} card={message.tryon} mine={message.mine} onLongPress={longPress} />
                  ) : message.wish ? (
                    <MessageWishCard card={message.wish} mine={message.mine} />
                  ) : null}
                  {words ? (
                    <View
                      style={[
                        styles.bubble,
                        message.mine ? styles.bubbleMine : styles.bubbleTheirs,
                        joined,
                        lifted && !card ? styles.bubbleLifted : null,
                      ]}
                    >
                      {/* Soulevée, une bulle reçue s'éclaircit en chemin, avec le plateau d'un partage : jamais d'un coup. */}
                      {lifted && !message.mine ? <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.bubbleRaised, joined, { opacity: flight?.platter ?? 1 }]} /> : null}
                      {quote ? <Quote quote={quote} otherName={otherName} mine={message.mine} /> : null}
                      {message.text ? (
                        <Text onLayout={lifted ? undefined : (event) => void (textHeight.current = event.nativeEvent.layout.height)} style={[styles.bubbleText, message.mine ? styles.bubbleTextMine : null]} maxFontSizeMultiplier={textCap} numberOfLines={lifted && previewLines ? previewLines : undefined}>
                          {shownText}
                        </Text>
                      ) : null}
                    </View>
                  ) : null}
                </>
              )}
            </Pressable>
            {/* Aimé par vous, par l'autre membre, ou par les deux : une pastille au coin de la bulle, lue par VoiceOver
                (un partage : au coin de sa photo). Lot réactions : l'émoji de la réaction de chacun (dessins comme des icônes : leur taille ne suit pas le texte). */}
            {liked ? (
              <View
                pointerEvents="box-none"
                style={
                  onPhoto
                    ? [
                        styles.likedPhoto,
                        { top: (quoteFirst && quote ? pageQuoteRoom(quote, fontScale) : 0) + (lifted ? PLATTER : 0), width: frame.width, height: frame.height },
                        message.mine ? { right: lifted ? PLATTER : 0, alignItems: "flex-start" } : { left: lifted ? PLATTER : 0, alignItems: "flex-end" },
                      ]
                    : [styles.likedBubble, message.mine ? styles.likedBubbleMine : null]
                }
              >
                {/* Au coin tourné vers le milieu de l'écran ; sur une bulle très courte (« Oui »), ce vide se ferme et la
                    pastille déborde vers le milieu, jamais dans la marge. */}
                {onPhoto ? null : <View style={styles.likedSpring} />}
                <View
                  style={[
                    styles.liked,
                    reactionKinds ? { width: reactionPillWidth(reactionGlyphs(message).length), gap: 1 } : { width: reactionPillWidth(message.liked?.mine && message.liked.theirs ? 2 : 1, "heart") },
                    message.mine ? styles.likedMine : styles.likedTheirs,
                  ]}
                  accessible
                  accessibilityLabel={liked}
                  testID={`message-aime-${message.id}`}
                >
                  {reactionKinds ? (
                    reactionGlyphs(message).map((glyph, index) => (
                      <Text key={`${index}-${glyph}`} style={styles.likedGlyph} allowFontScaling={false}>
                        {glyph}
                      </Text>
                    ))
                  ) : (
                    <>
                      <HeartIcon size={REACTION_HEART} tint={color.signeMot} filled />
                      {message.liked?.mine && message.liked.theirs ? <HeartIcon size={REACTION_HEART} tint={color.signeMot} filled /> : null}
                    </>
                  )}
                </View>
              </View>
            ) : null}
          </Animated.View>
        </SwipeToReply>
        {message.mine ? null : aside}
      </View>
    </View>
  );
}

/** Les gestes d'une ligne de la conversation (lib/use-stable-handlers.ts : leur identité ne change jamais). */
type ThreadGestures = {
  options: (message: ChatMessage, anchor: MessageMenuAnchor | null, position: BubblePosition) => void;
  action: (message: ChatMessage, action: MessageAction) => void;
  doubleTap: (message: ChatMessage) => void;
  openPost: (postId: string) => void;
  react: (message: ChatMessage, kind: MessageReaction) => void;
  reply: (message: ChatMessage) => void;
  swiping: (active: boolean) => void;
  /** Un message qui n'est pas parti (son nom dans lib/outbox.ts). */
  sendAgain: (key: string) => void;
  dropUnsent: (key: string) => void;
};

/** Une ligne de la conversation : la bulle, ses gestes et « Vu » ou « Envoyé ».
 * Fluidité (30 décembre 2026) : mémorisée, avec des valeurs simples seulement. Avant, chaque lettre tapée dans le champ (et
 * chaque relecture, toutes les 5 s) redessinait toutes les bulles : 84 pour 12 lettres avec 7 messages, et d'autant plus
 * que la conversation est longue. */
const ThreadRow = memo(function ThreadRow({
  message,
  otherName,
  position,
  touchAbove,
  touchBelow,
  opening,
  covered,
  separator,
  actionList,
  likeable,
  reactable,
  reactionKinds,
  rising,
  receiptText,
  receiptLabel,
  sending,
  unsent,
  faceId,
  faceUri,
  faceHandle,
  gestures,
}: {
  message: ChatMessage;
  otherName: string;
  position: BubblePosition;
  touchAbove: boolean;
  touchBelow: boolean;
  opening: boolean;
  covered: boolean;
  separator: string | null;
  /** Ce que la personne peut faire de ce message, en un seul texte (« reply copy report ») : comparable d'un affichage à l'autre. */
  actionList: string;
  likeable: boolean;
  reactable: boolean;
  reactionKinds: boolean;
  rising: boolean;
  receiptText: string | null;
  receiptLabel: string | null;
  /** Il part (lib/outbox.ts) : « Envoi… » tout de suite, ou seulement si ça dure ; null : non. */
  sending: "now" | "late" | null;
  /** Il n'est pas parti : pourquoi ; null : non. */
  unsent: string | null;
  /** Le portrait de l'autre membre, à côté de ses messages ; `faceId` null : un des vôtres. */
  faceId: string | null;
  faceUri: string | null;
  faceHandle: string | null;
  gestures: ThreadGestures;
}) {
  const actions = actionList === "" ? [] : (actionList.split(" ") as MessageAction[]);
  return (
    <Rise active={rising} shift={SENT_SHIFT} lasts={SENT_RISE_MS}>
      <Bubble
        message={message}
        otherName={otherName}
        position={position}
        joints={{ above: touchAbove, below: touchBelow }}
        opening={opening}
        covered={covered}
        separator={separator}
        actions={actions}
        onOptions={(anchor) => gestures.options(message, anchor, position)}
        onAction={(action) => gestures.action(message, action)}
        onLike={likeable ? () => gestures.doubleTap(message) : undefined}
        onOpenPost={gestures.openPost}
        // Sur le site seulement : le « ••• » d'un message qui a des actions (WebMessageOptions) ; rien sur l'iPhone.
        moreButton={Platform.OS === "web" && actions.length > 0}
        reactionKinds={reactionKinds}
        onReact={reactable ? (kind) => gestures.react(message, kind) : undefined}
        // Croquis 43 : glissée vers la droite, y répondre. Absent : pas de « Répondre » pour ce message, ou le site (il garde son « ••• »).
        onSwipeReply={Platform.OS !== "web" && actions.includes("reply") ? () => gestures.reply(message) : undefined}
        onSwiping={gestures.swiping}
        face={faceId === null ? null : { uri: faceUri, id: faceId, handle: faceHandle }}
      />
      {/* Une ligne de hauteur fixe : « Envoyé » devient « Vu » sans rien déplacer. */}
      {receiptText !== null ? (
        <Text style={styles.receipt} numberOfLines={1} accessibilityLabel={receiptLabel ?? undefined} accessibilityLiveRegion="polite" testID="confirmation-lecture">
          {receiptText}
        </Text>
      ) : null}
      {sending ? <SendingLine late={sending === "late"} /> : null}
      {unsent !== null ? (
        <View style={styles.unsent} testID="message-non-envoye">
          <Text style={styles.unsentText} accessibilityLiveRegion="polite">
            {unsent}
          </Text>
          <View style={styles.unsentActions}>
            <Pressable onPress={() => gestures.sendAgain(message.id)} style={withPressed(styles.unsentAction)} accessibilityRole="button" accessibilityLabel={t.messages.sendAgainLabel(message.text ?? "")} testID="message-renvoyer">
              <Text style={styles.unsentLink}>{t.messages.sendAgain}</Text>
            </Pressable>
            <Pressable onPress={() => gestures.dropUnsent(message.id)} style={withPressed(styles.unsentAction)} accessibilityRole="button" accessibilityLabel={t.messages.dropUnsentLabel(message.text ?? "")} testID="message-abandonner">
              <Text style={[styles.unsentLink, styles.unsentQuiet]}>{t.messages.dropUnsent}</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </Rise>
  );
});

// Une conversation (lot messages) : ouverte depuis la liste (`id`), depuis un
// profil (`userId`, la conversation peut ne pas exister encore) ou depuis une
// envie (`wishId`, jointe d'avance). Lot collections : « En parler » d'une
// envie d'une collection d'un ami (`userId` et `collectionItemId`, jointe d'avance). Relue toutes les 5 s environ tant que
// l'écran est ouvert ; marquée comme lue à l'ouverture et à chaque nouveau
// message. Une invitation reçue s'accepte, se refuse ou mène au blocage.
// « Envoyer à un ami » (écran Résultat) : une proposition d'une de vos
// recherches (`matchId`), jointe d'avance ; une fois envoyée, retour au
// résultat, laissé tel quel, avec une courte confirmation.
// Lot notifications (app iPhone) : la feuille « Être prévenu de vos nouveaux
// messages ? » est proposée une fois ; une notification touchée ouvre cet
// écran avec `id`. Build 11 (point 10b, décision du fondateur du 14 décembre
// 2026) : jamais à l'arrivée dans une conversation (elle la couvrait dès
// l'ouverture), ni quand un message arrive ; seulement après votre premier
// message bien envoyé dans cette conversation.
// Lot « messages vus » : sous votre dernier message, « Vu » quand l'autre
// membre a ouvert la conversation depuis, « Envoyé » sinon ; rien quand le
// serveur ne renvoie pas de confirmations (invitation, réglage éteint chez
// l'un des deux). Tenu à jour à chaque relecture (lib/read-receipts.ts).
// Lot « messages, plus de confort » : aimer un message (deux appuis, ou le
// menu des actions), y répondre (barre « Réponse à … » au-dessus du
// champ), supprimer un des siens (confirmé), envoyer une publication
// (`postId`, jointe d'avance depuis le fil). Ces actions ne sont proposées
// que si le serveur les a (`actions` de l'état de la messagerie) ; chaque
// relecture rapporte aussi ce que l'autre membre a aimé ou supprimé.
// Build 11 (croquis « Conversation » et « En écrivant », validés par le
// fondateur le 14 décembre 2026) : l'en-tête et la zone d'écriture sont en
// verre (components/message-glass.tsx), la conversation défile dessous ;
// pleins quand le verre n'est pas là. La zone d'écriture : un « + » rond, puis
// une capsule avec, dedans, le rond de la flèche d'envoi (invisible tant qu'il
// n'y a rien à envoyer, SendRise). Le clavier prend le thème de l'app, pas celui du téléphone.
// Lot réactions (migration 0060 ; croquis 12, validé par le fondateur le 14
// décembre 2026, après « on ne peut pas react aux msg » d'une personne qui
// teste l'app) : six réactions dans une capsule de verre au-dessus du message
// soulevé, le cœur à la place de « Aimer » ; la réaction de chacun des deux
// membres sur la pastille de la bulle. Seulement si le serveur les a
// (`reactions` de l'état de la messagerie) : sinon le cœur seul, comme avant.
// Croquis 43 « Messages plus simples » (validé par le fondateur le 16 décembre 2026 ; analyse « expérience », point
// 22) : sur l'iPhone, glisser un message vers la droite y répond, comme Instagram : la barre « Réponse à … » paraît
// au-dessus du champ, qui prend le clavier, et le message part avec sa référence (`replyToId`, migration 0044, déjà
// sur le serveur). Seulement là où « Répondre » est proposé (serveur avec ces actions, conversation où l'on peut
// écrire) ; le site garde son « ••• ».
export default function ConversationScreen() {
  const { id, userId, wishId, collectionItemId, matchId } = useLocalSearchParams<{
    id?: string;
    userId?: string;
    wishId?: string;
    collectionItemId?: string;
    matchId?: string;
  }>();
  // Lot « messages, plus de confort » : une publication du fil, jointe d'avance.
  const { postId } = useLocalSearchParams<{ postId?: string }>();
  const router = useRouter();
  const { showToast } = useToast();
  // Build 11 (point 15) : « Notifications activées » couvrait la zone d'écriture ; le message passe au-dessus d'elle.
  const insets = useSafeAreaInsets();
  // 1er janvier 2027 : la zone d'écriture et la conversation suivent le clavier d'un seul bloc (components/typing-dock.tsx). Sous elle,
  // elle garde toujours la même marge ; clavier ouvert, ce qui dépasse 8 points passe derrière lui.
  const underBar = Math.max(insets.bottom, space.sm);
  const dock = useTypingDock(underBar - space.sm);
  const keepToastClear = useToastKeepClear(dock.settled);
  const glass = useMessageGlass();
  const reportBlock = useReportBlock();
  const owner = useAuth().session?.user.id;
  // Fluidité (30 décembre 2026, lib/known-content.ts) : une conversation déjà ouverte pendant cette session s'affiche tout de
  // suite, avec ses derniers messages, relue sans bruit derrière ; la première fois, son nom et sa photo sont déjà dans l'en-tête.
  const [known] = useState(() => knownThreads.get(owner, id ?? userId));
  const [knownOther] = useState(() => knownPeople.get(owner, id ?? userId));
  const [thread, setThread] = useState<ConversationThread | null>(known?.thread ?? null);
  const [messages, setMessages] = useState<ChatMessage[]>(known?.messages ?? []);
  // Supprimé ou retiré : il quitte l'écran aussitôt, sans attendre le serveur (essai dans le simulateur, 1er janvier 2027 : 2 s sans
  // rien voir). Il reste dans `messages` jusqu'à la réponse : une relecture au même moment ne le ramène pas, un refus le rend.
  const [going, setGoing] = useState<readonly string[]>([]);
  const staying = useMemo(() => going.reduce<ChatMessage[]>((list, goingId) => withoutContent(list, goingId, true), messages), [messages, going]);
  // Version 9 : le message qui vient de partir monte du champ à sa place, une fois (components/rise.tsx).
  const [risingId, setRisingId] = useState<string | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "not_found" | "error">(known ? "ready" : "loading");
  // Le brouillon gardé de cette conversation (R6), repris à l'ouverture.
  const draftFor = draftKey(owner, id ?? userId);
  const [draft, setDraftText] = useState(() => (draftFor ? (drafts.get(draftFor) ?? "") : ""));
  // Le même texte, son curseur et ce que le message en train de partir y montre, tenus à jour à chaque événement d'iOS (sa
  // correction automatique arrive au toucher du bouton d'envoi ; lib/conversations.ts, composerField).
  const [composer] = useState(() => composerField(draft));
  // Essai du build 16 : quand le message parti quitte le champ, iOS peut laisser le curseur avant la dernière lettre de la
  // suite. Il est remis où il était dans cette suite (à la fin s'il y était), sauf si une lettre est tapée entre-temps
  // (setDraft l'annule, et React Native ignore un placement en retard sur la frappe).
  const caretToRestore = useRef(false);
  /** Le champ, et le brouillon gardé avec lui (vide : oublié). */
  function setDraft(text: string) {
    caretToRestore.current = false;
    // Un message qui vient de partir peut encore être annoncé par iOS (sa correction automatique) : il ne revient pas.
    const shown = composer.changed(text);
    setDraftText(shown);
    if (!draftFor) return;
    if (shown) drafts.set(draftFor, shown);
    else drafts.delete(draftFor);
  }
  // Message parti : seul son texte quitte le champ et le brouillon gardé ; ce qui a été écrit pendant l'envoi reste
  // (lib/conversations.ts, draftAfterSend).
  function removeSentText(sent: string) {
    caretToRestore.current = true;
    setDraftText(composer.removeSent(sent));
  }
  function removeSentDraft(sent: string) {
    if (!draftFor) return;
    const left = draftAfterSend(drafts.get(draftFor) ?? "", sent, composer.shown(sent));
    if (left) drafts.set(draftFor, left);
    else drafts.delete(draftFor);
  }
  const [wish, setWish] = useState<PickedWish | null>(null);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [menuFor, setMenuFor] = useState<ChatMessage | null>(null);
  // Lot « messages, plus de confort » : le menu des actions d'un message,
  // l'étape du menu « Signaler / Bloquer » quand il lui passe la main, et
  // le message auquel on répond. Build 11 : ce que le menu en verre montre
  // (le message soulevé, sa place), gardé pendant qu'il s'efface.
  const [sheetFor, setSheetFor] = useState<ChatMessage | null>(null);
  const [menuView, setMenuView] = useState<MenuView | null>(null);
  // La copie du message est posée au-dessus du menu : l'original s'efface dessous, le temps du menu.
  const [covered, setCovered] = useState(false);
  /** Le menu d'un message est ouvert, ou sa copie n'est pas encore revenue : la conversation ne bouge pas derrière. */
  const menuOpen = sheetFor !== null || covered;
  const endHeld = useRef(false);
  const [menuStep, setMenuStep] = useState<"root" | "report">("root");
  // Croquis 59 : le message transféré (la feuille « Envoyer », titrée « Transférer ») ; gardé affiché pendant qu'elle
  // redescend.
  const [forwardOf, setForwardOf] = useState<ChatMessage | null>(null);
  const forwardShown = useSheetContent(forwardOf);
  const [replyTo, setReplyTo] = useState<ReplyTarget | null>(null);
  // Croquis 43 : une bulle glissée pour répondre ; la conversation ne défile pas pendant ce temps.
  const [swiping, setSwiping] = useState(false);
  // Le champ, qui prend le clavier après un glissé pour répondre.
  const inputRef = useRef<TextInput>(null);
  useEffect(() => {
    if (!caretToRestore.current) return;
    caretToRestore.current = false;
    const { start, end } = composer.caret();
    if (Platform.OS !== "web" && draft && inputRef.current?.isFocused()) inputRef.current.setSelection(start, end);
  }, [draft, composer]);
  const actionsEnabled = useMessagesStatus().actions === true;
  // Lot réactions (migration 0060) : les six réactions ; absentes, « Aimer » comme avant.
  const reactionsEnabled = useMessagesStatus().reactions === true;
  // Le « + » de la capsule (migration 0061) : les autres émojis.
  const emojisEnabled = useMessagesStatus().reactionEmojis === true;
  // 1er janvier 2027 : ce que l'autre membre n'a pas ouvert se retire sans laisser de trace (« Retirer »).
  const unsendEnabled = useMessagesStatus().unsend === true;
  // Lot 7 (fluidité) : le jour de cet affichage (« Aujourd'hui », « Hier » des lignes de date, lib/message-thread.ts) ;
  // point 74 : celui de l'horloge commune (lib/use-clock.ts), qui prévient l'écran à minuit et au retour.
  const dayStart = useDayStart();
  // Recette AX5 : « Accepter · Refuser » d'une invitation, dans la barre du bas (16 pt de marge, 640 au plus).
  const { width: screenWidth } = useWindowDimensions();
  const answerCap = buttonPairMaxScale([t.messages.accept, t.messages.decline], frameInnerWidth(screenWidth, { maxWidth: 640 + 2 * space.page }) - 2 * WRITING_SIDE, "regular");
  // Date de la dernière réponse du serveur : il renvoie ce qui a changé depuis.
  const syncedAt = useRef<string | null>(null);
  // Jusqu'où la conversation a été lue : jamais avancé par un envoi (lib/conversations.ts, readUpTo).
  const readTo = useRef<string | null>(null);
  // Vos réactions en route : une lecture partie avant elles ne remet pas l'ancienne (lib/reactions-underway.ts).
  const [underway] = useState(createReactionsUnderway);
  // Vos messages supprimés ou retirés d'ici : une lecture partie juste avant ne les ramène pas.
  const erased = useRef(new Set<string>());
  const [answering, setAnswering] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  // Hauteur de la zone d'écriture posée sur la conversation : la fin de la conversation s'arrête au-dessus d'elle.
  const [footerHeight, setFooterHeight] = useState(0);
  // Hauteur mesurée de l'en-tête posé sur la conversation (R20) : avec le texte agrandi, le nom et le @ passent sur
  // plus de hauteur ; la conversation commence toujours sous lui.
  const [measuredHeader, setMeasuredHeader] = useState<number | null>(null);
  // Lot notifications : proposées une fois, après votre premier message envoyé (build 11, point 10b).
  const pushOffer = usePushOffer();
  const offerPush = pushOffer.offer;
  const messagesRef = useRef<ChatMessage[]>([]);
  const scrollRef = useRef<ScrollView>(null);
  // Version 6 : un filet sous l'en-tête, seulement quand la conversation y passe.
  const { scrolled, scrollProps } = useScrolledUnder();
  const stickToEnd = useRef(true);
  // Le doigt fait défiler : c'est lui qui dit si la fin reste en vue (avant, une réaction posée sur un ancien message y ramenait).
  const dragged = useRef(false);
  // Essai du build 16 (30 décembre 2026) : hors ligne, la capsule couvrait le premier message ; il descend d'autant. Dans une
  // conversation déjà défilée, ce qu'on lit reste où il est (le défilement suit ce que la place ajoute, ou retire, au-dessus).
  const capsule = useCapsuleRoom();
  const offset = useRef(0);
  const capsuleBefore = useRef(capsule);
  const capsuleShift = useRef(0);
  useLayoutEffect(() => {
    capsuleShift.current = capsule - capsuleBefore.current;
    capsuleBefore.current = capsule;
  }, [capsule]);
  // La conversation et sa place à l'écran, telles que les annonce la mise en page (lib/message-thread.ts, threadEndOffset).
  const threadSize = useRef({ content: 0, view: 0 });
  // Site : la zone d'écriture qui change de hauteur n'y prévient pas la conversation ; sa fin reste en vue quand même.
  useEffect(() => {
    if (Platform.OS === "web" && stickToEnd.current) scrollRef.current?.scrollToEnd({ animated: false });
  }, [footerHeight]);
  // Ouverte pendant que le clavier d'un autre écran se ferme : une fois qu'il est parti, retour à la vraie fin.
  const openedOverKeyboard = useRef(dock.settled > 0);
  useEffect(() => {
    if (dock.settled > 0 || !openedOverKeyboard.current) return;
    openedOverKeyboard.current = false;
    if (stickToEnd.current) scrollRef.current?.scrollToEnd({ animated: false });
  }, [dock.settled]);
  // Analyse « mouvement » du 16 décembre 2026 : l'heure où la conversation s'est (re)chargée. Juste après, la fin
  // s'affiche d'un coup (l'ouverture, les bulles qui se mesurent) ; ensuite, le clavier qui s'ouvre ou se ferme et un
  // message qui arrive font GLISSER la conversation jusqu'à la fin, au lieu de la faire sauter.
  const loadedAt = useRef(0);
  useLayoutEffect(() => {
    // Une conversation déjà connue s'ouvre sur sa fin, d'un coup, comme après une lecture.
    loadedAt.current = Date.now();
  }, []);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);
  // La conversation, quand elle existe : un message qui part la relit s'il est resté sans réponse.
  const threadId = useRef<string | null>(null);
  const currentId = thread?.id ?? null;
  useEffect(() => {
    threadId.current = currentId;
  }, [currentId]);
  useEffect(() => {
    if (state === "not_found") {
      knownThreads.forget(id ?? userId);
      knownThreads.forget(thread?.id);
    } else if (state === "ready" && thread?.id) {
      const kept = threadToKeep(thread, messages);
      // Par la conversation, et par le membre (ouverte depuis son profil).
      knownThreads.keep(owner, thread.id, kept);
      knownThreads.keep(owner, thread.other.id, kept);
    }
  }, [state, thread, messages, owner, id, userId]);

  const markRead = useCallback((conversationId: string) => {
    markConversationRead(conversationId)
      .then(() => fetchMessagesStatus())
      .catch(() => {});
  }, []);

  const load = useCallback(async () => {
    const before = messagesRef.current;
    const reading = underway.reading();
    try {
      const data = await readConversation(owner, id, userId);
      if (!data) {
        setState("not_found");
        return;
      }
      // Fluidité (30 décembre 2026) : relue au retour d'un profil, d'une publication… , la conversation garde sa place et les
      // messages plus anciens déjà remontés (avant, elle était recoupée à sa dernière page et revenait en bas) ; elle ne va à
      // sa fin qu'à l'ouverture ou si un message est arrivé.
      const shown = messagesRef.current;
      const page = underway.over(data.messages, reading).filter((message) => !erased.current.has(message.id));
      const reload = messagesAfterReload(shown, page, { before, keepOlder: syncedAt.current !== null });
      if (lastIdOf(reload.messages) !== lastIdOf(shown)) stickToEnd.current = true;
      loadedAt.current = Date.now();
      outbox.arrived(outboxKey(owner, data.other.id), data.messages);
      setThread((current) => threadAfterReload(current, data, reload.keptOlder));
      setMessages(reload.messages);
      // Des messages plus anciens sont restés : ce qui y a changé se demande depuis la dernière relecture, pas depuis celle-ci.
      if (!reload.keptOlder) syncedAt.current = nextSyncedAt(null, data);
      readTo.current = readUpTo(readTo.current, data.messages);
      setState("ready");
      if (data.id) markRead(data.id);
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) setState("not_found");
      // Build 11 (erreurs, point 7) : une relecture ratée (retour sur l'écran sur un réseau faible) ne remplace plus
      // la conversation déjà affichée par une erreur : elle reste, avec ce qui est écrit ; hors ligne, la capsule le dit.
      else setState((current) => (current === "ready" ? current : "error"));
    }
  }, [owner, id, userId, markRead, underway]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  // Envie jointe d'avance (« Envoyer dans une conversation », depuis une envie).
  useEffect(() => {
    if (!wishId) return;
    fetchWishlistItem(wishId)
      .then((item) => setWish({ id: item.id, title: item.title, imageUrl: item.imageUrl }))
      .catch(() => {});
  }, [wishId]);

  // « En parler » (lot collections) : l'envie de l'ami, avec la copie de son image.
  useEffect(() => {
    if (!collectionItemId) return;
    fetchCollectionItem(collectionItemId)
      .then((item) => setWish({ id: item.id, title: item.title, imageUrl: item.imageThumbUrl, kind: "collectionItem" }))
      .catch(() => {});
  }, [collectionItemId]);

  // « Envoyer à un ami » : la proposition, telle que l'écran Résultat la montrait
  // (gardée en mémoire ; page rechargée sur le site : un libellé sans image).
  useEffect(() => {
    if (!matchId) return;
    const piece = pieceToSend(matchId);
    setWish({ id: matchId, title: piece?.title ?? t.messages.attachedPieceFallback, imageUrl: piece?.imageUrl ?? null, kind: "match" });
  }, [matchId]);

  // Publication jointe d'avance (« Envoyer dans un message », depuis le fil) :
  // sa miniature et son auteur, si vous pouvez la voir ; sinon un simple libellé.
  useEffect(() => {
    if (!postId) return;
    setWish({ id: postId, title: t.messageActions.attachedPost, imageUrl: null, kind: "post" });
    fetchPost(postId)
      .then((post) =>
        setWish((current) =>
          current?.id === postId ? { id: postId, title: t.messageActions.attachedPostBy(post.author.displayName), imageUrl: post.mediaThumbUrl ?? post.mediaUrl, kind: "post", tryon: post.tryon !== undefined } : current
        )
      )
      .catch(() => {});
  }, [postId]);

  const poll = useCallback(async (): Promise<"new" | "same"> => {
    const conversationId = thread?.id;
    if (!conversationId) return "same";
    let data: ConversationThread;
    const reading = underway.reading();
    try {
      data = await fetchConversation(conversationId, { after: pollAfter(readTo.current, syncedAt.current), changedSince: syncedAt.current });
    } catch (e) {
      // Conversation devenue introuvable (blocage, refus sur un autre appareil).
      if (e instanceof ApiError && e.status === 404) setState("not_found");
      throw e;
    }
    const before = messagesRef.current;
    outbox.arrived(outboxKey(owner, data.other.id), data.messages);
    const merged = mergeMessages(before, underway.over(notShownYet(before, data.messages), reading).filter((message) => !erased.current.has(message.id)));
    // Ce que l'autre membre a aimé ou supprimé depuis la dernière relecture.
    const next = applyChanges(merged, data.changed && underway.over(data.changed, reading));
    const touched = next !== merged;
    syncedAt.current = nextSyncedAt(syncedAt.current, data);
    readTo.current = readUpTo(readTo.current, data.messages);
    const fresh = hasNewFromOther(before, merged);
    // « Vu » qui apparaît compte comme du nouveau : la relecture reste rapide.
    const receiptsChanged = !sameReceipts(thread?.readReceipts, readReadReceipts(data.readReceipts));
    const changed = merged.length !== before.length || touched || data.sendMode !== thread?.sendMode || data.state !== thread?.state || receiptsChanged;
    if (merged.length !== before.length) stickToEnd.current = true;
    if (merged.length !== before.length || touched) setMessages(next);
    setThread((current) => threadAfterPoll(current, data));
    if (fresh) markRead(conversationId);
    return changed ? "new" : "same";
  }, [owner, thread?.id, thread?.sendMode, thread?.state, thread?.readReceipts, markRead, underway]);
  const { kick } = usePolling(poll);

  // Pas de bannière pour la conversation à l'écran (elle se relit déjà).
  useFocusEffect(
    useCallback(() => {
      setOpenConversation(thread?.id ?? null);
      return () => setOpenConversation(null);
    }, [thread?.id])
  );

  function goBack() {
    if (router.canGoBack()) router.back();
    else router.replace("/messages");
  }

  // Essai du build 16 (1er janvier 2027) : un message sans pièce jointe paraît à sa place dès le toucher et le champ se vide ; il
  // part derrière (lib/outbox.ts). Avant, il attendait dans le champ, une roue dans le rond d'envoi.
  const sendingKey = outboxKey(owner, thread?.other.id);
  const readOutgoing = useCallback(() => outbox.list(sendingKey), [sendingKey]);
  const outgoing = useSyncExternalStore(outbox.subscribe, readOutgoing, readOutgoing);
  const onItsWay = outgoing.some((entry) => entry.state === "sending");
  // Arrivés : ils rejoignent la conversation, sous la même bulle ; ils ne quittent la file qu'une fois là (jamais un instant sans eux).
  useEffect(() => {
    const done = outgoing.flatMap((entry) => (entry.message ? [{ key: entry.key, message: entry.message }] : []));
    if (!sendingKey || done.length === 0) return;
    const missing = done.filter((entry) => !messages.some((message) => message.id === entry.message.id));
    if (missing.length > 0) setMessages((current) => mergeMessages(current, missing.map((entry) => entry.message)));
    else outbox.settle(sendingKey, done.map((entry) => entry.key));
  }, [outgoing, sendingKey, messages]);

  /** Comment un message de cette conversation part. */
  function deliveryTo(recipientId: string): Delivery {
    return {
      check: async () => {
        const conversationId = threadId.current;
        return conversationId ? (await fetchConversation(conversationId)).messages : [];
      },
      send: ({ text, quote }) => sendMessage({ recipientId, text, ...(quote ? { replyToId: quote.id } : {}) }),
      failure: (e) => {
        const kind = errorKind(e);
        return {
          reason: kind === "offline" ? t.messages.notSent : loadErrorMessage(e, t.messages.sendError),
          uncertain: kind === "offline" || kind === "slow",
          alone: e instanceof ApiError && e.status === 400,
        };
      },
      onSent: (sent) => {
        threadId.current = sent.conversationId;
        setThread((current) => (current ? threadAfterSend(current, sent) : current));
        kick();
        // Build 11 (point 10b) : la feuille des notifications, proposée une fois le message parti ; jamais pendant que la suite
        // s'écrit (elle ferme le clavier) : au message suivant.
        if (composer.caret().end === 0) offerPush();
      },
      onFailed: (e) => {
        // Invitation en attente, réglage changé : l'état réel est relu.
        if (e instanceof ApiError && (e.status === 403 || e.status === 409)) void load();
      },
    };
  }

  function sendText(to: string, conversation: string) {
    const replied = replyTo ? messagesRef.current.find((message) => message.id === replyTo.id) : undefined;
    const entry = outbox.add(conversation, { text: draft.trim(), quote: replied ? quoteOf(replied) : null }, messagesRef.current, deliveryTo(to));
    stickToEnd.current = true;
    setRisingId(entry.key);
    setSendError(null);
    setReplyTo(null);
    const left = composer.leave(draft);
    caretToRestore.current = left !== "";
    setDraftText(left);
    if (!draftFor) return;
    if (left) drafts.set(draftFor, left);
    else drafts.delete(draftFor);
  }

  function sendAgain(key: string) {
    if (!sendingKey || !thread) return;
    stickToEnd.current = true;
    outbox.retry(sendingKey, key, deliveryTo(thread.other.id));
  }

  function dropUnsent(key: string) {
    if (sendingKey) outbox.discard(sendingKey, key);
  }

  async function handleSend() {
    if (!thread || sending || !canSend(draft, wish?.id ?? null, MESSAGE_MAX_LENGTH)) return;
    // Une invitation ne porte qu'un message : le suivant attend de savoir si le premier est parti.
    if (onItsWay && thread.state !== "open") return;
    if (!wish && sendingKey) {
      sendText(thread.other.id, sendingKey);
      return;
    }
    setSending(true);
    setSendError(null);
    composer.sending(draft);
    // Lot 7 (fluidité, audit du 18 décembre 2026) : l'envoi lui-même, à part, et plus de `finally` (deux formes que le
    // compilateur React refuse dans un `try` : l'écran entier se redessinait à chaque rendu). Mêmes moments : le bouton
    // se libère après l'envoi, réussi, abandonné (retour anticipé) ou en échec (l'erreur ne relance rien).
    const send = async () => {
      const text = draft.trim();
      const sent = await sendMessage({ recipientId: thread.other.id, ...(text ? { text } : {}), ...(replyTo ? { replyToId: replyTo.id } : {}), ...attachmentFor(wish) });
      // Charte (R17) : plus de vibration à chaque message envoyé (seulement aux changements de choix, et pour « enregistré »
      // ou « supprimé »). Le message est parti : son brouillon gardé aussi (R6).
      removeSentDraft(draft);
      if (wish?.kind === "match") {
        // Statistiques : d'où la pièce est partie, rien d'autre (liste fermée, consentement).
        track("piece_sent_to_friend", { from: pieceToSend(wish.id)?.from });
        forgetPieceToSend();
        showToast(sent.state === "invitation_sent" ? t.messages.pieceSentInvitation(thread.other.displayName) : t.messages.pieceSent(thread.other.displayName));
        // Retour au résultat, tel qu'il était (même grande carte, liste au même endroit).
        if (matchId && router.canGoBack()) {
          router.back();
          return;
        }
      }
      stickToEnd.current = true;
      setRisingId(sent.message.id);
      setMessages((current) => mergeMessages(current, [sent.message]));
      setThread((current) => (current ? threadAfterSend(current, sent) : current));
      removeSentText(draft);
      setWish(null);
      setReplyTo(null);
      kick();
      // Build 11 (point 10b) : le seul moment où la feuille des notifications est proposée,
      // une fois le message parti (usePushOffer ne la propose qu'une fois par visite). Jamais
      // clavier ouvert (il cachait « Activer » et « Plus tard ») : quand elle va vraiment
      // s'ouvrir, usePushOffer ferme le clavier et attend qu'il soit descendu.
      offerPush();
    };
    try {
      await send();
    } catch (e) {
      setSendError(loadErrorMessage(e, t.messages.sendError));
      // Invitation en attente, réglage changé : l'état réel est relu.
      if (e instanceof ApiError && (e.status === 403 || e.status === 409)) void load();
    }
    setSending(false);
  }

  // ---- Lot « messages, plus de confort » ----

  // « Signaler » ou « Bloquer » choisi dans le menu des actions : le menu
  // existant ne s'ouvre qu'une fois celui-ci fermé. Sur iPhone, une fenêtre demandée
  // pendant qu'une autre se referme n'est jamais montrée (lib/after-sheet-close.ts).
  // Sur le site aussi, depuis que le menu se referme en mouvement (1er janvier 2027) : sa fenêtre y garde le clavier jusqu'à sa fin.
  const afterSheet = useMemo(() => afterSheetClose(false), []);
  useEffect(() => () => afterSheet.cancel(), [afterSheet]);

  /** Ce que la personne peut faire de ce message (lib/conversations.ts). */
  function actionsFor(message: ChatMessage): MessageAction[] {
    return messageActionsFor(message, {
      actions: actionsEnabled,
      open: thread?.state === "open",
      canWrite: thread ? canWrite(thread.sendMode) : false,
      reactions: reactionsEnabled,
      // Seulement quand le serveur en est sûr ; sinon « Supprimer », et il retire la trace de lui-même s'il le peut.
      unsend: canUnsend(thread, message.createdAt),
    });
  }

  /** Lot réactions : peut-on réagir à ce message (capsule, actions de VoiceOver, le cœur des deux appuis) ? */
  function reactable(message: ChatMessage): boolean {
    return canReact(message, { actions: actionsEnabled, reactions: reactionsEnabled, open: thread?.state === "open" });
  }

  /** Appui long : le menu en verre, sous le message (`anchor`), les réactions au-dessus ; s'il n'y a que
   * « Signaler » (message reçu supprimé, serveur plus ancien sans rien à copier), le menu existant directement, comme
   * avant (« Signaler » et « Bloquer »). Lot réactions : le menu en verre dès qu'on peut réagir (sa capsule). */
  function openOptions(message: ChatMessage, anchor: MessageMenuAnchor | null = null, position: BubblePosition = "alone") {
    const list = actionsFor(message);
    const reacting = reactable(message);
    if (list.length === 0 && !reacting) return;
    if (!reacting && list.every((action) => action === "report")) {
      setMenuStep("root");
      setMenuFor(message);
    } else {
      setMenuView({ message, actions: list, anchor, position, reacting });
      setSheetFor(message);
      // « Retirer » ou « Supprimer » : la question posée ensuite suit ce que l'autre membre vient peut-être d'ouvrir (askDelete).
      if (message.mine) void poll().catch(() => {});
    }
  }

  /** Croquis 43 : la bulle glissée vers la droite y répond (la barre « Réponse à … », puis le champ prend le clavier,
   * comme Instagram). VoiceOver : la même chose, aucun menu à attendre. */
  function replyNow(message: ChatMessage) {
    setReplyTo(replyTargetOf(message, thread?.other.displayName ?? ""));
    inputRef.current?.focus();
  }

  /** Le « j'aime » est montré tout de suite ; si le serveur refuse, il revient en arrière, avec un message. */
  async function toggleLike(message: ChatMessage, liked: boolean) {
    const shown = messagesRef.current.find((entry) => entry.id === message.id) ?? message;
    if (liked) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setMessages((current) => current.map((entry) => (entry.id === message.id ? withLike(entry, liked) : entry)));
    const outcome = await underway.choose(message.id, reactionsOf(shown).mine, reactionsOf(withLike(shown, liked)).mine, () => setMessageReaction(message.id, liked));
    if (outcome.kind === "replaced") return;
    if (outcome.kind === "saved") {
      setMessages((current) => applyChanges(current, [outcome.message]));
      return;
    }
    const { error: e, back } = outcome;
    setMessages((current) => current.map((entry) => (entry.id === message.id ? withReaction(entry, back) : entry)));
    showToast(e instanceof ApiError ? e.message : t.messageActions.likeError);
  }

  /** Lot réactions : votre réaction est montrée tout de suite (la même une
   * seconde fois la retire, une autre la remplace) et elle y reste pendant
   * qu'elle part (lib/reactions-underway.ts) ; si le serveur refuse,
   * l'ancienne revient, avec un message. */
  async function react(message: ChatMessage, chosen: MessageReaction) {
    // Le message tel qu'il est à l'écran (le menu a pu s'ouvrir sur une version plus ancienne).
    const shown = messagesRef.current.find((entry) => entry.id === message.id) ?? message;
    const before = reactionsOf(shown).mine;
    const next = nextReaction(before, chosen);
    if (next) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setMessages((current) => current.map((entry) => (entry.id === message.id ? withReaction(entry, next) : entry)));
    const outcome = await underway.choose(message.id, before, next, () => setMessageReaction(message.id, next !== null, next ?? undefined));
    // Un autre smiley choisi entre-temps : c'est lui qu'on montre.
    if (outcome.kind === "replaced") return;
    if (outcome.kind === "saved") {
      setMessages((current) => applyChanges(current, [outcome.message]));
      return;
    }
    const { error: e, back } = outcome;
    setMessages((current) => current.map((entry) => (entry.id === message.id ? withReaction(entry, back) : entry)));
    showToast(e instanceof ApiError ? e.message : t.messageActions.reactionError);
    // Le serveur n'a plus les six réactions (0060), ou les autres émojis (0061) : l'état est relu ; la capsule disparaît
    // et « Aimer » revient, ou le « + » s'en va.
    if (e instanceof ApiError && e.body.error === MESSAGE_ACTIONS_ERRORS.reactionsUnavailable) fetchMessagesStatus().catch(() => {});
  }

  // Les messages dont le cœur des deux appuis est en route vers le serveur (relecture du build 11) : un nouveau double
  // appui sur le même message attend la réponse. Deux demandes presque ensemble, appliquées dans l'ordre d'arrivée de
  // leurs réponses, pourraient laisser l'écran en désaccord avec le serveur jusqu'à la relecture suivante.
  const heartsInFlight = useRef(new Set<string>());

  /** Ce message peut-il être aimé de deux appuis ? (exactement quand heartToggleFor n'est pas null) */
  function heartShown(message: ChatMessage): boolean {
    if (reactable(message)) return true;
    const list = actionsFor(message);
    return list.includes("like") || list.includes("unlike");
  }

  /** Le cœur des deux appuis, pour ce message ; null : il ne peut pas être aimé. */
  function heartToggleFor(message: ChatMessage): (() => Promise<void>) | null {
    if (reactable(message)) return () => react(message, "heart");
    const list = actionsFor(message);
    if (list.includes("like")) return () => toggleLike(message, true);
    if (list.includes("unlike")) return () => toggleLike(message, false);
    return null;
  }

  /** Deux appuis sur une bulle : le cœur, posé ou retiré. Avec les six
   * réactions, comme le ❤️ de la capsule (il remplace une autre réaction) ;
   * sans elles, « Aimer » ou « Ne plus aimer », comme le menu. Rien : ce
   * message ne peut pas être aimé (supprimé, invitation, serveur plus ancien). */
  function doubleTap(message: ChatMessage) {
    // Lot 7 (fluidité, audit du 18 décembre 2026) : le geste est choisi au double appui (le même que celui de cet
    // affichage) et plus pendant l'affichage, que le compilateur React refuse (ce geste lit une référence).
    const toggle = heartToggleFor(message);
    if (!toggle) return;
    const pending = heartsInFlight.current;
    if (pending.has(message.id)) return;
    pending.add(message.id);
    void toggle().finally(() => pending.delete(message.id));
  }

  /** « Supprimer » (charte d'homogénéité, R3, 16 décembre 2026) : l'alerte au centre (lib/confirm.ts : celle d'iOS sur
   * l'iPhone, la boîte au centre de la page sur le site), « Annuler » et « Supprimer » en rouge ; seul ce bouton
   * supprime. Plus de confirmation dans le menu en verre : il se ferme d'abord.
   * 1er janvier 2027 (demande du fondateur) : pas encore ouvert par l'autre membre, « Retirer », sans trace ; sinon
   * « Supprimer », qui dit ce qui reste chez lui. Invitation, ou serveur plus ancien : la question d'avant. */
  function askDelete(message: ChatMessage, unsend: boolean) {
    const name = thread?.other.displayName ?? "";
    // Relu ici : il a pu l'ouvrir pendant que le menu était à l'écran (la relecture part à l'ouverture du menu).
    if (unsend && canUnsend(thread, message.createdAt)) {
      confirmDestructive({ title: t.messageActions.unsendConfirm, message: t.messageActions.unsendLine(name), confirmLabel: t.messageActions.unsend, onConfirm: () => void handleDelete(message, true) });
      return;
    }
    const told = unsendEnabled && thread?.state === "open";
    confirmDestructive({
      title: told ? t.messageActions.deleteOwnConfirm : t.messageActions.deleteConfirm,
      message: told ? t.messageActions.deleteOwnLine(name) : undefined,
      confirmLabel: t.messageActions.delete,
      onConfirm: () => void handleDelete(message, false),
    });
  }

  /** Supprimer ou retirer un de ses messages (une fois confirmé par l'alerte au centre) : il quitte votre conversation ; ce
   * qui en reste chez l'autre membre, le serveur seul le décide. */
  async function handleDelete(message: ChatMessage, unsend: boolean) {
    const failed = unsend ? t.messageActions.unsendError : t.messageActions.deleteError;
    const settle = () => {
      if (Platform.OS !== "web") LayoutAnimation.configureNext(reduceMotionNow() ? FADE_LAYOUT : SEARCH_LAYOUT);
    };
    const arrive = () => setGoing((current) => current.filter((goingId) => goingId !== message.id));
    settle();
    setGoing((current) => [...current, message.id]);
    setReplyTo((current) => (current?.id === message.id ? null : current));
    try {
      await deleteMessage(message.id);
    } catch (e) {
      // Déjà parti (la réponse d'un premier essai s'est perdue, ou il a été retiré depuis un autre appareil) : il quitte l'écran.
      if (!(e instanceof ApiError && e.body.error === MESSAGE_ACTIONS_ERRORS.messageNotFound)) {
        // Refusé : il reprend sa place, et on dit pourquoi.
        settle();
        arrive();
        showToast(e instanceof ApiError ? e.message : failed);
        return;
      }
    }
    erased.current.add(message.id);
    const shown = messagesRef.current;
    setThread((current) => threadAfterRemoval(current, shown, message.id));
    setMessages((current) => withoutContent(current, message.id, true));
    arrive();
    kick();
  }

  function openPost(openedId: string) {
    router.push({ pathname: "/publication", params: { id: openedId } });
  }

  /** Croquis 59 : « Copier » le texte du message, puis le message court commun (« Message copié »). La copie part dans
   * le geste même (le site refuse sinon d'écrire dans le presse-papiers ; expo-clipboard y rend false sans lever) ; le
   * message court, une fois le menu en verre replié (`later` : sur l'iPhone, rien ne se montre sous sa fenêtre). */
  function copyMessage(message: ChatMessage, later: boolean) {
    const text = copyableText(message);
    if (text === null) return;
    const copying = Clipboard.setStringAsync(text).catch(() => false);
    const tell = () => void copying.then((copied) => showToast(copied ? t.messageActions.copied : t.messageActions.copyError));
    if (later) afterSheet.schedule(tell);
    else tell();
  }

  function handleAction(message: ChatMessage, action: MessageAction) {
    if (action === "like" || action === "unlike") void toggleLike(message, action === "like");
    else if (action === "reply") {
      // Retours du build 12 dans le simulateur (point 44, 17 décembre 2026) : après « Répondre » du menu en verre, le
      // champ n'était pas actif et le clavier ne venait pas. La barre « Réponse à … » paraît au retour de la bulle ; le champ
      // prend le clavier une fois le menu replié (lib/after-sheet-close.ts, sa fin signalée par `onDismissed`) : sur
      // l'iPhone, un champ activé pendant que la fenêtre du menu se referme ne reçoit jamais le clavier.
      setReplyTo(replyTargetOf(message, thread?.other.displayName ?? ""));
      afterSheet.schedule(() => inputRef.current?.focus());
    }
    // L'alerte une fois le menu en verre fermé : sur l'iPhone, une alerte demandée pendant qu'une fenêtre se referme
    // n'est jamais montrée (lib/after-sheet-close.ts).
    else if (action === "delete" || action === "unsend") afterSheet.schedule(() => askDelete(message, action === "unsend"));
    else if (action === "openPost") {
      // Même chemin que la carte dans la bulle (VoiceOver ne peut pas la toucher).
      // Une fois le menu replié : la bulle revenait par-dessus la publication qui arrive.
      const post = message.post;
      if (post?.available) afterSheet.schedule(() => openPost(post.id));
    } else if (action === "copy") copyMessage(message, true);
    // Croquis 59 : la feuille « Transférer », une fois le menu en verre replié (sur l'iPhone, une fenêtre demandée
    // pendant qu'une autre se referme n'est jamais montrée).
    else if (action === "forward") afterSheet.schedule(() => setForwardOf(message));
    else {
      // « Signaler » : le menu existant, à l'étape des raisons, une fois le menu des actions fermé (« Bloquer » reste
      // dans le « ••• » de l'en-tête, règle 1.2 d'Apple).
      afterSheet.schedule(() => {
        setMenuStep("report");
        setMenuFor(message);
      });
    }
  }

  /** Une action choisie par VoiceOver sur la bulle (build 11 : plus de bouton
   * « ••• ») : « Supprimer » pose l'alerte au centre tout de suite (aucun menu
   * à attendre : rien ne se ferme) ; « Signaler », le menu existant à l'étape
   * des raisons ; « Copier » et « Transférer » (croquis 59), tout de suite ;
   * le reste, comme depuis le menu. */
  function handleBubbleAction(message: ChatMessage, action: MessageAction) {
    if (action === "delete" || action === "unsend") {
      askDelete(message, action === "unsend");
    } else if (action === "report") {
      setMenuStep("report");
      setMenuFor(message);
    } else if (action === "copy") {
      copyMessage(message, false);
    } else if (action === "forward") {
      setForwardOf(message);
    } else if (action === "reply") {
      // VoiceOver : aucun menu à attendre, le champ prend le clavier tout de suite (comme le glissé).
      replyNow(message);
    } else if (action === "openPost") {
      if (message.post?.available) openPost(message.post.id);
    } else {
      handleAction(message, action);
    }
  }

  async function handleAccept() {
    if (!thread?.id) return;
    setAnswering(true);
    try {
      await acceptInvitation(thread.id);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      showToast(t.messages.accepted);
      await load();
    } catch (e) {
      showToast(e instanceof ApiError ? e.message : t.messages.actionError);
    }
    // Lot 7 (fluidité) : plus de `finally` (voir handleSend) ; l'erreur ne relance rien.
    setAnswering(false);
  }

  /** « Refuser » (charte, R3) : l'alerte au centre, la question et une ligne, « Annuler » et « Refuser » en rouge. */
  function askDecline() {
    confirmDestructive({
      title: t.messages.declineConfirm,
      message: t.messages.declineConfirmLine,
      confirmLabel: t.messages.declineConfirmCta,
      onConfirm: () => void handleDecline(),
    });
  }

  async function handleDecline() {
    if (!thread?.id) return;
    setAnswering(true);
    try {
      await declineInvitation(thread.id);
      showToast(t.messages.declined);
      fetchMessagesStatus().catch(() => {});
      goBack();
    } catch (e) {
      showToast(e instanceof ApiError ? e.message : t.messages.actionError);
      setAnswering(false);
    }
  }

  async function loadOlder() {
    const oldest = messages[0];
    if (!thread?.id || !oldest || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const data = await fetchConversation(thread.id, { before: oldest.createdAt });
      stickToEnd.current = false;
      setMessages((current) => mergeMessages(data.messages, current));
      setThread((current) => (current ? { ...current, hasOlder: data.hasOlder } : current));
    } catch (e) {
      showToast(loadErrorMessage(e, t.messages.loadConversationError));
    }
    // Lot 7 (fluidité) : plus de `finally` (voir handleSend) ; l'erreur ne relance rien.
    setLoadingOlder(false);
  }

  /** Où s'arrête la conversation : au-dessus de la zone d'écriture, clavier compris. */
  function threadEnd(): number | null {
    return threadEndOffset(threadSize.current.content, threadSize.current.view - dock.beyond.current);
  }

  /** La fin reste en vue (clavier qui s'ouvre ou se ferme, message envoyé ou reçu) : en glissant, sauf juste après le
   * chargement (d'un coup) et sous « Réduire les animations » (le réglage commun, lu à cet instant). */
  function scrollToEndIfStuck() {
    if (!stickToEnd.current) return;
    // Un menu ouvert : la conversation attend, floutée ; la bulle retrouve sa place, puis la fin revient en vue.
    if (menuOpen) {
      endHeld.current = true;
      return;
    }
    dragged.current = false;
    const animated = Date.now() - loadedAt.current > OPENING_SETTLE_MS && !reduceMotionNow();
    const end = threadEnd();
    if (end === null) scrollRef.current?.scrollToEnd({ animated });
    else scrollRef.current?.scrollTo({ y: end, animated });
  }

  useEffect(() => {
    if (menuOpen || !endHeld.current) return;
    endHeld.current = false;
    scrollToEndIfStuck();
  });

  // Groupes de bulles et lignes de date (lib/message-thread.ts) ; calculés quand les messages ou le jour changent, plus à chaque
  // lettre tapée (chaque date passe par le formatage du téléphone).
  // Les messages qui partent sont déjà à leur place (lib/outbox.ts).
  const shown = useMemo(() => withOutgoing(withoutOwnDeleted(staying), outgoing), [staying, outgoing]);
  const layout = useMemo(() => threadLayout(shown, getActiveLocale(), new Date(dayStart)), [shown, dayStart]);
  const gestures = useStableHandlers<ThreadGestures>({
    options: openOptions,
    action: handleBubbleAction,
    doubleTap,
    openPost,
    react: (message, kind) => void react(message, kind),
    sendAgain,
    dropUnsent,
    // (le doigt qui a ouvert le menu et glisse vers les émojis ne répond pas au message)
    reply: (message) => {
      if (!menuOpen) replyNow(message);
    },
    swiping: setSwiping,
  });

  const other = thread?.other ?? knownOther;
  // La hauteur de l'en-tête : mesurée (texte agrandi compris), sinon celle du croquis.
  const headerHeight = measuredHeader ?? insets.top + NAV_HEIGHT;
  // Charte d'homogénéité (R2, croquis 24, 16 décembre 2026) : le « ••• » de l'en-tête ouvre le menu d'iOS accroché à
  // lui (« Signaler › » et ses motifs, « Bloquer {nom} » en rouge, qui demande l'alerte au centre) ; sur le site, la
  // feuille commune des menus, mêmes actions (components/action-menu.tsx). Toujours visible (règle 1.2 d'Apple).
  // Version 8 (demande du fondateur, 23 décembre 2026) : « Voir le profil » et « Pièces échangées » en tête du même menu ;
  // les pièces ont aussi leur icône dans la barre, et le nom porte son chevron.
  const openProfile = () => {
    if (other) router.push({ pathname: "/profil", params: { id: other.id } });
  };
  const conversationId = thread?.id ?? (knownOther ? (id ?? null) : null);
  const openPieces = conversationId ? () => router.push({ pathname: "/pieces-echangees", params: { id: conversationId } }) : null;
  const profileActions = other ? [
    { key: "profile", label: t.messages.viewProfile, systemImage: "person.crop.circle" as const, onPress: openProfile },
    ...(openPieces ? [{ key: "pieces", label: t.exchanged.title, systemImage: "bag" as const, onPress: openPieces }] : []),
    ...reportBlock.actionsFor({ userId: other.id }, { name: other.displayName, onBlocked: () => goBack() }),
  ] : [];
  // L'en-tête : retour (chevron, « Retour » pour VoiceOver), l'autre membre, « Signaler ou bloquer ».
  // En verre et posé sur la conversation (`floating`) ; dans le flux tant qu'elle n'est pas là.
  const header = (floating: boolean) => (
    <GlassSurface
      glass={glass}
      solid={styles.barSolid}
      style={[floating ? styles.headerFloating : null, { paddingTop: insets.top }]}
      onLayout={floating ? (event) => setMeasuredHeader(event.nativeEvent.layout.height) : undefined}
    >
      <View style={styles.nav}>
        <Pressable onPress={goBack} style={({ pressed }) => [styles.navBack, pressed ? pressedStyle : null]} accessibilityRole="button" accessibilityLabel={t.messages.back}>
          <ChevronIcon direction="left" size={HEADER_ICON_SIZE} tint={color.encre} />
        </Pressable>
        {other ? (
          <Pressable
            onPress={openProfile}
            style={({ pressed }) => [styles.navTitle, pressed ? pressedStyle : null]}
            accessibilityRole="link"
            accessibilityLabel={t.common.viewProfile(other.displayName)}
          >
            <Avatar uri={other.avatarUrl} userId={other.id} displayName={other.displayName} username={other.username} size={32} />
            <View style={styles.navText}>
              <View style={styles.navNameLine}>
                <Text style={styles.navName} numberOfLines={1} accessibilityRole="header">
                  {other.displayName}
                </Text>
                <ChevronIcon direction="right" size={14} tint={color.acier} />
              </View>
              <Text style={styles.navHandle} numberOfLines={1}>
                @{other.username}
              </Text>
            </View>
          </Pressable>
        ) : (
          <View style={styles.navTitle} />
        )}
        {other && openPieces ? (
          <Pressable
            onPress={openPieces}
            style={({ pressed }) => [styles.navPieces, pressed ? pressedStyle : null]}
            accessibilityRole="button"
            accessibilityLabel={t.exchanged.title}
            accessibilityHint={t.exchanged.openHint}
            accessibilityLargeContentTitle={t.exchanged.title}
            accessibilityShowsLargeContentViewer
            testID="ouvrir-pieces-echangees"
          >
            <TagIcon size={HEADER_ICON_SIZE} tint={color.encre} />
          </Pressable>
        ) : null}
        {other ? (
          <ActionMenu label={t.messages.more} actions={profileActions} testID="conversation-options">
            <MoreIcon size={HEADER_ICON_SIZE} tint={color.encre} />
          </ActionMenu>
        ) : (
          <View style={styles.navSide} />
        )}
      </View>
      <HeaderHairline scrolled={floating ? scrolled : false} />
    </GlassSurface>
  );

  if (state !== "ready" || !thread || !other) {
    // Charte d'homogénéité (R16 ; croquis 26) : l'échec, l'état d'erreur commun et « Réessayer » ; une conversation
    // introuvable, l'écran vide commun avec UNE action, « Retour ». Retours du build 11 (point 9, décision du fondateur
    // du 16 décembre 2026 : un seul indicateur de chargement) : le chargement est la bande commune, en haut, sous
    // l'en-tête (components/refresh-control.tsx), plus des bulles grisées.
    return (
      <View style={styles.screen}>
        {header(false)}
        {state === "loading" ? (
          <ScrollView contentContainerStyle={styles.thread} testID="conversation-chargement" showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
            <LateLoading style={styles.late} label={t.messages.loadingConversation} />
          </ScrollView>
        ) : state === "error" ? (
          <LoadFailure message={t.messages.loadConversationError} onRetry={() => void load()} />
        ) : (
          <EmptyState title={t.messages.notFound} action={{ label: t.common.back, onPress: goBack, variant: "tertiary" }} />
        )}
      </View>
    );
  }

  const notice = composerNotice(thread.sendMode, other.displayName);
  const writable = canWrite(thread.sendMode);
  // `ready` : il y a quelque chose à envoyer (le rond est plein) ; `sendable` : et rien n'est en cours.
  const ready = canSend(draft, wish?.id ?? null, MESSAGE_MAX_LENGTH);
  const sendable = ready && !sending && !(onItsWay && thread.state !== "open");
  // « Vu » ou « Envoyé », sous votre dernier message seulement (ou rien).
  const arrived = outgoing.filter((entry) => entry.message !== null);
  const receipts = going.reduce<ConversationThread | null>((current, goingId) => threadAfterRemoval(current, messages, goingId), thread)?.readReceipts;
  const receipt = onItsWay ? null : receiptMention(withOutgoing(staying, arrived), receipts, other.displayName);
  const leaving = new Map(outgoing.map((entry) => [entry.key, entry]));
  const lastLeaving = outgoing.filter((entry) => entry.state === "sending").at(-1)?.key;
  // Ce qui est joint, en un mot, au-dessus de son nom.
  // Un essai publié : trop petit pour porter la mention, elle s'écrit à côté (la ligne du dessous dit que c'est une publication).
  const attachedKind = wish?.tryon ? tryonText.post.aiImage : wish?.kind === "post" ? t.messageActions.attachedPost : wish?.kind === "match" ? t.messages.attachedPieceKind : t.messages.attachedWishKind;

  return (
    <View style={styles.screen}>
      <DockedThread dock={dock} style={styles.flex}>
        <ScrollView
          ref={scrollRef}
          style={styles.flex}
          contentContainerStyle={[styles.thread, { paddingTop: headerHeight + space.sm + capsule, paddingBottom: footerHeight + space.md + dock.room }]}
          scrollIndicatorInsets={{ top: headerHeight, bottom: footerHeight }}
          keyboardShouldPersistTaps="handled"
          // Charte (R24) : glisser la conversation range le clavier.
          // Le site : jamais (react-native-web range le clavier à tout défilement ; le champ se désactivait à la deuxième ligne).
          keyboardDismissMode={Platform.OS === "web" ? "none" : "on-drag"}
          // Croquis 43 : pendant qu'une bulle glisse pour répondre, la conversation ne défile pas.
          scrollEnabled={!swiping && !menuOpen}
          onScrollBeginDrag={() => {
            dragged.current = true;
          }}
          onScroll={(event) => {
            offset.current = event.nativeEvent.contentOffset.y;
            // Le site ne dit jamais « le doigt fait défiler » (react-native-web) : là, tout défilement compte.
            if (dragged.current || Platform.OS === "web") stickToEnd.current = endInView(offset.current, threadEnd());
            scrollProps.onScroll(event);
          }}
          scrollEventThrottle={scrollProps.scrollEventThrottle}
          // La fin demandée pendant que le clavier bouge est encore au-delà de la limite de défilement (`scrollToOverflowEnabled`, iOS).
          scrollToOverflowEnabled
          onLayout={(event) => {
            threadSize.current.view = event.nativeEvent.layout.height;
            scrollToEndIfStuck();
          }}
          onContentSizeChange={(_width, height) => {
            const end = threadEnd();
            threadSize.current.content = height;
            const shift = capsuleShift.current;
            capsuleShift.current = 0;
            // Juste après l'ouverture, la fin est toujours demandée : le défilement n'a pas encore dit où il en est.
            const opening = Date.now() - loadedAt.current <= OPENING_SETTLE_MS;
            const kept = opening ? null : offsetAfterShift(shift, offset.current, end);
            if (kept !== null) scrollRef.current?.scrollTo({ y: kept, animated: false });
            else scrollToEndIfStuck();
          }}
          showsVerticalScrollIndicator={false}
          showsHorizontalScrollIndicator={false}
        >
          {thread.hasOlder ? (
            // Charte (R9, R25) : le lien d'action commun ; occupé, la roue à la place du libellé.
            <Button variant="tertiary" label={t.messages.loadOlder} onPress={loadOlder} loading={loadingOlder} style={styles.older} />
          ) : null}
          {shown.length === 0 ? <Text style={styles.empty}>{t.messages.emptyThread}</Text> : null}
          {shown.map((message, index) => {
            const joints = jointsOf(shown, index, layout);
            const seen = receipt?.messageId === message.id ? receipt : null;
            // La même bulle avant et après la réponse du serveur : elle ne bouge plus.
            const name = outbox.nameOf(message.id);
            const entry = leaving.get(message.id);
            return (
              <ThreadRow
                key={name}
                message={message}
                otherName={other.displayName}
                position={layout[index]?.position ?? "alone"}
                touchAbove={joints.above}
                touchBelow={joints.below}
                opening={index === 0}
                covered={covered && menuView?.message.id === message.id}
                separator={layout[index]?.separator ?? null}
                // Rien à faire d'un message qui n'est pas encore parti.
                actionList={entry ? "" : actionsFor(message).join(" ")}
                likeable={!entry && heartShown(message)}
                reactable={!entry && reactable(message)}
                reactionKinds={reactionsEnabled}
                rising={message.id === risingId}
                receiptText={seen?.text ?? null}
                receiptLabel={seen?.label ?? null}
                sending={entry && entry.key === lastLeaving ? (thread.readReceipts ? "now" : "late") : null}
                unsent={entry?.state === "failed" ? (entry.reason ?? t.messages.notSent) : null}
                faceId={message.mine ? null : other.id}
                faceUri={other.avatarUrl}
                faceHandle={other.username}
                gestures={gestures}
              />
            );
          })}
        </ScrollView>
      </DockedThread>

      <DockedBar dock={dock} pointerEvents="box-none" style={[styles.footer, { paddingBottom: underBar }]} onLayout={(event) => setFooterHeight(event.nativeEvent.layout.height)}>
        <WritingFade />
        <View style={styles.footerInner} ref={keepToastClear}>
          <WritingCard glass={glass}>
            {notice ? <Text style={styles.notice}>{notice}</Text> : null}
            {thread.sendMode === "answer" ? (
              // Charte d'homogénéité (R3, R9) : les boutons communs ; « Refuser » et « Bloquer » demandent l'alerte au
              // centre (la question, une ligne, « Annuler » et le verbe en rouge), plus une confirmation écrite ici.
              // Recette AX5 : « Accepter » et « Refuser », côte à côte, ne grandissent que tant que chacun de leurs mots
              // tient dans sa moitié de la barre (lib/text-fit.ts, la même taille pour les deux).
              <View style={styles.answerRow}>
                <Button label={t.messages.accept} onPress={handleAccept} loading={answering} style={styles.answerButton} maxFontSizeMultiplier={answerCap} />
                <Button variant="secondary" label={t.messages.decline} onPress={askDecline} disabled={answering} style={styles.answerButton} maxFontSizeMultiplier={answerCap} />
                <Button
                  variant="destructive"
                  label={t.messages.block}
                  onPress={() => reportBlock.askBlock(other.id, { name: other.displayName, onBlocked: () => goBack() })}
                  disabled={answering}
                />
              </View>
            ) : writable ? (
              <>
                {/* Réponse à un message précis : rappelé au-dessus du champ, avec un bouton pour l'annuler. */}
                {replyTo ? (
                  <View style={styles.attached} testID="reponse-a">
                    <View style={styles.replyBar} />
                    <View style={styles.replyText}>
                      <Text style={styles.replyTitle} numberOfLines={1}>
                        {replyTo.title}
                      </Text>
                      {replyTo.excerpt ? (
                        <Text style={styles.replyExcerpt} numberOfLines={1}>
                          {replyTo.excerpt}
                        </Text>
                      ) : null}
                    </View>
                    <Pressable
                      onPress={() => setReplyTo(null)}
                      style={({ pressed }) => [styles.remove, pressed ? pressedStyle : null]}
                      accessibilityRole="button"
                      accessibilityLabel={t.messageActions.cancelReply}
                    >
                      <CloseIcon size={CLOSE_SIZE} tint={color.encre} />
                    </Pressable>
                  </View>
                ) : null}
                {wish ? (
                  <View style={styles.attached}>
                    {wish.imageUrl && wish.tryon ? (
                      <TryonFrame style={[styles.attachedThumb, styles.attachedNoPhoto]}>
                        <SpotImage size="small" hdUri={null} fallbackUri={wish.imageUrl} style={StyleSheet.absoluteFill} fit="cover" position="top" />
                      </TryonFrame>
                    ) : wish.imageUrl ? (
                      <FadeInImage source={wish.imageUrl} corner="vignette" style={styles.attachedThumb} />
                    ) : (
                      <View style={[styles.attachedThumb, styles.attachedNoPhoto]}>
                        <ImageUnavailable variant="thumb" />
                      </View>
                    )}
                    <View style={styles.replyText} accessible accessibilityLabel={attachedLabels(wish).title}>
                      {/* « Image générée par IA » ne se coupe jamais : deux lignes en très grand texte. */}
                      <Text style={styles.replyTitle} numberOfLines={wish.tryon ? 2 : 1} maxFontSizeMultiplier={wish.tryon ? 2 : undefined}>
                        {attachedKind}
                      </Text>
                      {wish.title !== attachedKind ? (
                        <Text style={styles.replyExcerpt} numberOfLines={1}>
                          {wish.title}
                        </Text>
                      ) : null}
                    </View>
                    <Pressable
                      onPress={() => setWish(null)}
                      style={({ pressed }) => [styles.remove, pressed ? pressedStyle : null]}
                      accessibilityRole="button"
                      accessibilityLabel={attachedLabels(wish).remove}
                    >
                      <CloseIcon size={CLOSE_SIZE} tint={color.encre} />
                    </Pressable>
                  </View>
                ) : null}
                <View style={styles.composer}>
                  {/* La soie du logo au bout du champ vide, comme dans tous les autres ; elle s'efface dès qu'on écrit ou qu'on répond. */}
                  {draft || ready || sending || replyTo || notice ? null : (
                    <View style={styles.capsuleSilk} pointerEvents="none">
                      <FieldSilk text={t.messages.placeholder} textStyle={styles.inputWords} left={FIELD_TEXT} />
                    </View>
                  )}
                  <Pressable
                    onPress={() => setPickerOpen(true)}
                    style={({ pressed }) => [styles.attach, pressed ? pressedStyle : null]}
                    accessibilityRole="button"
                    accessibilityLabel={t.messages.attachWish}
                    testID="joindre-envie"
                  >
                    <View style={styles.plus}>
                      <PlusIcon size={PLUS_SIZE} tint={color.encre} />
                    </View>
                  </Pressable>
                  <TextInput
                    ref={inputRef}
                    {...WEB_INPUT}
                    style={[styles.input, WEB_INPUT_STYLE]}
                    value={draft}
                    onKeyPress={(event) => composer.pressed(event.nativeEvent.key)}
                    onChangeText={setDraft}
                    onSelectionChange={(event) => composer.selected(event.nativeEvent.selection)}
                    placeholder={t.messages.placeholder}
                    placeholderTextColor={color.acier}
                    multiline
                    maxLength={MESSAGE_MAX_LENGTH}
                    keyboardAppearance={getActiveScheme()}
                    accessibilityLabel={t.messages.placeholder}
                  />
                  <SendRise shown={ready || sending}>
                    <Pressable
                      onPress={() => void handleSend()}
                      disabled={!sendable}
                      hitSlop={SEND_SLOP}
                      style={({ pressed }) => [styles.send, pressed ? pressedStyle : null]}
                      accessibilityRole="button"
                      accessibilityLabel={t.messages.send}
                      accessibilityState={{ disabled: !sendable, busy: sending }}
                      testID="envoyer-message"
                    >
                      {sending ? <ActivityIndicator size="small" color={color.surAction} /> : <SendArrowIcon size={20} tint={color.surAction} />}
                    </Pressable>
                  </SendRise>
                </View>
                {draft.length >= MESSAGE_COUNTER_FROM ? (
                  <Text style={styles.counter} accessibilityLiveRegion="polite">
                    {draft.length} / {MESSAGE_MAX_LENGTH}
                  </Text>
                ) : null}
              </>
            ) : null}
            {sendError ? <ErrorMessage style={styles.sendError}>{sendError}</ErrorMessage> : null}
          </WritingCard>
        </View>
      </DockedBar>

      {header(true)}

      <WishPicker
        visible={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onPick={(picked) => {
          setWish(picked);
          setPickerOpen(false);
        }}
      />
      <ReportBlockMenu
        visible={menuFor !== null}
        onClose={() => setMenuFor(null)}
        userId={other.id}
        messageId={menuFor?.id}
        name={other.displayName}
        initialStep={menuStep}
        onBlocked={() => goBack()}
        onReported={() => {
          const reportedId = menuFor?.id;
          if (!reportedId) return;
          // Le message signalé quitte l'écran ; une réponse qui le citait montre « Message indisponible ».
          setMessages((current) => withoutContent(current, reportedId, true));
          setReplyTo((current) => (current?.id === reportedId ? null : current));
        }}
      />
      <MessageActionsSheet
        visible={sheetFor !== null}
        actions={menuView?.actions ?? []}
        anchor={menuView?.anchor ?? null}
        mine={menuView?.message.mine === true}
        // Croquis 59 : la date en tête du menu ; la pastille des réactions qui pend sous le message soulevé reste libre.
        date={menuView?.message.createdAt ?? null}
        // (sur un partage, la pastille est dans la photo : rien ne pend)
        previewOverhang={menuView?.anchor && hasReactionBadge(menuView.message) && !sharesPhoto(menuView.message) ? REACTION_BADGE_OVERHANG : 0}
        preview={
          menuView?.anchor
            ? (lines, flight) => (
                <Bubble
                  message={menuView.message}
                  otherName={other.displayName}
                  position={menuView.position}
                  joints={jointsOf(shown, shown.findIndex((message) => message.id === menuView.message.id), layout)}
                  separator={null}
                  actions={[]}
                  onOptions={() => {}}
                  onAction={() => {}}
                  onOpenPost={() => {}}
                  lifted
                  reactionKinds={reactionsEnabled}
                  previewLines={lines}
                  flight={flight}
                />
              )
            : null
        }
        reactions={menuView?.reacting ? { mine: reactionsOf(menuView.message).mine, more: emojisEnabled } : null}
        onReact={(kind) => {
          if (sheetFor) void react(sheetFor, kind);
        }}
        previewLoads={menuView ? sharesPhoto(menuView.message) : false}
        onCovered={() => setCovered(true)}
        // (l'original ne reparaît qu'une fois sa copie revenue sur lui)
        onLanded={() => setCovered(false)}
        onClose={() => setSheetFor(null)}
        onDismissed={afterSheet.flush}
        onAction={(action) => {
          if (sheetFor) handleAction(sheetFor, action);
        }}
      />
      {/* Croquis 59 : « Transférer » un message, par la feuille « Envoyer » (une ou plusieurs personnes ; POST
          /api/messages, ses règles d'invitation et de blocage). Toujours montée : la suite attend la fin de sa
          fermeture. Vers la personne de cette conversation : la conversation se relit aussitôt. */}
      <SendSheet
        visible={forwardOf !== null}
        onClose={() => setForwardOf(null)}
        card={forwardShown ? { kind: "forward", ...forwardedContent(forwardShown) } : null}
        actions={{}}
        title={t.messageActions.forward}
        multiple
        onSent={(to) => {
          if (to.id === other.id) kick();
        }}
        testID="feuille-transferer"
      />
      {pushOffer.sheet}
    </View>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  flex: { flex: 1 },
  // L'en-tête : plein (porcelaine) quand le verre n'est pas là.
  barSolid: { backgroundColor: color.porcelaine },
  headerFloating: { position: "absolute", top: 0, left: 0, right: 0 },
  // La hauteur de toutes les barres, 44 (la photo de 32, le nom et le @ y tiennent) ; R20 : avec le texte agrandi, le nom et le @ passent sur plus de hauteur, jamais rognés.
  // (à droite : le dernier point de « ••• » sur la marge de 16, dans sa zone de 44)
  nav: { minHeight: NAV_HEIGHT, flexDirection: "row", alignItems: "center", paddingRight: space.page - (size.touchTarget - HEADER_ICON_SIZE) / 2 - iconEdge("more", HEADER_ICON_SIZE), gap: space.xs },
  // Le « ‹ » de tous les écrans (components/screen-header.tsx) : son trait sur la marge de 16.
  navBack: { minWidth: size.touchTarget, minHeight: size.touchTarget, paddingLeft: space.page - 8, alignItems: "flex-start", justifyContent: "center" },
  navSide: { minWidth: size.touchTarget, minHeight: size.touchTarget, alignItems: "center", justifyContent: "center" },
  navTitle: { flex: 1, flexDirection: "row", alignItems: "center", gap: space.sm, minHeight: size.touchTarget },
  navText: { flexShrink: 1 },
  navNameLine: { flexDirection: "row", alignItems: "center", gap: 2 },
  navPieces: { width: size.touchTarget, height: size.touchTarget, alignItems: "center", justifyContent: "center", marginRight: -space.xs },
  navName: { flexShrink: 1, fontSize: font.body, lineHeight: lineHeight.body, fontWeight: weight.semibold, color: color.encre },
  navHandle: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  sendError: { fontSize: font.secondary, lineHeight: lineHeight.secondary, marginLeft: FIELD_TEXT, marginRight: WRITING_SIDE, paddingBottom: space.sm },
  thread: { paddingHorizontal: space.page, maxWidth: 640, alignSelf: "center", width: "100%" },
  older: { alignSelf: "center" },
  empty: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier, textAlign: "center", marginTop: space.section },
  // Entre deux bulles d'un groupe : 2 points ; entre deux groupes : 12.
  blockJoined: { marginTop: 2 },
  blockGroup: { marginTop: space.cell },
  // Sous un partage suivi d'une bulle de son groupe (2 points déjà).
  blockCard: { marginBottom: space.cell - 2 },
  // La pastille du cœur dépasse sous la bulle : la suivante s'écarte d'autant.
  // La place de la pastille des réactions, qui dépasse de 16 sous la bulle (recette du build 12, ci-dessous).
  blockLiked: { marginBottom: REACTION_BADGE_OVERHANG },
  // (la bulle suivante du même groupe : sans la toucher)
  blockLikedJoined: { marginBottom: REACTION_BADGE_OVERHANG + space.xs },
  covered: { opacity: 0 },
  separator: { alignSelf: "center", textAlign: "center", fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, paddingTop: space.sm, paddingBottom: space.sm },
  bubbleRow: { flexDirection: "row" },
  rowMine: { justifyContent: "flex-end" },
  rowTheirs: { justifyContent: "flex-start", alignItems: "flex-end" },
  face: { width: FACE_ROOM },
  bubbleWrap: { maxWidth: `${BUBBLE_MAX_SHARE * 100}%` },
  // Un partage, puis les mots écrits avec lui, du côté de son auteur.
  message: { alignItems: "flex-start", gap: space.cell },
  messageMine: { alignItems: "flex-end" },
  // Le plateau d'un partage soulevé : la matière et le filet du menu, ses bords sur la marge comme eux.
  platter: { padding: PLATTER },
  platterCard: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.filet,
    borderRadius: BUBBLE_RADIUS + space.sm,
    borderCurve: "continuous",
    backgroundColor: color.surface,
    shadowColor: color.ombre,
    shadowOpacity: 0.12,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 10 },
  },
  // Une ligne : 40 de haut, deux fois l'arrondi.
  bubble: { maxWidth: "100%", borderRadius: BUBBLE_RADIUS, borderCurve: "continuous", paddingHorizontal: BUBBLE_PADDING, paddingVertical: 9, gap: space.sm },
  // La vôtre, à l'accent : noire le jour, ivoire la nuit.
  bubbleMine: { backgroundColor: color.vert },
  bubbleTheirs: { backgroundColor: color.plinthe },
  bubbleRaised: { borderRadius: BUBBLE_RADIUS, borderCurve: "continuous", backgroundColor: color.bulleLevee },
  joinTopMine: { borderTopRightRadius: JOINED_RADIUS },
  joinBottomMine: { borderBottomRightRadius: JOINED_RADIUS },
  joinTopTheirs: { borderTopLeftRadius: JOINED_RADIUS },
  joinBottomTheirs: { borderBottomLeftRadius: JOINED_RADIUS },
  // Le message soulevé au-dessus du menu en verre : une ombre légère, d'une couleur d'ombre dans les deux thèmes
  // (`ombre` ; l'encre faisait un halo ivoire en sombre).
  bubbleLifted: { shadowColor: color.ombre, shadowOpacity: 0.14, shadowRadius: 16, shadowOffset: { width: 0, height: 8 } },
  bubbleText: { fontSize: font.body, color: color.encre, lineHeight: lineHeight.body },
  bubbleTextMine: { color: color.blanc },
  // « Message supprimé » : une ligne discrète, plus une bulle (1er janvier 2027).
  gone: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, paddingVertical: 6 },
  quote: { borderLeftWidth: 2, borderLeftColor: color.encre, paddingLeft: space.sm },
  // Dans une bulle : à 70 % de la couleur du texte (6:1 au moins), la réponse se lit d'abord.
  quoteQuiet: { opacity: 0.7 },
  quoteMine: { borderLeftColor: color.blanc },
  // Sur la page : en gris, 8 points au-dessus de la photo.
  quotePage: { borderLeftColor: color.acier, marginBottom: space.sm - space.cell },
  quotePageText: { color: color.acier },
  quoteWho: { fontSize: font.caption, lineHeight: lineHeight.caption, fontWeight: weight.semibold, color: color.encre },
  quoteText: { fontSize: font.caption, color: color.encre, lineHeight: lineHeight.caption },
  // La pastille des réactions, cernée de la couleur du fond, au coin tourné vers le milieu de l'écran. Sous une bulle,
  // elle ne recouvre que 8 points de sa marge du bas, jamais son texte ; sur un partage, elle est posée dans le coin de la
  // photo.
  likedBubble: {
    position: "absolute",
    left: space.sm,
    right: 6,
    bottom: -REACTION_BADGE_OVERHANG,
    flexDirection: "row",
  },
  likedBubbleMine: { left: 6, right: space.sm, flexDirection: "row-reverse" },
  likedSpring: { flex: 1 },
  likedPhoto: { position: "absolute", justifyContent: "flex-end", padding: space.sm },
  liked: {
    flexShrink: 0,
    height: 24,
    paddingHorizontal: 4,
    borderRadius: radius.full,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    backgroundColor: color.plinthe,
    borderWidth: 2,
    borderColor: color.porcelaine,
  },
  likedMine: { alignSelf: "flex-start" },
  likedTheirs: { alignSelf: "flex-end" },
  // Lot réactions : l'émoji d'une réaction dans la pastille (le croquis : 14 points).
  // Sa largeur est donnée (REACTION_GLYPH_ROOM) : mesuré dans une bulle d'un caractère, il était coupé en deux.
  likedGlyph: { width: REACTION_GLYPH_ROOM, textAlign: "center", fontSize: 14, lineHeight: 18 },
  // Le « ••• » du site, centré sur la bulle, à côté d'elle (24 points au moins à viser, règle du site).
  webOptions: { minWidth: 28, minHeight: 28, marginHorizontal: 2, alignSelf: "center", alignItems: "center", justifyContent: "center", borderRadius: radius.full },
  replyBar: { width: 2, alignSelf: "stretch", marginVertical: 4, borderRadius: 1, backgroundColor: color.encre },
  replyText: { flex: 1, minWidth: 0 },
  replyTitle: { fontSize: font.caption, lineHeight: lineHeight.caption, fontWeight: weight.semibold, color: color.encre },
  replyExcerpt: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  // Un message qui n'est pas parti : pourquoi, puis « Réessayer » et « Supprimer », du côté de la bulle.
  unsent: { alignSelf: "flex-end", alignItems: "flex-end", marginTop: 2 },
  unsentText: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.danger, textAlign: "right" },
  unsentActions: { flexDirection: "row", columnGap: space.md },
  unsentAction: { minHeight: size.touchTarget, justifyContent: "center" },
  unsentLink: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
  unsentQuiet: { fontWeight: weight.regular, color: color.acier },
  late: { paddingTop: space.section },
  receipt: { alignSelf: "flex-end", marginTop: 2, lineHeight: lineHeight.caption, fontSize: font.caption, color: color.acier },
  footer: { paddingHorizontal: space.page, paddingTop: space.sm },
  footerInner: { maxWidth: 640, alignSelf: "center", width: "100%" },
  notice: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption, paddingHorizontal: WRITING_SIDE, paddingTop: space.cell, paddingBottom: space.cell },
  // Le « + », le champ et l'envoi, en bas (le champ grandit vers le haut).
  composer: { flexDirection: "row", alignItems: "flex-end", minHeight: WRITING_HEIGHT, paddingRight: SEND_INSET },
  attach: { width: WRITING_HEIGHT, height: WRITING_HEIGHT, marginRight: space.xs, alignItems: "center", justifyContent: "center" },
  plus: { width: PLUS_DISC, height: PLUS_DISC, borderRadius: radius.full, backgroundColor: getActiveScheme() === "dark" ? color.poseBloc : color.eauSurface, alignItems: "center", justifyContent: "center" },
  capsuleSilk: { position: "absolute", top: 0, bottom: 0, left: 0, right: 0, borderRadius: WRITING_HEIGHT / 2, borderCurve: "continuous", overflow: "hidden" },
  inputWords: { fontSize: font.body },
  input: { flex: 1, minHeight: WRITING_HEIGHT, maxHeight: 136, paddingTop: 14, paddingBottom: 13, paddingHorizontal: 0, fontSize: font.body, color: color.encre },
  sendPlace: { marginLeft: space.sm, marginBottom: SEND_INSET },
  send: { width: SEND_WIDTH, height: SEND_HEIGHT, borderRadius: radius.full, backgroundColor: color.action, alignItems: "center", justifyContent: "center" },
  counter: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, alignSelf: "flex-end", marginRight: WRITING_SIDE, paddingBottom: space.sm },
  // Ce qui part avec le message (une réponse, une envie), au-dessus du champ, dans la même pièce.
  attached: { flexDirection: "row", alignItems: "center", gap: space.cell, minHeight: size.touchTarget, paddingHorizontal: WRITING_SIDE, paddingTop: space.sm },
  attachedThumb: { width: 40, height: 40 },
  attachedNoPhoto: { borderRadius: radius.vignette, overflow: "hidden", backgroundColor: color.plinthe },
  // « × » : l'icône fine des croix, dans 44 pt sous le doigt (R13, R31).
  remove: { width: size.touchTarget, height: size.touchTarget, marginRight: -((size.touchTarget - CLOSE_SIZE) / 2 + iconEdge("close", CLOSE_SIZE)), alignItems: "center", justifyContent: "center" },
  // Accepter / Refuser côte à côte (le même bouton que partout, R9), « Bloquer » en texte rouge au bout.
  answerRow: { flexDirection: "row", alignItems: "center", gap: space.sm, flexWrap: "wrap", paddingHorizontal: WRITING_SIDE, paddingBottom: WRITING_SIDE },
  answerButton: { flexGrow: 1, flexBasis: 120 },
}));
