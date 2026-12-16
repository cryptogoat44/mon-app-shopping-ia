// Retours du fondateur sur le build 11 (16 décembre 2026, point 7 et capture 07 : « Résultat d'une pièce Gardée
// (depuis l'historique) : impossible de la retirer des Envies depuis là ; il faut aller dans le profil. Voulu : retirer
// directement depuis la page ») : « Gardée » se touche pour la retirer, sur la page d'un résultat (rouvert ou non) et
// dans le menu d'une case de « Récemment spottées ». Les règles du croquis 41 « Annuler plutôt que confirmer » (validé
// le 16 décembre 2026, lib/undo-removal.ts) : retirée tout de suite à l'écran, « Retirée de vos Envies · Annuler »
// pendant 5 s, le serveur ne l'efface qu'à la fin du message ; l'alerte au centre (R3) reste pour ce qui est définitif :
// une envie dont la publication sur le profil partirait aussi (comme dans les Envies, components/wishlist-panel.tsx).
// L'Envie d'une pièce gardée pendant la visite est connue ; celle d'une pièce gardée avant (résultat rouvert, case de
// l'historique) est retrouvée par le serveur : « Garder » de la même proposition rend la même Envie, sans rien créer
// ni toucher à son alerte (POST /api/wishlist, une seule envie par proposition) — le chemin déjà suivi par « Publier
// sur mon profil » d'une pièce gardée avant (app/(app)/spot/result.tsx, publishPiece). Aucune route nouvelle.
import { useCallback } from "react";
import * as Haptics from "expo-haptics";
import { t } from "@/i18n";
import { addToWishlist } from "@/api/client";
import type { Piece } from "@/api/types";
import { deleteWishlistItem, fetchWishlistItem } from "@/lib/api";
import { ApiError } from "@/lib/api-error";
import { confirmDestructive } from "@/lib/confirm";
import { withoutReadPrice } from "@/lib/shop-offer";
import { useToast } from "@/lib/toast-context";
import { useUndoableRemoval } from "@/lib/use-undo-removal";

export interface UnkeepHandlers {
  /** L'Envie de la pièce quand l'écran la connaît (gardée pendant la visite) ; sinon null, le serveur la retrouve. */
  wishId: string | null;
  /** Le temps de retrouver l'Envie (et de savoir si une publication partirait avec elle) : la case est occupée. */
  onBusy?: (busy: boolean) => void;
  /** Retirée à l'écran (« Garder » revient), avec son Envie : « Garder » de nouveau pendant les 5 s l'annule. */
  onRemoved: (wishId: string) => void;
  /** « Annuler », ou le retrait a échoué : « Gardée » revient, comme avant. */
  onRestored: () => void;
  /** Retirée pour de bon par le serveur. */
  onSent?: () => void;
}

const failure = (error: unknown) => (error instanceof ApiError ? error.message : t.wishlistItem.removeError);

/** Retire une pièce gardée de vos Envies (avec « Annuler », ou l'alerte au centre si sa publication partirait aussi). */
export function useUnkeepPiece(): (piece: Piece, handlers: UnkeepHandlers) => Promise<void> {
  const { showToast } = useToast();
  const removeWithUndo = useUndoableRemoval();
  return useCallback(
    async (piece: Piece, handlers: UnkeepHandlers) => {
      handlers.onBusy?.(true);
      let wishId = handlers.wishId;
      let withPost: boolean;
      try {
        // Le prix lu sur le site n'est jamais recopié dans l'Envie (comme « Garder ») : la pièce telle que Google l'a donnée.
        wishId ??= (await addToWishlist(withoutReadPrice(piece)))?.id ?? null;
        if (!wishId) throw new Error("wish_unknown");
        withPost = (await fetchWishlistItem(wishId)).sharedPost !== null;
      } catch (error) {
        showToast(failure(error));
        return;
      } finally {
        handlers.onBusy?.(false);
      }
      const id = wishId;
      if (withPost) {
        // Définitif (sa publication partirait aussi) : rien n'est retiré avant le bouton rouge (R3).
        confirmDestructive({
          title: t.wishlistItem.removeConfirm,
          message: t.wishlistItem.removeConfirmWithPost,
          confirmLabel: t.wishlistItem.confirm,
          onConfirm: () =>
            void (async () => {
              handlers.onRemoved(id);
              try {
                await deleteWishlistItem(id);
                // R17 : la vibration de réussite, comme les autres retraits.
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
                showToast(t.wishlistItem.removed);
                handlers.onSent?.();
              } catch (error) {
                handlers.onRestored();
                showToast(failure(error));
              }
            })(),
        });
        return;
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      handlers.onRemoved(id);
      removeWithUndo({
        kind: "wish",
        id,
        send: () => deleteWishlistItem(id),
        message: t.wishlistItem.removed,
        failedMessage: failure,
        onUndone: handlers.onRestored,
        onFailed: () => handlers.onRestored(),
        onSent: handlers.onSent,
      });
    },
    [showToast, removeWithUndo]
  );
}
