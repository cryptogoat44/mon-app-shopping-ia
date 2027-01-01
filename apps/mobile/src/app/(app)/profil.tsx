import { useCallback, useEffect, useRef, useState } from "react";
import { FlatList, Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "@/components/safe-area";
import { useLocalSearchParams, useRouter } from "expo-router";
import type { FollowState, Post, SharedCollectionSummary, UserProfile } from "@monapp/shared-types";
import { ApiError, fetchUserCollections, fetchUserPosts, fetchUserProfile, followUser, unfollowUser } from "@/lib/api";
import { color, font, lineHeight, radius, space, weight } from "@/theme/tokens";
import { getActiveLocale, t } from "@/i18n";
import { FeedIcon, LockIcon, MoreIcon, PhotosIcon, PinIcon } from "@/components/icons";
import { hasSeveralPhotos } from "@/lib/post-extras";
import { appendGridPage, gridCellLabel, profileGrid } from "@/lib/profile-pins";
import { refreshOutcome, type RefreshOutcome } from "@/lib/refresh-band";
import { ProfileStats } from "@/components/profile-count";
import { ProfileLink } from "@/components/profile-link";
import { useReportBlock } from "@/components/report-block-menu";
import { ActionContextMenu, ActionMenu } from "@/components/action-menu";
import { PushedHeader, barIconEdge, useScrolledUnder } from "@/components/screen-header";
import { Button } from "@/components/button";
import { EmptyState, EMPTY_ICON_SIZE, EMPTY_ICON_STROKE } from "@/components/empty-state";
import { LoadFailure } from "@/components/load-failure";
import { loadErrorMessage } from "@/lib/load-error";
import { ProfileTabs } from "@/components/profile-tabs";
import { SectionTitle } from "@/components/section-title";
import { PhotoEdge } from "@/components/photo-edge";
import { AppRefreshControl, FirstLoadPlaceholder, LoadingIndicator } from "@/components/refresh-control";
import { SpotImage } from "@/components/spot-image";
import { TryonThumb, gridPostLabel } from "@/components/tryon-photo";
import { ImageUnavailable } from "@/components/image-unavailable";
import { FriendCollections } from "@/components/friend-collections";
import { withPressed } from "@/theme/pressed";
import { useToast } from "@/lib/toast-context";
import { useAuth } from "@/lib/auth-context";
import { knownFriendCollections, knownPosts, knownProfiles, startedFriendCollections, withinTime } from "@/lib/known-content";
import { collectionsStatus } from "@/lib/collections";
import { keepUnchanged } from "@/lib/same-list";
import { useMessagesStatus } from "@/lib/use-messages-status";
import { followActionFor, followButton, followStateOf, showsPrivateShell } from "@/lib/follow-state";
import { memberListRoute } from "@/lib/member-lists";
import { themedStyles } from "@/theme/themed-styles";
import { Avatar } from "@/components/avatar";
import { FirstWave } from "@/components/rise";
import { FriendShelfCell, FriendShelfSheet, useFriendShelf, type ShelfItem } from "@/components/friend-shelf-grid";
import { currentTab, profileTabs, type ProfileTab } from "@/lib/friend-shelves";
import { frameInnerWidth, PROFILE_GRID_MAX_WIDTH } from "@/lib/cell-width";
import { pieceSmallCellWidth, pieceSmallGap } from "@/lib/piece-grid";
import { buttonLabelMaxScale, buttonPairMaxScale, wordSafeMaxScale } from "@/lib/text-fit";

/** Une rangée de la grille : trois publications, ou trois cases d'une étagère. */
type GridRow = { kind: "posts"; row: Post[] } | { kind: "shelf"; row: ShelfItem[] };

/** Le nom de chaque onglet : « Envies » comme sur son propre profil, « Achats » pour ses achats (« Mes achats » serait
 * faux chez un ami : décision du fondateur du 16 décembre 2026, « Vault » devient « Mes achats ») ; « Publications »
 * pour toutes ses publications. */
function tabLabel(tab: ProfileTab): string {
  return tab === "wishes" ? t.wishlist.title : tab === "vault" ? t.profile.purchases : t.userProfile.posts;
}

function chunk<T>(items: T[], size: number): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += size) rows.push(items.slice(i, i + size));
  return rows;
}

