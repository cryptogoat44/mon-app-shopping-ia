import { useEffect, useState } from "react";
import { Tabs, usePathname } from "expo-router";
import { color } from "@/theme/tokens";
import { t } from "@/i18n";
import { BellIcon, FeedIcon, PersonIcon, SearchIcon } from "@/components/icons";
import { ensureStatuses, fetchCollectionsStatus, fetchMessagesStatus, fetchUnreadNotificationCount } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { preparedMessages } from "@/lib/prepare-messages";
import { collectionsStatus } from "@/lib/collections";
import { activityUnread, messagesEntry, unreadBadge } from "@/lib/conversations";
import { useMessagesStatus } from "@/lib/use-messages-status";
import { spotterTab } from "@/lib/shared-item";
import { onUnreadChanged } from "@/lib/unread-notifications";
import { usePendingSharedItem } from "@/lib/use-shared-item";
import { TabBar, tabBadgeDot } from "@/components/tab-bar";
import { MessagesIcon } from "@/components/message-icons";
import { useMessagesTabShown } from "@/lib/messages-tab-store";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { useResumeRefresh } from "@/lib/use-resume-refresh";
import { useWishAlertNews } from "@/lib/use-wish-alert-news";

// Pastille ronde, sans chiffre (un partage qui attend le Spotter) : components/tab-bar.tsx, tabBadgeDot.
const dot = tabBadgeDot;

/** L'onglet Messages caché (la messagerie n'est pas disponible sur le serveur) : la barre n'a plus que quatre places. */
const MESSAGES_HIDDEN = ["messages"] as const;
const NONE_HIDDEN = [] as const;

/** Les icônes de la barre : 24 points, le trait de Fil, Activité et Profil (croquis 53 : la bulle a leur taille). */
const TAB_ICON_SIZE = 24;
const TAB_ICON_STROKE = 1.5;

// Barre de navigation (Lot F, proposition A validée par le fondateur), puis croquis 53, variante A (validée par le
// fondateur le 16 décembre 2026 : « Messages devient l'onglet central ») : Spotter · Fil · Messages · Activité ·
// Profil. Les Envies sont devenues un onglet du Profil ; les notifications, l'onglet « Activité », avec une pastille
// quand il y a du nouveau ; les conversations, l'onglet « Messages », avec le nombre de celles qui ne sont pas lues.
// On publie depuis le Fil (croquis 54 : le « + » en haut à droite) ; plus de « + » rond dans la barre.
/** Le premier écran d'abord : ses propres lectures sont parties. */
const MESSAGES_AHEAD_MS = 2_000;

export default function TabsLayout() {
  const pathname = usePathname();
  const userId = useAuth().session?.user.id ?? null;
  const [notificationsUnread, setNotificationsUnread] = useState(0);
  // Croquis 21 puis 53 : la pastille d'Activité ne compte que les notifications ; les messages non lus ont leur
  // propre compteur, sur l'onglet Messages (lib/conversations.ts, messagesEntry : « Messages, 3 non lus », « 3 »).
  const messages = useMessagesStatus();
  const unread = activityUnread(notificationsUnread, messages);
  const messagesTab = messagesEntry(messages);
  // Essai du build 16 (1er janvier 2027) : la liste des messages se lit une fois le premier écran posé, l'onglet s'ouvre sans attendre.
  const messagesEnabled = messages.enabled;
  useEffect(() => {
    if (!messagesEnabled) return;
    const timer = setTimeout(() => void preparedMessages.inbox(userId), MESSAGES_AHEAD_MS);
    return () => clearTimeout(timer);
  }, [messagesEnabled, userId]);
  // Jamais un onglet mort : caché quand le serveur a dit que la messagerie n'est pas disponible ; décidé d'après la
  // dernière réponse claire gardée sur le téléphone, pour que la barre ne saute pas à chaque lancement
  // (lib/messages-tab.ts ; montré tant que rien n'est connu).
  const messagesShown = useMessagesTabShown();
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
  // Version 8 (retour du fondateur : « la cloche pour les notifications et les messages n'est pas pareille, je veux que ce
  // soit le cas ») : la même pastille chiffrée sur Messages, Activité et Profil (components/tab-bar.tsx). Celle de la
  // cloche compte ce qui attend dans l'écran : les notifications non lues et les baisses de prix pas encore vues.
  const activityCount = unread + news.unseenDropsCount;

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
      // … et ce qui n'a pas encore eu de réponse (app ouverte sans réseau) est redemandé, sans rien doubler.
      void ensureStatuses(userId);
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
    // d'un onglet à l'autre (components/tab-bar.tsx). VoiceOver la parcourt dans l'ordre des places.
    <Tabs
      tabBar={(props) => <TabBar {...props} hiddenRoutes={messagesShown ? NONE_HIDDEN : MESSAGES_HIDDEN} />}
      screenOptions={{
        headerShown: false,
        // « Réduire les animations » : un fondu (et non plus rien), comme la pastille de la barre et les feuilles
        // (croquis 8, analyse « mouvement » du 16 décembre 2026).
        animation: reduceMotion ? "fade" : "shift",
        tabBarActiveTintColor: color.signeMot,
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
      {/* Croquis 53 : la liste des conversations est la racine de l'onglet ; son adresse reste « /messages » (liens,
          notifications, partages, anciennes versions de l'app). Une conversation s'ouvre par-dessus les onglets. */}
      <Tabs.Screen
        name="messages"
        options={{
          title: t.messages.title,
          // Caché (sans place dans la barre) quand le serveur a dit que la messagerie n'est pas disponible.
          ...(messagesShown ? null : { href: null }),
          tabBarIcon: ({ color: tint, focused }) => <MessagesIcon size={TAB_ICON_SIZE} strokeWidth={TAB_ICON_STROKE} tint={String(tint)} filled={focused} />,
          // Le nombre de conversations non lues (« 3 », « 99+ ») ; aucune : pas de pastille.
          tabBarBadge: messagesTab?.badge ?? undefined,
          // « Messages, 3 non lus », comme « Activité, 2 non lues ».
          tabBarAccessibilityLabel: messagesTab?.label ?? t.messages.title,
          tabBarButtonTestID: "onglet-messages",
        }}
      />
      <Tabs.Screen
        name="activite"
        options={{
          title: t.notifications.title,
          tabBarIcon: ({ color: tint, focused }) => <BellIcon tint={String(tint)} filled={focused} />,
          tabBarBadge: unreadBadge(activityCount) ?? undefined,
          tabBarAccessibilityLabel:
            activityCount > 0 ? t.tabs.unread(t.notifications.title, activityCount) : t.notifications.title,
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: t.tabs.profile,
          // Croquis 30 : une nouveauté des Envies pas encore vue, la pastille (dite aussi à VoiceOver).
          tabBarBadge: unreadBadge(news.unseenCount) ?? undefined,
          tabBarAccessibilityLabel: news.hasUnseen ? t.wishAlerts.newsTabLabel(t.tabs.profile) : t.tabs.profile,
          tabBarIcon: ({ color: tint, focused }) => <PersonIcon tint={String(tint)} filled={focused} />,
        }}
      />
    </Tabs>
  );
}
