import { createContext, useCallback, useMemo, useState } from "react";
import { Modal, Pressable, ScrollView, Text, View } from "react-native";
import { color, font, radius, space } from "@/theme/tokens";
import { lienSouligne } from "@/theme/accent";
import { t } from "@/i18n";
import { useReduceMotion } from "@/lib/use-hero-reveal";
import { useToast } from "@/lib/toast-context";
import { deleteSearch, eraseMessage, eraseSheetText, useHistoryEraseAvailable, type EraseResult, type HistoryEraseScope } from "@/lib/history-erase";
import { useAuth } from "@/lib/auth-context";
import { forgetSearch, removeAll } from "@/lib/media-library";
import { useKeptMedia } from "@/lib/use-media-library";
import { themedStyles } from "@/theme/themed-styles";

// Effacer l'historique de ses recherches (lot « effacer l'historique ») : la
// feuille de confirmation, la même pour une recherche (appui long sur sa
// case, ou « Supprimer cette recherche » sur l'écran du résultat) et pour
// tout l'historique (lien « Effacer » de l'accueil, ligne de Réglages).
// Même forme que la feuille de la page look (components/look-confirm-sheet.tsx) ;
// boutons d'une feuille destructrice : « Effacer » en couleur de danger,
// « Annuler » plein et gras, le bouton par défaut.
// Elle dit ce qui part et ce qui reste ; « Effacer » efface, et tout le reste
// (« Annuler », toucher hors de la feuille, retour d'Android, Échap sur le
// site) annule : rien n'est jamais effacé sans ce bouton.

export function HistoryEraseSheet({ scope, searching = false, onConfirm, onClose }: { scope: HistoryEraseScope; searching?: boolean; onConfirm: () => void; onClose: () => void }) {
  const reduceMotion = useReduceMotion();
  // Build 7, lot « garder » : la feuille dit aussi que les vidéos gardées partent — seulement s'il y en a.
  const kept = useKeptMedia().items.length > 0;
  const text = eraseSheetText(scope, searching, kept);
  return (
    <Modal visible transparent animationType={reduceMotion ? "none" : "slide"} onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel={t.common.close} />
      <View style={styles.sheet} accessibilityViewIsModal>
        <View style={styles.handle} />
        <Text style={styles.title} accessibilityRole="header">
          {text.title}
        </Text>
        {/* Grand texte sur un petit écran : le texte défile, les boutons restent visibles. */}
        <ScrollView style={styles.scroll}>
          <Text style={styles.body}>{text.body}</Text>
        </ScrollView>
        <Pressable style={styles.confirm} onPress={onConfirm} accessibilityRole="button" testID="effacer-confirmer">
          <Text style={styles.confirmLabel}>{t.retrouverPieces.eraseConfirm}</Text>
        </Pressable>
        <Pressable style={styles.cancel} onPress={onClose} accessibilityRole="button" testID="effacer-annuler">
          <Text style={styles.cancelLabel}>{t.retrouverPieces.eraseCancel}</Text>
        </Pressable>
      </View>
    </Modal>
  );
}

type HistoryEraseTarget = { scope: "one"; searchId: string } | { scope: "all" };

/** Ce que l'accueil offre à sa liste : demander l'effacement d'une case
 * (appui long, action VoiceOver) ou de tout (lien « Effacer »). Vide hors de
 * l'accueil, ou sans le feu vert du serveur : aucun geste d'effacement. */
export interface HistoryEraseActions {
  askOne?: (searchId: string) => void;
  askAll?: () => void;
}
export const HistoryEraseContext = createContext<HistoryEraseActions>({});

/** L'accueil : demander (appui long, lien « Effacer »), confirmer, puis le
 * message. Sans le feu vert du serveur (0059), `askOne` et `askAll` sont
 * absents : aucun bouton, aucun appui long. */