// Profil d'un autre utilisateur (Lot Q, décision 6) : identité, bio,
// compteurs, suivre / ne plus suivre, signaler / bloquer, et ses
// publications — chacune selon sa propre confidentialité (filtrée par le
// serveur). Jamais le nombre de pièces de son Vault. Étagères des amis
// (migration 0058) : ses Envies et son Vault, en lecture seule, dans des
// onglets qui n'apparaissent que si le serveur les annonce (il les a montrés
// à ses amis, et vous en êtes un) ; sinon, l'écran reste celui d'avant.
// Compte privé (lot « vie sociale ») : qui n'est pas un abonné accepté ne voit
// que nom, photo, bio et compteurs, un cadenas et une phrase ; le bouton dit
// « Suivre », puis « Demandé » (le toucher annule la demande).
// Épingles et lien en bio (migration 0049) : ses publications épinglées en
// tête de la grille, avec une marque ; son lien sous la bio (jamais pour un
// compte privé vu par un inconnu : le serveur ne le donne pas).
// Charte d'homogénéité (16 décembre 2026 ; croquis 25 « Le haut d'un profil », validé par le fondateur le même jour) :
// la barre des écrans poussés (R11 : « ‹ », @nom au centre, « ••• » à droite, le menu d'iOS : Signaler ›, Bloquer en
// rouge, R2) ; « Suivre » et « Message », le bouton compact commun, côte à côte (R9) ; suivre change
// l'écran tout de suite et revient en arrière avec un message si le serveur refuse (R26), sans vibrer (R17) ; les
// onglets d'un ami sont ceux de son propre profil (croquis 34, vague 6 : components/text-tabs.tsx), une seule
// rangée, qui ne défile sur le côté que si elle ne tient pas ; l'appui long sur une case de la grille
// ouvre le menu de la publication (R4) ; chargement par la bande commune (retours du build 11, point 9), échec avec
// « Réessayer », vides communs (R16) ;
// tirer pour rafraîchir (R24) ; 16 pt de marge (R19).
const NO_PINS: ReadonlySet<string> = new Set();

/** Essai du build 17 (1er janvier 2027) : les collections d'un ami arrivaient 0,2 à 0,5 s après son profil et poussaient sa grille. À
 * la première ouverture, elles sont lues en même temps que lui ; une fois lu, le profil les attend encore au plus ce temps-là. */
const COLLECTIONS_WAIT_MS = 1000;
const readCollections = (viewerId: string | undefined, id: string) =>
  collectionsStatus().enabled ? startedFriendCollections.start(viewerId, id, fetchUserCollections(id)) : null;
/** Gardées pour la section (components/friend-collections.tsx), qui ne les redemande pas. Plus tard encore : elle reprend la même
 * lecture. Ce membre n'est pas suivi : pas un ami, le serveur n'en montre aucune ; rien à attendre. */
async function settleCollections(viewerId: string | undefined, id: string, reading: Promise<SharedCollectionSummary[]> | null, followed: boolean): Promise<void> {
  if (!reading) return;
  const list = followed ? await withinTime(reading, COLLECTIONS_WAIT_MS) : [];
  if (!list) return;
  startedFriendCollections.drop();
  knownFriendCollections.keep(viewerId, id, { list, followed: String(followed), fresh: true });
}

