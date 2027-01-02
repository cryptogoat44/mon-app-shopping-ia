// Messages privés (lot messages) : la logique sans écran, testée à part
// (tests/messages.test.ts). Pas de temps réel : l'app relit pendant qu'un
// écran des messages est ouvert, toutes les 5 s, puis plus lentement quand
// rien ne bouge ou que le réseau échoue.
import {
  DEFAULT_MESSAGE_REACTION,
  MESSAGE_QUOTE_MAX_LENGTH,
  MESSAGE_REACTION_GLYPHS,
  MESSAGE_REACTION_KINDS,
  isMessageReaction,
  isMessageReactionKind,
  type ChatMessage,
  type ConversationSendMode,
  type ConversationSummary,
  type ConversationThread,
  type MessageQuote,
  type MessageReaction,
  type MessageReactionKind,
  type MessageReactions,
  type MessageWishCard,
  type MessagesStatus,
  type SendMessageRequest,
} from "@monapp/shared-types";
import { t } from "../i18n";
import { tryonText } from "../i18n/tryon";
import { formatPrice } from "./format";
import { clockTime } from "./message-thread";
import type { Locale } from "./preferences";

/** Relecture rapide, tant qu'il se passe quelque chose. */
export const POLL_BASE_MS = 5_000;
/** Rien de nouveau depuis un moment : au plus toutes les 30 s. */
export const POLL_IDLE_MAX_MS = 30_000;
/** Le réseau échoue : au plus toutes les 60 s. */
export const POLL_ERROR_MAX_MS = 60_000;
/** Relectures sans nouveauté avant de ralentir. */
const CALM_POLLS = 3;

export interface PollState {
  delay: number;
  /** Relectures de suite sans nouveauté. */
  calm: number;
}

export const INITIAL_POLL: PollState = { delay: POLL_BASE_MS, calm: 0 };

/** Délai avant la relecture suivante : 5 s quand il y a du nouveau (ou après
 * un envoi), puis ×1,5 après trois relectures calmes (30 s au plus) ;
 * doublé à chaque échec du réseau (60 s au plus). */
export function nextPoll(state: PollState, outcome: "new" | "same" | "error"): PollState {
  if (outcome === "new") return INITIAL_POLL;
  if (outcome === "error") return { delay: Math.min(state.delay * 2, POLL_ERROR_MAX_MS), calm: state.calm };
  const calm = state.calm + 1;
  if (calm < CALM_POLLS) return { delay: Math.min(state.delay, POLL_IDLE_MAX_MS), calm };
  return { delay: Math.min(Math.round(state.delay * 1.5), POLL_IDLE_MAX_MS), calm };
}

/** Messages réunis sans doublon (une relecture peut renvoyer un message déjà
 * affiché), du plus ancien au plus récent. */
export function mergeMessages(current: readonly ChatMessage[], incoming: readonly ChatMessage[]): ChatMessage[] {
  const byId = new Map(current.map((message) => [message.id, message]));
  for (const message of incoming) byId.set(message.id, message);
  return [...byId.values()].sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
}

// ---- Lot « messages, plus de confort » : aimer, répondre, supprimer, envoyer une publication ----

/** Après une relecture : les messages aimés ou supprimés depuis (`changed`)
 * remplacent ceux qui sont à l'écran, par leur identifiant. Un message changé
 * qui n'est pas à l'écran (plus ancien que la page chargée) n'est pas
 * ajouté : il arrivera à jour avec « messages précédents ». Rien n'a changé :
 * la même liste est rendue (l'écran ne se redessine pas). */
export function applyChanges(current: readonly ChatMessage[], changed: readonly ChatMessage[] | null | undefined): ChatMessage[] {
  if (!Array.isArray(changed) || changed.length === 0) return current as ChatMessage[];
  const byId = new Map(changed.map((message) => [message.id, message]));
  let touched = false;
  const next = current.map((message) => {
    const update = byId.get(message.id);
    if (!update || sameShown(message, update)) return message;
    touched = true;
    return update;
  });
  return touched ? next : (current as ChatMessage[]);
}

/** Deux versions d'un message montrent-elles la même chose ? */
function sameShown(a: ChatMessage, b: ChatMessage): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** La date à renvoyer au serveur à la relecture suivante (`changedSince`) :
 * celle de sa dernière réponse ; absente (serveur plus ancien, migration
 * absente) ou illisible, la précédente est gardée. */
export function nextSyncedAt(current: string | null, thread: Pick<ConversationThread, "syncedAt">): string | null {
  return typeof thread.syncedAt === "string" && thread.syncedAt !== "" ? thread.syncedAt : current;
}

/** Un message tel qu'il s'affiche une fois supprimé : plus de texte, de carte, de « j'aime » ni de citation. */
export function asDeleted(message: ChatMessage): ChatMessage {
  return { id: message.id, mine: message.mine, text: null, wish: null, post: null, deleted: true, createdAt: message.createdAt };
}

/** La liste après la disparition d'un message (supprimé par vous, ou signalé
 * par vous) : les réponses qui le citaient montrent « Message indisponible ».
 * `removed` : le message lui-même sort de la liste (signalement) ; sinon il
 * reste, vidé (« Message supprimé »). */
