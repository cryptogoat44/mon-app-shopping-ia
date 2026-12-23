import { useEffect, useRef, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import * as Haptics from "expo-haptics";
import type { CollectionSummary, CollectionVisibility } from "@monapp/shared-types";
import { color, font, lineHeight, space, weight } from "@/theme/tokens";
import { t } from "@/i18n";
import { ApiError, deleteCollection, updateCollection } from "@/lib/api";
import { canSaveName, cleanCollectionName, collectionState, needsShareConfirmation, shareBlockedByModeration, visibilityOptions } from "@/lib/collections";
import { confirmDestructive } from "@/lib/confirm";
import { useToast } from "@/lib/toast-context";
import { useAccessibilityFocus } from "@/lib/accessibility";
import { Button } from "@/components/button";
import { CollectionNameField } from "@/components/collection-name-sheet";
import { ErrorMessage } from "@/components/error-message";
import { themedStyles } from "@/theme/themed-styles";
import { Sheet, SheetRow, SheetRows, useSheetContent } from "@/components/sheet";

// « Gérer » une collection (lot collections) : la renommer, choisir qui la
// voit (« Privée » par défaut, ou « Mes amis » après une confirmation qui dit
// ce que les amis verront), ou la supprimer (ses envies restent). Lot
// modération des collections : masquée par la modération, elle le dit, et
// « Mes amis » est refusé (le serveur le refuse aussi) ; « Privée » reste
// possible.
// Charte d'homogénéité (16 décembre 2026 ; décision du fondateur : « une application homogène, élégante… ») :
// - la feuille type (croquis 27) : son titre centré ; plus de bouton « Fermer » (glisser vers le bas, ou
//   toucher le fond) ;
// - le champ commun (R8), et « Enregistrer » dès que le nom a changé ; version 6 : « Qui la voit » en deux lignes de
//   feuille, la coche sur ce que le serveur sait ; plus de pastilles ni d'encadré ;
// - « Supprimer la collection » demande d'abord, au centre (R3 : la question, une ligne, « Annuler » et « Supprimer »
//   en rouge) ; seule l'alerte supprime ;
// - le petit « succès » d'iOS quand c'est enregistré ou supprimé, comme pour « qui la voit » (R17).
// « Montrer à mes amis » garde sa confirmation dans la feuille : elle dit précisément ce que les amis verront (pas une
// action qui détruit, R3 ne la couvre pas ; aucun croquis ne la redessine), avec les boutons communs.
export function CollectionSettingsSheet({
  collection,
  onClose,
  onChanged,
  onDeleted,
}: {
  collection: CollectionSummary | null;
  onClose: () => void;
  onChanged: (collection: CollectionSummary) => void;
  onDeleted: (id: string) => void;
}) {
  const { showToast } = useToast();
  const [name, setName] = useState("");
  // Ce qui part au serveur (une chose à la fois) : son bouton tourne, les autres attendent.
  const [running, setRunning] = useState<"rename" | "visibility" | "delete" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmShare, setConfirmShare] = useState(false);
  const busy = running !== null;
  // La question « Partager avec vos amis ? » paraît sur place : le rôle « alerte » ne dit rien sur l'iPhone ; le curseur
  // de VoiceOver va sur elle (analyse VoiceOver du 16 décembre 2026).
  const confirmTitleRef = useRef<Text>(null);
  useAccessibilityFocus(confirmTitleRef, confirmShare);

  useEffect(() => {
    // Build 11 (troisième vague) : fermée, rien ne se vide pendant que la feuille redescend ; chaque ouverture repart
    // de zéro.
    if (!collection) return;
    setName(collection.name);
    setError(null);
    setConfirmShare(false);
  }, [collection?.id, collection?.name]);

  // Build 11 (troisième vague) : la collection reste affichée pendant que la feuille redescend (components/sheet.tsx).
  const shown = useSheetContent(collection);
  if (!shown) return null;
  const current = shown;
  const renamable = canSaveName(name) && cleanCollectionName(name) !== current.name && !busy;

  async function run(kind: "rename" | "visibility" | "delete", action: () => Promise<void>) {
    setRunning(kind);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t.collections.actionError);
    } finally {
      setRunning(null);
    }
  }

  function handleRename() {
    if (!renamable) return;
    void run("rename", async () => {
      onChanged(await updateCollection(current.id, { name: cleanCollectionName(name) }));
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      showToast(t.collections.renamed);
    });
  }

  function applyVisibility(visibility: CollectionVisibility) {
    void run("visibility", async () => {
      const updated = await updateCollection(current.id, { visibility });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      // Croquis 56 « Le petit message » (validé par le fondateur le 16 décembre 2026) : le choix « Privée | Mes amis »
      // de la feuille garde son état visible ; plus de message par-dessus (le retour haptique reste).
      onChanged(updated);
      // La question reste, son bouton tourne, jusqu'à la réponse du serveur ; un échec se lit dessous.
      setConfirmShare(false);
    });
  }

  function handleVisibility(visibility: CollectionVisibility) {
    // Toucher la ligne déjà cochée pendant la question : on y renonce.
    if (visibility === current.visibility) {
      setConfirmShare(false);
      return;
    }
    if (shareBlockedByModeration(current, visibility)) {
      setError(t.collections.hiddenCannotShare);
      return;
    }
    // Passer à « Mes amis » : d'abord ce que les amis verront.
    if (needsShareConfirmation(current.visibility, visibility)) setConfirmShare(true);
    else applyVisibility(visibility);
  }

  function handleDelete() {
    void run("delete", async () => {
      await deleteCollection(current.id);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      showToast(t.collections.deleted);
      onDeleted(current.id);
    });
  }

  /** « Supprimer la collection » : la question au centre (R3) ; seul le bouton rouge supprime. */
  function askDelete() {
    confirmDestructive({
      title: t.collections.deleteTitle,
      message: t.collections.deleteLine,
      confirmLabel: t.collections.deleteConfirmCta,
      onConfirm: handleDelete,
    });
  }

  // Build 11 (troisième vague, 15 décembre 2026) : la feuille partagée (components/sheet.tsx) : le voile en fondu, la
  // feuille qui monte, glisser vers le bas pour fermer. Retours du build 2 : au-dessus du clavier de l'iPhone, comme
  // wish-alert-sheet.tsx (avoidKeyboard) ; la feuille rétrécit et son contenu défile.
  return (
    <Sheet visible={collection !== null} onClose={onClose} closeLabel={t.collections.close} avoidKeyboard style={styles.sheet} title={t.collections.manageTitle}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
        <View style={styles.block}>
          <CollectionNameField value={name} onChange={setName} onSubmit={handleRename} labelAbove />
          {renamable || running === "rename" ? (
            // Un seul bouton noir : pendant la question des amis, c'est le sien.
            <Button variant={confirmShare ? "secondary" : "primary"} label={t.collections.save} onPress={handleRename} loading={running === "rename"} fullWidth testID="renommer-la-collection" />
          ) : null}
        </View>

        <Text style={styles.label}>{t.collections.visibilityTitle}</Text>
        <View accessibilityRole="radiogroup" accessibilityLabel={t.collections.visibilityTitle}>
          <SheetRows>
            {/* La coche ne bouge qu'une fois « Montrer à mes amis » enregistré : jamais « visible » avant de l'être. */}
            {visibilityOptions().map((option) => (
              <SheetRow key={option.value} label={option.label} checked={option.value === current.visibility} onPress={() => handleVisibility(option.value)} disabled={busy} accessibilityRole="radio" testID={`visibilite-${option.value}`} />
            ))}
          </SheetRows>
        </View>
        {confirmShare ? (
          <View style={[styles.block, styles.confirm]} testID="confirmer-amis">
            <Text ref={confirmTitleRef} style={styles.confirmTitle} accessibilityRole="alert">
              {t.collections.shareConfirmTitle}
            </Text>
            <Text style={styles.confirmText}>{t.collections.shareConfirm}</Text>
            <View style={styles.confirmButtons}>
              <Button variant="tertiary" label={t.collections.cancel} onPress={() => setConfirmShare(false)} disabled={busy} style={styles.confirmCancel} />
              <Button label={t.collections.shareConfirmCta} onPress={() => applyVisibility("friends")} loading={running === "visibility"} disabled={busy} style={styles.confirmButton} />
            </View>
          </View>
        ) : (
          <Text style={[styles.hint, current.hidden ? styles.hidden : null]}>{collectionState(current)}</Text>
        )}

        {error ? <ErrorMessage style={styles.error}>{error}</ErrorMessage> : null}

        <View style={styles.deleteRow}>
          <SheetRow label={t.collections.delete} destructive onPress={askDelete} disabled={busy} testID="supprimer-la-collection" />
        </View>
      </ScrollView>
    </Sheet>
  );
}

