import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Animated, type GestureResponderEvent, Modal, PanResponder, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import * as Haptics from "expo-haptics";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { MESSAGE_REACTION_KINDS, type MessageReaction } from "@monapp/shared-types";
import { color, font, lineHeight, size, space } from "@/theme/tokens";
import { PRESSED_OPACITY } from "@/theme/pressed";
import { duration, easing, messageMenu, spring } from "@/theme/motion";
import { getActiveLocale, t } from "@/i18n";
import { surtitre } from "@/theme/surtitre";
import { capsuleReactions, reactionActionLabel, reactionGlyph, type MessageAction } from "@/lib/conversations";
import { CLOSE_MS, CLOSING, OPEN_MS, OPENING, type Track } from "@/lib/message-menu-motion";
import { LiftedPhoto } from "@/lib/lifted-photo";
import { copyFitFor, menuBottom, menuFitCap, menuMaxHeight, menuPlacement, messageMenuDate, previewFitFor, previewMinRoom, reactionIndexAt } from "@/lib/message-thread";
import { useKeyboardHeight } from "@/lib/toast-context";
import { asOneWord, OVERLINE, overlineMaxScale, smallestCap, wordSafeMaxScale, wordWidth } from "@/lib/text-fit";
import { moveAccessibilityFocus } from "@/lib/accessibility";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { useWindowOpen } from "@/lib/open-windows";
import { WindowBelow, useWindowsAbove } from "@/lib/windows-above";
import { useDayStart } from "@/lib/use-clock";
import { FeedIcon, HeartIcon, PlusIcon, SendIcon } from "@/components/icons";
import { CopyIcon, FlagIcon, ReplyIcon, TrashIcon, UnsendIcon } from "@/components/message-icons";
import { ReactionPicker } from "@/components/reaction-picker";
import { ScreenBlur } from "@/components/screen-blur";
import { themedStyles } from "@/theme/themed-styles";

// Ce qu'on peut faire d'un message (lot « messages, plus de confort ») :
// l'aimer, y répondre, le supprimer, le signaler ou bloquer la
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
// 1er janvier 2027 (le fondateur : « les smileys doivent être au dessus ») :
// toujours les réactions, le message, puis le menu, comme Instagram
// (lib/message-thread.ts, menuPlacement). Sans la place sous le message
// (au-dessus de la zone d'écriture, du clavier ou du bord sûr), il remonte
// avec elles, d'un seul mouvement ; depuis le 15 décembre, le menu s'ouvrait
// alors au-dessus d'elles (croquis 19). Le menu grandit depuis le message
// (« Réduire les animations » : le fondu seul). Il ne se pose toujours pas
// sur la zone d'écriture.
// Charte d'homogénéité (R3, 16 décembre 2026 ; décision du fondateur : « une application homogène, élégante… ») :
// « Supprimer » ne se confirme plus dans le menu (une phrase et deux lignes à la place des actions). Le menu se ferme,
// puis l'écran pose l'alerte au centre, la même que partout (lib/confirm.ts : celle d'iOS sur l'iPhone, la boîte au
// centre de la page sur le site), « Annuler » et « Supprimer » en rouge.
// Retours du fondateur sur le build 11 (point 8, 16 décembre 2026 : « plusieurs réactions, et glisser sur les
// émojis ») : on peut aussi poser le doigt sur la capsule et le GLISSER d'un émoji à l'autre, comme sur Instagram :
// l'émoji survolé grandit un peu (rien ne grandit sous « Réduire les animations » : il se surligne), un petit toucher
// à chaque nouvel émoji (celui de la barre du bas, R17), et lâcher choisit celui qui est sous le doigt ; sortir de la
// rangée puis lâcher ne choisit rien. Toucher un émoji reste le même geste. Le geste ne prend le doigt que s'il bouge
// (un simple toucher reste à l'émoji) ; seulement Animated et PanResponder de React Native, comme la feuille partagée.
// VoiceOver ne glisse pas : chaque émoji reste un bouton (« Réagir : Rire »), et la bulle garde une action par
// réaction (écran de la conversation). Les six réactions n'existent que si le serveur les annonce (migration 0060) :
// sans elle, pas de capsule, « Aimer » seul (ce que montrait le build 11 en production).
// Croquis 59 « Réactions comme Instagram » (validé par le fondateur le 18 décembre 2026 : « Croquis 59 validé ») :
// - en tête du menu, la date du message, en petites capitales grises, qui ne se touche pas (« HIER, 23 h 27 ») ;
// - puis une seule liste, des filets entre les lignes : Répondre, Copier, Transférer, « Voir la publication » (là où
//   elle existait), Supprimer pour les vôtres (l'alerte au centre reste), Signaler en rouge pour les messages reçus.
//   « Bloquer » quitte le menu d'un message : il reste dans le « ••• » de la conversation, avec « Signaler » (règle 1.2
//   d'Apple). « Copier » et « Transférer » : l'écran de la conversation s'en charge (presse-papiers, feuille « Envoyer ») ;
// - l'émoji survolé se pose sur un rond clair, doux, DANS la capsule, et grandit un peu sans monter : plus rien ne
//   dépasse du bord de la capsule (« Réduire les animations » : le rond seul, comme avant) ;
// - la capsule, la bulle soulevée et le menu ne se touchent jamais : 10 points entre eux, la pastille des réactions qui
//   pend sous la bulle comprise (`previewOverhang`), le menu au-dessus comme dessous.
// Retour du fondateur sur le build 15 (28 décembre 2026 : « choisir d'autres smileys comme sur Instagram […] avec le petit
// (+) » ; croquis validé le même jour) : une septième place, le « + », ouvre la grille des autres émojis
// (components/reaction-picker.tsx). Seulement si le serveur les accepte (`reactions.more`, migration 0061) ; sinon la
// capsule garde ses six places et sa largeur d'avant. Glisser jusqu'au « + » puis lâcher l'ouvre aussi.
// Retour du fondateur sur le build 16 (1er janvier 2027 : « on ne voit pas assez bien sur quel émoji on clique quand on
// glisse […] peut être en le mettant plus gros ») : le doigt cachait l'émoji. Celui qu'on touche monte au-dessus du doigt, deux fois
// plus gros, et les autres se font plus petits (le croquis 59 le gardait dans la capsule, à peine grandi). Les émojis sont
// dessinés par-dessus le verre, pas dedans : rien ne peut les couper. Dès que le doigt se pose, pas seulement en glissant.
// « Réduire les animations » : le même gros émoji, d'un coup.
// 1er janvier 2027 (le fondateur, Instagram filmé : « Fais exactement comme Instagram, pas les couleurs et autres mais au niveau des
// animations et du placement ») : mesuré image par image, puis refait dans nos couleurs.
// - Tout l'écran se floute derrière (components/screen-blur.tsx), en-tête et zone d'écriture compris : le menu peut passer dessus. Il
//   n'est donc plus en verre : un verre posé sur un flou ne le dépolit pas.
// - La bulle se resserre sous le doigt, puis gagne le bord de l'écran ; la capsule, la bulle et le menu s'y alignent, 12 points entre eux.
// - Le menu grandit depuis un point, la capsule depuis le doigt, les émojis gonflent un par un (lib/message-menu-motion.ts).
// - Fermer : tout repart en sens inverse, la bulle retrouve sa place, et la fenêtre s'en va ensuite.
// - Les lignes du menu : 56 points de haut, le pictogramme à gauche, sans filet.
// « Réduire les animations » : tout est à sa place d'un coup, en fondu.

