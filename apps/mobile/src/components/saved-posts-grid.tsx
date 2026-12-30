import { useCallback, useEffect, useRef, useState } from "react";
import { FlatList, Pressable, Text, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import type { Post } from "@monapp/shared-types";
import { ApiError, fetchCollections, fetchSavedPosts, unsavePost } from "@/lib/api";
import { loadErrorMessage } from "@/lib/load-error";
import { loadsWithoutTap, nextEmptyStreak } from "@/lib/member-lists";
import { hasSeveralPhotos } from "@/lib/post-extras";
import { appendSavedPage, savedListEmptyText } from "@/lib/saved-posts";
import type { RefreshOutcome } from "@/lib/refresh-band";
import { sharePost } from "@/lib/share-post";
import { useToast } from "@/lib/toast-context";
import { useRemovalHidden, useRemovalSent, useUndoableRemoval } from "@/lib/use-undo-removal";
import type { MenuAction } from "@/lib/native-menus";
import { BookmarkIcon, PhotosIcon } from "@/components/icons";
import { SpotImage } from "@/components/spot-image";
import { TryonThumb, gridPostLabel } from "@/components/tryon-photo";
import { ImageUnavailable } from "@/components/image-unavailable";
import { ErrorMessage } from "@/components/error-message";
import { LoadFailure } from "@/components/load-failure";
import { PhotoEdge } from "@/components/photo-edge";
import { Button } from "@/components/button";
import { EmptyState, EMPTY_ICON_SIZE, EMPTY_ICON_STROKE } from "@/components/empty-state";
import { ActionContextMenu } from "@/components/action-menu";
import { AppRefreshControl, FirstLoadPlaceholder, LoadingIndicator } from "@/components/refresh-control";
import { color, font, lineHeight, radius, space } from "@/theme/tokens";
import { withPressed } from "@/theme/pressed";
import { t } from "@/i18n";
import { themedStyles } from "@/theme/themed-styles";
import { PROFILE_GRID_MAX_WIDTH } from "@/lib/cell-width";
import { useAuth } from "@/lib/auth-context";
import { keepUnchanged } from "@/lib/same-list";
import { knownPosts } from "@/lib/known-content";
import { PIECE_GRID_SMALL, pieceRows, pieceSmallCellWidth, pieceSmallGap } from "@/lib/piece-grid";

/** Ce que l'écran qui la pose lit du défilement de la grille (le filet sous sa barre, R32 : components/screen-header.tsx). */
export type SavedGridScrollProps = { onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => void; scrollEventThrottle: number };

// Publications enregistrées (lot « vie sociale », migration 0048) : vos publications enregistrées que vous pouvez encore
// voir, les plus récentes d'abord ; `collectionId` : seulement celles rangées dans une de vos collections. Vous seul les
// voyez. Le serveur relit le droit de voir chaque publication : une page peut arriver plus courte, ou vide, alors qu'il en
// reste : la suite se charge d'elle-même, trois pages vides de rang au plus, puis « Afficher la suite ».
// Version 6 : trois colonnes de photos en 4:5, coins de 12, sans légende, comme la grille du profil. L'appui long (R4) :
// « Retirer des enregistrées » (croquis 41 : tout de suite, avec « Annuler ») et « Partager » ; VoiceOver a les mêmes.
export function SavedPostsGrid({ collectionId, scrollProps }: { collectionId: string | null; scrollProps?: SavedGridScrollProps }) {
  const router = useRouter();
  const { showToast } = useToast();
  const viewerId = useAuth().session?.user.id;
  // La largeur d'une case, calculée, donnée au menu d'appui long d'iOS (point 41).
  const { width: windowWidth } = useWindowDimensions();
  const cellWidth = pieceSmallCellWidth(windowWidth, PROFILE_GRID_MAX_WIDTH);
  const cellGap = pieceSmallGap(windowWidth, PROFILE_GRID_MAX_WIDTH);
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [moreError, setMoreError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [emptyStreak, setEmptyStreak] = useState(0);
  const [collectionName, setCollectionName] = useState<string | null>(null);
  // Une réponse arrivée après un rechargement est ignorée.
  const generation = useRef(0);
  const shown = useRef(false);
  const fetchingMore = useRef(false);
  // Croquis 41 : retirer avec « Annuler » ; les cases cachées le temps du message ; retirées pour de bon (ici, ou par
  // le signet d'une publication ailleurs) : ôtées de la liste lue.
  const removeWithUndo = useUndoableRemoval();
  const removalHidden = useRemovalHidden();
  const dropSent = useCallback((id: string) => setPosts((current) => (current ? current.filter((other) => other.id !== id) : current)), []);
  useRemovalSent("savedPost", dropSent);

  const load = useCallback(async (): Promise<RefreshOutcome> => {
    const current = ++generation.current;
    setError(null);
    setMoreError(null);
    try {
      const page = await fetchSavedPosts(null, collectionId);
      if (current !== generation.current) return "failed";
      shown.current = true;
      setPosts((current) => keepUnchanged(current, page.posts));
      setCursor(page.nextCursor);
      setEmptyStreak(nextEmptyStreak(0, page.posts.length, page.nextCursor !== null, false));
      return "done";
    } catch (e) {
      if (current !== generation.current) return "failed";
      // Un rafraîchissement raté garde la grille déjà affichée.
      if (shown.current) setMoreError(loadErrorMessage(e, t.savedPosts.listLoadError));
      else setError(loadErrorMessage(e, t.savedPosts.listLoadError));
      return "failed";
    }
  }, [collectionId]);

  const loadMore = useCallback(
    async (byTap: boolean) => {
      if (!cursor || fetchingMore.current) return;
      const current = generation.current;
      fetchingMore.current = true;
      setLoadingMore(true);
      setMoreError(null);
      try {
        const page = await fetchSavedPosts(cursor, collectionId);
        if (current === generation.current) {
          setPosts((previous) => appendSavedPage(previous ?? [], page.posts));
          setCursor(page.nextCursor);
          setEmptyStreak((previous) => nextEmptyStreak(previous, page.posts.length, page.nextCursor !== null, byTap));
        }
      } catch (e) {
        if (current === generation.current) setMoreError(loadErrorMessage(e, t.savedPosts.listLoadError));
      }
      // Plus de `finally` (le compilateur React ne sait pas le lire) ; l'erreur ne relance rien, rendu aux mêmes moments.
      fetchingMore.current = false;
      setLoadingMore(false);
    },
    [collectionId, cursor]
  );

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  // Le nom de la collection, pour le titre (une des vôtres ; inconnue : la liste le dira).
  useEffect(() => {
    if (!collectionId) return;
    let active = true;
    fetchCollections()
      .then((list) => {
        if (active) setCollectionName(list.find((collection) => collection.id === collectionId)?.name ?? null);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [collectionId]);

  // La suite peut-elle partir sans qu'on la demande ? Jamais après une erreur.
  const autoLoad = cursor !== null && moreError === null && loadsWithoutTap(emptyStreak);
  // Une page vide alors qu'il en reste : la suivante part d'elle-même.
  useEffect(() => {
    if (emptyStreak > 0 && autoLoad && !loadingMore) void loadMore(false);
  }, [autoLoad, emptyStreak, loadMore, loadingMore]);

  /** « Retirer des enregistrées » (R26, croquis 41) : la case part tout de suite, « Annuler » pendant 4 s ; le serveur
   * n'est appelé qu'à la fin du message. « Annuler », ou un refus du serveur (avec sa phrase) : la case revient à sa
   * place, elle n'a jamais quitté la liste. Rien ne vibre pour un retrait (R17, comme le signet d'une publication). */
  function unsave(post: Post) {
    removeWithUndo({
      kind: "savedPost",
      id: post.id,
      send: () => unsavePost(post.id),
      message: t.savedPosts.removed,
      failedMessage: (e) => (e instanceof ApiError ? e.message : t.savedPosts.unsaveError),
    });
  }

  async function share(post: Post) {
    if ((await sharePost(post)) === "copied") showToast(t.comments.linkCopied);
  }

  /** Le menu de l'appui long sur une case (R4) : les gestes du « ••• » de la publication qui la concernent ici. */
  function cellActions(post: Post): MenuAction[] {
    return [
      { key: "unsave", label: t.savedPosts.unsave, systemImage: "bookmark", onPress: () => void unsave(post) },
      { key: "share", label: t.post.share, systemImage: "square.and.arrow.up", onPress: () => void share(post) },
    ];
  }

  const header = (
    <View style={styles.header}>
      {collectionId && collectionName ? <Text style={styles.note}>{t.savedPosts.collectionTabLabel(collectionName)}</Text> : null}
      <Text style={styles.note}>{t.savedPosts.privateNote}</Text>
    </View>
  );
  const shownPosts = (posts ?? []).filter((post) => !removalHidden("savedPost", post.id));

  // Un seul indicateur de chargement, celui de Spotter (point 9, décision du fondateur du 16 décembre 2026) : la roue de
  // « tirer pour rafraîchir », en haut de la grille.
  const loading = posts === null;
  let body;
  if (posts === null && error) {
    body = (
      <View style={styles.content}>
        {header}
        <LoadFailure message={error} onRetry={() => void load()} />
      </View>
    );
  } else {
    body = (
      <FlatList
        data={pieceRows(shownPosts, PIECE_GRID_SMALL.columns)}
        keyExtractor={(row) => row.map((post) => post.id).join("-")}
        contentContainerStyle={[styles.content, shownPosts.length === 0 ? styles.emptyContent : null]}
        ListHeaderComponent={header}
        {...scrollProps}
        renderItem={({ item: row }) => (
          <View style={[styles.gridRow, { columnGap: cellGap, marginBottom: cellGap }]}>
            {row.map((post) => {
              const several = hasSeveralPhotos(post);
              const label = gridPostLabel(post, t.postDetail.title);
              return (
                <View key={post.id} style={{ width: cellWidth }}>
                  <ActionContextMenu actions={cellActions(post)} width={cellWidth}>
                    {(menu) => (
                      <Pressable
                        style={withPressed(styles.cell)}
                        onPress={() => {
                          // Son écran s'ouvre avec ce que la grille montre déjà (lib/known-content.ts).
                          knownPosts.keep(viewerId, post.id, post);
                          router.push({ pathname: "/publication", params: { id: post.id } });
                        }}
                        {...menu}
                        accessibilityRole="button"
                        // R13 : « plusieurs photos » est dit avec la case (la marque, dedans, n'est jamais atteinte).
                        accessibilityLabel={several ? `${label}, ${t.carousel.morePhotos}` : label}
                      >
                        {post.mediaUrl === null ? (
                          <ImageUnavailable variant="tile" />
                        ) : post.tryon ? (
                          <TryonThumb post={post} />
                        ) : (
                          <SpotImage size="small" hdUri={post.mediaUrl} fallbackUri={post.mediaThumbUrl ?? post.mediaHdUrl ?? post.mediaUrl} style={styles.fill} fit="cover" recyclingKey={post.id} />
                        )}
                        {several ? (
                          <View style={styles.photosMark} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                            <PhotosIcon size={14} />
                          </View>
                        ) : null}
                        <PhotoEdge corner={radius.tileSmall} />
                      </Pressable>
                    )}
                  </ActionContextMenu>
                </View>
              );
            })}
          </View>
        )}
        // Rien à montrer, et plus rien à charger : l'écran vide commun (croquis 26).
        ListEmptyComponent={
          loading ? (
            <FirstLoadPlaceholder />
          ) : cursor !== null ? null : (
            <EmptyState
              icon={<BookmarkIcon size={EMPTY_ICON_SIZE} tint={color.acier} strokeWidth={EMPTY_ICON_STROKE} />}
              title={savedListEmptyText(collectionId !== null)}
              message={collectionId === null ? t.savedPosts.listEmptyHint : undefined}
              style={styles.empty}
            />
          )
        }
        ListFooterComponent={
          loading ? null : (
          <View>
            {moreError ? <ErrorMessage style={styles.moreError}>{moreError}</ErrorMessage> : null}
            {loadingMore ? <LoadingIndicator style={styles.loader} /> : null}
            {cursor !== null && !loadingMore ? (
              <Button variant="secondary" label={t.savedPosts.loadMore} onPress={() => loadMore(true)} style={styles.more} testID="enregistrees-suite" />
            ) : null}
          </View>
          )
        }
        onEndReached={() => {
          if (autoLoad) void loadMore(false);
        }}
        onEndReachedThreshold={0.4}
        refreshControl={<AppRefreshControl onRefresh={load} />}
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
      />
    );
  }

  return <View style={styles.body}>{body}</View>;
}

const styles = themedStyles(() => ({
  body: { flex: 1 },
  content: { paddingHorizontal: space.page, paddingBottom: space.xxl, maxWidth: PROFILE_GRID_MAX_WIDTH, alignSelf: "center", width: "100%" },
  emptyContent: { flexGrow: 1 },
  empty: { flex: 1, justifyContent: "center" },
  header: { paddingTop: space.cell, paddingBottom: space.cell },
  note: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption },
  gridRow: { flexDirection: "row" },
  cell: { width: "100%", aspectRatio: 4 / 5, borderRadius: radius.tileSmall, borderCurve: "continuous", overflow: "hidden", backgroundColor: color.plinthe },
  fill: { width: "100%", height: "100%" },
  // La marque « plusieurs photos », la même que sur la grille d'un profil.
  photosMark: { position: "absolute", top: 6, right: 6, width: 22, height: 22, borderRadius: radius.full, backgroundColor: color.voileImage, alignItems: "center", justifyContent: "center" },
  moreError: { fontSize: font.secondary, lineHeight: lineHeight.secondary, marginTop: space.md, textAlign: "center" },
  loader: { marginTop: space.md },
  more: { alignSelf: "center", marginTop: space.md },
}));