export function useHistoryErase(history: { query: string | null; remove: (searchId: string) => Promise<EraseResult>; clearAll: () => Promise<EraseResult> }) {
  const available = useHistoryEraseAvailable();
  const { showToast } = useToast();
  const userId = useAuth().session?.user.id ?? null;
  const [target, setTarget] = useState<HistoryEraseTarget | null>(null);

  async function confirm(current: HistoryEraseTarget) {
    setTarget(null);
    const result = current.scope === "one" ? await history.remove(current.searchId) : await history.clearAll();
    // Build 7, lot « garder » : effacé sur le serveur, effacé sur le téléphone (« Mes vidéos »).
    if (result === "done" && userId) await (current.scope === "one" ? forgetSearch(userId, current.searchId) : removeAll(userId, "history")).catch(() => {});
    showToast(eraseMessage(current.scope, result), result === "done" ? undefined : { durationMs: 4000 });
  }

  // Stables : la liste et ses cases ne sont redessinées que si la disponibilité change.
  const askOne = useCallback((searchId: string) => setTarget({ scope: "one", searchId }), []);
  const askAll = useCallback(() => setTarget({ scope: "all" }), []);
  const context = useMemo<HistoryEraseActions>(() => (available ? { askOne, askAll } : {}), [available, askOne, askAll]);

  const sheet = target ? (
    <HistoryEraseSheet scope={target.scope} searching={target.scope === "all" && history.query !== null} onConfirm={() => void confirm(target)} onClose={() => setTarget(null)} />
  ) : null;
  return { context, sheet };
}

/** « Supprimer cette recherche » sur l'écran du résultat (seul moyen trouvable
 * à la souris sur le site). Écran d'un autre lot : posé par l'assemblage
 * (voir le rapport du lot). Caché sans le feu vert du serveur. `onErased` :
 * après un effacement réussi (par exemple, revenir à l'accueil). */
export function EraseThisSearchLink({ searchId, onErased }: { searchId: string; onErased: () => void }) {
  const available = useHistoryEraseAvailable();
  const { showToast } = useToast();
  const userId = useAuth().session?.user.id ?? null;
  const [asking, setAsking] = useState(false);
  if (!available) return null;

  async function confirm() {
    setAsking(false);
    const result = await deleteSearch(searchId);
    // Build 7, lot « garder » : son moment part de « Mes vidéos » (et la publication, si c'était le dernier).
    if (result === "done" && userId) await forgetSearch(userId, searchId).catch(() => {});
    showToast(eraseMessage("one", result), result === "done" ? undefined : { durationMs: 4000 });
    if (result === "done") onErased();
  }

  return (
    <>
      <Pressable accessibilityRole="button" onPress={() => setAsking(true)} style={styles.linkRow} testID="supprimer-cette-recherche">
        <Text style={styles.link}>{t.retrouverPieces.eraseResultEntry}</Text>
      </Pressable>
      {asking ? <HistoryEraseSheet scope="one" onConfirm={() => void confirm()} onClose={() => setAsking(false)} /> : null}
    </>
  );
}

const styles = themedStyles(() => ({
  backdrop: { flex: 1, backgroundColor: color.voile },
  sheet: {
    backgroundColor: color.porcelaine,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    paddingHorizontal: space.lg,
    paddingBottom: space.xl,
    width: "100%",
    maxWidth: 560,
    alignSelf: "center",
  },
  handle: { width: 36, height: 4, borderRadius: 2, backgroundColor: color.filet, alignSelf: "center", marginTop: 9, marginBottom: space.sm },
  title: { fontSize: font.body, fontWeight: "600", color: color.encre, textAlign: "center" },
  scroll: { maxHeight: 320 },
  body: { fontSize: font.secondary, color: color.acier, lineHeight: 21, marginTop: space.sm, textAlign: "center" },
  // Action destructrice nette, sans être le bouton plein : « Annuler » est le bouton par défaut
  // (même convention que les autres feuilles destructrices de l'app, remove-follower-sheet.tsx).
  confirm: { marginTop: space.lg, minHeight: 48, borderRadius: radius.md, borderWidth: 1, borderColor: color.filet, alignItems: "center", justifyContent: "center", paddingHorizontal: space.md },
  confirmLabel: { fontSize: font.body, fontWeight: "600", color: color.danger, textAlign: "center" },
  cancel: { marginTop: space.sm, minHeight: 48, borderRadius: radius.md, backgroundColor: color.plinthe, alignItems: "center", justifyContent: "center", paddingHorizontal: space.md },
  cancelLabel: { fontSize: font.body, fontWeight: "600", color: color.encre, textAlign: "center" },
  linkRow: { minHeight: 44, minWidth: 44, justifyContent: "center", alignSelf: "flex-start" },
  link: { ...lienSouligne, fontSize: font.secondary, color: color.vert, fontWeight: "400" },
}));
