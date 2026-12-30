// Les formules : les deux appels au serveur, et eux seuls.
import type { AppleTransactionResponse, MembershipStatus } from "@monapp/shared-types";
import { authorizedFetch } from "./api";
import { readAppleTransaction, readMembership } from "./membership-read";

/** Réponse sans la forme attendue. Le message est un code, jamais montré tel quel. */
export class MembershipResponseError extends Error {
  constructor() {
    super("membership_response_unreadable");
    this.name = "MembershipResponseError";
  }
}

async function jsonOf(response: Response): Promise<unknown> {
  return response.json().catch(() => null);
}

/** La formule du membre et ses compteurs. Serveur sans formules : 404 (ApiError). */
export async function fetchMembership(): Promise<MembershipStatus> {
  const status = readMembership(await jsonOf(await authorizedFetch("/api/membership", { cache: "no-store" })));
  if (!status) throw new MembershipResponseError();
  return status;
}

/** L'achat signé par Apple, tel que l'iPhone le donne : le serveur seul vérifie la signature et ouvre la formule. */
export async function sendApplePurchase(transaction: string): Promise<AppleTransactionResponse> {
  const response = await authorizedFetch("/api/membership/apple", { method: "POST", body: JSON.stringify({ transaction }) });
  const read = readAppleTransaction(await jsonOf(response));
  if (!read) throw new MembershipResponseError();
  return read;
}
