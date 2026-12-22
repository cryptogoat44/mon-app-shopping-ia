import { useCallback, useEffect, useRef, useState } from "react";
import { FlatList, Pressable, Text, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import type { Post } from "@monapp/shared-types";
import { ApiError, fetchCollections, fetchSavedPosts, unsavePost } from "@/lib/api";
import { loadErrorMessage } from "@/lib/load-error";
import { loadsWithoutTap, nextEmptyStreak } from "@/lib/member-lists";
import { hasSeveralPhotos } from "@/lib/post-extras";
import { appendSavedPage, savedListEmptyText } from "@/lib/saved-posts";
import { sharePost } from "@/lib/share-post";
import { useToast } from "@/lib/toast-context";
import { useRemovalHidden, useRemovalSent, useUndoableRemoval } from "@/lib/use-undo-removal";
import type { MenuAction } from "@/lib/native-menus";
import { BookmarkIcon, PhotosIcon } from "@/components/icons";
import { SpotImage } from "@/components/spot-image";
import { ImageUnavailable } from "@/components/image-unavailable";
import { ErrorMessage } from "@/components/error-message";
import { LoadFailure } from "@/components/load-failure";
import { Button } from "@/components/button";
import { EmptyState, EMPTY_ICON_SIZE, EMPTY_ICON_STROKE } from "@/components/empty-state";
import { ActionContextMenu } from "@/components/action-menu";
import { AppRefreshControl, FirstLoadPlaceholder, LoadingIndicator } from "@/components/refresh-control";
import { color, font, lineHeight, radius, space, weight } from "@/theme/tokens";
import { withPressed } from "@/theme/pressed";
import { t } from "@/i18n";
import { themedStyles } from "@/theme/themed-styles";
import { PROFILE_GRID_MAX_WIDTH } from "@/lib/cell-width";
import { PIECE_GRID_SMALL, pieceSmallCellWidth, pieceSmallGap } from "@/lib/piece-grid";

function chunk<T>(items: T[], size: number): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += size) rows.push(items.slice(i, i + size));
  return rows;
}

/** Ce que l'écran qui la pose lit du défilement de la grille (le filet sous sa barre, R32 : components/screen-header.tsx). */
export type SavedGridScrollProps = { onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => void; scrollEventThrottle: number };

