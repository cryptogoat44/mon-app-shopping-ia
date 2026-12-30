import { useCallback, useEffect, useRef, useState } from "react";
import { Platform, Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { color, font, lineHeight, radius, size, space } from "@/theme/tokens";
import { listRowPress, withPressed } from "@/theme/pressed";
import { getActiveLocale, t } from "@/i18n";
import { fetchUserVault, fetchUserWishlist } from "@/lib/api";
import { afterSheetClose } from "@/lib/after-sheet-close";
import { sharedItemImage, sharedItemPrice } from "@/lib/collections";
import { loadErrorMessage } from "@/lib/load-error";
import { openMerchantLink } from "@/lib/merchant-links";
import type { MenuAction } from "@/lib/native-menus";
import type { RefreshOutcome } from "@/lib/refresh-band";
import { useGoneListing } from "@/lib/use-gone-listing";
import { friendShelfDetails, shelfCellImageSize, shelfCellLabel, type ShelfItem, type ShelfKind } from "@/lib/friend-shelves";

export type { ShelfItem } from "@/lib/friend-shelves";
import { ActionContextMenu } from "@/components/action-menu";
import { PROFILE_GRID_MAX_WIDTH } from "@/lib/cell-width";
import { pieceSmallCellWidth } from "@/lib/piece-grid";
import { ImageUnavailable } from "@/components/image-unavailable";
import { GoneListing } from "@/components/gone-listing";
import { MerchantLinkButton } from "@/components/merchant-link-button";
import { PieceTile } from "@/components/piece-tile";
import { RewardQuestionHost } from "@/components/reward-question";
import { themedStyles } from "@/theme/themed-styles";
import { Sheet, useSheetContent } from "@/components/sheet";

// Étagères des amis (lot « étagères des amis », migration 0058) : les Envies
// et le Vault d'un ami, en lecture seule, sur son profil. Ni « Garder », ni
// cloche, ni « Envoyer » : seulement voir, et « Voir chez … » pour une envie.
// Les images des envies sont toujours la copie faite par Spotto (jamais
// l'adresse du marchand) ; celles du Vault, l'image que la pièce affiche
// (en deux temps, comme la grille du Vault de son propriétaire).
// Raccord avec la nouvelle interface : chaque pièce passe par la tuile
// « Écrin » de toute l'app (components/piece-tile.tsx) — 4:5, coins doux,
// filet en thème clair —, en grille dans les cases, en grand dans la feuille
// (sans zoom ni pleine définition : ce n'est pas une fiche de pièce). Pas de
// couleur des bords : la réponse d'une étagère ne la porte pas, et le serveur
// ne lance pour un ami aucune mesure ni recherche de grande image (rien de
// plus n'est téléchargé, aucune boutique n'apprend rien) ; le fond flou de la
// tuile la remplace.


export interface FriendShelfState {
  items: ShelfItem[];
  status: "idle" | "loading" | "ready" | "error";
  error: string | null;
  loadingMore: boolean;
  moreError: string | null;
  reload: () => void;
  /** Tirer pour rafraîchir : relue sans rien effacer de ce qui est affiché, même en échec. */
  refresh: () => Promise<RefreshOutcome>;
  loadMore: () => void;
  retryMore: () => void;
}

/** Une étagère d'un ami : lue seulement quand `active` (l'onglet est ouvert,
 * donc annoncé par le serveur) — jamais avant. Relue quand `refreshKey`
 * change (abonnement modifié). */
export function useFriendShelf(userId: string, kind: ShelfKind, active: boolean, refreshKey: string): FriendShelfState {
  const [items, setItems] = useState<ShelfItem[]>([]);
  const [status, setStatus] = useState<FriendShelfState["status"]>("idle");
  const [error, setError] = useState<string | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);
  const generation = useRef(0);

  const fetchPage = useCallback(
    async (from: string | null): Promise<{ items: ShelfItem[]; nextCursor: string | null }> => {
      if (kind === "wishes") {
        const page = await fetchUserWishlist(userId, from);
        return { items: page.items.map((item) => ({ kind: "wishes" as const, item })), nextCursor: page.nextCursor };
      }
      const page = await fetchUserVault(userId, from);
      return { items: page.items.map((item) => ({ kind: "vault" as const, item })), nextCursor: page.nextCursor };
    },
    [kind, userId],
  );

  const reload = useCallback(() => {
    const mine = ++generation.current;
    setStatus("loading");
    setError(null);
    setMoreError(null);
    fetchPage(null)
      .then((page) => {
        if (mine !== generation.current) return;
        setItems(page.items);
        setCursor(page.nextCursor);
        setStatus("ready");
      })
      .catch((e) => {
        if (mine !== generation.current) return;
        setError(loadErrorMessage(e, t.friendShelves.loadError));
        setStatus("error");
      });
  }, [fetchPage]);

  const refresh = useCallback((): Promise<RefreshOutcome> => {
    const mine = ++generation.current;
    setLoadingMore(false);
    return fetchPage(null)
      .then((page) => {
        if (mine !== generation.current) return "failed" as const;
        setItems(page.items);
        setCursor(page.nextCursor);
        setError(null);
        setMoreError(null);
        setStatus("ready");
        return "done" as const;
      })
      .catch(() => "failed" as const);
  }, [fetchPage]);

  useEffect(() => {
    if (!active) {
      generation.current += 1;
      setItems([]);
      setCursor(null);
      setStatus("idle");
      return;
    }
    reload();
  }, [active, reload, refreshKey]);

  // `retry` : seulement le bouton « Réessayer ». Après une erreur, la fin de
  // liste (onEndReached) ne relance plus rien toute seule.
  const fetchMore = useCallback((retry: boolean) => {
    if (!active || !cursor || loadingMore || status !== "ready") return;
    if (moreError !== null && !retry) return;
    const mine = generation.current;
    setLoadingMore(true);
    setMoreError(null);
    fetchPage(cursor)
      .then((page) => {
        if (mine !== generation.current) return;
        setItems((current) => [...current, ...page.items]);
        setCursor(page.nextCursor);
      })
      .catch((e) => {
        if (mine === generation.current) setMoreError(loadErrorMessage(e, t.friendShelves.loadMoreError));
      })
      .finally(() => {
        if (mine === generation.current) setLoadingMore(false);
      });
  }, [active, cursor, fetchPage, loadingMore, moreError, status]);

  const loadMore = useCallback(() => fetchMore(false), [fetchMore]);
  const retryMore = useCallback(() => fetchMore(true), [fetchMore]);

  return { items, status, error, loadingMore, moreError, reload, refresh, loadMore, retryMore };
}

