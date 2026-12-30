// La mémoire des boutiques partenaires ouvertes (décision du fondateur, 30
// décembre 2026). Une boutique partenaire signale elle-même l'achat : au retour,
// rien n'est demandé. Restée muette un jour entier, l'app demande UNE fois
// « Vous l'avez achetée ? », à la prochaine ouverture.
// Ne pas insister :
// - une fois par pièce, pour toujours (les 100 dernières pièces demandées) ;
// - une seule question pour toutes les visites en retard : la dernière boutique
//   ouverte ; les autres sont oubliées (« Je l'ai achetée » reste sur la pièce) ;
// - une visite de plus de 14 jours est oubliée sans rien demander.
// - « C'est bien cette pièce ? », fermée deux fois sans réponse : plus jamais
//   pour cet achat.
// Sur l'appareil, par compte : la pièce, son image, d'où et quand ; jamais
// envoyé. Stockage illisible : rien n'est demandé. Logique pure, le stockage est
// passé en paramètre (tests/achat-confirme.test.ts). Imports relatifs.
import { PURCHASE_CONTEXTS, type PurchaseContext, type QuestionStore } from "./purchase-question";
import { isWebUrl } from "./web-url";

export const SHOP_SILENCE_MS = 24 * 60 * 60 * 1000;
export const VISIT_KEPT_MS = 14 * SHOP_SILENCE_MS;
const MAX_VISITS = 10;
const MAX_ASKED = 100;

export interface ShopVisit {
  matchId: string;
  title: string;
  imageUrl: string;
  imageHdUrl: string | null;
  context: PurchaseContext;
  at: number;
}
interface ShopMemory {
  visits: ShopVisit[];
  asked: string[];
  /** Les achats signalés dans le doute, fermés sans réponse : un par fermeture. */
  passed: string[];
}

export const shopVisitsKey = (userId: string): string => `spotto.boutiques-ouvertes.${userId}`;

function readVisit(value: unknown, now: number): ShopVisit[] {
  const visit = value as Partial<ShopVisit> | null;
  if (typeof visit !== "object" || visit === null) return [];
  const { matchId, title, imageUrl, imageHdUrl, context, at } = visit;
  if (typeof matchId !== "string" || typeof title !== "string" || !isWebUrl(imageUrl) || typeof at !== "number") return [];
  if (!PURCHASE_CONTEXTS.some((known) => known === context) || at > now || now - at > VISIT_KEPT_MS) return [];
  return [{ matchId, title, imageUrl, imageHdUrl: isWebUrl(imageHdUrl) ? imageHdUrl : null, context: context as PurchaseContext, at }];
}

function readMemory(raw: string | null, now: number): ShopMemory {
  let value: Partial<Record<keyof ShopMemory, unknown>> | null = null;
  try {
    value = raw ? JSON.parse(raw) : null;
  } catch {
    // Illisible : elle repart de zéro.
  }
  const list = (kept: unknown): unknown[] => (Array.isArray(kept) ? kept : []);
  const ids = (kept: unknown) => list(kept).filter((id): id is string => typeof id === "string");
  return { visits: list(value?.visits).flatMap((visit) => readVisit(visit, now)), asked: ids(value?.asked), passed: ids(value?.passed) };
}

/** Une seule écriture à la fois : le retour d'une boutique et l'ouverture de l'app arrivent ensemble sur le site. */
let turn: Promise<unknown> = Promise.resolve();
function change<T>(store: QuestionStore, userId: string, now: number, by: (memory: ShopMemory) => { next?: ShopMemory; result: T }): Promise<T> {
  const done = turn.then(async () => {
    const key = shopVisitsKey(userId);
    const { next, result } = by(readMemory(await store.getItem(key), now));
    if (next) await store.setItem(key, JSON.stringify({ visits: next.visits.slice(-MAX_VISITS), asked: next.asked.slice(-MAX_ASKED), passed: next.passed.slice(-MAX_ASKED) }));
    return result;
  });
  turn = done.catch(() => {});
  return done;
}

const without = (memory: ShopMemory, matchId: string) => memory.visits.filter((visit) => visit.matchId !== matchId);

/** Une boutique partenaire vient d'être quittée : elle a un jour pour signaler l'achat. */
export function noteShopVisit(store: QuestionStore, userId: string, visit: ShopVisit): Promise<void> {
  return change(store, userId, visit.at, (memory) => ({
    next: memory.asked.includes(visit.matchId) ? undefined : { ...memory, visits: [...without(memory, visit.matchId), visit] },
    result: undefined,
  }));
}

/** La pièce à demander maintenant : la dernière ouverte parmi celles restées muettes un jour entier. */
export function silentVisit(store: QuestionStore, userId: string, now: number): Promise<ShopVisit | null> {
  return change(store, userId, now, ({ visits }) => ({
    result: visits.filter((visit) => now - visit.at >= SHOP_SILENCE_MS).reduce<ShopVisit | null>((last, visit) => (last && last.at > visit.at ? last : visit), null),
  }));
}

/** Réserve la question pour cette pièce, avant de la montrer ; false : déjà posée un jour. `late` : elle vaut pour toutes les
 * visites en retard, oubliées avec elle. */
export function claimPieceQuestion(store: QuestionStore, userId: string, matchId: string, now: number, late: "keep" | "forget" = "keep"): Promise<boolean> {
  return change(store, userId, now, (memory) => {
    if (memory.asked.includes(matchId)) return { result: false };
    const visits = without(memory, matchId).filter((visit) => late === "keep" || now - visit.at < SHOP_SILENCE_MS);
    return { next: { ...memory, visits, asked: [...memory.asked, matchId] }, result: true };
  });
}

/** Signalées par la boutique, ou déjà dans Mes achats : plus rien à demander pour elles. */
export function forgetShopVisits(store: QuestionStore, userId: string, matchIds: readonly string[], now: number): Promise<void> {
  return change(store, userId, now, (memory) => {
    const visits = memory.visits.filter((visit) => !matchIds.includes(visit.matchId));
    return { next: visits.length < memory.visits.length ? { ...memory, visits } : undefined, result: undefined };
  });
}

/** « C'est bien cette pièce ? » fermée sans réponse. */
export function passDoubt(store: QuestionStore, userId: string, id: string, now: number): Promise<void> {
  return change(store, userId, now, (memory) => ({ next: { ...memory, passed: [...memory.passed, id] }, result: undefined }));
}

/** Fermée deux fois : on n'insiste plus. */
export function doubtsLeftAlone(store: QuestionStore, userId: string, now: number): Promise<ReadonlySet<string>> {
  return change(store, userId, now, ({ passed }) => ({ result: new Set(passed.filter((id, index) => passed.indexOf(id) < index)) }));
}
