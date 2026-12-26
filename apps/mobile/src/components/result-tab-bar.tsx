import { useEffect, useState, type ReactNode } from "react";
import type { LayoutChangeEvent } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { color } from "@/theme/tokens";
import { t } from "@/i18n";
import { BellIcon, FeedIcon, SearchIcon } from "@/components/icons";
import { EchoIcon } from "@/components/living-icons";
import { FloatingBarShell, TabBarButton, TabBarPill, tabBadgeDot } from "@/components/tab-bar";
import { MessagesIcon } from "@/components/message-icons";
import { fetchUnreadNotificationCount } from "@/lib/api";
import { activityUnread, messagesEntry, unreadBadge } from "@/lib/conversations";
import { useMessagesTabShown } from "@/lib/messages-tab-store";
import { useMessagesStatus } from "@/lib/use-messages-status";
import { spotterTab } from "@/lib/shared-item";
import { onUnreadChanged } from "@/lib/unread-notifications";
import { useWishAlertNews } from "@/lib/use-wish-alert-news";
import { usePendingSharedItem } from "@/lib/use-shared-item";
import { closeSpotter } from "@/lib/spot-navigation";
import { resultBarAction, resultBarTabs, type ResultBarTab } from "@/lib/result-tab-bar";
import { pillEdges } from "@/lib/tab-bar-motion";
import type { Viewport } from "@/lib/result-scroll";

// Retours du build 4 (29 novembre 2026, 22 h) — la proposition du fondateur :
// la barre d'icônes du bas reste affichée sur l'écran des résultats, et la
// loupe remonte en haut. C'est la MÊME pilule que sur les onglets (la partie
// visuelle de components/tab-bar.tsx : forme, fond à 94 %, plein avec
// « Réduire la transparence », place, boutons, pastille de l'onglet ouvert),
// avec les mêmes icônes et pastilles que (tabs)/_layout.tsx. L'écran des
// résultats n'est pas un onglet (il est poussé au-dessus) : la loupe est
// dessinée comme l'onglet ouvert (les résultats appartiennent à la
// recherche). Des touchers seulement : pas de glissé d'un onglet à l'autre.
// Ce que fait chaque icône : lib/result-tab-bar.ts (resultBarAction), d'après
// la position de la page au moment du toucher.
// Build 11 (décision du fondateur du 14 décembre 2026) : la même pilule, donc
// le même verre sur un iPhone sous iOS 26 (fond d'aujourd'hui ailleurs ou avec
// « Réduire la transparence »), le même pli sous le pouce et la même légère
// vibration au toucher ; la pastille reste immobile derrière la loupe.
// Croquis 53 (validé par le fondateur le 16 décembre 2026) : les mêmes cinq places que les onglets, Spotter · Fil ·
// Messages · Activité · Profil ; Messages, avec son nombre de non lus, à la place du « + », caché comme sur les
// onglets quand la messagerie n'est pas disponible.

/** Pastille ronde, sans chiffre : la même que sur les onglets (components/tab-bar.tsx). */
const dot = tabBadgeDot;

/** Les icônes de la barre : la taille et le trait des onglets ((tabs)/_layout.tsx). */
const TAB_ICON_SIZE = 24;
const TAB_ICON_STROKE = 1.5;

