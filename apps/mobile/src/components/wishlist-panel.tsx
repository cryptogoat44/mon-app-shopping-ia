import { formatPrice } from "@/lib/format";
import { memo, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { Pressable, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import { color, font, lineHeight, radius, size, space } from "@/theme/tokens";
import { listRowPress, withPressed } from "@/theme/pressed";
import { acceptLanguage, getActiveLocale, t } from "@/i18n";
import { type CollectionSummary, type WishAlertState } from "@monapp/shared-types";
import { getCollectionWishlist, getWishlist } from "@/api/client";
import type { Piece, WishlistItem } from "@/api/types";
import { ApiError, deleteWishlistItem, fetchCollections, fetchWishAlertStates, fetchWishAlertsStatus, fetchWishCollections, fetchWishlistItem, setWishCollections } from "@/lib/api";
import { withFinally } from "@/lib/attempt";
import { useWishAlertsStatus } from "@/lib/use-wish-alerts-status";
import { bellButtonText, bellVisible, isAlertsUnavailable, priceDropPrices, trackPriceDropsShown } from "@/lib/wish-alerts";
import { collectionNote, collectionState, selectedCollection } from "@/lib/collections";
import { useCollectionsStatus } from "@/lib/use-collections-status";
import { useAuth } from "@/lib/auth-context";
import { wishlistPrivacyNote } from "@/lib/friend-shelves";
import { useToast } from "@/lib/toast-context";
import { confirmDestructive } from "@/lib/confirm";
import { collectionWishKey } from "@/lib/undo-removal";
import { useRemovalHidden, useUndoableRemoval } from "@/lib/use-undo-removal";
import type { MenuAction } from "@/lib/native-menus";
import { useWishSendSheet } from "@/components/send-sheet";
import { BookmarkIcon, ClockIcon, LockIcon, MoreIcon, SearchIcon } from "@/components/icons";
import { refreshOutcome, type RefreshOutcome } from "@/lib/refresh-band";
import { savedListRoute } from "@/lib/saved-posts";
import { savedCollectionRoute, savedHubRoute } from "@/lib/saved-hub";
import { ActionContextMenu, ActionMenu } from "@/components/action-menu";
import { AddToCollectionSheet } from "@/components/add-to-collection-sheet";
import { CollectionNameSheet } from "@/components/collection-name-sheet";
import { CollectionSettingsSheet } from "@/components/collection-settings-sheet";
import { EMPTY_ICON_SIZE, EMPTY_ICON_STROKE, EmptyState } from "@/components/empty-state";
import { WishGhostCard } from "@/components/wish-ghost-card";
import { LoadFailure } from "@/components/load-failure";
import { Pinned, type PinnedTitleState } from "@/components/pinned-title";
import { AppRefreshControl, LoadingIndicator } from "@/components/refresh-control";
import { ErrorMessage } from "@/components/error-message";
import { MerchantLinkButton } from "@/components/merchant-link-button";
import { PieceCaption } from "@/components/piece-caption";
import { PieceRow } from "@/components/piece-grid";
import { PieceTile } from "@/components/piece-tile";
import { FirstWave } from "@/components/rise";
import { HEADER_ICON_SIZE, HeaderButton, PushedHeader, barIconEdge, type ScrolledUnder } from "@/components/screen-header";
import { SectionTitle } from "@/components/section-title";
import { isAffiliateLink } from "@/lib/affiliate-link";
import { searchCountryFrom } from "@/lib/foreign-shop";
import { usePreferences } from "@/lib/preferences-context";
import { appendPage, loadAllPages, WISHLIST_LOAD_MAX, wishlistScope, wishlistTotalText, wishlistView, type WishlistPageOf, type WishlistSort } from "@/lib/wishlist-view";
import { cachedWishlist, forgetWishlist, keepWishlist } from "@/lib/wishlist-cache";
import { keepSameEntries, keepSamePage } from "@/lib/same-list";
import { isWishDetail, knownWishes, wishPreviewOf } from "@/lib/known-content";
import { WishlistSearchEmpty, WishlistTools, useWishlistSearch } from "@/components/wishlist-tools";
import { WishAlertBell, WishAlertSheet } from "@/components/wish-alert-sheet";
import { WishAlertNewsBanner } from "@/components/wish-alert-news-banner";
import { bannerItems, trackNewsOpened, trackNewsShown, unseenItems } from "@/lib/wish-alert-news";
import type { WishAlertNewsState } from "@/lib/use-wish-alert-news";
import { useStableHandlers } from "@/lib/use-stable-handlers";
import { useScrollTargetRef, type ScrollTopTarget } from "@/lib/use-tab-scroll-to-top";
import { themedStyles } from "@/theme/themed-styles";
import { TextSheet } from "@/components/text-sheet";
import { ZoomLink } from "@/components/zoom-transition";
import { WishlistCollectionsRow } from "@/components/wishlist-collections-row";
import { PROFILE_GRID_MAX_WIDTH } from "@/lib/cell-width";
import { pieceCaptionLayout, type PieceCaptionText } from "@/lib/piece-caption";
import { pieceCellWidth, pieceRows } from "@/lib/piece-grid";

function displayPrice(item: Piece): string | null {
  if (item.priceFrom === null) return null;
  return formatPrice(item.priceFrom, item.currency, getActiveLocale());
}

/** La légende d'une case : le dernier prix vu (`drop`) et « Baisse de prix » quand il a baissé. */
function captionOf(item: WishlistItem, drop: string | null): PieceCaptionText {
  return {
    name: item.name,
    price: drop ?? displayPrice(item),
    ...(drop ? { state: t.wishAlerts.priceDrop } : null),
    action: false,
  };
}

/** Ce que VoiceOver lit pour une envie : son nom, son prix (avec la devise), puis la baisse de prix en mots
 * (analyse VoiceOver du 16 décembre 2026 : le prix affiché n'était pas lu, la baisse se lisait « point médian »). */
function cellLabel(item: Piece, drop: string | null): string {
  return [item.name, displayPrice(item), drop ? t.wishAlerts.priceDropAtSpoken(drop) : null].filter(Boolean).join(", ");
}

/** Les gestes d'une case (lib/use-stable-handlers.ts : leur identité ne change jamais). */
type WishGestures = {
  open: (item: WishlistItem) => void;
  collect: (item: WishlistItem) => void;
  alert: (item: WishlistItem) => void;
  send: (item: WishlistItem) => void;
  uncollect: (item: WishlistItem, collectionId: string) => void;
  remove: (item: WishlistItem) => void;
};

/** Les actions d'une envie de la grille (appui long, VoiceOver) : les mêmes que sur sa fiche. */
function wishActions(
  item: WishlistItem,
  { collectable, collectionId, bell, alertState }: Pick<WishCellCommon, "collectable" | "collectionId"> & { bell: boolean; alertState: WishAlertState | null },
  gestures: WishGestures
): MenuAction[] {
  return [
    { key: "open", label: t.wishlist.openWish, onPress: () => gestures.open(item) },
    ...(collectable ? [{ key: "collection", label: t.collections.addToCollection, onPress: () => gestures.collect(item) }] : []),
    ...(bell ? [{ key: "alert", label: bellButtonText(alertState), onPress: () => gestures.alert(item) }] : []),
    {
      key: "send",
      label: t.sendSheet.title,
      systemImage: "paperplane",
      onPress: () => gestures.send(item),
    },
    // Croquis 41 : dans une collection, l'en retirer seulement (l'envie reste dans vos Envies), avec « Annuler ».
    ...(collectionId !== null
      ? [{ key: "uncollect", label: t.collections.removeFromCollection, systemImage: "minus.circle" as const, onPress: () => gestures.uncollect(item, collectionId) }]
      : []),
    { key: "remove", label: t.wishlistItem.remove, systemImage: "trash", destructive: true, onPress: () => gestures.remove(item) },
  ];
}

/** Ce que la liste garde prêt autour de l'écran, en rangées de deux cases. Écrit ici pour ne pas être resserré sans mesure.
 * Essais du 31 décembre 2026 (200 envies, version web) : une fois les cases mémorisées, une fenêtre plus petite ne rend pas le
 * défilement plus rapide, et elle montre du blanc : à 5 et à 7, dès un grand coup de doigt ; à 11 et à 15 (ou avec un premier
 * groupe de 6 rangées), deux à trois fois plus longtemps qu'à 21 quand on remonte d'un coup de très bas. D'où dix écrans prêts
 * de chaque côté et 10 rangées à la fois, comme avant. */
const GRID_WINDOW = { initialNumToRender: 10, maxToRenderPerBatch: 10, windowSize: 21 } as const;

// Les Envies (Lot F) : privées, elles n'apparaissent que sur son propre profil. Le même panneau sert l'onglet Envies du
// Profil, Pièces d'Enregistrements (croquis 40 et 57, validés par le fondateur le 16 décembre 2026) et une collection
// ouverte (`place`). Recherche, tri et total portent sur toutes les envies lues (lib/wishlist-view.ts).
// Version 6 : deux colonnes et la case commune (components/piece-caption.tsx) : le nom, le prix (« Baisse de prix »
// après lui, jamais d'ancien prix barré : lib/wish-alert-news.ts), la cloche au coin de la photo, la boutique. La loupe et « Qui voit vos Envies » (cadenas) sont dans la barre
// d'Enregistrements (`controls`), ou au bout du titre « Enregistrements › » sur le Profil : jamais seuls sur une ligne.
// Une collection ouverte a sa propre barre : son nom et « ⌄ » (passer à une autre, en créer une) et « ••• » ; sa loupe est
// avant le tri, pour que le nom se lise en entier.
// Appui long sur une envie : ses actions (R4) ; VoiceOver a les mêmes. Croquis 41 : « Annuler » plutôt que confirmer.
// - `header` : l'en-tête du profil, en tête de la liste ; `bottomSpace` : la place de la barre flottante ;
// - `scrollRef` : la liste, pour que l'onglet Profil la remonte ; `onSearchChange` : la recherche ouverte en haut de
//   l'écran (règle « Instagram » validée par le fondateur le 15 décembre 2026) : l'écran range alors sa barre.
/** Où est posé le panneau : « profile », l'onglet Envies du Profil ; « pieces », Pièces d'Enregistrements (les mêmes
 * envies) ; « collection », une collection ouverte, son nom dans la barre. */
export type WishlistPlace = "profile" | "pieces" | "collection";

/** Ce que la barre d'Enregistrements déclenche dans le panneau : sa loupe et son cadenas. */
export interface WishlistControls {
  openSearch: () => void;
  openPrivacy: () => void;
}

/** Ce que l'écran qui pose le panneau lit du défilement de la grille (le filet sous sa barre, R32). */
type WishlistScrollProps = { onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => void; scrollEventThrottle: number };

export interface WishlistPanelProps {
  news: WishAlertNewsState;
  header?: ReactNode;
  bottomSpace?: number;
  scrollRef?: { current: ScrollTopTarget | null };
  onSearchChange?: (open: boolean) => void;
  place?: WishlistPlace;
  scrollProps?: WishlistScrollProps;
  /** Le Profil : sa barre du haut, qui reste en place quand on tire la liste (components/pinned-title.tsx). */
  pinned?: PinnedTitleState;
  /** La liste passe sous la barre (une collection ouverte : la barre est ici). */
  scrolled?: ScrolledUnder;
  /** Une collection ouverte : celle-ci (inconnue : la première). */
  initialCollectionId?: string | null;
  /** Une collection ouverte : « ‹ », et le retour quand elle est supprimée. */
  onBack?: () => void;
  /** Enregistrements : « Tout voir » passe à l'onglet Collections sur place (sinon, son adresse). */
  onSeeAllCollections?: () => void;
  /** Enregistrements : la loupe et le cadenas de sa barre. */
  controls?: RefObject<WishlistControls | null>;
  /** Des envies à chercher : la loupe de la barre a un sens. */
  onSearchable?: (searchable: boolean) => void;
}

export function WishlistPanel({
  news,
  header: profileHeader,
  bottomSpace,
  scrollRef,
  onSearchChange,
  place = "profile",
  scrollProps,
  pinned,
  scrolled,
  initialCollectionId = null,
  onBack,
  onSeeAllCollections,
  controls,
  onSearchable,
}: WishlistPanelProps) {
  const attachTabScroll = useScrollTargetRef(scrollRef);
  const router = useRouter();
  // La largeur d'une case (deux colonnes, 640 pt au plus), calculée, jamais mesurée : le menu d'appui long d'iOS la veut
  // dès le premier rendu (point 41, lib/piece-grid.ts).
  const { width: windowWidth, fontScale } = useWindowDimensions();
  const cellWidth = pieceCellWidth(windowWidth, PROFILE_GRID_MAX_WIDTH);
  const { showToast } = useToast();
  // Étagères des amis : la phrase « Qui voit vos Envies » suit le réglage.
  const { profile, session } = useAuth();
  const userId = session?.user.id ?? null;
  // Une collection ouverte (jamais toutes les envies : c'est Pièces) ; ailleurs, toutes les envies.
  const inOneCollection = place === "collection";
  // Envies lues (toutes, ou la collection ouverte), dans l'ordre récent, et le curseur de
  // la page suivante (null : toutes sont lues). null : pas encore lues.
  // Build 11 (point 8) : déjà lues pendant cette session de l'app (lib/wishlist-cache.ts) : affichées tout de suite.
  // Une collection ouverte affiche tout de suite ce qui en est gardé (croquis 57).
  const [list, setList] = useState<WishlistPageOf<WishlistItem> | null>(() =>
    inOneCollection ? (initialCollectionId ? cachedWishlist<WishlistItem>(userId, initialCollectionId) : null) : cachedWishlist<WishlistItem>(userId, null)
  );
  const [error, setError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadingAll, setLoadingAll] = useState(false);
  // Numéro de la lecture en cours : une plus récente (autre collection, retour sur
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
  const [selectedId, setSelectedId] = useState<string | null>(inOneCollection ? initialCollectionId : null);
  const [creating, setCreating] = useState(false);
  const [managing, setManaging] = useState<CollectionSummary | null>(null);
  // Retours du build 2 : la feuille « Qui voit vos Envies » (cadenas). La collection choisie (« … ») ouvre son menu.
  const [privacyOpen, setPrivacyOpen] = useState(false);
  // Appui long sur une envie : « Ajouter à une collection » ouvre la feuille de l'envie touchée.
  const [collectionTarget, setCollectionTarget] = useState<string | null>(null);
  // Croquis 39 « Un seul Envoyer » (validé par le fondateur le 16 décembre 2026) : « Envoyer » d'une envie de la grille
  // ouvre la feuille commune, la même que sur sa fiche (components/send-sheet.tsx).
  const send = useWishSendSheet();
  // Croquis 41 « Annuler plutôt que confirmer » : retirer avec « Annuler » (lib/use-undo-removal.ts), et ce qui est caché.
  const removeWithUndo = useUndoableRemoval();
  const removalHidden = useRemovalHidden();
  const [collectionsFailed, setCollectionsFailed] = useState(false);
  const selected = useMemo(() => selectedCollection(collections, selectedId) ?? (inOneCollection ? (collections?.[0] ?? null) : null), [collections, selectedId, inOneCollection]);
  // Identifiant seul (jamais l'objet, recréé à chaque relecture des collections) : pas de rechargement en boucle.
  const selectedKey = selected?.id ?? null;
  // Croquis 41 : la collection affichée au moment où un retrait de collection part (4 s plus tard).
  const selectedKeyRef = useRef(selectedKey);
  useEffect(() => {
    selectedKeyRef.current = selectedKey;
  }, [selectedKey]);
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
  // Build 11 (point 8) : chaque lecture complète est gardée (lib/wishlist-cache.ts) ; une relecture
  // en échec laisse en place les envies affichées (le message d'erreur s'ajoute au-dessus).
  // Vrai : tout a été lu (faux : en échec, ou abandonnée pour une autre lecture).
  const load = useCallback(async (): Promise<boolean> => {
    // Aucune collection encore connue (ou aucune) : rien à lire (jamais toutes les envies).
    if (inOneCollection && selectedKey === null) return true;
    const run = ++loadRun.current;
    const active = () => run === loadRun.current;
    setLoadingAll(true);
    // Lot 7 (fluidité, audit du 18 décembre 2026) : le `finally` passe par lib/attempt (withFinally), que le compilateur
    // React accepte ; mêmes moments (fin de lecture, réussie, en échec ou abandonnée).
    return withFinally(
      async () => {
        try {
          const all = await loadAllPages(fetchPage, {
            max: WISHLIST_LOAD_MAX,
            active,
            onFirstPage: (page) => setList((current) => current ?? page),
          });
          if (!all) return false;
          keepWishlist(userId, selectedKey, all);
          // Fluidité (30 décembre 2026) : relues à chaque retour ; sans rien de nouveau, la grille ne se redessine pas.
          setList((current) => keepSamePage(current, all));
          setError(null);
          return true;
        } catch (e) {
          if (!active()) return false;
          setList((current) => current ?? { items: [], nextCursor: null });
          setError(e instanceof ApiError ? e.message : t.wishlist.loadError);
          return false;
        }
      },
      () => {
        if (active()) setLoadingAll(false);
      },
    );
  }, [fetchPage, userId, selectedKey, inOneCollection]);

  // Écran quitté (un autre onglet) : la lecture des pages suivantes s'arrête.
  useEffect(
    () => () => {
      loadRun.current += 1;
    },
    []
  );

  // Les collections : relues à chaque retour sur l'écran (une envie a pu être rangée depuis sa fiche), pour la rangée
  // « Mes collections » et pour la collection ouverte. En échec : pas de rangée, les envies restent affichées.
  const loadCollections = useCallback((): Promise<boolean> => {
    if (!collectionsAvailable.enabled) {
      setCollections(null);
      return Promise.resolve(true);
    }
    return fetchCollections()
      .then((loaded) => {
        setCollections(loaded);
        setCollectionsFailed(false);
        return true;
      })
      // En échec : les collections déjà là restent (une relecture ratée ne vide rien) ; aucune encore : « Réessayer ».
      .catch(() => {
        setCollectionsFailed(true);
        return false;
      });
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
  // réglée depuis la fiche). Sans les alertes sur le serveur : aucune cloche.
  // En échec : celles déjà là restent (une relecture ratée ne vide rien).
  const loadAlerts = useCallback(() => {
    fetchWishAlertsStatus()
      .then((status) => (status.available ? fetchWishAlertStates() : new Map<string, WishAlertState>()))
      // Sans rien de nouveau, les cloches gardent leurs objets : aucune case ne se redessine.
      .then((read) => setAlertStates((current) => keepSameEntries(current, read)))
      .catch((e) => {
        if (isAlertsUnavailable(e)) setAlertStates(new Map());
      });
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
  // Affichées (la grille est là) : vues, sur l'appareil, pour ce compte. Une collection ouverte ne montre pas
  // le bandeau : rien n'y devient « vu ».
  useEffect(() => {
    if (inOneCollection) return;
    if (!gridShown) return;
    const fresh = unseenItems(newsItems, newsSeen).map((item) => item.id);
    if (fresh.length === 0) return;
    setNewsShown((current) => new Set([...current, ...fresh]));
    markNewsSeen(fresh);
    trackNewsShown(fresh.length);
  }, [gridShown, newsItems, newsSeen, markNewsSeen, inOneCollection]);

  async function handleRefresh(): Promise<RefreshOutcome> {
    loadAlerts();
    news.refresh();
    const [collectionsRead, read] = await Promise.all([loadCollections(), load()]);
    return refreshOutcome(collectionsRead && read);
  }

  // Au-delà de 500 envies, ou après une page en échec : la suite au défilement.
  async function handleLoadMore() {
    const cursor = list?.nextCursor;
    if (!cursor || loadingMore || loadingAll) return;
    const run = loadRun.current;
    setLoadingMore(true);
    try {
      const page = await fetchPage(cursor);
      // Lecture abandonnée (une autre collection, une relecture) : la page est laissée de côté.
      if (run === loadRun.current) setList((current) => (current ? { items: appendPage(current.items, page.items), nextCursor: page.nextCursor } : current));
    } catch {
      // silencieux : re-scroller vers le bas redéclenche onEndReached
    }
    // Lot 7 (fluidité, audit du 18 décembre 2026) : plus de `finally` (voir load) ; libéré aux mêmes moments.
    setLoadingMore(false);
  }

  const loading = list === null;
  // Croquis 41 « Annuler plutôt que confirmer » : une envie retirée avec « Annuler » (ici, ou sur sa fiche juste avant
  // le retour) est cachée tant que le message est là, puis pour de bon ; retirée de la collection affichée, de même.
  // « Annuler » la remet à sa place (elle n'a jamais quitté la liste lue).
  const shownItems = (list?.items ?? []).filter(
    (item) => !removalHidden("wish", item.id) && !(selectedKey !== null && removalHidden("collectionWish", collectionWishKey(selectedKey, item.id)))
  );
  const hasItems = shownItems.length > 0;
  const inCollection = selectedKey !== null;
  // Ce qui est affiché : la recherche, puis le tri.
  const view = wishlistView(shownItems, { query, sort, country: searchCountryFrom(acceptLanguage()) });
  const complete = list?.nextCursor === null;
  // Pages suivantes en cours de lecture : le total attend d'avoir tout.
  const readingNext = loadingAll && !complete;
  const totalLine =
    !hasItems || view.visible.length === 0
      ? null
      : readingNext
        ? { text: t.wishlist.totalLoading, label: t.wishlist.totalLoading }
        : {
            // À l'écran, la même ligne que dans Pièces (le nom de la collection est dans la barre) ; VoiceOver lit la phrase entière.
            text: wishlistTotalText(view.total, wishlistScope(query, false), getActiveLocale()).text,
            label: wishlistTotalText(view.total, wishlistScope(query, inCollection), getActiveLocale()).label,
          };
  const partialNote = list && hasItems && !complete && !readingNext ? t.wishlist.partialNote(list.items.length) : null;
  // Parcours 3 : les Envies dont le dernier prix vu passe sous le seuil, même interrupteur « Alertes prix et stock »
  // coupé (lib/wish-alerts.ts).
  const country = searchCountryFrom(acceptLanguage());
  const drops = priceDropPrices(view.visible, alertStates, alerts, country, getActiveLocale());
  useEffect(() => {
    trackPriceDropsShown(drops.size);
  }, [drops.size]);

  function choose(collectionId: string | null) {
    // La collection affichée : rien ne change.
    if (collectionId === selectedKey) return;
    loadRun.current += 1;
    setSelectedId(collectionId);
    // Build 11 (point 8) : une collection déjà vue s'affiche tout de suite, relue sans bruit. Aucune : jamais toutes les
    // envies.
    setList(inOneCollection && collectionId === null ? null : cachedWishlist<WishlistItem>(userId, collectionId));
    setError(null);
  }

  function changeSort(next: WishlistSort) {
    chooseWishlistSort(next, { inCollection });
  }

  /** Les actions de la collection ouverte (« ••• ») : ses publications rangées (vous seul les voyez ; seulement quand le
   * serveur les connaît) et « Gérer ». */
  function collectionActions(collection: CollectionSummary): MenuAction[] {
    return [
      ...(collectionsAvailable.savedPosts
        ? [{ key: "posts", label: t.collections.ownOptionsPosts, systemImage: "bookmark" as const, onPress: () => router.push(savedListRoute(collection.id)) }]
        : []),
      { key: "manage", label: t.collections.manage, systemImage: "pencil", onPress: () => setManaging(collection) },
    ];
  }

  /** Retirer une envie depuis la grille : son détail dit d'abord si une publication partira avec elle. Oui (définitif) :
   * l'alerte au centre, rien n'est retiré avant le bouton rouge (R3). Non (croquis 41) : retirée tout de suite,
   * « Retirée de vos Envies · Annuler » pendant 4 s ; le serveur ne l'efface qu'à la fin du message. */
  async function askRemove(item: WishlistItem) {
    let withPost: boolean;
    try {
      withPost = (await fetchWishlistItem(item.id)).sharedPost !== null;
    } catch {
      showToast(t.wishlistItem.removeError);
      return;
    }
    if (!withPost) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      removeWithUndo({
        kind: "wish",
        id: item.id,
        send: () => deleteWishlistItem(item.id),
        message: t.wishlistItem.removed,
        failedMessage: (e) => (e instanceof ApiError ? e.message : t.wishlistItem.removeError),
      });
      return;
    }
    confirmDestructive({
      title: t.wishlistItem.removeConfirm,
      message: t.wishlistItem.removeConfirmWithPost,
      confirmLabel: t.wishlistItem.confirm,
      onConfirm: () => void removeWish(item.id),
    });
  }

  /** Croquis 41 : « Retirer de cette collection » (l'envie reste dans vos Envies) : tout de suite, avec « Annuler » 4 s.
   * À la fin du message, ses collections sont relues puis renvoyées sans celle-ci (aucune autre ne bouge). */
  function removeFromCollection(item: WishlistItem, collection: CollectionSummary) {
    removeWithUndo({
      kind: "collectionWish",
      id: collectionWishKey(collection.id, item.id),
      send: async () => {
        const current = await fetchWishCollections(item.id);
        if (current.includes(collection.id)) await setWishCollections(item.id, current.filter((id) => id !== collection.id));
      },
      onSent: () => {
        // Ôtée de la liste lue de cette collection (affichée ou gardée en mémoire) : rien ne revient au retour sur elle.
        const drop = <T extends { items: WishlistItem[] }>(page: T): T => ({ ...page, items: page.items.filter((other) => other.id !== item.id) });
        const cached = cachedWishlist<WishlistItem>(userId, collection.id);
        if (cached) keepWishlist(userId, collection.id, drop(cached));
        if (selectedKeyRef.current === collection.id) setList((current) => (current ? drop(current) : current));
      },
      message: t.collections.removedFromCollection(collection.name),
      failedMessage: (e) => (e instanceof ApiError ? e.message : t.collections.removeFromCollectionError),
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

  /** Fluidité (30 décembre 2026) : la fiche s'ouvre avec ce que la grille montre déjà (lib/known-content.ts). */
  function openWish(item: WishlistItem) {
    if (!isWishDetail(knownWishes.get(userId, item.id))) knownWishes.keep(userId, item.id, wishPreviewOf(item));
    router.push({ pathname: "/envie", params: { id: item.id } });
  }

  /** Les gestes des cases, toujours les mêmes d'un affichage à l'autre : une case mémorisée n'est pas redessinée pour eux. */
  const gestures = useStableHandlers<WishGestures>({
    open: openWish,
    collect: (item) => setCollectionTarget(item.id),
    alert: (item) => setAlertTarget(item),
    send: (item) => send.open({ id: item.id, title: item.name, merchantName: item.merchantName, merchantUrl: item.merchantUrl, affiliateUrl: item.affiliateUrl }),
    uncollect: (item, collectionId) => {
      const collection = collections?.find((each) => each.id === collectionId);
      if (collection) removeFromCollection(item, collection);
    },
    remove: (item) => void askRemove(item),
  });

  // La recherche ouverte : tout ce qui est au-dessus du champ s'efface, il monte en haut de l'écran, la grille filtrée
  // dessous ; « Annuler » efface les mots et rend la page (wishlist-tools.tsx).
  const search = useWishlistSearch({ available: hasItems, query, setQuery, list: grid, onSearchChange });
  const openSearch = () => {
    if (hasItems) search.setSearchOpened(true);
  };
  // La loupe et le cadenas de la barre d'Enregistrements.
  useImperativeHandle(controls, () => ({ openSearch, openPrivacy: () => setPrivacyOpen(true) }));
  const searchable = loading || hasItems;
  useEffect(() => {
    onSearchable?.(searchable);
  }, [searchable, onSearchable]);

  // Croquis 57 : la rangée « Mes collections » (Profil et Pièces), dès que les collections sont lues ; rien tant qu'elles
  // ne le sont pas (ou en échec), ni sur des Envies vides sans aucune collection.
  const collectionsRow =
    !inOneCollection && collectionsAvailable.enabled && collections !== null && !loading && (hasItems || collections.length > 0) ? collections : null;
  const bannerShown = !inOneCollection && newsBanner.length > 0;
  const newsPhoto = (item: { wishlistItemId: string }) => list?.items.find((wish) => wish.id === item.wishlistItemId) ?? null;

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
          {collectionsRow ? (
            <WishlistCollectionsRow
              userId={userId}
              collections={collectionsRow}
              onCreate={() => setCreating(true)}
              onOpen={(collection) => router.push(savedCollectionRoute(collection.id))}
              onSeeAll={() => (onSeeAllCollections ? onSeeAllCollections() : router.push(savedHubRoute("collections")))}
              first
            />
          ) : null}
          {/* Les nouveautés de toutes les Envies : au-dessus de toutes les envies, pas d'une collection. */}
          {bannerShown ? (
            <WishAlertNewsBanner
              items={newsBanner}
              photoOf={newsPhoto}
              first={!collectionsRow}
              onOpen={(item) => {
                trackNewsOpened(item);
                // Ouverte sans « from » : le clic vers la boutique reste compté « wishlist »,
                // jamais « price_alert » (la confidentialité promet que les statistiques ne
                // comptent, pour les nouveautés, que leur nombre et la sorte ouverte).
                router.push({ pathname: "/envie", params: { id: item.wishlistItemId } });
              }}
              onHide={() => setNewsShown(new Set())}
            />
          ) : null}
          {/* Croquis 40 « Un seul endroit pour ce qu'on garde » : l'entrée d'Enregistrements, titre des envies du Profil,
              avec le cadenas et la loupe (dans Enregistrements, ils sont dans la barre du haut). */}
          {place === "profile" ? (
            <SectionTitle
              title={t.savedHub.title}
              open={{ onPress: () => router.push(savedHubRoute()), accessibilityHint: t.savedHub.entryHint, testID: "entree-enregistrements" }}
              first={!collectionsRow && !bannerShown}
              style={styles.hubTitle}
              right={
                <>
                  <HeaderButton label={t.wishlist.privacyTitle} icon={<LockIcon tint={color.encre} />} onPress={() => setPrivacyOpen(true)} testID="qui-voit-vos-envies" />
                  {hasItems ? <HeaderButton label={t.wishlist.searchLabel} icon={<SearchIcon tint={color.encre} />} onPress={openSearch} testID="ouvrir-recherche-envies" /> : null}
                </>
              }
            />
          ) : null}
          {/* Une relecture en échec, envies déjà affichées : la phrase au-dessus d'elles (rien lu du tout : l'écran
              d'échec, plus bas, avec « Réessayer »). */}
          {error && hasItems ? <ErrorMessage style={styles.errorLine}>{error}</ErrorMessage> : null}
        </>
      )}
      {/* Recherche, tri et total : seulement quand il y a des envies à chercher. */}
      {hasItems ? (
        <WishlistTools query={query} onQueryChange={setQuery} sort={sort} onSortChange={changeSort} total={totalLine} note={partialNote} first={place === "profile" || (!collectionsRow && !bannerShown)} searchOpened={search.searchOpened} setSearchOpened={search.setSearchOpened} searchHere={inOneCollection ? t.wishlist.searchInCollection : undefined} />
      ) : null}
    </>
  );

  return (
    <>
      {inOneCollection && !search.searching ? (
        <PushedHeader
          onBack={onBack ?? (() => router.back())}
          title={selected?.name ?? t.savedHub.collections}
          titleMenu={
            selected
              ? {
                  label: t.collections.chipsLabel,
                  detail: collectionNote(selected),
                  actions: [
                    ...(collections ?? []).map((collection) => ({ key: collection.id, label: collection.name, checked: collection.id === selected.id, onPress: () => choose(collection.id) })),
                    { key: "new", label: t.collections.newCollection, systemImage: "plus" as const, onPress: () => setCreating(true) },
                  ],
                  testID: "choisir-collection",
                }
              : undefined
          }
          right={
            selected ? (
              // Seul à droite : le nom de la collection garde la place d'être lu en entier. Son menu : qui la voit (en tête),
              // ses publications rangées, « Gérer ».
              <View style={barIconEdge("more")}>
                <ActionMenu label={t.collections.ownOptionsLabel(selected.name)} title={collectionState(selected)} actions={collectionActions(selected)} testID="options-collection">
                  <MoreIcon size={HEADER_ICON_SIZE} tint={color.encre} />
                </ActionMenu>
              </View>
            ) : undefined
          }
          scrolled={scrolled}
        />
      ) : null}
      {/* « Qui voit vos Envies » : la phrase de confidentialité, mot pour mot, derrière le cadenas ;
          celle des amis quand « Montrer mes Envies à mes amis » est allumé (migration 0058). */}
      <TextSheet visible={privacyOpen} onClose={() => setPrivacyOpen(false)} title={t.wishlist.privacyTitle} sections={[{ text: wishlistPrivacyNote(profile, collectionsAvailable.enabled) }]} testID="feuille-qui-voit" />
      {send.sheet}
      {collectionsAvailable.enabled ? (
        <AddToCollectionSheet
          wishId={collectionTarget ?? ""}
          visible={collectionTarget !== null}
          onClose={() => {
            setCollectionTarget(null);
            // Une collection a pu changer (ajout, retrait de celle qu'on regarde) : la liste et les collections sont relues.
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
          // Créée depuis la rangée « Mes collections », elle y prend sa couverture (la rangée défile jusqu'à elle) ; depuis
          // une collection ouverte, elle s'ouvre à sa place.
          if (inOneCollection) choose(collection.id);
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
          // Supprimée : on revient d'où l'on venait (la liste des collections, ou le Profil).
          onBack?.();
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
      {/* Une seule liste, chargement compris : le haut (la recherche) n'est jamais recréé. */}
      <FirstWave>
      <Pinned.FlatList
          ref={attachScroll}
          data={loading ? [] : pieceRows(view.visible)}
          keyExtractor={(row) => row.map((item) => item.id).join("-")}
          contentContainerStyle={[styles.gridContent, inOneCollection && !search.searching ? styles.underBar : null, !hasItems ? styles.emptyContent : null, bottomSpace !== undefined ? { paddingBottom: bottomSpace } : null]}
          scrollIndicatorInsets={bottomSpace !== undefined ? { bottom: bottomSpace } : undefined}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          refreshControl={<AppRefreshControl pinned={pinned} onRefresh={handleRefresh} />}
          // Enregistrements : le filet sous sa barre quand la grille passe dessous (R32).
          {...(pinned?.scrollProps ?? scrollProps)}
          renderItem={({ item: [left, right] }) => (
            <WishRow
              left={left!}
              right={right}
              leftAlert={alertStates.get(left!.id) ?? null}
              rightAlert={right ? (alertStates.get(right.id) ?? null) : null}
              leftDrop={drops.get(left!.id) ?? null}
              rightDrop={right ? (drops.get(right.id) ?? null) : null}
              alertsAvailable={alerts.available}
              collectable={collectionsAvailable.enabled}
              collectionId={selectedKey}
              width={cellWidth}
              fontScale={fontScale}
              gestures={gestures}
            />
          )}
          ListHeaderComponent={header}
          ListEmptyComponent={
            // Les collections n'ont pas pu être lues (« Réessayer »), ou il n'y en a aucune (croquis 26 : un titre, une
            // phrase, UNE action).
            inOneCollection && collections === null && collectionsFailed ? (
              <View style={styles.empty}>
                <LoadFailure message={t.collections.loadError} onRetry={loadCollections} />
              </View>
            ) : inOneCollection && collections !== null && collections.length === 0 ? (
              <View style={styles.empty}>
                <EmptyState
                  icon={<BookmarkIcon size={EMPTY_ICON_SIZE} tint={color.acier} strokeWidth={EMPTY_ICON_STROKE} />}
                  title={t.savedHub.collectionsEmptyTitle}
                  message={t.savedHub.collectionsEmpty}
                  action={{ label: t.collections.newCollection, onPress: () => setCreating(true) }}
                  testID="collections-vide"
                />
              </View>
            ) : loading ? (
              // Un seul indicateur de chargement, celui de Spotter (point 9, décision du fondateur du 16 décembre 2026).
              <LoadingIndicator style={styles.firstLoader} />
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
              // Croquis 51 « Envies vides : donner envie de garder » (validé par le fondateur le 16 décembre 2026) :
              // l'écran vide commun (croquis 26), son illustration est l'envie fantôme ; le
              // titre dit ce qu'on y gagne, la phrase comment ; UNE action, « Spotter une pièce » (l'onglet Spotter).
              <View style={styles.empty}>
                <EmptyState
                  icon={<WishGhostCard />}
                  title={t.wishlist.emptyTitle}
                  message={t.wishlist.empty}
                  action={{ label: t.wishlist.emptyCta, onPress: () => router.push("/") }}
                  testID="envies-vides"
                />
              </View>
            )
          }
          onEndReached={handleLoadMore}
          onEndReachedThreshold={0.4}
          {...GRID_WINDOW}
          ListFooterComponent={loadingMore || readingNext ? <LoadingIndicator style={styles.footerLoader} /> : null}
          showsVerticalScrollIndicator={false}
          showsHorizontalScrollIndicator={false}
      />
      </FirstWave>
    </>
  );
}

/** Ce que toutes les cases reçoivent de l'écran. */
interface WishCellCommon {
  /** Les alertes prix et stock sont là : les cloches se voient (lib/wish-alerts.ts, bellVisible). */
  alertsAvailable: boolean;
  /** Les collections sont là : « Ajouter à une collection ». */
  collectable: boolean;
  /** La collection ouverte ; null : toutes les envies. */
  collectionId: string | null;
  width: number;
  fontScale: number;
  gestures: WishGestures;
}

/** Une rangée de la grille.
 * Vitesse (31 décembre 2026) : mémorisée, elle ne reçoit que des valeurs comparables d'un affichage à l'autre. Avant, ses cases
 * étaient écrites dans la liste et se redessinaient toutes ensemble, à chaque changement de l'écran (cloches, nouveautés
 * relues) et, sur le site, à chaque groupe de rangées ajouté en défilant. Elle ne se redessine plus que si une de ses deux
 * envies, sa cloche (`…Alert`), sa baisse de prix (`…Drop`, le prix déjà écrit), la collection ouverte, la largeur ou la
 * taille du texte changent (langue et jour / nuit : tout l'écran est recréé, lib/preferences-context.tsx). */
const WishRow = memo(function WishRow({
  left,
  right,
  leftAlert,
  rightAlert,
  leftDrop,
  rightDrop,
  ...common
}: WishCellCommon & {
  left: WishlistItem;
  right: WishlistItem | undefined;
  leftAlert: WishAlertState | null;
  rightAlert: WishAlertState | null;
  leftDrop: string | null;
  rightDrop: string | null;
}) {
  return (
    <PieceRow
      width={common.width}
      left={<WishCell item={left} alertState={leftAlert} drop={leftDrop} neighbour={right} neighbourDrop={rightDrop} {...common} />}
      right={right ? <WishCell item={right} alertState={rightAlert} drop={rightDrop} neighbour={left} neighbourDrop={leftDrop} {...common} /> : undefined}
    />
  );
});

/** Une case de la grille, mémorisée elle aussi ; `neighbour` : l'autre case de la rangée (les prix voisins à la même hauteur). */
const WishCell = memo(function WishCell({
  item,
  alertState,
  drop,
  neighbour,
  neighbourDrop,
  alertsAvailable,
  collectable,
  collectionId,
  width,
  fontScale,
  gestures,
}: WishCellCommon & {
  item: WishlistItem;
  alertState: WishAlertState | null;
  drop: string | null;
  neighbour: WishlistItem | undefined;
  neighbourDrop: string | null;
}) {
  const bell = bellVisible({ available: alertsAvailable }, alertState);
  const text = captionOf(item, drop);
  const layout = pieceCaptionLayout(text, neighbour ? captionOf(neighbour, neighbourDrop) : null, width, fontScale);
  return (
    <>
      {/* Appui long : les actions de l'envie ; la largeur calculée de la case est donnée au menu d'iOS (point 41). */}
      <ActionContextMenu actions={wishActions(item, { collectable, collectionId, bell, alertState }, gestures)} width={width}>
        {(menu) => (
          // Croquis 33 « Transitions comme Instagram » (validé le 16 décembre 2026) : la case devait grandir jusqu'à la
          // grande photo de l'envie. Effet COUPÉ (components/zoom-transition.tsx) : le glissement habituel.
          <ZoomLink href={{ pathname: "/envie", params: { id: item.id } }}>
            <Pressable {...listRowPress} onPress={() => gestures.open(item)} {...menu} style={withPressed()} accessibilityRole="button" accessibilityLabel={cellLabel(item, drop)}>
              {item.imageUrl ? (
                <PieceTile variant="grid" size="card" hdUri={item.imageHdUrl} fallbackUri={item.imageUrl} edgeColor={item.edgeColor} recyclingKey={item.id} />
              ) : (
                <View style={styles.noPhoto}>
                  <ClockIcon size={24} tint={color.acier} />
                </View>
              )}
              <PieceCaption text={text} layout={layout} />
            </Pressable>
          </ZoomLink>
        )}
      </ActionContextMenu>
      {/* Lot 2 : la cloche, au coin de la photo (version 8) : à côté du bouton de la case, jamais dedans. */}
      {bell ? <WishAlertBell title={item.name} state={alertState} onPress={() => gestures.alert(item)} /> : null}
      {item.merchantUrl ? (
        <MerchantLinkButton
          url={item.affiliateUrl ?? item.merchantUrl}
          pieceUrl={item.merchantUrl}
          merchantName={item.merchantName}
          matchId={item.productMatchId}
          context="wishlist"
          isAffiliate={isAffiliateLink(item)}
          compact
          cell
          // La mention « Lien affilié » seule ; ce qu'elle signifie se lit sur la fiche de l'envie.
          explain={false}
          maxWidth={width}
        />
      ) : null}
    </>
  );
});

const styles = themedStyles(() => ({
  // En-tête du profil en haut de la liste (lot « navigation ») : sans les marges de la grille.
  profileHeader: { marginHorizontal: -space.page, marginTop: -space.sm, marginBottom: space.sm },
  // « Enregistrements › » nomme les envies du Profil : leur total suit de près.
  hubTitle: { marginBottom: space.xs },
  emptyContent: { flexGrow: 1 },
  empty: { flex: 1, alignItems: "center", justifyContent: "center" },
  errorLine: { fontSize: font.secondary, lineHeight: lineHeight.secondary, marginTop: space.md },
  gridContent: { paddingHorizontal: space.page, paddingTop: space.sm, paddingBottom: space.xxl, maxWidth: PROFILE_GRID_MAX_WIDTH, alignSelf: "center", width: "100%" },
  // Sous la barre d'une collection ouverte : ses mots commencent par une petite ligne, pas par un titre.
  underBar: { paddingTop: space.md },
  // Sans image : la même forme que la photo.
  noPhoto: { aspectRatio: 4 / 5, borderRadius: radius.tile, borderCurve: "continuous", backgroundColor: color.plinthe, alignItems: "center", justifyContent: "center" },
  footerLoader: { paddingVertical: space.lg },
  // La roue du premier chargement, en haut de la grille (la hauteur de la roue du geste au-dessus des textes).
  firstLoader: { paddingVertical: space.lg, minHeight: size.touchTarget },
}));
