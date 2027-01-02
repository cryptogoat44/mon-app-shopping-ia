// La fête d'un achat : ce qu'elle montre (components/purchase-party.tsx la dessine). Tout est prêt AVANT qu'elle commence : une
// photo ou une ligne arrivée en route la ferait sauter.
import type { VaultPage } from "@monapp/shared-types";
import type { YesOutcome } from "./purchase-question";
import { withTimeout } from "./retry";
import type { RewardGain } from "./rewards";

/** Un autre achat, à côté de la pièce. */
export type Neighbour = Pick<VaultPage["items"][number], "id" | "imageUrl" | "imageHdUrl">;

export interface PurchaseParty {
  vaultItemId: string;
  /** Elle y était déjà : rien à annuler. */
  alreadyInVault: boolean;
  /** La mention : la boutique a accepté la vente, ou l'a seulement signalée. */
  verified: boolean;
  reported: boolean;
  gain: RewardGain | null;
  /** Qui la voit. « self » : ajoutée toute seule, le membre seul, et il peut la montrer. « setting » : ajoutée par son « Oui »,
   * elle suit son réglage. null : elle était déjà là avant cet achat signalé, rien n'a changé. */
  audience: "self" | "setting" | null;
  /** Ses derniers achats, un ou deux ; aucun : c'est le premier (ou ils n'ont pas répondu à temps). */
  neighbours: Neighbour[];
}

/** Ce qu'on laisse au serveur pour ses derniers achats ; au-delà, la fête se passe d'eux. */
export const NEIGHBOURS_WAIT_MS = 1_200;

/** Ses deux derniers achats, sans la pièce fêtée. Jamais d'erreur. À demander en même temps que l'ajout. */
export function neighboursOf(matchId: string, fetchVault: () => Promise<VaultPage>, waitMs: number = NEIGHBOURS_WAIT_MS): Promise<Neighbour[]> {
  return withTimeout(waitMs, () => fetchVault()).then(
    ({ items }) => items.filter((item) => item.productMatchId !== matchId).slice(0, 2).map(({ id, imageUrl, imageHdUrl }) => ({ id, imageUrl, imageHdUrl })),
    () => []
  );
}

export function partyOf(added: Extract<YesOutcome, { kind: "added" }>, neighbours: Neighbour[]): PurchaseParty {
  const { vaultItemId, alreadyInVault, verified = false, reported = false, gain = null, signalled = false } = added;
  const audience = !signalled ? "setting" : alreadyInVault ? null : "self";
  return { vaultItemId, alreadyInVault, verified, reported, gain, audience, neighbours };
}
