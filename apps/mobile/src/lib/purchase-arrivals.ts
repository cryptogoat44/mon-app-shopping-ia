// L'achat confirmé arrive (décisions du fondateur du 30 décembre 2026) : à
// l'ouverture de l'app et à chaque retour, ce que les boutiques partenaires ont
// signalé. Ici, l'ordre des choses ; l'écran : components/purchase-arrivals.tsx.
// - `sure` : la pièce est d'abord vraiment ajoutée, puis fêtée ; déjà dans Mes
//   achats, elle ne l'est pas deux fois ;
// - dans le doute : « C'est bien cette pièce ? », puis la fête ;
// - rien de signalé, et une boutique partenaire muette depuis un jour : « Vous
//   l'avez achetée ? », une fois (lib/shop-visits.ts) ;
// - l'un après l'autre, et seulement quand l'écran est calme (`quiet`) : ce qui
//   est prêt attend le calme suivant ;
// - ancien serveur, interrupteur éteint, panne ou réseau coupé : rien ne
//   s'affiche, et tout est redemandé à la prochaine ouverture.
// Logique pure, testée (tests/achat-confirme.test.ts). Imports relatifs.
import type { ReportedPurchase } from "@monapp/shared-types";
import { partyOf, type Neighbour, type PurchaseParty } from "./purchase-party";
import type { PurchaseContext, QuestionTarget, YesOutcome } from "./purchase-question";
import type { ShopVisit } from "./shop-visits";

/** Ce qui arrive à l'écran : une fête, un doute, ou la question d'une boutique muette. */
export type Arrival =
  | { kind: "party"; id: string; target: QuestionTarget; party: PurchaseParty }
  | { kind: "doubt"; id: string; target: QuestionTarget }
  | { kind: "silent"; target: QuestionTarget; context: PurchaseContext };

export interface ArrivalSources {
  /** Les achats signalés qui attendent ; `fromShop` : le membre revient d'une boutique partenaire. Rejette : on ne sait pas. */
  reported(fromShop: boolean): Promise<ReportedPurchase[]>;
  /** « Oui » pour celui-ci. */
  accept(id: string): Promise<YesOutcome>;
  neighbours(matchId: string): Promise<Neighbour[]>;
  /** La boutique partenaire restée muette, pour une pièce qui n'est pas dans Mes achats. */
  silent(): Promise<ShopVisit | null>;
  /** Réserve sa question ; false : déjà posée. */
  claim(visit: ShopVisit): Promise<boolean>;
  /** L'écran est calme : ni vidéo, ni autre fenêtre, ni message en train de s'écrire. */
  quiet(): boolean;
  show(arrival: Arrival | null): void;
}

export interface PurchaseArrivals {
  /** L'app s'ouvre, ou revient : redemande au serveur. */
  refresh(fromShop?: boolean): Promise<void>;
  /** L'écran vient de redevenir calme : la suite, s'il y en a une. */
  settle(): Promise<void>;
  /** Fermé par le membre. */
  close(): void;
  /** L'iPhone n'a pas montré la fenêtre (une autre se fermait) : elle reviendra à la prochaine ouverture. */
  missed(): void;
  stop(): void;
}

const targetOf = ({ matchId, title, imageUrl, imageHdUrl }: Pick<ReportedPurchase, "matchId" | "title" | "imageUrl" | "imageHdUrl">): QuestionTarget => ({ matchId, title, imageUrl, imageHdUrl, piece: null, partner: true });

export function createPurchaseArrivals(from: ArrivalSources): PurchaseArrivals {
  let waiting: ReportedPurchase[] = [];
  let visit: ShopVisit | null = null;
  /** Prête (la pièce est ajoutée, ou la question réservée), pas encore montrée. */
  let ready: Arrival | null = null;
  let shown: Arrival | null = null;
  /** Les doutes fermés sans réponse : pas deux fois tant que l'app reste ouverte. */
  const passed = new Set<string>();
  let asking = false;
  /** Revenu d'une boutique pendant une demande : elle est refaite juste après, en le disant. */
  let shopNext = false;
  let working = false;
  let missedOnce = false;
  let stopped = false;

  async function prepare(): Promise<Arrival | null> {
    for (let next = waiting.shift(); next; next = waiting.shift()) {
      const { id, matchId } = next;
      const target = targetOf(next);
      if (!next.sure) return { kind: "doubt", id, target };
      const [added, neighbours] = await Promise.all([from.accept(id), from.neighbours(matchId)]);
      if (added.kind === "added" && !added.alreadyInVault) return { kind: "party", id, target, party: partyOf(added, neighbours) };
    }
    const late = visit;
    visit = null;
    return late && (await from.claim(late)) ? { kind: "silent", target: targetOf(late), context: late.context } : null;
  }

  async function settle(): Promise<void> {
    if (stopped || working || shown || missedOnce || !from.quiet()) return;
    working = true;
    try {
      ready ??= await prepare();
    } catch {
      // Pas de réponse : le serveur garde ce qui attend, redemandé à la prochaine ouverture.
      waiting = [];
    }
    working = false;
    if (stopped || !ready || shown || !from.quiet()) return;
    shown = ready;
    ready = null;
    from.show(shown);
  }

  const known = (id: string) => passed.has(id) || [ready, shown].some((arrival) => arrival !== null && arrival.kind !== "silent" && arrival.id === id);

  async function refresh(fromShop = false): Promise<void> {
    if (stopped) return;
    if (asking) {
      shopNext ||= fromShop;
      return;
    }
    asking = true;
    missedOnce = false;
    try {
      const reported = await from.reported(fromShop);
      waiting = reported.filter((purchase) => !known(purchase.id));
      visit = null;
      if (reported.length === 0) visit = await from.silent();
    } catch {
      // On ne sait pas : rien ne s'affiche.
    } finally {
      asking = false;
    }
    await settle();
    if (!shopNext) return;
    shopNext = false;
    await refresh(true);
  }

  return {
    refresh,
    settle,
    close() {
      if (shown?.kind === "doubt") passed.add(shown.id);
      shown = null;
      from.show(null);
    },
    missed() {
      ready = shown;
      shown = null;
      missedOnce = true;
      from.show(null);
    },
    stop() {
      stopped = true;
    },
  };
}

// ——— Une notification reçue ou touchée, l'app déjà ouverte ; une boutique refermée ———

const lookers = new Set<(fromShop: boolean) => void>();
export function onLookForPurchases(look: (fromShop: boolean) => void): () => void {
  lookers.add(look);
  return () => {
    lookers.delete(look);
  };
}
export function lookForPurchases(fromShop = false): void {
  for (const look of lookers) look(fromShop);
}

// ——— Où l'écran peut être calme ———

const CALM_SCREENS = new Set(["envie", "spot/result", "vault-item/[id]"]);

/** Les racines des onglets, un résultat, la fiche d'une Envie ou d'un achat. Nulle part ailleurs : une vidéo, un entourage, une
 * recherche en cours, une conversation, un formulaire ou les Réglages ne sont jamais interrompus. */
export function calmScreen(segments: readonly string[]): boolean {
  const [app, ...screen] = segments;
  if (app !== "(app)") return false;
  return screen[0] === "(tabs)" ? screen.length <= 2 : CALM_SCREENS.has(screen.join("/"));
}
