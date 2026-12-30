import { useEffect, useState } from "react";
import { Modal, Platform, StyleSheet, Text, View } from "react-native";
import { t } from "@/i18n";
import { Button } from "@/components/button";
import { useSheetContent } from "@/components/sheet";
import { setWebConfirmListener, type DestructiveConfirm } from "@/lib/confirm";
import { useWindowOpen } from "@/lib/open-windows";
import { color, font, lineHeight, radius, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// La question avant une action qui détruit, sur le SITE (charte d'homogénéité, règle R3 ; croquis 18 « Supprimer,
// alerte au centre », validé par le fondateur le 15 décembre 2026). Sur le téléphone, lib/confirm.ts pose l'alerte
// centrée d'iOS ou d'Android ; Alert.alert ne fait rien sur le site : cette petite boîte au centre de la page la
// remplace, dans le même esprit — la question en titre, au plus une ligne, « Annuler » et le verbe en rouge, côte à
// côte. Elle apparaît en fondu, au centre (jamais une feuille qui monte du bas) ; seul le bouton rouge agit ; Échap
// vaut « Annuler » ; un clic à côté ne décide rien (comme l'alerte d'iOS). Posée une fois, à la racine de l'app
// (app/_layout.tsx) ; ne rend rien hors du site.

/** La largeur de la boîte (celle d'une alerte d'iPhone, un peu plus large pour la souris). */
const DIALOG_MAX_WIDTH = 320;

export function ConfirmDialogHost() {
  const [request, setRequest] = useState<DestructiveConfirm | null>(null);
  // La question reste écrite pendant que la boîte s'efface.
  const shown = useSheetContent(request);
  useEffect(() => (Platform.OS === "web" ? setWebConfirmListener(setRequest) : undefined), []);
  if (Platform.OS !== "web") return null;

  function cancel() {
    const current = request;
    setRequest(null);
    current?.onCancel?.();
  }

  function confirm() {
    const current = request;
    setRequest(null);
    current?.onConfirm();
  }

  useWindowOpen(request !== null);
  return (
    <Modal visible={request !== null} transparent animationType="fade" onRequestClose={cancel}>
      <View style={styles.backdrop}>
        <View style={styles.dialog} accessibilityViewIsModal role="alertdialog" aria-modal>
          <View style={styles.texts}>
            <Text style={styles.title} accessibilityRole="header">
              {shown?.title}
            </Text>
            {shown?.message ? <Text style={styles.message}>{shown.message}</Text> : null}
          </View>
          <View style={styles.actions}>
            <Button variant="tertiary" label={t.common.cancel} onPress={cancel} style={styles.choice} testID="confirmation-annuler" />
            <View style={styles.actionDivider} />
            <Button variant="destructive" label={shown?.confirmLabel ?? ""} onPress={confirm} style={styles.choice} testID="confirmation-confirmer" />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = themedStyles(() => ({
  backdrop: { flex: 1, backgroundColor: color.voile, alignItems: "center", justifyContent: "center", padding: space.lg },
  dialog: { width: "100%", maxWidth: DIALOG_MAX_WIDTH, backgroundColor: color.surface, borderRadius: radius.photo, borderCurve: "continuous", overflow: "hidden" },
  texts: { paddingHorizontal: space.md, paddingTop: space.page, paddingBottom: space.md, gap: space.xs },
  title: { fontSize: font.body, lineHeight: lineHeight.body, fontWeight: weight.semibold, color: color.encre, textAlign: "center" },
  message: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, textAlign: "center" },
  actions: { flexDirection: "row", borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.filet },
  actionDivider: { width: StyleSheet.hairlineWidth, backgroundColor: color.filet },
  choice: { flex: 1, borderRadius: 0 },
}));
