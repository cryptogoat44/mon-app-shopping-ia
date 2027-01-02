import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Platform, Pressable, Text, View, useWindowDimensions } from "react-native";
import { COMMENT_COUNTER_FROM, COMMENT_MAX_LENGTH, type PostComment, type PublicProfile } from "@monapp/shared-types";
import { ApiError, createComment, deleteComment, fetchComments, fetchReplies, likeComment, removeMyMention, searchUsers } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { useToast, useToastKeepClear } from "@/lib/toast-context";
import { timeAgo, timeAgoSpoken } from "@/lib/format";
import { useNow } from "@/lib/use-clock";
import { confirmDestructive } from "@/lib/confirm";
import type { MenuAction } from "@/lib/native-menus";
import {
  MENTION_SEARCH_DELAY_MS,
  NO_REPLIES,
  appendPage,
  applyMention,
  hasThreadFields,
  likeButtonLabel,
  mentionSuggestions,
  mentionTokenAt,
  mentionsViewer,
  optimisticLikeCount,
  repliesNeedLoading,
  rootIdOf,
  showsViewReplies,
  withCreatedComment,
  withLike,
  withReplyCount,
  withoutComment,
  withoutViewerMention,
  type RepliesState,
} from "@/lib/comment-threads";
import { color, font, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { getActiveLocale, t } from "@/i18n";
import { CloseIcon, HeartIcon, MoreIcon } from "@/components/icons";
import { ErrorMessage } from "@/components/error-message";
import { LoadFailure } from "@/components/load-failure";
import { MentionText } from "@/components/mention-text";
import { TextField } from "@/components/text-field";
import { Button } from "@/components/button";
import { SectionTitle } from "@/components/section-title";
import { Skeleton } from "@/components/skeleton";
import { ActionContextMenu, ActionMenu } from "@/components/action-menu";
import { useReportBlock } from "@/components/report-block-menu";
import { pressedStyle, withPressed } from "@/theme/pressed";
import { themedStyles } from "@/theme/themed-styles";
import { Avatar } from "@/components/avatar";
import { rowWidth } from "@/lib/cell-width";
import { ACCESSIBILITY_TEXT_SCALE_FROM } from "@/lib/text-fit";

/** Un commentaire (styles `comment`, `replies`, `more`) : sa photo (24 pt pour une réponse, en retrait de 42 pt), les deux
 * écarts de 10 pt autour du texte, et la zone de 44 pt du « ••• ». */
const COMMENT_GAP = 10;
const REPLIES_INDENT = 42;

// Commentaires d'une publication (Lot F, section 5.A) : ordre
// chronologique ; compteur de caractères visible seulement à partir de 900,
// saisie bloquée à 1 000 ; suppression de son commentaire (ou de n'importe
// lequel sous sa propre publication) ; « ··· » pour signaler ou bloquer.
//
// Lot « vie sociale » (migration 0046) : un fil. Sous chaque commentaire, un
// cœur avec son nombre, « Répondre » et « Voir les n réponses » ; les
// réponses, chargées à la demande, sont décalées d'un cran (un seul niveau).
// Le champ de saisie dit à qui l'on répond et propose des membres quand le
// mot en cours commence par « @ ». Un « @pseudo » n'est un lien que si le
// serveur a retenu la mention. Sans la migration, le serveur rend la liste à
// plat d'avant : ni cœur, ni « Répondre », ni suggestions.
// Charte d'homogénéité (16 décembre 2026 ; croquis 24 « Publication » : « le même menu partout : profils,
// commentaires… ») : le « ••• » d'un commentaire est le menu d'iOS (R2 : Répondre, Retirer ma mention, Signaler ›,
// Bloquer en rouge ; Supprimer pour le sien), le même que l'appui long sur le commentaire (R4), que VoiceOver garde ;
// supprimer demande d'abord, au centre (R3) ; le champ est le champ commun, sur plusieurs lignes (R8), avec
// « Publier » (le bouton commun, sa roue pendant l'envoi : R9, R25) ; le message flottant ne le couvre jamais (R10) ;
// chargement en silhouettes, échec avec « Réessayer » (R16, R25) ; 16 pt de marge (R19).
/** Charte d'homogénéité (R6, 16 décembre 2026) : un commentaire commencé n'est jamais perdu par le geste de retour (qui
 * part de n'importe où sur la publication à partir d'iOS 26, lot 6, lib/back-gesture.ts) ; son texte est gardé pour ce
 * membre et cette publication, le temps que l'app reste ouverte (comme le brouillon d'une conversation), et retrouvé au
 * retour. Jamais écrit sur le téléphone. */
const commentDrafts = new Map<string, string>();

export function CommentsSection({
  postId,
  viewerId,
  onChanged,
  onOpenProfile,
}: {
  postId: string;
  viewerId: string | undefined;
  /** Un commentaire a été ajouté ou retiré : l'écran relit le nombre de commentaires auprès du serveur. */
  onChanged?: () => void;
  onOpenProfile?: (userId: string) => void;
}) {
  const { showToast } = useToast();
  // Retours du build 12 dans le simulateur (point 41, 17 décembre 2026) : la largeur du texte d'un commentaire dans le
  // menu d'appui long d'iOS, calculée dès le premier rendu (lib/cell-width.ts : la ligne de la publication, 480 pt au
  // plus, ses marges de 16 pt, moins la photo, les écarts et le « ••• », compté entier : jamais plus large que la case,
  // que SwiftUI élargit ensuite à sa place). Sans elle, un long commentaire pouvait sortir de l'écran.
  const { width: windowWidth, fontScale } = useWindowDimensions();
  const largeText = fontScale >= ACCESSIBILITY_TEXT_SCALE_FROM;
  const commentWidth = (isReply: boolean) => rowWidth(windowWidth, { beside: (isReply ? REPLIES_INDENT + 24 : 32) + 2 * COMMENT_GAP + size.touchTarget });
  const { profile } = useAuth();
  // Relecture finale du lot 7, puis point 74 des retours du build 12 : l'heure de l'horloge commune (lib/use-clock.ts,
  // useNow), pour que « il y a 5 min » de chaque commentaire suive le temps (la liste compilée gardait sinon le texte de
  // son premier affichage) : à la minute tant que l'écran est au premier plan, au retour sur l'écran et sur l'app.
  const now = useNow();
  // Le profil ne donne le réglage des mentions que si le serveur a la migration 0046.
  const mentionsOn = profile?.mentionsFrom !== undefined;
  const [comments, setComments] = useState<PostComment[] | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [replies, setReplies] = useState<Record<string, RepliesState>>({});
  const [loadError, setLoadError] = useState(false);
  const [replyTo, setReplyTo] = useState<{ targetId: string; rootId: string; name: string } | null>(null);
  const reportBlock = useReportBlock();

  const load = useCallback(async () => {
    setLoadError(false);
    try {
      const page = await fetchComments(postId);
      setComments(page.comments);
      setNextCursor(page.nextCursor);
      setReplies({});
    } catch {
      setLoadError(true);
    }
  }, [postId]);

  useEffect(() => {
    load();
  }, [load]);

  async function loadMore() {
    if (!nextCursor) return;
    try {
      const page = await fetchComments(postId, nextCursor);
      setComments((prev) => appendPage(prev ?? [], page.comments));
      setNextCursor(page.nextCursor);
    } catch {
      showToast(t.comments.loadError);
    }
  }

  /** Charge les réponses d'un commentaire : la première page, ou la suivante. */
  async function loadReplies(rootId: string, more = false) {
    const before = replies[rootId] ?? NO_REPLIES;
    if (before.loading) return;
    setReplies((prev) => ({ ...prev, [rootId]: { ...(prev[rootId] ?? NO_REPLIES), loading: true, failed: false } }));
    // Lot 7 (fluidité, audit du 18 décembre 2026) : la page demandée, choisie avant le `try` (le compilateur React y refuse
    // ce choix).
    const cursor = more ? (before.nextCursor ?? undefined) : undefined;
    try {
      const page = await fetchReplies(rootId, cursor);
      setReplies((prev) => {
        const shown = more ? (prev[rootId]?.items ?? []) : [];
        return { ...prev, [rootId]: { items: appendPage(shown, page.comments), nextCursor: page.nextCursor, open: true, loading: false, failed: false } };
      });
    } catch {
      setReplies((prev) => ({ ...prev, [rootId]: { ...(prev[rootId] ?? NO_REPLIES), loading: false, failed: true } }));
    }
  }

  function hideReplies(rootId: string) {
    setReplies((prev) => ({ ...prev, [rootId]: { ...(prev[rootId] ?? NO_REPLIES), open: false } }));
  }

  /** Le commentaire écrit (CommentComposer) : publié, puis posé à sa place dans le fil. En échec, l'erreur est rendue au champ. */
  async function publish(body: string) {
    const created = await createComment(postId, body, replyTo?.targetId);
    const rootId = created.parentId ?? null;
    if (rootId !== null && repliesNeedLoading(replies, rootId)) {
      // Réponses pas encore affichées : on les charge, la nouvelle en fait partie.
      setComments((prev) => withReplyCount(prev ?? [], rootId, 1));
      void loadReplies(rootId);
    } else {
      const next = withCreatedComment(comments ?? [], replies, created);
      setComments(next.comments);
      setReplies(next.replies);
    }
    setReplyTo(null);
    onChanged?.();
  }

  function remove(comment: PostComment) {
    const next = withoutComment(comments ?? [], replies, comment);
    setComments(next.comments);
    setReplies(next.replies);
    if (replyTo && (replyTo.targetId === comment.id || replyTo.rootId === comment.id)) setReplyTo(null);
    onChanged?.();
  }

  /** « Supprimer » : la question au centre (R3) ; seul le bouton rouge supprime. */
  function askDelete(comment: PostComment) {
    confirmDestructive({ title: t.comments.deleteConfirm, confirmLabel: t.comments.delete, onConfirm: () => void handleDelete(comment) });
  }

  async function handleDelete(comment: PostComment) {
    try {
      await deleteComment(comment.id);
      remove(comment);
      showToast(t.comments.deleted);
    } catch (e) {
      showToast(e instanceof ApiError ? e.message : t.comments.error);
    }
  }

  /** Remplace un commentaire (d'origine ou réponse) là où il est affiché. */
  function patch(comment: PostComment, change: (list: readonly PostComment[]) => PostComment[]) {
    const rootId = rootIdOf(comment);
    if (rootId === comment.id) {
      setComments((prev) => change(prev ?? []));
      return;
    }
    setReplies((prev) => {
      const thread = prev[rootId];
      return thread ? { ...prev, [rootId]: { ...thread, items: change(thread.items) } } : prev;
    });
  }

  // Le cœur bouge tout de suite ; si le serveur refuse, il revient à son état.
  async function toggleLike(comment: PostComment) {
    const liked = comment.viewerHasLiked !== true;
    const before = { liked: comment.viewerHasLiked === true, count: comment.likeCount ?? 0 };
    patch(comment, (list) => withLike(list, comment.id, liked, optimisticLikeCount(comment, liked)));
    try {
      const result = await likeComment(comment.id, liked);
      patch(comment, (list) => withLike(list, comment.id, result.viewerHasLiked, result.likeCount));
    } catch (e) {
      patch(comment, (list) => withLike(list, comment.id, before.liked, before.count));
      showToast(e instanceof ApiError && e.status === 429 ? e.message : t.commentThreads.likeError);
    }
  }

  async function handleRemoveMention(comment: PostComment) {
    if (!viewerId) return;
    try {
      await removeMyMention(comment.id);
      patch(comment, (list) => list.map((item) => (item.id === comment.id ? withoutViewerMention(item, viewerId) : item)));
      showToast(t.commentThreads.mentionRemoved);
    } catch {
      showToast(t.commentThreads.mentionRemoveError);
    }
  }

  /** Le menu d'un commentaire (« ••• » et appui long) : Répondre, Supprimer (le sien, ou sous sa publication), puis,
   * pour celui d'un autre, Retirer ma mention, Signaler › et Bloquer. */
  function commentActions(comment: PostComment): MenuAction[] {
    const actions: MenuAction[] = [];
    if (hasThreadFields(comment)) {
      actions.push({ key: "reply", label: t.commentThreads.reply, onPress: () => setReplyTo({ targetId: comment.id, rootId: rootIdOf(comment), name: comment.author.displayName }) });
    }
    if (comment.canDelete) actions.push({ key: "delete", label: t.comments.delete, systemImage: "trash", destructive: true, onPress: () => askDelete(comment) });
    if (comment.author.id !== viewerId) {
      const menuMentionsMe = mentionsViewer(comment, viewerId);
      actions.push(
        ...reportBlock.actionsFor(
          { userId: comment.author.id, commentId: comment.id },
          {
            name: comment.author.displayName,
            extraAction: menuMentionsMe ? { label: t.commentThreads.removeMyMention, onPress: () => void handleRemoveMention(comment) } : undefined,
            onBlocked: () => {
              // Ses commentaires, ses réponses et les réponses qu'on lui a faites
              // disparaissent : le serveur rend le fil tel qu'il est maintenant.
              setReplyTo(null);
              void load();
              onChanged?.();
            },
            onReported: () => remove(comment),
          }
        )
      );
    }
    return actions;
  }

  function renderComment(comment: PostComment, isReply: boolean) {
    const threaded = hasThreadFields(comment);
    const liked = comment.viewerHasLiked === true;
    const likeCount = comment.likeCount ?? 0;
    const actions = commentActions(comment);
    return (
      <View key={comment.id} style={[styles.comment, isReply ? styles.reply : null]}>
        <Pressable
          onPress={() => onOpenProfile?.(comment.author.id)}
          disabled={!onOpenProfile || comment.author.id === viewerId}
          style={withPressed()}
          accessibilityRole="link"
          accessibilityLabel={t.common.viewProfile(comment.author.displayName)}
        >
          <Avatar uri={comment.author.avatarUrl} userId={comment.author.id} displayName={comment.author.displayName} username={comment.author.username} size={isReply ? 24 : 32} />
        </Pressable>
        {/* L'appui long sur le commentaire : le même menu que son « ••• » (R4), à la largeur calculée (point 41). */}
        <View style={styles.commentBody}>
          <ActionContextMenu actions={actions} width={commentWidth(isReply)}>
            {(menu) => (
              <Pressable {...menu} accessible={false} style={styles.commentPress}>
                <Text style={styles.commentText}>
                  <Text style={styles.commentAuthor}>{comment.author.displayName} </Text>
                  <MentionText body={comment.body} mentions={comment.mentions} onOpenProfile={onOpenProfile} />
                </Text>
                {/* Recette dans le simulateur (retours du fondateur sur le build 11, point 31, 17 décembre 2026) : « Supprimer »
                    passait seul à la ligne sous le commentaire. La rangée tient sur UNE ligne, comme sous un commentaire
                    d'Instagram : l'heure, le cœur et « Répondre » ; « Supprimer » (le sien, ou sous sa publication) est dans le
                    « ••• » et l'appui long (R2, R4), avec l'alerte au centre (R3). Aux tailles d'accessibilité, l'heure prend sa
                    propre ligne, entière ; le cœur et « Répondre » suivent dessous. */}
                <View style={[styles.commentMeta, largeText ? styles.commentMetaLarge : null]}>
                  <Text style={[styles.time, largeText ? styles.metaTimeLarge : styles.metaTime]} numberOfLines={largeText ? undefined : 1} accessibilityLabel={timeAgoSpoken(comment.createdAt, getActiveLocale(), now)}>
                    {timeAgo(comment.createdAt, getActiveLocale(), now)}
                  </Text>
                  {threaded ? (
                    <>
                      <Pressable
                        onPress={() => void toggleLike(comment)}
                        style={({ pressed }) => [styles.like, pressed ? pressedStyle : null]}
                        accessibilityRole="button"
                        accessibilityLabel={likeButtonLabel(liked, likeCount)}
                        accessibilityState={{ selected: liked }}
                        aria-pressed={liked}
                        testID="aimer-commentaire"
                      >
                        <HeartIcon size={15} filled={liked} tint={liked ? color.signeMot : color.acier} />
                        {likeCount > 0 ? <Text style={styles.time}>{likeCount}</Text> : null}
                      </Pressable>
                      <Pressable
                        onPress={() => setReplyTo({ targetId: comment.id, rootId: rootIdOf(comment), name: comment.author.displayName })}
                        style={withPressed(styles.metaButton)}
                        accessibilityRole="button"
                        // « Répondre à Marie » : le rotor et la Commande vocale disent à quel commentaire (analyse
                        // VoiceOver du 16 décembre 2026 ; le mot visible reste au début du nom).
                        accessibilityLabel={t.commentThreads.replyLabel(comment.author.displayName)}
                        testID="repondre-commentaire"
                      >
                        <Text style={styles.metaAction}>{t.commentThreads.reply}</Text>
                      </Pressable>
                    </>
                  ) : null}
                </View>
              </Pressable>
            )}
          </ActionContextMenu>
        </View>
        {/* « ••• » : le menu d'iOS accroché au bouton (R2), dans sa zone de 44 pt. */}
        <ActionMenu label={t.comments.more} actions={actions} style={styles.more}>
          <MoreIcon size={20} tint={color.acier} />
        </ActionMenu>
      </View>
    );
  }

  function renderReplies(comment: PostComment) {
    const thread = replies[comment.id] ?? NO_REPLIES;
    if ((comment.replyCount ?? 0) === 0 && thread.items.length === 0) return null;
    return (
      <View key={`${comment.id}-reponses`} style={[styles.replies, largeText ? styles.repliesLarge : null]}>
        {thread.open ? thread.items.map((reply) => renderComment(reply, true)) : null}
        {thread.failed ? (
          <Pressable onPress={() => void loadReplies(comment.id, thread.open)} style={withPressed(styles.metaButton)} accessibilityRole="button">
            <ErrorMessage style={styles.message}>{t.commentThreads.repliesLoadError}</ErrorMessage>
          </Pressable>
        ) : null}
        {thread.loading ? <ActivityIndicator color={color.encre} style={styles.repliesLoader} accessibilityLabel={t.commentThreads.showReplies(comment.replyCount ?? 0)} /> : null}
        {showsViewReplies(comment, thread) && !thread.loading ? (
          <Pressable
            onPress={() => (thread.items.length > 0 ? setReplies((prev) => ({ ...prev, [comment.id]: { ...thread, open: true } })) : void loadReplies(comment.id))}
            style={withPressed(styles.metaButton)}
            accessibilityRole="button"
            testID="voir-reponses"
          >
            <Text style={styles.metaAction}>{t.commentThreads.showReplies(comment.replyCount ?? 0)}</Text>
          </Pressable>
        ) : null}
        {thread.open && thread.nextCursor && !thread.loading ? (
          <Pressable onPress={() => void loadReplies(comment.id, true)} style={withPressed(styles.metaButton)} accessibilityRole="button">
            <Text style={styles.metaAction}>{t.commentThreads.moreReplies}</Text>
          </Pressable>
        ) : null}
        {thread.open && thread.items.length > 0 ? (
          <Pressable onPress={() => hideReplies(comment.id)} style={withPressed(styles.metaButton)} accessibilityRole="button">
            <Text style={styles.metaAction}>{t.commentThreads.hideReplies}</Text>
          </Pressable>
        ) : null}
      </View>
    );
  }

  return (
    <View style={styles.section}>
      <SectionTitle title={t.comments.title} style={styles.title} />

      {/* R25 : pendant le chargement, des silhouettes de commentaires, jamais une roue seule. */}
      {comments === null && !loadError ? <CommentsSkeleton /> : null}
      {loadError ? <LoadFailure message={t.comments.loadError} onRetry={() => void load()} /> : null}
      {comments !== null && comments.length === 0 ? <Text style={styles.empty}>{t.comments.empty}</Text> : null}

      {(comments ?? []).flatMap((comment) => [renderComment(comment, false), renderReplies(comment)])}

      {nextCursor ? <Button variant="tertiary" label={t.comments.showMore} onPress={loadMore} style={styles.loadMore} /> : null}

      <CommentComposer postId={postId} viewerId={viewerId} mentionsOn={mentionsOn} replyTo={replyTo} onCancelReply={() => setReplyTo(null)} onPublish={publish} />
    </View>
  );
}

/** Le champ, ses suggestions de membres, « Publier », le compteur et l'erreur d'envoi.
 * Fluidité (30 décembre 2026) : à part, avec son texte. Avant, chaque lettre tapée redessinait tout le fil (photos, cœurs,
 * menus de chaque commentaire : 400 composants pour 12 lettres avec trois commentaires). */
function CommentComposer({
  postId,
  viewerId,
  mentionsOn,
  replyTo,
  onCancelReply,
  onPublish,
}: {
  postId: string;
  viewerId: string | undefined;
  mentionsOn: boolean;
  replyTo: { name: string } | null;
  onCancelReply: () => void;
  onPublish: (body: string) => Promise<void>;
}) {
  const { fontScale } = useWindowDimensions();
  const wideComposer = fontScale > 1.6;
  const draftKey = viewerId ? `${viewerId}:${postId}` : null;
  const [draft, setDraftText] = useState(() => (draftKey ? (commentDrafts.get(draftKey) ?? "") : ""));
  function setDraft(text: string) {
    setDraftText(text);
    if (!draftKey) return;
    if (text) commentDrafts.set(draftKey, text);
    else commentDrafts.delete(draftKey);
  }
  const [cursor, setCursor] = useState(0);
  const [suggestions, setSuggestions] = useState<PublicProfile[]>([]);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  // R10 : un message flottant (lien copié, commentaire supprimé, erreur) ne se pose jamais sur le champ ni « Publier ».
  const keepClear = useToastKeepClear();

  // Suggestions : seulement quand le mot en cours commence par « @ », après
  // une courte pause, et jamais la réponse d'une recherche déjà dépassée.
  const token = mentionsOn ? mentionTokenAt(draft, cursor) : null;
  const query = token?.query ?? null;
  useEffect(() => {
    if (query === null) {
      setSuggestions([]);
      return;
    }
    let current = true;
    const timer = setTimeout(() => {
      searchUsers(query)
        .then((results) => {
          if (current) setSuggestions(mentionSuggestions(results));
        })
        .catch(() => {
          if (current) setSuggestions([]);
        });
    }, MENTION_SEARCH_DELAY_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query]);

  function chooseSuggestion(username: string) {
    if (!token) return;
    const next = applyMention(draft, token, username);
    setDraft(next.text.slice(0, COMMENT_MAX_LENGTH));
    setCursor(Math.min(next.cursor, COMMENT_MAX_LENGTH));
    setSuggestions([]);
  }

  async function handleSend() {
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    setSendError(null);
    // Lot 7 (fluidité, audit du 18 décembre 2026) : plus de `finally` (une forme que le compilateur React refuse) ; l'erreur
    // ne relance rien, le bouton se libère aux mêmes moments.
    try {
      await onPublish(body);
      setDraft("");
      setCursor(0);
    } catch (e) {
      // La phrase du serveur (commentaire introuvable, trop de commentaires…), sinon la nôtre.
      setSendError(e instanceof ApiError ? e.message : t.comments.error);
    }
    setSending(false);
  }

  const showCounter = draft.length >= COMMENT_COUNTER_FROM;

  return (
    <>
      <View style={styles.composerBlock} ref={keepClear}>
        {replyTo ? (
          <View style={styles.replyingTo}>
            <Text style={styles.replyingToText} numberOfLines={1} accessibilityLiveRegion="polite">
              {t.commentThreads.replyingTo(replyTo.name)}
            </Text>
            <Pressable onPress={onCancelReply} style={withPressed(styles.cancelReply)} accessibilityRole="button" accessibilityLabel={t.commentThreads.cancelReply} testID="annuler-reponse">
              <CloseIcon size={14} tint={color.acier} />
            </Pressable>
          </View>
        ) : null}
        {suggestions.length > 0 && token ? (
          <View style={styles.suggestions} role="list" accessibilityLabel={t.commentThreads.suggestionsLabel}>
            {suggestions.map((person) => (
              <Pressable
                key={person.id}
                onPress={() => chooseSuggestion(person.username)}
                style={withPressed(styles.suggestion)}
                accessibilityRole="button"
                accessibilityLabel={t.commentThreads.suggestionLabel(person.displayName || person.username)}
                testID="suggestion-mention"
              >
                <Avatar uri={person.avatarUrl} userId={person.id} displayName={person.displayName} username={person.username} size={24} />
                <Text style={styles.suggestionName} numberOfLines={1}>
                  <Text style={styles.suggestionHandle}>@{person.username}</Text>
                  {person.displayName ? `  ${person.displayName}` : ""}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null}
        <View style={styles.composer}>
          {/* R8 : le champ commun, sur plusieurs lignes (il grandit depuis 52 pt). */}
          <TextField
            label={t.comments.placeholder}
            containerStyle={wideComposer ? styles.inputBoxLarge : styles.inputBox}
            value={draft}
            onChangeText={(text) => {
              setDraft(text);
              // Sur le site, le changement de sélection n'arrive pas toujours : par défaut, le curseur suit la fin du texte.
              setCursor(text.length);
            }}
            onSelectionChange={(event) => setCursor(event.nativeEvent.selection.end)}
            multiline
            // Le site part de deux lignes : une seule, comme sur l'iPhone.
            {...(Platform.OS === "web" ? { rows: 1 } : null)}
            maxLength={COMMENT_MAX_LENGTH}
            autoCapitalize="sentences"
            textContentType="none"
            accessibilityHint={mentionsOn ? t.commentThreads.mentionHint : undefined}
          />
          {/* « Publier » : le texte seul du bouton commun (44 pt) ; désactivé sans texte, sa roue pendant l'envoi. */}
          <Button variant="tertiary" label={t.comments.send} onPress={handleSend} loading={sending} disabled={!draft.trim()} style={styles.send} />
        </View>
      </View>
      {mentionsOn && draft.length === 0 ? <Text style={styles.hint}>{t.commentThreads.mentionHint}</Text> : null}
      {showCounter ? (
        <Text style={styles.counter} accessibilityLiveRegion="polite">
          {draft.length} / {COMMENT_MAX_LENGTH}
        </Text>
      ) : null}
      {sendError ? <ErrorMessage style={styles.message}>{sendError}</ErrorMessage> : null}
    </>
  );
}

/** Trois commentaires en silhouette (R25) : l'avatar, deux lignes. */
function CommentsSkeleton() {
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {[0, 1, 2].map((index) => (
        <View key={index} style={styles.comment}>
          <Skeleton style={styles.avatarSkeleton} />
          <View style={styles.commentBody}>
            <Skeleton style={{ width: "70%", height: 13, marginBottom: 6 }} />
            <Skeleton style={{ width: "35%", height: 11 }} />
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = themedStyles(() => ({
  // R19 : 16 pt de marge, comme la publication au-dessus.
  section: { paddingHorizontal: space.page },
  // Version 6 : le titre d'une partie, en Bodoni (components/section-title.tsx) ; la publication finit déjà par de l'air.
  title: { marginTop: space.sm, marginBottom: space.sm },
  message: { fontSize: font.caption, marginVertical: space.xs },
  empty: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier, marginBottom: space.sm },
  // 20 entre deux commentaires.
  comment: { flexDirection: "row", gap: 10, paddingVertical: 10 },
  reply: { paddingVertical: 6 },
  // Un seul cran de retrait : la largeur de l'avatar d'un commentaire et de son écart.
  // 8 entre le commentaire et « Voir la réponse », qui reste au sien ; 20 avant le suivant.
  replies: { marginLeft: 42, marginTop: -2, paddingBottom: 10 },
  repliesLarge: { marginTop: space.sm },
  repliesLoader: { alignSelf: "flex-start", marginVertical: space.sm },
  commentBody: { flex: 1 },
  commentPress: { alignSelf: "stretch" },
  avatarSkeleton: { width: 32, height: 32, borderRadius: radius.full },
  commentText: { fontSize: font.secondary, color: color.encre, lineHeight: lineHeight.secondary },
  commentAuthor: { fontWeight: weight.semibold },
  // Une seule ligne (point 31) : l'heure se coupe si la place manque ; le cœur et « Répondre » gardent leur largeur.
  commentMeta: { flexDirection: "row", alignItems: "center", gap: space.md, marginTop: 2, flexWrap: "nowrap" },
  time: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  metaTime: { flexShrink: 1 },
  commentMetaLarge: { flexWrap: "wrap" },
  metaTimeLarge: { width: "100%", flexShrink: 0 },
  metaAction: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, fontWeight: weight.semibold },
  // Cibles d'au moins 44 points par le remplissage (le site ignore « hitSlop »).
  // Le cœur : sa zone déborde de 15 de chaque côté, dans les 16 qui le séparent de l'heure et de « Répondre ».
  like: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 4, marginVertical: -12, paddingHorizontal: 15, marginHorizontal: -15 },
  metaButton: { minHeight: 44, justifyContent: "center", marginVertical: -12 },
  // « ••• » : sa zone de 44 pt, en haut à droite du commentaire, l'icône au bord de la colonne.
  more: { alignSelf: "flex-start", marginTop: -10, marginRight: -12 },
  loadMore: { alignSelf: "flex-start", marginLeft: -space.sm },
  composerBlock: { marginTop: space.md },
  replyingTo: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.sm },
  replyingToText: { flex: 1, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  cancelReply: { minHeight: 44, minWidth: 44, alignItems: "center", justifyContent: "center" },
  suggestions: { marginBottom: space.sm },
  suggestion: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: space.sm },
  suggestionName: { flex: 1, fontSize: font.secondary, color: color.acier },
  suggestionHandle: { color: color.encre, fontWeight: weight.semibold },
  composer: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-end", gap: space.xs },
  inputBox: { flex: 1, maxHeight: 160 },
  // Très grand texte : le champ prend toute la largeur et sa vraie hauteur, « Publier » passe dessous.
  inputBoxLarge: { width: "100%" },
  // « Publier » à côté du champ, à la hauteur de sa dernière ligne ; le mot finit sur la marge.
  send: { minHeight: size.field, marginLeft: "auto", marginRight: -space.sm },
  hint: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, marginTop: 4 },
  counter: { fontSize: font.caption, color: color.acier, textAlign: "right", marginTop: 4 },
}));
