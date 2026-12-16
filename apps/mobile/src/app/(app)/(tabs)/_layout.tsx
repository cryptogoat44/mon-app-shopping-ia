import { useEffect, useState } from "react";
import { Tabs, usePathname, useRouter } from "expo-router";
import { color } from "@/theme/tokens";
import { t } from "@/i18n";
import { BellIcon, FeedIcon, PersonIcon, SearchIcon } from "@/components/icons";
import { fetchCollectionsStatus, fetchMessagesStatus, fetchUnreadNotificationCount } from "@/lib/api";
import { collectionsStatus } from "@/lib/collections";
import { activityUnread } from "@/lib/conversations";
import { useMessagesStatus } from "@/lib/use-messages-status";
import { spotterTab } from "@/lib/shared-item";
import { onUnreadChanged } from "@/lib/unread-notifications";
import { usePendingSharedItem } from "@/lib/use-shared-item";
import { PublishDisk, TabBar, tabBadgeDot } from "@/components/tab-bar";
import { PlusMenuButton } from "@/components/plus-menu";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { useResumeRefresh } from "@/lib/use-resume-refresh";
import { useWishAlertNews } from "@/lib/use-wish-alert-news";

// Pastille ronde, sans chiffre (Activité, partage qui attend le Spotter) : components/tab-bar.tsx, tabBadgeDot.
const dot = tabBadgeDot;

