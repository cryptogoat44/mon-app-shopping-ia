import { useCallback, useEffect, useRef, useState } from "react";
import { FlatList, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import type { AppNotification, PostAuthor, WishAlertNews } from "@monapp/shared-types";
import { color, font, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { getActiveLocale, t } from "@/i18n";
import { unreadChanged } from "@/lib/unread-notifications";
import { NOTIFICATIONS_PAGE_SIZE, fetchMessagesStatus, fetchNotifications, markNotificationsRead } from "@/lib/api";
import { useMessagesStatus } from "@/lib/use-messages-status";
import { useAuth } from "@/lib/auth-context";
import { knownNotifications, notificationActionText, notificationTarget, pendingRequestsCount } from "@/lib/follow-state";
import { loadErrorMessage } from "@/lib/load-error";
import { useResumeRefresh } from "@/lib/use-resume-refresh";
import { systemNotificationLines } from "@/lib/moderation-labels";
import { showsActivity } from "@/lib/push-state";
import { timeAgo, timeAgoSpoken } from "@/lib/format";
import { useClockText, useNow } from "@/lib/use-clock";
import { frameInnerWidth, rowWidth } from "@/lib/cell-width";
import { overlineMaxScale, wordSafeMaxScale } from "@/lib/text-fit";
import { BellIcon, ChevronIcon, HeartIcon, LockIcon } from "@/components/icons";
import { ErrorMessage } from "@/components/error-message";
import { LoadFailure } from "@/components/load-failure";
import { EmptyState, EMPTY_ICON_SIZE } from "@/components/empty-state";
import { AccountSuggestions } from "@/components/account-suggestions";
import { Button } from "@/components/button";
import { AppRefreshControl, FirstLoadPlaceholder } from "@/components/refresh-control";
import { TabRootHeader } from "@/components/screen-header";
import { listRowPress, withPressed } from "@/theme/pressed";
import { usePushOffer } from "@/components/push-offer-sheet";
import { themedStyles } from "@/theme/themed-styles";
import { Avatar } from "@/components/avatar";
import { useTabBarSpace } from "@/lib/use-tab-bar-space";
import { useTabScrollToTop } from "@/lib/use-tab-scroll-to-top";
import { useWishAlertNews } from "@/lib/use-wish-alert-news";
import { savedHubRoute } from "@/lib/saved-hub";
import { dropRow, priceDrops } from "@/lib/wish-alert-news";
import { cachedWishlist } from "@/lib/wishlist-cache";
import { dayOf } from "@/lib/look-page";
import { surtitre } from "@/theme/surtitre";
import { FadeInImage } from "@/components/fade-in-image";

const actionText = (notification: AppNotification): string => notificationActionText(notification.type);

// Charte d'homogénéité (16 décembre 2026) : la barre d'une racine d'onglet (R11 : le grand titre, 20 pt de marge, un
// filet seulement quand la liste passe dessous, R32) ; une activité non lue se dit aussi autrement que par la couleur
// (R22 : un point, et « Non lu » pour VoiceOver), son texte secondaire reste lisible sur la plinthe ; la liste vide
// est l'écran vide commun (R16, croquis 26 : « Rien de nouveau », une phrase, « Rechercher des profils ») ;
// « Afficher l'activité plus ancienne » est le bouton encadré commun, sa roue pendant le chargement (R9, R25) ; tirer
// pour rafraîchir a la roue du thème (R24) ; toute ligne touchée pâlit (R23).

/** « Non lu » : le point à droite de la ligne (jamais la couleur du fond seule, R22). */
function UnreadDot() {
  return <View style={styles.unreadDot} />;
}

// Recette à la plus grande taille du texte (point 69 : « publication. » coupé, « Demandes d'abonnement (2) » hors de
// l'écran). La place du texte d'une ligne, d'après la largeur de l'écran (lib/cell-width.ts) : la liste (20 pt de marge,
// 480 au plus) moins ce qui est posé à côté (l'avatar ou la vignette, le point « non lu » ou le « › », leurs écarts). Ses
// textes ne grandissent que tant que chacun de leurs mots y tient (lib/text-fit.ts ; aucun effet à la taille normale).
const ROW_GAP = space.sm + space.xs;
const ROW_TEXT_BESIDE = { avatar: 44 + 2 * ROW_GAP + 8, thumb: 56 + 2 * ROW_GAP + 8, entry: 44 + 2 * ROW_GAP + 20 } as const;
function useRowTextWidth(beside: keyof typeof ROW_TEXT_BESIDE): number {
  const { width } = useWindowDimensions();
  return rowWidth(width, { beside: ROW_TEXT_BESIDE[beside] });
}

function NotificationRow({ notification, actor, onPress }: { notification: AppNotification; actor: PostAuthor; onPress: () => void }) {
  const unread = !notification.read;
  // Points 70 et 74 : l'heure de l'horloge commune (lib/use-clock.ts, useNow), comme le Fil : « il y a 5 min » suit le temps.
  const now = useNow();
  const textWidth = useRowTextWidth("avatar");
  const line = `${actor.displayName} ${actionText(notification)}`;
  const ago = timeAgo(notification.createdAt, getActiveLocale(), now);
  return (
    <Pressable
      {...listRowPress}
      onPress={onPress}
      style={withPressed([styles.row, unread ? styles.rowUnread : null])}
      accessibilityRole="link"
      // Qui, quoi, quand (en mots entiers), et « non lu » (analyse VoiceOver du 16 décembre 2026 : le temps manquait).
      accessibilityLabel={[line, timeAgoSpoken(notification.createdAt, getActiveLocale(), now), unread ? t.notifications.unread : null].filter(Boolean).join(", ")}
    >
      <Avatar uri={actor.avatarUrl} userId={actor.id} displayName={actor.displayName} username={actor.username} size={44} />
      <View style={styles.rowText}>
        <Text style={styles.rowLine} maxFontSizeMultiplier={wordSafeMaxScale(line, font.secondary, textWidth)}>
          <Text style={styles.rowName}>{actor.displayName}</Text> {actionText(notification)}
        </Text>
        <Text style={[styles.rowTime, unread ? styles.rowTimeUnread : null]} maxFontSizeMultiplier={wordSafeMaxScale(ago, font.caption, textWidth)}>
          {ago}
        </Text>
      </View>
      {unread ? <UnreadDot /> : null}
    </Pressable>
  );
}

/** Compte privé (lot « vie sociale ») : l'entrée « Demandes d'abonnement (n) »,
 * seulement quand il y en a. (L'entrée « Messages » qui la précédait est
 * devenue l'onglet Messages, au milieu de la barre du bas : croquis 53,
 * 16 décembre 2026.) */
function RequestsEntry({ count, onPress }: { count: number; onPress: () => void }) {
  const label = t.privateAccount.requestsEntry(count);
  const labelWidth = useRowTextWidth("entry");
  return (
    <Pressable onPress={onPress} style={withPressed(styles.entryRow)} accessibilityRole="button" accessibilityLabel={label} testID="entree-demandes">
      <View style={styles.avatar}>
        <LockIcon size={24} tint={color.encre} />
      </View>
      <Text style={styles.entryLabel} maxFontSizeMultiplier={wordSafeMaxScale(label, font.button, labelWidth)}>
        {label}
      </Text>
      <ChevronIcon direction="right" size={20} tint={color.acier} />
    </Pressable>
  );
}

/** Modération et signalement traité (lot 5) : aucun auteur affiché, rien à ouvrir. */
function SystemNotificationRow({ notification, lines }: { notification: AppNotification; lines: string[] }) {
  const [first, ...details] = lines;
  const unread = !notification.read;
  const now = useNow();
  const textWidth = useRowTextWidth("avatar");
  const ago = timeAgo(notification.createdAt, getActiveLocale(), now);
  return (
    <View
      style={[styles.row, styles.rowTop, unread ? styles.rowUnread : null]}
      accessible
      accessibilityLabel={[...lines, timeAgoSpoken(notification.createdAt, getActiveLocale(), now), unread ? t.notifications.unread : null].filter(Boolean).join(". ")}
    >
      <View style={styles.avatar}>
        <BellIcon size={24} tint={unread ? color.acierSurPlinthe : color.acier} />
      </View>
      <View style={styles.rowText}>
        <Text style={styles.rowLine} maxFontSizeMultiplier={wordSafeMaxScale(first ?? "", font.secondary, textWidth)}>
          {first}
        </Text>
        {details.map((line) => (
          <Text key={line} style={styles.rowDetail} maxFontSizeMultiplier={wordSafeMaxScale(line, font.secondary, textWidth)}>
            {line}
          </Text>
        ))}
        <Text style={[styles.rowTime, unread ? styles.rowTimeUnread : null]} maxFontSizeMultiplier={wordSafeMaxScale(ago, font.caption, textWidth)}>
          {ago}
        </Text>
      </View>
      {unread ? <UnreadDot /> : null}
    </View>
  );
}

/** Croquis 30 « Alertes de prix qui préviennent » (validé par le fondateur le 16 décembre 2026) : une baisse de prix d'une
 * Envie (la même nouveauté que le bandeau des Envies) : la pièce, « 375 € → 319 € (−15 %) » depuis VOTRE seuil, la
 * boutique et le jour ; pas encore vue en arrivant, le point et la plinthe de « non lu » le temps de la visite. La
 * vignette vient des Envies déjà lues pendant cette session (le serveur ne la donne pas avec les nouveautés), sinon
 * la cloche fine. Toucher ouvre l'Envie (jamais comptée « alerte », comme une ligne du bandeau). */
function PriceDropRow({ item, fresh, image, today, onPress }: { item: WishAlertNews; fresh: boolean; image: string | null; today: string; onPress: () => void }) {
  const row = dropRow(item, today, getActiveLocale());
  const textWidth = useRowTextWidth("thumb");
  return (
    <Pressable
      {...listRowPress}
      onPress={onPress}
      style={withPressed([styles.row, fresh ? styles.rowUnread : null])}
      accessibilityRole="link"
      accessibilityLabel={[row.label, fresh ? t.notifications.unread : null].filter(Boolean).join(", ")}
      accessibilityHint={t.wishAlerts.newsOpenHint}
      testID="baisse-de-prix"
    >
      {image ? (
        <FadeInImage source={{ uri: image }} style={styles.dropThumb} />
      ) : (
        <View style={[styles.dropThumb, styles.dropThumbEmpty]}>
          <BellIcon size={24} tint={fresh ? color.acierSurPlinthe : color.acier} />
        </View>
      )}
      <View style={styles.rowText}>
        <Text style={[styles.rowLine, styles.rowName]} maxFontSizeMultiplier={wordSafeMaxScale(item.title, font.secondary, textWidth)}>
          {item.title}
        </Text>
        <Text style={styles.rowLine} maxFontSizeMultiplier={wordSafeMaxScale(row.change, font.secondary, textWidth)}>
          {row.change}
        </Text>
        <Text style={[styles.rowTime, fresh ? styles.rowTimeUnread : null]} maxFontSizeMultiplier={wordSafeMaxScale(row.meta, font.caption, textWidth)}>
          {row.meta}
        </Text>
      </View>
      {fresh ? <UnreadDot /> : null}
    </Pressable>
  );
}

function useNotifications() {
  const [notifications, setNotifications] = useState<AppNotification[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);
  // Build 11 (erreurs, point 10, « dire, garder, proposer ») : une activité déjà affichée reste, sans ligne rouge au
  // retour sur l'onglet quand la relecture échoue ; hors ligne, la capsule le dit.
  const shown = useRef(false);

  const load = useCallback(
    () =>
      fetchNotifications()
        .then((data) => {
          // Un type que cette version ne connaît pas n'est pas affiché (lib/follow-state.ts).
          shown.current = true;
          setNotifications(knownNotifications(data));
          setHasMore(data.length === NOTIFICATIONS_PAGE_SIZE);
          setError(null);
          setMoreError(null);
        })
        .catch((e) => {
          if (!shown.current) setError(loadErrorMessage(e, t.notifications.loadError));
        }),
    []
  );

  async function loadMore() {
    const last = notifications?.at(-1);
    if (!last || loadingMore) return;
    setLoadingMore(true);
    setMoreError(null);
    try {
      const older = await fetchNotifications(last.createdAt);
      setNotifications((current) => [...(current ?? []), ...knownNotifications(older)]);
      setHasMore(older.length === NOTIFICATIONS_PAGE_SIZE);
    } catch (e) {
      setMoreError(loadErrorMessage(e, t.notifications.loadMoreError));
    } finally {
      setLoadingMore(false);
    }
  }

  return { notifications, error, hasMore, loadingMore, moreError, load, loadMore };
}

export default function NotificationsScreen() {
  const router = useRouter();
  const { notifications, error, hasMore, loadingMore, moreError, load, loadMore } = useNotifications();
  const [refreshing, setRefreshing] = useState(false);
  // Compte privé : nombre de demandes d'abonnement en attente, relu à chaque retour sur l'onglet.
  const { profile, refreshProfile, session } = useAuth();
  // Croquis 30 « Alertes de prix qui préviennent » (validé par le fondateur le 16 décembre 2026) : les baisses de prix des
  // Envies en tête de l'activité (la copie commune des nouveautés, lib/use-wish-alert-news.ts), relues à chaque retour.
  // Montrées ici, elles sont vues (la pastille de la cloche s'en va, comme pour les notifications) ; celles qui étaient
  // nouvelles en arrivant gardent leur point le temps de la visite.
  const news = useWishAlertNews();
  const refreshNews = news.refresh;
  const markNewsSeen = news.markSeen;
  const drops = priceDrops(news.items);
  const [focused, setFocused] = useState(false);
  const [freshDrops, setFreshDrops] = useState<ReadonlySet<string>>(() => new Set());
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      refreshNews();
      return () => {
        setFocused(false);
        setFreshDrops(new Set());
      };
    }, [refreshNews])
  );
  const unseenDrops = drops.filter((item) => !news.seen.has(item.id)).map((item) => item.id).join("\n");
  useEffect(() => {
    if (!focused || unseenDrops === "") return;
    const ids = unseenDrops.split("\n");
    setFreshDrops((previous) => new Set([...previous, ...ids]));
    markNewsSeen(ids);
  }, [focused, unseenDrops, markNewsSeen]);
  // Les vignettes des Envies déjà lues pendant cette session (Profil › Envies), pour ce compte seulement.
  const wishImages = new Map((cachedWishlist<{ id: string; imageUrl?: string | null }>(session?.user.id, null)?.items ?? []).map((wish) => [wish.id, wish.imageUrl ?? null]));
  // Point 70, puis point 74 des retours du build 12 : le jour (à Paris) de l'horloge commune (lib/use-clock.ts) ; passé
  // minuit, « aujourd'hui » des baisses de prix suit, écran ouvert ou au retour. L'écran n'est redessiné que si ce jour
  // change (jamais à chaque minute).
  const today = useClockText((now) => dayOf(new Date(now).toISOString()) ?? "");
  const { width: windowWidth } = useWindowDimensions();
  const requestsCount = pendingRequestsCount(profile);
  // Lot « découverte » (migration 0051) : la feuille des notifications d'activité est proposée une fois (iPhone
  // seulement, si le serveur les propose et que rien n'a été répondu), quand l'onglet montre une activité.
  // Charte (R29) et analyse « parcours » du 16 décembre 2026 : jamais à l'arrivée, par-dessus la liste qu'on vient
  // lire (la même plainte que 10b pour les conversations) ; après un geste : au retour d'une notification ouverte.
  // Relancé aussi quand l'état du serveur arrive après les notifications.
  const activityPushOffer = usePushOffer("activity");
  const offerActivityPush = activityPushOffer.offer;
  const activityPushOn = useMessagesStatus().activityPush === true;
  const openedNotification = useRef(false);
  const [backFromNotification, setBackFromNotification] = useState(false);
  useFocusEffect(
    useCallback(() => {
      if (openedNotification.current) setBackFromNotification(true);
    }, [])
  );
  useEffect(() => {
    if (backFromNotification && activityPushOn && notifications && showsActivity(notifications)) offerActivityPush();
  }, [backFromNotification, activityPushOn, notifications, offerActivityPush]);

  // L'état de la messagerie reste relu ici : il dit si les notifications d'activité sont proposées, et tient à jour le
  // compteur de l'icône des messages du Fil et du Spotter.
  useFocusEffect(
    useCallback(() => {
      fetchMessagesStatus().catch(() => {});
      refreshProfile().catch(() => {});
      load().then(() =>
        markNotificationsRead()
          .then(unreadChanged)
          .catch(() => {})
      );
    }, [load, refreshProfile])
  );

  // Build 11 (erreurs, point 14) : retour dans l'app après un long moment, ou connexion revenue : relue sans bruit.
  useResumeRefresh(() => void load());

  async function handleRefresh() {
    setRefreshing(true);
    await Promise.all([load(), fetchMessagesStatus().catch(() => {}), refreshProfile().catch(() => {})]);
    setRefreshing(false);
  }

  function renderNotification(notification: AppNotification) {
    const lines = systemNotificationLines(notification);
    const actor = notification.actor;
    if (lines || !actor) return <SystemNotificationRow key={notification.id} notification={notification} lines={lines ?? [t.notifications.moderationOther]} />;
    // « J'aime » et commentaire : la publication ; abonnement et demande
    // acceptée : le profil. Pièce reçue (lot 5) : la liste des pièces reçues.
    // Demande d'abonnement : la liste des demandes (lib/follow-state.ts).
    const target = notificationTarget(notification, actor.id);
    const open = () => {
      openedNotification.current = true;
      // Croquis 40 (validé le 16 décembre 2026) : les pièces reçues sont la puce Reçues d'Enregistrements.
      return target.screen === "pieces"
        ? router.push(savedHubRoute("received"))
        : target.screen === "requests"
          ? router.push({ pathname: "/membres", params: { kind: "requests" } })
          : target.screen === "post"
            ? router.push({ pathname: "/publication", params: { id: target.id } })
            : router.push({ pathname: "/profil", params: { id: target.id } });
    };
    return <NotificationRow key={notification.id} notification={notification} actor={actor} onPress={open} />;
  }

  const isEmpty = notifications?.length === 0 && drops.length === 0;
  // Retours du build 3 (point 5) : la barre flotte au-dessus de la liste ; la dernière ligne remonte au-dessus d'elle.
  const tabBarSpace = useTabBarSpace();
  // Retours du build 4 (point 2) : toucher « Activité » quand on y est déjà remonte la liste.
  const list = useRef<FlatList<AppNotification>>(null);
  useTabScrollToTop(() => list.current);

  // Onglet « Activité » de la barre (Lot F, barre A) : j'aime, commentaires et abonnements ; décisions de la
  // modération (lot 5). Croquis 21 (validé le 15 décembre 2026) : les notifications seulement ; les messages ont leur
  // onglet, au milieu de la barre (croquis 53).
  // Retours du fondateur sur le build 11 (point 9, 17 décembre 2026 : la roue « au-dessus des écritures », exactement
  // comme sur Spotter) : le grand titre et l'entrée des demandes sont en tête de la liste, comme le titre de Spotter ;
  // la roue de « tirer pour rafraîchir » (et du premier chargement) tourne donc AU-DESSUS du titre, et le titre défile
  // avec la liste. Plus rien de fixe au-dessus de la liste : plus de filet (R32 ne s'applique qu'à une barre fixe).
  const top = (
    <>
      <TabRootHeader title={t.notifications.title} />
      {requestsCount > 0 ? (
        <View style={styles.entryWrap}>
          <RequestsEntry count={requestsCount} onPress={() => router.push({ pathname: "/membres", params: { kind: "requests" } })} />
        </View>
      ) : null}
    </>
  );

  return (
    <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
      {notifications === null && error ? (
        <View>
          {top}
          <LoadFailure message={error} onRetry={() => void load()} />
        </View>
      ) : (
        // Analyse « fluidité » du 16 décembre 2026 : une liste qui ne monte que les lignes à l'écran (et un peu autour),
        // au lieu des 50 lignes avec leur photo, toutes à l'ouverture de l'onglet. Même rendu, même ordre.
        // Retours du build 11 (point 9) : le premier chargement est la roue de « tirer pour rafraîchir », en haut de la
        // liste déjà posée (components/refresh-control.tsx), plus des silhouettes au milieu.
        <FlatList
          ref={list}
          data={notifications ?? []}
          keyExtractor={(notification) => notification.id}
          renderItem={({ item }) => renderNotification(item)}
          contentContainerStyle={[isEmpty ? styles.emptyContent : styles.content, { paddingBottom: tabBarSpace }]}
          scrollIndicatorInsets={{ bottom: tabBarSpace }}
          refreshControl={<AppRefreshControl refreshing={refreshing} loading={notifications === null} onRefresh={handleRefresh} />}
          ListHeaderComponent={
            <>
              {/* Point 9 : le haut de l'écran, en tête de la liste ; il garde toute la largeur (la liste a ses marges). */}
              <View style={isEmpty ? null : styles.topBleed}>{top}</View>
              {drops.length > 0 ? (
                <View style={styles.drops} testID="section-baisses">
                  <Text style={styles.sectionLabel} accessibilityRole="header" maxFontSizeMultiplier={overlineMaxScale(t.wishAlerts.activityDropsTitle, frameInnerWidth(windowWidth))}>
                    {t.wishAlerts.activityDropsTitle}
                  </Text>
                  {drops.map((item) => (
                    <PriceDropRow
                      key={item.id}
                      item={item}
                      fresh={freshDrops.has(item.id)}
                      image={wishImages.get(item.wishlistItemId) ?? null}
                      today={today}
                      onPress={() => router.push({ pathname: "/envie", params: { id: item.wishlistItemId } })}
                    />
                  ))}
                </View>
              ) : null}
              {error ? <ErrorMessage style={styles.errorText}>{error}</ErrorMessage> : null}
            </>
          }
          ListEmptyComponent={
            // Croquis 26 « Un écran vide » (Activité) : le cœur fin, « Rien de nouveau », une phrase, UNE action. Croquis 30 :
            // jamais sous des baisses de prix (l'écran n'est pas vide).
            // Analyse « expérience », n° 21 (un écran vide qui montre ce qu'on y gagne, dans le modèle du croquis 26 ;
            // croquis 51 validé le 16 décembre 2026) : la phrase dit tout ce qui arrivera ici, baisses de prix des Envies
            // comprises ; dessous, les comptes à découvrir (la rangée commune du Fil vide, components/account-suggestions.tsx,
            // absente quand le serveur n'en propose pas) : suivre quelqu'un est ce qui remplit cet écran.
            notifications === null ? (
              <FirstLoadPlaceholder />
            ) : drops.length > 0 ? null : (
              <View style={styles.empty} testID="activite-vide">
                <EmptyState
                  icon={<HeartIcon size={EMPTY_ICON_SIZE} tint={color.acier} strokeWidth={0.9} />}
                  title={t.notifications.emptyTitle}
                  message={t.notifications.emptyBody}
                  action={{ label: t.feed.emptyFind, onPress: () => router.push("/people-search") }}
                />
                <AccountSuggestions />
              </View>
            )
          }
          ListFooterComponent={
            <>
              {moreError ? <ErrorMessage style={styles.errorText}>{moreError}</ErrorMessage> : null}
              {hasMore ? <Button variant="secondary" label={t.notifications.loadMore} onPress={() => loadMore()} loading={loadingMore} style={styles.loadMore} /> : null}
            </>
          }
          showsVerticalScrollIndicator={false}
          showsHorizontalScrollIndicator={false}
        />
      )}
      {activityPushOffer.sheet}
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  content: { paddingHorizontal: space.page, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  // Point 9 : le titre en tête de la liste ; l'écran vide occupe la place qui reste sous lui, centré dedans.
  emptyContent: { flexGrow: 1 },
  topBleed: { marginHorizontal: -space.page },
  errorText: { fontSize: font.secondary, marginBottom: space.md },
  empty: { flexGrow: 1, justifyContent: "center", paddingBottom: space.xxl },
  loadMore: { alignSelf: "center", marginTop: space.md },
  // Une ligne non lue : la plinthe déborde de 8 pt dans la marge (le texte reste aligné sur le titre).
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm + space.xs,
    paddingVertical: space.sm,
    paddingHorizontal: space.sm,
    marginHorizontal: -space.sm,
    borderRadius: radius.card,
    borderCurve: "continuous",
  },
  rowTop: { alignItems: "flex-start" },
  rowUnread: { backgroundColor: color.plinthe },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: radius.full,
    backgroundColor: color.plinthe,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  rowText: { flex: 1 },
  rowLine: { fontSize: font.secondary, color: color.encre, lineHeight: lineHeight.secondary },
  rowDetail: { fontSize: font.secondary, color: color.encre, lineHeight: lineHeight.secondary, marginTop: 2 },
  rowName: { fontWeight: weight.semibold },
  rowTime: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, marginTop: 2 },
  // Sur la plinthe d'une ligne non lue, le gris lisible sur la plinthe (R22 : 4,5:1 dans les deux thèmes).
  rowTimeUnread: { color: color.acierSurPlinthe },
  unreadDot: { width: 8, height: 8, borderRadius: radius.full, backgroundColor: color.point },
  entryWrap: { paddingHorizontal: space.page, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  // Croquis 30 : la section « Baisses de prix », en tête de la liste ; son surtitre (le style commun des surtitres).
  drops: { marginBottom: space.md },
  sectionLabel: { ...surtitre, color: color.acier, marginTop: space.sm, marginBottom: space.xs },
  // La vignette de l'Envie (le rayon commun des vignettes, R27) ; sans image connue, la cloche fine sur la plinthe.
  dropThumb: { width: 56, height: 56, borderRadius: radius.thumb, borderCurve: "continuous", overflow: "hidden" },
  dropThumbEmpty: { backgroundColor: color.plinthe, alignItems: "center", justifyContent: "center" },
  entryRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm + space.xs,
    minHeight: 56,
    paddingVertical: space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: color.filet,
    marginBottom: space.sm,
  },
  entryLabel: { flex: 1, fontSize: font.button, lineHeight: lineHeight.button, fontWeight: weight.semibold, color: color.encre },
}));
