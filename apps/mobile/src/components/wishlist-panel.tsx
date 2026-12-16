import { formatPrice } from "@/lib/format";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, FlatList, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import { color, font, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { listRowPress, pressedStyle, withPressed } from "@/theme/pressed";
import { acceptLanguage, getActiveLocale, t } from "@/i18n";
import type { CollectionSummary, WishAlertState } from "@monapp/shared-types";
import { getCollectionWishlist, getWishlist } from "@/api/client";
import type { Piece, WishlistItem } from "@/api/types";
import { ApiError, deleteWishlistItem, fetchCollections, fetchWishAlertStates, fetchWishAlertsStatus, fetchWishlistItem } from "@/lib/api";
import { useWishAlertsStatus } from "@/lib/use-wish-alerts-status";
import { bellButtonText, bellVisible, priceDropPrices, trackPriceDropsShown } from "@/lib/wish-alerts";
import { collectionChips, collectionState, selectedCollection } from "@/lib/collections";
import { useCollectionsStatus } from "@/lib/use-collections-status";
import { useMessagesStatus } from "@/lib/use-messages-status";
import { useAuth } from "@/lib/auth-context";
import { wishlistPrivacyNote } from "@/lib/friend-shelves";
import { useToast } from "@/lib/toast-context";
import { confirmDestructive } from "@/lib/confirm";
import type { MenuAction } from "@/lib/native-menus";
import { shareWishOutside } from "@/lib/share-wish";
import { wishShareActions } from "@/lib/wish-menu";
import { BookmarkIcon, ClockIcon, LockIcon, MoreIcon, PlusIcon } from "@/components/icons";
import { savedListRoute } from "@/lib/saved-posts";
import { ActionContextMenu, ActionMenu } from "@/components/action-menu";
import { AddToCollectionSheet } from "@/components/add-to-collection-sheet";
import { Button } from "@/components/button";
import { CollectionNameSheet } from "@/components/collection-name-sheet";
import { CollectionSettingsSheet } from "@/components/collection-settings-sheet";
import { EMPTY_ICON_SIZE, EMPTY_ICON_STROKE, EmptyState } from "@/components/empty-state";
import { LoadFailure } from "@/components/load-failure";
import { AppRefreshControl } from "@/components/refresh-control";
import { Skeleton, loadingAccessibility } from "@/components/skeleton";
import { TAB_ROLE } from "@/lib/accessibility";
import { ErrorMessage } from "@/components/error-message";
import { MerchantLinkButton } from "@/components/merchant-link-button";
import { PieceTile } from "@/components/piece-tile";
import { SegmentedChoice } from "@/components/segmented-choice";
import { ReceivedPieces, useReceivedPieces } from "@/components/received-pieces";
import { isAffiliateLink } from "@/lib/affiliate-link";
import { searchCountryFrom } from "@/lib/foreign-shop";
import { usePreferences } from "@/lib/preferences-context";
import { appendPage, loadAllPages, WISHLIST_LOAD_MAX, wishlistScope, wishlistTotalText, wishlistView, type WishlistPageOf, type WishlistSort } from "@/lib/wishlist-view";
import { cachedWishlist, forgetWishlist, keepWishlist } from "@/lib/wishlist-cache";
import { WishlistSearchEmpty, WishlistTools, useWishlistSearch } from "@/components/wishlist-tools";
import { WishAlertBell, WishAlertSheet } from "@/components/wish-alert-sheet";
import { WishAlertNewsBanner } from "@/components/wish-alert-news-banner";
import { bannerItems, trackNewsOpened, trackNewsShown, unseenItems } from "@/lib/wish-alert-news";
import type { WishAlertNewsState } from "@/lib/use-wish-alert-news";
import { useScrollTargetRef, type ScrollTopTarget } from "@/lib/use-tab-scroll-to-top";
import { themedStyles } from "@/theme/themed-styles";
import { Sheet } from "@/components/sheet";
import { ZoomLink } from "@/components/zoom-transition";

function displayPrice(item: Piece): string | null {
  if (item.priceFrom === null) return null;
  return formatPrice(item.priceFrom, item.currency, getActiveLocale());
}

function chunk<T>(items: T[], size: number): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += size) rows.push(items.slice(i, i + size));
  return rows;
}