/** Libellés lus à l'affichage (la langue peut changer pendant que l'app est ouverte). */
export function actionLabel(action: MessageAction): string {
  const labels: Record<MessageAction, string> = {
    openPost: t.messageActions.viewPost,
    like: t.messageActions.like,
    unlike: t.messageActions.unlike,
    reply: t.messageActions.reply,
    copy: t.messageActions.copy,
    forward: t.messageActions.forward,
    unsend: t.messageActions.unsend,
    delete: t.messageActions.delete,
    report: t.messageActions.report,
  };
  return labels[action];
}

/** En rouge, en bas du menu (croquis 59 : « Signaler » ; « Retirer » ou « Supprimer » pour vos messages). */
const DESTRUCTIVE: readonly MessageAction[] = ["unsend", "delete", "report"];

/** Le message touché, dans la fenêtre (measureInWindow). */
export interface MessageMenuAnchor {
  x: number;
  y: number;
  width: number;
  height: number;
  /** À gauche d'un message reçu, la place de son petit portrait : le menu et la capsule s'alignent sur la bulle. */
  lead?: number;
  /** Recette du lot 8 (point 77) : le texte du message dans la bulle mesurée, sa hauteur et celle d'une de ses lignes
   * (à la taille du texte de la conversation) ; absent : pas de texte, ou pas mesuré (la réduction d'avant). */
  text?: { height: number; line: number };
  /** Où le doigt a appuyé, depuis la gauche de la fenêtre : la capsule s'ouvre de là. Absent (« ••• » du site) : depuis le côté de
   * la bulle. */
  touchX?: number;
  /** La bulle est resserrée sous le doigt : sa copie part de cette taille. */
  squeezed?: boolean;
}

/** Ce que la copie du message suit pendant que le menu s'ouvre et se referme. */
export interface MessageFlight {
  /** Sa taille : resserrée sous le doigt au départ. */
  squeeze: Animated.AnimatedInterpolation<number>;
  /** Le plateau d'un partage paraît en chemin : au départ et au retour, la photo seule, comme dans la conversation. */
  platter: Animated.AnimatedInterpolation<number>;
}

/** Les places, celles d'Instagram (1er janvier 2027) : du bord de l'écran à la capsule, à la bulle et au menu ; entre la capsule, la bulle
 * et le menu, et sous le menu. */
const EDGE = 10;
const ANCHOR_GAP = 12;
/** Largeur du menu, hauteur d'une de ses lignes, celle de la date en tête, et ce qui reste sous la dernière ligne : la hauteur
 * attendue avant la première mesure. */
const MENU_WIDTH = 232;
/** Avec un texte agrandi, il s'élargit d'autant, jusqu'à ce rapport : « Voir la publication » reste sur une ligne. */
const MENU_WIDEST_SCALE = 1.4;
const ITEM_HEIGHT = size.sheetRow;
const DATE_HEIGHT = 32;
const DATE_TOP = 11;
const CARD_END = 4;
const CARD_RADIUS = 24;
/** La hauteur d'une ligne de la date (le surtitre de l'app). */
const SURTITRE_LINE = surtitre.lineHeight ?? 14;
/** Les pictogrammes des lignes du menu (20 points, au milieu d'une place de 24), à gauche du libellé. */
const ICON_ROOM = 24;
const ITEM_SIDE = 20;
const ITEM_GAP = 12;
/** Ce qu'une ligne garde pour son libellé. */
const labelRoomIn = (cardWidth: number) => cardWidth - 2 * ITEM_SIDE - ICON_ROOM - ITEM_GAP;
/** Le curseur de VoiceOver passe sur le premier choix une fois le menu en place. */
const MENU_FOCUS_DELAY_MS = OPEN_MS + 80;
/** L'iPhone n'a pas dit que la fenêtre est à l'écran, ou qu'une animation est finie : on continue sans attendre. */
const SHOWN_FALLBACK_MS = 150;
const CLOSED_FALLBACK_MS = CLOSE_MS + 300;
/** La capsule des réactions : 66 de haut, 52 points par émoji (un peu moins sur un petit iPhone) ; `REACTION_SIZE`, le rond de la vôtre. */
const CAPSULE_HEIGHT = 66;
const REACTION_SIZE = 44;
const REACTION_ROOM = 52;
const CAPSULE_PADDING = 18;
const CAPSULE_PADDING_MIN = 6;
/** Le « + », après les six réactions. */
const MORE = "more";
type CapsuleSpot = MessageReaction | typeof MORE;
const capsuleWidthFor = (spots: number) => spots * REACTION_ROOM + 2 * CAPSULE_PADDING;
/** Glisser sur les émojis : le doigt doit bouger de 4 points avant que la capsule le prenne (en deçà, un toucher). */
const SLIDE_START = 4;
/** L'élan d'un émoji pendant qu'un autre est touché : un peu sous sa place. */
const ASIDE = -1;
/** Le doigt peut déborder d'une hauteur de capsule au-dessus ou au-dessous sans quitter la rangée. */
const SLIDE_SLOP = CAPSULE_HEIGHT;
/** L'émoji sous le doigt (essai du build 16) : deux fois plus gros, juste au-dessus du bord de la capsule ; les autres se font un
 * peu plus petits. Chacun est dessiné en grand, puis réduit à sa place : net aux deux tailles. */
const GLYPH = 26;
const GLYPH_TOUCHED = 54;
const GLYPH_BOX = 66;
const GLYPH_ASIDE = 0.86;
/** Entre le gros émoji et le bord haut de la capsule. */
const GLYPH_CLEAR = 4;
/** Le rond clair qui reste à sa place, dans la capsule. */
const HOVER_SIZE = 40;
/** Le rond du « + », et sa taille sous le doigt. */
const MORE_SIZE = 34;
const MORE_TOUCHED = 52;
/** Un émoji gonfle depuis sa base, pas depuis son milieu. Une liste, jamais un texte : React Native y lit mal les nombres à virgule
 * (« 48.6px » devient 6 ; processTransformOrigin, 0.86). */
const GLYPH_FOOT: (string | number)[] = ["50%", GLYPH_BOX / 2 + 0.6 * GLYPH, 0];
/** Pendant l'ouverture, React Native croit encore le menu tout petit : un doigt qui tremble sortait de la ligne touchée, et le choix
 * était perdu. */
const ANYWHERE = { top: 2000, bottom: 2000, left: 2000, right: 2000 };

/** Le pilote natif : tout le mouvement se joue sur le fil de l'affichage. Le site n'en a pas. */
const useNativeDriver = Platform.OS !== "web";