export function withoutContent(messages: readonly ChatMessage[], messageId: string, removed: boolean): ChatMessage[] {
  return messages
    .filter((message) => !(removed && message.id === messageId))
    .map((message) => {
      if (message.id === messageId) return asDeleted(message);
      if (message.replyTo?.id !== messageId) return message;
      return { ...message, replyTo: { id: messageId, mine: false, kind: "unavailable" as const, excerpt: null } };
    });
}

/** Les messages à l'écran : sans ceux que vous avez supprimés ou retirés (1er janvier 2027, comparaison avec Instagram : une
 * suite de « Message supprimé » chez leur auteur n'apprend rien). Ceux de l'autre membre gardent leur ligne. */
export function withoutOwnDeleted(messages: readonly ChatMessage[]): readonly ChatMessage[] {
  return messages.some((message) => message.mine && message.deleted) ? messages.filter((message) => !(message.mine && message.deleted)) : messages;
}

/** Un message avec votre « j'aime » posé ou retiré, en attendant la réponse du serveur.
 * Lot réactions : « aimer » garde votre réaction si vous en aviez une (comme le
 * serveur), sinon pose un cœur ; ne plus aimer la retire. */
export function withLike(message: ChatMessage, liked: boolean): ChatMessage {
  return withReaction(message, liked ? (reactionsOf(message).mine ?? DEFAULT_MESSAGE_REACTION) : null);
}

/** Ce que VoiceOver lit pour le cœur sous un message ; null : personne ne l'aime. */
export function likeLabel(message: Pick<ChatMessage, "liked">, otherName: string): string | null {
  const mine = message.liked?.mine === true;
  const theirs = message.liked?.theirs === true;
  if (mine && theirs) return t.messageActions.likedByBoth(otherName);
  if (mine) return t.messageActions.likedByYou;
  return theirs ? t.messageActions.likedBy(otherName) : null;
}

// ---- Lot réactions (migration 0060, build 11) ----
// Décision du fondateur du 14 décembre 2026 (croquis 12 « Réactions » ; une
// personne qui teste l'app : « on ne peut pas react aux msg ») : six
// réactions, comme sur Instagram. Une par membre et par message ; en choisir
// une autre remplace la vôtre, la même une seconde fois la retire. Le serveur
// ne connaît que les clés (MESSAGE_REACTION_KINDS) : l'app choisit le dessin.
// Sans la migration 0060 (`reactions` de l'état de la messagerie faux ou
// absent), seul le cœur, comme avant : « Aimer » dans le menu.

// Le petit « + » (migration 0061, retour du fondateur sur le build 15, 28
// décembre 2026) : un autre émoji de la grille partagée avec le serveur est sa
// propre clé (MESSAGE_REACTION_EMOJI_GROUPS). Sans 0061 (`reactionEmojis` faux
// ou absent) : les six, sans « + ».

/** L'émoji de chaque réaction, dans l'ordre de la capsule (le croquis). */
export const REACTION_GLYPHS: Readonly<Record<MessageReactionKind, string>> = MESSAGE_REACTION_GLYPHS;

/** Le dessin d'une réaction : l'émoji de l'une des six, ou l'émoji choisi avec le « + ». */
export function reactionGlyph(reaction: MessageReaction): string {
  return isMessageReactionKind(reaction) ? REACTION_GLYPHS[reaction] : reaction;
}

/** Les six places de la capsule, à gauche du « + » : les six réactions ; si la vôtre est un autre émoji, il prend la
 * dernière (le pouce reste dans la grille du « + ») : vous le voyez, et le toucher le retire. */
export function capsuleReactions(mine: MessageReaction | null): readonly MessageReaction[] {
  return mine === null || isMessageReactionKind(mine) ? MESSAGE_REACTION_KINDS : [...MESSAGE_REACTION_KINDS.slice(0, -1), mine];
}

/** Le nom d'une réaction (catalogues), lu à l'affichage : la langue peut changer pendant que l'app est ouverte. Un autre
 * émoji : lui-même, que VoiceOver nomme dans la langue du téléphone. */
export function reactionName(kind: MessageReaction): string {
  if (!isMessageReactionKind(kind)) return kind;
  const names: Record<MessageReactionKind, string> = {
    heart: t.messageActions.reactionHeart,
    laugh: t.messageActions.reactionLaugh,
    wow: t.messageActions.reactionWow,
    sad: t.messageActions.reactionSad,
    angry: t.messageActions.reactionAngry,
    thumbs: t.messageActions.reactionThumbs,
  };
  return names[kind];
}

/** Une réaction lue sur un message : absente du message (serveur plus ancien),
 * ses « j'aime », qui sont des cœurs ; une clé inconnue (ajoutée plus tard) :
 * un cœur, comme le serveur (le message est aimé). */
function reactionOfSide(kind: unknown, liked: boolean | undefined): MessageReaction | null {
  if (kind === undefined) return liked === true ? DEFAULT_MESSAGE_REACTION : null;
  if (kind === null) return null;
  return isMessageReaction(kind) ? kind : DEFAULT_MESSAGE_REACTION;
}

/** Votre réaction et celle de l'autre membre (null : aucune). */
export function reactionsOf(message: Pick<ChatMessage, "liked" | "reactions">): MessageReactions {
  const reactions: Partial<Record<"mine" | "theirs", unknown>> | undefined = typeof message.reactions === "object" && message.reactions !== null ? message.reactions : undefined;
  return { mine: reactionOfSide(reactions?.mine, message.liked?.mine), theirs: reactionOfSide(reactions?.theirs, message.liked?.theirs) };
}

