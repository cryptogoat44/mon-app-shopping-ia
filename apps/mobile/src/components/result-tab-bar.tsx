import { useEffect, useState, type ReactNode } from "react";
import { View, type LayoutChangeEvent } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { color, radius } from "@/theme/tokens";
import { t } from "@/i18n";
import { BellIcon, FeedIcon, PersonIcon, PlusIcon, SearchIcon } from "@/components/icons";
import { FloatingBarShell, TabBarButton, TabBarPill } from "@/components/tab-bar";
import { fetchUnreadNotificationCount } from "@/lib/api";
import { activityUnread } from "@/lib/conversations";
import { useMessagesStatus } from "@/lib/use-messages-status";
import { spotterTab } from "@/lib/shared-item";
import { onUnreadChanged } from "@/lib/unread-notifications";
import { usePendingSharedItem } from "@/lib/use-shared-item";
import { closeSpotter } from "@/lib/spot-navigation";
import { RESULT_BAR_TABS, resultBarAction, type ResultBarTab } from "@/lib/result-tab-bar";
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

/** Pastille ronde, sans chiffre : la même que celle des onglets ((tabs)/_layout.tsx, `dot`). */
const dot = () => ({ minWidth: 9, maxHeight: 9, borderRadius: 5, backgroundColor: color.vert, top: 2 });

/** Le « + » des onglets ((tabs)/_layout.tsx) : disque vert anglais de 46 points, cercle fin et « + » dorés. */
function PublishDisk() {
  return (
    <View
      style={{
        width: 46,
        height: 46,
        borderRadius: radius.full,
        backgroundColor: color.vertAnglais,
        borderWidth: 1.5,
        borderColor: color.dorure,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <PlusIcon size={18} tint={color.dorure} />
    </View>
  );
}

/** Le dernier nombre de notifications non lues reçu. La barre est retirée clavier ouvert et quand le chargement
 * devient le résultat : remontée, elle repart de ce nombre (comme les onglets, qui ne repassent jamais à 0), au lieu
 * de faire disparaître la pastille de l'Activité le temps de la nouvelle lecture (ou pour de bon, hors ligne). */
let lastUnread = 0;

export function ResultTabBar({ viewport, scrolled, scrollToTop }: { viewport: () => Viewport; scrolled: boolean; scrollToTop: () => void }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [rowWidth, setRowWidth] = useState(0);
  // Les mêmes pastilles que sur les onglets : un partage qui attend le Spotter, l'Activité non lue.
  const spotter = spotterTab(usePendingSharedItem());
  const messages = useMessagesStatus();
  const [notificationsUnread, setNotificationsUnread] = useState(lastUnread);
  const unread = activityUnread(notificationsUnread, messages);
  useEffect(() => {
    const read = () =>
      fetchUnreadNotificationCount()
        .then((n) => {
          lastUnread = n;
          setNotificationsUnread(n);
        })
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
    index: { title: t.spotter.title, label: spotter.accessibilityLabel, icon: <SearchIcon tint={tint(true)} />, badge: spotter.badge !== undefined, hint: scrolled ? t.result.backToTop : undefined },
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
      {rowWidth > 0 ? <TabBarPill width={rowWidth / RESULT_BAR_TABS.length} opacity={1} translateX={0} /> : null}
      {RESULT_BAR_TABS.map((tab) => {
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
            badgeStyle={dot()}
          />
        );
      })}
    </FloatingBarShell>
  );
}
