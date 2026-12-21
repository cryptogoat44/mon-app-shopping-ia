import { useCallback, useEffect, useRef, useState } from "react";
import { BackHandler, Keyboard, LayoutAnimation, Platform, Pressable, Text, TextInput, View, useWindowDimensions } from "react-native";
import { rowWidth } from "@/lib/cell-width";
import { buttonLabelMaxScale, smallestCap } from "@/lib/text-fit";
import { SafeAreaView } from "react-native-safe-area-context";
import { Redirect, useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import type { FollowState, MemberPage, MemberRow } from "@monapp/shared-types";
import { color, font, getActiveScheme, lineHeight, radius, size, space } from "@/theme/tokens";
import { pressedStyle, withPressed } from "@/theme/pressed";
import { t } from "@/i18n";
import { ApiError, acceptFollowRequest, declineFollowRequest, fetchFollowRequests, fetchFollowers, fetchFollowing, fetchPostLikes, followUser, unfollowUser } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { followActionFor, followButton, followStateOf } from "@/lib/follow-state";
import { loadErrorMessage } from "@/lib/load-error";
import {
  filtersMembers,
  isOwnMemberList,
  isPostGone,
  likesListTexts,
  loadsWithoutTap,
  memberListEmptyText,
  memberListTitle,
  membersMatching,
  nextEmptyStreak,
  parseLikeCount,
  parseMemberListParams,
  searchLoadsMore,
  showsFindPeople,
  showsRemoveFollower,
  withFollowState,
  type FollowListKind,
} from "@/lib/member-lists";
import { useToast } from "@/lib/toast-context";
import { ErrorMessage } from "@/components/error-message";
import { MemberList } from "@/components/member-list";
import { useRemoveFollower } from "@/components/remove-follower-sheet";
import { useReportBlock } from "@/components/report-block-menu";
import { Button } from "@/components/button";
import { PushedHeader, useScrolledUnder } from "@/components/screen-header";
import { CloseIcon, SearchIcon } from "@/components/icons";
// Le mouvement de la recherche qui monte en haut (R5) : l'étirement, ou le fondu seul de « Réduire les animations ».
import { EXPAND, FADE_ONLY } from "@/components/profile-search";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { useBackGesture } from "@/lib/use-back-gesture";
import type { MenuAction } from "@/lib/native-menus";
import { themedStyles } from "@/theme/themed-styles";

// Écran « membres » (lot « vie sociale ») : une liste de membres, choisie par
// le paramètre `kind`.
//   - `kind=requests` : les demandes d'abonnement reçues, avec « Accepter »
//     et « Refuser » sur chaque ligne.
//   - `kind=followers` / `kind=following` (+ `id`, absent : soi-même) : les
//     abonnés et les abonnements d'un membre, avec le bouton d'abonnement sur
//     chaque ligne et, sur SES abonnés, « Retirer ».
//   - `kind=likes` + `id` (la publication) : « Aimé par », les membres qui
//     ont aimé une publication, avec le bouton d'abonnement sur chaque ligne.
// Toute autre valeur ramène à l'onglet Activité.
// Charte d'homogénéité (16 décembre 2026) : la barre des écrans poussés (R11, « ‹ » de 44 pt et le titre commun) ;
// les boutons des lignes sont le bouton compact commun (R9 : « Suivre » plein, les autres encadrés) ; suivre change
// la ligne tout de suite et revient en arrière, avec un message, si le serveur refuse (R26) ; plus de vibration à
// chaque toucher (R17) ; retirer un abonné passe par l'alerte au centre (R3) ; l'appui long sur une ligne ouvre ses
// actions (R4 : Retirer, Signaler, Bloquer).
// Retours du build 11 (point 12, 16 décembre 2026) : un champ « Rechercher » en haut des listes Abonnés et Abonnements,
// le champ des recherches de l'app (celui de Messages : plein, coins de 12, la loupe, la croix). Touché, il monte en
// haut de l'écran comme les autres recherches (R5) : la barre de l'écran s'efface dans un seul mouvement (un fondu sous
// « Réduire les animations »), « Annuler » à sa droite efface les mots et rend l'écran. Il filtre les membres chargés
// et fait venir la suite pendant qu'on cherche (lib/member-lists.ts : le serveur n'a pas de recherche dans ces listes).

/** Les pages d'une liste : première page, suite, erreurs. Le serveur filtre
 * après avoir lu une page : elle peut arriver vide alors qu'il en reste.
 * La suite se charge alors d'elle-même, trois pages vides de rang au plus
 * (lib/member-lists.ts) ; au-delà, il faut toucher « Voir la suite ». */
function useMemberPages(fetchPage: (cursor?: string) => Promise<MemberPage>, loadError: string) {
  const [members, setMembers] = useState<MemberRow[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [moreError, setMoreError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [emptyStreak, setEmptyStreak] = useState(0);
  // Une réponse arrivée après un rechargement est ignorée.
  const generation = useRef(0);
  const shown = useRef(false);
  // Deux demandes de suite au même instant (défilement et page vide) n'en font qu'une.
  const fetchingMore = useRef(false);

  const load = useCallback(async () => {
    const current = ++generation.current;
    setError(null);
    setMoreError(null);
    try {
      const page = await fetchPage();
      if (current !== generation.current) return;
      shown.current = true;
      setMembers(page.members);
      setCursor(page.nextCursor);
      setEmptyStreak(nextEmptyStreak(0, page.members.length, page.nextCursor !== null, false));
    } catch (e) {
      if (current !== generation.current) return;
      // Un rafraîchissement raté garde la liste déjà affichée.
      if (shown.current) setMoreError(loadErrorMessage(e, loadError));
      else setError(loadErrorMessage(e, loadError));
    }
  }, [fetchPage, loadError]);

  const loadMore = useCallback(
    async (byTap: boolean) => {
      if (!cursor || fetchingMore.current) return;
      const current = generation.current;
      fetchingMore.current = true;
      setLoadingMore(true);
      setMoreError(null);
      try {
        const page = await fetchPage(cursor);
        if (current !== generation.current) return;
        setMembers((previous) => {
          const known = new Set((previous ?? []).map((member) => member.id));
          return [...(previous ?? []), ...page.members.filter((member) => !known.has(member.id))];
        });
        setCursor(page.nextCursor);
        setEmptyStreak((previous) => nextEmptyStreak(previous, page.members.length, page.nextCursor !== null, byTap));
      } catch (e) {
        if (current === generation.current) setMoreError(loadErrorMessage(e, loadError));
      } finally {
        fetchingMore.current = false;
        setLoadingMore(false);
      }
    },
    [cursor, fetchPage, loadError]
  );

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  const remove = useCallback((id: string) => setMembers((previous) => (previous ? previous.filter((member) => member.id !== id) : previous)), []);

  const setFollowState = useCallback((id: string, followState: FollowState) => setMembers((previous) => (previous ? withFollowState(previous, id, followState) : previous)), []);

  // La suite peut-elle partir sans qu'on la demande ? Jamais après une erreur.
  const autoLoad = cursor !== null && moreError === null && loadsWithoutTap(emptyStreak);
  // Une page vide alors qu'il en reste : la suivante part d'elle-même.
  useEffect(() => {
    if (emptyStreak > 0 && autoLoad && !loadingMore) void loadMore(false);
  }, [autoLoad, emptyStreak, loadMore, loadingMore]);

  return { members, error, moreError, loadingMore, refreshing, hasMore: cursor !== null, autoLoad, load, loadMore, refresh, remove, setFollowState };
}

/** Recette à la plus grande taille du texte (point 69 : « Refuser », « Retirer » hors de l'écran). Les boutons d'une ligne
 * passent sous le nom quand ils ne tiennent plus à côté (components/member-list.tsx) ; leur libellé ne grandit que tant
 * que chacun de ses mots tient sur la largeur de la liste (lib/text-fit.ts ; tous à la même taille). */
function useRowButtonsCap(...labels: string[]): number {
  const { width } = useWindowDimensions();
  return smallestCap(...labels.map((label) => buttonLabelMaxScale(label, rowWidth(width), "compact")));
}

function RequestActions({ member, onDone }: { member: MemberRow; onDone: (id: string) => void }) {
  const { showToast } = useToast();
  const buttonsCap = useRowButtonsCap(t.privateAccount.accept, t.privateAccount.decline);
  const [busy, setBusy] = useState(false);

  async function answer(accept: boolean) {
    if (busy) return;
    setBusy(true);
    try {
      if (accept) await acceptFollowRequest(member.id);
      else await declineFollowRequest(member.id);
      onDone(member.id);
    } catch (e) {
      // Demande annulée entre-temps : elle n'existe plus, la ligne part.
      if (e instanceof ApiError && e.status === 404 && e.body.error === "request_not_found") onDone(member.id);
      else showToast(e instanceof ApiError ? e.message : t.privateAccount.requestActionError);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button size="compact" label={t.privateAccount.accept} accessibilityLabel={t.privateAccount.acceptLabel(member.displayName)} onPress={() => answer(true)} disabled={busy} maxFontSizeMultiplier={buttonsCap} />
      <Button variant="secondary" size="compact" label={t.privateAccount.decline} accessibilityLabel={t.privateAccount.declineLabel(member.displayName)} onPress={() => answer(false)} disabled={busy} maxFontSizeMultiplier={buttonsCap} />
    </>
  );
}

/** Le défilement d'une liste, suivi par la barre de l'écran (R32). */
type ScrollProps = ReturnType<typeof useScrolledUnder>["scrollProps"];

function RequestsList({ scrollProps }: { scrollProps: ScrollProps }) {
  const router = useRouter();
  const { refreshProfile } = useAuth();
  const reportBlock = useReportBlock();
  const pages = useMemberPages(fetchFollowRequests, t.privateAccount.requestsLoadError);
  const { load, remove } = pages;

  useEffect(() => {
    void load();
  }, [load]);

  const handled = useCallback(
    (id: string) => {
      remove(id);
      // Le nombre de demandes de l'onglet Activité suit.
      void refreshProfile().catch(() => {});
    },
    [remove, refreshProfile]
  );

  return (
    <MemberList
      members={pages.members}
      error={pages.error}
      onRetry={() => void load()}
      emptyText={t.privateAccount.requestsEmpty}
      hasMore={pages.hasMore}
      loadingMore={pages.loadingMore}
      moreError={pages.moreError}
      onLoadMore={() => void pages.loadMore(true)}
      loadMoreLabel={t.privateAccount.requestsMore}
      onOpenProfile={(member) => router.push({ pathname: "/profil", params: { id: member.id } })}
      renderActions={(member) => <RequestActions member={member} onDone={handled} />}
      rowActions={(member) => reportBlock.actionsFor({ userId: member.id }, { name: member.displayName, onBlocked: handled })}
      scrollProps={scrollProps}
      refreshing={pages.refreshing}
      onRefresh={() => void pages.refresh()}
    />
  );
}

/** Le bouton d'abonnement d'une ligne : Suivre, Demandé (compte privé) ou Suivi(e).
 * Il n'a pas d'état à lui : il se dessine d'après la ligne de la liste, et y
 * écrit le nouvel état (`onState`). Sinon, après un rafraîchissement ou un
 * long défilement, il montrerait un état périmé — et « annuler la demande »
 * supprimerait un abonnement accepté entre-temps. */
function RowFollowButton({ member, onState, onChanged }: { member: MemberRow; onState: (id: string, followState: FollowState) => void; onChanged: () => void }) {
  const { showToast } = useToast();
  const state = followStateOf(member);
  // Une demande à la fois (sans griser le bouton : la ligne a déjà changé).
  const busy = useRef(false);

  async function toggle() {
    if (busy.current) return;
    busy.current = true;
    // R26 : la ligne change tout de suite (compte privé : « Demandé ») ; la réponse du serveur fait foi.
    const before = state;
    const follow = followActionFor(state) === "follow";
    onState(member.id, follow ? (member.isPrivate ? "requested" : "following") : "none");
    try {
      if (follow) {
        // Compte privé : le serveur répond « demandé ».
        onState(member.id, await followUser(member.id, "list"));
      } else {
        // Ne plus suivre, ou annuler la demande.
        await unfollowUser(member.id);
        onState(member.id, "none");
      }
      onChanged();
    } catch (e) {
      onState(member.id, before);
      showToast(e instanceof ApiError ? e.message : t.userProfile.followError);
    } finally {
      busy.current = false;
    }
  }

  const button = followButton(state, t.peopleSearch.following, member.displayName);
  const buttonCap = useRowButtonsCap(button.label);
  return (
    <Button
      variant={button.primary ? "primary" : "secondary"}
      size="compact"
      maxFontSizeMultiplier={buttonCap}
      label={button.label}
      accessibilityLabel={button.accessibilityLabel}
      accessibilityHint={button.hint}
      onPress={() => void toggle()}
    />
  );
}

/** Le champ « Rechercher » des listes Abonnés et Abonnements (retours du build 11, point 12) : en haut de la liste ;
 * pendant la recherche, en haut de l'écran (la barre de l'écran effacée), « Annuler » à sa droite. Le champ de
 * Messages, à l'identique (app/(app)/(tabs)/messages.tsx). */
function MemberSearchField({
  query,
  onChangeQuery,
  searching,
  onStart,
  onCancel,
}: {
  query: string;
  onChangeQuery: (query: string) => void;
  searching: boolean;
  onStart: () => void;
  onCancel: () => void;
}) {
  return (
    <View style={[styles.searchRow, searching ? styles.searchRowTop : null]}>
      <View style={styles.searchBar}>
        <SearchIcon size={18} tint={color.acierSurPlinthe} strokeWidth={1.6} />
        <TextInput
          style={styles.searchInput}
          placeholder={t.memberLists.search}
          placeholderTextColor={color.acierSurPlinthe}
          value={query}
          onChangeText={onChangeQuery}
          onFocus={onStart}
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          // Un champ de recherche, jamais la bulle « Remplir » d'iOS ni le remplissage d'Android.
          textContentType="none"
          autoComplete="off"
          importantForAutofill="no"
          returnKeyType="search"
          keyboardAppearance={getActiveScheme()}
          accessibilityLabel={t.memberLists.searchLabel}
          testID="membres-recherche"
        />
        {query.length > 0 ? (
          <Pressable
            onPress={() => onChangeQuery("")}
            style={({ pressed }) => [styles.clear, pressed ? pressedStyle : null]}
            accessibilityRole="button"
            accessibilityLabel={t.wishlist.clearSearch}
          >
            <CloseIcon size={18} filled tint={color.acierSurPlinthe} cross={color.plinthe} />
          </Pressable>
        ) : null}
      </View>
      {searching ? (
        <Pressable onPress={onCancel} style={withPressed(styles.cancel)} accessibilityRole="button" testID="membres-recherche-annuler">
          <Text style={styles.cancelLabel}>{t.common.cancel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Les abonnés ou les abonnements de `ownerId`. `own` : la liste du membre connecté. `onSearchingChange` : la recherche
 * s'ouvre ou se ferme (l'écran efface ou rend sa barre). */
function FollowList({
  kind,
  ownerId,
  own,
  scrollProps,
  onSearchingChange,
}: {
  kind: FollowListKind;
  ownerId: string;
  own: boolean;
  scrollProps: ScrollProps;
  onSearchingChange: (searching: boolean) => void;
}) {
  const router = useRouter();
  const { refreshProfile } = useAuth();
  const reduceMotion = useReduceMotion();
  const fetchPage = useCallback((cursor?: string) => (kind === "followers" ? fetchFollowers(ownerId, cursor) : fetchFollowing(ownerId, cursor)), [kind, ownerId]);
  const pages = useMemberPages(fetchPage, t.memberLists.loadError);
  const { load, remove } = pages;
  const reportBlock = useReportBlock();
  const removeCap = useRowButtonsCap(t.memberLists.remove);

  useEffect(() => {
    void load();
  }, [load]);

  // Retours du build 11 (point 12) : la recherche dans la liste. Elle reste en haut tant qu'un mot est tapé (jamais un
  // filtre invisible).
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const searching = searchOpen || query.length > 0;
  const filtering = filtersMembers(query);
  useEffect(() => onSearchingChange(searching), [searching, onSearchingChange]);
  // La suite se charge d'elle-même pendant qu'on cherche (lib/member-lists.ts : 20 pages au plus par recherche).
  // Le compte repart à zéro quand les mots sont effacés.
  const pagesForSearch = useRef(0);
  const { autoLoad, loadingMore, loadMore } = pages;
  useEffect(() => {
    if (!filtering) {
      pagesForSearch.current = 0;
      return;
    }
    if (!searchLoadsMore({ filtering, autoLoad, loadingMore, pagesForSearch: pagesForSearch.current })) return;
    pagesForSearch.current += 1;
    void loadMore(false);
  }, [filtering, autoLoad, loadingMore, loadMore]);

  function nextLayout() {
    if (Platform.OS !== "web") LayoutAnimation.configureNext(reduceMotion ? FADE_ONLY : EXPAND);
  }

  /** Le champ touché : la recherche monte en haut de l'écran (la barre de l'écran s'efface). */
  function startSearch() {
    if (searchOpen) return;
    nextLayout();
    setSearchOpen(true);
  }

  /** « Annuler » (et le retour d'Android) : les mots sont effacés, l'écran revient. */
  const cancelRef = useRef(() => {});
  cancelRef.current = () => {
    Keyboard.dismiss();
    nextLayout();
    setQuery("");
    setSearchOpen(false);
  };

  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== "android" || !searching) return;
      const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
        cancelRef.current();
        return true;
      });
      return () => subscription.remove();
    }, [searching])
  );

  // Rien à chercher dans une liste vide ou pas encore chargée : le champ n'y est pas (il reste pendant une recherche).
  const showsSearch = searching || (pages.members !== null && (pages.members.length > 0 || pages.hasMore));
  const shownMembers = pages.members === null ? null : membersMatching(pages.members, query);

  // Les compteurs de son propre profil suivent (abonné retiré, abonnement ajouté ou retiré).
  const countsChanged = useCallback(() => void refreshProfile().catch(() => {}), [refreshProfile]);

  const gone = useCallback(
    (id: string) => {
      remove(id);
      countsChanged();
    },
    [countsChanged, remove]
  );
  // « Retirer » un abonné : l'alerte au centre, puis sa ligne quitte la liste.
  const askRemove = useRemoveFollower(gone);

  /** L'appui long sur une ligne (R4) : « Retirer » (ses abonnés), puis Signaler et Bloquer. */
  function rowActions(member: MemberRow): MenuAction[] {
    if (member.isMe) return [];
    const remove: MenuAction[] = showsRemoveFollower(kind, own, member)
      ? [{ key: "remove", label: t.memberLists.remove, systemImage: "minus.circle", destructive: true, onPress: () => askRemove(member) }]
      : [];
    return [...remove, ...reportBlock.actionsFor({ userId: member.id }, { name: member.displayName, onBlocked: gone })];
  }

  return (
    <>
      {showsSearch ? (
        <MemberSearchField query={query} onChangeQuery={setQuery} searching={searching} onStart={startSearch} onCancel={() => cancelRef.current()} />
      ) : null}
      <MemberList
        members={shownMembers}
        error={pages.error}
        onRetry={() => void load()}
        // Des mots tapés et personne ne répond : l'écran vide commun, une phrase (« Annuler » rend la liste).
        emptyText={filtering ? t.memberLists.searchEmpty : memberListEmptyText(kind, own)}
        emptyAction={!filtering && showsFindPeople(kind, own) ? { label: t.memberLists.findPeople, onPress: () => router.push("/people-search") } : undefined}
        hasMore={pages.hasMore}
        loadingMore={pages.loadingMore}
        moreError={pages.moreError}
        onLoadMore={() => void pages.loadMore(true)}
        loadMoreLabel={t.memberLists.loadMore}
        onEndReached={() => {
          if (pages.autoLoad) void pages.loadMore(false);
        }}
        refreshing={pages.refreshing}
        // Pendant la recherche, la liste ne se relit pas en tirant (comme Messages).
        onRefresh={searching ? undefined : () => void pages.refresh()}
        onOpenProfile={(member) => router.push({ pathname: "/profil", params: { id: member.id } })}
        rowActions={rowActions}
        scrollProps={scrollProps}
        renderActions={(member) =>
          member.isMe ? null : (
            <>
              <RowFollowButton member={member} onState={pages.setFollowState} onChanged={countsChanged} />
              {showsRemoveFollower(kind, own, member) ? (
                <Button variant="secondary" size="compact" label={t.memberLists.remove} accessibilityLabel={t.memberLists.removeLabel(member.displayName)} onPress={() => askRemove(member)} maxFontSizeMultiplier={removeCap} />
              ) : null}
            </>
          )
        }
      />
    </>
  );
}

/** « Aimé par » : les membres qui ont aimé la publication `postId`.
 * `reactionCount` : le nombre affiché sous la publication quand la liste a
 * été ouverte (null : inconnu). Le serveur laisse de côté, sans dire combien,
 * les comptes que le lecteur ne peut pas voir : une fois la liste chargée en
 * entier, une phrase le dit si elle est plus courte que ce nombre. */
function LikesList({ postId, reactionCount, scrollProps }: { postId: string; reactionCount: number | null; scrollProps: ScrollProps }) {
  const router = useRouter();
  const { refreshProfile } = useAuth();
  const reportBlock = useReportBlock();
  // Publication supprimée, masquée ou plus visible : l'état « indisponible », sans « Réessayer ».
  const [gone, setGone] = useState(false);
  const fetchPage = useCallback(
    async (cursor?: string) => {
      try {
        return await fetchPostLikes(postId, cursor);
      } catch (e) {
        if (e instanceof ApiError && isPostGone(e.status, e.body.error)) setGone(true);
        throw e;
      }
    },
    [postId]
  );
  const pages = useMemberPages(fetchPage, t.memberLists.loadError);
  const { load, remove } = pages;

  useEffect(() => {
    void load();
  }, [load]);

  // Le compteur d'abonnements de son propre profil suit.
  const countsChanged = useCallback(() => void refreshProfile().catch(() => {}), [refreshProfile]);

  if (gone) {
    return (
      <View style={styles.gone}>
        <ErrorMessage style={styles.goneMessage}>{t.postDetail.notFound}</ErrorMessage>
      </View>
    );
  }

  const texts = likesListTexts(pages.members?.length ?? 0, pages.hasMore, reactionCount);
  return (
    <MemberList
      members={pages.members}
      error={pages.error}
      onRetry={() => void load()}
      emptyText={texts.emptyText}
      footerNote={pages.members === null ? null : texts.note}
      hasMore={pages.hasMore}
      loadingMore={pages.loadingMore}
      moreError={pages.moreError}
      onLoadMore={() => void pages.loadMore(true)}
      loadMoreLabel={t.memberLists.loadMore}
      onEndReached={() => {
        if (pages.autoLoad) void pages.loadMore(false);
      }}
      refreshing={pages.refreshing}
      onRefresh={() => void pages.refresh()}
      onOpenProfile={(member) => router.push({ pathname: "/profil", params: { id: member.id } })}
      renderActions={(member) => (member.isMe ? null : <RowFollowButton member={member} onState={pages.setFollowState} onChanged={countsChanged} />)}
      rowActions={(member) => (member.isMe ? [] : reportBlock.actionsFor({ userId: member.id }, { name: member.displayName, onBlocked: remove }))}
      scrollProps={scrollProps}
    />
  );
}

export default function MembersScreen() {
  const router = useRouter();
  const { profile } = useAuth();
  const { scrolled, scrollProps } = useScrolledUnder();
  // Retours du build 11 (point 12) : pendant la recherche dans la liste, la barre de l'écran s'efface (R5).
  const [searching, setSearching] = useState(false);
  // Lot 6 (point 66 : « jamais pendant une recherche en cours ») : pendant la recherche, revenir passe par « Annuler »
  // (R6), comme « Envoyer à… » ; sinon, le geste de l'écran (n'importe où à partir d'iOS 26, lib/back-gesture.ts).
  useBackGesture(!searching);
  const params = useLocalSearchParams<{ kind?: string; id?: string; count?: string }>();
  const target = parseMemberListParams(params);
  if (!target) return <Redirect href="/activite" />;
  const own = isOwnMemberList(target, profile?.id);
  const ownerId = target.kind === "requests" || target.kind === "likes" ? null : (target.userId ?? profile?.id ?? null);

  function goBack() {
    if (router.canGoBack()) router.back();
    else if (target?.kind === "requests") router.replace("/activite");
    else if (target?.kind === "likes") router.replace({ pathname: "/publication", params: { id: target.postId } });
    else if (own || !ownerId) router.replace("/profile");
    else router.replace({ pathname: "/profil", params: { id: ownerId } });
  }

  return (
    <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
      {searching ? null : <PushedHeader onBack={goBack} title={memberListTitle(target.kind)} scrolled={scrolled} />}
      <View style={styles.body}>
        {target.kind === "requests" ? (
          <RequestsList scrollProps={scrollProps} />
        ) : target.kind === "likes" ? (
          <LikesList key={target.postId} postId={target.postId} reactionCount={parseLikeCount(params.count)} scrollProps={scrollProps} />
        ) : ownerId ? (
          <FollowList key={`${target.kind}-${ownerId}`} kind={target.kind} ownerId={ownerId} own={own} scrollProps={scrollProps} onSearchingChange={setSearching} />
        ) : null}
      </View>
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  body: { flex: 1 },
  gone: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: space.md },
  goneMessage: { fontSize: font.secondary, textAlign: "center" },
  // Le champ et « Annuler », comme Messages : plein, coins de 12, la loupe, la croix ; 16 pt de marge (R19).
  searchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: space.md,
    paddingTop: space.sm,
    maxWidth: size.contentMaxWidth,
    alignSelf: "center",
    width: "100%",
  },
  // En haut de l'écran (la barre effacée) : un peu d'air sous l'heure.
  searchRowTop: { paddingTop: space.sm + space.xs },
  searchBar: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    minHeight: size.touchTarget,
    backgroundColor: color.plinthe,
    borderRadius: radius.field,
    borderCurve: "continuous",
    paddingLeft: 12,
  },
  searchInput: { flex: 1, minWidth: 0, fontSize: font.secondary, color: color.encre, paddingVertical: space.sm },
  clear: { minWidth: size.touchTarget, minHeight: size.touchTarget, alignItems: "center", justifyContent: "center" },
  cancel: { flexShrink: 0, minHeight: size.touchTarget, justifyContent: "center" },
  cancelLabel: { fontSize: font.body, lineHeight: lineHeight.body, color: color.encre },
}));
