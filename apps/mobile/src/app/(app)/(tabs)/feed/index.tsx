import { memo, useCallback, useEffect, useRef, useState } from "react";
import { Platform, Text, View, type FlatList } from "react-native";
import { SafeAreaView } from "@/components/safe-area";
import { useFocusEffect, useRouter } from "expo-router";
import type { Post } from "@monapp/shared-types";
import { fetchFeed, fetchForYou } from "@/lib/api";
import { track } from "@/lib/analytics";
import { appendUnique, fetchUntilShown, forYouShown, noteForYouFailure, rememberSegment, rememberedSegment, type FeedSegment } from "@/lib/for-you";
import { TextTabs } from "@/components/text-tabs";
import { LoadFailure } from "@/components/load-failure";
import { AccountSuggestions } from "@/components/account-suggestions";
import { FeedIcon, NewPostIcon, SearchIcon } from "@/components/icons";
import { ProfileSearchCancel, ProfileSearchInput, ProfileSearchPanel, useProfileSearch } from "@/components/profile-search";
import { color, font, lineHeight, size, space } from "@/theme/tokens";
import { useReportBlock } from "@/components/report-block-menu";
import { EmptyState, EMPTY_ICON_SIZE, EMPTY_ICON_STROKE } from "@/components/empty-state";
import { CapsuleRoom } from "@/components/capsule-room";
import { Pinned, PinnedTitle, usePinnedTitle } from "@/components/pinned-title";
import { AppRefreshControl, FirstLoadPlaceholder, LoadingIndicator } from "@/components/refresh-control";
import { HEADER_HEIGHT, HEADER_ICON_SIZE, HeaderButton, TabRootHeader } from "@/components/screen-header";
import { PostCard } from "@/components/post-card";
import { useAuth } from "@/lib/auth-context";
import { t } from "@/i18n";
import { themedStyles } from "@/theme/themed-styles";
import { useTabBarSpace } from "@/lib/use-tab-bar-space";
import { useTabScrollToTop } from "@/lib/use-tab-scroll-to-top";
import { keepUnchanged } from "@/lib/same-list";
import { knownPosts } from "@/lib/known-content";
import { errorKind, loadErrorMessage } from "@/lib/load-error";
import { useResumeRefresh } from "@/lib/use-resume-refresh";
import { mergeFeedOnFocus, takeOwnPost } from "@/lib/feed-focus-merge";
import { freshCount, type RefreshOutcome } from "@/lib/refresh-band";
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
  return <PostCard post={post} menuActions={menuFor(post)} onPressAuthor={() => onAuthor(post)} onOpenComments={onComments} />;
});

