import { useCallback, useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import type { WishlistItem } from "@monapp/shared-types";
import { color, radius, size, space } from "@/theme/tokens";
import { t } from "@/i18n";
import { fetchWishlist } from "@/lib/api";
import type { AttachedKind } from "@/lib/conversations";
import { loadErrorMessage } from "@/lib/load-error";
import { BookmarkIcon } from "@/components/icons";
import { Button } from "@/components/button";
import { EMPTY_ICON_SIZE, EMPTY_ICON_STROKE, EmptyState } from "@/components/empty-state";
import { ErrorMessage } from "@/components/error-message";
import { LoadFailure } from "@/components/load-failure";
import { Skeleton, loadingAccessibility } from "@/components/skeleton";
import { SpotImage } from "@/components/spot-image";
import { themedStyles } from "@/theme/themed-styles";
import { Sheet, SheetRow, SheetRows } from "@/components/sheet";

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
}

// « Joindre une envie » (lot messages) : une de vos Envies, choisie dans la
// liste. Le serveur en copie l'image au moment de l'envoi.
// Charte d'homogénéité (16 décembre 2026 ; croquis 27 « La feuille type » et 26 « Un écran vide », validés par le
// fondateur le même jour) : le titre centré sous la poignée, une ligne de 56 pt par envie (vignette de 40 pt, filet
// entre les lignes), plus de bouton « Fermer » (on tire vers le bas ou on touche le fond). Pendant la lecture, des
// lignes-squelettes ; en échec, la phrase et « Réessayer » ; sans envie, l'écran vide commun.
export function WishPicker({ visible, onClose, onPick }: { visible: boolean; onClose: () => void; onPick: (wish: PickedWish) => void }) {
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
          // Des lignes de la forme des vraies (R25), le temps de la lecture ; pour VoiceOver, un seul élément
          // « Chargement… », occupé (analyse VoiceOver du 16 décembre 2026).
          <View {...loadingAccessibility()}>
            {[0, 1, 2].map((i) => (
              <View key={i} style={styles.skeletonRow}>
                <Skeleton style={styles.thumb} />
                <Skeleton style={styles.skeletonText} />
              </View>
            ))}
          </View>
        ) : items.length === 0 ? (
          <EmptyState
            icon={<BookmarkIcon size={EMPTY_ICON_SIZE} tint={color.acier} strokeWidth={EMPTY_ICON_STROKE} />}
            title={t.messages.pickerEmptyTitle}
            message={t.messages.pickerEmpty}
          />
        ) : (
          <SheetRows>
            {items.map((item) => (
              <SheetRow
                key={item.id}
                label={item.title}
                onPress={() => onPick({ id: item.id, title: item.title, imageUrl: item.imageUrl })}
                accessibilityLabel={t.messages.pickWish(item.title)}
                leading={
                  <View style={styles.thumb}>
                    <SpotImage hdUri={item.imageHdUrl} fallbackUri={item.imageUrl} style={styles.fill} fit="cover" size="small" />
                  </View>
                }
              />
            ))}
          </SheetRows>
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
  // Croquis 27 : la vignette de 40 pt d'une ligne de feuille, au rayon des vignettes (R27).
  thumb: { width: 40, height: 40, borderRadius: radius.thumb, borderCurve: "continuous", overflow: "hidden", backgroundColor: color.plinthe },
  fill: { width: "100%", height: "100%" },
  skeletonRow: { minHeight: size.sheetRow, flexDirection: "row", alignItems: "center", gap: space.sm + space.xs, paddingHorizontal: space.page },
  skeletonText: { width: "55%", height: 13 },
  moreError: { marginTop: space.sm, paddingHorizontal: space.page },
  more: { alignSelf: "center", marginTop: space.xs },
}));
