import { useState } from "react";
import * as Haptics from "expo-haptics";
import type { VaultCategory, WishlistItemDetail } from "@monapp/shared-types";
import { t } from "@/i18n";
import { addVaultItemFromMatch } from "@/lib/api";
import { useToast } from "@/lib/toast-context";
import { vaultChanged } from "@/lib/vault-changes";
import { BagCheckIcon } from "@/components/icons";
import { ACTION_ROW_ICON_SIZE, ActionCell } from "@/components/action-row";
import { CategorySheet } from "@/components/category-sheet";

/** « Je l'ai achetée » sur la fiche d'une envie (lot « Retrouver ses
 * pièces ») : le chemin naturel est « je garde, puis j'achète quelques jours
 * plus tard ». Même choix de catégorie que dans les résultats ; la pièce entre
 * au Vault depuis la proposition d'origine de l'envie, sans photo — le serveur
 * vérifie qu'elle vient d'une recherche de la personne et reprend son image.
 * Déjà dans le Vault : « Ajoutée au Vault », et jamais de doublon.
 * Charte d'homogénéité (16 décembre 2026, règles R7 ; croquis 10, validé par le fondateur) : une case de la rangée
 * d'actions sous la pièce (components/action-row.tsx) ; pendant l'ajout, la roue à la place du pictogramme ; un échec le
 * dit par un message court (la rangée ne bouge pas).
 * Retours du fondateur sur le build 11 (16 décembre 2026, point 5) : le choix de la catégorie est partout la même
 * feuille commune « Dans quelle catégorie ? » (components/category-sheet.tsx), comme depuis « Plus » d'un résultat :
 * plus de menu déroulant ici et une feuille là. */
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
  const [choosing, setChoosing] = useState(false);
  const matchId = item.productMatchId;
  // Sans proposition d'origine, rien à ranger sans photo : l'ajout à la main reste dans le Vault.
  if (!matchId) return null;
  const done = item.inVault === true;
  const icon = (tint: string) => <BagCheckIcon size={ACTION_ROW_ICON_SIZE} tint={tint} strokeWidth={1.5} />;

  async function handleChoose(category: VaultCategory) {
    if (!matchId || adding || done) return;
    setAdding(true);
    try {
      const added = await addVaultItemFromMatch({ title: item.title, imageUrl: item.imageUrl, category, productMatchId: matchId });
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

  if (done) return <ActionCell icon={icon} label={t.result.bought} onPress={() => {}} disabled testID="envie-achetee" />;
  return (
    <>
      <ActionCell icon={icon} label={t.result.markAsBought} onPress={() => setChoosing(true)} busy={adding} testID="envie-je-l-ai-achetee" />
      <CategorySheet visible={choosing} onClose={() => setChoosing(false)} onChoose={(category) => void handleChoose(category)} />
    </>
  );
}