const styles = themedStyles(() => ({
  sheet: { maxHeight: "85%", flexShrink: 1 },
  // Croquis 27 : 20 pt de marge ; les lignes de feuille ont la leur.
  content: { paddingBottom: space.md },
  // 12 dans une partie, 28 entre le nom, « Qui la voit » et la suppression.
  block: { paddingHorizontal: space.page, gap: space.cell },
  label: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, marginTop: space.section, paddingHorizontal: space.page },
  hint: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption, paddingHorizontal: space.page },
  hidden: { color: color.danger, fontWeight: weight.semibold },
  // La question « Mes amis », posée sur la feuille.
  confirm: { marginTop: space.cell, gap: space.sm },
  confirmTitle: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
  confirmText: { fontSize: font.secondary, color: color.acier, lineHeight: lineHeight.secondary },
  confirmButtons: { flexDirection: "row", alignItems: "center", columnGap: space.page, rowGap: space.xs, flexWrap: "wrap", marginTop: space.xs },
  confirmCancel: { paddingHorizontal: 0 },
  confirmButton: { flexGrow: 1 },
  deleteRow: { marginTop: space.section },
  error: { fontSize: font.secondary, lineHeight: lineHeight.secondary, paddingHorizontal: space.page, marginTop: space.sm },
}));
