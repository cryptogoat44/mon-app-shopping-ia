// L'abonnement, sans rien savoir d'Apple ni de React Native : ce qu'on fait de chaque achat, et quand on dit à Apple
// qu'il est reçu (tests/formules-achat.test.ts ; le magasin lui-même est dans lib/store-purchase.ts).
// - Le serveur seul ouvre une formule. Un achat n'est marqué « reçu » qu'après sa réponse définitive ; sans elle (réseau
//   coupé, serveur en panne), Apple le représente, et on le renvoie.
// - « Achat non vérifié » n'est pas définitif : la cause peut être un réglage du serveur. L'achat payé reste chez Apple, et repart
//   au lancement suivant ou avec « Restaurer mes achats ».
// - Un achat porte le numéro du membre qui l'a fait : un autre compte ouvert sur le même iPhone ne l'envoie jamais de lui-même. S'il
//   le demande (« Restaurer », « S'abonner »), le serveur répond : l'achat reste au compte qui l'a payé, sauf si ce compte a été
//   supprimé depuis (Apple prélève toujours).
// Imports relatifs : fichier lu par vitest. Jamais de journal ici : le jeton d'un achat ne s'écrit nulle part.
import { APPLE_PURCHASE_INVALID_ERROR, APPLE_PURCHASE_OTHER_MEMBER_ERROR, type AppleTransactionResponse, type MemberFormulaName, type MembershipStatus } from "@monapp/shared-types";
import { ApiError } from "./api-error";

/** Un achat tel que l'iPhone le donne. */
export interface StorePurchase {
  id: string;
  productId: string;
  /** L'achat signé par Apple. null : pas de signature, rien à envoyer. */
  signed: string | null;
  /** Le membre qui a acheté, en minuscules. null : achat fait hors de l'app (App Store, code). */
  owner: string | null;
  /** Se renouvelle-t-il ? null : l'iPhone ne le dit pas. */
  willRenew: boolean | null;
  /** L'objet du magasin, rendu tel quel pour le marquer reçu. */
  source: unknown;
}

export interface StoreProduct {
  productId: string;
  /** Le prix de l'App Store, déjà écrit dans la monnaie du pays. */
  price: string;
}

export interface StorePort {
  products: (ids: readonly string[]) => Promise<StoreProduct[]>;
  /** La feuille d'Apple. null : rien d'acheté. */
  request: (productId: string, owner: string) => Promise<StorePurchase | null>;
  /** Les achats pas encore marqués reçus. */
  unfinished: () => Promise<StorePurchase[]>;
  /** Les abonnements en cours de ce compte Apple, reçus ou non. */
  owned: () => Promise<StorePurchase[]>;
  /** Redemande ses achats à Apple (peut ouvrir la connexion au compte Apple). */
  sync: () => Promise<void>;
  finish: (purchase: StorePurchase) => Promise<void>;
  /** Un achat arrive (renouvellement, « Demander à acheter » accordé, achat fait ailleurs). */
  listen: (onPurchase: (purchase: StorePurchase) => void) => () => void;
}

export interface PurchaseDeps {
  store: () => Promise<StorePort>;
  send: (signed: string) => Promise<AppleTransactionResponse>;
  /** Relit la formule et ses compteurs. */
  refresh: () => Promise<unknown>;
  /** La formule telle que le serveur l'a dite en dernier. */
  known: () => MembershipStatus | null;
  /** Un achat vient d'être fait : ce que le serveur dit du renouvellement date d'avant lui. */
  onBought: () => void;
  /** L'attente avant de redemander la formule (voir `SETTLING_MS`). */
  pause: (ms: number) => Promise<void>;
}

/** Un achat signé par Apple avec une seconde d'avance sur le serveur n'est « pas encore commencé » pour lui. */
export const SETTLING_MS = 4_000;

