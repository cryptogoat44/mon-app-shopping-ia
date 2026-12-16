import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import type { AppNotification, PostAuthor } from "@monapp/shared-types";
import { color, font, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { getActiveLocale, t } from "@/i18n";
import { unreadChanged } from "@/lib/unread-notifications";
import { NOTIFICATIONS_PAGE_SIZE, fetchMessagesStatus, fetchNotifications, markNotificationsRead } from "@/lib/api";
import { useMessagesStatus } from "@/lib/use-messages-status";
import { useAuth } from "@/lib/auth-context";
import { knownNotifications, notificationActionText, notificationTarget, pendingRequestsCount } from "@/lib/follow-state";
import { loadErrorMessage } from "@/lib/load-error";
import { systemNotificationLines } from "@/lib/moderation-labels";
import { showsActivity } from "@/lib/push-state";
import { timeAgo } from "@/lib/format";
import { BellIcon, ChevronIcon, HeartIcon, LockIcon } from "@/components/icons";
import { Skeleton } from "@/components/skeleton";
import { ErrorMessage } from "@/components/error-message";
import { LoadFailure } from "@/components/load-failure";
import { EmptyState, EMPTY_ICON_SIZE } from "@/components/empty-state";
import { Button } from "@/components/button";
import { AppRefreshControl } from "@/components/refresh-control";
import { TabRootHeader, useScrolledUnder } from "@/components/screen-header";
import { withPressed } from "@/theme/pressed";
import { usePushOffer } from "@/components/push-offer-sheet";
import { themedStyles } from "@/theme/themed-styles";
import { Avatar } from "@/components/avatar";
import { useTabBarSpace } from "@/lib/use-tab-bar-space";
import { useTabScrollToTop } from "@/lib/use-tab-scroll-to-top";

const actionText = (notification: AppNotification): string => notificationActionText(notification.type);

// Charte d'homogénéité (16 décembre 2026) : la barre d'une racine d'onglet (R11 : le grand titre, 16 pt de marge, un
// filet seulement quand la liste passe dessous, R32) ; une activité non lue se dit aussi autrement que par la couleur
// (R22 : un point, et « Non lu » pour VoiceOver), son texte secondaire reste lisible sur la plinthe ; la liste vide
// est l'écran vide commun (R16, croquis 26 : « Rien de nouveau », une phrase, « Rechercher des profils ») ;
// « Afficher l'activité plus ancienne » est le bouton encadré commun, sa roue pendant le chargement (R9, R25) ; tirer
// pour rafraîchir a la roue du thème (R24) ; toute ligne touchée pâlit (R23).

/** « Non lu » : le point à droite de la ligne (jamais la couleur du fond seule, R22). */
function UnreadDot() {
  return <View style={styles.unreadDot} />;
}

function NotificationRow({ notification, actor, onPress }: { notification: AppNotification; actor: PostAuthor; onPress: () => void }) {
  const unread = !notification.read;
  return (
    <Pressable
      onPress={onPress}
      style={withPressed([styles.row, unread ? styles.rowUnread : null])}
      accessibilityRole="link"
      accessibilityLabel={[actor.displayName, actionText(notification), unread ? t.notifications.unread : null].filter(Boolean).join(" ")}
    >
      <Avatar uri={actor.avatarUrl} userId={actor.id} displayName={actor.displayName} username={actor.username} size={44} />
      <View style={styles.rowText}>
        <Text style={styles.rowLine}>
          <Text style={styles.rowName}>{actor.displayName}</Text> {actionText(notification)}
        </Text>
        <Text style={[styles.rowTime, unread ? styles.rowTimeUnread : null]}>{timeAgo(notification.createdAt, getActiveLocale())}</Text>
      </View>
      {unread ? <UnreadDot /> : null}
    </Pressable>
  );
}

/** Compte privé (lot « vie sociale ») : l'entrée « Demandes d'abonnement (n) »,
 * seulement quand il y en a. (L'entrée « Messages » qui la précédait est
 * devenue l'icône en haut du Fil et du Spotter : croquis 21, 15 décembre
 * 2026, components/messages-button.tsx.) */
function RequestsEntry({ count, onPress }: { count: number; onPress: () => void }) {
  const label = t.privateAccount.requestsEntry(count);
  return (
    <Pressable onPress={onPress} style={withPressed(styles.entryRow)} accessibilityRole="button" accessibilityLabel={label} testID="entree-demandes">
      <View style={styles.avatar}>
        <LockIcon size={24} tint={color.encre} />
      </View>
      <Text style={styles.entryLabel}>{label}</Text>
      <ChevronIcon direction="right" size={20} tint={color.acier} />
    </Pressable>
  );
}

/** Modération et signalement traité (lot 5) : aucun auteur affiché, rien à ouvrir. */
function SystemNotificationRow({ notification, lines }: { notification: AppNotification; lines: string[] }) {
  const [first, ...details] = lines;
  const unread = !notification.read;
  return (
    <View
      style={[styles.row, styles.rowTop, unread ? styles.rowUnread : null]}
      accessible
      accessibilityLabel={[...lines, unread ? t.notifications.unread : null].filter(Boolean).join(". ")}
    >
      <View style={styles.avatar}>
        <BellIcon size={24} tint={unread ? color.acierSurPlinthe : color.acier} />
      </View>
      <View style={styles.rowText}>
        <Text style={styles.rowLine}>{first}</Text>
        {details.map((line) => (
          <Text key={line} style={styles.rowDetail}>
            {line}
          </Text>
        ))}
        <Text style={[styles.rowTime, unread ? styles.rowTimeUnread : null]}>{timeAgo(notification.createdAt, getActiveLocale())}</Text>
      </View>
      {unread ? <UnreadDot /> : null}
    </View>
  );
}

function useNotifications() {
  const [notifications, setNotifications] = useState<AppNotification[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);

  const load = useCallback(
    () =>
      fetchNotifications()
        .then((data) => {
          // Un type que cette version ne connaît pas n'est pas affiché (lib/follow-state.ts).
          setNotifications(knownNotifications(data));
          setHasMore(data.length === NOTIFICATIONS_PAGE_SIZE);
          setError(null);
          setMoreError(null);
        })
        .catch((e) => setError(loadErrorMessage(e, t.notifications.loadError))),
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

function ListSkeleton() {
  return (
    <View style={styles.content}>
      {[0, 1, 2].map((i) => (
        <View key={i} style={styles.row}>
          <Skeleton style={styles.avatar} />
          <View style={styles.rowText}>
            <Skeleton style={{ width: "70%", height: 13, marginBottom: 6 }} />
            <Skeleton style={{ width: "30%", height: 11 }} />
          </View>
        </View>
      ))}
    </View>
  );
}

export default function NotificationsScreen() {
  const router = useRouter();
  const { notifications, error, hasMore, loadingMore, moreError, load, loadMore } = useNotifications();
  const [refreshing, setRefreshing] = useState(false);
  // Compte privé : nombre de demandes d'abonnement en attente, relu à chaque retour sur l'onglet.
  const { profile, refreshProfile } = useAuth();
  const requestsCount = pendingRequestsCount(profile);
  // Lot « découverte » (migration 0051) : la première fois que l'onglet montre
  // une activité, la feuille des notifications d'activité est proposée une fois
  // (iPhone seulement, si le serveur les propose et que rien n'a été répondu).
  // Relancé aussi quand l'état du serveur arrive après les notifications.
  const activityPushOffer = usePushOffer("activity");
  const offerActivityPush = activityPushOffer.offer;
  const activityPushOn = useMessagesStatus().activityPush === true;
  useEffect(() => {
    if (activityPushOn && notifications && showsActivity(notifications)) offerActivityPush();
  }, [activityPushOn, notifications, offerActivityPush]);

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
    const open = () =>
      target.screen === "pieces"
        ? router.push("/pieces-recues")
        : target.screen === "requests"
          ? router.push({ pathname: "/membres", params: { kind: "requests" } })
          : target.screen === "post"
            ? router.push({ pathname: "/publication", params: { id: target.id } })
            : router.push({ pathname: "/profil", params: { id: target.id } });
    return <NotificationRow key={notification.id} notification={notification} actor={actor} onPress={open} />;
  }

  const isEmpty = notifications?.length === 0;
  // Retours du build 3 (point 5) : la barre flotte au-dessus de la liste ; la dernière ligne remonte au-dessus d'elle.
  const tabBarSpace = useTabBarSpace();
  // Retours du build 4 (point 2) : toucher « Activité » quand on y est déjà remonte la liste.
  const list = useRef<ScrollView>(null);
  useTabScrollToTop(() => list.current);
  const { scrolled, scrollProps } = useScrolledUnder();

  return (
    <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
      {/* Onglet « Activité » de la barre (Lot F, barre A) : j'aime,
          commentaires et abonnements ; décisions de la modération (lot 5).
          Croquis 21 (validé le 15 décembre 2026) : les notifications seulement ;
          les messages s'ouvrent depuis l'icône en haut du Fil et du Spotter. */}
      <TabRootHeader title={t.notifications.title} scrolled={scrolled} />
      {requestsCount > 0 ? (
        <View style={styles.entryWrap}>
          <RequestsEntry count={requestsCount} onPress={() => router.push({ pathname: "/membres", params: { kind: "requests" } })} />
        </View>
      ) : null}

      {notifications === null && !error ? (
        <ListSkeleton />
      ) : notifications === null && error ? (
        <LoadFailure message={error} onRetry={() => void load()} />
      ) : (
        <ScrollView
          ref={list}
          contentContainerStyle={[isEmpty ? styles.emptyContent : styles.content, { paddingBottom: tabBarSpace }]}
          scrollIndicatorInsets={{ bottom: tabBarSpace }}
          refreshControl={<AppRefreshControl refreshing={refreshing} onRefresh={handleRefresh} />}
          {...scrollProps}
        >
          {error ? <ErrorMessage style={styles.errorText}>{error}</ErrorMessage> : null}
          {isEmpty ? (
            // Croquis 26 « Un écran vide » (Activité) : le cœur fin, « Rien de nouveau », une phrase, UNE action.
            <EmptyState
              icon={<HeartIcon size={EMPTY_ICON_SIZE} tint={color.acier} strokeWidth={0.9} />}
              title={t.notifications.emptyTitle}
              message={t.notifications.emptyBody}
              action={{ label: t.feed.emptyFind, onPress: () => router.push("/people-search") }}
              style={styles.empty}
            />
          ) : (
            notifications?.map(renderNotification)
          )}
          {moreError ? <ErrorMessage style={styles.errorText}>{moreError}</ErrorMessage> : null}
          {hasMore ? <Button variant="secondary" label={t.notifications.loadMore} onPress={() => loadMore()} loading={loadingMore} style={styles.loadMore} /> : null}
        </ScrollView>
      )}
      {activityPushOffer.sheet}
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  content: { paddingHorizontal: space.md, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  emptyContent: { flexGrow: 1, justifyContent: "center" },
  errorText: { fontSize: font.secondary, marginBottom: space.md },
  empty: { paddingBottom: space.xxl },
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
  unreadDot: { width: 8, height: 8, borderRadius: radius.full, backgroundColor: color.encre },
  entryWrap: { paddingHorizontal: space.md, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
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