/** Un message avec votre réaction posée, changée ou retirée (null), en
 * attendant la réponse du serveur ; celle de l'autre membre ne bouge pas.
 * `liked` suit (vrai pour n'importe quelle réaction, comme le serveur). */
export function withReaction(message: ChatMessage, kind: MessageReaction | null): ChatMessage {
  const { theirs } = reactionsOf(message);
  return { ...message, liked: { mine: kind !== null, theirs: theirs !== null }, reactions: { mine: kind, theirs } };
}

/** La réaction choisie (capsule, action de VoiceOver, ou le cœur des deux
 * appuis) : la vôtre une seconde fois la retire (null) ; une autre la remplace. */
export function nextReaction(current: MessageReaction | null, chosen: MessageReaction): MessageReaction | null {
  return current === chosen ? null : chosen;
}

/** Peut-on réagir à ce message (la capsule, les actions de VoiceOver) ? Le
 * serveur a les actions et les six réactions, la conversation est ouverte,
 * le message n'est pas supprimé. Sinon « Aimer », comme avant (messageActionsFor). */
export function canReact(message: Pick<ChatMessage, "deleted">, context: { actions: boolean; reactions: boolean; open: boolean }): boolean {
  return context.actions && context.reactions && context.open && message.deleted !== true;
}

/** Le bouton de la capsule et l'action de VoiceOver d'une réaction : « Réagir : Rire » ; la vôtre, « Retirer votre réaction : Rire ». */
export function reactionActionLabel(kind: MessageReaction, mine: MessageReaction | null): string {
  return mine === kind ? t.messageActions.removeReaction(reactionName(kind)) : t.messageActions.reactWith(reactionName(kind));
}

/** Nom des actions de VoiceOver des réactions, sur la bulle (à côté de celles du menu). */
const REACTION_ACTION_PREFIX = "reaction-";

export function reactionActionName(kind: MessageReaction): string {
  return `${REACTION_ACTION_PREFIX}${kind}`;
}

/** La réaction d'une action de VoiceOver ; null : une autre action. */
export function reactionOfAction(name: string): MessageReaction | null {
  if (!name.startsWith(REACTION_ACTION_PREFIX)) return null;
  const kind = name.slice(REACTION_ACTION_PREFIX.length);
  return isMessageReaction(kind) ? kind : null;
}

/** Les émojis de la pastille au coin de la bulle : la réaction de l'autre membre, puis la vôtre (les deux membres). */
export function reactionGlyphs(message: Pick<ChatMessage, "liked" | "reactions">): string[] {
  const { mine, theirs } = reactionsOf(message);
  return [theirs, mine].filter((kind): kind is MessageReaction => kind !== null).map(reactionGlyph);
}

/** Ce que VoiceOver lit pour la pastille des réactions ; null : aucune. */
export function reactionLabel(message: Pick<ChatMessage, "liked" | "reactions">, otherName: string): string | null {
  const { mine, theirs } = reactionsOf(message);
  const parts: string[] = [];
  if (mine) parts.push(t.messageActions.reactionByYou(reactionName(mine)));
  if (theirs) parts.push(t.messageActions.reactionBy(otherName, reactionName(theirs)));
  return parts.length > 0 ? parts.join(", ") : null;
}

/** Le texte d'un message cité : son extrait, ou ce qu'il était. */
export function quoteText(quote: MessageQuote): string {
  if (quote.kind === "unavailable") return t.messageActions.quoteUnavailable;
  if (quote.kind === "post") return t.messageActions.previewPost;
  return quote.excerpt ?? (quote.kind === "wish" ? t.messages.previewWish : t.messageActions.quoteUnavailable);
}

/** Ce que VoiceOver lit pour une bulle (analyse VoiceOver du 16 décembre 2026, WCAG 1.3.1) : qui l'a écrite (« Vous »
 * ou le prénom de l'autre membre), le message cité, le contenu (texte, publication, envie avec sa boutique et son prix,
 * ou « Message supprimé »), puis l'heure (« 14 h 28 »). À l'écran, l'auteur n'est dit que par le côté et la couleur, et
 * l'heure par la ligne de date au-dessus du groupe : une personne aveugle ne pouvait pas suivre la conversation. La
 * pastille des réactions reste un élément à part (elle a sa propre étiquette). */
export function messageSpokenLabel(message: ChatMessage, otherName: string, locale: Locale): string {
  const who = message.mine ? t.messageActions.quoteFromYou : otherName;
  const parts: string[] = [];
  if (message.deleted) parts.push(t.messageActions.deleted);
  else {
    const quote = message.replyTo ?? null;
    if (quote) {
      if (quote.kind === "unavailable") parts.push(t.messageActions.spokenReplyUnavailable);
      else parts.push(quote.mine ? t.messageActions.spokenReplyToYou(quoteText(quote)) : t.messageActions.spokenReplyTo(otherName, quoteText(quote)));
    }
    if (message.post) {
      if (message.post.available) parts.push([t.messageActions.attachedPostBy(message.post.author.displayName), message.post.tryon ? tryonText.post.aiImage : null, message.post.caption].filter(Boolean).join(", "));
      else parts.push(t.messageActions.postUnavailable);
    }
    if (message.tryon) parts.push(tryonText.message.label(message.tryon.pieces.map((piece) => [piece.title, piece.merchantName, wishCardPrice(piece, locale)].filter(Boolean).join(", ")).join(". ")));
    else if (message.wish) parts.push([t.messages.wishLabel(message.wish.title), message.wish.merchantName, wishCardPrice(message.wish, locale)].filter(Boolean).join(", "));
    if (message.text) parts.push(message.text);
  }
  const date = new Date(message.createdAt);
  const time = Number.isFinite(date.getTime()) ? clockTime(date, locale) : "";
  return t.messageActions.spokenMessage(who, parts.join(". "), time).trim();
}

