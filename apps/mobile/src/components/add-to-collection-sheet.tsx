import { useEffect, useState } from "react";
import { AccessibilityInfo, Platform, ScrollView, Text, View, useWindowDimensions } from "react-native";
import * as Haptics from "expo-haptics";
import type { CollectionSummary } from "@monapp/shared-types";
import { color, font, lineHeight, size, space } from "@/theme/tokens";
import { t } from "@/i18n";
import { ApiError, fetchCollections, fetchWishCollections, setWishCollections } from "@/lib/api";
import { selectionChanged, toggleSelection } from "@/lib/collections";
import { loadErrorMessage } from "@/lib/load-error";
import { useToast, useToastKeepClear } from "@/lib/toast-context";
import { useAuth } from "@/lib/auth-context";
import { showsWishes } from "@/lib/friend-shelves";
import { Button } from "@/components/button";
import { CollectionWriteBar } from "@/components/collection-name-sheet";
import { EmptyState } from "@/components/empty-state";
import { ErrorMessage } from "@/components/error-message";
import { PlusIcon, iconEdge } from "@/components/icons";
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
// Pendant la lecture, des lignes-squelettes (R25) ; un échec, l'état d'erreur commun avec « Réessayer » (R16).
// Retour du fondateur sur le build 15 (point 9 ; croquis validé le 28 décembre 2026) : « Nouvelle collection » n'ouvre plus une
// seconde feuille par-dessus celle-ci ; la même feuille devient la barre où l'on écrit, puis revient à la liste.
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
    setCreating(false);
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

  // Qui verra l'envie : toujours en vue sous la liste ; en très grand texte, elles défilent avec elle.
  const { fontScale } = useWindowDimensions();
  const largeText = fontScale > 1.4;
  const hints = (
    <>
      <Text style={styles.hint}>{t.collections.sheetHint}</Text>
      {showsWishes(profile) ? (
        <Text style={styles.hint} testID="collection-privee-hors-etagere">
          {t.collections.privateNotOnShelf}
        </Text>
      ) : null}
    </>
  );

  // Build 11 (troisième vague, 15 décembre 2026) : la feuille partagée (components/sheet.tsx) : le voile en fondu, la
  // feuille qui monte, glisser vers le bas pour fermer.
  return (
    <Sheet
      visible={visible}
      // Pendant l'écriture d'un nom, tirer la feuille ou toucher le fond ramène à la liste (les coches restent) ; la feuille
      // elle-même ne descend que depuis la liste.
      onClose={creating ? () => setCreating(false) : onClose}
      closeViaVisible={creating}
      closeLabel={creating ? t.common.back : t.collections.close}
      dismissible={!saving}
      avoidKeyboard
      style={largeText ? styles.sheetTall : styles.sheet}
      title={creating ? t.collections.newCollection : t.collections.sheetTitle}
      footer={
        creating ? undefined : (
          // R10 : le message flottant passe au-dessus de ce bouton, jamais dessus.
          <View ref={keepToastClear}>
            <Button label={t.collections.sheetDone} onPress={handleDone} loading={saving} disabled={collections === null} fullWidth testID="valider-collections" />
          </View>
        )
      }
    >
      {creating ? (
        <CollectionWriteBar
          onSaving={setSaving}
          onCreated={(collection) => {
            // La nouvelle collection est cochée d'office : la liste le montre, plus de message par-dessus ; VoiceOver l'entend.
            setCollections((current) => [...(current ?? []), collection]);
            setSelected((current) => [...current, collection.id]);
            setCreating(false);
            if (Platform.OS !== "web") AccessibilityInfo.announceForAccessibility(t.collections.created);
          }}
        />
      ) : (
        <>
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
                        detail={shared ? t.collections.sharedBadge : undefined}
                      />
                    );
                  })}
                  <SheetRow
                    label={t.collections.newCollection}
                    onPress={() => setCreating(true)}
                    disabled={saving}
                    leading={
                      <View style={styles.plus}>
                        <PlusIcon size={16} tint={color.encre} />
                      </View>
                    }
                    testID="nouvelle-collection"
                  />
                </SheetRows>
              </>
            )}
            {largeText ? hints : null}
          </ScrollView>
          {largeText ? null : hints}
          {error ? <ErrorMessage style={styles.error}>{error}</ErrorMessage> : null}
        </>
      )}
    </Sheet>
  );
}

const styles = themedStyles(() => ({
  sheet: { maxHeight: "80%" },
  // Texte très agrandi : la feuille monte plus haut, la liste montre plusieurs collections.
  sheetTall: { maxHeight: "90%" },
  hint: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption, paddingHorizontal: space.page, marginTop: space.sm },
  list: { flexGrow: 0 },
  // Le « + » commence sur la marge par son dessin, comme les noms du dessus.
  plus: { marginLeft: -iconEdge("plus", 16, "left") },
  error: { fontSize: font.secondary, lineHeight: lineHeight.secondary, paddingHorizontal: space.page, marginTop: space.sm, textAlign: "center" },
  empty: { fontSize: font.secondary, color: color.acier, lineHeight: lineHeight.secondary, paddingHorizontal: space.page, marginBottom: space.sm },
  skeletonRow: { minHeight: size.sheetRow, paddingHorizontal: space.page, justifyContent: "center" },
  skeletonLabel: { width: "45%", height: 14 },
}));