// Barre de navigation (Lot F, proposition A validée par le fondateur) :
// Spotter · Fil · + · Activité · Profil. Les Envies sont devenues un onglet
// du Profil ; les notifications, l'onglet « Activité », avec une pastille
// quand il y a du nouveau.
export default function TabsLayout() {
  const router = useRouter();
  const pathname = usePathname();
  const [notificationsUnread, setNotificationsUnread] = useState(0);
  // Lot messages : les conversations non lues comptent aussi pour la pastille.
  const messages = useMessagesStatus();
  const unread = activityUnread(notificationsUnread, messages);
  // Lot « partager vers Spotto » : un partage reçu pendant une recherche ou une
  // saisie attend le Spotter ; une pastille le rappelle jusqu'à son ouverture.
  const spotter = spotterTab(usePendingSharedItem());
  // Retours du build 2 (point 8) : léger glissement entre les écrans, coupé
  // avec « Réduire les animations ».
  const reduceMotion = useReduceMotion();
  // Croquis 30 « Alertes de prix qui préviennent » (validé par le fondateur le 16 décembre 2026) : une baisse de prix
  // pas encore vue met une pastille sur la cloche (Activité, section « Baisses de prix ») ; toute nouveauté des Envies
  // pas encore vue, une pastille sur Profil (qui s'ouvre alors sur les Envies). La copie commune des nouveautés
  // (lib/use-wish-alert-news.ts) : lue ici à l'ouverture et au retour dans l'app, relue par Activité et le Profil.
  const news = useWishAlertNews();
  const refreshNews = news.refresh;
  useEffect(() => {
    refreshNews();
  }, [refreshNews]);
  const activityDot = unread > 0 || news.hasUnseenDrops;

  // Relu à chaque changement d'écran : l'écran Activité marque tout comme
  // lu, la pastille disparaît au changement suivant.
  // Les messages non lus sont relus en même temps que les notifications.
  useEffect(() => {
    fetchUnreadNotificationCount()
      .then(setNotificationsUnread)
      .catch(() => {});
    fetchMessagesStatus().catch(() => {});
    // Lot collections : lue jusqu'à ce qu'elles soient disponibles (puis plus rien à relire).
    if (!collectionsStatus().enabled) fetchCollectionsStatus().catch(() => {});
  }, [pathname]);
  // … et tout de suite quand l'écran Activité a tout marqué comme lu.
  useEffect(
    () =>
      onUnreadChanged(() => {
        fetchUnreadNotificationCount()
          .then(setNotificationsUnread)
          .catch(() => {});
        fetchMessagesStatus().catch(() => {});
      }),
    []
  );
  // Build 11 (erreurs, point 14) : de retour dans l'app après un long moment, ou la connexion revenue, les pastilles
  // (Activité, messages) se relisent aussi, sans attendre un changement d'écran.
  useResumeRefresh(
    () => {
      fetchUnreadNotificationCount()
        .then(setNotificationsUnread)
        .catch(() => {});
      fetchMessagesStatus().catch(() => {});
      refreshNews();
    },
    { focusAware: false }
  );

  return (
    // Libellés d'accessibilité donnés à chaque onglet : sinon la barre d'onglets
    // ajoute « tab, 1 of 5 » en anglais pour VoiceOver, même en français
    // (constaté sur simulateur, lot 3bis) ; le rôle « onglet » est déjà
    // annoncé par iOS dans la langue de l'appareil.
    // Retours du build 2 (point 8) : barre maison où l'on glisse le doigt
    // d'un onglet à l'autre (components/tab-bar.tsx) ; le « + » ne s'ouvre qu'au toucher.
    // Décision du fondateur du 16 décembre 2026 : le « + » ouvre un menu natif de l'iPhone (sur le site, une feuille aux
    // mêmes lignes) : « Spotter une pièce » (l'onglet Spotter, son champ prêt), « Publier une photo », « Ajouter à Mes
    // achats » (components/plus-menu.tsx).
    <Tabs
      tabBar={(props) => (
        <TabBar {...props} tapOnlyRoutes={["publish"]} menuButtons={{ publish: <PlusMenuButton onSpot={() => router.navigate("/")} testID="menu-plus" /> }} />
      )}
      screenOptions={{
        headerShown: false,
        // « Réduire les animations » : un fondu (et non plus rien), comme la pastille de la barre et les feuilles
        // (croquis 8, analyse « mouvement » du 16 décembre 2026).
        animation: reduceMotion ? "fade" : "shift",
        tabBarActiveTintColor: color.encre,
        tabBarInactiveTintColor: color.acier,
        // Retours du build 3 (point 5) : la barre flottante gère elle-même sa forme,
        // son fond et sa hauteur, site compris (components/tab-bar.tsx, lib/tab-bar-metrics.ts) ;
        // icônes seules, plus de style de libellé.
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: t.spotter.title,
          // L'onglet choisi a son icône pleine (la loupe, un trait appuyé) : jamais la couleur seule (R22 ; analyse
          // VoiceOver du 16 décembre 2026).
          tabBarIcon: ({ color: tint, focused }) => <SearchIcon tint={String(tint)} filled={focused} />,
          tabBarBadge: spotter.badge,
          tabBarBadgeStyle: dot(),
          tabBarAccessibilityLabel: spotter.accessibilityLabel,
        }}
      />
      <Tabs.Screen
        name="feed"
        options={{ title: t.tabs.feed, tabBarAccessibilityLabel: t.tabs.feed, tabBarIcon: ({ color: tint, focused }) => <FeedIcon tint={String(tint)} filled={focused} /> }}
      />
      <Tabs.Screen
        name="publish"
        options={{
          title: t.profile.publish,
          tabBarLabel: () => null,
          tabBarAccessibilityLabel: t.profile.publish,
          // Le disque aux couleurs du logo, le même que sur la barre des résultats (components/tab-bar.tsx, PublishDisk).
          tabBarIcon: () => <PublishDisk />,
        }}
        // Filet de sécurité : sans le menu (barre d'expo-router), le « + » ouvrait la publication ; il le fait encore.
        listeners={{
          tabPress: (e) => {
            e.preventDefault();
            router.push("/post-item/new");
          },
        }}
      />
      <Tabs.Screen
        name="activite"
        options={{
          title: t.notifications.title,
          tabBarIcon: ({ color: tint, focused }) => <BellIcon tint={String(tint)} filled={focused} />,
          tabBarBadge: activityDot ? "" : undefined,
          tabBarBadgeStyle: dot(),
          tabBarAccessibilityLabel:
            unread > 0 ? t.tabs.unread(t.notifications.title, unread) : news.hasUnseenDrops ? t.wishAlerts.newsTabLabel(t.notifications.title) : t.notifications.title,
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: t.tabs.profile,
          // Croquis 30 : une nouveauté des Envies pas encore vue, la pastille (dite aussi à VoiceOver).
          tabBarBadge: news.hasUnseen ? "" : undefined,
          tabBarBadgeStyle: dot(),
          tabBarAccessibilityLabel: news.hasUnseen ? t.wishAlerts.newsTabLabel(t.tabs.profile) : t.tabs.profile,
          tabBarIcon: ({ color: tint, focused }) => <PersonIcon tint={String(tint)} filled={focused} />,
        }}
      />
    </Tabs>
  );
}
