import { useState } from "react";
import * as Haptics from "expo-haptics";
import { addToWishlist } from "@/api/client";
import { getLastSpotResult } from "@/api/spotSession";
import { t } from "@/i18n";
import type { TryonKeep } from "@/components/tryon-window";
import { withoutReadPrice } from "@/lib/shop-offer";
import { useToast } from "@/lib/toast-context";
import type { TrayPiece } from "@/lib/tryon-mirror-pieces";
import { removals } from "@/lib/undo-removal";
import { useUnkeepPiece } from "@/lib/use-unkeep-piece";

// « Garder » une pièce du miroir qui n'est pas celle de la fiche ouverte (celle-là a son propre bouton) : dans les Envies, comme
// partout, et « Gardée » se touche pour la retirer (lib/use-unkeep-piece.ts). L'alerte de prix se règle ensuite sur sa fiche.

interface Mark {
  kept: boolean;
  /** Son Envie ; null : gardée avant, le serveur la retrouve. */
  wishId: string | null;
}

const markOf = ({ from, itemId, raw }: TrayPiece): Mark =>
  from === "wish" && raw ? { kept: true, wishId: raw.id } : { kept: getLastSpotResult()?.owned?.kept.includes(itemId) ?? false, wishId: null };

export function useTrayKeep(): (piece: TrayPiece) => TryonKeep | undefined {
  const [marks, setMarks] = useState<ReadonlyMap<string, Mark>>(() => new Map());
  const [busy, setBusy] = useState<string | null>(null);
  const { showToast } = useToast();
  const unkeep = useUnkeepPiece();

  return (piece) => {
    const { itemId, raw } = piece;
    if (!raw) return undefined;
    const mark = marks.get(itemId) ?? markOf(piece);
    const set = (next: Mark) => setMarks((now) => new Map(now).set(itemId, next));

    async function keep(target: NonNullable<TrayPiece["raw"]>) {
      // Retirée il y a moins de 4 secondes : la garder de nouveau, c'est annuler le retrait.
      if (mark.wishId && removals.cancel("wish", mark.wishId)) return;
      setBusy(itemId);
      try {
        // Une Envie porte son propre numéro : c'est la proposition qui se garde.
        const wish = await addToWishlist(withoutReadPrice({ ...target, id: itemId }));
        if (!wish) return;
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        set({ kept: true, wishId: wish.id });
      } catch {
        showToast(t.result.keepError);
      } finally {
        setBusy(null);
      }
    }

    return {
      kept: mark.kept,
      busy: busy === itemId,
      onPress: () => {
        if (busy) return;
        if (!mark.kept) return void keep(raw);
        void unkeep(raw, {
          wishId: mark.wishId,
          onBusy: (on) => setBusy(on ? itemId : null),
          onRemoved: (wishId) => set({ kept: false, wishId }),
          onRestored: () => set({ kept: true, wishId: mark.wishId }),
        });
      },
    };
  };
}