/** Une case de la grille (3 par rangée) : la tuile de grille seule ; le nom est dans le libellé.
 * Charte d'homogénéité (16 décembre 2026, règle R4) : l'appui long ouvre le menu contextuel d'iOS avec ce qu'on peut
 * faire de la case (lecture seule) : « Ouvrir », et pour une envie, sur l'iPhone, « Voir chez … » (la mention « lien
 * affilié » dans le libellé, comme le bouton de la feuille ; le site garde le bouton de la feuille, qui ouvre la
 * boutique dans le geste même, sans être pris pour une fenêtre indésirable). VoiceOver a les mêmes actions. */
export function FriendShelfCell({ entry, onOpen }: { entry: ShelfItem; onOpen: (entry: ShelfItem) => void }) {
  const thumb = entry.kind === "wishes" ? sharedItemImage(entry.item) : entry.item.imageUrl;
  const hd = entry.kind === "wishes" ? entry.item.imageUrl : (entry.item.imageHdUrl ?? entry.item.imageUrl);
  // Retours du build 12 dans le simulateur (point 41, 17 décembre 2026) : la largeur de la case (trois colonnes, le
  // profil d'un ami : lib/piece-grid.ts), calculée et donnée au menu d'appui long d'iOS dès le premier rendu.
  const { width: windowWidth } = useWindowDimensions();
  const cellWidth = pieceSmallCellWidth(windowWidth, PROFILE_GRID_MAX_WIDTH);
  return (
    <View style={{ width: cellWidth }}>
      <ActionContextMenu actions={shelfCellActions(entry, onOpen)} width={cellWidth}>
        {(menu) => (
          <Pressable {...listRowPress} onPress={() => onOpen(entry)} {...menu} style={withPressed()} accessibilityRole="button" accessibilityLabel={shelfCellLabel(entry)} testID={`etagere-${entry.kind}-${entry.item.id}`}>
            {thumb === null ? (
              <View style={styles.cellEmpty}>
                <ImageUnavailable variant="tile" accessible={false} />
              </View>
            ) : (
              <PieceTile variant="grid" size={shelfCellImageSize(entry.kind)} corner="tileSmall" hdUri={hd} fallbackUri={thumb} recyclingKey={`${entry.kind}-${entry.item.id}`} verified={entry.kind === "vault" && entry.item.verified === true} />
            )}
          </Pressable>
        )}
      </ActionContextMenu>
    </View>
  );
}

/** Les actions de l'appui long sur une case (lecture seule : rien ne se garde ni ne se modifie ici). */
function shelfCellActions(entry: ShelfItem, onOpen: (entry: ShelfItem) => void): MenuAction[] {
  const actions: MenuAction[] = [{ key: "open", label: t.friendShelves.open, onPress: () => onOpen(entry) }];
  if (Platform.OS === "ios" && entry.kind === "wishes" && entry.item.merchantUrl) {
    const url = entry.item.merchantUrl;
    const label = t.merchant.viewAt(entry.item.merchantName);
    actions.push({
      key: "shop",
      label: entry.item.isAffiliate ? `${label} ${t.wishlistItem.affiliateMention}` : label,
      systemImage: "link",
      // Le même passage que le bouton de la feuille (même contexte, aucune proposition d'origine pour un ami).
      onPress: () => void openMerchantLink({ matchId: null, url, context: "received", pieceUrl: entry.item.directUrl }),
    });
  }
  return actions;
}

