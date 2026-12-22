import { useEffect, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import * as Haptics from "expo-haptics";
import type { CollectionSummary } from "@monapp/shared-types";
import { color, font, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { t } from "@/i18n";
import { ApiError, fetchCollections, fetchWishCollections, setWishCollections } from "@/lib/api";
import { selectionChanged, toggleSelection } from "@/lib/collections";
import { loadErrorMessage } from "@/lib/load-error";
import { useToast, useToastKeepClear } from "@/lib/toast-context";
import { useAuth } from "@/lib/auth-context";
import { showsWishes } from "@/lib/friend-shelves";
import { Button } from "@/components/button";
import { CollectionNameSheet } from "@/components/collection-name-sheet";
import { EmptyState } from "@/components/empty-state";
import { ErrorMessage } from "@/components/error-message";
import { PlusIcon } from "@/components/icons";
import { Skeleton } from "@/components/skeleton";
import { themedStyles } from "@/theme/themed-styles";
import { Sheet, SheetRow, SheetRows } from "@/components/sheet";

// « Ajouter à une collection » (lot collections), depuis une envie : ses
// collections, à cocher (une envie peut être dans plusieurs), et « Nouvelle
// collection ». Les collections marquées « Amis » sont visibles par ses amis.
// Étagères des amis (refonte) : quand « Montrer mes Envies à mes amis » est
// allumé, une phrase dit qu'une envie rangée dans une collection « Privée »
// n'est pas dans les Envies que voient ses amis (une nouvelle collection est
// « Privée » au départ).
// Charte d'homogénéité (croquis 27 « La feuille type », validé par le fondateur le 16 décembre 2026, qui dessine
// justement cette feuille : « poignée, titre centré (17 pt), lignes de 56 pt séparées par un filet, au plus UN bouton
// principal en bas. Pas de bouton « Fermer » ») : le titre de la feuille ; une ligne commune par collection, la coche
// à droite quand l'envie y est (une case à cocher pour VoiceOver) ; « Nouvelle collection » en dernière ligne ; « OK »,
// le bouton principal commun, en bas (« Annuler » disparaît : glisser la feuille ou toucher le fond ne change rien).
// Pendant la lecture, des lignes-squelettes (R25) ; un échec, l'état d'erreur commun avec « Réessayer » (R16). Le
// message « Collection créée » ne couvre jamais « OK » (R10).
export function AddToCollectionSheet({ wishId, visible, onClose }: { wishId: string; visible: boolean; onClose: () => void }) {
  const { showToast } = useToast();
  const keepToastClear = useToastKeepClear();
  const { profile } = useAuth();
  const [collections, setCollections] = useState<CollectionSummary[] | null>(null);
  const [initial, setInitial] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [creating, setCreating] = useState(false);
  // « Réessayer » relance la lecture.
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    setCollections(null);
    setLoadError(null);
    setError(null);
    Promise.all([fetchCollections(), fetchWishCollections(wishId)])
      .then(([all, ids]) => {
        if (cancelled) return;
        setCollections(all);
        setInitial(ids);
        setSelected(ids);
      })
      .catch((e) => {
        if (!cancelled) setLoadError(loadErrorMessage(e, t.collections.loadError));
      });
    return () => {
      cancelled = true;
    };
  }, [visible, wishId, attempt]);

  async function handleDone() {
    if (!selectionChanged(initial, selected)) {
      onClose();
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await setWishCollections(wishId, selected);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      showToast(t.collections.saved);
      onClose();
    } catch (e) {
      // Les cases cochées restent (R28) : « OK » réessaie.
      setError(e instanceof ApiError ? e.message : t.collections.saveError);
    } finally {
      setSaving(false);
    }
  }

  // Build 11 (troisième vague, 15 décembre 2026) : la feuille partagée (components/sheet.tsx) : le voile en fondu, la
  // feuille qui monte, glisser vers le bas pour fermer.
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      closeLabel={t.collections.close}
      dismissible={!saving}
      style={styles.sheet}
      title={t.collections.sheetTitle}
      footer={
        // R10 : le message flottant passe au-dessus de ce bouton, jamais dessus.
        <View ref={keepToastClear}>
          <Button label={t.collections.sheetDone} onPress={handleDone} loading={saving} disabled={collections === null} fullWidth testID="valider-collections" />
        </View>
      }
      nested={
        <CollectionNameSheet
          visible={creating}
          onClose={() => setCreating(false)}
          onCreated={(collection) => {
            // La nouvelle collection est cochée d'office.
            setCollections((current) => [...(current ?? []), collection]);
            setSelected((current) => [...current, collection.id]);
            setCreating(false);
            showToast(t.collections.created);
          }}
        />
      }
    >
      <Text style={styles.hint}>{t.collections.sheetHint}</Text>
      {showsWishes(profile) ? (
        <Text style={styles.hint} testID="collection-privee-hors-etagere">
          {t.collections.privateNotOnShelf}
        </Text>
      ) : null}
      <ScrollView style={styles.list} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
        {loadError ? (
          <EmptyState variant="error" message={loadError} onRetry={() => setAttempt((count) => count + 1)} />
        ) : collections === null ? (
          // La forme des lignes à venir (R25), jamais une roue seule.
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {[0, 1, 2].map((index) => (
              <View key={index} style={styles.skeletonRow}>
                <Skeleton style={styles.skeletonLabel} />
              </View>
            ))}
          </View>
        ) : (
          <>
            {collections.length === 0 ? <Text style={styles.empty}>{t.collections.sheetEmpty}</Text> : null}
            <SheetRows>
              {collections.map((collection) => {
                const checked = selected.includes(collection.id);
                const shared = collection.visibility === "friends";
                return (
                  <SheetRow
                    key={collection.id}
                    label={collection.name}
                    onPress={() => setSelected((current) => toggleSelection(current, collection.id))}
                    disabled={saving}
                    checked={checked}
                    accessibilityRole="checkbox"
                    accessibilityLabel={t.collections.chipLabel(collection.name, shared)}
                    trailing={shared ? <Text style={styles.badge}>{t.collections.sharedBadge}</Text> : undefined}
                  />
                );
              })}
              <SheetRow
                label={t.collections.newCollection}
                onPress={() => setCreating(true)}
                disabled={saving}
                leading={
                  // Croquis 27 : la case en pointillés et son « + ».
                  <View style={styles.plus}>
                    <PlusIcon size={18} tint={color.acier} />
                  </View>
                }
                testID="nouvelle-collection"
              />
            </SheetRows>
          </>
        )}
      </ScrollView>
      {error ? <ErrorMessage style={styles.error}>{error}</ErrorMessage> : null}
    </Sheet>
  );
}

const styles = themedStyles(() => ({
  sheet: { maxHeight: "80%" },
  hint: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption, paddingHorizontal: space.page, textAlign: "center", marginBottom: space.sm },
  list: { flexGrow: 0 },
  error: { fontSize: font.secondary, lineHeight: lineHeight.secondary, paddingHorizontal: space.page, marginTop: space.sm, textAlign: "center" },
  empty: { fontSize: font.secondary, color: color.acier, lineHeight: lineHeight.secondary, paddingHorizontal: space.page, marginBottom: space.sm },
  skeletonRow: { minHeight: size.sheetRow, paddingHorizontal: space.page, justifyContent: "center" },
  skeletonLabel: { width: "45%", height: 14 },
  badge: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.vert, fontWeight: weight.semibold },
  plus: { width: 40, height: 40, borderRadius: radius.thumb, borderCurve: "continuous", borderWidth: 1, borderStyle: "dashed", borderColor: color.filet, alignItems: "center", justifyContent: "center" },
}));
