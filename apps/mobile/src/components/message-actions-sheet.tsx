import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Animated, Modal, PanResponder, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import * as Haptics from "expo-haptics";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { MESSAGE_REACTION_KINDS, type MessageReaction } from "@monapp/shared-types";
import { color, font, lineHeight, space } from "@/theme/tokens";
import { PRESSED_OPACITY } from "@/theme/pressed";
// Le petit ressort commun des choses qui paraissent avec un peu de vie (theme/motion.ts : mêmes valeurs qu'avant).
import { duration, spring } from "@/theme/motion";
import { getActiveLocale, t } from "@/i18n";
import { surtitre } from "@/theme/surtitre";
import { capsuleReactions, reactionActionLabel, reactionGlyph, type MessageAction } from "@/lib/conversations";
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
import { GlassSurface, useMessageGlass } from "@/components/message-glass";
import { ReactionPicker } from "@/components/reaction-picker";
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
}

/** Largeur du menu, comme le croquis. */
const MENU_WIDTH = 250;
/** Hauteur d'une ligne du menu, et celle de la date en tête (croquis 59 : 34) : la hauteur attendue avant la première
 * mesure. */
const ITEM_HEIGHT = 48;
const DATE_HEIGHT = 34;
/** La hauteur d'une ligne de la date (le surtitre de l'app). */
const SURTITRE_LINE = surtitre.lineHeight ?? 14;
/** Les pictogrammes des lignes du menu (20 points). */
const ITEM_ICON = 20;
/** Entre le message soulevé et le menu (et entre la capsule des réactions et le message). */
const ANCHOR_GAP = 10;
/** Le menu grandit depuis le message (retour du fondateur du 15 décembre 2026) : sa taille de départ, et le ressort. */
const GROW_FROM = 0.86;
const GROW_SPRING = spring.pop;
/** Le message remonte pour laisser la place au menu : sans dépasser sa place, comme une feuille. */
const RISE_SPRING = spring.sheet;
/** Le curseur de VoiceOver passe sur le premier choix une fois la fenêtre posée (son fondu) ; l'original s'efface alors. */
const MENU_FOCUS_DELAY_MS = 350;
/** La capsule des réactions (le croquis) : 52 de haut, six ronds de 44 points à toucher, 2 points entre eux. */
const CAPSULE_HEIGHT = 52;
const REACTION_SIZE = 44;
const REACTION_GAP = 2;
const CAPSULE_PADDING = 6;
/** Le « + », après les six réactions. */
const MORE = "more";
type CapsuleSpot = MessageReaction | typeof MORE;
const capsuleWidthFor = (spots: number) => spots * REACTION_SIZE + (spots - 1) * REACTION_GAP + 2 * CAPSULE_PADDING;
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
  reactions = null,
  onReact,
  onCovered,
  headerHeight = 0,
  composerHeight = 0,
  date = null,
  previewOverhang = 0,
}: {
  visible: boolean;
  actions: readonly MessageAction[];
  onClose: () => void;
  /** Le menu a fini de se fermer (iPhone) : une autre fenêtre peut alors s'ouvrir. */
  onDismissed?: () => void;
  /** L'action choisie, une fois le menu fermé (« Supprimer » : l'écran pose alors l'alerte au centre). */
  onAction: (action: MessageAction) => void;
  /** Le message touché ; absent (action de VoiceOver) : le menu au milieu de l'écran, sans message soulevé. */
  anchor?: MessageMenuAnchor | null;
  /** Le menu se range du côté de l'auteur du message (à droite pour les vôtres). */
  mine?: boolean;
  /** La copie du message, posée au-dessus du voile, à sa place. Point 77 : une fonction reçoit le nombre de lignes de
   * son texte à montrer (null : tout le texte). */
  preview?: ReactNode | ((lines: number | null) => ReactNode);
  /** Lot réactions : la capsule des six réactions, avec la vôtre (`mine`, null : aucune) ; null : pas de capsule
   * (serveur sans la migration 0060, conversation pas ouverte, message supprimé). `more` : le « + » et sa grille
   * (migration 0061). */
  reactions?: { mine: MessageReaction | null; more?: boolean } | null;
  /** La réaction touchée (la vôtre une seconde fois : la retirer, décidé par l'écran). */
  onReact?: (kind: MessageReaction) => void;
  /** Version 6 : la copie du message est posée (le fondu de la fenêtre est fini) ; l'écran efface l'original dessous,
   * aucun bout de lui ne dépasse derrière une copie réduite ou déplacée. Jamais appelée sans copie. */
  onCovered?: () => void;
  /** L'en-tête de l'écran, zone de l'heure comprise : le message soulevé reste sous lui tant qu'il y tient. */
  headerHeight?: number;
  /** La zone d'écriture, posée sur le clavier ou le bas de l'écran : le menu ne se pose jamais sur elle. */
  composerHeight?: number;
  /** Croquis 59 : la date du message (ISO), écrite en tête du menu ; null : pas de ligne. */
  date?: string | null;
  /** Croquis 59 : ce qui pend sous le message soulevé (la pastille de ses réactions) ; le menu posé dessous la laisse
   * libre. */
  previewOverhang?: number;
}) {
  const glass = useMessageGlass();
  const insets = useSafeAreaInsets();
  const { width: screenWidth, height: screenHeight, fontScale } = useWindowDimensions();
  const keyboardHeight = useKeyboardHeight();
  const reduceMotion = useReduceMotion();
  // La hauteur mesurée du menu, avec ce qu'il montrait : celle d'un autre menu (message précédent) ne sert pas, le
  // premier dessin prend la hauteur attendue.
  const [measured, setMeasured] = useState<{ content: string; height: number } | null>(null);
  // 0 : le menu à sa taille de départ, contre le message ; 1 : à sa taille.
  const grow = useRef(new Animated.Value(1)).current;
  // 0 : le message à sa place dans la conversation ; 1 : à sa place au-dessus du menu, la capsule et le menu avec lui.
  const rise = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!visible) return;
    if (reduceMotion) {
      grow.setValue(1);
      rise.setValue(1);
      return;
    }
    grow.setValue(0);
    rise.setValue(0);
    Animated.spring(rise, { toValue: 1, useNativeDriver: true, ...RISE_SPRING }).start();
    // Sur le site, sans animation native, react-native-web le fait tourner en JavaScript (rien de propre au site
    // dans ce menu : mêmes actions partout).
    Animated.spring(grow, { toValue: 1, useNativeDriver: true, ...GROW_SPRING }).start();
  }, [visible, reduceMotion, grow, rise]);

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
  useWindowOpen(visible || held);
  // `askedMore` : retenu dès le toucher, avant même que la grille soit dessinée.
  const askedMore = useRef(false);
  const busyAbove = () => askedMore.current || above();
  function dismiss() {
    if (!busyAbove()) onClose();
  }

  function choose(action: MessageAction) {
    if (busyAbove()) return;
    onClose();
    onAction(action);
  }

  function react(kind: MessageReaction) {
    onClose();
    onReact?.(kind);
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
      else Animated.spring(lift, { toValue, useNativeDriver: true, ...spring.pop }).start();
    });
  }, [hoveredAt, reduceMotion, lifts]);

  // Croquis 59 : la date en tête du menu (« Hier », « 23 h 27 »), lue à l'affichage (la langue peut changer). Point 74
  // des retours du build 12 : le jour en cours vient de l'horloge commune (lib/use-clock.ts) ; le menu, gardé monté par
  // l'écran et compilé, redisait sinon « Aujourd'hui » passé minuit pour le même message.
  const dayStart = useDayStart();
  const when = date ? messageMenuDate(date, getActiveLocale(), new Date(dayStart)) : null;
  const cardWidth = Math.min(MENU_WIDTH, screenWidth - 2 * space.md);
  // Recette à la plus grande taille du texte (point 69 : « Répondre », « Transférer », « Supprimer » sortaient de la carte,
  // « AUJOURD'HUI » coupé). La carte garde sa largeur (croquis 59) : ses libellés (tous à la même taille) et la date ne
  // grandissent que tant que chacun de leurs mots y tient, à côté du pictogramme (lib/text-fit.ts ; aucun effet à la
  // taille normale).
  const labelCap = smallestCap(...actions.map((action) => wordSafeMaxScale(actionLabel(action), font.body, cardWidth - 2 * space.md - space.sm - ITEM_ICON)));
  const dateCap = when ? overlineMaxScale(`${when.day}, ${when.time}`, cardWidth - 2 * space.md) : undefined;
  const capsuleWidth = Math.min(capsuleWidthFor(shownReactions.length + (more ? 1 : 0)), screenWidth - 2 * space.md);
  // Le bas utilisable : au-dessus de la zone d'écriture, posée sur le bord sûr ou sur le clavier s'il est ouvert.
  const bottom = menuBottom({ windowHeight: screenHeight, insetBottom: insets.bottom, keyboardHeight, composerHeight, margin: space.md });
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
  const labelRoom = cardWidth - 2 * space.md - space.sm - ITEM_ICON;
  const menuHeightAt = (scale: number) => {
    const label = Math.min(scale, labelCap);
    const items = actions.reduce((sum, action) => sum + 1 + Math.max(ITEM_HEIGHT, 2 * space.sm + lineHeight.body * label * (wordWidth(asOneWord(actionLabel(action)), font.body, label) <= labelRoom ? 1 : 2)), 0);
    if (!when) return items;
    const date = Math.min(scale, dateCap ?? scale);
    const dateLines = wordWidth(asOneWord(`${when.day}, ${when.time}`), OVERLINE.size, date, "system", OVERLINE.shape) <= cardWidth - 2 * space.md ? 1 : 2;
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
  const expected = deviceScale > 1 ? menuHeightAt(Math.min(deviceScale, fitCap ?? deviceScale)) : (when ? DATE_HEIGHT : 0) + actions.length * ITEM_HEIGHT;
  const height = Math.min(measured?.content === content ? measured.height : expected, menuMax);
  // Les réactions, le message, le menu : toujours dans cet ordre, jamais sur la zone d'écriture ; le message remonte s'il le faut.
  const placeFor = (target: MessageMenuAnchor, targetHeight: number) =>
    menuPlacement({
      anchorTop: target.y,
      anchorHeight: targetHeight,
      menuHeight: height,
      top: usableTop,
      bottom,
      gap: ANCHOR_GAP,
      capsuleHeight: reactions ? CAPSULE_HEIGHT : 0,
      messageTop: headerHeight + space.sm,
      overhang: previewOverhang,
    });
  const fullPlace = anchor ? placeFor(anchor, anchor.height) : null;
  // La copie du message dans sa place (lib/message-thread.ts, copyFitFor). Lot 11 : entière, réduite tout entière tant que
  // son texte reste lisible (1,4 fois la taille normale au moins), comme iOS ; un message trop long : son début, terminé
  // par « … », sur deux lignes au moins. La place est recalculée pour la copie : les 10 points du croquis 59 entre la
  // capsule, la bulle et le menu restent. Un message qui tient : rien ne change.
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
  const previewFit = fitted && !mine && anchor?.lead ? { scale: fitted.scale, origin: `${anchor.lead}px top` } : fitted;
  const lifted = typeof preview === "function" ? preview(copy ? copy.lines : null) : preview;
  const covers = visible && Boolean(lifted && anchor && place) && !noRoom;
  // Ce dont le message remonte. Sa copie le quitte aussitôt : l'original s'efface dès qu'elle se voit, sinon il y en aurait deux.
  const climb = anchor && place ? anchor.y - place.previewTop : 0;
  const leaves = Math.abs(climb) > 1;
  useEffect(() => {
    if (!covers) return;
    const timer = setTimeout(() => onCovered?.(), leaves ? duration.quick : MENU_FOCUS_DELAY_MS);
    return () => clearTimeout(timer);
  }, [covers, leaves, onCovered]);
  const side = anchor
    ? mine
      ? { right: Math.max(space.md, screenWidth - anchor.x - anchor.width) }
      : { left: Math.max(space.md, anchor.x + (anchor.lead ?? 0)) }
    : { left: (screenWidth - cardWidth) / 2 };
  // Sans message soulevé (sa place n'a pas pu être mesurée) : au milieu de l'écran, sans descendre sous le clavier.
  const top = place ? place.menuTop : Math.max(usableTop + capsuleRoom, Math.min((screenHeight - height) / 2, bottom - height));
  // La capsule : juste au-dessus du message soulevé (sans message, au-dessus du menu), du côté de son auteur, dans l'écran.
  const capsuleTop = (place ? place.previewTop : top) - ANCHOR_GAP - CAPSULE_HEIGHT;
  // Le menu grandit depuis son bord contre le message, du côté de l'auteur ; sans message, depuis son centre.
  const growOrigin = place ? `top ${mine ? "right" : "left"}` : "center";
  const riseShift = rise.interpolate({ inputRange: [0, 1], outputRange: [climb, 0] });
  const growScale = grow.interpolate({ inputRange: [0, 1], outputRange: [GROW_FROM, 1] });
  const capsuleInset = Math.max(space.md, screenWidth - capsuleWidth - space.md);
  const capsuleSide = anchor
    ? mine
      ? { right: Math.min(capsuleInset, Math.max(space.md, screenWidth - anchor.x - anchor.width)) }
      : { left: Math.min(capsuleInset, Math.max(space.md, anchor.x + (anchor.lead ?? 0))) }
    : { left: (screenWidth - capsuleWidth) / 2 };
  // Le gros émoji se pose au-dessus de la capsule ; un message tout en haut de l'écran : sous la zone de l'heure, jamais derrière
  // l'encoche.
  const glyphRise = Math.max(0, Math.min(CAPSULE_HEIGHT / 2 + GLYPH_CLEAR + GLYPH_TOUCHED / 2, capsuleTop + CAPSULE_HEIGHT / 2 - insets.top - GLYPH_TOUCHED / 2));
  /** Un émoji (ou le « + ») : à sa place, touché, ou un peu plus petit quand un autre l'est. */
  const glyphMotion = (index: number, rest: number) => {
    const lift = lifts[index]!;
    return { transform: [{ translateY: lift.interpolate({ inputRange: [ASIDE, 0, 1], outputRange: [0, 0, -glyphRise] }) }, { scale: lift.interpolate({ inputRange: [ASIDE, 0, 1], outputRange: [rest * GLYPH_ASIDE, rest, 1] }) }] };
  };
  // Le bord gauche de la capsule dans la fenêtre (le doigt glisse en points de la fenêtre).
  const capsuleLeft = capsuleSide.left ?? screenWidth - (capsuleSide.right ?? 0) - capsuleWidth;

  // Le geste est créé une fois ; il lit ici la place de la capsule et le choix à jour.
  const slideLatest = useRef({ capsuleLeft, capsuleTop, capsuleWidth, shownReactions, more, pickSpot });
  useLayoutEffect(() => {
    slideLatest.current = { capsuleLeft, capsuleTop, capsuleWidth, shownReactions, more, pickSpot };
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
    const follow = (x: number, y: number) => {
      const { capsuleLeft: left, capsuleTop: top, capsuleWidth: width, shownReactions: shown, more: plus } = slideLatest.current;
      const spots: readonly CapsuleSpot[] = plus ? [...shown, MORE] : shown;
      const index = reactionIndexAt({ x, y }, { left, top, width, height: CAPSULE_HEIGHT, padding: CAPSULE_PADDING, count: spots.length, slop: SLIDE_SLOP });
      show(index === null ? null : (spots[index] ?? null));
    };
    const stop = () => {
      sliding.current = false;
      show(null);
    };
    /** Le doigt qui se pose sur un émoji le montre déjà ; relevé sans glisser, il redescend (un glissé garde la main). */
    const press = (spot: CapsuleSpot) => ({
      onPressIn: () => show(spot),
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
    <Modal visible={visible || held} animationType="fade" transparent onRequestClose={dismiss} onDismiss={onDismissed}>
      <WindowBelow.Provider value={hold}>
        <View style={styles.root} accessibilityViewIsModal onAccessibilityEscape={dismiss}>
          {/* La conversation derrière : voilée (le voile des feuilles). Pas un second verre plein écran :
              un verre posé sur un autre verre ne le dépolit pas, le menu perdrait son effet. */}
          <View style={[StyleSheet.absoluteFill, styles.voile]} pointerEvents="none" />
          <Pressable style={StyleSheet.absoluteFill} onPress={dismiss} accessibilityRole="button" accessibilityLabel={t.moderation.cancel} />
          {/* Le message, ses réactions et son menu : d'un seul mouvement quand il remonte. */}
          <Animated.View pointerEvents="box-none" style={[StyleSheet.absoluteFill, { transform: [{ translateY: riseShift }] }]}>
            {lifted && anchor && place && !noRoom ? (
              <View
                pointerEvents="none"
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                style={[styles.preview, { left: anchor.x, width: anchor.width, top: place.previewTop }]}
                testID="message-souleve"
              >
                {/* Recette du lot 6 (très grand texte) : un message plus haut que sa place n'est plus tranché au milieu
                    d'une ligne ; il est réduit pour y tenir en entier, tenu par son coin haut, du côté de son auteur
                    (comme le menu d'un message d'iOS). À sa taille quand il tient. Lot 12 : jamais de hauteur donnée à cette
                    case. iOS la passait jusqu'au texte AVANT la réduction : il n'y gardait que les lignes qui y tenaient à
                    pleine taille, la dernière tranchée au bord (« l'envoie ce sc », « soir ! » perdu). */}
                {previewFit ? <View style={{ width: anchor.width, transformOrigin: previewFit.origin, transform: [{ scale: previewFit.scale }] }}>{lifted}</View> : lifted}
              </View>
            ) : null}
            {/* Les réactions (croquis 12) : leur capsule de verre, au-dessus du message soulevé.
                Lues avant le menu par VoiceOver ; la vôtre est « sélectionnée »
                et son bouton dit qu'il la retire. */}
            {reactions ? (
              <GlassSurface glass={glass} solid={styles.capsuleSolid} style={[styles.capsule, capsuleSide, { top: capsuleTop, width: capsuleWidth }]} testID="reactions-message">
                {/* Glisser sur les émojis (retours du build 11, point 8) : la rangée prend le doigt qui bouge. Elle ne porte que ce
                    qui se touche et les ronds ; les émojis sont dessinés juste après, par-dessus le verre. */}
                <View style={styles.reactionTrack} {...slide.panHandlers} testID="reactions-glisser">
                  {shownReactions.map((kind, index) => {
                    const chosen = reactions.mine === kind;
                    const lift = lifts[index]!;
                    return (
                      <Pressable
                        key={kind}
                        ref={index === 0 ? firstChoice : undefined}
                        style={[styles.reaction, chosen ? styles.reactionChosen : null]}
                        onPress={() => pickSpot(kind)}
                        {...slide.press(kind)}
                        accessibilityRole="button"
                        accessibilityLabel={reactionActionLabel(kind, reactions.mine)}
                        accessibilityState={{ selected: chosen }}
                        testID={`reaction-${kind}`}
                      >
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
                    <Pressable onPress={() => pickSpot(MORE)} {...slide.press(MORE)} style={styles.reaction} accessibilityRole="button" accessibilityLabel={t.messageActions.moreReactions} testID="reaction-plus" />
                  ) : null}
                </View>
              </GlassSurface>
            ) : null}
            <Animated.View
              style={[styles.menu, side, { top, width: cardWidth, transformOrigin: growOrigin, transform: [{ scale: growScale }] }]}
              onLayout={(event) => setMeasured({ content, height: event.nativeEvent.layout.height })}
              testID="actions-message"
            >
              <GlassSurface glass={glass} solid={styles.cardSolid} style={styles.card}>
                {/* Recette du lot 9 : la liste défile quand le menu est plus haut que sa place (iPhone SE, très grand texte) ;
                    sinon elle ne bouge pas (aucun rebond quand elle tient) : rien ne change. La hauteur mesurée du menu est
                    alors celle de sa place. */}
                <ScrollView style={{ maxHeight: menuMax }} alwaysBounceVertical={false} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
                  {/* Croquis 59 : la date du message, en tête, qui ne se touche pas. Le jour en capitales, l'heure telle
                      quelle (« 23 h 27 ») ; VoiceOver lit le texte d'origine. */}
                  {when ? (
                    <Text style={[styles.date, dateSize]} testID="date-message" allowFontScaling={false}>
                      {when.day}
                      <Text style={styles.dateTime} allowFontScaling={false}>{`, ${when.time}`}</Text>
                    </Text>
                  ) : null}
                  {actions.map((action, index) => (
                    <View key={action}>
                      {index > 0 || when ? <View style={styles.line} /> : null}
                      <Pressable
                        ref={!reactions && index === 0 ? firstChoice : undefined}
                        style={({ pressed }) => [styles.item, pressed ? styles.itemPressed : null]}
                        onPress={() => choose(action)}
                        accessibilityRole="button"
                        accessibilityLabel={actionLabel(action)}
                        testID={`action-message-${action}`}
                      >
                        <Text style={[styles.itemLabel, labelSize, DESTRUCTIVE.includes(action) ? styles.itemLabelDestructive : null]} allowFontScaling={false}>
                          {actionLabel(action)}
                        </Text>
                        <ActionIcon action={action} />
                      </Pressable>
                    </View>
                  ))}
                </ScrollView>
              </GlassSurface>
            </Animated.View>
            {/* Les émojis, à leurs places de la capsule : des dessins (VoiceOver lit les boutons), dont la taille ne suit pas le texte
                agrandi. En dernier : celui qu'on touche passe devant tout le reste. */}
            {reactions ? (
              <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.capsule, capsuleSide, { top: capsuleTop, width: capsuleWidth }]} testID="reactions-dessins">
                {shownReactions.map((kind, index) => (
                  <View key={kind} style={[styles.reaction, hovered === kind ? styles.glyphTouched : null]}>
                    <Animated.View style={[styles.glyph, glyphMotion(index, GLYPH / GLYPH_TOUCHED)]}>
                      <Text style={styles.reactionGlyph} allowFontScaling={false}>
                        {reactionGlyph(kind)}
                      </Text>
                    </Animated.View>
                  </View>
                ))}
                {more ? (
                  <View style={[styles.reaction, hovered === MORE ? styles.glyphTouched : null]}>
                    <Animated.View style={[styles.glyph, glyphMotion(shownReactions.length, MORE_SIZE / MORE_TOUCHED)]}>
                      <View style={styles.reactionMore}>
                        <PlusIcon size={28} tint={color.encre} />
                      </View>
                    </Animated.View>
                  </View>
                ) : null}
              </View>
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
  // La rangée des six émojis, sur toute la capsule : c'est elle qui suit le doigt qui glisse.
  reactionTrack: { flex: 1, alignSelf: "stretch", flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  reaction: { width: REACTION_SIZE, height: REACTION_SIZE, borderRadius: REACTION_SIZE / 2, alignItems: "center", justifyContent: "center" },
  reactionChosen: { backgroundColor: color.filet },
  // Croquis 59 : le rond clair de l'émoji touché, centré dans son rond de 44 (la matière de la vôtre, le filet).
  reactionHover: {
    position: "absolute",
    top: (REACTION_SIZE - HOVER_SIZE) / 2,
    left: (REACTION_SIZE - HOVER_SIZE) / 2,
    width: HOVER_SIZE,
    height: HOVER_SIZE,
    borderRadius: HOVER_SIZE / 2,
    backgroundColor: color.filet,
  },
  // Un émoji, dessiné à sa grande taille au milieu de sa place ; touché, il passe devant ses voisins.
  glyph: { position: "absolute", top: (REACTION_SIZE - GLYPH_BOX) / 2, left: (REACTION_SIZE - GLYPH_BOX) / 2, width: GLYPH_BOX, height: GLYPH_BOX, alignItems: "center", justifyContent: "center" },
  glyphTouched: { zIndex: 1 },
  // Le « + » : un rond plus petit que les émojis, de la même matière que la vôtre.
  reactionMore: { width: MORE_TOUCHED, height: MORE_TOUCHED, borderRadius: MORE_TOUCHED / 2, backgroundColor: color.filet, alignItems: "center", justifyContent: "center" },
  reactionGlyph: { fontSize: GLYPH_TOUCHED, lineHeight: GLYPH_BOX, textAlign: "center" },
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
  // L'appui commun (theme/pressed.ts, R23).
  itemPressed: { opacity: PRESSED_OPACITY },
  itemLabel: { flexShrink: 1, fontSize: font.body, lineHeight: lineHeight.body, color: color.encre },
  itemLabelDestructive: { color: color.danger },
  line: { height: StyleSheet.hairlineWidth, backgroundColor: color.filet, marginLeft: space.md },
  // Croquis 59 : la date en tête, 34 points de haut, le surtitre gris de l'app (R21).
  date: { ...surtitre, color: color.acier, paddingHorizontal: space.md, paddingVertical: (DATE_HEIGHT - (surtitre.lineHeight ?? 0)) / 2 },
  dateTime: { textTransform: "none" },
}));