/** Les deux aiguilles du menu (lib/message-menu-motion.ts), et tout ce qui se lit dessus. */
function createMotion() {
  const open = new Animated.Value(0);
  const close = new Animated.Value(0);
  /** « Réduire les animations » : rien ne bouge, tout paraît et s'efface en fondu. */
  const calm = new Animated.Value(1);
  const opening = (track: Track) => open.interpolate(track);
  const closing = (track: Track) => close.interpolate(track);
  const both = (first: Track, last: Track) => Animated.multiply(opening(first), closing(last));
  return {
    open,
    close,
    calm,
    /** 0 : la bulle à sa place dans la conversation ; 1 : au-dessus du menu. */
    travel: both(OPENING.travel, CLOSING.stay),
    /** La bulle retrouve sa taille en partant, et la garde en revenant. */
    regain: opening(OPENING.travel),
    menuScale: both(OPENING.menuScale, CLOSING.stay),
    menuOpacity: both(OPENING.menuOpacity, CLOSING.menuOpacity),
    capsuleScale: both(OPENING.capsuleScale, CLOSING.capsule),
    capsuleOpacity: both(OPENING.capsuleOpacity, CLOSING.capsuleOpacity),
    glyphOpacity: closing(CLOSING.glyphOpacity),
    glyphs: OPENING.glyphs.map(opening),
  };
}

