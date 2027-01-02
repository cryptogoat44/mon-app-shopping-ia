import type { MembershipStatus, TryonStatus } from "@monapp/shared-types";
import { tryonOpenFor } from "@/lib/month-searches";
import { storeAvailable } from "@/lib/store-purchase";

/** Peut-on proposer les formules (« /formules ») ? Seulement quand le serveur en vend, que l'essayage qu'elles ouvrent est ouvert à
 * ce membre (jamais à un mineur), et que ce build sait acheter. Sinon aucun chemin n'y mène : la vente passe toujours par ici. */
export function formulasForSale(status: MembershipStatus | null, tryon: TryonStatus): boolean {
  return status !== null && status.offers.length > 0 && storeAvailable() && tryonOpenFor(status, tryon);
}
