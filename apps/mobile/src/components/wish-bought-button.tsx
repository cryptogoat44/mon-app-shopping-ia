import { useState } from "react";
import * as Haptics from "expo-haptics";
import type { WishlistItemDetail } from "@monapp/shared-types";
import { t } from "@/i18n";
import { addVaultItemFromMatch } from "@/lib/api";
import { useToast } from "@/lib/toast-context";
import { vaultChanged } from "@/lib/vault-changes";
import { ACTION_ROW_ICON_SIZE, ActionCell } from "@/components/action-row";
import { BagCheckIcon } from "@/components/icons";

/** « Je l'ai achetée » sur la fiche d'une envie (lot « Retrouver ses
 * pièces ») : le chemin naturel est « je garde, puis j'achète quelques jours
 * plus tard ». La pièce entre
 * au Vault depuis la proposition d'origine de l'envie, sans photo — le serveur
 * vérifie qu'elle vient d'une recherche de la personne et reprend son image.
 * Déjà dans le Vault : plus de case (la fiche l'écrit sous le prix), et jamais de doublon.
 * La première case de la rangée d'actions sous la pièce, comme dans l'app d'aujourd'hui (version 8) ; la roue pendant
 * l'ajout ; un échec le dit par un message court (la case ne bouge pas).
 * 30 décembre 2026 (demande du fondateur) : plus de « Dans quelle catégorie ? », la pièce se range toute seule. */
export function WishBoughtButton({
  item,
  onAdded,
}: {
  item: Pick<WishlistItemDetail, "title" | "imageUrl" | "productMatchId" | "inVault">;
  /** La fiche passe à « Ajoutée au Vault » (relue du serveur à chaque retour). */
  onAdded: () => void;
}) {
  const { showToast } = useToast();
  const [adding, setAdding] = useState(false);
  const matchId = item.productMatchId;
  // Sans proposition d'origine, rien à ranger sans photo : l'ajout à la main reste dans le Vault.
  if (!matchId) return null;
  const done = item.inVault === true;

  async function add() {
    if (!matchId || adding || done) return;
    setAdding(true);
    try {
      const added = await addVaultItemFromMatch({ title: item.title, imageUrl: item.imageUrl, productMatchId: matchId });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      showToast(added.alreadyInVault === true ? t.retrouverPieces.alreadyInVault : t.result.boughtToast);
      vaultChanged();
      onAdded();
    } catch {
      showToast(t.result.boughtError);
    } finally {
      setAdding(false);
    }
  }

  // Achetée : un fait, écrit sous le prix (app/(app)/envie.tsx), plus une action.
  if (done) return null;
  return (
    <ActionCell
      icon={(tint) => <BagCheckIcon size={ACTION_ROW_ICON_SIZE} tint={tint} strokeWidth={1.5} />}
      label={t.result.markAsBought}
      onPress={() => void add()}
      busy={adding}
      testID="envie-je-l-ai-achetee"
    />
  );
}