function ActionIcon({ action }: { action: MessageAction }) {
  if (action === "like" || action === "unlike") return <HeartIcon size={20} tint={color.encre} filled={action === "unlike"} />;
  if (action === "reply") return <ReplyIcon />;
  if (action === "copy") return <CopyIcon />;
  // L'avion de papier d'« Envoyer » (envoyer à un ami) : « Transférer » prend le même chemin.
  if (action === "forward") return <SendIcon size={20} tint={color.encre} />;
  if (action === "openPost") return <FeedIcon size={20} />;
  if (action === "unsend") return <UnsendIcon />;
  if (action === "delete") return <TrashIcon />;
  return <FlagIcon />;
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
  previewLoads = false,
  reactions = null,
  onReact,
  onCovered,
  onLanded,
  date = null,
  previewOverhang = 0,
}: {
  visible: boolean;
  actions: readonly MessageAction[];
  onClose: () => void;
  /** La fenêtre du menu est partie : une autre peut alors s'ouvrir. */
  onDismissed?: () => void;
  /** L'action choisie, une fois le menu fermé (« Supprimer » : l'écran pose alors l'alerte au centre). */
  onAction: (action: MessageAction) => void;
  /** Le message touché ; absent (action de VoiceOver) : le menu au milieu de l'écran, sans message soulevé. */
  anchor?: MessageMenuAnchor | null;
  /** Le menu se range du côté de l'auteur du message (à droite pour les vôtres). */
  mine?: boolean;
  /** La copie du message, posée au-dessus du flou. Point 77 : elle reçoit le nombre de lignes de son texte à montrer (null : tout
   * le texte). */
  preview?: ((lines: number | null, flight: MessageFlight) => ReactNode) | null;
  /** La copie porte une photo : rien ne part avant qu'elle soit là (un court instant, puis on part quand même). */
  previewLoads?: boolean;
  /** Lot réactions : la capsule des six réactions, avec la vôtre (`mine`, null : aucune) ; null : pas de capsule
   * (serveur sans la migration 0060, conversation pas ouverte, message supprimé). `more` : le « + » et sa grille
   * (migration 0061). */
  reactions?: { mine: MessageReaction | null; more?: boolean } | null;
  /** La réaction touchée (la vôtre une seconde fois : la retirer, décidé par l'écran). */
  onReact?: (kind: MessageReaction) => void;
  /** La copie du message est à l'écran, exactement sur lui : l'écran efface l'original, puis elle part. Jamais appelée sans copie. */
  onCovered?: () => void;
  /** Le menu est refermé, la copie revenue sur le message : l'original reparaît. */
  onLanded?: () => void;
  /** Croquis 59 : la date du message (ISO), écrite en tête du menu ; null : pas de ligne. */
  date?: string | null;
  /** Croquis 59 : ce qui pend sous le message soulevé (la pastille de ses réactions) ; le menu posé dessous la laisse
   * libre. */
  previewOverhang?: number;
}) {
  const insets = useSafeAreaInsets();
  const { width: screenWidth, height: screenHeight, fontScale } = useWindowDimensions();
  const keyboardHeight = useKeyboardHeight();
  const reduceMotion = useReduceMotion();
  // La hauteur mesurée du menu, avec ce qu'il montrait : celle d'un autre menu (message précédent) ne sert pas, le
  // premier dessin prend la hauteur attendue.
  const [measured, setMeasured] = useState<{ content: string; height: number } | null>(null);
  const [motion, setMotion] = useState(createMotion);
  // La fenêtre reste ouverte le temps que tout reparte (`leaving`) : elle ne s'en va qu'une fois la bulle revenue à sa place.
  const [shown, setShown] = useState(visible);
  const [leaving, setLeaving] = useState(false);
  // Le flou ne vient qu'une fois la fenêtre à l'écran, avec le reste.
  const [blurred, setBlurred] = useState(false);
  const [settled, setSettled] = useState(false);
  if (shown !== visible) {
    setShown(visible);
    setLeaving(!visible);
    setSettled(false);
    // Une horloge neuve par ouverture : la copie se dessine d'emblée à sa taille de départ, jamais d'abord en grand.
    if (visible) setMotion(createMotion);
  }

  // VoiceOver commence par la première réaction (ou la première action), comme les menus d'iOS, et non par « Annuler »,
  // le fond plein écran posé avant eux (il reste là, et le geste d'échappement aussi ; analyse VoiceOver du
  // 16 décembre 2026). Le délai laisse le fondu de la fenêtre se poser.
  const firstChoice = useRef<View>(null);
  useEffect(() => {
    if (!visible) return;
    return moveAccessibilityFocus(firstChoice, MENU_FOCUS_DELAY_MS);
  }, [visible]);

  // La grille du « + » demandée, tout geste sur le menu est ignoré jusqu'à ce qu'elle soit repartie, et le menu ne se ferme
  // qu'après elle (lib/windows-above.ts : l'app se bloquait, « + » touché puis l'écran balayé aussitôt).
  const { hold, held, above } = useWindowsAbove();
  useWindowOpen(visible || leaving || held);
  // `askedMore` : retenu dès le toucher, avant même que la grille soit dessinée.
  const askedMore = useRef(false);
  const busyAbove = () => askedMore.current || above();
  // (`visible` : un second toucher pendant que le menu se referme ne fait rien)
  function dismiss() {
    if (visible && !busyAbove()) onClose();
  }

  // Ce qui est choisi se fait quand la bulle est revenue à sa place : la pastille d'une réaction ou la barre « Réponse à … » poussent
  // la conversation, la bulle arriverait à côté. « Copier », tout de suite (un navigateur ne copie que pendant le toucher).
  const chosen = useRef<(() => void) | null>(null);
  function choose(action: MessageAction) {
    if (!visible || busyAbove()) return;
    if (action !== "copy") chosen.current = () => onAction(action);
    onClose();
    if (action === "copy") onAction(action);
  }
  function react(kind: MessageReaction) {
    if (!visible) return;
    chosen.current = () => onReact?.(kind);
    onClose();
  }

  // Les places de la capsule : les six réactions (ou la vôtre, choisie avec le « + »), puis le « + ».
  const shownReactions = capsuleReactions(reactions?.mine ?? null);
  const more = reactions?.more === true;
  // La grille du « + », par-dessus le menu ; un menu qui s'ouvre ne la garde jamais ouverte.
  const [picking, setPicking] = useState(false);
  useEffect(() => {
    askedMore.current = false;
    setPicking(false);
  }, [visible]);
  function closePicker() {
    askedMore.current = false;
    setPicking(false);
  }
  /** Une place choisie (touchée, ou lâchée après un glissé) : la réaction, ou la grille. */
  function pickSpot(spot: CapsuleSpot) {
    if (busyAbove()) return;
    if (spot === MORE) {
      askedMore.current = true;
      setPicking(true);
    } else react(spot);
  }

  // L'émoji sous le doigt, qui se pose ou qui glisse (null : aucun), et le petit élan de chacun : 1, touché ; 0, à sa place ;
  // un peu moins de 0, un autre est touché.
  const [hovered, setHovered] = useState<CapsuleSpot | null>(null);
  const hoveredRef = useRef<CapsuleSpot | null>(null);
  const sliding = useRef(false);
  const lifts = useRef([...MESSAGE_REACTION_KINDS, MORE].map(() => new Animated.Value(0))).current;
  const hoveredAt = hovered === null ? -1 : hovered === MORE ? shownReactions.length : shownReactions.indexOf(hovered);
  // Un menu qui s'ouvre (ou se ferme) ne garde rien d'un glissé précédent.
  useEffect(() => {
    hoveredRef.current = null;
    sliding.current = false;
    setHovered(null);
  }, [visible]);
  useEffect(() => {
    lifts.forEach((lift, index) => {
      const toValue = hoveredAt === index ? 1 : hoveredAt === -1 ? 0 : ASIDE;
      if (reduceMotion) lift.setValue(toValue);
      // Sur le site, sans animation native, react-native-web la fait tourner en JavaScript (comme le menu qui grandit).
      else Animated.spring(lift, { toValue, useNativeDriver, ...spring.pop }).start();
    });
  }, [hoveredAt, reduceMotion, lifts]);

  // Croquis 59 : la date en tête du menu (« Hier », « 23 h 27 »), lue à l'affichage (la langue peut changer). Point 74
  // des retours du build 12 : le jour en cours vient de l'horloge commune (lib/use-clock.ts) ; le menu, gardé monté par
  // l'écran et compilé, redisait sinon « Aujourd'hui » passé minuit pour le même message.
  const dayStart = useDayStart();
  const when = date ? messageMenuDate(date, getActiveLocale(), new Date(dayStart)) : null;
  const cardWidth = Math.min(MENU_WIDTH + (Math.min(Math.max(fontScale || 1, 1), MENU_WIDEST_SCALE) - 1) * labelRoomIn(MENU_WIDTH), screenWidth - 2 * EDGE);
  // Recette à la plus grande taille du texte (point 69 : « Répondre », « Transférer », « Supprimer » sortaient de la carte,
  // « AUJOURD'HUI » coupé). La carte ne s'élargit qu'un peu : ses libellés (tous à la même taille) et la date ne
  // grandissent que tant que chacun de leurs mots y tient, à côté du pictogramme (lib/text-fit.ts ; aucun effet à la
  // taille normale).
  const labelRoom = labelRoomIn(cardWidth);
  const labelCap = smallestCap(...actions.map((action) => wordSafeMaxScale(actionLabel(action), font.body, labelRoom)));
  const dateCap = when ? overlineMaxScale(`${when.day}, ${when.time}`, cardWidth - 2 * ITEM_SIDE) : undefined;
  const spotCount = shownReactions.length + (more ? 1 : 0);
  const capsuleWidth = Math.min(capsuleWidthFor(spotCount), screenWidth - 2 * EDGE);
  // Sur le plus petit iPhone, ses bords se resserrent avant que les places ne passent sous 44 points.
  const capsulePadding = Math.min(CAPSULE_PADDING, Math.max(CAPSULE_PADDING_MIN, (capsuleWidth - spotCount * REACTION_SIZE) / 2));
  // Le bas utilisable : au-dessus du bord sûr, ou du clavier s'il est ouvert. La zone d'écriture est floutée : le menu passe dessus.
  const bottom = menuBottom({ windowHeight: screenHeight, insetBottom: insets.bottom, keyboardHeight, margin: ANCHOR_GAP });
  // Le haut utilisable : sous la zone de l'heure, avec la place de la capsule des réactions, collée au haut du message.
  const usableTop = insets.top + space.sm;
  const capsuleRoom = reactions ? CAPSULE_HEIGHT + ANCHOR_GAP : 0;
  // Recette du lot 9 (iPhone SE, très grand texte : plus de copie du message, ou « Je te l'env… ») : le texte du menu vise
  // une hauteur qui laisse au message ses deux premières lignes. Lot 11 : il ne fait que la viser, aucune action n'est
  // cachée pour faire de la place ; la liste ne défile que si le menu dépasse la zone entière (lib/message-thread.ts).
  const previewMin = anchor?.text ? previewMinRoom({ anchorHeight: anchor.height, textHeight: anchor.text.height, line: anchor.text.line }) : 0;
  const menuTarget = menuMaxHeight({ top: usableTop, bottom, capsuleRoom, gap: ANCHOR_GAP, previewMin });
  const menuMax = menuMaxHeight({ top: usableTop, bottom, capsuleRoom, gap: ANCHOR_GAP, previewMin: 0 });
  // Lot 10 : avant de défiler, le texte du menu grandit moins (jamais sous 1,4), pour que toutes ses actions restent en
  // vue : sa hauteur estimée (large) à une taille du texte, ses libellés et sa date passant à la ligne s'il le faut.
  const menuHeightAt = (scale: number) => {
    const label = Math.min(scale, labelCap);
    const items = actions.reduce((sum, action) => sum + Math.max(ITEM_HEIGHT, 2 * space.sm + lineHeight.body * label * (wordWidth(asOneWord(actionLabel(action)), font.body, label) <= labelRoom ? 1 : 2)), CARD_END);
    if (!when) return items + CARD_END;
    const date = Math.min(scale, dateCap ?? scale);
    const dateLines = wordWidth(asOneWord(`${when.day}, ${when.time}`), OVERLINE.size, date, "system", OVERLINE.shape) <= cardWidth - 2 * ITEM_SIDE ? 1 : 2;
    return items + Math.max(DATE_HEIGHT, DATE_HEIGHT - SURTITRE_LINE + dateLines * SURTITRE_LINE * date);
  };
  const fitCap = menuFitCap(menuHeightAt, fontScale, menuTarget);
  // Lot 11 (« Répondr », « Copiei », « Transfére » tranchés sur l'iPhone SE) : la taille est écrite dans le texte, jamais
  // donnée en plafond. React Native garde la largeur mesurée d'un texte sans regarder son plafond (maxFontSizeMultiplier
  // absent de la clé de TextMeasureCache.h, 0.86) : ici, le plafond change d'un message à l'autre, et « Répondre »
  // reprenait la largeur du menu d'avant, plus étroite. Même taille à l'écran.
  const deviceScale = fontScale || 1;
  const labelScale = Math.min(deviceScale, labelCap, fitCap ?? deviceScale);
  const dateScale = Math.min(deviceScale, dateCap ?? deviceScale, fitCap ?? deviceScale);
  const labelSize = { fontSize: font.body * labelScale, lineHeight: lineHeight.body * labelScale };
  const dateSize = { fontSize: OVERLINE.size * dateScale, lineHeight: SURTITRE_LINE * dateScale };
  // Ce que le menu montre, et à quelle taille : la hauteur mesurée ne sert qu'au même menu.
  const content = [when ? `${when.day}, ${when.time}` : "", ...actions, labelScale, dateScale].join(" ");
  // Avant la première mesure : la hauteur attendue (texte agrandi compris) ; ensuite, la vraie.
  const expected = deviceScale > 1 ? menuHeightAt(Math.min(deviceScale, fitCap ?? deviceScale)) : (when ? DATE_HEIGHT : CARD_END) + actions.length * ITEM_HEIGHT + CARD_END;
  const height = Math.min(measured?.content === content ? measured.height : expected, menuMax);
  // Les réactions, le message, le menu : toujours dans cet ordre ; le message reste à sa hauteur s'il le peut, sinon il remonte.
  const placeFor = (target: MessageMenuAnchor, targetHeight: number) =>
    menuPlacement({
      anchorTop: target.y,
      anchorHeight: targetHeight,
      menuHeight: height,
      top: usableTop,
      bottom,
      gap: ANCHOR_GAP,
      capsuleHeight: reactions ? CAPSULE_HEIGHT : 0,
      overhang: previewOverhang,
    });
  const fullPlace = anchor ? placeFor(anchor, anchor.height) : null;
  // La copie du message dans sa place (lib/message-thread.ts, copyFitFor). Lot 11 : entière, réduite tout entière tant que
  // son texte reste lisible (1,4 fois la taille normale au moins), comme iOS ; un message trop long : son début, terminé
  // par « … », sur deux lignes au moins. La place est recalculée pour la copie : l'écart entre la capsule, la bulle et
  // le menu reste. Un message qui tient : rien ne change.
  const copy =
    anchor?.text && fullPlace
      ? copyFitFor({ anchorHeight: anchor.height, room: fullPlace.previewHeight, textHeight: anchor.text.height, line: anchor.text.line, textScale: anchor.text.line / lineHeight.body })
      : null;
  // Pas même une ligne lisible (clavier ouvert sur un petit écran) : pas de copie ; le menu et la capsule restent.
  const noRoom = Boolean(anchor?.text && fullPlace && copy === null);
  const liftedHeight = copy ? copy.height : (anchor?.height ?? 0);
  const place = anchor && copy && copy.height < anchor.height ? placeFor(anchor, copy.height) : fullPlace;
  // Une carte seule (sans texte) plus haute que sa place : réduite pour y tenir en entier (previewFitFor).
  const fitted = copy && copy.scale < 1 ? { scale: copy.scale, origin: mine ? "top right" : "top left" } : anchor && place ? previewFitFor(liftedHeight, place.previewHeight, mine) : null;
  // Reçu, avec la place du petit portrait : réduit depuis le bord de la bulle, pas depuis le portrait ; il reste aligné sur le menu.
  const previewFit = fitted && !mine && anchor?.lead ? { scale: fitted.scale, origin: [anchor.lead, 0, 0] } : fitted;
  // Le bord où s'alignent la capsule, la bulle et le menu, du côté de son auteur : à 10 points de l'écran (sur un grand écran, celui du
  // site, à la même distance du bord de la conversation).
  const beyond = space.page - EDGE;
  const edge = anchor ? Math.max(EDGE, (mine ? screenWidth - anchor.x - anchor.width : anchor.x) - beyond) : 0;
  // Ce que la bulle parcourt, de sa place dans la conversation à celle au-dessus du menu.
  const slideX = anchor ? (mine ? screenWidth - edge - anchor.x - anchor.width : edge - anchor.x - (anchor.lead ?? 0)) : 0;
  const climb = anchor && place ? anchor.y - place.previewTop : 0;
  // Le menu, accroché sous elle, fait le même chemin.
  const travelled = [{ translateX: motion.travel.interpolate({ inputRange: [0, 1], outputRange: [-slideX, 0] }) }, { translateY: motion.travel.interpolate({ inputRange: [0, 1], outputRange: [climb, 0] }) }];
  const flight: MessageFlight = {
    squeeze: motion.regain.interpolate({ inputRange: [0, 1], outputRange: [anchor?.squeezed ? messageMenu.press.scale : 1, 1] }),
    platter: motion.travel.interpolate({ inputRange: [0, 0.6], outputRange: [0, 1], extrapolate: "clamp" }),
  };
  const lifted = preview?.(copy ? copy.lines : null, flight) ?? null;
  // Un message raccourci pour tenir part entier, et le redevient en revenant : les deux copies se fondent l'une dans l'autre en chemin.
  const whole = copy && copy.lines !== null ? (preview?.(null, flight) ?? null) : null;
  const shortened = whole ? { opacity: motion.travel.interpolate({ inputRange: [0, 0.5], outputRange: [0, 1], extrapolate: "clamp" }) } : null;
  const covers = Boolean(lifted && anchor && place) && !noRoom;
  const side = anchor ? (mine ? { right: edge } : { left: edge }) : { left: (screenWidth - cardWidth) / 2 };
  // Sans message soulevé (sa place n'a pas pu être mesurée) : au milieu de l'écran, sans descendre sous le clavier.
  const top = place ? place.menuTop : Math.max(usableTop + capsuleRoom, Math.min((screenHeight - height) / 2, bottom - height));
  // La capsule : juste au-dessus du message soulevé (sans message, au-dessus du menu), dans l'écran.
  const capsuleTop = (place ? place.previewTop : top) - ANCHOR_GAP - CAPSULE_HEIGHT;
  const capsuleEdge = Math.min(edge, screenWidth - capsuleWidth - EDGE);
  const capsuleLeft = anchor ? (mine ? screenWidth - capsuleEdge - capsuleWidth : capsuleEdge) : (screenWidth - capsuleWidth) / 2;
  // Elle s'ouvre depuis le doigt (sinon, du côté de la bulle), sur son bord du bas.
  const fingerX = anchor?.touchX ?? (anchor ? (mine ? capsuleLeft + capsuleWidth - CAPSULE_HEIGHT : capsuleLeft + CAPSULE_HEIGHT) : screenWidth / 2);
  const capsuleOrigin = [Math.min(capsuleWidth - CAPSULE_HEIGHT / 2, Math.max(CAPSULE_HEIGHT / 2, fingerX - capsuleLeft)), "100%", 0];

  // ---- L'ouverture et la fermeture ----

  // Ce qu'il faut savoir au moment où elles commencent ou finissent.
  const latest = useRef({ visible, covers, previewLoads, reduceMotion, onCovered, onLanded });
  useLayoutEffect(() => {
    latest.current = { visible, covers, previewLoads, reduceMotion, onCovered, onLanded };
  });
  const started = useRef(false);
  const ready = useRef({ window: false, photo: false });
  /** La fenêtre est à l'écran, la copie posée exactement sur le message (sa photo comprise) : l'original s'efface, puis tout part à
   * l'image suivante. `anyway` : on a assez attendu. */
  function start(anyway = false) {
    const now = latest.current;
    if (started.current || !now.visible) return;
    if (!anyway && !(ready.current.window && (ready.current.photo || !now.previewLoads || !now.covers))) return;
    started.current = true;
    const cover = () => {
      if (latest.current.covers) latest.current.onCovered?.();
    };
    if (!now.reduceMotion) cover();
    setBlurred(true);
    requestAnimationFrame(() => {
      if (!latest.current.visible) return;
      const opening = now.reduceMotion
        ? Animated.timing(motion.calm, { toValue: 1, duration: duration.quick, easing: easing.standard, useNativeDriver })
        : Animated.timing(motion.open, { toValue: OPEN_MS, duration: OPEN_MS, easing: (value) => value, useNativeDriver });
      opening.start(({ finished }) => {
        // « Réduire les animations » : l'original ne s'efface qu'une fois sa copie là ; rien ne clignote.
        if (now.reduceMotion && finished && latest.current.visible) cover();
      });
    });
  }
  // (bien après l'ouverture : un toucher commencé pendant qu'elle finit compte encore)
  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(() => setSettled(true), OPEN_MS + 2 * SHOWN_FALLBACK_MS + 300);
    return () => clearTimeout(timer);
  }, [visible]);
  function onShown() {
    ready.current.window = true;
    start();
  }
  function onPhoto() {
    ready.current.photo = true;
    start();
  }
  useLayoutEffect(() => {
    if (!visible) return;
    started.current = false;
    ready.current = { window: false, photo: false };
    motion.close.setValue(0);
    motion.open.setValue(latest.current.reduceMotion ? OPEN_MS : 0);
    motion.calm.setValue(latest.current.reduceMotion ? 0 : 1);
    const fallback = setTimeout(() => start(true), SHOWN_FALLBACK_MS);
    return () => clearTimeout(fallback);
    // Une fois par ouverture : tout ce qui change est lu dans `latest`.
  }, [visible, motion]);
  useEffect(() => {
    if (!leaving) return;
    setBlurred(false);
    if (latest.current.reduceMotion) latest.current.onLanded?.();
    let landed = false;
    const land = () => {
      if (landed) return;
      landed = true;
      setLeaving(false);
      latest.current.onLanded?.();
      const run = chosen.current;
      chosen.current = null;
      run?.();
    };
    const back = latest.current.reduceMotion
      ? Animated.timing(motion.calm, { toValue: 0, duration: duration.quick, easing: easing.standard, useNativeDriver })
      : Animated.timing(motion.close, { toValue: CLOSE_MS, duration: CLOSE_MS, easing: (value) => value, useNativeDriver });
    back.start(({ finished }) => {
      if (finished) land();
    });
    // Une fenêtre restée ouverte, vide, prendrait tous les touchers de l'app.
    const fallback = setTimeout(land, CLOSED_FALLBACK_MS);
    return () => {
      clearTimeout(fallback);
      land();
    };
  }, [leaving, motion]);
  // Le gros émoji se pose au-dessus de la capsule ; un message tout en haut de l'écran : sous la zone de l'heure, jamais derrière
  // l'encoche.
  const glyphRise = Math.max(0, Math.min(CAPSULE_HEIGHT / 2 + GLYPH_CLEAR + GLYPH_TOUCHED / 2, capsuleTop + CAPSULE_HEIGHT / 2 - insets.top - GLYPH_TOUCHED / 2));
  /** Un émoji (ou le « + ») : à sa place, touché, ou un peu plus petit quand un autre l'est. */
  const glyphMotion = (index: number, rest: number) => {
    const lift = lifts[index]!;
    return { transform: [{ translateY: lift.interpolate({ inputRange: [ASIDE, 0, 1], outputRange: [0, 0, -glyphRise] }) }, { scale: lift.interpolate({ inputRange: [ASIDE, 0, 1], outputRange: [rest * GLYPH_ASIDE, rest, 1] }) }] };
  };

  // Le geste est créé une fois ; il lit ici la place de la capsule et le choix à jour.
  const slideLatest = useRef({ capsuleLeft, capsuleTop, capsuleWidth, capsulePadding, shownReactions, more, pickSpot, settled });
  useLayoutEffect(() => {
    slideLatest.current = { capsuleLeft, capsuleTop, capsuleWidth, capsulePadding, shownReactions, more, pickSpot, settled };
  });
  const slide = useMemo(() => {
    /** L'émoji sous le doigt : il monte, un petit toucher quand il change. */
    const show = (kind: CapsuleSpot | null) => {
      if (kind === hoveredRef.current) return;
      hoveredRef.current = kind;
      setHovered(kind);
      // Le site n'a pas de toucher : la promesse refusée est ignorée (rien de propre au site dans ce menu).
      if (kind) Haptics.selectionAsync().catch(() => {});
    };
    const spotAt = (x: number, y: number): CapsuleSpot | null => {
      const { capsuleLeft: left, capsuleTop: top, capsuleWidth: width, capsulePadding: padding, shownReactions: shown, more: plus } = slideLatest.current;
      const spots: readonly CapsuleSpot[] = plus ? [...shown, MORE] : shown;
      const index = reactionIndexAt({ x, y }, { left, top, width, height: CAPSULE_HEIGHT, padding, count: spots.length, slop: SLIDE_SLOP });
      return index === null ? null : (spots[index] ?? null);
    };
    const follow = (x: number, y: number) => show(spotAt(x, y));
    /** La capsule grandit encore (essai dans le simulateur, 1er janvier 2027) : un toucher vise l'émoji là où il va se poser ; son
     * voisin, pas encore à sa place, le prenait. VoiceOver n'a pas de doigt : le bouton qu'il touche. */
    const aimed = (spot: CapsuleSpot, event: GestureResponderEvent): CapsuleSpot => {
      if (slideLatest.current.settled) return spot;
      const { pageX, pageY } = event.nativeEvent;
      return spotAt(pageX, pageY) ?? spot;
    };
    const stop = () => {
      sliding.current = false;
      show(null);
    };
    /** Le doigt qui se pose sur un émoji le montre déjà ; relevé sans glisser, il redescend (un glissé garde la main). */
    const press = (spot: CapsuleSpot) => ({
      onPress: (event: GestureResponderEvent) => slideLatest.current.pickSpot(aimed(spot, event)),
      onPressIn: (event: GestureResponderEvent) => show(aimed(spot, event)),
      onPressOut: () => {
        if (!sliding.current) show(null);
      },
    });
    const responder = PanResponder.create({
      // Un toucher reste à l'émoji (son bouton) ; le doigt qui bouge sur la capsule est pris par le geste.
      onMoveShouldSetPanResponderCapture: (_event, gesture) => Math.abs(gesture.dx) > SLIDE_START || Math.abs(gesture.dy) > SLIDE_START,
      onPanResponderGrant: (event) => {
        sliding.current = true;
        follow(event.nativeEvent.pageX, event.nativeEvent.pageY);
      },
      onPanResponderMove: (event) => follow(event.nativeEvent.pageX, event.nativeEvent.pageY),
      // Lâché sur un émoji : il est choisi (le menu se ferme) ; hors de la rangée : rien.
      onPanResponderRelease: () => {
        const kind = hoveredRef.current;
        stop();
        if (kind) slideLatest.current.pickSpot(kind);
      },
      onPanResponderTerminationRequest: () => false,
      onPanResponderTerminate: stop,
    });
    return { press, panHandlers: responder.panHandlers };
  }, []);

  return (
    <Modal visible={visible || leaving || held} animationType="none" transparent onShow={onShown} onRequestClose={dismiss} onDismiss={onDismissed}>
      <WindowBelow.Provider value={hold}>
        <View style={styles.root} accessibilityViewIsModal onAccessibilityEscape={dismiss}>
          <ScreenBlur shown={blurred} />
          <Pressable style={StyleSheet.absoluteFill} onPress={dismiss} accessibilityRole="button" accessibilityLabel={t.moderation.cancel} />
          <Animated.View pointerEvents={leaving ? "none" : "box-none"} style={[StyleSheet.absoluteFill, { opacity: motion.calm }]}>
            {covers && anchor && place ? (
              <Animated.View
                pointerEvents="none"
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                style={[styles.preview, { left: anchor.x + slideX, width: anchor.width, top: place.previewTop, transform: travelled }]}
                testID="message-souleve"
              >
                {/* Recette du lot 6 (très grand texte) : un message plus haut que sa place n'est plus tranché au milieu
                    d'une ligne ; il est réduit pour y tenir en entier, tenu par son coin haut, du côté de son auteur
                    (comme le menu d'un message d'iOS), pendant qu'il gagne sa place. Lot 12 : jamais de hauteur donnée à cette
                    case. iOS la passait jusqu'au texte AVANT la réduction : il n'y gardait que les lignes qui y tenaient à
                    pleine taille, la dernière tranchée au bord (« l'envoie ce sc », « soir ! » perdu). */}
                {previewFit ? (
                  <Animated.View style={[{ width: anchor.width, transformOrigin: previewFit.origin, transform: [{ scale: motion.travel.interpolate({ inputRange: [0, 1], outputRange: [1, previewFit.scale] }) }] }, shortened]}>
                    <LiftedPhoto.Provider value={onPhoto}>{lifted}</LiftedPhoto.Provider>
                  </Animated.View>
                ) : (
                  <Animated.View style={shortened}>
                    <LiftedPhoto.Provider value={onPhoto}>{lifted}</LiftedPhoto.Provider>
                  </Animated.View>
                )}
                {whole ? (
                  <Animated.View style={[styles.whole, { width: anchor.width, opacity: motion.travel.interpolate({ inputRange: [0, 0.5], outputRange: [1, 0], extrapolate: "clamp" }) }]}>{whole}</Animated.View>
                ) : null}
              </Animated.View>
            ) : null}
            {/* Les réactions (croquis 12) : leur capsule, au-dessus du message soulevé.
                Lues avant le menu par VoiceOver ; la vôtre est « sélectionnée »
                et son bouton dit qu'il la retire. */}
            {reactions ? (
              <Animated.View
                style={[styles.capsule, styles.capsuleSolid, { left: capsuleLeft, top: capsuleTop, width: capsuleWidth, paddingHorizontal: capsulePadding, opacity: motion.capsuleOpacity, transformOrigin: capsuleOrigin, transform: [{ scale: motion.capsuleScale }] }]}
                testID="reactions-message"
              >
                {/* Glisser sur les émojis (retours du build 11, point 8) : la rangée prend le doigt qui bouge. Elle ne porte que ce
                    qui se touche et les ronds ; les émojis sont dessinés juste après, par-dessus. */}
                <View style={styles.reactionTrack} {...slide.panHandlers} testID="reactions-glisser">
                  {shownReactions.map((kind, index) => {
                    const chosen = reactions.mine === kind;
                    const lift = lifts[index]!;
                    return (
                      <Pressable
                        key={kind}
                        ref={index === 0 ? firstChoice : undefined}
                        style={styles.reaction}
                        {...slide.press(kind)}
                        pressRetentionOffset={settled ? undefined : ANYWHERE}
                        accessibilityRole="button"
                        accessibilityLabel={reactionActionLabel(kind, reactions.mine)}
                        accessibilityState={{ selected: chosen }}
                        testID={`reaction-${kind}`}
                      >
                        {chosen ? <View pointerEvents="none" style={styles.reactionChosen} /> : null}
                        {/* Croquis 59 : un rond clair, doux, à la place de l'émoji touché. */}
                        <Animated.View
                          pointerEvents="none"
                          style={[styles.reactionHover, { opacity: lift.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolate: "clamp" }) }]}
                        />
                      </Pressable>
                    );
                  })}
                  {/* Le petit « + » : les autres émojis, dans une feuille par-dessus le menu. */}
                  {more ? (
                    <Pressable {...slide.press(MORE)} pressRetentionOffset={settled ? undefined : ANYWHERE} style={styles.reaction} accessibilityRole="button" accessibilityLabel={t.messageActions.moreReactions} testID="reaction-plus" />
                  ) : null}
                </View>
              </Animated.View>
            ) : null}
            <Animated.View
              style={[styles.card, side, { top, width: cardWidth, opacity: motion.menuOpacity, transformOrigin: messageMenu.menu.origin, transform: [...travelled, { scale: motion.menuScale }] }]}
              onLayout={(event) => setMeasured({ content, height: event.nativeEvent.layout.height })}
              testID="actions-message"
            >
              {/* Recette du lot 9 : la liste défile quand le menu est plus haut que sa place (iPhone SE, très grand texte) ;
                  sinon elle ne bouge pas (aucun rebond quand elle tient) : rien ne change. La hauteur mesurée du menu est
                  alors celle de sa place. */}
              <ScrollView
                style={{ maxHeight: menuMax }}
                contentContainerStyle={{ paddingTop: when ? 0 : CARD_END, paddingBottom: CARD_END }}
                alwaysBounceVertical={false}
                showsVerticalScrollIndicator={false}
                showsHorizontalScrollIndicator={false}
              >
                {/* Croquis 59 : la date du message, en tête, qui ne se touche pas. Le jour en capitales, l'heure telle
                    quelle (« 23 h 27 ») ; VoiceOver lit le texte d'origine. */}
                {when ? (
                  <Text style={[styles.date, dateSize]} testID="date-message" allowFontScaling={false}>
                    {when.day}
                    <Text style={styles.dateTime} allowFontScaling={false}>{`, ${when.time}`}</Text>
                  </Text>
                ) : null}
                {actions.map((action, index) => (
                  <Pressable
                    key={action}
                    ref={!reactions && index === 0 ? firstChoice : undefined}
                    style={({ pressed }) => [styles.item, pressed ? styles.itemPressed : null]}
                    onPress={() => choose(action)}
                    pressRetentionOffset={settled ? undefined : ANYWHERE}
                    accessibilityRole="button"
                    accessibilityLabel={actionLabel(action)}
                    testID={`action-message-${action}`}
                  >
                    <View style={styles.itemIcon}>
                      <ActionIcon action={action} />
                    </View>
                    <Text style={[styles.itemLabel, labelSize, DESTRUCTIVE.includes(action) ? styles.itemLabelDestructive : null]} allowFontScaling={false}>
                      {actionLabel(action)}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>
            </Animated.View>
            {/* Les émojis, à leurs places de la capsule : des dessins (VoiceOver lit les boutons), dont la taille ne suit pas le texte
                agrandi. En dernier : celui qu'on touche passe devant tout le reste. */}
            {reactions ? (
              <Animated.View
                pointerEvents="none"
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                style={[styles.capsule, { left: capsuleLeft, top: capsuleTop, width: capsuleWidth, paddingHorizontal: capsulePadding, opacity: motion.glyphOpacity, transformOrigin: capsuleOrigin, transform: [{ scale: motion.capsuleScale }] }]}
                testID="reactions-dessins"
              >
                {shownReactions.map((kind, index) => (
                  <View key={kind} style={[styles.reaction, hovered === kind ? styles.glyphTouched : null]}>
                    <Animated.View style={[styles.glyph, { transformOrigin: GLYPH_FOOT, transform: [{ scale: motion.glyphs[index] ?? 1 }] }]}>
                      <Animated.View style={[styles.glyph, glyphMotion(index, GLYPH / GLYPH_TOUCHED)]}>
                        <Text style={styles.reactionGlyph} allowFontScaling={false}>
                          {reactionGlyph(kind)}
                        </Text>
                      </Animated.View>
                    </Animated.View>
                  </View>
                ))}
                {more ? (
                  <View style={[styles.reaction, hovered === MORE ? styles.glyphTouched : null]}>
                    <Animated.View style={[styles.glyph, { transformOrigin: GLYPH_FOOT, transform: [{ scale: motion.glyphs[shownReactions.length] ?? 1 }] }]}>
                      <Animated.View style={[styles.glyph, glyphMotion(shownReactions.length, MORE_SIZE / MORE_TOUCHED)]}>
                        <View style={styles.reactionMore}>
                          <PlusIcon size={28} tint={color.encre} />
                        </View>
                      </Animated.View>
                    </Animated.View>
                  </View>
                ) : null}
              </Animated.View>
            ) : null}
          </Animated.View>
          {/* La grille du « + », dans la fenêtre du menu (sur l'iPhone, une fenêtre ne s'ouvre que depuis celle du dessus). */}
          {more ? <ReactionPicker visible={picking && visible} mine={reactions?.mine ?? null} onClose={closePicker} onPick={react} /> : null}
        </View>
      </WindowBelow.Provider>
    </Modal>
  );
}

const styles = themedStyles(() => ({
  root: { flex: 1 },
  preview: { position: "absolute" },
  whole: { position: "absolute", top: 0, left: 0 },
  // La capsule des réactions : la même matière que le menu, en pilule.
  capsule: {
    position: "absolute",
    height: CAPSULE_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    borderRadius: CAPSULE_HEIGHT / 2,
    borderCurve: "continuous",
    // (le trait de la capsule, invisible sur la couche des dessins : les deux gardent les mêmes places)
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "transparent",
  },
  capsuleSolid: {
    backgroundColor: color.surface,
    borderColor: color.filet,
    shadowColor: color.ombre,
    shadowOpacity: 0.12,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 10 },
    elevation: 6,
  },
  // La rangée des émojis, sur toute la capsule : c'est elle qui suit le doigt qui glisse.
  reactionTrack: { flex: 1, alignSelf: "stretch", flexDirection: "row" },
  // Une place, touchable sur toute la hauteur de la capsule.
  reaction: { flex: 1, alignSelf: "stretch", alignItems: "center", justifyContent: "center" },
  // La vôtre, sur un rond plus marqué (le filet, visible sur la surface dans les deux thèmes).
  reactionChosen: { position: "absolute", width: REACTION_SIZE, height: REACTION_SIZE, borderRadius: REACTION_SIZE / 2, backgroundColor: color.filet },
  // Croquis 59 : le rond clair de l'émoji touché (la matière de la vôtre, le filet).
  reactionHover: { position: "absolute", width: HOVER_SIZE, height: HOVER_SIZE, borderRadius: HOVER_SIZE / 2, backgroundColor: color.filet },
  // Un émoji, dessiné à sa grande taille au milieu de sa place ; touché, il passe devant ses voisins.
  glyph: { width: GLYPH_BOX, height: GLYPH_BOX, alignItems: "center", justifyContent: "center" },
  glyphTouched: { zIndex: 1 },
  // Le « + » : un rond plus petit que les émojis, de la même matière que la vôtre.
  reactionMore: { width: MORE_TOUCHED, height: MORE_TOUCHED, borderRadius: MORE_TOUCHED / 2, backgroundColor: color.filet, alignItems: "center", justifyContent: "center" },
  reactionGlyph: { fontSize: GLYPH_TOUCHED, lineHeight: GLYPH_BOX, textAlign: "center" },
  // Le menu : une carte pleine, avec une ombre légère comme le bandeau (notice-banner), d'une couleur d'ombre dans les deux
  // thèmes (`ombre` ; l'encre faisait un halo ivoire en sombre).
  card: {
    position: "absolute",
    borderRadius: CARD_RADIUS,
    borderCurve: "continuous",
    backgroundColor: color.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.filet,
    shadowColor: color.ombre,
    shadowOpacity: 0.12,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 10 },
    elevation: 6,
  },
  item: { minHeight: ITEM_HEIGHT, flexDirection: "row", alignItems: "center", gap: ITEM_GAP, paddingHorizontal: ITEM_SIDE, paddingVertical: space.sm },
  itemIcon: { width: ICON_ROOM, alignItems: "center" },
  // L'appui commun (theme/pressed.ts, R23).
  itemPressed: { opacity: PRESSED_OPACITY },
  itemLabel: { flexShrink: 1, fontSize: font.body, lineHeight: lineHeight.body, color: color.encre },
  itemLabelDestructive: { color: color.danger },
  // Croquis 59 : la date en tête, le surtitre gris de l'app (R21), un peu plus près de la première ligne que du bord.
  date: { ...surtitre, color: color.acier, paddingHorizontal: ITEM_SIDE, paddingTop: DATE_TOP, paddingBottom: DATE_HEIGHT - SURTITRE_LINE - DATE_TOP },
  dateTime: { textTransform: "none" },
}));