// Envies (Lot F) : un onglet du Profil (Vault · Lifestyle · Envies), plus
// dans la barre de navigation. Privées : n'apparaissent que sur son propre
// profil, jamais sur le profil vu par quelqu'un d'autre. Lot 5 : « Mes
// envies » ou « Reçues » (les pièces envoyées par d'autres personnes) ; une
// envie ne se partage que par un geste volontaire, depuis son détail.
// Lot collections : « Toutes » puis une puce par collection (cachées sans
// les collections sur le serveur), « Nouvelle collection », et « Gérer » la
// collection choisie (nom, qui la voit, suppression).
// Recherche, tri par prix et total (2026-11-09) : en haut de la liste, sur
// les envies de la puce choisie (lib/wishlist-view.ts, wishlist-tools.tsx).
// Lot 2 (alertes prix et stock) : une cloche sur chaque envie que le serveur
// reconnaît (dans « Toutes » comme dans vos collections), cachée sans les
// alertes sur le serveur ; elle ouvre la feuille de la cloche.
// Lot « alertes visibles » : en tête de la grille, le bandeau des nouveautés
// (`news`, lues par le Profil) ; affichées, elles deviennent « vues » sur
// l'appareil et restent dans le bandeau tant que la grille reste ouverte.
// Retours du build 2 (« ça prend beaucoup trop de place ») : tout le haut des
// Envies défile avec la grille (en tête de la liste : plus rien ne glisse
// sous une ligne fixe), en trois lignes courtes : « Mes envies | Reçues »
// avec le signet des publications enregistrées et le cadenas « Qui voit vos
// Envies » ; les puces, avec « … » pour la collection choisie ; le total,
// la loupe et le tri (wishlist-tools.tsx).
// Lot « navigation » : `header`, l'en-tête du profil (photo, compteurs,
// onglets), posé tout en haut de la liste : il défile lui aussi.
// Retours du build 3 (point 5) : `bottomSpace`, la place laissée en bas sous la barre
// flottante (donnée par le Profil, lib/use-tab-bar-space.ts) ; sans elle, l'écart d'avant.
// Retours du build 4 (point 2) : `scrollRef` reçoit la liste affichée (« Mes envies » ou
// « Reçues ») pour que toucher l'onglet Profil déjà ouvert la remonte.
// Build 11, troisième vague (règle « Instagram » validée par le fondateur le 15 décembre 2026) : `onSearchChange` dit
// au Profil quand la recherche des Envies est ouverte en haut de l'écran (il range alors sa barre du haut).
// Charte d'homogénéité (16 décembre 2026 ; décision du fondateur : « une application homogène, élégante… Je ne veux
// que tu rates aucun endroit ») :
// - R14 : « Mes Envies | Reçues » dans le choix commun, forme compacte ; les puces des collections ont la même forme
//   (32 pt dessinées, 44 pt sous le doigt, filet fin) ;
// - R2 et R4 : « ••• » de la collection choisie ouvre le menu déroulant d'iOS (qui la voit en tête, « Publications
//   rangées ici », « Gérer ») ; l'appui long sur une puce ouvre le même menu pour sa collection ; l'appui long sur une
//   envie ouvre ses actions (Ouvrir, Ajouter à une collection, l'alerte, Partager ›, Retirer de mes Envies, confirmé
//   par l'alerte au centre, R3) ; VoiceOver a les mêmes actions ;
// - R16 : rien n'a pu être lu : la phrase et « Réessayer » ; vide : l'écran vide commun (croquis 26) ;
// - R19, R24 : 16 pt de marge, « tirer pour rafraîchir » aux couleurs du thème ; la feuille « Qui voit vos Envies »
//   est la feuille type (croquis 27 : titre centré, « Compris » en bouton principal).
export function WishlistPanel({
  news,
  header,
  bottomSpace,
  scrollRef,
  onSearchChange,
}: {
  news: WishAlertNewsState;
  header?: ReactNode;
  bottomSpace?: number;
  scrollRef?: { current: ScrollTopTarget | null };
  onSearchChange?: (open: boolean) => void;
}) {
  const [view, setView] = useState<"mine" | "received">("mine");
  const attachScroll = useScrollTargetRef(scrollRef);
  const switcher = (
    <SegmentedChoice
      label={t.wishlist.tabsLabel}
      options={[
        { value: "mine", label: t.wishlist.mine },
        { value: "received", label: t.wishlist.received },
      ]}
      value={view}
      onChange={setView}
      compact
    />
  );
  return view === "mine" ? (
    <MyWishlist news={news} switcher={switcher} profileHeader={header} bottomSpace={bottomSpace} attachScroll={attachScroll} onSearchChange={onSearchChange} />
  ) : (
    <ReceivedList header={header} switcher={switcher} bottomSpace={bottomSpace} attachScroll={attachScroll} />
  );
}

/** « Reçues » : l'en-tête du profil, « Mes Envies | Reçues », puis les pièces reçues ; tirer pour rafraîchir (R24). */
function ReceivedList({ header, switcher, bottomSpace, attachScroll }: { header?: ReactNode; switcher: ReactNode; bottomSpace?: number; attachScroll: (node: ScrollTopTarget | null) => void }) {
  const received = useReceivedPieces();
  return (
    <ScrollView
      ref={attachScroll}
      contentContainerStyle={bottomSpace !== undefined ? { paddingBottom: bottomSpace } : null}
      scrollIndicatorInsets={bottomSpace !== undefined ? { bottom: bottomSpace } : undefined}
      refreshControl={<AppRefreshControl refreshing={received.refreshing} onRefresh={() => void received.refresh()} />}
    >
      {header}
      <View style={styles.switcher}>{switcher}</View>
      <ReceivedPieces list={received} />
    </ScrollView>
  );
}

