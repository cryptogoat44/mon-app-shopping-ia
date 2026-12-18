import { memo, useCallback, useEffect, useRef, useState } from "react";
import { FlatList, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import type { Post } from "@monapp/shared-types";
import { fetchFeed, fetchForYou } from "@/lib/api";
import { track } from "@/lib/analytics";
import { appendUnique, fetchUntilShown, forYouShown, noteForYouFailure, rememberSegment, rememberedSegment, type FeedSegment } from "@/lib/for-you";
import { SegmentedChoice } from "@/components/segmented-choice";
import { LoadFailure } from "@/components/load-failure";
import { AccountSuggestions } from "@/components/account-suggestions";
import { FeedIcon, NewPostIcon, SearchIcon } from "@/components/icons";
import { ProfileSearchCancel, ProfileSearchInput, ProfileSearchPanel, useProfileSearch } from "@/components/profile-search";
import { color, font, lineHeight, radius, serifDisplayLetterSpacing, serifFont, serifLineHeight, size, space } from "@/theme/tokens";
import { useReportBlock } from "@/components/report-block-menu";
import { EmptyState, EMPTY_ICON_SIZE, EMPTY_ICON_STROKE } from "@/components/empty-state";
import { AppRefreshControl, FirstLoadPlaceholder, LoadingIndicator } from "@/components/refresh-control";
import { ONE_LINE_LARGE_TITLE, useScrolledUnder } from "@/components/screen-header";
import { PostCard } from "@/components/post-card";
import { withPressed } from "@/theme/pressed";
import { useAuth } from "@/lib/auth-context";
import { t } from "@/i18n";
import { themedStyles } from "@/theme/themed-styles";
import { useTabBarSpace } from "@/lib/use-tab-bar-space";
import { useTabScrollToTop } from "@/lib/use-tab-scroll-to-top";
import { errorKind, loadErrorMessage } from "@/lib/load-error";
import { useResumeRefresh } from "@/lib/use-resume-refresh";
import { mergeFeedOnFocus } from "@/lib/feed-focus-merge";
import { useToast } from "@/lib/toast-context";
import type { MenuAction } from "@/lib/native-menus";

// Build 12, lot 7 (fluidité, audit du 18 décembre 2026) : une publication du fil, mémorisée (React.memo). L'écran lui
// donne des fonctions stables qui reçoivent la publication, au lieu de fonctions recréées à chaque rendu : un défilement
// sous la barre, « Pour vous » ouvert ou une page de plus ne redessinent plus les publications déjà là (ni leur menu
// d'iOS). Même carte, mêmes gestes.
const FeedPost = memo(function FeedPost({
  post,
  menuFor,
  onAuthor,
  onComments,
}: {
  post: Post;
  menuFor: (post: Post) => readonly MenuAction[] | undefined;
  onAuthor: (post: Post) => void;
  onComments: (post: Post) => void;
}) {
  return <PostCard post={post} menuActions={menuFor(post)} onPressAuthor={() => onAuthor(post)} onOpenComments={() => onComments(post)} />;
});

/** Le filet entre deux publications : un composant fixe (lot 7 ; écrit sur place, il était recréé à chaque rendu, et
 * tous les filets avec lui). */
function FeedDivider() {
  return <View style={styles.divider} />;
}

// Charte d'homogénéité (16 décembre 2026) : la barre d'une racine d'onglet (R11 : le grand titre à gauche, 16 pt de
// marge, un filet seulement quand le fil passe dessous, R32) ; à droite, la loupe (44 pt) qui ouvre la recherche de
// profils sur place (croquis 15 : le champ arrondi de 12, « Annuler »), puis le « + » de la publication (croquis 54,
// 16 décembre 2026 ; avant, l'icône des messages, devenus un onglet) ; « Abonnements | Pour vous » en pastilles compactes (R14) ; « ••• » et l'appui long d'une publication
// ouvrent le menu d'iOS (R2, R4 ; croquis 24) ; un fil vide est l'écran vide commun (R16, croquis 26 : une phrase,
// UNE action) ; tirer pour rafraîchir a la roue du thème (R24).
export default function FeedScreen() {
  const router = useRouter();
  // Retours du build 3 (point 5) : la barre flotte au-dessus des deux listes ; la dernière publication remonte au-dessus d'elle.
  const tabBarSpace = useTabBarSpace();
  const { session, profile } = useAuth();
  const myId = session?.user.id;
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const reportBlock = useReportBlock();
  const { scrolled, scrollProps } = useScrolledUnder();
  // Lot « découverte » : « Abonnements | Pour vous ». Chaque fil garde sa
  // liste, sa suite et sa position (les deux listes restent montées) ; le
  // choix est gardé pour la session. Serveur d'avant ce lot : pas de choix.
  // Analyse « premier lancement » (16 décembre 2026) : un membre qui ne suit encore personne arrive sur « Pour vous ».
  const [segment, setSegment] = useState<FeedSegment>(() => rememberedSegment(profile?.followingCount));
  const [withForYou, setWithForYou] = useState(forYouShown);
  const [forYouPosts, setForYouPosts] = useState<Post[] | null>(null);
  const [forYouNext, setForYouNext] = useState<number | null>(null);
  const [forYouError, setForYouError] = useState<string | null>(null);
  const [forYouRefreshing, setForYouRefreshing] = useState(false);
  const [forYouLoadingMore, setForYouLoadingMore] = useState(false);
  // Build 11 (erreurs, points 9 et 10 ; « dire, garder, proposer ») : la suite qui n'a pas pu venir le dit, avec
  // « Réessayer » ; une relecture ratée garde les publications affichées, sans ligne rouge au-dessus (un message court
  // après « tirer pour relire » ; hors ligne, la capsule). Le premier chargement raté : l'état d'erreur commun.
  const [forYouMoreError, setForYouMoreError] = useState<string | null>(null);
  const [moreError, setMoreError] = useState<string | null>(null);
  const followingShown = useRef(false);
  // Analyse « fluidité » du 16 décembre 2026 (lib/feed-focus-merge.ts) : au retour sur le Fil, la première page relue
  // est fusionnée avec ce qui est affiché (le membre garde sa place) ; ce qu'il y a à l'écran, et « la liste des
  // abonnements est-elle tout en haut ? » (les nouvelles publications n'arrivent qu'alors).
  const postsRef = useRef<Post[] | null>(null);
  const followingAtTop = useRef(true);
  useEffect(() => {
    postsRef.current = posts;
  }, [posts]);
  useEffect(() => {
    if (!withForYou || segment === "following") followingAtTop.current = !scrolled;
  }, [scrolled, segment, withForYou]);
  const forYouShownRef = useRef(false);
  const { showToast } = useToast();
  // Comptes bloqués depuis cet écran : retirés aussi des suggestions.
  const [blockedIds, setBlockedIds] = useState<string[]>([]);
  // Retours du build 4 (point 2) : toucher « Fil » quand on y est déjà remonte la liste AFFICHÉE
  // (les deux restent montées : l'aiguillage choisit au moment du toucher).
  const forYouList = useRef<FlatList<Post>>(null);
  const followingList = useRef<FlatList<Post>>(null);
  // Build 11 : la recherche de profils ouverte sur place, et le haut de son panneau (bas de la ligne du titre).
  const profileSearch = useProfileSearch();
  // VoiceOver : la recherche de profils ouverte couvre le fil ; les choix et les publications dessous sortent de son
  // parcours, comme l'accueil de Spotter sous sa recherche (analyse VoiceOver du 16 décembre 2026).
  const hiddenBehindSearch = profileSearch.active ? ({ accessibilityElementsHidden: true, importantForAccessibility: "no-hide-descendants" } as const) : {};
  // Le bas de la ligne de la recherche ouverte (sa hauteur mesurée) ; d'emblée, la hauteur de la ligne du titre (le
  // panneau ne passe jamais, même une image, par-dessus le champ).
  const [searchTop, setSearchTop] = useState(space.md + serifLineHeight.display + space.sm);
  useTabScrollToTop(() => (withForYou && segment === "forYou" ? forYouList.current : followingList.current));

  function handleBlocked(userId: string) {
    setPosts((prev) => (prev ? prev.filter((p) => p.author.id !== userId) : prev));
    setForYouPosts((prev) => (prev ? prev.filter((p) => p.author.id !== userId) : prev));
    setBlockedIds((prev) => [...prev, userId]);
  }

  // Chantier 3 : une publication signalée quitte aussitôt le fil (les deux fils).
  function handleReported(postId: string) {
    setPosts((prev) => (prev ? prev.filter((p) => p.id !== postId) : prev));
    setForYouPosts((prev) => (prev ? prev.filter((p) => p.id !== postId) : prev));
  }

  /** Le menu d'une publication (« ••• », appui long) : Signaler › et Bloquer pour celles des autres (règle 1.2
   * d'Apple) ; ses propres publications (Lot F) : rien de plus qu'Enregistrer et Partager. */
  function postMenu(post: Post) {
    if (post.author.id === myId) return undefined;
    return reportBlock.actionsFor(
      { userId: post.author.id, postId: post.id },
      { name: post.author.displayName, onBlocked: handleBlocked, onReported: () => handleReported(post.id) }
    );
  }

  /** L'auteur d'une publication : son profil (le sien : l'onglet Profil). */
  function openAuthor(post: Post) {
    if (post.author.id === myId) router.push("/profile");
    else router.push({ pathname: "/profil", params: { id: post.author.id } });
  }

  /** La publication et ses commentaires. */
  function openComments(post: Post) {
    router.push({ pathname: "/publication", params: { id: post.id } });
  }

  /** Échec de « Pour vous » : un serveur d'avant ce lot (404) cache le choix
   * et revient aux abonnements ; sinon, « Réessayer » dans ce fil seulement. */
  function forYouFailed(e: unknown) {
    if (noteForYouFailure(e)) {
      setWithForYou(false);
      setSegment("following");
      return;
    }
    const message = loadErrorMessage(e, t.forYou.loadError);
    if (!forYouShownRef.current) setForYouError(message);
    else if (errorKind(e) !== "offline") showToast(message);
  }

  const loadForYou = useCallback(async () => {
    try {
      const page = await fetchUntilShown(fetchForYou);
      forYouShownRef.current = true;
      setForYouPosts(page.posts);
      setForYouNext(page.nextOffset);
      setForYouError(null);
      setForYouMoreError(null);
    } catch (e) {
      forYouFailed(e);
    }
    // Lot 7 (fluidité) : ce dont elle dépend vraiment (stable : des réglages d'état et le message court), pour que le
    // compilateur React garde l'écran.
  }, [forYouFailed]);

  // « Pour vous » se charge la première fois qu'il est montré, puis garde sa
  // liste et sa position ; tirer vers le bas le relit.
  useEffect(() => {
    if (segment === "forYou" && forYouPosts === null && forYouError === null) void loadForYou();
  }, [segment, forYouPosts, forYouError, loadForYou]);

  function chooseSegment(next: FeedSegment) {
    rememberSegment(next);
    setSegment(next);
    // Statistiques : l'ouverture de « Pour vous », rien de ce qui y est vu.
    if (next === "forYou") track("for_you_opened");
  }

  async function handleForYouRefresh() {
    setForYouRefreshing(true);
    await loadForYou();
    setForYouRefreshing(false);
  }

  /** `retry` : « Réessayer » sous la liste ; sinon, la fin de la liste atteinte (pas de relance après un échec). */
  async function handleForYouMore(retry = false) {
    if (forYouNext === null || forYouLoadingMore || forYouRefreshing || (forYouMoreError && !retry)) return;
    setForYouLoadingMore(true);
    setForYouMoreError(null);
    // Lot 7 (fluidité) : plus de `finally` (le compilateur React ne sait pas le lire) ; rendu aux mêmes moments.
    try {
      const page = await fetchUntilShown(fetchForYou, forYouNext);
      // Le classement a pu être refait entre deux pages : sans doublon.
      setForYouPosts((prev) => appendUnique(prev ?? [], page.posts));
      setForYouNext(page.nextOffset);
    } catch (e) {
      setForYouMoreError(loadErrorMessage(e, t.common.loadMoreError));
    }
    setForYouLoadingMore(false);
  }

  function retryForYou() {
    setForYouError(null);
    setForYouPosts(null);
  }

  /** `manual` : « tirer pour relire » ; un échec, publications déjà affichées, le dit alors une fois. */
  const load = useCallback(async (manual = false) => {
    try {
      const page = await fetchFeed();
      followingShown.current = true;
      setPosts(page.posts);
      setNextCursor(page.nextCursor);
      setError(null);
      setMoreError(null);
    } catch (e) {
      const message = loadErrorMessage(e, t.feed.loadError);
      if (!followingShown.current) setError(message);
      else if (manual && errorKind(e) !== "offline") showToast(message);
    }
    // Lot 7 (fluidité) : le message court, stable, nommé (même raison que plus haut).
  }, [showToast]);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      fetchFeed()
        .then((page) => {
          if (!cancelled) {
            followingShown.current = true;
            // Fusionnée avec ce qui est affiché (la place, les pages chargées et leur suite restent), et non plus
            // remplacée (la liste revenait coupée à la première page).
            const merged = mergeFeedOnFocus(postsRef.current, page.posts, followingAtTop.current);
            setPosts(merged.posts);
            if (merged.resetCursor) setNextCursor(page.nextCursor);
            setError(null);
            setMoreError(null);
          }
        })
        .catch((e) => {
          // Build 11 (erreurs, point 10) : publications déjà affichées, elles restent (aucune ligne rouge).
          if (!cancelled && !followingShown.current) setError(loadErrorMessage(e, t.feed.loadError));
        });
      return () => {
        cancelled = true;
      };
    }, [])
  );

  // Build 11 (erreurs, point 14) : retour dans l'app après un long moment, ou connexion revenue : les deux fils se
  // relisent sans bruit (« Pour vous » seulement s'il a déjà été ouvert).
  useResumeRefresh(() => {
    void load();
    if (forYouShownRef.current) void loadForYou();
  });

  async function handleRefresh() {
    setRefreshing(true);
    await load(true);
    setRefreshing(false);
  }

  /** `retry` : « Réessayer » sous la liste ; sinon, la fin de la liste atteinte (pas de relance après un échec). */
  async function handleLoadMore(retry = false) {
    if (!nextCursor || loadingMore || refreshing || (moreError && !retry)) return;
    setLoadingMore(true);
    setMoreError(null);
    // Lot 7 (fluidité) : plus de `finally`, comme plus haut.
    try {
      const page = await fetchFeed(nextCursor);
      setPosts((prev) => (prev ? [...prev, ...page.posts] : page.posts));
      setNextCursor(page.nextCursor);
    } catch (e) {
      setMoreError(loadErrorMessage(e, t.common.loadMoreError));
    }
    setLoadingMore(false);
  }

  function retryFollowing() {
    setError(null);
    setPosts(null);
    void load();
  }

  /** La loupe : la liste affichée remonte d'abord tout en haut (sans animation), pour que sa ligne du titre soit
   * exactement sous la ligne de la recherche, posée par-dessus (rien ne bouge), puis la recherche s'ouvre. */
  function openProfileSearch() {
    (withForYou && segment === "forYou" ? forYouList.current : followingList.current)?.scrollToOffset({ offset: 0, animated: false });
    profileSearch.start();
  }

  // Retours du fondateur sur le build 11 (point 9, 17 décembre 2026 : la roue « au-dessus des écritures », exactement
  // comme sur Spotter) : la ligne du titre (« Fil », la loupe, le « + ») et le choix « Abonnements | Pour vous » sont en
  // tête de chacune des deux listes, comme le titre de Spotter ; la roue de « tirer pour rafraîchir » (et du premier
  // chargement) tourne donc AU-DESSUS du titre, et le haut défile avec le fil. Plus rien de fixe au-dessus du fil : plus
  // de filet (R32 ne s'applique qu'à une barre fixe). Chaque liste a le sien (une seule est montrée à la fois).
  const feedTop = (
    <View style={styles.top}>
      <View style={styles.header}>
        {/* Recette du build 12 (point 51) : une ligne qui rétrécit, plafonnée comme le grand titre d'iOS (le même
            réglage que les autres racines d'onglet, components/screen-header.tsx). */}
        <Text style={styles.title} accessibilityRole="header" {...ONE_LINE_LARGE_TITLE}>
          {t.feed.title}
        </Text>
        {/* La loupe de 44 pt, puis le « + » (croquis 54). Build 11 (croquis 15 « Rechercher un profil, sur place »,
            validé le 14 décembre 2026) : touchée, la recherche s'ouvre sur place, sur la ligne du titre (la ligne de la
            recherche, ci-dessous), clavier ouvert, « Annuler » à droite du champ (components/profile-search.tsx) ;
            l'écran « Rechercher un profil » reste pour les autres chemins. */}
        <Pressable
          style={withPressed(styles.searchButton)}
          accessibilityRole="button"
          accessibilityLabel={t.feed.searchProfiles}
          accessibilityHint={t.feed.searchProfilesHint}
          onPress={openProfileSearch}
          testID="fil-rechercher-profil"
        >
          <SearchIcon size={24} tint={color.encre} strokeWidth={1.6} />
        </Pressable>
        {/* Croquis 54 « Publier depuis le Fil » (validé par le fondateur le 16 décembre 2026) : à la place de l'icône des
            messages (Messages est devenu un onglet, croquis 53), le « + » dans un carré arrondi ouvre directement
            « Nouvelle publication », sans menu (photos seulement ; l'écran de publication ne change pas). */}
        <Pressable
          onPress={() => router.push("/post-item/new")}
          style={withPressed(styles.newPost)}
          accessibilityRole="button"
          accessibilityLabel={t.publish.title}
          testID="fil-nouvelle-publication"
        >
          <NewPostIcon size={NEW_POST_ICON_SIZE} tint={color.encre} />
        </Pressable>
      </View>
      {withForYou ? (
        <View style={styles.segments}>
          <SegmentedChoice
            compact
            label={t.forYou.tabsLabel}
            options={[
              { value: "following", label: t.forYou.tabFollowing },
              { value: "forYou", label: t.forYou.tabForYou },
            ]}
            value={segment}
            onChange={chooseSegment}
          />
          {/* Comment le fil est classé : toujours affiché, jamais derrière un geste. */}
          {segment === "forYou" ? <Text style={styles.how}>{t.forYou.how}</Text> : null}
        </View>
      ) : null}
    </View>
  );

  return (
    <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
      {/* Le fil et, ouverte, la recherche de profils posée par-dessus. */}
      <View style={styles.body}>
      {/* « Pour vous » : monté dès qu'il a été ouvert, caché sans être démonté quand on revient aux abonnements. */}
      {withForYou && (segment === "forYou" || forYouPosts !== null) ? (
        <View style={[styles.segmentBody, segment === "forYou" ? null : styles.hiddenSegment]} {...hiddenBehindSearch}>
          {forYouPosts === null && forYouError ? (
            <View style={styles.content}>
              {feedTop}
              <LoadFailure message={forYouError} onRetry={retryForYou} />
            </View>
          ) : (
            // Retours du build 11 (point 9) : le premier chargement est la roue de « tirer pour rafraîchir », en haut de
            // la liste déjà posée (components/refresh-control.tsx), plus des silhouettes au milieu.
            <FlatList
              ref={forYouList}
              data={forYouPosts ?? []}
              keyExtractor={(post) => post.id}
              initialNumToRender={3}
              maxToRenderPerBatch={3}
              windowSize={5}
              removeClippedSubviews={Platform.OS !== "web"}
              contentContainerStyle={[styles.content, { paddingBottom: tabBarSpace }]}
              scrollIndicatorInsets={{ bottom: tabBarSpace }}
              refreshControl={<AppRefreshControl refreshing={forYouRefreshing} loading={forYouPosts === null} onRefresh={handleForYouRefresh} />}
              {...scrollProps}
              renderItem={({ item: post }) => (
                // Publications de membres que l'on ne suit pas : toujours « signaler / bloquer » (règle 1.2 d'Apple).
                <FeedPost post={post} menuFor={postMenu} onAuthor={openAuthor} onComments={openComments} />
              )}
              ItemSeparatorComponent={FeedDivider}
              ListHeaderComponent={
                <>
                  {feedTop}
                  {forYouPosts === null ? (
                    <FirstLoadPlaceholder />
                  ) : (
                    <View>
                      <AccountSuggestions hiddenIds={blockedIds} onFollowed={() => void load()} />
                    </View>
                  )}
                </>
              }
              ListEmptyComponent={
                forYouPosts !== null && forYouNext === null ? (
                  <EmptyState
                    icon={<FeedIcon size={EMPTY_ICON_SIZE} tint={color.acier} strokeWidth={EMPTY_ICON_STROKE} />}
                    title={t.forYou.emptyTitle}
                    message={t.forYou.empty}
                  />
                ) : null
              }
              onEndReached={() => void handleForYouMore()}
              onEndReachedThreshold={0.4}
              ListFooterComponent={
                forYouLoadingMore ? (
                  <LoadingIndicator style={styles.footerLoader} />
                ) : forYouMoreError ? (
                  <EmptyState variant="error" message={forYouMoreError} onRetry={() => handleForYouMore(true)} />
                ) : forYouNext === null && (forYouPosts?.length ?? 0) > 0 ? (
                  <Text style={styles.forYouNote}>{t.forYou.end}</Text>
                ) : null
              }
              showsVerticalScrollIndicator={false}
              showsHorizontalScrollIndicator={false}
            />
          )}
        </View>
      ) : null}

      <View style={[styles.segmentBody, withForYou && segment === "forYou" ? styles.hiddenSegment : null]} {...hiddenBehindSearch}>
        {posts === null && error ? (
          <View style={styles.content}>
            {feedTop}
            <LoadFailure message={error} onRetry={retryFollowing} />
          </View>
        ) : (
          // Retours du build 11 (point 9) : le premier chargement est la roue de « tirer pour rafraîchir », en haut de la
          // liste déjà posée (components/refresh-control.tsx), plus des silhouettes au milieu.
          <FlatList
            ref={followingList}
            data={posts ?? []}
            keyExtractor={(post) => post.id}
            // Fluidité (lot « images et fluidité ») : peu de publications
            // préparées à la fois, les autres au fil du défilement ; celles
            // sorties de l'écran sont libérées sur téléphone.
            initialNumToRender={3}
            maxToRenderPerBatch={3}
            windowSize={5}
            removeClippedSubviews={Platform.OS !== "web"}
            contentContainerStyle={[styles.content, { paddingBottom: tabBarSpace }]}
            scrollIndicatorInsets={{ bottom: tabBarSpace }}
            refreshControl={<AppRefreshControl refreshing={refreshing} loading={posts === null} onRefresh={handleRefresh} />}
            {...scrollProps}
            renderItem={({ item: post }) => (
              // Ses propres publications (Lot F) : pas de « signaler / bloquer ».
              <FeedPost post={post} menuFor={postMenu} onAuthor={openAuthor} onComments={openComments} />
            )}
            ItemSeparatorComponent={FeedDivider}
            ListHeaderComponent={feedTop}
            ListEmptyComponent={
              posts !== null && !error ? (
                // Fil vide (Lot F) : lot « découverte », des comptes à découvrir ; puis l'écran vide commun
                // (croquis 26) : une icône fine, un titre, une phrase et UNE action, trouver des profils à suivre.
                <View>
                  <AccountSuggestions hiddenIds={blockedIds} onFollowed={() => void load()} />
                  <EmptyState
                    icon={<SearchIcon size={EMPTY_ICON_SIZE} tint={color.acier} strokeWidth={EMPTY_ICON_STROKE} />}
                    title={t.feed.emptyTitle}
                    message={t.feed.emptyBody}
                    action={{ label: t.feed.emptyFind, onPress: () => router.push("/people-search") }}
                  />
                </View>
              ) : posts === null ? (
                <FirstLoadPlaceholder />
              ) : null
            }
            onEndReached={() => void handleLoadMore()}
            onEndReachedThreshold={0.4}
            ListFooterComponent={
              loadingMore ? (
                <LoadingIndicator style={styles.footerLoader} />
              ) : moreError ? (
                <EmptyState variant="error" message={moreError} onRetry={() => handleLoadMore(true)} />
              ) : null
            }
            showsVerticalScrollIndicator={false}
            showsHorizontalScrollIndicator={false}
          />
        )}
      </View>

      {/* Croquis 15 : la recherche ouverte, sur la ligne du titre (la liste affichée, remontée en haut, a la même ligne
          juste dessous) : la pastille étirée sur la ligne, « Annuler » à sa droite ; les résultats juste sous cette
          ligne, par-dessus le fil, l'espace de la barre flottante en bas. */}
      {profileSearch.active ? <ProfileSearchPanel search={profileSearch} top={searchTop} bottomSpace={tabBarSpace} hiddenIds={blockedIds} onBlocked={handleBlocked} /> : null}
      {profileSearch.active ? (
        <View style={styles.searchBar} onLayout={(event) => setSearchTop(event.nativeEvent.layout.height)}>
          <View style={[styles.header, styles.column]}>
            <View style={styles.searchField}>
              <SearchIcon size={18} tint={color.acierSurPlinthe} strokeWidth={1.6} />
              <ProfileSearchInput search={profileSearch} />
            </View>
            <ProfileSearchCancel search={profileSearch} />
          </View>
        </View>
      ) : null}
      </View>
    </SafeAreaView>
  );
}

