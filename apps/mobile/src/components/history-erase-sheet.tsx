import { createContext, useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, Text } from "react-native";
import { color, font, lineHeight, size, space } from "@/theme/tokens";
import { t } from "@/i18n";
import { confirmDestructive } from "@/lib/confirm";
import { useToast } from "@/lib/toast-context";
import { deleteSearch, eraseAlertText, eraseMessage, useHistoryEraseAvailable, type EraseResult, type HistoryEraseScope } from "@/lib/history-erase";
import { useAuth } from "@/lib/auth-context";
import { forgetSearch, listKept, removeAll } from "@/lib/media-library";
import { pressedStyle } from "@/theme/pressed";
import { themedStyles } from "@/theme/themed-styles";

// Effacer l'historique de ses recherches (lot « effacer l'historique ») : la
// question, la même pour une recherche (appui long sur sa case, ou
// « Supprimer cette recherche » sur l'écran du résultat) et pour tout
// l'historique (lien « Effacer » de l'accueil, ligne de Réglages).
// Elle dit ce qui part et ce qui reste ; seul le bouton rouge efface, et tout
// le reste (« Annuler », toucher à côté sur Android, Échap sur le site) annule.
// Build 11, troisième vague (croquis 18 « Supprimer, alerte au centre »,
// validé par le fondateur le 15 décembre 2026 : « des alertes au centre ») :
// sur l'iPhone, l'alerte centrée d'iOS, courte (lib/history-erase.ts, eraseAlertText),
// « Annuler » en gras et le bouton rouge (« Supprimer », ou « Effacer » pour tout).
// Charte d'homogénéité (règles R1 et R3 ; décision du fondateur du 16 décembre 2026 : « une application homogène,
// élégante… ») : plus de feuille faite à la main ailleurs non plus ; l'alerte au centre commune (lib/confirm.ts) sur
// l'iPhone, Android et le site (la boîte au centre de la page, en fondu). Même question partout.

type EraseConfirmProps = { scope: HistoryEraseScope; searching?: boolean; onConfirm: () => void; onClose: () => void };

/** La question, posée une fois, à l'arrivée (elle n'est montée que le temps de la question). La phrase des vidéos
 * gardées est lue sur le téléphone d'abord : son texte ne change plus une fois l'alerte ouverte. Aucun moyen de la
 * fermer sans choisir : « Annuler » (onClose) ou le bouton rouge (onConfirm). Ne dessine rien. */
export function HistoryEraseSheet({ scope, searching = false, onConfirm, onClose }: EraseConfirmProps) {
  const userId = useAuth().session?.user.id ?? null;
  // Une seule fois, à l'arrivée : les fonctions reçues changent à chaque rendu de l'écran, l'alerte ne doit pas revenir.
  useEffect(() => {
    let active = true;
    void listKept(userId)
      .then((items) => items.length > 0, () => false)
      .then((kept) => {
        if (!active) return;
        const text = eraseAlertText(scope, searching, kept);
        confirmDestructive({ title: text.title, message: text.message, confirmLabel: text.confirm, onConfirm, onCancel: onClose });
      });
    return () => {
      active = false;
    };
  }, []);
  return null;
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

  // Une demande, une question (build 11) : la clé pose une nouvelle alerte d'iOS pour chaque recherche demandée.
  const sheet = target ? (
    <HistoryEraseSheet
      key={target.scope === "one" ? target.searchId : "all"}
      scope={target.scope}
      searching={target.scope === "all" && history.query !== null}
      onConfirm={() => void confirm(target)}
      onClose={() => setTarget(null)}
    />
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
      <Pressable accessibilityRole="button" onPress={() => setAsking(true)} style={({ pressed }) => [styles.linkRow, pressed ? pressedStyle : null]} testID="supprimer-cette-recherche">
        <Text style={styles.link}>{t.retrouverPieces.eraseResultEntry}</Text>
      </Pressable>
      {asking ? <HistoryEraseSheet scope="one" onConfirm={() => void confirm()} onClose={() => setAsking(false)} /> : null}
    </>
  );
}

const styles = themedStyles(() => ({
  // Version 6 : tout en bas du Résultat, à part du reste, en rouge.
  linkRow: { minHeight: size.touchTarget, minWidth: size.touchTarget, marginTop: space.section - (size.touchTarget - lineHeight.secondary) / 2, justifyContent: "center", alignSelf: "flex-start" },
  link: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.danger },
}));
