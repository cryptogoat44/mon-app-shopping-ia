import { useState } from "react";
import * as Haptics from "expo-haptics";
import type { VaultCategory, WishlistItemDetail } from "@monapp/shared-types";
import { t } from "@/i18n";
import { addVaultItemFromMatch } from "@/lib/api";
import { useToast } from "@/lib/toast-context";
import { vaultChanged } from "@/lib/vault-changes";
import { VAULT_CATEGORIES } from "@/lib/vault-labels";
import { BagCheckIcon } from "@/components/icons";
import { ACTION_ROW_ICON_SIZE, ActionCell, ActionCellMenu } from "@/components/action-row";

/** « Je l'ai achetée » sur la fiche d'une envie (lot « Retrouver ses
 * pièces ») : le chemin naturel est « je garde, puis j'achète quelques jours
 * plus tard ». Même choix de catégorie que dans les résultats ; la pièce entre
 * au Vault depuis la proposition d'origine de l'envie, sans photo — le serveur
 * vérifie qu'elle vient d'une recherche de la personne et reprend son image.
 * Déjà dans le Vault : « Ajoutée au Vault », et jamais de doublon.
 * Charte d'homogénéité (16 décembre 2026, règles R2 et R7 ; croquis 10 et 17, validés par le fondateur) : une case de
 * la rangée d'actions sous la pièce (components/action-row.tsx), qui ouvre le menu déroulant d'iOS accroché à elle,
 * « Dans quelle catégorie ? » en tête et une ligne par catégorie (ailleurs, la feuille commune avec les mêmes lignes) ;
 * pendant l'ajout, la roue à la place du pictogramme ; un échec le dit par un message court (la rangée ne bouge pas). */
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
    <ActionCellMenu
      icon={icon}
      label={t.result.markAsBought}
      menuLabel={t.result.markAsBought}
      title={t.result.categoryTitle}
      busy={adding}
      actions={VAULT_CATEGORIES.map((category) => ({ key: category, label: t.vaultLabels.categories[category], onPress: () => void handleChoose(category) }))}
      testID="envie-je-l-ai-achetee"
    />
  );
}