/** La petite feuille d'une case : l'image en grand, le nom, puis le prix et
 * « Voir chez … » (envie) ou la catégorie (pièce du Vault), et ce que le
 * membre voit lui-même (refonte) : son alerte de prix et ses collections
 * « Mes amis » (envie), la date d'ajout et « Achat vérifié » (Vault). Lecture
 * seule : rien ne se modifie, ne se garde ni ne s'allume ici. */
export function FriendShelfSheet({ entry: opened, onClose }: { entry: ShelfItem | null; onClose: () => void }) {
  // Build 11 (troisième vague) : la case reste affichée pendant que la feuille redescend (components/sheet.tsx).
  const entry = useSheetContent(opened);
  // Retour du fondateur (30 décembre 2026) : l'annonce d'une amie, retirée par la boutique. Dit sur cet écran seulement.
  const gone = useGoneListing(entry?.kind === "wishes" ? (entry.item.directUrl ?? entry.item.merchantUrl) : null);
  // La recherche s'ouvre une fois la feuille partie : une fenêtre qui se ferme en retiendrait une autre.
  const [after] = useState(() => afterSheetClose(Platform.OS === "web"));
  useEffect(() => () => after.cancel(), [after]);
  if (!entry) return null;
  const large = entry.kind === "wishes" ? (entry.item.imageUrl ?? entry.item.imageThumbUrl) : (entry.item.imageHdUrl ?? entry.item.imageUrl);
  const small = entry.kind === "wishes" ? sharedItemImage(entry.item) : entry.item.imageUrl;
  const price = entry.kind === "wishes" ? sharedItemPrice(entry.item, getActiveLocale()) : null;
  // La boutique est dans le bouton « Voir chez … » ; sans lien, elle s'écrit avec le prix.
  const meta = entry.kind === "wishes" ? [entry.item.merchantUrl ? null : entry.item.merchantName, price].filter(Boolean).join(", ") : (t.vaultLabels.categories[entry.item.category] ?? t.vaultLabels.categories.other);
  const details = friendShelfDetails(entry, getActiveLocale());
  // Build 11 (troisième vague, 15 décembre 2026) : la feuille partagée (components/sheet.tsx) : le voile en fondu, la
  // feuille qui monte, glisser vers le bas pour fermer.
  // Charte d'homogénéité (croquis 27 « La feuille type », validé par le fondateur le 16 décembre 2026) : le nom de la
  // pièce en titre de la feuille (centré, 17 pt), et plus de bouton « Fermer » : on tire vers le bas ou on touche le fond.
  return (
    // `nested` : « Voir chez … » peut poser la question du lien affilié, par-dessus cette feuille.
    <Sheet visible={opened !== null} onClose={onClose} onDismiss={() => after.flush()} closeLabel={t.friendShelves.close} testID="feuille-etagere" style={styles.sheet} title={entry.item.title} nested={<RewardQuestionHost />}>
      <ScrollView contentContainerStyle={styles.sheetContent} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
        {small === null || large === null ? (
          <ImageUnavailable variant="frame" />
        ) : (
          <PieceTile variant="hero" size="large" hdUri={large} fallbackUri={small} accessibilityLabel={entry.item.title} style={styles.image} verified={entry.kind === "vault" && entry.item.verified === true} />
        )}
        {meta ? <Text style={styles.meta}>{meta}</Text> : null}
        {details.map((line) => (
          <Text key={line} style={styles.meta}>
            {line}
          </Text>
        ))}
        {gone ? (
          <GoneListing
            photos={[large, small]}
            onReady={(open) => {
              after.schedule(open);
              onClose();
            }}
          />
        ) : null}
        {/* La mention « Lien affilié » est affichée par le bouton lui-même. */}
        {entry.kind === "wishes" && entry.item.merchantUrl ? (
          <MerchantLinkButton url={entry.item.merchantUrl} pieceUrl={entry.item.directUrl} merchantName={entry.item.merchantName} matchId={null} context="received" isAffiliate={entry.item.isAffiliate} primary={!gone} externalIcon />
        ) : null}
      </ScrollView>
    </Sheet>
  );
}

const styles = themedStyles(() => ({
  // Case sans image : la place de la tuile, « Image indisponible » sur le fond des pièces.
  cellEmpty: { width: "100%", aspectRatio: 4 / 5, borderRadius: radius.tileSmall, borderCurve: "continuous", overflow: "hidden" },
  sheet: {
    maxHeight: "85%",
    flexShrink: 1,
    width: "100%",
    maxWidth: size.contentMaxWidth,
    alignSelf: "center",
  },
  sheetContent: { paddingHorizontal: space.page, paddingBottom: space.xl, gap: space.sm },
  image: { maxWidth: size.contentMaxWidth, alignSelf: "center" },
  meta: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier },
}));