function MyWishlist({
  news,
  switcher,
  profileHeader,
  bottomSpace,
  attachScroll: attachTabScroll,
  onSearchChange,
}: {
  news: WishAlertNewsState;
  switcher: ReactNode;
  profileHeader?: ReactNode;
  bottomSpace?: number;
  attachScroll?: (node: ScrollTopTarget | null) => void;
  onSearchChange?: (open: boolean) => void;
}) {
  const router = useRouter();
  const { showToast } = useToast();
  // Étagères des amis : la phrase « Qui voit vos Envies » suit le réglage.
  const { profile, session } = useAuth();
  const userId = session?.user.id ?? null;
  // Envies lues pour la puce choisie, dans l'ordre récent, et le curseur de
  // la page suivante (null : toutes sont lues). null : pas encore lues.
  // Build 11 (point 8) : déjà lues pendant cette session de l'app (lib/wishlist-cache.ts) : affichées tout de suite.
  const [list, setList] = useState<WishlistPageOf<WishlistItem> | null>(() => cachedWishlist<WishlistItem>(userId, null));
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadingAll, setLoadingAll] = useState(false);
  // Numéro de la lecture en cours : une plus récente (autre puce, retour sur
  // l'écran, écran quitté) l'abandonne.
  const loadRun = useRef(0);
  const [query, setQuery] = useState("");
  // La grille, gardée pour l'onglet Profil (remonter en touchant son icône) et pour la recherche (remontée à l'ouverture).
  const grid = useRef<ScrollTopTarget | null>(null);
  const attachScroll = (node: ScrollTopTarget | null) => {
    grid.current = node;
    attachTabScroll?.(node);
  };
  const { wishlistSort: sort, chooseWishlistSort } = usePreferences();
  const collectionsAvailable = useCollectionsStatus();
  const [collections, setCollections] = useState<CollectionSummary[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [managing, setManaging] = useState<CollectionSummary | null>(null);
  // Retours du build 2 : la feuille « Qui voit vos Envies » (cadenas). La collection choisie (« … ») ouvre son menu.
  const [privacyOpen, setPrivacyOpen] = useState(false);
  // Appui long sur une envie : « Ajouter à une collection » ouvre la feuille de l'envie touchée.
  const [collectionTarget, setCollectionTarget] = useState<string | null>(null);
  const messages = useMessagesStatus();
  const selected = selectedCollection(collections, selectedId);
  const chips = collectionChips(collectionsAvailable, collections);
  // Identifiant seul (jamais l'objet, recréé à chaque relecture des puces) : pas de rechargement en boucle.
  const selectedKey = selected?.id ?? null;
  const fetchPage = useCallback((cursor?: string) => (selectedKey ? getCollectionWishlist(selectedKey, cursor) : getWishlist(cursor)), [selectedKey]);
  // Lot 2 : les cloches, par envie (vide sans les alertes sur le serveur).
  const alerts = useWishAlertsStatus();
  const [alertStates, setAlertStates] = useState<ReadonlyMap<string, WishAlertState>>(new Map());
  const [alertTarget, setAlertTarget] = useState<WishlistItem | null>(null);

  // Recherche, tri et total portent sur toutes les envies, pas seulement la
  // première page (lib/wishlist-view.ts, loadAllPages) : elle s'affiche tout
  // de suite, les suivantes sont lues derrière (100 au plus dans une
  // collection, 500 pour « Toutes »). Relecture (retour sur l'écran, tirer
  // pour rafraîchir) : la liste affichée reste en place jusqu'à la fin.
  // Build 11 (point 8) : chaque lecture complète est gardée pour la puce (lib/wishlist-cache.ts) ; une relecture
  // en échec laisse en place les envies affichées (le message d'erreur s'ajoute au-dessus).
  const load = useCallback(async () => {
    const run = ++loadRun.current;
    const active = () => run === loadRun.current;
    setLoadingAll(true);
    try {
      const all = await loadAllPages(fetchPage, {
        max: WISHLIST_LOAD_MAX,
        active,
        onFirstPage: (page) => setList((current) => current ?? page),
      });
      if (!all) return;
      keepWishlist(userId, selectedKey, all);
      setList(all);
      setError(null);
    } catch (e) {
      if (!active()) return;
      setList((current) => current ?? { items: [], nextCursor: null });
      setError(e instanceof ApiError ? e.message : t.wishlist.loadError);
    } finally {
      if (active()) setLoadingAll(false);
    }
  }, [fetchPage, userId, selectedKey]);

  // Écran quitté (Vault, « Reçues ») : la lecture des pages suivantes s'arrête.
  useEffect(
    () => () => {
      loadRun.current += 1;
    },
    []
  );

  // Les puces : relues à chaque retour sur l'écran (une envie a pu être rangée
  // depuis sa fiche). En échec : pas de puces, les envies restent affichées.
  const loadCollections = useCallback(() => {
    if (!collectionsAvailable.enabled) {
      setCollections(null);
      return;
    }
    fetchCollections()
      .then(setCollections)
      .catch(() => setCollections(null));
  }, [collectionsAvailable.enabled]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );
  useFocusEffect(
    useCallback(() => {
      loadCollections();
    }, [loadCollections])
  );

  // Les cloches : relues à chaque retour sur l'écran (une cloche a pu être
  // réglée depuis la fiche). En échec ou sans les alertes : aucune cloche.
  const loadAlerts = useCallback(() => {
    fetchWishAlertsStatus()
      .then((status) => (status.available ? fetchWishAlertStates() : new Map<string, WishAlertState>()))
      .then(setAlertStates)
      .catch(() => setAlertStates(new Map()));
  }, []);
  useFocusEffect(
    useCallback(() => {
      loadAlerts();
    }, [loadAlerts])
  );

  // Lot « alertes visibles » : les nouveautés déjà affichées pendant cette
  // visite restent dans le bandeau ; « Masquer » le vide.
  const [newsShown, setNewsShown] = useState<ReadonlySet<string>>(new Set());
  const { items: newsItems, seen: newsSeen, markSeen: markNewsSeen } = news;
  const newsBanner = bannerItems(newsItems, newsSeen, newsShown);
  const gridShown = list !== null;
  // Affichées (la grille est là) : vues, sur l'appareil, pour ce compte.
  useEffect(() => {
    if (!gridShown) return;
    const fresh = unseenItems(newsItems, newsSeen).map((item) => item.id);
    if (fresh.length === 0) return;
    setNewsShown((current) => new Set([...current, ...fresh]));
    markNewsSeen(fresh);
    trackNewsShown(fresh.length);
  }, [gridShown, newsItems, newsSeen, markNewsSeen]);

  async function handleRefresh() {
    setRefreshing(true);
    loadCollections();
    loadAlerts();
    news.refresh();
    await load();
    setRefreshing(false);
  }

  // Au-delà de 500 envies, ou après une page en échec : la suite au défilement.
  async function handleLoadMore() {
    const cursor = list?.nextCursor;
    if (!cursor || loadingMore || loadingAll || refreshing) return;
    const run = loadRun.current;
    setLoadingMore(true);
    try {
      const page = await fetchPage(cursor);
      if (run !== loadRun.current) return;
      setList((current) => (current ? { items: appendPage(current.items, page.items), nextCursor: page.nextCursor } : current));
    } catch {
      // silencieux : re-scroller vers le bas redéclenche onEndReached
    } finally {
      setLoadingMore(false);
    }
  }

  const loading = list === null;
  const hasItems = (list?.items.length ?? 0) > 0;
  const inCollection = selectedKey !== null;
  // Ce qui est affiché : la puce choisie, puis la recherche, puis le tri.
  const view = wishlistView(list?.items ?? [], { query, sort, country: searchCountryFrom(acceptLanguage()) });
  const complete = list?.nextCursor === null;
  // Pages suivantes en cours de lecture : le total attend d'avoir tout.
  const readingNext = loadingAll && !complete;
  const totalLine =
    !hasItems || view.visible.length === 0
      ? null
      : readingNext
        ? { text: t.wishlist.totalLoading, label: t.wishlist.totalLoading }
        : wishlistTotalText(view.total, wishlistScope(query, inCollection), getActiveLocale());
  const partialNote = list && hasItems && !complete && !readingNext ? t.wishlist.partialNote(list.items.length) : null;
  // Parcours 3 : « Baisse de prix · 89 € » sous le prix des Envies dont le
  // dernier prix vu passe sous le seuil, même interrupteur « Alertes prix et
  // stock » coupé (lib/wish-alerts.ts) ; lu avec la vignette par VoiceOver.
  const drops = priceDropPrices(view.visible, alertStates, alerts, searchCountryFrom(acceptLanguage()), getActiveLocale());
  const dropLabel = (id: string) => {
    const price = drops.get(id);
    return price ? t.wishAlerts.priceDropAt(price) : null;
  };
  /** Ce que VoiceOver lit pour une envie : son nom, son prix (avec la devise), puis la baisse de prix en mots
   * (analyse VoiceOver du 16 décembre 2026 : le prix affiché n'était pas lu, la baisse se lisait « point médian »). */
  const cellLabel = (item: Piece) => {
    const drop = drops.get(item.id);
    return [item.name, displayPrice(item), drop ? t.wishAlerts.priceDropAtSpoken(drop) : null].filter(Boolean).join(", ");
  };
  useEffect(() => {
    trackPriceDropsShown(drops.size);
  }, [drops.size]);

  function choose(collectionId: string | null) {
    if (collectionId === selectedId) return;
    loadRun.current += 1;
    setSelectedId(collectionId);
    // Build 11 (point 8) : une puce déjà vue s'affiche tout de suite, relue sans bruit ; le squelette, la première fois.
    setList(cachedWishlist<WishlistItem>(userId, collectionId));
    setError(null);
  }

  function changeSort(next: WishlistSort) {
    chooseWishlistSort(next, { inCollection });
  }

  /** Les actions d'une collection (« ••• » de la puce choisie, appui long sur une puce) : qui la voit en tête,
   * ses publications rangées (vous seul les voyez ; seulement quand le serveur les connaît) et « Gérer ». */
  function collectionActions(collection: CollectionSummary): MenuAction[] {
    return [
      ...(collectionsAvailable.savedPosts
        ? [{ key: "posts", label: t.collections.ownOptionsPosts, systemImage: "bookmark" as const, onPress: () => router.push(savedListRoute(collection.id)) }]
        : []),
      { key: "manage", label: t.collections.manage, systemImage: "pencil", onPress: () => setManaging(collection) },
    ];
  }

  /** Retirer une envie depuis la grille : son détail dit d'abord si une publication partira avec elle (la même
   * question que sur sa fiche), puis l'alerte au centre ; rien n'est retiré avant le bouton rouge (R3). */
  async function askRemove(item: WishlistItem) {
    let withPost: boolean;
    try {
      withPost = (await fetchWishlistItem(item.id)).sharedPost !== null;
    } catch {
      showToast(t.wishlistItem.removeError);
      return;
    }
    confirmDestructive({
      title: t.wishlistItem.removeConfirm,
      message: withPost ? t.wishlistItem.removeConfirmWithPost : undefined,
      confirmLabel: t.wishlistItem.confirm,
      onConfirm: () => void removeWish(item.id),
    });
  }

  async function removeWish(id: string) {
    try {
      await deleteWishlistItem(id);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      showToast(t.wishlistItem.removed);
      setList((current) => (current ? { ...current, items: current.items.filter((item) => item.id !== id) } : current));
    } catch (e) {
      showToast(e instanceof ApiError ? e.message : t.wishlistItem.removeError);
    }
  }

  /** Les actions d'une envie de la grille (appui long, VoiceOver) : les mêmes que sur sa fiche. */
  function wishActions(item: WishlistItem): MenuAction[] {
    const state = alertStates.get(item.id) ?? null;
    return [
      { key: "open", label: t.wishlist.openWish, onPress: () => router.push({ pathname: "/envie", params: { id: item.id } }) },
      ...(collectionsAvailable.enabled ? [{ key: "collection", label: t.collections.addToCollection, onPress: () => setCollectionTarget(item.id) }] : []),
      ...(bellVisible(alerts, state) ? [{ key: "alert", label: bellButtonText(state), onPress: () => setAlertTarget(item) }] : []),
      {
        key: "share",
        label: t.wishlistItem.share,
        systemImage: "square.and.arrow.up",
        submenu: wishShareActions({
          sendToSomeone: () => router.push({ pathname: "/envoyer-envie", params: { id: item.id } }),
          sendToConversation: messages.enabled ? () => router.push({ pathname: "/choisir-conversation", params: { wishId: item.id } }) : null,
          shareOutside: item.merchantUrl
            ? () => {
                void shareWishOutside({ title: item.name, merchantName: item.merchantName, merchantUrl: item.merchantUrl, affiliateUrl: item.affiliateUrl }).then((outcome) => {
                  if (outcome === "copied") showToast(t.wishlistItem.linkCopied);
                });
              }
            : null,
        }),
      },
      { key: "remove", label: t.wishlistItem.remove, systemImage: "trash", destructive: true, onPress: () => void askRemove(item) },
    ];
  }

  // Build 11, troisième vague (règle « Instagram » validée par le fondateur le 15 décembre 2026 : taper dans une
  // recherche la monte en haut de l'écran, le reste de la page s'efface, les résultats dessous, « Annuler » pour en
  // sortir). La loupe ouvre la recherche (wishlist-tools.tsx, `useWishlistSearch`) : l'en-tête du profil, « Mes
  // envies | Reçues », les puces et le bandeau s'effacent, le Profil range sa barre du haut ; la ligne du champ monte
  // en haut de l'écran, la grille filtrée dessous. « Annuler » efface les mots et rend la page.
  const search = useWishlistSearch({ available: hasItems, query, setQuery, list: grid, onSearchChange });

  // Tout le haut des Envies, en tête de la liste (il défile avec la grille). JSX
  // en ligne, jamais un composant créé ici : le champ de recherche garderait mal le clavier.
  const header = (
    <>
      {/* Build 11, troisième vague : la recherche ouverte efface tout ce qui est au-dessus de son champ (toujours à la
          même place dans l'en-tête : le champ garde le clavier). */}
      {search.searching ? null : (
        <>
          {/* L'en-tête du profil : la liste a ses marges, il les annule pour garder toute la largeur. */}
          {profileHeader ? <View style={styles.profileHeader}>{profileHeader}</View> : null}
          <View style={styles.topRow}>
            <View style={styles.topSwitcher}>{switcher}</View>
            <View style={styles.topIcons}>
              {/* Publications enregistrées (migration 0048) : un signet, caché sans elles sur le serveur. */}
              {collectionsAvailable.savedPosts ? (
                <Pressable
                  style={withPressed(styles.iconButton)}
                  onPress={() => router.push(savedListRoute())}
                  accessibilityRole="link"
                  accessibilityLabel={t.savedPosts.listTitle}
                  testID="entree-enregistrees"
                >
                  <BookmarkIcon size={22} tint={color.encre} />
                </Pressable>
              ) : null}
              <Pressable
                style={withPressed(styles.iconButton)}
                onPress={() => setPrivacyOpen(true)}
                accessibilityRole="button"
                accessibilityLabel={t.wishlist.privacyTitle}
                testID="qui-voit-vos-envies"
              >
                <LockIcon size={22} tint={color.encre} />
              </Pressable>
            </View>
          </View>
          {chips ? (
            <View style={styles.chipsWrap}>
              <ScrollView
                horizontal
                // Retours du build 4 : le toucher de l'heure remonte les Envies, jamais les puces.
                scrollsToTop={false}
                showsHorizontalScrollIndicator={false}
                style={styles.chipsScroll}
                contentContainerStyle={styles.chips}
                accessibilityRole="tablist"
                accessibilityLabel={t.collections.chipsLabel}
              >
                {chips.map((chip) => {
                  const active = selectedKey === chip.collectionId;
                  const collection = chip.collectionId ? (collections?.find((c) => c.id === chip.collectionId) ?? null) : null;
                  return (
                    // Appui long sur une puce de collection : le menu de cette collection (le même que « ••• »).
                    <ActionContextMenu key={chip.key} actions={collection ? collectionActions(collection) : []} hug>
                      {(menu) => (
                        // 44 pt sous le doigt par la zone elle-même (jamais une zone élargie : sur l'iPhone, le menu
                        // d'iOS enveloppe la puce et ne laisse passer que les touchers posés sur elle).
                        <Pressable
                          style={({ pressed }) => [styles.chipZone, pressed ? pressedStyle : null]}
                          onPress={() => choose(chip.collectionId)}
                          {...menu}
                          // Sur l'iPhone, « onglet » ne s'annonce pas (aucun trait) : « bouton, sélectionné », comme la
                          // barre du bas ; « onglet » ailleurs (lib/accessibility.ts ; analyse VoiceOver du 16 décembre 2026).
                          accessibilityRole={TAB_ROLE}
                          accessibilityState={{ selected: active }}
                          aria-selected={active}
                          accessibilityLabel={chip.accessibilityLabel}
                        >
                          <View style={[styles.chip, active ? styles.chipActive : null]}>
                            <Text style={[styles.chipLabel, active ? styles.chipLabelActive : null]} numberOfLines={1}>
                              {chip.label}
                              {chip.hidden ? ` · ${t.collections.hiddenBadge}` : chip.shared ? ` · ${t.collections.sharedBadge}` : ""}
                            </Text>
                          </View>
                        </Pressable>
                      )}
                    </ActionContextMenu>
                  );
                })}
                <Pressable
                  style={({ pressed }) => [styles.chipZone, pressed ? pressedStyle : null]}
                  onPress={() => setCreating(true)}
                  accessibilityRole="button"
                  testID="puce-nouvelle-collection"
                >
                  <View style={[styles.chip, styles.chipNew]}>
                    <PlusIcon size={12} tint={color.vert} />
                    <Text style={styles.chipNewLabel}>{t.collections.newCollection}</Text>
                  </View>
                </Pressable>
              </ScrollView>
              {/* La collection choisie : « … », hors de la liste d'onglets (VoiceOver ne le compte pas comme un onglet).
                  Son menu : qui la voit (en tête), ses publications rangées, « Gérer ». */}
              {selected ? (
                <ActionMenu
                  label={t.collections.ownOptionsLabel(selected.name)}
                  title={collectionState(selected)}
                  actions={collectionActions(selected)}
                  testID="options-collection"
                >
                  <MoreIcon size={22} tint={color.encre} />
                </ActionMenu>
              ) : null}
            </View>
          ) : null}
          <WishAlertNewsBanner
            items={newsBanner}
            onOpen={(item) => {
              trackNewsOpened(item);
              // Ouverte sans « from » : le clic vers la boutique reste compté « wishlist »,
              // jamais « price_alert » (la confidentialité promet que les statistiques ne
              // comptent, pour les nouveautés, que leur nombre et la sorte ouverte).
              router.push({ pathname: "/envie", params: { id: item.wishlistItemId } });
            }}
            onHide={() => setNewsShown(new Set())}
          />
          {/* Une relecture en échec, envies déjà affichées : la phrase au-dessus d'elles (rien lu du tout : l'écran
              d'échec, plus bas, avec « Réessayer »). */}
          {error && hasItems ? <ErrorMessage style={styles.errorLine}>{error}</ErrorMessage> : null}
        </>
      )}
      {/* Recherche, tri et total : seulement quand il y a des envies à chercher. */}
      {hasItems ? (
        <WishlistTools query={query} onQueryChange={setQuery} sort={sort} onSortChange={changeSort} total={totalLine} note={partialNote} searchOpened={search.searchOpened} setSearchOpened={search.setSearchOpened} />
      ) : null}
    </>
  );

  return (
    <>
      {/* « Qui voit vos Envies » : la phrase de confidentialité, mot pour mot, derrière le cadenas ;
          celle des amis quand « Montrer mes Envies à mes amis » est allumé (migration 0058). Build 11 (troisième vague,
          15 décembre 2026) : la feuille partagée (components/sheet.tsx), le voile en fondu, glisser vers le bas pour fermer.
          Charte (croquis 27) : le titre centré sous la poignée, « Compris » en bouton principal en bas. */}
      <Sheet
        visible={privacyOpen}
        onClose={() => setPrivacyOpen(false)}
        style={styles.sheet}
        title={t.wishlist.privacyTitle}
        footer={<Button label={t.wishlist.privacyOk} onPress={() => setPrivacyOpen(false)} fullWidth testID="compris-confidentialite" />}
      >
        <Text style={styles.sheetBody}>
          {wishlistPrivacyNote(profile, collectionsAvailable.enabled)}
        </Text>
      </Sheet>
      {collectionsAvailable.enabled ? (
        <AddToCollectionSheet
          wishId={collectionTarget ?? ""}
          visible={collectionTarget !== null}
          onClose={() => {
            setCollectionTarget(null);
            // Une collection a pu changer (ajout, retrait de celle qu'on regarde) : la liste et les puces sont relues.
            loadCollections();
            void load();
          }}
        />
      ) : null}
      <CollectionNameSheet
        visible={creating}
        onClose={() => setCreating(false)}
        onCreated={(collection) => {
          setCreating(false);
          showToast(t.collections.created);
          setCollections((current) => [...(current ?? []), collection]);
          choose(collection.id);
        }}
      />
      <CollectionSettingsSheet
        collection={managing}
        onClose={() => setManaging(null)}
        onChanged={(updated) => {
          setManaging(updated);
          setCollections((current) => current?.map((collection) => (collection.id === updated.id ? updated : collection)) ?? current);
        }}
        onDeleted={(id) => {
          forgetWishlist(userId, id);
          setManaging(null);
          setCollections((current) => current?.filter((collection) => collection.id !== id) ?? current);
          choose(null);
        }}
      />
      {alerts.available ? (
        <WishAlertSheet
          wish={alertTarget ? { id: alertTarget.id, title: alertTarget.name } : null}
          state={alertTarget ? (alertStates.get(alertTarget.id) ?? null) : null}
          visible={alertTarget !== null}
          onClose={() => setAlertTarget(null)}
          onSaved={(saved) => setAlertStates((current) => new Map(current).set(saved.wishlistItemId, saved))}
        />
      ) : null}
      {/* Une seule liste, chargement compris : le haut (puces, recherche) n'est jamais recréé quand une puce est choisie. */}
      <FlatList
          ref={attachScroll}
          data={loading ? [] : chunk(view.visible, 3)}
          keyExtractor={(row) => row.map((item) => item.id).join("-")}
          contentContainerStyle={[styles.gridContent, !hasItems ? styles.emptyContent : null, bottomSpace !== undefined ? { paddingBottom: bottomSpace } : null]}
          scrollIndicatorInsets={bottomSpace !== undefined ? { bottom: bottomSpace } : undefined}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          refreshControl={<AppRefreshControl refreshing={refreshing} onRefresh={handleRefresh} />}
          renderItem={({ item: row }) => (
            <View style={styles.gridRow}>
              {row.map((item) => (
                <View key={item.id} style={styles.card}>
                  {/* Appui long : les actions de l'envie (la largeur vient de la carte, la vue autour du menu). */}
                  <ActionContextMenu actions={wishActions(item)}>
                    {(menu) => (
                  // Croquis 33 « Transitions comme Instagram » (validé le 16 décembre 2026) : la case grandit jusqu'à la grande
                  // image de l'envie sur l'iPhone (components/zoom-transition.tsx), sinon le glissement habituel.
                  <ZoomLink href={{ pathname: "/envie", params: { id: item.id } }}>
                  <Pressable
                    {...listRowPress}
                    onPress={() => router.push({ pathname: "/envie", params: { id: item.id } })}
                    {...menu}
                    style={withPressed()}
                    accessibilityRole="button"
                    accessibilityLabel={cellLabel(item)}
                  >
                    {/* La tuile « Écrin » des grilles (components/piece-tile.tsx) : 4:5, la pièce entière ; le libellé est celui du bouton. */}
                    {item.imageUrl ? (
                      <PieceTile variant="grid" size="card" hdUri={item.imageHdUrl} fallbackUri={item.imageUrl} edgeColor={item.edgeColor} recyclingKey={item.id} style={styles.tile} />
                    ) : (
                      <View style={styles.thumb}>
                        <ClockIcon size={30} tint={color.encre} />
                      </View>
                    )}
                    <Text style={styles.name} numberOfLines={1}>
                      {item.name}
                    </Text>
                    {displayPrice(item) ? <Text style={styles.price}>{displayPrice(item)}</Text> : null}
                    {dropLabel(item.id) ? <Text style={styles.priceDrop}>{dropLabel(item.id)}</Text> : null}
                  </Pressable>
                  </ZoomLink>
                    )}
                  </ActionContextMenu>
                  {/* Lot 2 : la cloche, sur le coin de la vignette — zone à part, jamais dans celle qui ouvre la fiche. */}
                  {bellVisible(alerts, alertStates.get(item.id)) ? (
                    <WishAlertBell title={item.name} state={alertStates.get(item.id) ?? null} onPress={() => setAlertTarget(item)} style={styles.bell} />
                  ) : null}
                  {item.merchantUrl ? (
                    <MerchantLinkButton
                      url={item.affiliateUrl ?? item.merchantUrl}
                      merchantName={item.merchantName}
                      matchId={item.productMatchId}
                      context="wishlist"
                      isAffiliate={isAffiliateLink(item)}
                      compact
                      // Vignette étroite : la mention seule ; ce qu'elle signifie se lit sur la fiche de l'envie.
                      explain={false}
                    />
                  ) : null}
                </View>
              ))}
            </View>
          )}
          ListHeaderComponent={header}
          ListEmptyComponent={
            loading ? (
              // VoiceOver : un seul élément « Chargement… », occupé (analyse VoiceOver du 16 décembre 2026).
              <View style={styles.gridRow} {...loadingAccessibility()}>
                {[0, 1, 2].map((i) => (
                  <View key={i} style={styles.card}>
                    <Skeleton style={styles.thumb} />
                    <Skeleton style={{ width: "80%", height: 11 }} />
                  </View>
                ))}
              </View>
            ) : error && !hasItems ? (
              // Rien n'a pu être lu : la phrase et « Réessayer » (croquis 26, même modèle pour une erreur).
              <View style={styles.empty}>
                <LoadFailure message={error} onRetry={() => void load()} />
              </View>
            ) : hasItems ? (
              // Recherche sans résultat ; pages suivantes encore en lecture : le chargement en bas.
              readingNext ? null : (
                <WishlistSearchEmpty message={t.wishlist.searchEmpty(query.trim(), inCollection)} onClear={() => setQuery("")} />
              )
            ) : selected ? (
              <View style={styles.empty}>
                <EmptyState
                  icon={<BookmarkIcon size={EMPTY_ICON_SIZE} tint={color.acier} strokeWidth={EMPTY_ICON_STROKE} />}
                  title={t.collections.emptyTitle}
                  message={t.collections.empty}
                />
              </View>
            ) : (
              <View style={styles.empty}>
                <EmptyState
                  icon={<BookmarkIcon size={EMPTY_ICON_SIZE} tint={color.acier} strokeWidth={EMPTY_ICON_STROKE} />}
                  title={t.wishlist.emptyTitle}
                  message={t.wishlist.empty}
                  action={{ label: t.wishlist.emptyCta, onPress: () => router.push("/") }}
                />
              </View>
            )
          }
          onEndReached={handleLoadMore}
          onEndReachedThreshold={0.4}
          ListFooterComponent={loadingMore || readingNext ? <ActivityIndicator color={color.encre} style={styles.footerLoader} /> : null}
      />
    </>
  );
}