/** Le message auquel la personne s'apprête à répondre (barre au-dessus du champ). */
export interface ReplyTarget {
  id: string;
  /** « Réponse à Alice », « Réponse à vous-même ». */
  title: string;
  excerpt: string;
}

export function replyTargetOf(message: ChatMessage, otherName: string): ReplyTarget {
  const excerpt = message.text ?? message.wish?.title ?? (message.post ? t.messageActions.previewPost : "");
  return { id: message.id, title: message.mine ? t.messageActions.replyingToSelf : t.messageActions.replyingTo(otherName), excerpt };
}

/** Le message cité tel que la réponse le montre avant le retour du serveur (qui le cite de la même façon : lib/messageActions.ts
 * du serveur). */
export function quoteOf(message: ChatMessage): MessageQuote {
  const start = (text: string) => text.slice(0, MESSAGE_QUOTE_MAX_LENGTH);
  if (message.text) return { id: message.id, mine: message.mine, kind: "text", excerpt: start(message.text) };
  if (message.wish) return { id: message.id, mine: message.mine, kind: "wish", excerpt: start(message.wish.title) };
  return { id: message.id, mine: message.mine, kind: message.post ? "post" : "unavailable", excerpt: null };
}

/** Ce que la personne peut faire d'un message, dans l'ordre du menu.
 * Croquis 59 « Réactions comme Instagram » (validé par le fondateur le 18 décembre 2026 : « Croquis 59 validé ») :
 * sous la date, Répondre, Copier, Transférer, puis Signaler en couleur d'alerte ; « Bloquer » quitte le menu d'un
 * message et reste dans le « ••• » de la conversation (règle 1.2 d'Apple : signaler et bloquer restent atteignables).
 * - aimer : sans les six réactions du serveur (`reactions` faux : pas de migration 0060), « Aimer » ou « Ne plus
 *   aimer », en tête, là où serait la capsule ; avec elles, le cœur de la capsule les remplace (canReact). Seulement si
 *   le serveur a les actions, pour un message qui n'est pas supprimé, dans une conversation ouverte ;
 * - répondre : mêmes conditions, et pouvoir écrire ;
 * - copier : le texte d'un message qui en a un (rien à copier d'une carte seule), sans rien demander au serveur ;
 * - transférer : ce que montre le message, tel quel (canForward) ;
 * - voir la publication envoyée, si elle est disponible : pour VoiceOver, qui lit la bulle comme un seul élément (la
 *   carte ne peut pas y être touchée) ;
 * - supprimer : ses propres messages ; « Retirer » à la place (`unsend`) tant que l'autre membre ne l'a pas ouvert, quand
 *   on le sait (1er janvier 2027, demande du fondateur) : il disparaît alors sans laisser de trace ;
 * - signaler : les messages reçus, toujours (règle 1.2 d'Apple), même supprimés, même sur un serveur plus ancien. */
export type MessageAction = "openPost" | "like" | "unlike" | "reply" | "copy" | "forward" | "unsend" | "delete" | "report";

export function messageActionsFor(
  message: Pick<ChatMessage, "mine" | "deleted" | "liked" | "post"> & Partial<Pick<ChatMessage, "text" | "wish">>,
  context: { actions: boolean; open: boolean; canWrite: boolean; reactions?: boolean; unsend?: boolean }
): MessageAction[] {
  const list: MessageAction[] = [];
  const live = context.actions && message.deleted !== true;
  if (live && context.open && context.reactions !== true) list.push(message.liked?.mine === true ? "unlike" : "like");
  if (live && context.canWrite) list.push("reply");
  if (copyableText(message) !== null) list.push("copy");
  if (canForward(message, context)) list.push("forward");
  if (message.deleted !== true && message.post?.available === true) list.push("openPost");
  if (live && message.mine) list.push(context.unsend === true && context.open ? "unsend" : "delete");
  if (!message.mine) list.push("report");
  return list;
}

/** Croquis 59 : le texte copié par « Copier » (celui de la bulle, tel quel) ; null : rien à copier (message supprimé,
 * carte seule). */
export function copyableText(message: Partial<Pick<ChatMessage, "text" | "deleted">>): string | null {
  if (message.deleted === true || !message.text?.trim()) return null;
  return message.text;
}

