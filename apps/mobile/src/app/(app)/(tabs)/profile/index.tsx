import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, Text, View, useWindowDimensions, type FlatList, type ScrollView } from "react-native";
import { SafeAreaView } from "@/components/safe-area";
import * as Haptics from "expo-haptics";
import { SpotImage } from "@/components/spot-image";
import { TryonThumb, gridPostLabel } from "@/components/tryon-photo";
import { PieceTile } from "@/components/piece-tile";
import { FirstWave } from "@/components/rise";
import { ImageUnavailable } from "@/components/image-unavailable";
import { PhotoEdge } from "@/components/photo-edge";
import { WishlistPanel } from "@/components/wishlist-panel";
import { useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import { NoticeDot } from "@/components/notice-fill";
import { color, font, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { listRowPress, withPressed } from "@/theme/pressed";
import { t } from "@/i18n";
import { useAuth } from "@/lib/auth-context";
import { useToast } from "@/lib/toast-context";
import { ApiError, deletePost, deleteVaultItem, fetchMyLifestylePosts, fetchVault, fetchVaultItem, updatePostPin, updatePostPrivacy } from "@/lib/api";
import type { Post, PrivacyLevel, VaultItem } from "@monapp/shared-types";
import { BagCheckIcon, CameraIcon, ClockIcon, PhotosIcon, PinIcon, PlusIcon, SettingsIcon, TagIcon, TakePhotoIcon } from "@/components/icons";
import { hasSeveralPhotos } from "@/lib/post-extras";
import { gridCellLabel, pinActionOf, pinEntryShown, pinnedFirst } from "@/lib/profile-pins";
import { PRIVACY_LEVELS } from "@/lib/vault-labels";
import { confirmDestructive } from "@/lib/confirm";
import { loadErrorMessage } from "@/lib/load-error";
import { refreshOutcome, type RefreshOutcome } from "@/lib/refresh-band";
import { useResumeRefresh } from "@/lib/use-resume-refresh";
import type { MenuAction } from "@/lib/native-menus";
import { CapsuleRoom } from "@/components/capsule-room";
import { ProfileStats } from "@/components/profile-count";
import { knownVaultTotal } from "@/lib/known-vault-total-store";
import { ProfileLink } from "@/components/profile-link";
import { Avatar } from "@/components/avatar";
import { AvatarPhotoFlow } from "@/components/avatar-photo-flow";
import { onVaultChanged } from "@/lib/vault-changes";
import { useWishAlertNews } from "@/lib/use-wish-alert-news";
import { requestedProfileSegment, type ProfileSegment } from "@/lib/wishlist-link";
import { PROFILE_GRID_MAX_WIDTH, rowWidth } from "@/lib/cell-width";
import { PIECE_GRID, PIECE_GRID_SMALL, pieceCellWidth, pieceRows, pieceSmallCellWidth, pieceSmallGap } from "@/lib/piece-grid";
import { ACCESSIBILITY_TEXT_SCALE_FROM, smallestCap, wordSafeMaxScale } from "@/lib/text-fit";
import { memberListRoute } from "@/lib/member-lists";
import { ErrorMessage } from "@/components/error-message";
import { EmptyState, EMPTY_ICON_SIZE, EMPTY_ICON_STROKE } from "@/components/empty-state";
import { LoadFailure } from "@/components/load-failure";
import { ActionContextMenu } from "@/components/action-menu";
import { AppRefreshControl, FirstLoadPlaceholder, LoadingIndicator } from "@/components/refresh-control";
import { ProfileTabs } from "@/components/profile-tabs";
import { ProfileCompletionRow } from "@/components/profile-completion-row";
import { Button } from "@/components/button";
import { Pinned, PinnedTitle, usePinnedTitle } from "@/components/pinned-title";
import { HeaderButton, TabRootHeader } from "@/components/screen-header";
import { FriendShelvesNotice } from "@/components/friend-shelves-notice";
import { themedStyles } from "@/theme/themed-styles";
import { useTabBarSpace } from "@/lib/use-tab-bar-space";
import { scrollTargetToTop, useTabScrollToTop, useTopFromAnotherTab, type ScrollTopTarget } from "@/lib/use-tab-scroll-to-top";
import { ZoomLink } from "@/components/zoom-transition";
import { oneAtATime } from "@/lib/attempt";
import { keepUnchanged } from "@/lib/same-list";
import { isVaultDetail, knownPosts, knownVaultItems } from "@/lib/known-content";

// Son propre profil (onglet). Charte d'homogénéité (16 décembre 2026 ; décision du fondateur : « une application
// homogène, élégante… Je ne veux que tu rates aucun endroit ») :
// - la barre des racines d'onglet (R11) : le nom d'utilisateur en grand titre à gauche, comme Spotter et le Fil, les
//   réglages à droite ; un filet dessous seulement quand la liste passe dessous (R32) ;
// - « Modifier le profil » : un mot dans la barre du haut (version 6), à un geste comme avant ;
// - Mes achats · Lifestyle · Envies : les onglets du croquis 34 (« Profil : onglets et premier jour », validé par le
//   fondateur le 16 décembre 2026) : toute la largeur, 44 pt, un trait de 2 pt qui glisse sous l'onglet ouvert
//   (components/text-tabs.tsx), le petit toucher de la barre du bas (R17) ; au-dessus, pour un nouveau membre,
//   « Compléter votre profil · 1 sur 2 », que sa croix range (components/profile-completion-row.tsx) ;
// - l'appui long sur une case (R4) : le menu d'iOS de la pièce (Modifier, Supprimer en rouge) ou de la publication
//   (Épingler, Visibilité ›, Supprimer en rouge, comme son « ••• ») ; une suppression demande d'abord, au centre (R3) ;
// - vide : l'écran vide commun, une icône fine, un titre, une phrase, UNE action (R16, croquis 26) ; échec : la phrase
//   et « Réessayer » ; tirer pour rafraîchir aux couleurs du thème (R24) ; 16 pt de marge (R19).
/** Ce que la boutique a dit d'un achat, lu avec le nom de la pièce ; rien pour une pièce ajoutée à la main. */
function markOf(item: VaultItem): string | null {
  if (item.verified) return t.profile.verified;
  return item.reported ? t.profile.reportedShort : null;
}

export default function ProfileScreen() {
  const router = useRouter();
  const { showToast } = useToast();
  // Retours du build 3 (point 5) : la barre flotte au-dessus des listes du profil (chargement,
  // Envies, Vault, Lifestyle) ; leur dernière rangée remonte au-dessus d'elle.
  const tabBarSpace = useTabBarSpace();
  const bottomSpace = { paddingBottom: tabBarSpace };
  // Retours du build 12 dans le simulateur (point 41, 17 décembre 2026) : la largeur d'une case de Mes achats et de
  // Lifestyle (trois colonnes, 6 pt entre elles, 640 pt au plus : lib/piece-grid.ts), calculée, jamais mesurée ;
  // donnée au menu d'appui long d'iOS dès le premier rendu, et au nom d'une pièce comme largeur maximale.
  const { width: windowWidth, fontScale } = useWindowDimensions();
  const cellWidth = pieceSmallCellWidth(windowWidth, PROFILE_GRID_MAX_WIDTH);
  const cellGap = pieceSmallGap(windowWidth, PROFILE_GRID_MAX_WIDTH);
  // Mes achats porte des noms : aux tailles d'accessibilité, deux colonnes (celles des grilles de pièces) et une ligne de
  // plus. Un seul plafond pour toute la grille : deux noms voisins ont la même taille.
  const largeText = fontScale >= ACCESSIBILITY_TEXT_SCALE_FROM;
  const vaultColumns = largeText ? PIECE_GRID.columns : PIECE_GRID_SMALL.columns;
  const vaultCellWidth = largeText ? pieceCellWidth(windowWidth, PROFILE_GRID_MAX_WIDTH) : cellWidth;
  const vaultGap = largeText ? PIECE_GRID.gap : cellGap;
  // Recette du lot 8 (AX5, 375 et 390 points) : « trouvail / les » coupé en deux dans la bio. Le nom et les compteurs, à
  // côté de la photo (72 pt et son écart), la bio sur toute la largeur, grandissent tant que chacun de leurs mots tient
  // sur leur largeur (comme le profil d'un autre membre, profil.tsx).
  const whoWidth = rowWidth(windowWidth, { maxWidth: PROFILE_GRID_MAX_WIDTH, beside: 72 + space.md });
  const navigation = useNavigation();
  const { profile, refreshProfile, session } = useAuth();
  const userId = session?.user.id;
  const [items, setItems] = useState<VaultItem[]>([]);
  // Essai du build 16 (30 décembre 2026) : pas encore lu (hors ligne), le dernier nombre connu de ce compte ; sinon rien, jamais zéro.
  const [vaultTotal, setVaultTotal] = useState<number | null>(null);
  useEffect(() => {
    if (!userId) return;
    void knownVaultTotal.read(userId).then((known) => setVaultTotal((current) => current ?? known));
  }, [userId]);
  useEffect(() => {
    if (userId && vaultTotal !== null) void knownVaultTotal.keep(userId, vaultTotal).catch(() => {});
  }, [userId, vaultTotal]);
  const [vaultNextCursor, setVaultNextCursor] = useState<string | null>(null);
  const [vaultLoadingMore, setVaultLoadingMore] = useState(false);
  // Build 11 (erreurs, point 9) : la suite de la grille qui n'a pas pu venir le dit, avec « Réessayer ».
  const [vaultMoreError, setVaultMoreError] = useState<string | null>(null);
  const [lifestylePosts, setLifestylePosts] = useState<Post[]>([]);
  const [vaultError, setVaultError] = useState<string | null>(null);
  const [lifestyleError, setLifestyleError] = useState<string | null>(null);
  // « Voir mes Envies » (Spotter) ouvre l'onglet Envies ; sinon le PREMIER onglet, Lifestyle (retours du build 12 dans
  // le simulateur, point 49, 17 décembre 2026 : le profil s'ouvrait sur « Mes achats », au milieu de la rangée
  // Lifestyle · Mes achats · Envies voulue par le fondateur ; comme le profil d'un ami, qui s'ouvre sur son premier).
  const { segment: segmentParam } = useLocalSearchParams<{ segment?: string }>();
  const [segment, setSegment] = useState<ProfileSegment>(() => requestedProfileSegment(segmentParam) ?? "lifestyle");
  // Lot « profil et icône des réglages » : choix, cadrage ou suppression de la photo.
  const [photoOpen, setPhotoOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  // Un geste du menu d'une publication à la fois (épingle, visibilité, suppression) : deux réponses croisées
  // remettraient à l'écran l'ancien état (même règle que l'écran de la publication).
  // Lot 7 (fluidité) : la garde vit dans un outil créé une fois (lib/attempt), plus dans une référence lue par les menus
  // construits au rendu : le compilateur React garde ainsi l'écran (même règle : un seul geste à la fois).
  const [ownerGate] = useState(oneAtATime);
  // Lot « alertes visibles » : les nouveautés des Envies (pastille de l'onglet, bandeau de la grille).
  const news = useWishAlertNews();
  const refreshNews = news.refresh;
  // Retours du build 4 (point 2) : toucher « Profil » quand on y est déjà remonte la liste
  // affichée — une référence par cas (Envies, Vault, Lifestyle), choisie au toucher. Retours du build 11 (point 9) : plus
  // de liste à part pendant le chargement (chaque onglet a la sienne dès le début).
  const wishlistList = useRef<ScrollTopTarget | null>(null);
  const vaultList = useRef<FlatList<VaultItem[]>>(null);
  const lifestyleList = useRef<ScrollView>(null);
  const shownList = () => (segment === "wishlist" ? wishlistList.current : segment === "vault" ? vaultList.current : lifestyleList.current);
  useTabScrollToTop(shownList);
  // Retour du fondateur sur le build 16 (1er janvier 2027) : aller voir ses Envies les montre toujours depuis le haut.
  useTopFromAnotherTab(() => wishlistList.current);
  // Tirer pour relire : la barre du haut (@pseudo, réglages) reste en place, la bande s'ouvre dessous, quel que soit l'onglet.
  const pinned = usePinnedTitle(shownList);
  // Une liste qu'on relit n'appelle pas sa suite.
  const rereading = useRef(false);

  /** Vrai : Mes achats et Lifestyle ont été relus. */
  const load = useCallback(
    (): Promise<boolean> =>
      Promise.all([
        fetchVault()
          .then((page) => {
            // Fluidité (30 décembre 2026) : relu à chaque retour sur le Profil ; sans rien de nouveau, la grille ne se redessine pas.
            setItems((current) => keepUnchanged(current, page.items));
            setVaultNextCursor(page.nextCursor);
            setVaultTotal(page.totalCount ?? page.items.length);
            setVaultError(null);
            return true;
          })
          .catch((e) => {
            setVaultError(loadErrorMessage(e, t.profile.loadError));
            return false;
          }),
        fetchMyLifestylePosts()
          .then((data) => {
            setLifestylePosts((current) => keepUnchanged(current, data));
            setLifestyleError(null);
            return true;
          })
          .catch((e) => {
            setLifestyleError(loadErrorMessage(e, t.profile.loadError));
            return false;
          }),
      ])
        .then(([vaultRead, lifestyleRead]) => vaultRead && lifestyleRead)
        .finally(() => setLoading(false)),
    []
  );

  /** Un onglet choisi : la liste repart du haut. Le petit toucher de la barre du bas (R17) vient des onglets communs
   * (components/text-tabs.tsx) : le donner ici aussi le ferait vibrer deux fois. */
  function chooseSegment(next: ProfileSegment) {
    setSegment(next);
  }

  // Profil déjà ouvert : l'onglet demandé s'affiche aussi. Le paramètre est
  // ensuite retiré, pour qu'un prochain « Voir mes Envies » rouvre l'onglet
  // même après un passage au Vault — une fois l'écran au premier plan :
  // setParams vise l'écran affiché.
  useFocusEffect(
    useCallback(() => {
      const requested = requestedProfileSegment(segmentParam);
      if (!requested) return;
      setSegment(requested);
      // Déjà sur les Envies, plus bas : « Voir mes Envies » les remontre depuis le haut.
      if (requested === "wishlist") scrollTargetToTop(wishlistList.current, false);
      router.setParams({ segment: undefined });
    }, [segmentParam, router])
  );

  // Croquis 30 « Alertes de prix qui préviennent » (validé par le fondateur le 16 décembre 2026) : une nouveauté des
  // Envies pas encore vue (la pastille de Profil dans la barre du bas) : le Profil s'ouvre sur les Envies, où le bandeau
  // la montre (et la note vue) ; sinon il garde l'onglet choisi.
  // Fluidité (30 décembre 2026) : « le Profil est devant » n'est plus un état ; il redessinait toute la grille, en arrivant
  // comme en partant. L'effet repart à chaque retour, et quand une nouveauté arrive pendant qu'on y est ; après l'onglet
  // demandé (ci-dessus), comme avant.
  const newsUnseen = news.hasUnseen;
  useFocusEffect(
    useCallback(() => {
      if (newsUnseen) setSegment("wishlist");
    }, [newsUnseen])
  );

  useFocusEffect(
    useCallback(() => {
      load();
      refreshNews();
      // Compteurs (publications, abonnés) à jour à chaque retour sur l'écran.
      refreshProfile().catch(() => {});
    }, [load, refreshNews, refreshProfile])
  );

  // Lot 2 (Vault) : une pièce ajoutée ou modifiée après le retour sur le
  // profil (feuille quittée pendant l'envoi) : le Vault se relit. Profil
  // caché, rien : il se relira en reprenant la main (ci-dessus).
  useEffect(
    () =>
      onVaultChanged(() => {
        if (navigation.isFocused()) load();
      }),
    [load, navigation]
  );

  async function handleRefresh(): Promise<RefreshOutcome> {
    rereading.current = true;
    const [read] = await Promise.all([load(), refreshProfile()]);
    rereading.current = false;
    return refreshOutcome(read);
  }

  /** `retry` : « Réessayer » sous la grille ; sinon, la fin de la grille atteinte (pas de relance après un échec). */
  async function handleLoadMoreVault(retry = false) {
    if (!vaultNextCursor || vaultLoadingMore || rereading.current || (vaultMoreError && !retry)) return;
    setVaultLoadingMore(true);
    setVaultMoreError(null);
    // Build 12, lot 7 (fluidité, audit du 18 décembre 2026) : plus de `finally` (le compilateur React ne sait pas le
    // lire et laissait tout le Profil de côté) ; rendu aux mêmes moments.
    try {
      const page = await fetchVault(vaultNextCursor);
      setItems((prev) => [...prev, ...page.items]);
      setVaultNextCursor(page.nextCursor);
    } catch (e) {
      setVaultMoreError(loadErrorMessage(e, t.common.loadMoreError));
    }
    setVaultLoadingMore(false);
  }

  // Build 11 (erreurs, point 14) : retour dans l'app après un long moment, ou connexion revenue : relu sans bruit.
  useResumeRefresh(() => {
    void load();
    refreshProfile().catch(() => {});
  });

  // Épingles (migration 0049) : ses photos épinglées en tête, avec une marque.
  const lifestyleGrid = pinnedFirst(lifestylePosts);
  // Build 12, lot 7 (fluidité, cause 11) : les rangées de Mes achats, recalculées seulement quand les pièces
  // changent (avant, à chaque rendu du Profil : toutes les rangées de la grille se redessinaient).
  const vaultRows = useMemo(() => pieceRows(items, vaultColumns), [items, vaultColumns]);
  const vaultNameCap = useMemo(() => smallestCap(...items.map((item) => wordSafeMaxScale(item.title, font.caption, vaultCellWidth))), [items, vaultCellWidth]);
  // Pendant le premier chargement, rien n'est « vide » : la bande « Chargement… » est dans la liste.
  const isEmptyVault = segment === "vault" && !loading && !vaultError && items.length === 0;
  const isEmptyLifestyle = segment === "lifestyle" && !loading && !lifestyleError && lifestylePosts.length === 0;

  // Lot 2 (Vault) : ajout d'une pièce à la main. Au retour, le Vault se relit
  // (useFocusEffect ci-dessus) : la nouvelle pièce apparaît en tête.
  function openAddPiece() {
    router.push("/vault-item/new");
  }

  // Fluidité (30 décembre 2026) : l'écran touché s'ouvre avec ce que la grille montre déjà (lib/known-content.ts).
  function openPost(post: Post) {
    knownPosts.keep(profile?.id, post.id, post);
    router.push({ pathname: "/publication", params: { id: post.id } });
  }

  function openVaultItem(item: VaultItem, edit = false) {
    if (!isVaultDetail(knownVaultItems.get(profile?.id, item.id))) knownVaultItems.keep(profile?.id, item.id, item);
    router.push({ pathname: "/vault-item/[id]", params: edit ? { id: item.id, edit: "1" } : { id: item.id } });
  }

  /** « Supprimer » une pièce depuis sa case : le nombre de ses publications est relu d'abord (décision 1 du fondateur,
   * 23 septembre 2026 : on le dit AVANT la confirmation), puis la question au centre (R3) ; seul le bouton rouge
   * supprime. La case part alors de la grille, avec le petit « succès » d'iOS (R17). */
  async function askDeleteVaultItem(item: VaultItem) {
    let posts: number;
    try {
      posts = (await fetchVaultItem(item.id)).purchasePostCount;
    } catch (e) {
      showToast(loadErrorMessage(e, t.vaultItem.loadError));
      return;
    }
    confirmDestructive({
      title: t.vaultItem.removeConfirm,
      message: posts === 0 ? undefined : posts === 1 ? t.vaultItem.removeConfirmWithPost : t.vaultItem.removeConfirmWithPosts(posts),
      confirmLabel: t.vaultItem.confirm,
      onConfirm: () => void deleteFromVault(item),
    });
  }

  async function deleteFromVault(item: VaultItem) {
    try {
      await deleteVaultItem(item.id);
      setItems((current) => current.filter((other) => other.id !== item.id));
      setVaultTotal((count) => (count === null ? null : Math.max(0, count - 1)));
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      showToast(t.vaultItem.removedToast);
      // Ses publications « achat » partent avec elle : la grille Lifestyle et les compteurs se relisent.
      load();
      refreshProfile().catch(() => {});
    } catch (e) {
      showToast(e instanceof ApiError ? e.message : t.vaultItem.removeError);
    }
  }

  /** Le menu de l'appui long sur une pièce du Vault (R4) : la modifier (sa page s'ouvre sur la modification), la
   * supprimer (en rouge, la question au centre d'abord). */
  function vaultActions(item: VaultItem): MenuAction[] {
    return [
      { key: "edit", label: t.vaultItem.edit, systemImage: "pencil", onPress: () => openVaultItem(item, true) },
      { key: "delete", label: t.vaultItem.remove, systemImage: "trash", destructive: true, onPress: () => void askDeleteVaultItem(item) },
    ];
  }

  /** Un geste du menu d'une publication : un seul à la fois ; la réponse du serveur fait foi, un refus se dit en
   * message flottant (R10). */
  async function ownerAction(run: () => Promise<void>, fallbackError: string) {
    await ownerGate(async () => {
      try {
        await run();
      } catch (e) {
        showToast(e instanceof ApiError ? e.message : fallbackError);
      }
    });
  }

  function replacePost(id: string, change: (post: Post) => Post) {
    setLifestylePosts((current) => current.map((post) => (post.id === id ? change(post) : post)));
  }

  /** Le menu de l'appui long sur une de ses publications (R4) : le même que son « ••• » (app/(app)/publication.tsx). */
  function postActions(post: Post): MenuAction[] {
    const actions: MenuAction[] = [];
    // Épingler sur mon profil (migration 0049) : ses photos seulement ; caché sans 0049.
    if (pinEntryShown(post, true)) {
      const pin = pinActionOf(post) === "pin";
      actions.push({
        key: "pin",
        label: pin ? t.profilePins.pin : t.profilePins.unpin,
        onPress: () =>
          void ownerAction(async () => {
            const { pinnedAt } = await updatePostPin(post.id, pin);
            replacePost(post.id, (current) => ({ ...current, pinnedAt }));
            showToast(pinnedAt === null ? t.profilePins.unpinned : t.profilePins.pinned);
          }, t.profilePins.pinError),
      });
    }
    // Lot F : la visibilité change sans supprimer la publication ; la coche sur le choix en cours (R2).
    actions.push({
      key: "visibility",
      label: t.postDetail.visibilityMenu,
      submenu: PRIVACY_LEVELS.map((level: PrivacyLevel) => ({
        key: level,
        label: t.vaultLabels.privacy[level],
        checked: post.privacy === level,
        onPress: () => {
          if (post.privacy === level) return;
          void ownerAction(async () => {
            const updated = await updatePostPrivacy(post.id, level);
            replacePost(post.id, () => updated);
            showToast(t.postDetail.visibilityChanged(t.vaultLabels.privacy[level]));
          }, t.postDetail.visibilityError);
        },
      })),
    });
    actions.push({
      key: "delete",
      label: t.postDetail.delete,
      systemImage: "trash",
      destructive: true,
      onPress: () =>
        confirmDestructive({
          title: t.postDetail.deleteTitle,
          message: post.type === "purchase" ? t.postDetail.deleteConfirmPurchase : post.type === "wish" ? t.postDetail.deleteConfirmWish : t.postDetail.deleteConfirm,
          confirmLabel: t.postDetail.confirm,
          onConfirm: () =>
            void ownerAction(async () => {
              await deletePost(post.id);
              setLifestylePosts((current) => current.filter((other) => other.id !== post.id));
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
              showToast(t.postDetail.deleted);
              // Le nombre de publications se relit.
              refreshProfile().catch(() => {});
            }, t.postDetail.deleteError),
        }),
    });
    return actions;
  }

  // Retours du build 2 (« ça prend beaucoup trop de place ») : la photo, les
  // compteurs et la rangée Vault · Lifestyle · Envies défilent avec le contenu
  // de chaque onglet, comme sur les réseaux sociaux. En tête de chaque liste
  // (`inset` : la liste a ses propres marges, que l'en-tête annule pour garder
  // toute la largeur). Aucun champ de saisie ici : recréé à chaque affichage, sans risque.
  // Retours du fondateur sur le build 11 (point 9, 17 décembre 2026) : la barre du haut (@pseudo, réglages) défile aussi, en tête
  // de l'en-tête. Quand on tire la liste, elle reste en place et la bande de rechargement s'ouvre dessous (26 décembre 2026,
  // components/pinned-title.tsx). Rien de fixe au-dessus des listes : plus de filet (R32 ne s'applique qu'à une barre fixe). La recherche des
  // Envies (règle « Instagram » du 15 décembre 2026) efface cet en-tête, barre comprise : son champ monte en haut.
  const profileHeader = (inset: boolean) => (
    <View style={inset ? styles.headerInset : styles.headerFull}>
      {/* La roue nue ; l'appui long montre son nom en grand, comme la barre du bas (analyse VoiceOver du 16 décembre 2026). */}
      <PinnedTitle pinned={pinned}>
        <TabRootHeader
          title={profile?.username ?? ""}
          right={<HeaderButton label={t.settings.title} icon={<SettingsIcon tint={color.encre} />} edge="settings" onPress={() => router.push("/settings")} />}
        />
      </PinnedTitle>
      {/* Hors ligne : la capsule ne couvre pas le nom. */}
      <CapsuleRoom atTop={pinned.pin.atTop} />
      <View style={styles.head}>
        <Pressable style={withPressed(styles.avatar)} onPress={() => setPhotoOpen(true)} accessibilityRole="button" accessibilityLabel={t.profile.changeAvatar}>
          <Avatar uri={profile?.avatarUrl} userId={profile?.id ?? ""} displayName={profile?.displayName} username={profile?.username} size={72} />
          <View style={styles.avatarBadge}>
            {profile?.avatarUrl ? <TakePhotoIcon size={14} tint={color.surAction} strokeWidth={BADGE_PHOTO_STROKE} /> : <PlusIcon size={12} tint={color.surAction} strokeWidth={BADGE_PLUS_STROKE} />}
          </View>
        </Pressable>
        <View style={styles.who}>
          <Text style={styles.name} accessibilityRole="header" maxFontSizeMultiplier={wordSafeMaxScale(profile?.displayName ?? "", font.body, whoWidth)}>
            {profile?.displayName}
          </Text>
          {profile?.bio ? (
            <Text style={styles.bio} maxFontSizeMultiplier={wordSafeMaxScale(profile.bio, font.secondary, whoWidth)}>
              {profile.bio}
            </Text>
          ) : null}
          {/* Lien en bio (migration 0049) : le même écran d'avertissement que pour les autres. */}
          <ProfileLink url={profile?.linkUrl} align="start" />
        </View>
      </View>
      {/* Les quatre compteurs, dans l'ordre des onglets, du moins privé au plus privé (retours du build 11, point 11) : le
          nombre d'achats seulement ici, sur son propre profil (décision 5 du Lot Q) ; les deux derniers ouvrent leur liste
          (lot « vie sociale »). Puis « Modifier le profil ». Version 8 : comme dans l'app d'aujourd'hui. */}
      <View style={styles.stats}>
        <ProfileStats
          items={[
            { value: profile?.postsCount ?? 0, label: t.profile.posts, accessibilityLabel: t.profile.postsCount(profile?.postsCount ?? 0) },
            { value: vaultTotal, label: t.profile.purchases, accessibilityLabel: vaultTotal === null ? t.profile.purchases : t.profile.purchasesCount(vaultTotal) },
            {
              value: profile?.followersCount ?? 0,
              label: t.profile.followers,
              accessibilityLabel: t.memberLists.openFollowers(profile?.followersCount ?? 0),
              onPress: () => (profile ? router.push(memberListRoute("followers", profile.id)) : undefined),
              testID: "ouvrir-abonnes",
            },
            {
              value: profile?.followingCount ?? 0,
              label: t.profile.followingCount,
              accessibilityLabel: t.memberLists.openFollowing(profile?.followingCount ?? 0),
              onPress: () => (profile ? router.push(memberListRoute("following", profile.id)) : undefined),
              testID: "ouvrir-abonnements",
            },
          ]}
        />
        <Button variant="secondary" size="compact" fullWidth label={t.editProfile.title} onPress={() => router.push("/edit-profile")} testID="modifier-profil" />
      </View>

      {/* Étagères des amis (refonte) : l'information « Ce que vos amis peuvent voir », tant que vous n'y avez pas répondu.
          Sa marge n'existe que si elle est montrée : sinon, l'en-tête reste celui d'avant. */}
      <FriendShelvesNotice style={styles.noticeWrap} />

      {/* Croquis 34 : pour un nouveau membre, la ligne « Compléter votre profil » (sa photo, puis sa bio), au-dessus des
          onglets ; rien pour un profil complet, ou une fois rangée par sa croix. */}
      <ProfileCompletionRow profile={profile} onAddPhoto={() => setPhotoOpen(true)} onAddBio={() => router.push("/edit-profile")} style={styles.completion} />

      {/* Croquis 34 : les onglets sur toute la largeur, le trait qui glisse sous l'onglet ouvert, le petit toucher de la
          barre du bas (R17) ; une rangée d'onglets pour VoiceOver. Lot « alertes visibles » : une pastille discrète sur
          « Envies » tant qu'il reste des nouveautés non vues. Retours du build 11 (point 11, décision du fondateur du
          16 décembre 2026 : « du moins privé à gauche au plus privé à droite ») : Lifestyle · Mes achats · Envies ;
          l'onglet ouvert d'emblée est le premier, « Lifestyle » (point 49, 17 décembre 2026). */}
      <View style={styles.seg}>
        <ProfileTabs
          label={t.profile.tabsLabel}
          memory="onglets-profil"
          value={segment}
          onChange={chooseSegment}
          testID="onglets-profil"
          options={[
            { value: "lifestyle", label: t.profile.lifestyle },
            { value: "vault", label: t.profile.vault },
            {
              value: "wishlist",
              label: t.wishlist.title,
              accessibilityLabel: news.hasUnseen ? t.wishAlerts.newsTabLabel(t.wishlist.title) : t.wishlist.title,
              badge: news.hasUnseen ? <NoticeDot size={8} testID="pastille-envies" /> : null,
            },
          ]}
        />
      </View>
    </View>
  );

  return (
    <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
      {/* Retours du build 11 (point 9, décision du fondateur du 16 décembre 2026 : un seul indicateur de chargement) :
          la liste de l'onglet ouvert est posée dès le début ; pendant le premier chargement, la bande commune est sous les
          onglets (components/refresh-control.tsx), plus des cases grisées. */}
      {segment === "wishlist" ? (
        <WishlistPanel news={news} header={profileHeader(false)} bottomSpace={tabBarSpace} scrollRef={wishlistList} pinned={pinned} />
      ) : segment === "vault" ? (
        <FirstWave>
        <Pinned.FlatList
          ref={vaultList}
          {...pinned.scrollProps}
          data={vaultRows}
          keyExtractor={(row) => row.map((item) => item.id).join("-")}
          contentContainerStyle={[vaultError || isEmptyVault ? styles.emptyContent : styles.gridContent, bottomSpace]}
          scrollIndicatorInsets={{ bottom: tabBarSpace }}
          refreshControl={<AppRefreshControl pinned={pinned} onRefresh={handleRefresh} />}
          renderItem={({ item: row }) => (
            <View style={[styles.gridRow, { gap: vaultGap }]}>
              {row.map((item) => (
                <View key={item.id} style={{ width: vaultCellWidth }}>
                  <ActionContextMenu actions={vaultActions(item)} width={vaultCellWidth}>
                    {(menu) => (
                      // Croquis 33 « Transitions comme Instagram » (validé le 16 décembre 2026) : la case devait grandir jusqu'à
                      // la grande image de la pièce. Effet COUPÉ (components/zoom-transition.tsx) : le glissement habituel.
                      <ZoomLink href={{ pathname: "/vault-item/[id]", params: { id: item.id } }}>
                      <Pressable
                        {...listRowPress}
                        accessibilityRole="button"
                        accessibilityLabel={[item.title, markOf(item)].filter(Boolean).join(", ")}
                        style={withPressed(styles.pieceButton)}
                        onPress={() => openVaultItem(item)}
                        {...menu}
                      >
                        {/* La tuile « Écrin » des grilles (components/piece-tile.tsx) : 4:5, la pièce entière. */}
                        {item.imageUrl ? (
                          <PieceTile variant="grid" size="card" corner="tileSmall" hdUri={item.imageHdUrl} fallbackUri={item.imageUrl} accessibilityLabel={item.title} edgeColor={item.edgeColor} recyclingKey={item.id} verified={item.verified} />
                        ) : (
                          <View style={styles.vaultThumb}>
                            <ClockIcon size={30} tint={color.encre} />
                          </View>
                        )}
                        <Text style={[styles.pname, { maxWidth: vaultCellWidth }]} numberOfLines={largeText ? 3 : 2} maxFontSizeMultiplier={vaultNameCap}>
                          {item.title}
                        </Text>
                        {/* Vérifié : la marque sur la photo, sans mots (demande du fondateur, 30 décembre 2026 ; avant, version 6 :
                            un état était toujours un mot). Signalé, donc pas encore accepté : les mots seuls, jamais la marque. */}
                        {item.reported && !item.verified ? (
                          <Text style={styles.pstate} maxFontSizeMultiplier={smallestCap(vaultNameCap, wordSafeMaxScale(t.profile.reportedShort, font.caption, vaultCellWidth))}>
                            {t.profile.reportedShort}
                          </Text>
                        ) : null}
                      </Pressable>
                      </ZoomLink>
                    )}
                  </ActionContextMenu>
                </View>
              ))}
            </View>
          )}
          ListHeaderComponent={
            <>
              {profileHeader(!(vaultError || isEmptyVault))}
              {/* La grille déjà là, une relecture ratée : la phrase au-dessus, la grille reste. */}
              {vaultError && items.length > 0 ? <ErrorMessage style={styles.inlineError}>{vaultError}</ErrorMessage> : null}
              {items.length > 0 ? (
                <Pressable onPress={openAddPiece} style={withPressed(styles.addPiece)} accessibilityRole="button" accessibilityLabel={t.profile.addPiece}>
                  <PlusIcon size={16} tint={color.encre} />
                  <Text style={styles.addPieceLabel}>{t.profile.addPiece}</Text>
                </Pressable>
              ) : null}
            </>
          }
          ListEmptyComponent={
            loading ? (
              <FirstLoadPlaceholder maxWidth={PROFILE_GRID_MAX_WIDTH} />
            ) : vaultError ? (
              <View style={[styles.empty, styles.emptyBelowHeader]}>
                <LoadFailure message={vaultError} onRetry={() => void load()} />
              </View>
            ) : (
              <View style={[styles.empty, styles.emptyBelowHeader]}>
                {/* Croquis 26 : une icône fine, un titre, une phrase, UNE action. */}
                <EmptyState
                  icon={<BagCheckIcon size={EMPTY_ICON_SIZE} tint={color.acier} strokeWidth={EMPTY_ICON_STROKE} />}
                  title={t.profile.emptyVaultTitle}
                  message={t.profile.emptyVault}
                  action={{ label: t.profile.addPiece, onPress: openAddPiece }}
                />
              </View>
            )
          }
          onEndReached={() => void handleLoadMoreVault()}
          onEndReachedThreshold={0.4}
          ListFooterComponent={
            vaultLoadingMore ? (
              <LoadingIndicator style={styles.footerLoader} />
            ) : vaultMoreError ? (
              <EmptyState variant="error" message={vaultMoreError} onRetry={() => handleLoadMoreVault(true)} />
            ) : null
          }
          showsVerticalScrollIndicator={false}
          showsHorizontalScrollIndicator={false}
        />
        </FirstWave>
      ) : (
        <Pinned.ScrollView
          ref={lifestyleList}
          {...pinned.scrollProps}
          contentContainerStyle={[isEmptyLifestyle || lifestyleError ? styles.emptyContent : null, bottomSpace]}
          scrollIndicatorInsets={{ bottom: tabBarSpace }}
          refreshControl={<AppRefreshControl pinned={pinned} onRefresh={handleRefresh} />}
          showsVerticalScrollIndicator={false}
          showsHorizontalScrollIndicator={false}
        >
          {profileHeader(false)}
          {loading ? (
            <FirstLoadPlaceholder maxWidth={PROFILE_GRID_MAX_WIDTH} />
          ) : lifestyleError ? (
            <View style={[styles.empty, styles.emptyBelowHeader]}>
              <LoadFailure message={lifestyleError} onRetry={() => void load()} />
            </View>
          ) : isEmptyLifestyle ? (
            <View style={[styles.empty, styles.emptyBelowHeader]}>
              <EmptyState
                icon={<CameraIcon size={EMPTY_ICON_SIZE} tint={color.acier} strokeWidth={EMPTY_ICON_STROKE} />}
                title={t.profile.emptyLifestyle}
                message={t.profile.emptyLifestyleBody}
                action={{ label: t.profile.emptyLifestyleCta, onPress: () => router.push("/post-item/new") }}
              />
            </View>
          ) : (
            <View style={[styles.grid, { columnGap: cellGap, rowGap: cellGap }]}>
              {lifestyleGrid.posts.map((post) => (
                <View key={post.id} style={{ width: cellWidth }}>
                  <ActionContextMenu actions={postActions(post)} width={cellWidth}>
                    {(menu) => (
                      <Pressable
                        {...listRowPress}
                        style={withPressed(styles.thumb)}
                        onPress={() => openPost(post)}
                        {...menu}
                        accessibilityRole="button"
                        // R13 : « plusieurs photos » est dit avec la case (la marque, dedans, n'est jamais atteinte).
                        accessibilityLabel={cellLabel(gridCellLabel(gridPostLabel(post, t.profile.lifestylePhoto), lifestyleGrid.pinnedIds.has(post.id)), hasSeveralPhotos(post))}
                      >
                        {post.mediaUrl === null ? (
                          <ImageUnavailable variant="tile" />
                        ) : post.tryon ? (
                          <TryonThumb post={post} />
                        ) : (
                          <SpotImage
                            size="small"
                            hdUri={post.mediaUrl}
                            fallbackUri={post.mediaThumbUrl ?? post.mediaUrl}
                            style={styles.thumbImage}
                            fit="cover"
                            recyclingKey={post.id}
                            accessibilityLabel={post.caption ?? t.profile.lifestylePhoto}
                          />
                        )}
                        <PhotoEdge corner={radius.tileSmall} />
                        {post.taggedPieces.length > 0 ? (
                          <View style={styles.tagBadge}>
                            <TagIcon size={14} tint={color.surDisque} />
                          </View>
                        ) : null}
                        {/* Plusieurs photos (migration 0047) : une petite marque dans le coin. */}
                        {hasSeveralPhotos(post) ? (
                          <View style={styles.photosMark} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                            <PhotosIcon size={14} tint={color.surDisque} />
                          </View>
                        ) : null}
                        {/* Épinglée (migration 0049) : une punaise dans le coin opposé ;
                            VoiceOver lit « Épinglée » dans le libellé de la case. */}
                        {lifestyleGrid.pinnedIds.has(post.id) ? (
                          <View style={styles.pinMark} testID="marque-epinglee">
                            <PinIcon size={14} tint={color.surDisque} />
                          </View>
                        ) : null}
                      </Pressable>
                    )}
                  </ActionContextMenu>
                </View>
              ))}
            </View>
          )}
        </Pinned.ScrollView>
      )}
      <AvatarPhotoFlow open={photoOpen} onClose={() => setPhotoOpen(false)} />
    </SafeAreaView>
  );
}

/** La pastille de la photo : « + » (12) sans photo, l'appareil (14) avec ; traits de 1,5 et 1,25 pt, dans l'unité de
 * chaque dessin. */
const BADGE_PLUS_STROKE = (1.5 * 24) / 12;
const BADGE_PHOTO_STROKE = (1.25 * 24) / 14;

/** Le nom d'une case de la grille Lifestyle pour VoiceOver : sa légende (et « Épinglée »), puis « plusieurs photos ». */
function cellLabel(label: string, severalPhotos: boolean): string {
  return severalPhotos ? `${label}, ${t.carousel.morePhotos}` : label;
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  // R19 : 16 pt de marge, comme toutes les racines d'onglet.
  head: { paddingHorizontal: space.page, paddingTop: space.sm, flexDirection: "row", gap: space.md, alignItems: "center" },
  avatar: { width: 72, height: 72 },
  avatarBadge: {
    // Un disque de 22 et un anneau de 2 autour, de la couleur de la page.
    position: "absolute",
    bottom: -2,
    right: -2,
    width: 26,
    height: 26,
    borderRadius: radius.full,
    backgroundColor: color.action,
    borderWidth: 2,
    borderColor: color.porcelaine,
    alignItems: "center",
    justifyContent: "center",
  },
  who: { flex: 1 },
  name: { fontSize: font.body, lineHeight: lineHeight.body, fontWeight: weight.semibold, color: color.encre },
  stats: { paddingHorizontal: space.page, paddingTop: space.md, gap: space.cell },
  bio: { fontSize: font.secondary, color: color.encre, marginTop: 2, lineHeight: lineHeight.secondary },
  noticeWrap: { paddingHorizontal: space.page, paddingTop: space.page },
  // Croquis 34 : la ligne « Compléter votre profil » dans les marges de l'écran ; les onglets d'un bord à l'autre.
  completion: { marginHorizontal: space.page, marginTop: space.sm },
  // Avec le vide des onglets : 28 entre ce qui précède et leurs mots.
  seg: { paddingTop: space.md },
  // La pastille des nouveautés des Envies : l'accent, à côté du libellé (ouvert ou non).
  grid: {
    paddingHorizontal: space.page,
    paddingTop: space.md,
    flexDirection: "row",
    flexWrap: "wrap",
    maxWidth: 640,
    alignSelf: "center",
    width: "100%",
  },
  gridContent: {
    paddingHorizontal: space.page,
    paddingTop: space.md,
    maxWidth: 640,
    alignSelf: "center",
    width: "100%",
  },
  gridRow: { flexDirection: "row", marginBottom: space.page },
  footerLoader: { paddingVertical: space.lg },
  emptyContent: { flexGrow: 1 },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", marginTop: -60 },
  // Sous l'en-tête du profil : posé tout de suite sous les onglets, comme Messages et Activité sous leur titre.
  emptyBelowHeader: { marginTop: 0, paddingVertical: space.xl, justifyContent: "flex-start" },
  // L'en-tête du profil en tête d'une liste : même largeur que la grille sur le site.
  headerFull: { width: "100%", maxWidth: 640, alignSelf: "center" },
  // … dans une liste qui a ses marges (Vault) : il les annule, et garde l'écart d'avant sous les onglets.
  headerInset: { marginHorizontal: -space.page, marginTop: -space.md, marginBottom: space.md },
  inlineError: { fontSize: font.secondary, lineHeight: lineHeight.secondary, marginBottom: space.sm },
  // Le dessin de « Nouvelle collection » (components/collections-grid.tsx) : à droite, 44 points sous le doigt sans grandir
  // la ligne, 12 avant la grille.
  addPiece: { alignSelf: "flex-end", maxWidth: "100%", minHeight: size.touchTarget, flexDirection: "row", alignItems: "center", gap: space.sm, marginTop: (lineHeight.secondary - size.touchTarget) / 2, marginBottom: (lineHeight.secondary - size.touchTarget) / 2 + space.cell },
  addPieceLabel: { flexShrink: 1, fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.encre },
  pieceButton: { width: "100%" },
  // Grille « Lifestyle » (photos des membres) : 4:5 comme dans le Fil (version 6), les coins des petites cases.
  thumb: {
    backgroundColor: color.plinthe,
    borderRadius: radius.tileSmall,
    borderCurve: "continuous",
    aspectRatio: 4 / 5,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  thumbImage: { width: "100%", height: "100%" },
  // Vault sans image (et squelette) : la forme de la tuile, sans photo donc sans bande.
  vaultThumb: { backgroundColor: color.plinthe, borderRadius: radius.tileSmall, borderCurve: "continuous", aspectRatio: 4 / 5, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  photosMark: {
    position: "absolute",
    top: 6,
    right: 6,
    width: 22,
    height: 22,
    borderRadius: radius.full,
    backgroundColor: color.disque,
    alignItems: "center",
    justifyContent: "center",
  },
  pinMark: {
    position: "absolute",
    top: 6,
    left: 6,
    width: 22,
    height: 22,
    borderRadius: radius.full,
    backgroundColor: color.disque,
    alignItems: "center",
    justifyContent: "center",
  },
  tagBadge: {
    position: "absolute",
    bottom: 6,
    right: 6,
    width: 22,
    height: 22,
    borderRadius: radius.full,
    backgroundColor: color.disque,
    alignItems: "center",
    justifyContent: "center",
  },
  pname: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.encre, marginTop: space.sm },
  pstate: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
}));