const styles = themedStyles(() => ({
  switcher: { paddingHorizontal: space.md, paddingTop: space.sm, maxWidth: 640, alignSelf: "center", width: "100%" },
  // En-tête du profil en haut de la liste (lot « navigation ») : sans les marges de la grille, avec l'écart d'avant dessous.
  profileHeader: { marginHorizontal: -space.md, marginTop: -space.sm, marginBottom: space.sm },
  // Ligne 1 : « Mes Envies | Reçues », puis le signet et le cadenas (passe à la ligne en grand texte).
  topRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: space.xs, paddingBottom: space.xs },
  topSwitcher: { flexShrink: 1 },
  topIcons: { flexDirection: "row", alignItems: "center", marginLeft: "auto" },
  iconButton: { minWidth: size.touchTarget, minHeight: size.touchTarget, alignItems: "center", justifyContent: "center" },
  // Ligne 2 : les puces, d'un bord à l'autre de l'écran (la liste a ses marges), puis « … ».
  chipsWrap: { flexDirection: "row", alignItems: "center", marginHorizontal: -space.md, paddingRight: space.xs, paddingBottom: space.xs },
  chipsScroll: { flex: 1 },
  chips: { paddingHorizontal: space.md, gap: space.xs, alignItems: "center", minHeight: size.touchTarget },
  // La forme compacte du choix commun (components/segmented-choice.tsx, R14) : 32 pt dessinés, filet fin, pastille,
  // dans une zone de 44 pt sous le doigt.
  chipZone: { minHeight: size.touchTarget, justifyContent: "center", maxWidth: 220 },
  chip: { minHeight: 32, maxWidth: 220, paddingHorizontal: 12, borderRadius: radius.full, borderWidth: StyleSheet.hairlineWidth, borderColor: color.filet, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: space.xs },
  chipActive: { backgroundColor: color.vert, borderColor: color.vert },
  chipLabel: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.encre },
  chipLabelActive: { color: color.blanc, fontWeight: weight.semibold },
  chipNew: { borderStyle: "dashed", borderWidth: 1, borderColor: color.vert },
  chipNewLabel: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.vert, fontWeight: weight.semibold },
  sheet: { paddingHorizontal: space.md, gap: space.sm, width: "100%", maxWidth: size.contentMaxWidth, alignSelf: "center" },
  sheetBody: { fontSize: font.secondary, color: color.acier, lineHeight: lineHeight.secondary },
  emptyContent: { flexGrow: 1 },
  empty: { flex: 1, alignItems: "center", justifyContent: "center" },
  errorLine: { fontSize: font.secondary, lineHeight: lineHeight.secondary, textAlign: "center", marginBottom: space.sm },
  gridContent: {
    paddingHorizontal: space.md,
    paddingTop: space.sm,
    paddingBottom: space.xxl,
    maxWidth: 640,
    alignSelf: "center",
    width: "100%",
  },
  gridRow: { flexDirection: "row", gap: space.md, marginBottom: space.md },
  card: { width: "31%" },
  // La zone de 44 pt de la cloche (son disque de 30 pt au centre) : le disque reste à 4 pt du coin de la vignette.
  bell: { position: "absolute", top: space.xs - 7, right: space.xs - 7 },
  tile: { marginBottom: space.xs },
  // Sans image (et squelette) : la même forme que la tuile, sans photo donc sans bande.
  thumb: { backgroundColor: color.plinthe, borderRadius: radius.thumb, borderCurve: "continuous", aspectRatio: 4 / 5, alignItems: "center", justifyContent: "center", marginBottom: space.xs, overflow: "hidden" },
  name: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.encre },
  price: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  // Parcours 3 : « Baisse de prix · 89 € », en vert (le seul accent).
  priceDrop: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.vert, fontWeight: weight.semibold },
  footerLoader: { paddingVertical: space.lg },
}));