/** Croquis 59 : « Transférer » refait partir ce que le message montre, tel quel, vers une ou plusieurs personnes, par
 * le chemin d'« Envoyer » (POST /api/messages : ses règles d'invitation et de blocage). Seulement ce que ce chemin sait
 * faire suivre : le texte, et la publication s'il en porte une (que le serveur reverra : la personne qui transfère doit
 * pouvoir la voir ; une publication demande les actions du serveur, migration 0044). Jamais un message supprimé ; jamais
 * une pièce jointe (carte d'une envie ou d'une proposition) : le serveur ne joint que vos propres envies et vos propres
 * propositions, il refuserait celle de l'autre membre ; le message n'est alors pas proposé plutôt que transféré à
 * moitié. Une publication devenue indisponible : de même. */
export function canForward(
  message: Pick<ChatMessage, "deleted" | "post"> & Partial<Pick<ChatMessage, "text" | "wish">>,
  context: { actions: boolean }
): boolean {
  if (message.deleted === true || message.wish) return false;
  if (message.post) return message.post.available === true && context.actions;
  return Boolean(message.text?.trim());
}

/** Ce que « Transférer » envoie : le texte du message et la publication qu'il porte (null : aucune). */
export function forwardedContent(message: Pick<ChatMessage, "text" | "post">): { text: string | null; postId: string | null } {
  const text = message.text?.trim() ? message.text : null;
  return { text, postId: message.post?.available === true ? message.post.id : null };
}

/** La pastille des réactions (ou du cœur) pend sous la bulle : le menu posé dessous la laisse libre (croquis 59 : la
 * bulle soulevée et le menu ne se touchent jamais). Vrai dès qu'un des deux membres a réagi. */
export function hasReactionBadge(message: Pick<ChatMessage, "liked" | "reactions">): boolean {
  const { mine, theirs } = reactionsOf(message);
  return mine !== null || theirs !== null;
}

/** Date du plus récent de ces messages, ou null. */
export function newestCreatedAt(messages: readonly ChatMessage[]): string | null {
  return messages.reduce<string | null>((newest, message) => (newest === null || message.createdAt > newest ? message.createdAt : newest), null);
}

// Essai du Mac du 2 janvier 2027 (build 17) : quand deux envois se croisaient, le message de l'autre membre pouvait ne jamais
// s'afficher (5 fois sur 12). La relecture demandait ce qui suit le dernier message À L'ÉCRAN, le vôtre compris ; or le vôtre,
// créé juste après le sien, passait devant un message jamais lu. Ce qui a été LU se retient donc à part (`readUpTo`), et seule
// une lecture de la conversation le fait avancer, jamais un envoi.
/** Jusqu'où la conversation est lue, après une lecture de plus ; jamais en arrière. */
export function readUpTo(current: string | null, read: readonly ChatMessage[]): string | null {
  const newest = newestCreatedAt(read);
  return newest === null || (current !== null && current > newest) ? current : newest;
}

/** Ce que la relecture demande : les messages venus après cette date (`after`). La fin de ce qui est lu, ou, tant que le dernier
 * message est tout récent, la date de la dernière réponse du serveur (`syncedAt`, prise 10 s en arrière) : un message enregistré
 * un peu avant lui, mais visible un peu après, n'est pas sauté. Rien de lu : null, la relecture rend toute la fin. */
export function pollAfter(readTo: string | null, syncedAt: string | null): string | null {
  if (readTo === null || syncedAt === null) return readTo;
  return Date.parse(syncedAt) < Date.parse(readTo) ? syncedAt : readTo;
}

/** Les messages d'une relecture qui ne sont pas encore à l'écran (elle peut en rendre de déjà connus : ceux qui ont changé
 * viennent à part, `changed`). */
export function notShownYet(shown: readonly ChatMessage[], read: readonly ChatMessage[]): ChatMessage[] {
  const known = new Set(shown.map((message) => message.id));
  return read.filter((message) => !known.has(message.id));
}

/** Un message de l'autre membre est arrivé : à marquer comme lu. */
export function hasNewFromOther(before: readonly ChatMessage[], after: readonly ChatMessage[]): boolean {
  const known = new Set(before.map((message) => message.id));
  return after.some((message) => !message.mine && !known.has(message.id));
}

/** Réponse de GET /api/messages/status : un serveur plus ancien, ou une
 * réponse illisible, valent « messagerie indisponible » (l'entrée est cachée).
 * `push` (lot notifications) : vrai seulement si le serveur le dit
 * exactement ; absent (serveur plus ancien) ou illisible, les notifications
 * ne sont jamais proposées. */
export function readMessagesStatus(body: unknown): MessagesStatus {
  if (typeof body !== "object" || body === null) return { enabled: false, unreadCount: 0, push: false, actions: false, reactions: false, reactionEmojis: false, activityPush: false };
  const { enabled, unreadCount, push, actions, reactions, reactionEmojis, unsend, activityPush } = body as Record<string, unknown>;
  const count = typeof unreadCount === "number" && Number.isInteger(unreadCount) && unreadCount > 0 ? unreadCount : 0;
  // `activityPush` (lot « découverte ») : vrai seulement si le serveur le dit exactement, avec ou sans la messagerie.
  const activity = activityPush === true;
  // `actions` (lot « messages, plus de confort ») : comme `push`, vrai seulement si le serveur le dit exactement.
  // `reactions` (lot réactions, 0060) : de même, et seulement avec les actions (la route des réactions en fait partie) ;
  // absent ou faux, seul le cœur est proposé, comme avant. `reactionEmojis` (le « + », 0061) : de même, avec les six.
  const six = actions === true && reactions === true;
  return enabled === true
    ? { enabled: true, unreadCount: count, push: push === true, actions: actions === true, reactions: six, reactionEmojis: six && reactionEmojis === true, unsend: actions === true && unsend === true, activityPush: activity }
    : { enabled: false, unreadCount: 0, push: false, actions: false, reactions: false, reactionEmojis: false, activityPush: activity };
}