// Publications enregistrées (lot « vie sociale », migration 0048) : vos
// publications enregistrées que vous pouvez encore voir, en grille de trois
// (la même case que le profil d'un membre), les plus récemment enregistrées
// d'abord ; `collection` : seulement celles rangées dans une de vos
// collections. Vous seul les voyez. Le serveur relit le droit de voir chaque
// publication : une page peut arriver plus courte, ou vide, alors qu'il en
// reste — la suite se charge alors d'elle-même, trois pages vides de rang au
// plus (la règle des listes de membres), puis « Afficher la suite ». Relue à
// chaque retour sur l'écran (une publication a pu être retirée ou rangée
// ailleurs depuis son détail).
// Charte d'homogénéité (16 décembre 2026 ; décision du fondateur : « une application homogène, élégante… ») :
// - l'appui long sur une case (R4) : le menu d'iOS de la publication (« Retirer des enregistrées », « Partager »), les
//   mêmes gestes que son « ••• » ; VoiceOver les a dans les actions de la case ; « Retirer » enlève la case tout de
//   suite et la remet, avec un message, si le serveur refuse (R26) ; croquis 41 « Annuler plutôt que confirmer »
//   (validé par le fondateur le 16 décembre 2026) : « Retirée des enregistrées · Annuler » pendant 4 s, la case
//   seulement cachée, et le serveur appelé à la fin du message (lib/use-undo-removal.ts) ;
// - « plusieurs photos » est dit avec la case (R13) ; vide : l'écran vide commun (R16, croquis 26) ; « Afficher la
//   suite » : le bouton encadré commun (R9) ; 20 pt de marge (R19).
// Croquis 40 « Un seul endroit pour ce qu'on garde » (validé par le fondateur le 16 décembre 2026) : la grille est la
// puce « Publications » d'Enregistrements (app/(app)/enregistrements.tsx), qui pose la barre du haut ; l'ancien écran
// « Publications enregistrées » (app/(app)/enregistrees.tsx) y mène.
export function SavedPostsGrid({ collectionId, scrollProps }: { collectionId: string | null; scrollProps?: SavedGridScrollProps }) {
  const router = useRouter();
  const { showToast } = useToast();
  // Retours du build 12 dans le simulateur (point 41, 17 décembre 2026) : la largeur d'une case (trois colonnes,
  // 6 pt entre elles, 640 pt au plus : lib/piece-grid.ts), calculée, donnée au menu d'appui long d'iOS.
  const { width: windowWidth } = useWindowDimensions();
  const cellWidth = pieceSmallCellWidth(windowWidth, PROFILE_GRID_MAX_WIDTH);
  const cellGap = pieceSmallGap(windowWidth, PROFILE_GRID_MAX_WIDTH);
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [moreError, setMoreError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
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

  const load = useCallback(async () => {
    const current = ++generation.current;
    setError(null);
    setMoreError(null);
    try {
      const page = await fetchSavedPosts(null, collectionId);
      if (current !== generation.current) return;
      shown.current = true;
      setPosts(page.posts);
      setCursor(page.nextCursor);
      setEmptyStreak(nextEmptyStreak(0, page.posts.length, page.nextCursor !== null, false));
    } catch (e) {
      if (current !== generation.current) return;
      // Un rafraîchissement raté garde la grille déjà affichée.
      if (shown.current) setMoreError(loadErrorMessage(e, t.savedPosts.listLoadError));
      else setError(loadErrorMessage(e, t.savedPosts.listLoadError));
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
        if (current !== generation.current) return;
        setPosts((previous) => appendSavedPage(previous ?? [], page.posts));
        setCursor(page.nextCursor);
        setEmptyStreak((previous) => nextEmptyStreak(previous, page.posts.length, page.nextCursor !== null, byTap));
      } catch (e) {
        if (current === generation.current) setMoreError(loadErrorMessage(e, t.savedPosts.listLoadError));
      } finally {
        fetchingMore.current = false;
        setLoadingMore(false);
      }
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

  async function refresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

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
      {collectionId && collectionName ? <Text style={styles.subtitle}>{t.savedPosts.collectionTabLabel(collectionName)}</Text> : null}
      <Text style={styles.note}>{t.savedPosts.privateNote}</Text>
    </View>
  );

  // Retours du build 11 (point 9, décision du fondateur du 16 décembre 2026 : un seul indicateur de chargement, celui de
  // Spotter) : la grille est posée dès le début ; pendant le premier chargement, sa roue de « tirer pour rafraîchir »
  // tourne en haut (components/refresh-control.tsx), plus des cases grisées ; quand les publications arrivent, iOS
  // referme la roue et rien ne saute.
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
        data={chunk((posts ?? []).filter((post) => !removalHidden("savedPost", post.id)), 3)}
        keyExtractor={(row) => row.map((post) => post.id).join("-")}
        contentContainerStyle={styles.content}
        ListHeaderComponent={header}
        {...scrollProps}
        renderItem={({ item: row }) => (
          <View style={[styles.gridRow, { gap: cellGap }]}>
            {row.map((post) => {
              const several = hasSeveralPhotos(post);
              const label = post.caption ?? t.postDetail.title;
              return (
                <View key={post.id} style={[styles.cellBox, { width: cellWidth }]}>
                  <ActionContextMenu actions={cellActions(post)} width={cellWidth}>
                    {(menu) => (
                      <Pressable
                        style={withPressed(styles.cell)}
                        onPress={() => router.push({ pathname: "/publication", params: { id: post.id } })}
                        {...menu}
                        accessibilityRole="button"
                        // R13 : « plusieurs photos » est dit avec la case (la marque, dedans, n'est jamais atteinte).
                        accessibilityLabel={several ? `${label}, ${t.carousel.morePhotos}` : label}
                      >
                        {post.mediaUrl === null ? (
                          <ImageUnavailable variant="tile" />
                        ) : (
                          <SpotImage size="small" hdUri={post.mediaUrl} fallbackUri={post.mediaThumbUrl ?? post.mediaHdUrl ?? post.mediaUrl} style={styles.fill} fit="cover" recyclingKey={post.id} />
                        )}
                        {several ? (
                          <View style={styles.photosMark} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                            <PhotosIcon size={14} />
                          </View>
                        ) : null}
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
        refreshControl={<AppRefreshControl refreshing={refreshing} loading={loading} onRefresh={() => void refresh()} />}
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
      />
    );
  }

  return <View style={styles.body}>{body}</View>;
}

const styles = themedStyles(() => ({
  body: { flex: 1 },
  // R19 : 20 pt de marge, la largeur des grilles de profil gardée sur le site.
  content: { paddingHorizontal: space.page, paddingBottom: space.xxl, maxWidth: 640, alignSelf: "center", width: "100%" },
  header: { paddingTop: space.xs, paddingBottom: space.md, gap: space.xs },
  subtitle: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.encre, fontWeight: weight.semibold },
  note: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption },
  gridRow: { flexDirection: "row", marginBottom: PIECE_GRID_SMALL.rowGap },
  // La case : sa largeur (un tiers de la rangée) vient de cette vue ; la case touchable la remplit.
  cellBox: { aspectRatio: 1, borderRadius: radius.thumb },
  cell: { width: "100%", aspectRatio: 1, borderRadius: radius.thumb, borderCurve: "continuous", overflow: "hidden", backgroundColor: color.plinthe },
  fill: { width: "100%", height: "100%" },
  photosMark: { position: "absolute", top: 6, right: 6, width: 22, height: 22, borderRadius: radius.full, backgroundColor: color.voileImage, alignItems: "center", justifyContent: "center" },
  moreError: { fontSize: font.secondary, lineHeight: lineHeight.secondary, marginTop: space.md, textAlign: "center" },
  loader: { marginTop: space.md },
  more: { alignSelf: "center", marginTop: space.md },
}));