export type PurchaseOutcome =
  /** La formule du membre, telle que le serveur la connaît maintenant. */
  | { kind: "active"; formula: MemberFormulaName }
  /** Achat reconnu, déjà terminé ou remboursé. */
  | { kind: "ended" }
  /** Refermé sans acheter : rien à dire. */
  | { kind: "cancelled" }
  /** « Demander à acheter » : un proche doit accepter. */
  | { kind: "approval" }
  /** Achat fait, réponse du serveur pas encore reçue : il est gardé et renvoyé. */
  | { kind: "kept" }
  /** Le serveur n'a pas pu vérifier l'achat : il reste chez Apple, et peut se représenter plus tard. */
  | { kind: "unverified" }
  /** L'abonnement de ce compte Apple est celui d'un autre membre. */
  | { kind: "otherMember" }
  /** Ce membre a déjà un abonnement qui se renouvelle, payé par un autre compte Apple. */
  | { kind: "otherApple" }
  /** Aucun abonnement à restaurer. */
  | { kind: "nothing" }
  /** Acheter est bloqué sur cet iPhone (Temps d'écran, appareil géré). */
  | { kind: "blocked" }
  | { kind: "failed" };

/** Le prix de chaque produit, par numéro : celui de l'App Store, déjà écrit. */
export type StorePrices = Readonly<Record<string, string>>;

export interface PurchaseFlow {
  /** null : l'App Store n'en a donné aucun. */
  prices: (productIds: readonly string[]) => Promise<StorePrices | null>;
  buy: (productId: string) => Promise<PurchaseOutcome>;
  /** Tous les abonnements en cours de ce compte Apple, même d'un produit retiré de la vente. */
  restore: () => Promise<PurchaseOutcome>;
  /** Le membre connecté : ses achats en attente partent, et les prochains sont suivis. La fonction rendue arrête tout. */
  start: (member: string) => () => void;
  /** Renvoie ce qui attend encore (connexion revenue, retour dans l'app). */
  retry: () => Promise<void>;
  /** Un achat attend-il la réponse du serveur ? */
  waiting: () => boolean;
  onWaiting: (listener: () => void) => () => void;
}

const codeOf = (error: unknown): string => {
  const code = typeof error === "object" && error !== null ? (error as { code?: unknown }).code : undefined;
  return typeof code === "string" ? code : "";
};

/** Ce que dit une erreur du magasin (les codes d'expo-iap). */
function storeFailure(error: unknown): PurchaseOutcome {
  const code = codeOf(error);
  if (code === "user-cancelled") return { kind: "cancelled" };
  if (code === "deferred-payment") return { kind: "approval" };
  if (code === "iap-not-available") return { kind: "blocked" };
  return { kind: "failed" };
}

/** Ce que le serveur refuse ; null : pas de réponse de sa part (réseau, panne, trop d'appels), il répondra plus tard. */
function refusal(error: unknown): "unverified" | "otherMember" | null {
  if (!(error instanceof ApiError)) return null;
  if (error.status === 422 && error.body.error === APPLE_PURCHASE_INVALID_ERROR) return "unverified";
  return error.status === 409 && error.body.error === APPLE_PURCHASE_OTHER_MEMBER_ERROR ? "otherMember" : null;
}

