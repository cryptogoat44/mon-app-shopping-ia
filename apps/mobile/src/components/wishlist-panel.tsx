import { formatPrice } from "@/lib/format";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { FlatList, Pressable, ScrollView, Text, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import { color, font, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { listRowPress, pressedStyle, withPressed } from "@/theme/pressed";
import { acceptLanguage, getActiveLocale, t } from "@/i18n";
import type { CollectionSummary, WishAlertState } from "@monapp/shared-types";
import { getCollectionWishlist, getWishlist } from "@/api/client";
import type { Piece, WishlistItem } from "@/api/types";
import { ApiError, deleteWishlistItem, fetchCollections, fetchWishAlertStates, fetchWishAlertsStatus, fetchWishCollections, fetchWishlistItem, setWishCollections } from "@/lib/api";
import { withFinally } from "@/lib/attempt";
import { useWishAlertsStatus } from "@/lib/use-wish-alerts-status";
import { bellButtonText, bellVisible, priceDropPrices, trackPriceDropsShown } from "@/lib/wish-alerts";
import { collectionChips, collectionState, selectedCollection } from "@/lib/collections";
import { useCollectionsStatus } from "@/lib/use-collections-status";
import { useAuth } from "@/lib/auth-context";
import { wishlistPrivacyNote } from "@/lib/friend-shelves";
import { useToast } from "@/lib/toast-context";
import { confirmDestructive } from "@/lib/confirm";
import { collectionWishKey } from "@/lib/undo-removal";
import { useRemovalHidden, useUndoableRemoval } from "@/lib/use-undo-removal";
import type { MenuAction } from "@/lib/native-menus";
import { useWishSendSheet } from "@/components/send-sheet";
import { BookmarkIcon, ClockIcon, LockIcon, MoreIcon, PlusIcon } from "@/components/icons";
import { savedListRoute } from "@/lib/saved-posts";
import { savedCollectionRoute, savedHubRoute } from "@/lib/saved-hub";
import { ActionContextMenu, ActionMenu } from "@/components/action-menu";
import { AddToCollectionSheet } from "@/components/add-to-collection-sheet";
import { Button } from "@/components/button";
import { CollectionNameSheet } from "@/components/collection-name-sheet";
import { CollectionSettingsSheet } from "@/components/collection-settings-sheet";
import { EMPTY_ICON_SIZE, EMPTY_ICON_STROKE, EmptyState } from "@/components/empty-state";
import { WishGhostCard } from "@/components/wish-ghost-card";
import { LoadFailure } from "@/components/load-failure";
import { AppRefreshControl, LoadingIndicator } from "@/components/refresh-control";
import { TAB_ROLE } from "@/lib/accessibility";
import { ErrorMessage } from "@/components/error-message";
import { MerchantLinkButton } from "@/components/merchant-link-button";
import { PieceTile } from "@/components/piece-tile";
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
import { WishlistCollectionsRow } from "@/components/wishlist-collections-row";
import { PROFILE_GRID_MAX_WIDTH, frameInnerWidth } from "@/lib/cell-width";
import { pieceSmallCellWidth, pieceSmallGap } from "@/lib/piece-grid";
import { buttonLabelMaxScale, wordSafeMaxScale } from "@/lib/text-fit";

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
// - R19, R24 : 20 pt de marge, « tirer pour rafraîchir » aux couleurs du thème ; la feuille « Qui voit vos Envies »
//   est la feuille type (croquis 27 : titre centré, « Compris » en bouton principal).
// Croquis 40 « Un seul endroit pour ce qu'on garde » (validé par le fondateur le 16 décembre 2026) : « Mes Envies |
// Reçues », le signet des publications enregistrées et les puces des collections quittent l'onglet Envies du Profil
// pour Enregistrements (app/(app)/enregistrements.tsx) ; l'onglet Envies garde toutes les envies, le cadenas et
// l'entrée d'Enregistrements. Le même panneau y est la puce Pièces et la puce Collections (`place`).
// Croquis 57 « Les Collections dans Envies » (validé par le fondateur le 16 décembre 2026 ; retour du build 11 n° 13) :
// en haut des Envies (Profil et puce Pièces), la rangée « Mes collections » (components/wishlist-collections-row.tsx) :
// « + Nouvelle », une carte par collection, « Tout voir › » ; une carte ouvre la puce Collections sur sa collection
// (`initialCollectionId`), depuis le Profil par l'adresse d'Enregistrements, depuis la puce Pièces sur place
// (`onOpenCollection`). Les collections sont donc lues partout où elles sont disponibles ; les puces restent à la seule
// puce Collections.
/** Où est posé le panneau (croquis 40 « Un seul endroit pour ce qu'on garde », validé par le fondateur le 16 décembre
 * 2026) : « profile », l'onglet Envies du Profil (croquis 34 : toutes les envies, et l'entrée d'Enregistrements) ;
 * « pieces », la puce Pièces d'Enregistrements (les mêmes envies) ; « collections », la puce Collections
 * d'Enregistrements (une collection à la fois, ses puces, « Nouvelle collection », son menu). */
export type WishlistPlace = "profile" | "pieces" | "collections";

/** Ce que l'écran qui pose le panneau lit du défilement de la grille (le filet sous sa barre, R32). */
type WishlistScrollProps = { onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => void; scrollEventThrottle: number };

export function WishlistPanel({
  news,
  header,
  bottomSpace,
  scrollRef,
  onSearchChange,
  place = "profile",
  scrollProps,
  initialCollectionId = null,
  onOpenCollection,
}: {
  news: WishAlertNewsState;
  header?: ReactNode;
  bottomSpace?: number;
  scrollRef?: { current: ScrollTopTarget | null };
  onSearchChange?: (open: boolean) => void;
  place?: WishlistPlace;
  scrollProps?: WishlistScrollProps;
  /** Croquis 57 : la puce Collections, ouverte sur cette collection (une carte de la rangée « Mes collections »). */
  initialCollectionId?: string | null;
  /** Croquis 57 : dans Enregistrements, une carte (ou « Tout voir ») passe à la puce Collections sur place ; null :
   * la première collection. Sans elle (le Profil) : l'adresse d'Enregistrements. */
  onOpenCollection?: (collectionId: string | null) => void;
}) {
  // Croquis 40 : « Mes Envies | Reçues » quitte les Envies ; les pièces reçues sont la puce Reçues d'Enregistrements
  // (app/(app)/enregistrements.tsx), les publications enregistrées sa puce Publications, les collections sa puce
  // Collections. Une seule entrée vers chacune : plus de doublon.
  const attachScroll = useScrollTargetRef(scrollRef);
  return (
    <MyWishlist
      news={news}
      place={place}
      profileHeader={header}
      bottomSpace={bottomSpace}
      attachScroll={attachScroll}
      onSearchChange={onSearchChange}
      scrollProps={scrollProps}
      initialCollectionId={initialCollectionId}
      onOpenCollection={onOpenCollection}
    />
  );
}

function MyWishlist({
  news,
  place,
  profileHeader,
  bottomSpace,
  attachScroll: attachTabScroll,
  onSearchChange,
  scrollProps,
  initialCollectionId,
  onOpenCollection,
}: {
  news: WishAlertNewsState;
  place: WishlistPlace;
  profileHeader?: ReactNode;
  bottomSpace?: number;
  attachScroll?: (node: ScrollTopTarget | null) => void;
  onSearchChange?: (open: boolean) => void;
  scrollProps?: WishlistScrollProps;
  initialCollectionId: string | null;
  onOpenCollection?: (collectionId: string | null) => void;
}) {
  const router = useRouter();
  // Retours du build 12 dans le simulateur (point 41, 17 décembre 2026) : la largeur d'une case des Envies (trois
  // colonnes, 6 pt entre elles, 640 pt au plus : lib/piece-grid.ts), calculée, jamais mesurée ; donnée au menu d'appui long
  // d'iOS dès le premier rendu, et au nom comme largeur maximale : il se coupe dans la case.
  const { width: windowWidth } = useWindowDimensions();
  const wishCellWidth = pieceSmallCellWidth(windowWidth, PROFILE_GRID_MAX_WIDTH);
  const wishCellGap = pieceSmallGap(windowWidth, PROFILE_GRID_MAX_WIDTH);
  const { showToast } = useToast();
  // Étagères des amis : la phrase « Qui voit vos Envies » suit le réglage.
  const { profile, session } = useAuth();
  const userId = session?.user.id ?? null;
  // Croquis 40 : la puce Collections d'Enregistrements montre une collection à la fois (jamais « Toutes » : c'est la
  // puce Pièces) ; ailleurs, toutes les envies, sans puces de collections.
  const onlyCollections = place === "collections";
  // Envies lues pour la puce choisie, dans l'ordre récent, et le curseur de
  // la page suivante (null : toutes sont lues). null : pas encore lues.
  // Build 11 (point 8) : déjà lues pendant cette session de l'app (lib/wishlist-cache.ts) : affichées tout de suite.
  // La puce Collections : sa première collection n'est connue qu'une fois les collections lues (squelette d'ici là).
  // Croquis 57 : la puce Collections ouverte sur une collection donnée affiche tout de suite ce qui en est gardé.
  const [list, setList] = useState<WishlistPageOf<WishlistItem> | null>(() =>
    onlyCollections ? (initialCollectionId ? cachedWishlist<WishlistItem>(userId, initialCollectionId) : null) : cachedWishlist<WishlistItem>(userId, null)
  );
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
  const [selectedId, setSelectedId] = useState<string | null>(onlyCollections ? initialCollectionId : null);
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
  // Croquis 40 : la puce Collections ouvre sur la première collection (puis celle choisie) ; ses puces, sans « Toutes ».
  // Ailleurs : jamais de puces de collections (une seule entrée vers les collections : Enregistrements).
  const [collectionsFailed, setCollectionsFailed] = useState(false);
  const selected = selectedCollection(collections, selectedId) ?? (onlyCollections ? (collections?.[0] ?? null) : null);
  const chips = onlyCollections ? (collectionChips(collectionsAvailable, collections)?.filter((chip) => chip.collectionId !== null) ?? null) : null;
  // Identifiant seul (jamais l'objet, recréé à chaque relecture des puces) : pas de rechargement en boucle.
  const selectedKey = selected?.id ?? null;
  // Croquis 41 : la collection affichée au moment où un retrait de collection part (5 s plus tard).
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
  // Build 11 (point 8) : chaque lecture complète est gardée pour la puce (lib/wishlist-cache.ts) ; une relecture
  // en échec laisse en place les envies affichées (le message d'erreur s'ajoute au-dessus).
  const load = useCallback(async () => {
    // La puce Collections, aucune collection encore connue (ou aucune) : rien à lire (jamais toutes les envies).
    if (onlyCollections && selectedKey === null) return;
    const run = ++loadRun.current;
    const active = () => run === loadRun.current;
    setLoadingAll(true);
    // Lot 7 (fluidité, audit du 18 décembre 2026) : le `finally` passe par lib/attempt (withFinally), que le compilateur
    // React accepte ; mêmes moments (fin de lecture, réussie, en échec ou abandonnée).
    await withFinally(
      async () => {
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
        }
      },
      () => {
        if (active()) setLoadingAll(false);
      },
    );
  }, [fetchPage, userId, selectedKey, onlyCollections]);

  // Écran quitté (Vault, Lifestyle, une autre puce d'Enregistrements) : la lecture des pages suivantes s'arrête.
  useEffect(
    () => () => {
      loadRun.current += 1;
    },
    []
  );

  // Les puces : relues à chaque retour sur l'écran (une envie a pu être rangée
  // depuis sa fiche). En échec : pas de puces, les envies restent affichées.
  // Croquis 40 : les puces seulement sur la puce Collections d'Enregistrements (ailleurs, aucune puce) ; sans aucune
  // collection, ou en échec, la grille le dit (« Nouvelle collection », ou « Réessayer »).
  // Croquis 57 : lues aussi sur le Profil et la puce Pièces, pour la rangée « Mes collections » (en échec : pas de rangée).
  const loadCollections = useCallback(() => {
    if (!collectionsAvailable.enabled) {
      setCollections(null);
      return;
    }
    fetchCollections()
      .then((loaded) => {
        setCollections(loaded);
        setCollectionsFailed(false);
      })
      // En échec : les puces déjà là restent (une relecture ratée ne vide rien) ; aucune encore : « Réessayer ».
      .catch(() => setCollectionsFailed(true));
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
  // Affichées (la grille est là) : vues, sur l'appareil, pour ce compte. La puce Collections ne montre pas le bandeau :
  // rien n'y devient « vu ».
  useEffect(() => {
    if (onlyCollections) return;
    if (!gridShown) return;
    const fresh = unseenItems(newsItems, newsSeen).map((item) => item.id);
    if (fresh.length === 0) return;
    setNewsShown((current) => new Set([...current, ...fresh]));
    markNewsSeen(fresh);
    trackNewsShown(fresh.length);
  }, [gridShown, newsItems, newsSeen, markNewsSeen, onlyCollections]);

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
      // Lecture abandonnée (une autre puce, une relecture) : la page est laissée de côté.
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
  // Ce qui est affiché : la puce choisie, puis la recherche, puis le tri.
  const view = wishlistView(shownItems, { query, sort, country: searchCountryFrom(acceptLanguage()) });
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
    // La collection affichée (choisie, ou la première de la puce Collections) : rien ne change.
    if (collectionId === selectedKey) return;
    loadRun.current += 1;
    setSelectedId(collectionId);
    // Build 11 (point 8) : une puce déjà vue s'affiche tout de suite, relue sans bruit ; le squelette, la première fois.
    // Croquis 40 : la puce Collections sans plus aucune collection (la dernière supprimée) n'affiche rien : jamais
    // toutes les envies (c'est la puce Pièces).
    setList(onlyCollections && collectionId === null ? null : cachedWishlist<WishlistItem>(userId, collectionId));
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
        // Ôtée de la liste lue de cette collection (affichée ou gardée en mémoire) : rien ne revient au retour sur la puce.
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

  /** Les actions d'une envie de la grille (appui long, VoiceOver) : les mêmes que sur sa fiche. */
  function wishActions(item: WishlistItem): MenuAction[] {
    const state = alertStates.get(item.id) ?? null;
    return [
      { key: "open", label: t.wishlist.openWish, onPress: () => router.push({ pathname: "/envie", params: { id: item.id } }) },
      ...(collectionsAvailable.enabled ? [{ key: "collection", label: t.collections.addToCollection, onPress: () => setCollectionTarget(item.id) }] : []),
      ...(bellVisible(alerts, state) ? [{ key: "alert", label: bellButtonText(state), onPress: () => setAlertTarget(item) }] : []),
      {
        key: "send",
        label: t.sendSheet.title,
        systemImage: "paperplane",
        onPress: () => send.open({ id: item.id, title: item.name, merchantName: item.merchantName, merchantUrl: item.merchantUrl, affiliateUrl: item.affiliateUrl }),
      },
      // Croquis 41 : dans une collection, l'en retirer seulement (l'envie reste dans vos Envies), avec « Annuler ».
      ...(selected && inCollection
        ? [{ key: "uncollect", label: t.collections.removeFromCollection, systemImage: "minus.circle" as const, onPress: () => removeFromCollection(item, selected) }]
        : []),
      { key: "remove", label: t.wishlistItem.remove, systemImage: "trash", destructive: true, onPress: () => void askRemove(item) },
    ];
  }

  // Build 11, troisième vague (règle « Instagram » validée par le fondateur le 15 décembre 2026 : taper dans une
  // recherche la monte en haut de l'écran, le reste de la page s'efface, les résultats dessous, « Annuler » pour en
  // sortir). La loupe ouvre la recherche (wishlist-tools.tsx, `useWishlistSearch`) : l'en-tête du profil, l'entrée
  // d'Enregistrements et le cadenas, les puces et le bandeau s'effacent, le Profil (ou Enregistrements) range sa barre
  // du haut ; la ligne du champ monte en haut de l'écran, la grille filtrée dessous. « Annuler » efface les mots et
  // rend la page.
  const search = useWishlistSearch({ available: hasItems, query, setQuery, list: grid, onSearchChange });

  // Croquis 57 : la rangée « Mes collections » (Profil et puce Pièces), dès que les collections sont lues ; rien
  // tant qu'elles ne le sont pas (ou en échec), ni sur des Envies vides sans aucune collection.
  const collectionsRow =
    !onlyCollections && collectionsAvailable.enabled && collections !== null && !loading && (hasItems || collections.length > 0) ? collections : null;
  /** Une carte de la rangée (ou « Tout voir », null) : la puce Collections d'Enregistrements, sur cette collection. */
  function openCollection(collectionId: string | null) {
    if (onOpenCollection) onOpenCollection(collectionId);
    else router.push(collectionId ? savedCollectionRoute(collectionId) : savedHubRoute("collections"));
  }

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
          {/* Croquis 57 : la rangée « Mes collections », en haut des Envies (Profil, puce Pièces) ; pas sur des Envies
              vides sans aucune collection (l'écran vide y apprend d'abord à garder une pièce). */}
          {collectionsRow ? (
            <WishlistCollectionsRow
              userId={userId}
              collections={collectionsRow}
              onCreate={() => setCreating(true)}
              onOpen={(collection) => openCollection(collection.id)}
              onSeeAll={() => openCollection(null)}
            />
          ) : null}
          {onlyCollections ? null : (
            <View style={styles.topRow}>
              {/* Croquis 40 « Un seul endroit pour ce qu'on garde » : l'entrée d'Enregistrements (Pièces, Publications,
                  Collections, Reçues), sous le signet, qui veut dire la même chose partout ; elle remplace « Mes Envies |
                  Reçues » et le signet des seules publications enregistrées. Pas d'entrée dans Enregistrements même. */}
              {place === "profile" ? (
                <Button
                  variant="tertiary"
                  label={t.savedHub.title}
                  accessibilityHint={t.savedHub.entryHint}
                  icon={(tint) => <BookmarkIcon size={22} tint={tint} />}
                  onPress={() => router.push(savedHubRoute())}
                  // Recette du lot 9 (plus grande taille du texte : « Enregistrements », un seul mot, sortait de l'écran des
                  // deux côtés) : le libellé ne grandit que tant qu'il tient, à côté du signet de 22 pt, sur la largeur de la
                  // grille (20 pt de marge, 640 pt au plus : lib/cell-width.ts ; le bouton remonte de 8 pt sur la marge de
                  // gauche). Aucun effet à la taille normale (plafond jamais sous 1,4).
                  maxFontSizeMultiplier={buttonLabelMaxScale(t.savedHub.title, frameInnerWidth(windowWidth, { maxWidth: PROFILE_GRID_MAX_WIDTH }) + space.sm, "text", 22)}
                  style={styles.hubEntry}
                  testID="entree-enregistrements"
                />
              ) : null}
              <View style={styles.topIcons}>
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
          )}
          {/* Croquis 40 : les puces de la puce Collections (sans aucune collection, la grille le dit et propose
              « Nouvelle collection » : pas deux fois la même action). */}
          {chips && chips.length > 0 ? (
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
                showsVerticalScrollIndicator={false}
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
                              {chip.hidden ? ` (${t.collections.hiddenBadge.toLocaleLowerCase()})` : chip.shared ? ` (${t.collections.sharedBadge.toLocaleLowerCase()})` : ""}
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
          {/* Les nouveautés de toutes les Envies : au-dessus de toutes les envies (Profil, puce Pièces), pas d'une
              collection. */}
          {onlyCollections ? null : (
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
          )}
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
      {send.sheet}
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
          // Croquis 57 : créée depuis la rangée « Mes collections » (Profil, puce Pièces), elle y prend sa carte (la
          // rangée défile jusqu'à elle) ; la grille garde toutes les envies. Dans la puce Collections, elle est choisie.
          if (onlyCollections) choose(collection.id);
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
          // Croquis 40 : la puce Collections passe à la première collection qui reste (plus aucune : la grille le dit).
          choose(onlyCollections ? (collections?.find((collection) => collection.id !== id)?.id ?? null) : null);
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
          // Enregistrements : le filet sous sa barre quand la grille passe dessous (R32).
          {...scrollProps}
          renderItem={({ item: row }) => (
            <View style={[styles.gridRow, { gap: wishCellGap }]}>
              {row.map((item) => (
                <View key={item.id} style={{ width: wishCellWidth }}>
                  {/* Appui long : les actions de l'envie ; la largeur de la case, calculée (point 41), donnée au menu d'iOS. */}
                  <ActionContextMenu actions={wishActions(item)} width={wishCellWidth}>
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
                      <PieceTile variant="grid" size="card" corner="tileSmall" hdUri={item.imageHdUrl} fallbackUri={item.imageUrl} edgeColor={item.edgeColor} recyclingKey={item.id} style={styles.tile} />
                    ) : (
                      <View style={styles.thumb}>
                        <ClockIcon size={30} tint={color.encre} />
                      </View>
                    )}
                    <Text style={[styles.name, { maxWidth: wishCellWidth }]} numberOfLines={1}>
                      {item.name}
                    </Text>
                    {/* Recette à la plus grande taille du texte (point 69 : « 129 / € » coupé) : le prix et la baisse ne grandissent
                        que tant que chacun de leurs mots tient dans la case (lib/text-fit.ts ; aucun effet à la taille normale). */}
                    {displayPrice(item) ? (
                      <Text style={styles.price} maxFontSizeMultiplier={wordSafeMaxScale(displayPrice(item) ?? "", font.caption, wishCellWidth)}>
                        {displayPrice(item)}
                      </Text>
                    ) : null}
                    {dropLabel(item.id) ? (
                      <Text style={styles.priceDrop} maxFontSizeMultiplier={wordSafeMaxScale(dropLabel(item.id) ?? "", font.caption, wishCellWidth)}>
                        {dropLabel(item.id)}
                      </Text>
                    ) : null}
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
                      maxWidth={wishCellWidth}
                    />
                  ) : null}
                </View>
              ))}
            </View>
          )}
          ListHeaderComponent={header}
          ListEmptyComponent={
            // Croquis 40, la puce Collections : les collections n'ont pas pu être lues (« Réessayer »), ou il n'y en a
            // aucune (croquis 26 : un titre, une phrase, UNE action, « Nouvelle collection »).
            onlyCollections && collections === null && collectionsFailed ? (
              <View style={styles.empty}>
                <LoadFailure message={t.collections.loadError} onRetry={loadCollections} />
              </View>
            ) : onlyCollections && collections !== null && collections.length === 0 ? (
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
              // Retours du build 11 (point 9, décision du fondateur du 16 décembre 2026 : un seul indicateur de
              // chargement, celui de Spotter) : la même roue, en haut de la grille, sous le profil déjà là (la roue du
              // geste pousserait tout le profil) ; plus des cases grisées.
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
              // l'écran vide commun (croquis 26), son illustration est l'envie fantôme et sa pastille « −20 % » ; le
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
          ListFooterComponent={loadingMore || readingNext ? <LoadingIndicator style={styles.footerLoader} /> : null}
          showsVerticalScrollIndicator={false}
          showsHorizontalScrollIndicator={false}
      />
    </>
  );
}

const styles = themedStyles(() => ({
  // En-tête du profil en haut de la liste (lot « navigation ») : sans les marges de la grille, avec l'écart d'avant dessous.
  profileHeader: { marginHorizontal: -space.page, marginTop: -space.sm, marginBottom: space.sm },
  // Ligne 1 : l'entrée d'Enregistrements (croquis 40), puis le cadenas (passe à la ligne en grand texte).
  topRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: space.xs, paddingBottom: space.xs },
  // Le texte seul du bouton commun (R9), son signet aligné sur le bord de la grille.
  hubEntry: { flexShrink: 1, marginLeft: -space.sm },
  topIcons: { flexDirection: "row", alignItems: "center", marginLeft: "auto" },
  iconButton: { minWidth: size.touchTarget, minHeight: size.touchTarget, alignItems: "center", justifyContent: "center" },
  // Ligne 2 : les puces, d'un bord à l'autre de l'écran (la liste a ses marges), puis « … ».
  chipsWrap: { flexDirection: "row", alignItems: "center", marginHorizontal: -space.page, paddingRight: space.xs, paddingBottom: space.xs },
  chipsScroll: { flex: 1 },
  chips: { paddingHorizontal: space.page, gap: space.xs, alignItems: "center", minHeight: size.touchTarget },
  // La forme compacte du choix commun (components/segmented-choice.tsx, R14) : 32 pt dessinés, filet fin, pastille,
  // dans une zone de 44 pt sous le doigt.
  chipZone: { minHeight: size.touchTarget, justifyContent: "center", maxWidth: 220 },
  chip: { minHeight: 34, maxWidth: 220, paddingHorizontal: 13, borderRadius: 10, borderCurve: "continuous", backgroundColor: color.plinthe, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: space.xs },
  chipActive: { backgroundColor: color.vert },
  chipLabel: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.encre },
  chipLabelActive: { color: color.blanc, fontWeight: weight.semibold },
  chipNew: { backgroundColor: "transparent" },
  chipNewLabel: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.vert, fontWeight: weight.semibold },
  sheet: { paddingHorizontal: space.page, gap: space.sm, width: "100%", maxWidth: size.contentMaxWidth, alignSelf: "center" },
  sheetBody: { fontSize: font.secondary, color: color.acier, lineHeight: lineHeight.secondary },
  emptyContent: { flexGrow: 1 },
  empty: { flex: 1, alignItems: "center", justifyContent: "center" },
  errorLine: { fontSize: font.secondary, lineHeight: lineHeight.secondary, textAlign: "center", marginBottom: space.sm },
  gridContent: {
    paddingHorizontal: space.page,
    paddingTop: space.sm,
    paddingBottom: space.xxl,
    maxWidth: 640,
    alignSelf: "center",
    width: "100%",
  },
  gridRow: { flexDirection: "row", marginBottom: space.md },
  // La zone de 44 pt de la cloche (son disque de 30 pt au centre) : le disque reste à 4 pt du coin de la vignette.
  bell: { position: "absolute", top: space.xs - 7, right: space.xs - 7 },
  tile: { marginBottom: space.xs },
  // Sans image (et squelette) : la même forme que la tuile, sans photo donc sans bande.
  thumb: { backgroundColor: color.plinthe, borderRadius: radius.thumb, borderCurve: "continuous", aspectRatio: 4 / 5, alignItems: "center", justifyContent: "center", marginBottom: space.xs, overflow: "hidden" },
  name: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.encre },
  price: { fontSize: font.caption, lineHeight: lineHeight.caption, fontWeight: "600", color: color.encre },
  // Parcours 3 : « Baisse de prix · 89 € », en vert (le seul accent).
  priceDrop: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.vert, fontWeight: weight.semibold },
  footerLoader: { paddingVertical: space.lg },
  // La roue du premier chargement, en haut de la grille (la hauteur de la roue du geste au-dessus des textes).
  firstLoader: { paddingVertical: space.lg, minHeight: size.touchTarget },
}));
