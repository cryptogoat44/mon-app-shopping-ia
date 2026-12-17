// Croquis 41 « Annuler plutôt que confirmer » (validé par le fondateur le 16 décembre 2026) : les écrans retirent avec
// « Annuler » par ces deux crochets. La règle (cacher d'abord, l'appel à la fin du message, jamais retirer puis recréer)
// est dans lib/undo-removal.ts ; le message et son bouton dans lib/toast-context.tsx (R10 : la place commune).
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { AppState, Platform } from "react-native";
import { t } from "@/i18n";
import { useToast } from "./toast-context";
import { removals, UNDO_WINDOW_MS, type Removal, type RemovalKind } from "./undo-removal";

// Filet de sécurité, une fois pour toute l'app : l'app passe en arrière-plan (sur l'iPhone, dès que le sélecteur
// d'apps s'ouvre : une app fermée de là ne reçoit plus rien) : tout retrait qui attend part tout de suite. Le message
// fait déjà de même en s'effaçant (toast-context.tsx) ; ceci couvre un message qui aurait été remplacé sans partir.
let backgroundWatched = false;
function watchBackground() {
  if (backgroundWatched) return;
  backgroundWatched = true;
  AppState.addEventListener("change", (state) => {
    if (state === "background" || (Platform.OS === "ios" && state === "inactive")) void removals.sendAll();
  });
}

/** Ce qui est caché par un retrait (en attente, ou parti) : l'écran filtre ce qu'il affiche avec. Redessiné à chaque
 * changement (un « Annuler » remet l'élément à sa place, là où il était). */
export function useRemovalHidden(): (kind: RemovalKind, id: string) => boolean {
  const version = useSyncExternalStore(removals.subscribe, removals.version, removals.version);
  // `version` : une nouvelle fonction à chaque changement, pour que les listes qui en dépendent se recalculent.
  return useCallback((kind: RemovalKind, id: string) => version >= 0 && removals.hidden(kind, id), [version]);
}

/** Un élément de cette sorte retiré pour de bon ailleurs (sa fiche, une autre liste) : l'écran l'ôte de ses données. */
export function useRemovalSent(kind: RemovalKind, onSent: (id: string) => void): void {
  useEffect(() => removals.onRemovalSent(kind, onSent), [kind, onSent]);
}

export interface UndoableRemoval extends Removal {
  /** Le message court : ce qui est fait (« Retirée de vos Envies »). */
  message: string;
  /** L'appel a échoué : la phrase dite (l'élément, lui, revient tout seul). */
  failedMessage: (error: unknown) => string;
}

/** Retirer avec « Annuler » : l'élément est caché tout de suite, le message dit ce qui est fait avec « Annuler » pendant
 * 4 s ; l'appel part quand le message s'en va (lib/undo-removal.ts). En échec : l'élément revient, la phrase le dit. */
export function useUndoableRemoval(): (removal: UndoableRemoval) => void {
  const { showToast } = useToast();
  useEffect(watchBackground, []);
  return useCallback(
    ({ message, failedMessage, ...removal }: UndoableRemoval) => {
      const handle = removals.begin({
        ...removal,
        onFailed: (error) => {
          removal.onFailed?.(error);
          showToast(failedMessage(error));
        },
      });
      showToast(message, {
        durationMs: UNDO_WINDOW_MS,
        action: { label: t.common.undo, accessibilityHint: t.common.undoHint, onPress: () => void handle.undo() },
        onHide: () => void handle.send(),
      });
    },
    [showToast]
  );
}
