import { useEffect, useState, type ReactNode } from "react";
import type { LayoutChangeEvent } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { color } from "@/theme/tokens";
import { t } from "@/i18n";
import { BellIcon, FeedIcon, PersonIcon, SearchIcon } from "@/components/icons";
import { FloatingBarShell, PublishDisk, TabBarButton, TabBarPill, tabBadgeDot } from "@/components/tab-bar";
import { PlusMenuButton } from "@/components/plus-menu";
import { fetchUnreadNotificationCount } from "@/lib/api";
import { activityUnread } from "@/lib/conversations";
import { useMessagesStatus } from "@/lib/use-messages-status";
import { spotterTab } from "@/lib/shared-item";
import { onUnreadChanged } from "@/lib/unread-notifications";
import { usePendingSharedItem } from "@/lib/use-shared-item";
import { closeSpotter } from "@/lib/spot-navigation";
import { RESULT_BAR_TABS, resultBarAction, type ResultBarTab } from "@/lib/result-tab-bar";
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

/** Pastille ronde, sans chiffre, et « + » : les mêmes composants que les onglets (components/tab-bar.tsx). */
const dot = tabBadgeDot;

export function ResultTabBar({ viewport, scrolled, scrollToTop }: { viewport: () => Viewport; scrolled: boolean; scrollToTop: () => void }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [rowWidth, setRowWidth] = useState(0);
  // Les mêmes pastilles que sur les onglets : un partage qui attend le Spotter, l'Activité non lue.
  const spotter = spotterTab(usePendingSharedItem());
  const messages = useMessagesStatus();
  // Repart de 0 à chaque affichage : aucun nombre gardé d'une fois sur l'autre (il pourrait être déjà lu dans
  // l'Activité, ou celui d'un autre compte). Pas de pastille tant que la lecture n'a pas répondu : jamais une fausse.
  const [notificationsUnread, setNotificationsUnread] = useState(0);
  const unread = activityUnread(notificationsUnread, messages);
  useEffect(() => {
    const read = () =>
      fetchUnreadNotificationCount()
        .then(setNotificationsUnread)
        .catch(() => {});
    read();
    return onUnreadChanged(read);
  }, []);

  const press = (tab: ResultBarTab) => {
    const action = resultBarAction(tab, viewport());
    if (action.kind === "top") scrollToTop();
    // Comme sur les onglets : la publication s'ouvre par-dessus ((tabs)/_layout.tsx, écouteur du « + »).
    else if (action.kind === "publish") router.push("/post-item/new");
    // Même ménage que « Fermer » (même fonction), puis l'onglet touché ; la loupe en haut de page : l'accueil.
    else closeSpotter(router, action.href);
  };

  const tint = (focused: boolean) => (focused ? color.encre : color.acier);
  const places: Record<ResultBarTab, { title: string; label: string; icon: ReactNode; badge: boolean; hint?: string }> = {
    // La loupe annonce en plus « Revenir en haut » quand la page est descendue (et seulement alors : en haut, elle ferme).
    index: { title: t.spotter.title, label: spotter.accessibilityLabel, icon: <SearchIcon tint={tint(true)} filled />, badge: spotter.badge !== undefined, hint: scrolled ? t.result.backToTop : undefined },
    feed: { title: t.tabs.feed, label: t.tabs.feed, icon: <FeedIcon tint={tint(false)} />, badge: false },
    publish: { title: t.profile.publish, label: t.profile.publish, icon: <PublishDisk />, badge: false },
    activite: {
      title: t.notifications.title,
      label: unread > 0 ? t.tabs.unread(t.notifications.title, unread) : t.notifications.title,
      icon: <BellIcon tint={tint(false)} />,
      badge: unread > 0,
    },
    profile: { title: t.tabs.profile, label: t.tabs.profile, icon: <PersonIcon tint={tint(false)} />, badge: false },
  };

  return (
    <FloatingBarShell
      insets={insets}
      onRowLayout={(event: LayoutChangeEvent) => setRowWidth(event.nativeEvent.layout.width)}
    >
      {/* La pastille de l'onglet ouvert, derrière la loupe (première place), sans bouger. */}
      {rowWidth > 0 ? <TabBarPill {...pillEdges(0, rowWidth, RESULT_BAR_TABS.length)} opacity={1} /> : null}
      {RESULT_BAR_TABS.map((tab) => {
        const place = places[tab];
        // Le « + » : le même menu que sur les onglets (décision du fondateur du 16 décembre 2026) ; « Spotter une
        // pièce » ferme d'abord les résultats (même ménage que « Fermer »), puis le champ de Spotter prend la main.
        if (tab === "publish") return <PlusMenuButton key={tab} onSpot={() => closeSpotter(router)} testID="result-bar-publish" />;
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
            badgeStyle={dot()}
          />
        );
      })}
    </FloatingBarShell>
  );
}
