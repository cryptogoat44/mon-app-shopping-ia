import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, View, useWindowDimensions } from "react-native";
import type { WishlistItem } from "@monapp/shared-types";
import { color, radius, size, space } from "@/theme/tokens";
import { listRowPress, withPressed } from "@/theme/pressed";
import { t } from "@/i18n";
import { fetchWishlist } from "@/lib/api";
import type { AttachedKind } from "@/lib/conversations";
import { loadErrorMessage } from "@/lib/load-error";
import { pieceCaptionLayout } from "@/lib/piece-caption";
import { BookmarkIcon } from "@/components/icons";
import { Button } from "@/components/button";
import { EMPTY_ICON_SIZE, EMPTY_ICON_STROKE, EmptyState } from "@/components/empty-state";
import { ErrorMessage } from "@/components/error-message";
import { LoadFailure } from "@/components/load-failure";
import { PieceCaption } from "@/components/piece-caption";
import { PieceGrid } from "@/components/piece-grid";
import { PieceTile } from "@/components/piece-tile";
import { Skeleton, loadingAccessibility } from "@/components/skeleton";
import { themedStyles } from "@/theme/themed-styles";
import { Sheet } from "@/components/sheet";

/** Une envie choisie pour être jointe à un message : une de vos Envies, ou
 * (lot collections, « En parler ») une envie d'une collection de la personne
 * à qui vous écrivez, dont l'image est la copie de Spotto (ou null). Aussi
 * une proposition d'une de vos recherches (« Envoyer à un ami »), avec sa
 * vignette telle que l'écran Résultat la montrait. */
export interface PickedWish {
  id: string;
  title: string;
  imageUrl: string | null;
  kind?: AttachedKind;
  /** Un essai publié : son image est générée par IA, et l'app l'écrit. */
  tryon?: boolean;
}

// « Joindre une envie » (lot messages) : une de vos Envies, choisie dans la
// liste. Le serveur en copie l'image au moment de l'envoi.
// Charte d'homogénéité (16 décembre 2026 ; croquis 27 « La feuille type » et 26 « Un écran vide », validés par le
// fondateur le même jour) : le titre centré sous la poignée, une ligne de 56 pt par envie (vignette de 40 pt, filet
// entre les lignes), plus de bouton « Fermer » (on tire vers le bas ou on touche le fond). Pendant la lecture, des
// lignes-squelettes ; en échec, la phrase et « Réessayer » ; sans envie, l'écran vide commun.
// Version 6 : on choisit une envie à sa photo, dans la grille commune à deux colonnes ; son nom dessous, sur deux lignes
// au plus.
export function WishPicker({ visible, onClose, onPick }: { visible: boolean; onClose: () => void; onPick: (wish: PickedWish) => void }) {
  const { fontScale } = useWindowDimensions();
  const [items, setItems] = useState<WishlistItem[] | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);
  // Une lecture abandonnée (feuille refermée, « Réessayer » touché) ne remplit plus la liste.
  const [run, setRun] = useState(0);

  const load = useCallback((isCurrent: () => boolean) => {
    setError(null);
    setMoreError(null);
    fetchWishlist()
      .then((page) => {
        if (!isCurrent()) return;
        setItems(page.items);
        setNextCursor(page.nextCursor);
      })
      .catch((e) => {
        if (isCurrent()) setError(loadErrorMessage(e, t.messages.pickerError));
      });
  }, []);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    load(() => !cancelled);
    return () => {
      cancelled = true;
    };
  }, [visible, run, load]);

  async function loadMore() {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    setMoreError(null);
    try {
      const page = await fetchWishlist(nextCursor);
      setItems((current) => [...(current ?? []), ...page.items]);
      setNextCursor(page.nextCursor);
    } catch (e) {
      setMoreError(loadErrorMessage(e, t.messages.pickerError));
    } finally {
      setLoadingMore(false);
    }
  }

  // Build 11 (troisième vague, 15 décembre 2026) : la feuille partagée (components/sheet.tsx) : le voile en fondu, la
  // feuille qui monte, glisser vers le bas pour fermer.
  return (
    <Sheet visible={visible} onClose={onClose} closeLabel={t.messages.pickerClose} style={styles.sheet} title={t.messages.pickerTitle}>
      <ScrollView contentContainerStyle={styles.list} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
        {items === null && error ? (
          <LoadFailure message={error} onRetry={() => setRun((n) => n + 1)} />
        ) : items === null ? (
          // Des cases de la forme des vraies (R25), le temps de la lecture ; pour VoiceOver, un seul élément
          // « Chargement… », occupé (analyse VoiceOver du 16 décembre 2026).
          <View {...loadingAccessibility()} style={styles.grid}>
            <PieceGrid items={["a", "b", "c", "d"]} keyOf={(key) => key} renderCell={() => <Skeleton style={styles.tileSkeleton} />} />
          </View>
        ) : items.length === 0 ? (
          <EmptyState
            icon={<BookmarkIcon size={EMPTY_ICON_SIZE} tint={color.acier} strokeWidth={EMPTY_ICON_STROKE} />}
            title={t.messages.pickerEmptyTitle}
            message={t.messages.pickerEmpty}
          />
        ) : (
          <View style={styles.grid}>
            <PieceGrid
              items={items}
              keyOf={(item) => item.id}
              renderCell={(item, { width, neighbour }) => (
                <Pressable
                  {...listRowPress}
                  onPress={() => onPick({ id: item.id, title: item.title, imageUrl: item.imageUrl })}
                  style={withPressed()}
                  accessibilityRole="button"
                  accessibilityLabel={t.messages.pickWish(item.title)}
                >
                  <PieceTile variant="grid" corner="tile" size="card" hdUri={item.imageHdUrl} fallbackUri={item.imageUrl} />
                  <PieceCaption text={{ name: item.title }} layout={pieceCaptionLayout({ name: item.title }, neighbour ? { name: neighbour.title } : null, width, fontScale)} />
                </Pressable>
              )}
            />
          </View>
        )}
        {moreError ? <ErrorMessage style={styles.moreError}>{moreError}</ErrorMessage> : null}
        {items !== null && nextCursor ? (
          <Button variant="tertiary" label={t.messages.pickerLoadMore} onPress={loadMore} loading={loadingMore} style={styles.more} />
        ) : null}
      </ScrollView>
    </Sheet>
  );
}

const styles = themedStyles(() => ({
  sheet: { maxHeight: "75%", width: "100%", maxWidth: size.contentMaxWidth, alignSelf: "center" },
  list: { paddingBottom: space.lg },
  grid: { paddingHorizontal: space.page, paddingTop: space.sm },
  tileSkeleton: { aspectRatio: 4 / 5, borderRadius: radius.tile },
  moreError: { marginTop: space.sm, paddingHorizontal: space.page },
  more: { alignSelf: "center", marginTop: space.xs },
}));
