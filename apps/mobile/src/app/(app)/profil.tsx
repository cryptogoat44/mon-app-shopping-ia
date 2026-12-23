import { useCallback, useEffect, useRef, useState } from "react";
import { FlatList, Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import type { FollowState, Post, UserProfile } from "@monapp/shared-types";
import { ApiError, fetchUserPosts, fetchUserProfile, followUser, unfollowUser } from "@/lib/api";
import { color, font, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { getActiveLocale, t } from "@/i18n";
import { FeedIcon, LockIcon, MoreIcon, PhotosIcon, PinIcon } from "@/components/icons";
import { hasSeveralPhotos } from "@/lib/post-extras";
import { appendGridPage, gridCellLabel, profileGrid } from "@/lib/profile-pins";
import { ProfileCount } from "@/components/profile-count";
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
import { ImageUnavailable } from "@/components/image-unavailable";
import { FriendCollections } from "@/components/friend-collections";
import { withPressed } from "@/theme/pressed";
import { useToast } from "@/lib/toast-context";
import { useMessagesStatus } from "@/lib/use-messages-status";
import { followActionFor, followButton, followStateOf, showsPrivateShell } from "@/lib/follow-state";
import { memberListRoute } from "@/lib/member-lists";
import { themedStyles } from "@/theme/themed-styles";
import { Avatar } from "@/components/avatar";
import { FriendShelfCell, FriendShelfSheet, useFriendShelf, type ShelfItem } from "@/components/friend-shelf-grid";
import { currentTab, profileTabs, type ProfileTab } from "@/lib/friend-shelves";
import { frameInnerWidth, PROFILE_GRID_MAX_WIDTH } from "@/lib/cell-width";
import { pieceSmallCellWidth, pieceSmallGap } from "@/lib/piece-grid";
import { buttonLabelMaxScale, buttonPairMaxScale, centeredSlack, smallestCap, wordSafeMaxScale } from "@/lib/text-fit";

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
// ouvre le menu de la publication (R4) ; chargement par la roue commune (retours du build 11, point 9), échec avec
// « Réessayer », vides communs (R16) ;
// tirer pour rafraîchir (R24) ; 20 pt de marge (R19).
export default function UserProfileScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { showToast } = useToast();
  // Retours du build 12 dans le simulateur (point 41, 17 décembre 2026) : la largeur d'une case de la grille (trois
  // colonnes, 6 pt entre elles, 640 pt au plus : lib/piece-grid.ts), calculée, donnée au menu d'appui long d'iOS.
  const { width: windowWidth, fontScale } = useWindowDimensions();
  const cellWidth = pieceSmallCellWidth(windowWidth, PROFILE_GRID_MAX_WIDTH);
  const cellGap = pieceSmallGap(windowWidth, PROFILE_GRID_MAX_WIDTH);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [pinnedIds, setPinnedIds] = useState<ReadonlySet<string>>(new Set());
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  // Build 11 (erreurs, point 9) : la suite des publications qui n'a pas pu venir le dit, avec « Réessayer » (comme
  // les étagères de cet écran).
  const [moreError, setMoreError] = useState<string | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "not_found" | "error">("loading");
  const followBusy = useRef(false);
  const [refreshing, setRefreshing] = useState(false);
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

  const load = useCallback(async (quiet = false) => {
    if (!id) return;
    // Tirer pour rafraîchir garde l'écran affiché (seule la roue du haut tourne).
    if (!quiet) setState("loading");
    try {
      const [loadedProfile, page] = await Promise.all([fetchUserProfile(id), fetchUserPosts(id)]);
      // Son propre profil : l'onglet Profil, qui montre aussi le Vault.
      if (loadedProfile.isMe) {
        router.replace("/profile");
        return;
      }
      setProfile(loadedProfile);
      const grid = profileGrid(page);
      setPosts(grid.posts);
      setPinnedIds(grid.pinnedIds);
      setNextCursor(page.nextCursor);
      setState("ready");
    } catch (e) {
      if (!quiet) setState(e instanceof ApiError && e.status === 404 ? "not_found" : "error");
    }
  }, [id, router]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleRefresh() {
    setRefreshing(true);
    await load(true);
    setRefreshing(false);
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
    } finally {
      setLoadingMore(false);
    }
  }

  async function handleFollow() {
    if (!profile || followBusy.current) return;
    // Abonné(e) : ne plus suivre. Demande en attente : l'annuler. Sinon : suivre
    // (compte privé : le serveur enregistre une demande).
    const before = profile;
    const action = followActionFor(followStateOf(profile));
    followBusy.current = true;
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
    } catch (e) {
      setProfile(before);
      showToast(e instanceof ApiError ? e.message : t.userProfile.followError);
    } finally {
      followBusy.current = false;
    }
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
          // Retours du build 11 (point 9, décision du fondateur du 16 décembre 2026 : un seul indicateur de chargement,
          // celui de Spotter) : la roue de « tirer pour rafraîchir » tourne en haut, sous la barre
          // (components/refresh-control.tsx), plus la silhouette grise du profil.
          <ScrollView contentContainerStyle={styles.content} refreshControl={<AppRefreshControl refreshing={false} loading />} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
            <FirstLoadPlaceholder />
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
  // largeur du profil (20 pt de marge, 640 au plus), chaque texte de l'en-tête ne grandit que tant que chacun de ses mots
  // y tient ; les deux boutons côte à côte, que tant que chacun tient dans sa moitié (lib/text-fit.ts ; aucun effet à la
  // taille normale).
  const headerWidth = frameInnerWidth(windowWidth, { maxWidth: PROFILE_GRID_MAX_WIDTH });
  // Version 6 : le nom et les deux compteurs à côté de la photo (72 pt et son écart), comme sur son propre profil.
  const whoWidth = headerWidth - 72 - space.md;
  const countsCap = smallestCap(
    ...[t.userProfile.followers(profile.followersCount), t.userProfile.following(profile.followingCount)].map((count) => wordSafeMaxScale(count, font.caption, whoWidth))
  );
  // Le vide de leurs zones de 44 pt : le nom et les nombres restent au milieu de la photo.
  const air = centeredSlack(lineHeight.caption, fontScale);
  const countsAir = { marginTop: space.xs - air, marginBottom: -air };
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
          {/* Compte privé vu par un inconnu : jamais le nombre de publications, et
              les deux compteurs restent du texte (ses listes ne s'ouvrent qu'à ses
              abonnés acceptés). Sinon, chacun ouvre sa liste. */}
          <View style={[styles.counts, countsAir]}>
            {isShell ? (
              <View style={styles.countLink}>
                <ProfileCount text={t.userProfile.followers(profile.followersCount)} maxFontSizeMultiplier={countsCap} />
              </View>
            ) : (
              <Pressable
                style={withPressed(styles.countLink)}
                onPress={() => router.push(memberListRoute("followers", profile.id))}
                accessibilityRole="link"
                accessibilityLabel={t.memberLists.openFollowers(profile.followersCount)}
                testID="ouvrir-abonnes"
              >
                <ProfileCount text={t.userProfile.followers(profile.followersCount)} maxFontSizeMultiplier={countsCap} />
              </Pressable>
            )}
            {isShell ? (
              <View style={styles.countLink}>
                <ProfileCount text={t.userProfile.following(profile.followingCount)} maxFontSizeMultiplier={countsCap} />
              </View>
            ) : (
              <Pressable
                style={withPressed(styles.countLink)}
                onPress={() => router.push(memberListRoute("following", profile.id))}
                accessibilityRole="link"
                accessibilityLabel={t.memberLists.openFollowing(profile.followingCount)}
                testID="ouvrir-abonnements"
              >
                <ProfileCount text={t.userProfile.following(profile.followingCount)} maxFontSizeMultiplier={countsCap} />
              </Pressable>
            )}
          </View>
        </View>
      </View>
      {profile.bio ? (
        <Text style={styles.bio} maxFontSizeMultiplier={wordSafeMaxScale(profile.bio, font.secondary, headerWidth)}>
          {profile.bio}
        </Text>
      ) : null}
      <ProfileLink url={profile.linkUrl} />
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
                  options={tabs.map((name) =>
                    // Le nombre de publications seulement : jamais celui de ses envies ni de ses achats.
                    name === "posts"
                      ? { value: name, label: tabLabel(name), count: profile.postsCount > 0 ? profile.postsCount.toLocaleString(getActiveLocale()) : undefined, accessibilityLabel: t.userProfile.posts_count(profile.postsCount) }
                      : { value: name, label: tabLabel(name) }
                  )}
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
      { key: "open", label: t.messageActions.viewPost, onPress: () => router.push({ pathname: "/publication", params: { id: post.id } }) },
      ...reportBlock.actionsFor({ userId: post.author.id, postId: post.id }, { name: post.author.displayName, onBlocked: () => goBack(), onReported: () => setPosts((prev) => (prev ? prev.filter((p) => p.id !== post.id) : prev)) }),
    ];
  }

  return (
    <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
      {nav}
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
        refreshControl={<AppRefreshControl refreshing={refreshing} onRefresh={() => void handleRefresh()} />}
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
                      onPress={() => router.push({ pathname: "/publication", params: { id: post.id } })}
                      {...menu}
                      accessibilityRole="button"
                      accessibilityLabel={gridCellLabel(post.caption ?? t.postDetail.title, pinnedIds.has(post.id))}
                    >
                      {/* Grille : miniature (480 px) d'une photo publiée ; image HD du
                          marchand pour un « achat » ; repli sur l'image d'origine.
                          Image retirée par la modération : « Image indisponible ». */}
                      {post.mediaUrl === null ? (
                        <ImageUnavailable variant="tile" />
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
  bio: { fontSize: font.secondary, color: color.encre, marginTop: space.sm, lineHeight: lineHeight.secondary },
  counts: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: space.md },
  countLink: { minHeight: size.touchTarget, justifyContent: "center" },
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
  // Croquis 34 : les onglets d'un bord à l'autre de l'écran (la liste a ses marges de 20 pt, la rangée les annule),
  // comme sur son propre profil ; une seule rangée (components/text-tabs.tsx la fait défiler si elle ne tient pas).
  tabsRow: { alignSelf: "stretch", marginHorizontal: -space.page, marginTop: space.md },
  shelfHint: { alignSelf: "flex-start", fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, marginTop: space.sm },
  footer: { paddingVertical: space.lg },
}));