/** Le « + » du croquis 54 : 26 points (le dessin du croquis), dans sa zone de 44. */
const NEW_POST_ICON_SIZE = 26;
const NEW_POST_EDGE = -(size.touchTarget - NEW_POST_ICON_SIZE) / 2;

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  // Le fil, et la recherche de profils posée par-dessus (ses places comptent depuis le haut du fil, sous l'heure).
  body: { flex: 1 },
  // Point 9 : le haut du fil, en tête de chaque liste ; 8 pt d'air avant la première publication (comme avant, sous le
  // filet de l'ancienne barre fixe).
  top: { paddingBottom: space.sm },
  // La ligne de la recherche ouverte, par-dessus la ligne du titre de la liste (même place, même hauteur), au fond de
  // l'écran ; la colonne du contenu sur le site.
  searchBar: { position: "absolute", top: 0, left: 0, right: 0, backgroundColor: color.porcelaine },
  column: { maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  // La barre d'une racine d'onglet (components/screen-header.tsx, TabRootHeader) : 16 pt de marge.
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: space.xs,
    paddingHorizontal: space.md,
    paddingTop: space.md,
    paddingBottom: space.sm,
    // Build 11 : la hauteur de la ligne du titre, même quand la recherche ouverte l'efface (rien ne saute dessous).
    minHeight: space.md + serifLineHeight.display + space.sm,
  },
  // `marginRight: "auto"` : la place qui reste va après le titre ; la loupe et le « + » (croquis 54) restent ensemble à
  // droite (site large compris). `flexShrink` (point 51) : au très grand texte, le titre cède la place et rétrécit sur sa
  // ligne (ONE_LINE_LARGE_TITLE), la loupe et le « + » restent entiers.
  title: { flexShrink: 1, fontFamily: serifFont, fontWeight: "500", fontSize: font.display, lineHeight: serifLineHeight.display, letterSpacing: serifDisplayLetterSpacing, color: color.encre, marginRight: "auto" },
  // La loupe, dans sa zone de 44 pt, à côté du « + ».
  searchButton: { minWidth: size.touchTarget, minHeight: size.touchTarget, alignItems: "center", justifyContent: "center" },
  // Croquis 54 : le « + » (26 pt, comme une icône de rangée d'actions) dans sa zone de 44 pt, qui dépasse dans la marge :
  // le bord du carré rejoint celui du contenu, comme l'icône des messages avant lui.
  newPost: { width: size.touchTarget, height: size.touchTarget, alignItems: "center", justifyContent: "center", marginRight: NEW_POST_EDGE },
  // Croquis 15 : ouverte, le champ arrondi (12) de 40 pt sur la plinthe prend toute la ligne (le titre s'efface,
  // « Annuler » à sa droite) ; texte acierSurPlinthe (seul gris lisible sur la plinthe).
  searchField: {
    flex: 1,
    minHeight: 40,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    backgroundColor: color.plinthe,
    borderRadius: radius.field,
    borderCurve: "continuous",
    paddingLeft: 12,
    paddingRight: space.sm,
  },
  // « Abonnements | Pour vous », puis la phrase qui explique le classement.
  segments: { paddingHorizontal: space.md, paddingBottom: space.sm, gap: space.sm, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  how: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption },
  segmentBody: { flex: 1 },
  hiddenSegment: { display: "none" },
  forYouNote: { fontSize: font.secondary, color: color.acier, textAlign: "center", marginTop: space.lg, paddingHorizontal: space.md, lineHeight: lineHeight.secondary },
  // Point 9 : le haut du fil est dans la liste ; la ligne du titre garde ses 16 pt sous l'heure (comme Spotter).
  content: { paddingBottom: space.xxl, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: color.filet, marginHorizontal: space.md, marginBottom: space.lg },
  footerLoader: { paddingVertical: space.lg },
}));