export default function UserProfileScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { showToast } = useToast();
  // Retours du build 12 dans le simulateur (point 41, 17 décembre 2026) : la largeur d'une case de la grille (trois
  // colonnes, 6 pt entre elles, 640 pt au plus : lib/piece-grid.ts), calculée, donnée au menu d'appui long d'iOS.
  const { width: windowWidth } = useWindowDimensions();
  const cellWidth = pieceSmallCellWidth(windowWidth, PROFILE_GRID_MAX_WIDTH);
  const cellGap = pieceSmallGap(windowWidth, PROFILE_GRID_MAX_WIDTH);
  // Fluidité (30 décembre 2026) : un profil déjà ouvert pendant cette session s'affiche tout de suite, relu sans bruit derrière
  // (lib/known-content.ts) ; la première fois, la bande de chargement, comme avant.
  const viewerId = useAuth().session?.user.id;
  const [known] = useState(() => knownProfiles.get(viewerId, id));
  const [profile, setProfile] = useState<UserProfile | null>(known?.profile ?? null);
  const [posts, setPosts] = useState<Post[] | null>(known?.posts ?? null);
  const [pinnedIds, setPinnedIds] = useState<ReadonlySet<string>>(known?.pinnedIds ?? NO_PINS);
  const [nextCursor, setNextCursor] = useState<string | null>(known?.nextCursor ?? null);
  const [loadingMore, setLoadingMore] = useState(false);
  // Build 11 (erreurs, point 9) : la suite des publications qui n'a pas pu venir le dit, avec « Réessayer » (comme
  // les étagères de cet écran).
  const [moreError, setMoreError] = useState<string | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "not_found" | "error">(known ? "ready" : "loading");
  const followBusy = useRef(false);
  const reportBlock = useReportBlock();
  const { scrolled, scrollProps } = useScrolledUnder();
  // Lot messages : bouton « Message », seulement si la messagerie est disponible.
  const messages = useMessagesStatus();
  // Étagères des amis : l'onglet choisi, et la case ouverte en grand.
  const [tab, setTab] = useState<ProfileTab>("posts");
  const [openEntry, setOpenEntry] = useState<ShelfItem | null>(null);
  const tabs = profileTabs(state === "ready" ? profile?.friendShelves : null);
  const activeTab = currentTab(tab, state === "ready" ? profile : null);
  const refreshKey = String(profile?.isFollowing ?? "");
  const wishesShelf = useFriendShelf(id ?? "", "wishes", Boolean(id) && activeTab === "wishes", refreshKey);
  const vaultShelf = useFriendShelf(id ?? "", "vault", Boolean(id) && activeTab === "vault", refreshKey);
  const shelf = activeTab === "wishes" ? wishesShelf : activeTab === "vault" ? vaultShelf : null;

  // Le profil affiché (null : aucun encore), et les « Suivre » touchés pendant une lecture.
  const shownFor = useRef(known ? (id ?? null) : null);
  const followRuns = useRef(0);
  /** Vrai : le profil et ses publications ont été relus. */
  const load = useCallback(async (quiet = false): Promise<boolean> => {
    if (!id) return false;
    // Tirer pour rafraîchir garde l'écran affiché (seule la bande du haut travaille) ; un profil déjà connu aussi.
    const kept = quiet || shownFor.current === id;
    if (!kept) setState("loading");
    const follows = followRuns.current;
    const collections = kept ? null : readCollections(viewerId, id);
    try {
      const [loadedProfile, page] = await Promise.all([fetchUserProfile(id), fetchUserPosts(id)]);
      // Son propre profil : l'onglet Profil, qui montre aussi le Vault.
      if (loadedProfile.isMe) {
        router.replace("/profile");
        return false;
      }
      await settleCollections(viewerId, id, collections, loadedProfile.isFollowing);
      const grid = profileGrid(page);
      // « Suivre » touché pendant cette lecture : sa réponse, plus récente, reste.
      if (follows === followRuns.current) {
        setProfile(loadedProfile);
        setPosts((current) => keepUnchanged(current, grid.posts));
        setPinnedIds(grid.pinnedIds);
        setNextCursor(page.nextCursor);
      }
      knownProfiles.keep(viewerId, id, { profile: loadedProfile, posts: grid.posts, pinnedIds: grid.pinnedIds, nextCursor: page.nextCursor });
      shownFor.current = id;
      setState("ready");
      return true;
    } catch (e) {
      const gone = e instanceof ApiError && e.status === 404;
      if (gone) knownProfiles.forget(id);
      // Tirer pour relire : l'échec se dit dans la bande. Un profil connu dont la relecture échoue reste ; introuvable, il part.
      if (!quiet && (gone || !kept)) {
        shownFor.current = null;
        setState(gone ? "not_found" : "error");
      }
      return false;
    }
  }, [id, router, viewerId]);

  useEffect(() => {
    load();
  }, [load]);

  /** Le profil, et l'étagère ouverte (Envies, Vault) quand c'est elle qu'on regarde. */
  async function handleRefresh(): Promise<RefreshOutcome> {
    const [read, shelfRead] = await Promise.all([load(true), shelf ? shelf.refresh() : "done"]);
    return refreshOutcome(read && shelfRead !== "failed");
  }

  /** `retry` : « Réessayer » sous la grille ; sinon, la fin de la grille atteinte (pas de relance après un échec). */
  async function handleLoadMore(retry = false) {
    if (!id || !nextCursor || loadingMore || (moreError && !retry)) return;
    setLoadingMore(true);
    setMoreError(null);
    try {
      const page = await fetchUserPosts(id, nextCursor);
      // Une épinglée revient à sa place chronologique : jamais deux fois.
      setPosts((prev) => appendGridPage(prev ?? [], page.posts));
      setNextCursor(page.nextCursor);
    } catch (e) {
      setMoreError(loadErrorMessage(e, t.common.loadMoreError));
    }
    // Plus de `finally` (le compilateur React ne sait pas le lire) ; l'erreur ne relance rien, rendu aux mêmes moments.
    setLoadingMore(false);
  }

  async function handleFollow() {
    if (!profile || followBusy.current) return;
    // Abonné(e) : ne plus suivre. Demande en attente : l'annuler. Sinon : suivre
    // (compte privé : le serveur enregistre une demande).
    const before = profile;
    const action = followActionFor(followStateOf(profile));
    followBusy.current = true;
    followRuns.current += 1;
    // R26 : le bouton et le nombre d'abonnés changent tout de suite ; la réponse du serveur, relue, fait foi.
    const next: FollowState = action === "follow" ? (profile.isPrivate ? "requested" : "following") : "none";
    const wasFollowing = followStateOf(profile) === "following";
    const followersDelta = next === "following" ? 1 : wasFollowing ? -1 : 0;
    setProfile({ ...profile, followState: next, isFollowing: next === "following", followersCount: Math.max(0, profile.followersCount + followersDelta) });
    try {
      if (action === "follow") await followUser(profile.id, "profile");
      else await unfollowUser(profile.id);
      // Les publications « abonnés » apparaissent ou disparaissent : on relit.
      const [loadedProfile, page] = await Promise.all([fetchUserProfile(profile.id), fetchUserPosts(profile.id)]);
      setProfile(loadedProfile);
      const grid = profileGrid(page);
      setPosts(grid.posts);
      setPinnedIds(grid.pinnedIds);
      setNextCursor(page.nextCursor);
      knownProfiles.keep(viewerId, profile.id, { profile: loadedProfile, posts: grid.posts, pinnedIds: grid.pinnedIds, nextCursor: page.nextCursor });
    } catch (e) {
      setProfile(before);
      showToast(e instanceof ApiError ? e.message : t.userProfile.followError);
    }
    followBusy.current = false;
  }

  function openPost(post: Post) {
    // Son écran s'ouvre avec ce que la grille montre déjà (lib/known-content.ts).
    knownPosts.keep(viewerId, post.id, post);
    router.push({ pathname: "/publication", params: { id: post.id } });
  }

  function goBack() {
    if (router.canGoBack()) router.back();
    else router.replace("/feed");
  }

  // Le menu « ••• » du profil (R2) : Signaler ce profil ›, Bloquer en rouge (l'alerte au centre, R3).
  const profileActions = profile ? reportBlock.actionsFor({ userId: profile.id }, { name: profile.displayName, onBlocked: () => goBack() }) : [];
  const nav = (
    <PushedHeader
      onBack={goBack}
      title={state === "ready" && profile ? `@${profile.username}` : undefined}
      scrolled={scrolled}
      right={
        profile ? (
          <View style={barIconEdge("more", 22)}>
            <ActionMenu label={t.userProfile.more} actions={profileActions} testID="profil-options">
              <MoreIcon size={22} tint={color.encre} />
            </ActionMenu>
          </View>
        ) : undefined
      }
    />
  );

  if (state !== "ready" || !profile) {
    return (
      <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
        {nav}
        {state === "loading" ? (
          // Retours du build 11 (point 9, décision du fondateur du 16 décembre 2026 : un seul indicateur de chargement) :
          // la bande commune, en haut, sous la barre (components/refresh-control.tsx), plus la silhouette grise du profil.
          <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
            <FirstLoadPlaceholder maxWidth={PROFILE_GRID_MAX_WIDTH} />
          </ScrollView>
        ) : state === "not_found" ? (
          <EmptyState title={t.userProfile.notFound} style={styles.centered} />
        ) : (
          <View style={styles.centered}>
            <LoadFailure message={t.userProfile.loadError} onRetry={() => void load()} />
          </View>
        )}
      </SafeAreaView>
    );
  }

  const isShell = showsPrivateShell(profile);
  const followState = followStateOf(profile);
  // R30 (glossaire du 16 décembre 2026) : l'état est « Suivi », comme partout ; le toucher ne suit plus (VoiceOver le dit).
  const follow = followButton(followState, t.peopleSearch.following);
  const followHint = followState === "following" ? t.userProfile.unfollowHint : follow.hint;
  // Recette à la plus grande taille du texte (point 69 : « 402 abonnements » et « Message » sortaient de l'écran). Sur la
  // largeur du profil (16 pt de marge, 640 au plus), chaque texte de l'en-tête ne grandit que tant que chacun de ses mots
  // y tient ; les deux boutons côte à côte, que tant que chacun tient dans sa moitié (lib/text-fit.ts ; aucun effet à la
  // taille normale).
  const headerWidth = frameInnerWidth(windowWidth, { maxWidth: PROFILE_GRID_MAX_WIDTH });
  // Le nom, la bio et le lien à côté de la photo (72 pt et son écart), comme sur son propre profil.
  const whoWidth = headerWidth - 72 - space.md;
  const buttonsCap = messages.enabled ? buttonPairMaxScale([follow.label, t.messages.messageButton], headerWidth, "compact") : buttonLabelMaxScale(follow.label, headerWidth, "compact");

  const header = (
    <View style={styles.header}>
      <View style={styles.head}>
        <Avatar uri={profile.avatarUrl} userId={profile.id} displayName={profile.displayName} username={profile.username} size={72} accessibilityLabel={profile.displayName} />
        <View style={styles.who}>
          {/* Son @nom est déjà le titre de la barre. */}
          <Text style={styles.name} accessibilityRole="header" maxFontSizeMultiplier={wordSafeMaxScale(profile.displayName, font.body, whoWidth)}>
            {profile.displayName}
          </Text>
          {profile.bio ? (
            <Text style={styles.bio} maxFontSizeMultiplier={wordSafeMaxScale(profile.bio, font.secondary, whoWidth)}>
              {profile.bio}
            </Text>
          ) : null}
          <ProfileLink url={profile.linkUrl} align="start" />
        </View>
      </View>
      {/* Compte privé vu par un inconnu : jamais le nombre de publications, et les deux compteurs restent du texte (ses listes
          ne s'ouvrent qu'à ses abonnés acceptés). Sinon, chacun ouvre sa liste. */}
      <View style={styles.stats}>
        <ProfileStats
          items={[
            ...(isShell ? [] : [{ value: profile.postsCount, label: t.profile.posts, accessibilityLabel: t.profile.postsCount(profile.postsCount) }]),
            {
              value: profile.followersCount,
              label: t.profile.followers,
              accessibilityLabel: isShell ? t.userProfile.followers(profile.followersCount) : t.memberLists.openFollowers(profile.followersCount),
              onPress: isShell ? undefined : () => router.push(memberListRoute("followers", profile.id)),
              testID: "ouvrir-abonnes",
            },
            {
              value: profile.followingCount,
              label: t.profile.followingCount,
              accessibilityLabel: isShell ? t.userProfile.following(profile.followingCount) : t.memberLists.openFollowing(profile.followingCount),
              onPress: isShell ? undefined : () => router.push(memberListRoute("following", profile.id)),
              testID: "ouvrir-abonnements",
            },
          ]}
        />
      </View>
      {/* Croquis 25 : « Suivre » et « Message », côte à côte, le bouton compact commun. « Suivre » est l'action forte de la
          page : en noir. Suivi ou demandé : la même pilule en gris, le mot en gris aussi, sans gras, comme dans les listes. */}
      <View style={styles.actions}>
        <Button
          variant={follow.primary ? "primary" : "secondary"}
          quiet={!follow.primary}
          size="compact"
          label={follow.label}
          accessibilityHint={followHint}
          onPress={() => void handleFollow()}
          style={follow.primary ? styles.actionButton : [styles.actionButton, styles.actionState]}
          maxFontSizeMultiplier={buttonsCap}
          testID="bouton-suivre"
        />
        {messages.enabled ? (
          <Button
            variant="secondary"
            size="compact"
            label={t.messages.messageButton}
            accessibilityLabel={t.messages.messageButtonLabel(profile.displayName)}
            onPress={() => router.push({ pathname: "/conversation", params: { userId: profile.id } })}
            style={styles.actionButton}
            maxFontSizeMultiplier={buttonsCap}
            testID="bouton-message"
          />
        ) : null}
      </View>
      {isShell ? (
        <View style={styles.shell} testID="profil-prive">
          <View accessible accessibilityLabel={t.privateAccount.lockLabel}>
            <LockIcon size={28} tint={color.acier} />
          </View>
          <Text style={styles.shellText}>{t.privateAccount.shellNotice}</Text>
        </View>
      ) : (
        <>
          {/* Lot collections : ses collections montrées aux amis (rien pour les autres). */}
          <FriendCollections userId={profile.id} displayName={profile.displayName} refreshKey={String(profile.isFollowing)} />
          {tabs.length > 1 ? (
            <>
              {/* Étagères des amis : les onglets, seulement ceux que le serveur annonce. Vague 6 (16 décembre 2026,
                  croquis 34) : les onglets de son propre profil (components/text-tabs.tsx), pour que les deux
                  profils se ressemblent : toute la largeur, le trait qui glisse sous l'onglet ouvert, le petit toucher
                  de la barre du bas (R17, donné par les onglets). Une seule
                  rangée, qui défile sur le côté seulement quand elle ne tient pas (320 points avec un grand texte) :
                  jamais un onglet seul sur une deuxième ligne, où il se lirait comme un titre. Une seule rangée par
                  écran : aucun souvenir d'un autre profil (`memory={null}`). */}
              <View style={styles.tabsRow}>
                <ProfileTabs
                  label={t.friendShelves.tabsLabel}
                  options={tabs.map((name) => ({ value: name, label: tabLabel(name) }))}
                  value={activeTab}
                  onChange={setTab}
                  testID="onglets-ami"
                />
              </View>
              {activeTab === "posts" ? null : <Text style={styles.shelfHint}>{t.friendShelves.shownBecauseFriends}</Text>}
            </>
          ) : (
            <SectionTitle title={t.userProfile.posts} detail={profile.postsCount > 0 ? profile.postsCount.toLocaleString(getActiveLocale()) : undefined} style={styles.sectionTitle} />
          )}
        </>
      )}
    </View>
  );

  // Une étagère : chargement, erreur (hors ligne compris, avec « Réessayer ») ou vide : les états communs (R16).
  const shelfEmpty = !shelf ? null : shelf.status === "error" ? (
    <LoadFailure message={shelf.error ?? t.friendShelves.loadError} onRetry={shelf.reload} />
  ) : shelf.status === "ready" ? (
    <EmptyState title={activeTab === "wishes" ? t.friendShelves.emptyWishes : t.friendShelves.emptyVault} />
  ) : (
    // L'étagère se charge sous le profil déjà là : la même roue, en haut de la grille (components/refresh-control.tsx).
    <LoadingIndicator style={styles.footer} />
  );

  /** L'appui long sur une case de la grille (R4) : la publication s'ouvre, ou se signale. */
  function cellActions(post: Post) {
    return [
      { key: "open", label: t.messageActions.viewPost, onPress: () => openPost(post) },
      ...reportBlock.actionsFor({ userId: post.author.id, postId: post.id }, { name: post.author.displayName, onBlocked: () => goBack(), onReported: () => setPosts((prev) => (prev ? prev.filter((p) => p.id !== post.id) : prev)) }),
    ];
  }

  return (
    <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
      {nav}
      <FirstWave>
      <FlatList<GridRow>
        data={
          isShell
            ? []
            : shelf
              ? chunk(shelf.items, 3).map((row) => ({ kind: "shelf" as const, row }))
              : chunk(posts ?? [], 3).map((row) => ({ kind: "posts" as const, row }))
        }
        keyExtractor={(item) => (item.kind === "posts" ? item.row.map((post) => post.id).join("-") : item.row.map((entry) => `${entry.kind}-${entry.item.id}`).join("-"))}
        contentContainerStyle={styles.content}
        ListHeaderComponent={header}
        refreshControl={<AppRefreshControl onRefresh={handleRefresh} />}
        {...scrollProps}
        renderItem={({ item }) =>
          item.kind === "shelf" ? (
            <View style={[styles.gridRow, { gap: cellGap, marginBottom: cellGap }]}>
              {item.row.map((entry) => (
                <FriendShelfCell key={`${entry.kind}-${entry.item.id}`} entry={entry} onOpen={setOpenEntry} />
              ))}
            </View>
          ) : (
          <View style={[styles.gridRow, { gap: cellGap, marginBottom: cellGap }]}>
            {item.row.map((post) => (
              // Point 41 (17 décembre 2026) : la largeur de la case (lib/piece-grid.ts), calculée, donnée au menu d'iOS.
              <View key={post.id} style={[styles.cellBox, { width: cellWidth }]}>
                <ActionContextMenu actions={cellActions(post)} width={cellWidth}>
                  {(menu) => (
                    <Pressable
                      style={withPressed(styles.cell)}
                      onPress={() => openPost(post)}
                      {...menu}
                      accessibilityRole="button"
                      accessibilityLabel={gridCellLabel(gridPostLabel(post, t.postDetail.title), pinnedIds.has(post.id))}
                    >
                      {/* Grille : miniature (480 px) d'une photo publiée ; image HD du
                          marchand pour un « achat » ; repli sur l'image d'origine.
                          Image retirée par la modération : « Image indisponible ». */}
                      {post.mediaUrl === null ? (
                        <ImageUnavailable variant="tile" />
                      ) : post.tryon ? (
                        <TryonThumb post={post} />
                      ) : (
                        <SpotImage
                          size="small"
                          hdUri={post.mediaUrl}
                          fallbackUri={post.mediaThumbUrl ?? post.mediaHdUrl ?? post.mediaUrl}
                          style={styles.fill}
                          fit="cover"
                          recyclingKey={post.id}
                        />
                      )}
                      <PhotoEdge corner={radius.tileSmall} />
                      {/* Plusieurs photos (migration 0047) : une petite marque dans le coin. */}
                      {hasSeveralPhotos(post) ? (
                        <View style={styles.photosMark} accessible accessibilityLabel={t.carousel.morePhotos}>
                          <PhotosIcon size={14} tint={color.surDisque} />
                        </View>
                      ) : null}
                      {/* Épinglée (migration 0049) : une punaise dans l'autre coin ;
                          VoiceOver lit « Épinglée » dans le libellé de la case. */}
                      {pinnedIds.has(post.id) ? (
                        <View style={styles.pinMark} testID="marque-epinglee">
                          <PinIcon size={14} tint={color.surDisque} />
                        </View>
                      ) : null}
                    </Pressable>
                  )}
                </ActionContextMenu>
              </View>
            ))}
          </View>
          )
        }
        ListEmptyComponent={
          isShell ? null : shelf ? (
            shelfEmpty
          ) : (
            <EmptyState icon={<FeedIcon size={EMPTY_ICON_SIZE} tint={color.acier} strokeWidth={EMPTY_ICON_STROKE} />} title={t.userProfile.noPostsNamed(profile.displayName)} />
          )
        }
        onEndReached={isShell ? undefined : shelf ? shelf.loadMore : () => void handleLoadMore()}
        onEndReachedThreshold={0.4}
        ListFooterComponent={
          shelf ? (
            shelf.loadingMore ? (
              <LoadingIndicator style={styles.footer} />
            ) : shelf.moreError ? (
              <LoadFailure message={shelf.moreError} onRetry={shelf.retryMore} />
            ) : null
          ) : loadingMore ? (
            <LoadingIndicator style={styles.footer} />
          ) : moreError ? (
            <LoadFailure message={moreError} onRetry={() => void handleLoadMore(true)} />
          ) : null
        }
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
      />
      </FirstWave>
      <FriendShelfSheet entry={openEntry} onClose={() => setOpenEntry(null)} />
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  centered: { flex: 1, justifyContent: "center" },
  content: { paddingHorizontal: space.page, paddingBottom: space.xxl, maxWidth: 640, alignSelf: "center", width: "100%" },
  header: { paddingTop: space.sm, paddingBottom: space.md },
  fill: { width: "100%", height: "100%" },
  // Le même haut de profil que le sien (app/(app)/(tabs)/profile/index.tsx).
  head: { flexDirection: "row", alignItems: "center", gap: space.md },
  who: { flex: 1 },
  name: { fontSize: font.body, lineHeight: lineHeight.body, fontWeight: weight.semibold, color: color.encre },
  bio: { fontSize: font.secondary, color: color.encre, marginTop: 2, lineHeight: lineHeight.secondary },
  stats: { paddingTop: space.md },
  // Croquis 25 : les deux boutons compacts côte à côte, sur toute la largeur, 8 pt entre eux.
  actions: { flexDirection: "row", gap: space.sm, marginTop: space.md },
  actionButton: { flex: 1 },
  // `quiet` ôte les marges d'un mot posé seul : la pilule garde les siennes.
  actionState: { paddingHorizontal: space.md },
  sectionTitle: { marginBottom: 0 },
  shell: { alignItems: "center", gap: space.sm, marginTop: space.xl, paddingHorizontal: space.lg },
  shellText: { fontSize: font.secondary, color: color.acier, textAlign: "center", lineHeight: lineHeight.secondary },
  gridRow: { flexDirection: "row" },
  // La case : sa largeur (un tiers de la rangée) vient de cette vue ; la case touchable la remplit.
  cellBox: { aspectRatio: 4 / 5 },
  cell: { width: "100%", aspectRatio: 4 / 5, borderRadius: radius.tileSmall, borderCurve: "continuous", overflow: "hidden", backgroundColor: color.plinthe },
  photosMark: { position: "absolute", top: 6, right: 6, width: 22, height: 22, borderRadius: radius.full, backgroundColor: color.disque, alignItems: "center", justifyContent: "center" },
  pinMark: { position: "absolute", top: 6, left: 6, width: 22, height: 22, borderRadius: radius.full, backgroundColor: color.disque, alignItems: "center", justifyContent: "center" },
  // Croquis 34 : les onglets d'un bord à l'autre de l'écran (la liste a ses marges de 16 pt, la rangée les annule),
  // comme sur son propre profil ; une seule rangée (components/text-tabs.tsx la fait défiler si elle ne tient pas).
  tabsRow: { alignSelf: "stretch", marginHorizontal: -space.page, marginTop: space.md },
  shelfHint: { alignSelf: "flex-start", fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, marginTop: space.sm },
  footer: { paddingVertical: space.lg },
}));