/** Pastille de l'onglet Activité : les notifications non lues seulement.
 * Croquis 21 (validé par le fondateur le 15 décembre 2026, comme Instagram),
 * puis croquis 53 (16 décembre 2026) : les messages non lus ont leur propre
 * compteur, sur l'onglet Messages, au milieu de la barre du bas ; l'onglet
 * Activité ne montre plus que les notifications et ne les compte plus (une
 * pastille sans rien de nouveau à l'intérieur tromperait). Le second
 * paramètre, ignoré, reste pour les barres qui le passent encore. */
export function activityUnread(notifications: number, _messages?: MessagesStatus): number {
  return notifications;
}

/** Libellé du compteur de l'onglet Messages (« 3 », « 99+ »), ou null. */
export function unreadBadge(count: number): string | null {
  if (count <= 0) return null;
  return count > 99 ? "99+" : String(count);
}

/** L'entrée des messages (croquis 53, 16 décembre 2026 : l'onglet Messages, au
 * milieu de la barre du bas ; avant, l'icône en haut à droite du Fil et du
 * Spotter, et plus tôt une ligne de l'Activité) : son libellé lu par VoiceOver
 * (« Messages, 3 non lus ») et son compteur ; null tant que la messagerie
 * n'est pas connue comme disponible (l'onglet dit alors « Messages », sans
 * compteur ; il n'est caché que d'après lib/messages-tab.ts). */
export function messagesEntry(status: MessagesStatus): { label: string; badge: string | null } | null {
  if (!status.enabled) return null;
  return { label: t.messages.entryLabel(status.unreadCount), badge: unreadBadge(status.unreadCount) };
}

/** Aperçu d'une conversation dans la liste. */
export function conversationPreview(summary: ConversationSummary): string {
  const last = summary.lastMessage;
  if (summary.state === "invitation_sent" && (!last || last.mine)) return t.messages.previewInvitationSent;
  if (!last) return "";
  if (last.hidden) return t.messages.hiddenMessage;
  // Lot « messages, plus de confort » : jamais le contenu d'un message supprimé, ni rien d'une publication.
  if (last.deleted) return t.messageActions.deleted;
  const text = last.text ?? (last.hasWish ? t.messages.previewWish : last.hasPost ? t.messageActions.previewPost : "");
  return last.mine ? t.messages.previewMine(text) : text;
}

/** Ce que la personne peut faire sous la conversation : écrire, ou une explication. */
export function canWrite(mode: ConversationSendMode): boolean {
  return mode === "direct" || mode === "invitation";
}

/** Phrase sous la conversation quand il n'est pas (ou plus) possible d'écrire,
 * ou qu'il faut prévenir (invitation). null : rien à dire. */
export function composerNotice(mode: ConversationSendMode, otherName: string): string | null {
  switch (mode) {
    case "invitation":
      return t.messages.invitationNotice(otherName);
    case "waiting":
      return t.messages.waitingNotice(otherName);
    case "not_allowed":
      return t.messages.notAllowedNotice(otherName);
    case "answer":
      return t.messages.answerNotice(otherName);
    default:
      return null;
  }
}

/** Un message peut partir : un texte non vide, ou une envie jointe. */
export function canSend(text: string, wishId: string | null, maxLength: number): boolean {
  const trimmed = text.trim();
  return (trimmed.length > 0 || wishId !== null) && trimmed.length <= maxLength;
}

/** Deux mots proches, accents et majuscules mis à part : au plus une faute (une lettre changée, ajoutée, retirée, ou deux
 * voisines inversées) pour deux lettres. « mercu » et « merci », « coeur » et « cœur », « koi » et « quoi » : oui ; « Oui »
 * et « Non » : non. */