export function createPurchaseFlow({ store, send, refresh, known, onBought, pause }: PurchaseDeps): PurchaseFlow {
  let member: string | null = null;
  let unlisten: (() => void) | null = null;
  /** Les achats en cours d'envoi : le même arrive deux fois (la réponse de la feuille d'Apple, puis l'annonce). */
  const sending = new Map<string, Promise<PurchaseOutcome>>();
  /** Le serveur a répondu pour ceux-là : l'annonce qui suit n'est pas renvoyée. Reconnus à leur signature : Apple signe à nouveau un
   * achat qui change. Un remboursement, lui, n'est jamais annoncé ici (expo-iap passe les achats remboursés) : c'est le serveur qui
   * l'apprend d'Apple, et la formule relue le dit. */
  const settled = new Set<string>();
  /** Pas vérifiés : laissés chez Apple, et plus renvoyés tout seuls jusqu'au prochain départ (`start`). */
  const unverified = new Set<string>();
  /** Ceux-là attendent encore sa réponse. */
  let kept: ReadonlySet<string> = new Set();
  const listeners = new Set<() => void>();

  function setKept(ids: Iterable<string>): void {
    const next = new Set(ids);
    const changed = next.size !== kept.size;
    kept = next;
    if (changed) for (const listener of listeners) listener();
  }

  async function present(purchase: StorePurchase, from: StorePort): Promise<PurchaseOutcome> {
    const { signed } = purchase;
    if (signed === null) return { kind: "kept" };
    const sender = member;
    const foreign = isForeign(purchase);
    let outcome: PurchaseOutcome;
    try {
      const { result, formula } = await send(signed);
      outcome = result === "applied" ? { kind: "active", formula } : { kind: "ended" };
    } catch (error) {
      const refused = refusal(error);
      if (refused === null) {
        // L'achat d'un autre : la réponse peut être non, rien n'est donc promis. Le membre redemandera.
        if (foreign) return { kind: "failed" };
        settled.delete(signed);
        // Un autre compte s'est connecté entre-temps : rien à lui dire de cet achat.
        if (member === sender) setKept([...kept, purchase.id]);
        return { kind: "kept" };
      }
      outcome = { kind: refused };
    }
    // Le membre qui l'a payé existe toujours : son achat l'attend, sans être marqué reçu.
    if (foreign && outcome.kind === "otherMember") return outcome;
    if (outcome.kind === "unverified") {
      unverified.add(signed);
      setKept([...kept].filter((id) => id !== purchase.id));
      return outcome;
    }
    unverified.delete(signed);
    settled.add(signed);
    setKept([...kept].filter((id) => id !== purchase.id));
    // Un échec ici ne coûte rien : Apple représentera l'achat, et le serveur redira la même chose.
    await from.finish(purchase).catch(() => undefined);
    await refresh().catch(() => undefined);
    return outcome;
  }

  const isSettled = ({ signed }: StorePurchase) => signed !== null && settled.has(signed);
  const isUnverified = ({ signed }: StorePurchase) => signed !== null && unverified.has(signed);
  const isForeign = ({ owner }: StorePurchase) => owner !== null && owner !== member;

  /** La boutique, et les prochains achats du membre suivis : une seule fois, et dès qu'elle s'ouvre, même si ce n'est pas au départ. */
  async function open(): Promise<StorePort> {
    const from = await store();
    if (member !== null)
      unlisten ??= from.listen((purchase) => {
        if (!isSettled(purchase) && !isUnverified(purchase)) void handle(purchase, from);
      });
    return from;
  }

  /** `asked` : le membre l'a demandé. Sinon, l'achat d'un autre ne part pas. */
  function handle(purchase: StorePurchase, from: StorePort, asked = false): Promise<PurchaseOutcome> {
    // Le compte a changé entre l'achat et sa confirmation : il attend son membre, sans être marqué reçu.
    if (member === null) return Promise.resolve({ kind: "kept" });
    if (isForeign(purchase) && !asked) return Promise.resolve({ kind: "otherMember" });
    const running = sending.get(purchase.id);
    if (running) return running;
    const started = present(purchase, from).finally(() => sending.delete(purchase.id));
    sending.set(purchase.id, started);
    return started;
  }

  async function sendWaiting(from: StorePort): Promise<void> {
    const before = [...kept];
    const unfinished = await from.unfinished();
    // Un achat déjà marqué reçu, présenté à nouveau sans réponse (« Restaurer ») : il n'est plus que parmi les abonnements en cours.
    const again = before.length > 0 ? (await from.owned()).filter((one) => before.includes(one.id) && !unfinished.some(({ id }) => id === one.id)) : [];
    const found = new Set([...unfinished, ...again].map(({ id }) => id));
    // Apple ne le connaît plus (terminé entre-temps) : plus rien à attendre.
    setKept([...kept].filter((id) => found.has(id) || !before.includes(id)));
    for (const purchase of [...unfinished, ...again]) {
      if (isSettled(purchase)) await from.finish(purchase).catch(() => undefined);
      else if (!isUnverified(purchase)) await handle(purchase, from);
    }
  }

  /** Les abonnements en cours de ce compte Apple, présentés au serveur ; le plus utile à dire l'emporte. */
  async function presentOwned(purchases: readonly StorePurchase[], from: StorePort): Promise<PurchaseOutcome> {
    const outcomes: PurchaseOutcome[] = [];
    for (const purchase of purchases) outcomes.push(await handle(purchase, from, true));
    for (const kind of ["active", "kept", "unverified", "failed", "otherMember"] as const) {
      const found = outcomes.find((outcome) => outcome.kind === kind);
      if (found) return found;
    }
    return { kind: "nothing" };
  }

  async function retry(): Promise<void> {
    if (member === null) return;
    try {
      const from = await open();
      if (member !== null) await sendWaiting(from);
    } catch {
      // Le magasin ne répond pas : au prochain retour dans l'app.
    }
  }

  /** Avant la feuille d'Apple : ne jamais faire payer deux fois, ni payer pour l'abonnement d'un autre membre. `owned` : les
   * abonnements en cours de ce compte Apple. null : rien n'empêche de payer. */
  async function beforePaying(productId: string, owned: readonly StorePurchase[], from: StorePort): Promise<PurchaseOutcome | null> {
    const same = owned.find((purchase) => purchase.productId === productId && (purchase.willRenew === true || kept.has(purchase.id) || isUnverified(purchase)));
    if (same) return handle(same, from, true);
    // Pris hors de l'app (App Store, code), ou par un compte peut-être supprimé depuis : le serveur dit à qui il est, avant qu'on
    // ne paie.
    const unsure = owned.find((purchase) => purchase.owner !== member);
    const outcome = unsure ? await handle(unsure, from, true) : null;
    if (outcome && outcome.kind !== "active" && outcome.kind !== "ended") return outcome;
    // Un abonnement pris ailleurs qu'ici, qui se renouvelle ou dont on ne le sait pas encore : ce compte Apple-ci paierait en plus de
    // l'autre. Une formule offerte (`paidWithApple` faux) n'est prélevée nulle part : rien n'empêche de payer.
    const now = known();
    const renews = now?.willRenew === true || (now?.willRenew === null && now.paidWithApple === true);
    return owned.length === 0 && renews ? { kind: "otherApple" } : null;
  }

  /** L'achat que la feuille d'Apple vient de rendre à `buyer`. Reprendre un abonnement résilié, ou en choisir un moins cher, rend
   * l'achat en cours : il peut porter le numéro d'un compte supprimé depuis. Demandé ici, il part au serveur, qui dit à qui il est. */
  async function deliver(productId: string, purchase: StorePurchase, from: StorePort, buyer: string): Promise<PurchaseOutcome> {
    const asked = known()?.offers.find((offer) => offer.productId === productId)?.formula;
    onBought();
    const outcome = await handle(purchase, from, member === buyer);
    // Payé à l'instant, il ne peut être ni terminé, ni encore l'ancienne formule quand on en prend une au-dessus : l'heure d'Apple est
    // en avance sur celle du serveur. (Une formule au-dessous, elle, commence vraiment plus tard.)
    const early = outcome.kind === "ended" || (outcome.kind === "active" && asked === "miroir" && outcome.formula !== asked);
    if (!early) return outcome;
    await pause(SETTLING_MS);
    await refresh().catch(() => undefined);
    const now = known()?.formula ?? "gratuit";
    return now === "gratuit" ? outcome : { kind: "active", formula: now };
  }

  return {
    async prices(productIds) {
      try {
        const products = await (await open()).products(productIds);
        const priced = products.filter((product) => product.price !== "");
        // Un prix ne se coupe jamais en fin de ligne.
        return priced.length > 0 ? Object.fromEntries(priced.map((product) => [product.productId, product.price.replace(/\s/g, "\u00a0")])) : null;
      } catch {
        return null;
      }
    },

    async buy(productId) {
      const buyer = member;
      if (buyer === null) return { kind: "failed" };
      try {
        const from = await open();
        // Apple ne répond pas : on n'en déduit rien, sa feuille dira « déjà abonné ».
        const owned = await from.owned().catch((): null => null);
        const stop = owned && (await beforePaying(productId, owned, from));
        if (stop) return stop;
        try {
          const purchase = await from.request(productId, buyer);
          return purchase === null ? { kind: "cancelled" } : await deliver(productId, purchase, from, buyer);
        } catch (error) {
          if (codeOf(error) === "already-owned") return await presentOwned((await from.owned()).filter((one) => one.productId === productId), from);
          throw error;
        }
      } catch (error) {
        return storeFailure(error);
      }
    },

    async restore() {
      if (member === null) return { kind: "failed" };
      try {
        const from = await open();
        await from.sync();
        return await presentOwned(await from.owned(), from);
      } catch (error) {
        return storeFailure(error);
      }
    },

    start(next) {
      member = next.toLowerCase();
      settled.clear();
      unverified.clear();
      void retry();
      return () => {
        unlisten?.();
        unlisten = null;
        member = null;
        setKept([]);
      };
    },

    retry,
    waiting: () => kept.size > 0,
    onWaiting(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