// Charte d'homogénéité (16 décembre 2026) : la barre d'une racine d'onglet (R11 : le grand titre à gauche, 16 pt de
// marge, un filet seulement quand le fil passe dessous, R32) ; à droite, la loupe (44 pt) qui ouvre la recherche de
// profils sur place (croquis 15 : le champ arrondi de 12, « Annuler »), puis le « + » de la publication (croquis 54,
// 16 décembre 2026 ; avant, l'icône des messages, devenus un onglet) ; « Abonnements | Pour vous » en pastilles compactes (R14) ; « ••• » et l'appui long d'une publication
// ouvrent le menu d'iOS (R2, R4 ; croquis 24) ; 28 pt de vide entre deux publications, sans filet (version 6) ; un fil vide est l'écran vide commun (R16, croquis 26 : une phrase,
// UNE action) ; tirer pour rafraîchir a la bande commune (R24), qui dit combien de publications sont nouvelles.
export default function FeedScreen() {
  const router = useRouter();
  // Retours du build 3 (point 5) : la barre flotte au-dessus des deux listes ; la dernière publication remonte au-dessus d'elle.
  const tabBarSpace = useTabBarSpace();
  const { session, profile } = useAuth();
  const myId = session?.user.id;
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const reportBlock = useReportBlock();
  // Lot « découverte » : « Abonnements | Pour vous ». Chaque fil garde sa
  // liste, sa suite et sa position (les deux listes restent montées) ; le
  // choix est gardé pour la session. Serveur d'avant ce lot : pas de choix.
  // Analyse « premier lancement » (16 décembre 2026) : un membre qui ne suit encore personne arrive sur « Pour vous ».
  const [segment, setSegment] = useState<FeedSegment>(() => rememberedSegment(profile?.followingCount));
  const [withForYou, setWithForYou] = useState(forYouShown);
  const [forYouPosts, setForYouPosts] = useState<Post[] | null>(null);
  const [forYouNext, setForYouNext] = useState<number | null>(null);
  const [forYouError, setForYouError] = useState<string | null>(null);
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
  const forYouShownRef = useRef(false);
  const { showToast } = useToast();
  // Comptes bloqués depuis cet écran : retirés aussi des suggestions.
  const [blockedIds, setBlockedIds] = useState<string[]>([]);
  // Retours du build 4 (point 2) : toucher « Fil » quand on y est déjà remonte la liste AFFICHÉE
  // (les deux restent montées : l'aiguillage choisit au moment du toucher).
  const forYouList = useRef<FlatList<Post>>(null);
  const followingList = useRef<FlatList<Post>>(null);
  // Tirer pour relire : le titre reste en haut, la bande s'ouvre dessous (chaque liste a le sien).
  const forYouTitle = usePinnedTitle(() => forYouList.current);
  const followingTitle = usePinnedTitle(
    () => followingList.current,
    // Noté par la liste elle-même, sans rien redessiner.
    (event) => {
      followingAtTop.current = event.nativeEvent.contentOffset.y <= 0;
    }
  );
  // Une liste qu'on relit n'appelle pas sa suite.
  const rereading = useRef({ following: false, forYou: false });
  // Build 11 : la recherche de profils ouverte sur place, et le haut de son panneau (bas de la ligne du titre).
  const profileSearch = useProfileSearch();
  // VoiceOver : la recherche de profils ouverte couvre le fil ; les choix et les publications dessous sortent de son
  // parcours, comme l'accueil de Spotter sous sa recherche (analyse VoiceOver du 16 décembre 2026).
  const hiddenBehindSearch = profileSearch.active ? ({ accessibilityElementsHidden: true, importantForAccessibility: "no-hide-descendants" } as const) : {};
  // Le bas de la ligne de la recherche ouverte (sa hauteur mesurée) ; d'emblée, la hauteur de la ligne du titre (le
  // panneau ne passe jamais, même une image, par-dessus le champ).
  const [searchTop, setSearchTop] = useState<number>(HEADER_HEIGHT + space.sm);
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
    // Fluidité (30 décembre 2026) : son écran s'ouvre avec ce que la carte montre déjà (lib/known-content.ts).
    knownPosts.keep(myId, post.id, post);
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

  /** Les publications relues ; `null` : échec. */
  const loadForYou = useCallback(async (): Promise<Post[] | null> => {
    try {
      const page = await fetchUntilShown(fetchForYou);
      forYouShownRef.current = true;
      // Fluidité (30 décembre 2026) : relues sans rien de nouveau, les publications gardent leur objet : leurs cartes ne se redessinent pas.
      setForYouPosts((prev) => keepUnchanged(prev, page.posts));
      setForYouNext(page.nextOffset);
      setForYouError(null);
      setForYouMoreError(null);
      return page.posts;
    } catch (e) {
      forYouFailed(e);
      return null;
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

  async function handleForYouRefresh(): Promise<RefreshOutcome> {
    rereading.current.forYou = true;
    const read = await loadForYou();
    rereading.current.forYou = false;
    return read ? { fresh: freshCount(forYouPosts, read) } : "failed";
  }

  /** `retry` : « Réessayer » sous la liste ; sinon, la fin de la liste atteinte (pas de relance après un échec). */
  async function handleForYouMore(retry = false) {
    if (forYouNext === null || forYouLoadingMore || rereading.current.forYou || (forYouMoreError && !retry)) return;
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

  /** `manual` : « tirer pour relire » ; un échec, publications déjà affichées, le dit alors une fois. Rend les publications relues, ou
   * `null` en échec. */
  const load = useCallback(async (manual = false): Promise<Post[] | null> => {
    try {
      const page = await fetchFeed();
      followingShown.current = true;
      setPosts((prev) => keepUnchanged(prev, page.posts));
      setNextCursor(page.nextCursor);
      setError(null);
      setMoreError(null);
      return page.posts;
    } catch (e) {
      const message = loadErrorMessage(e, t.feed.loadError);
      if (!followingShown.current) setError(message);
      else if (manual && errorKind(e) !== "offline") showToast(message);
      return null;
    }
    // Lot 7 (fluidité) : le message court, stable, nommé (même raison que plus haut).
  }, [showToast]);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      // Un essai vient d'être publié (components/tryon-publish-sheet.tsx) : « Abonnements », tout en haut, où il paraît.
      if (takeOwnPost()) {
        rememberSegment("following");
        setSegment("following");
        followingAtTop.current = true;
        followingList.current?.scrollToOffset({ offset: 0, animated: false });
      }
      fetchFeed()
        .then((page) => {
          if (!cancelled) {
            followingShown.current = true;
            // Fusionnée avec ce qui est affiché (la place, les pages chargées et leur suite restent), et non plus
            // remplacée (la liste revenait coupée à la première page).
            const merged = mergeFeedOnFocus(postsRef.current, page.posts, followingAtTop.current);
            setPosts((prev) => keepUnchanged(prev, merged.posts));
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

  async function handleRefresh(): Promise<RefreshOutcome> {
    rereading.current.following = true;
    const read = await load(true);
    rereading.current.following = false;
    return read ? { fresh: freshCount(posts, read) } : "failed";
  }

  /** `retry` : « Réessayer » sous la liste ; sinon, la fin de la liste atteinte (pas de relance après un échec). */
  async function handleLoadMore(retry = false) {
    if (!nextCursor || loadingMore || rereading.current.following || (moreError && !retry)) return;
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

  // Retours du fondateur sur le build 11 (point 9, 17 décembre 2026) : la ligne du titre (« Fil », la loupe, le « + ») et le
  // choix « Abonnements | Pour vous » sont en tête de chacune des deux listes et défilent avec elles, comme le titre de
  // Spotter. Quand on tire la liste, cette ligne reste en place et la bande de rechargement s'ouvre entre elle et la première
  // publication (26 décembre 2026, components/pinned-title.tsx). Rien de fixe au-dessus du fil : plus
  // de filet (R32 ne s'applique qu'à une barre fixe). Chaque liste a le sien (une seule est montrée à la fois).
  const titleRow = (
    <>
      {/* Version 6 : « Abonnements » et « Pour vous » à la place du titre, dans la police des titres ; sans « Pour vous »
          (serveur d'avant), le titre de l'écran. À droite, nues, la loupe puis le « + » (croquis 54). Build 11 (croquis
          15 « Rechercher un profil, sur place ») : la loupe ouvre la recherche sur place, sur cette ligne, clavier ouvert
          (components/profile-search.tsx) ; l'écran « Rechercher un profil » reste pour les autres chemins. Le « + » ouvre
          directement « Nouvelle publication », sans menu. */}
      <TabRootHeader
        title={t.feed.title}
        titles={
          withForYou ? (
            <TextTabs
              variant="titles"
              gutter={0}
              testID="fil-onglets"
              label={t.forYou.tabsLabel}
              options={[
                { value: "following", label: t.forYou.tabFollowing },
                { value: "forYou", label: t.forYou.tabForYou },
              ]}
              value={segment}
              onChange={chooseSegment}
            />
          ) : undefined
        }
        right={
          <>
            <HeaderButton
              label={t.feed.searchProfiles}
              hint={t.feed.searchProfilesHint}
              icon={<SearchIcon size={HEADER_ICON_SIZE} tint={color.encre} />}
              onPress={openProfileSearch}
              testID="fil-rechercher-profil"
            />
            <HeaderButton
              label={t.publish.title}
              icon={<NewPostIcon size={HEADER_ICON_SIZE} tint={color.encre} />}
              edge="newPost"
              onPress={() => router.push("/post-item/new")}
              testID="fil-nouvelle-publication"
            />
          </>
        }
      />
    </>
  );

  // Comment « Pour vous » est classé : toujours affiché, jamais derrière un geste. Sous les comptes à découvrir, juste
  // au-dessus des publications qu'il explique : la page s'ouvre sur des visages.
  const how = <Text style={styles.how}>{t.forYou.how}</Text>;

  return (
    <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
      {/* Le fil et, ouverte, la recherche de profils posée par-dessus. */}
      <View style={styles.body}>
      {/* « Pour vous » : monté dès qu'il a été ouvert, caché sans être démonté quand on revient aux abonnements. */}
      {withForYou && (segment === "forYou" || forYouPosts !== null) ? (
        <View style={[styles.segmentBody, segment === "forYou" ? null : styles.hiddenSegment]} {...hiddenBehindSearch}>
          {forYouPosts === null && forYouError ? (
            <View style={styles.content}>
              <View style={styles.top}>{titleRow}</View>
              {how}
              <LoadFailure message={forYouError} onRetry={retryForYou} />
            </View>
          ) : (
            // Retours du build 11 (point 9) : le premier chargement est la bande commune, en haut de la liste déjà posée
            // (components/refresh-control.tsx), plus des silhouettes au milieu.
            <Pinned.FlatList
              ref={forYouList}
              {...forYouTitle.scrollProps}
              data={forYouPosts ?? []}
              keyExtractor={(post) => post.id}
              initialNumToRender={3}
              maxToRenderPerBatch={3}
              windowSize={5}
              removeClippedSubviews={Platform.OS !== "web"}
              contentContainerStyle={[styles.content, { paddingBottom: tabBarSpace }]}
              scrollIndicatorInsets={{ bottom: tabBarSpace }}
              refreshControl={<AppRefreshControl pinned={forYouTitle} onRefresh={handleForYouRefresh} />}
              renderItem={({ item: post }) => (
                // Publications de membres que l'on ne suit pas : toujours « signaler / bloquer » (règle 1.2 d'Apple).
                <FeedPost post={post} menuFor={postMenu} onAuthor={openAuthor} onComments={openComments} />
              )}
              ListHeaderComponent={
                <>
                  <PinnedTitle pinned={forYouTitle} style={styles.top}>
                    {titleRow}
                  </PinnedTitle>
                  {/* Hors ligne : la capsule ne couvre pas la première publication (essai du build 17, 1er janvier 2027). */}
                  <CapsuleRoom atTop={forYouTitle.pin.atTop} />
                  {forYouPosts === null ? null : <AccountSuggestions hiddenIds={blockedIds} onFollowed={() => void load()} />}
                  {how}
                  {forYouPosts === null ? <FirstLoadPlaceholder /> : null}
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
            <View style={styles.top}>{titleRow}</View>
            <LoadFailure message={error} onRetry={retryFollowing} />
          </View>
        ) : (
          // Retours du build 11 (point 9) : le premier chargement est la bande commune, en haut de la liste déjà posée
          // (components/refresh-control.tsx), plus des silhouettes au milieu.
          <Pinned.FlatList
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
            refreshControl={<AppRefreshControl pinned={followingTitle} onRefresh={handleRefresh} />}
            {...followingTitle.scrollProps}
            renderItem={({ item: post }) => (
              // Ses propres publications (Lot F) : pas de « signaler / bloquer ».
              <FeedPost post={post} menuFor={postMenu} onAuthor={openAuthor} onComments={openComments} />
            )}
            ListHeaderComponent={
              <>
                <PinnedTitle pinned={followingTitle} style={styles.top}>
                  {titleRow}
                </PinnedTitle>
                <CapsuleRoom atTop={followingTitle.pin.atTop} />
              </>
            }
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
            <ProfileSearchInput search={profileSearch} />
            <ProfileSearchCancel search={profileSearch} />
          </View>
        </View>
      ) : null}
      </View>
    </SafeAreaView>
  );
}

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
  // La ligne de la recherche ouverte : sur celle de la barre (components/screen-header.tsx, TabRootHeader), 8 pt sous l'heure
  // comme l'écran de la recherche de profils.
  header: { paddingTop: space.sm, flexDirection: "row", alignItems: "center", gap: space.cell, paddingHorizontal: space.page, minHeight: HEADER_HEIGHT + space.sm },
  // La phrase qui explique le classement : 28 sous les comptes à découvrir (qui finissent par 20), 12 au-dessus de la
  // première photo de profil (sa ligne en garde 8).
  how: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption, paddingHorizontal: space.page, marginTop: space.sm, marginBottom: space.xs },
  segmentBody: { flex: 1 },
  hiddenSegment: { display: "none" },
  forYouNote: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, textAlign: "center", marginTop: space.sm, paddingHorizontal: space.page },
  // Point 9 : le haut du fil est dans la liste ; la ligne du titre garde ses 16 pt sous l'heure (comme Spotter).
  content: { paddingBottom: space.xxl, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  footerLoader: { paddingVertical: space.lg },
}));