function closeWords(a: string, b: string): boolean {
  const [from, to] = [a, b].map((word) => word.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase());
  const faults: number[][] = [];
  for (let i = 0; i <= from.length; i += 1) {
    faults[i] = [i];
    for (let j = 1; j <= to.length; j += 1) {
      if (i === 0) faults[i][j] = j;
      else faults[i][j] = Math.min(faults[i - 1][j] + 1, faults[i][j - 1] + 1, faults[i - 1][j - 1] + (from[i - 1] === to[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && from[i - 1] === to[j - 2] && from[i - 2] === to[j - 1]) faults[i][j] = Math.min(faults[i][j], faults[i - 2][j - 2] + 1);
    }
  }
  return faults[from.length][to.length] <= Math.floor(Math.max(a.length, b.length) / 2);
}

/** Les mots de deux textes, si seul le dernier peut différer ; sinon null. */
function lastWords(before: string, after: string): [string, string] | null {
  const [was, now] = [before.trim().split(/\s+/), after.trim().split(/\s+/)];
  const same = was.length === now.length && was.slice(0, -1).every((word, i) => word === now[i]);
  return same ? [was[was.length - 1], now[now.length - 1]] : null;
}

/** Curseur seul à la fin, le champ passe d'un coup de `before` à `after` : est-ce la correction d'iOS ? Seul le dernier mot
 * change, pour un mot proche. `key` : ce qu'iOS a annoncé juste avant (onKeyPress), le mot qu'il pose, ou la touche. Une
 * lettre tapée, ou effacée (« Backspace »), n'est jamais une correction. Un mot seulement prolongé est une suite, sauf si
 * iOS a annoncé plus de lettres qu'il n'en ajoute : il en a donc réécrit. */
export function isAutoCorrection(before: string, after: string, key: string | null = null): boolean {
  const words = lastWords(before, after);
  if (words === null || words[0] === "" || key === "Backspace") return false;
  const [was, now] = words;
  const announced = key?.trim() ?? "";
  if (announced.length === 1 && announced !== now) return false;
  if (now.startsWith(was) && !(now.endsWith(announced) && announced.length > now.length - was.length)) return false;
  return closeWords(was, now);
}

/** Ce qui reste du champ (`current`) quand le message `sent` est parti : rien s'il n'a pas changé ; la suite seule s'il
 * commence par ce message, même collée à son dernier mot (« tu viens » parti, « tu viensheu » dans le champ : « heu ») ;
 * tel quel s'il dit autre chose. Ce qui a été écrit pendant l'envoi n'est jamais perdu.
 * `shown` : ce que ce message montre dans le champ quand iOS l'a corrigé au toucher du bouton (composerField) ; essayé
 * d'abord. Une correction qui n'a pas été vue ne se devine plus ici : « À demainok » passait pour « À demainn » corrigé, et
 * « ok » se perdait. Dans le doute, tout reste. */
export function draftAfterSend(current: string, sent: string, shown: string = sent): string {
  const written = current.trimStart();
  for (const text of [shown.trim(), sent.trim()]) {
    if (current.trim() === text) return "";
    if (text !== "" && written.startsWith(text)) return written.slice(text.length).trimStart();
  }
  // Le même message aux espaces près.
  const words = lastWords(sent, current);
  return words !== null && words[0] !== "" && words[1].startsWith(words[0]) ? words[1].slice(words[0].length) : current;
}

/** Une sélection du champ ; le curseur seul : `start` et `end` égaux. */
type FieldSelection = { start: number; end: number };

/** La même sélection comptée depuis l'autre bout du texte, sans en sortir. */
function fromOtherEnd(length: number, { start, end }: FieldSelection): FieldSelection {
  const flip = (at: number) => Math.min(length, Math.max(0, length - at));
  return { start: flip(start), end: flip(end) };
}

/** Après qu'un message a quitté le champ dès le toucher : le temps pendant lequel iOS peut encore l'annoncer (le même message
 * retapé en entier demande plus longtemps). */
const ECHO_MS = 600;

/** Le champ d'une conversation, suivi à chaque événement d'iOS sans attendre l'affichage : son texte, son curseur et, le
 * temps d'un envoi, ce que le message en train de partir y montre. iOS pose sa correction automatique au toucher du bouton
 * d'envoi, avant la première lettre de la suite : le champ passe d'un coup du texte parti au texte corrigé, le curseur
 * restant seul à la fin. Là, une frappe ne peut qu'ajouter ou effacer à la fin ; un mot réécrit d'un coup vient donc d'iOS.
 * Seul ce changement-là, fait sur le texte parti lui-même, est retenu ; dans le doute, le texte reste.
 * Le curseur est compté depuis la fin : ni une lettre tapée, ni le message retiré du début ne l'y déplacent. iOS n'annonce
 * pas ceux que l'app provoque ; tant qu'il n'a rien annoncé, le curseur est à la fin.
 * Limites acceptées : sans l'annonce du mot entier, une correction qui ne fait que le prolonger (« Oui bonjou », « Oui
 * bonjour ») ne se distingue pas d'une suite, « r » reste ; une proposition du clavier touchée pendant l'envoi, proche du
 * dernier mot, part avec le message ; une correction qui coupe le mot en deux, ou très éloignée, laisse le texte entier. */
export function composerField(initial: string, now: () => number = Date.now) {
  let text = initial;
  let caret: FieldSelection = { start: 0, end: 0 };
  let key: string | null = null;
  // Le texte d'avant, quand le dernier changement est une correction d'iOS.
  let corrected: string | null = null;
  // Le dernier message envoyé, et ce qu'il montre dans le champ ; remplacé à l'envoi suivant.
  let leaving: { sent: string; shown: string } | null = null;
  // Un message qui vient de quitter le champ dès le toucher (lib/outbox.ts) : jusqu'à cette heure, iOS peut encore l'annoncer.
  let echoUntil = -Infinity;
  /** Le champ vient d'être vidé, et iOS annonce encore le message parti : sa correction automatique, posée au toucher du bouton,
   * ou la lettre tapée avant que le champ se vide. Ce qui en reste ; null : autre chose, du nouveau. */
  const echo = (next: string): string | null => {
    if (leaving === null || now() > echoUntil) return null;
    // Une seule lettre tapée dans le champ vide : la suite commence (« ok » parti, « o » tapé).
    const typed = key !== null && next === key && [...next].length === 1 && next.toLowerCase() !== leaving.sent.toLowerCase();
    if (typed) return null;
    const left = draftAfterSend(next, leaving.sent, leaving.shown);
    if (left !== next) return left;
    if (!isAutoCorrection(leaving.sent, next, key)) return null;
    leaving = { sent: leaving.sent, shown: next };
    return "";
  };
  return {
    /** Une touche (onKeyPress : iOS l'envoie avant onChangeText, sauf pour un texte collé). */
    pressed(name: string): void {
      key = name;
    },
    /** Le texte a changé (onChangeText) ; ce que le champ doit montrer. */
    changed(next: string): string {
      const left = echo(next);
      if (left !== null) {
        [text, caret, key, corrected] = [left, { start: 0, end: 0 }, null, null];
        return text;
      }
      echoUntil = -Infinity;
      corrected = caret.start === 0 && caret.end === 0 && isAutoCorrection(text, next, key) ? text : null;
      if (leaving !== null && corrected === leaving.sent) leaving = { sent: leaving.sent, shown: next };
      // Un mot corrigé après le curseur : c'est depuis le début que sa place n'a pas changé.
      const at = fromOtherEnd(text.length, caret);
      if (!next.endsWith(text.slice(at.end)) && next.startsWith(text.slice(0, at.end))) caret = fromOtherEnd(next.length, at);
      text = next;
      key = null;
      return text;
    },
    /** Le curseur a bougé (onSelectionChange : iOS l'envoie après onChangeText). */
    selected(selection: FieldSelection): void {
      caret = fromOtherEnd(text.length, selection);
    },
    /** Ce message part ; la correction a pu arriver juste avant, l'écran pas encore redessiné. */
    sending(sent: string): void {
      leaving = { sent, shown: corrected === sent ? text : sent };
    },
    /** Ce message part et quitte le champ aussitôt (lib/outbox.ts) : ce qui y reste. */
    leave(sent: string): string {
      this.sending(sent);
      echoUntil = now() + ECHO_MS;
      return this.removeSent(sent);
    },
    /** Ce que ce message montre dans le champ. */
    shown: (sent: string): string => leaving?.shown ?? sent,
    /** Ce message quitte le champ : ce qui y reste. */
    removeSent(sent: string): string {
      text = draftAfterSend(text, sent, leaving?.shown);
      caret = { start: Math.min(caret.start, text.length), end: Math.min(caret.end, text.length) };
      return text;
    },
    /** La place du curseur dans le texte du champ. */
    caret: (): FieldSelection => fromOtherEnd(text.length, caret),
  };
}

/** Nature de la carte jointe au message en cours : une de vos Envies (par
 * défaut), une envie d'une collection de la personne (« En parler »), ou une
 * proposition d'une de vos recherches (« Envoyer à un ami », écran Résultat). */
export type AttachedKind = "wish" | "collectionItem" | "match" | "post";

/** La carte telle que POST /api/messages l'attend (une seule à la fois).
 * `post` (lot « messages, plus de confort ») : une publication du fil. */
export function attachmentFor(card: { id: string; kind?: AttachedKind } | null): Pick<SendMessageRequest, "wishId" | "collectionItemId" | "matchId" | "postId"> {
  if (!card) return {};
  if (card.kind === "collectionItem") return { collectionItemId: card.id };
  if (card.kind === "match") return { matchId: card.id };
  if (card.kind === "post") return { postId: card.id };
  return { wishId: card.id };
}

/** Ce qui s'affiche au-dessus du champ pour la carte jointe, et son bouton « retirer ». */
export function attachedLabels(card: { title: string; kind?: AttachedKind; tryon?: boolean }): { title: string; remove: string } {
  if (card.kind === "post") return { title: card.tryon ? `${card.title}, ${tryonText.post.aiImage}` : card.title, remove: t.messageActions.removePost };
  return card.kind === "match"
    ? { title: t.messages.attachedPiece(card.title), remove: t.messages.removePiece }
    : { title: t.messages.attachedWish(card.title), remove: t.messages.removeWish };
}

/** Prix de la carte d'une envie, ou null. */
export function wishCardPrice(card: Pick<MessageWishCard, "priceMin" | "currency">, locale: Locale): string | null {
  return card.priceMin === null ? null : formatPrice(card.priceMin, card.currency, locale);
}

// ---- Disponibilité et non-lus, partagés entre les écrans ----

let current: MessagesStatus = { enabled: false, unreadCount: 0, push: false, actions: false, reactions: false, reactionEmojis: false, activityPush: false };
const listeners = new Set<(status: MessagesStatus) => void>();

export function messagesStatus(): MessagesStatus {
  return current;
}

/** Nouvel état lu sur le serveur : les écrans abonnés sont prévenus s'il change. */
export function setMessagesStatus(next: MessagesStatus): void {
  if (
    next.enabled === current.enabled &&
    next.unreadCount === current.unreadCount &&
    (next.push === true) === (current.push === true) &&
    (next.actions === true) === (current.actions === true) &&
    (next.reactions === true) === (current.reactions === true) &&
    (next.reactionEmojis === true) === (current.reactionEmojis === true) &&
    (next.unsend === true) === (current.unsend === true) &&
    (next.activityPush === true) === (current.activityPush === true)
  )
    return;
  current = next;
  for (const listener of listeners) listener(current);
}

export function onMessagesStatus(listener: (status: MessagesStatus) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