export function ResultTabBar({ viewport, scrolled, scrollToTop }: { viewport: () => Viewport; scrolled: boolean; scrollToTop: () => void }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [rowWidth, setRowWidth] = useState(0);
  // Les mêmes pastilles que sur les onglets : un partage qui attend le Spotter, les messages et l'Activité non lus.
  const spotter = spotterTab(usePendingSharedItem());
  const messages = useMessagesStatus();
  // Messages : le même compteur et le même libellé que sur les onglets (« Messages, 3 non lus »), la même règle pour
  // le cacher (lib/messages-tab.ts).
  const messagesTab = messagesEntry(messages);
  const tabs = resultBarTabs(useMessagesTabShown());
  // Repart de 0 à chaque affichage : aucun nombre gardé d'une fois sur l'autre (il pourrait être déjà lu dans
  // l'Activité, ou celui d'un autre compte). Pas de pastille tant que la lecture n'a pas répondu : jamais une fausse.
  const [notificationsUnread, setNotificationsUnread] = useState(0);
  // Version 8 : la même pastille chiffrée que sur les onglets (notifications non lues et baisses de prix pas encore vues).
  const news = useWishAlertNews();
  const unread = activityUnread(notificationsUnread, messages) + news.unseenDropsCount;
  useEffect(() => {
    const read = () =>
      fetchUnreadNotificationCount()
        .then(setNotificationsUnread)
        .catch(() => {});
    read();
    return onUnreadChanged(read);
  }, []);
  // Un résultat ouvert sans passer par les onglets (une notification, un lien) : ils n'ont encore rien lu des Envies.
  const refreshNews = news.refresh;
  useEffect(() => {
    refreshNews();
  }, [refreshNews]);

  const press = (tab: ResultBarTab) => {
    const action = resultBarAction(tab, viewport());
    if (action.kind === "top") scrollToTop();
    // Même ménage que « Fermer » (même fonction), puis l'onglet touché ; la loupe en haut de page : l'accueil.
    else closeSpotter(router, action.href);
  };

  const tint = (focused: boolean) => (focused ? color.signeMot : color.acier);
  const places: Record<ResultBarTab, { title: string; label: string; icon: ReactNode; badge: boolean; count?: string; hint?: string }> = {
    // La loupe annonce en plus « Revenir en haut » quand la page est descendue (et seulement alors : en haut, elle ferme).
    index: { title: t.spotter.title, label: spotter.accessibilityLabel, icon: <SearchIcon tint={tint(true)} filled />, badge: spotter.badge !== undefined, hint: scrolled ? t.result.backToTop : undefined },
    feed: { title: t.tabs.feed, label: t.tabs.feed, icon: <FeedIcon tint={tint(false)} />, badge: false },
    messages: {
      title: t.messages.title,
      label: messagesTab?.label ?? t.messages.title,
      icon: <MessagesIcon size={TAB_ICON_SIZE} strokeWidth={TAB_ICON_STROKE} tint={tint(false)} />,
      badge: messagesTab?.badge != null,
      count: messagesTab?.badge ?? undefined,
    },
    activite: {
      title: t.notifications.title,
      label: unread > 0 ? t.tabs.unread(t.notifications.title, unread) : t.notifications.title,
      icon: <BellIcon tint={tint(false)} />,
      badge: unread > 0,
      count: unreadBadge(unread) ?? undefined,
    },
    profile: {
      title: t.tabs.profile,
      label: news.hasUnseen ? t.wishAlerts.newsTabLabel(t.tabs.profile) : t.tabs.profile,
      // La pièce gardée : elle prend le bronze un instant (c'est là qu'elle est rangée).
      icon: <EchoIcon tint={tint(false)} />,
      badge: news.hasUnseen,
      count: unreadBadge(news.unseenCount) ?? undefined,
    },
  };

  return (
    <FloatingBarShell
      insets={insets}
      onRowLayout={(event: LayoutChangeEvent) => setRowWidth(event.nativeEvent.layout.width)}
    >
      {/* La pastille de l'onglet ouvert, derrière la loupe (première place), sans bouger. */}
      {rowWidth > 0 ? <TabBarPill {...pillEdges(0, rowWidth, tabs.length)} opacity={1} /> : null}
      {tabs.map((tab) => {
        const place = places[tab];
        return (
          <TabBarButton
            key={tab}
            focused={tab === "index"}
            onPress={() => press(tab)}
            accessibilityLabel={place.label}
            accessibilityHint={place.hint}
            title={place.title}
            testID={`result-bar-${tab}`}
            icon={place.icon}
            badge={place.badge}
            count={place.count}
            badgeStyle={dot()}
          />
        );
      })}
    </FloatingBarShell>
  );
}
