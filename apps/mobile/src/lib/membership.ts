// Les formules : l'état lu sur le serveur, gardé en mémoire et partagé entre
// le Spotter, les feuilles, la cabine et Réglages. Il commence à null (« on ne
// sait pas ») : rien n'est montré ni bloqué. null aussi quand le serveur n'a
// pas les formules (404), et au changement de compte : rien du compte précédent
// n'est montré au suivant.
// À l'ouverture de l'app, il repart de la dernière réponse gardée pour ce compte
// (lib/known-membership.ts) : le compteur de Spotter a sa place dès le premier
// écran, au lieu de pousser la page en arrivant.
// Le serveur décide toujours : ces compteurs informent, ils n'accordent rien.
import type { MembershipStatus } from "@monapp/shared-types";
import { ApiError } from "./api-error";
import { fetchMembership } from "./membership-api";
import { createStatusLoader } from "./status-loading";

let current: MembershipStatus | null = null;
/** Ce que le serveur disait du renouvellement avant un achat fait ici : il ne l'apprend que plus tard, par un message d'Apple. */
let beforePurchase: Pick<MembershipStatus, "formula" | "willRenew" | "nextFormula"> | null = null;
/** La première lecture du compte est en route : on ne sait pas encore si le serveur a les formules. */
let reading = false;
const listeners = new Set<() => void>();

export const membership = (): MembershipStatus | null => current;
export const membershipReading = (): boolean => reading;

const tell = () => {
  for (const listener of listeners) listener();
};

function setMembership(next: MembershipStatus | null): void {
  let shown = next;
  if (next && beforePurchase) {
    // Même réponse qu'avant l'achat : elle ne parle pas de lui. On n'annonce ni renouvellement, ni fin.
    const { formula, willRenew, nextFormula } = beforePurchase;
    if (next.formula === formula && next.willRenew === willRenew && next.nextFormula === nextFormula) shown = { ...next, willRenew: null, nextFormula: null };
    else beforePurchase = null;
  }
  if (current === shown) return;
  current = shown;
  tell();
}

export function onMembership(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Un achat vient d'être fait dans l'app : le renouvellement connu du serveur date d'avant lui, jusqu'à ce qu'il change. */
export function renewalUnknownAfterPurchase(): void {
  if (!current || current.formula === "gratuit" || beforePurchase) return;
  beforePurchase = { formula: current.formula, willRenew: current.willRenew, nextFormula: current.nextFormula };
  setMembership(current);
}

function setReading(next: boolean): void {
  if (reading === next) return;
  reading = next;
  tell();
}

/** La question a eu sa réponse pour ce compte, bonne ou non : les lectures suivantes ne font plus rien attendre. */
let answered = false;
let account = 0;
/** Le compte pour qui la question est posée (`ensureMembership`). */
let owner: string | null = null;

/** Ce que le serveur vient de dire de ce compte ; null : il n'a pas les formules. */
let keepAnswer: (owner: string, status: MembershipStatus | null) => void = () => {};

/** Qui garde la dernière réponse sur le téléphone (lib/known-membership-store.ts). */
export function onMembershipAnswer(keep: typeof keepAnswer): void {
  keepAnswer = keep;
}

/** À l'ouverture : la dernière réponse gardée pour le compte de la session, tant que le serveur n'a rien dit depuis. */
export function recallMembership(kept: MembershipStatus | null): void {
  if (kept && !answered && current === null) setMembership(kept);
}

async function load(): Promise<MembershipStatus | null> {
  const startedFor = account;
  if (!answered) setReading(true);
  try {
    const next = await fetchMembership().catch((error: unknown) => {
      // Seul un 404 dit « ce serveur n'a pas les formules ». Hors ligne, serveur en panne, trop d'appels, réponse illisible :
      // l'état connu reste, redemandé plus tard. L'effacer arrêtait le suivi des achats au milieu d'un paiement.
      if (error instanceof ApiError && error.status === 404) return null;
      throw error;
    });
    // Réponse partie pour le compte d'avant : elle ne se montre pas au suivant (redemandée pour lui).
    if (startedFor === account) {
      setMembership(next);
      // Telle qu'elle est montrée : juste après un achat, le renouvellement d'avant n'est pas redit à la prochaine ouverture.
      if (owner !== null) keepAnswer(owner, current);
    }
    return next;
  } finally {
    if (startedFor === account) {
      answered = true;
      setReading(false);
    }
  }
}

const loader = createStatusLoader({ membership: load }, () => {
  account += 1;
  answered = false;
  beforePurchase = null;
  setReading(false);
  setMembership(null);
});

/** Demandé une fois par compte, quel que soit l'écran ouvert en premier ; un échec se redemande à l'appel suivant. */
export function ensureMembership(userId: string | null | undefined): Promise<void> {
  // Avant la demande : sa réponse est gardée pour ce compte.
  owner = userId || null;
  return loader.ensure(userId);
}

/** Relu après une recherche, un essai, un achat, et à l'ouverture d'un écran de formule. */
export function refreshMembership(): Promise<MembershipStatus | null> {
  return loader.request("membership");
}
