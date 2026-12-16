// Croquis 45 « Ne plus attendre sans rien faire » (validé par le fondateur le 16 décembre 2026 ; analyse « expérience »
// n° 7) : pendant l'attente d'une recherche, « Continuer à naviguer » rend l'app au membre sans rien abandonner. La
// requête continue (le serveur va de toute façon au bout d'une recherche dont il a reçu la photo : lot « recherche
// coupée », lib/spot-recovery.ts), et son issue arrive ici, où que soit le membre dans l'app :
// - la bannière « Votre pièce est trouvée · Voir », avec un petit retour haptique (components/search-ready-banner.tsx) ;
// - la mention « Nouveau » sur sa case de « Récemment spottées » tant qu'elle n'est pas ouverte (lib/recent-search-state.ts) ;
// - l'app en arrière-plan, et seulement si les notifications sont déjà permises : une notification locale
//   (lib/search-ready-notification.ts ; jamais de demande d'autorisation).
// En mémoire seulement : rien n'est écrit sur l'appareil ni envoyé. Un autre compte connecté entre-temps ne voit jamais
// ce qui appartient au précédent (forgetBackgroundSearches). Logique sans écran, testée (tests/attente-libre.test.ts).
// Imports relatifs : fichier lu par vitest.
import type { SpotResult } from "../api/types";
import { t } from "../i18n";
import { formatPrice } from "./format";
import type { Locale } from "./preferences";

/** La bannière disparaît d'elle-même au bout de ce temps (comme une bannière d'iOS), sauf avec VoiceOver ; la case
 * garde « Nouveau » tant que la recherche n'est pas ouverte. */
export const READY_BANNER_MS = 6_000;

/** Ce que dit la bannière : `found` (des propositions), `empty` (rien trouvé), `failed` (la recherche n'a pas abouti),
 * `running` (issue encore inconnue : son résultat arrivera dans « Récemment spottées »). */
export type ReadyKind = "found" | "empty" | "failed" | "running";

export interface ReadySearch {
  /** Un numéro propre à cette issue : la bannière s'en va par lui, jamais celle d'une issue plus récente. */
  id: number;
  kind: ReadyKind;
  searchId: string | null;
  /** `found` : le nombre de propositions, le prix le plus bas (une seule devise, sinon rien) et la vignette de la première. */
  count: number;
  from: { amount: number; currency: string } | null;
  imageUrl: string | null;
  /** Le résultat tel que la recherche l'a rendu, remis à l'écran Résultat par « Voir » (null : à relire). */
  result: SpotResult | null;
}

/** L'issue d'une recherche confiée à l'arrière-plan, telle que l'écran d'attente l'aurait reçue. */
export type HandedIssue =
  /** Un résultat (succès, rien trouvé, ou échec gardé par lib/spot-identify.ts) ; `result` : la copie de ce lancement. */
  | { kind: "result"; searchId: string | null; result: SpotResult | null }
  /** Issue inconnue (réseau perdu, recherche encore en cours à la limite). */
  | { kind: "unsettled"; searchId: string }
  /** Annulée (aucune bannière). */
  | { kind: "cancelled" }
  /** Tout autre repli de l'écran d'attente (vidéo sans pièce repérée, image non préparée…) : « n'a pas abouti ». */
  | { kind: "other" };

export interface BackgroundState {
  /** Les recherches confiées encore en cours. */
  running: number;
  /** L'issue que montre la bannière (la plus récente), ou rien. */
  ready: ReadySearch | null;
  /** Les recherches arrivées pendant la navigation et pas encore ouvertes : « Nouveau » sur leur case. */
  fresh: ReadonlySet<string>;
}

const EMPTY: BackgroundState = { running: 0, ready: null, fresh: new Set() };
let state: BackgroundState = EMPTY;
let nextTicket = 1;
let nextReady = 1;
/** Les tickets encore attendus : une issue arrivée pour un ticket oublié (autre compte, déconnexion) est ignorée. */
const pending = new Set<number>();
const listeners = new Set<() => void>();
const arrivals = new Set<(ready: ReadySearch) => void>();

function publish(next: BackgroundState): void {
  state = next;
  for (const listener of [...listeners]) listener();
}

/** useSyncExternalStore : s'abonner, et la valeur du moment (le même objet tant que rien ne change). */
export function subscribeBackground(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function backgroundSnapshot(): BackgroundState {
  return state;
}

/** Une issue vient d'arriver (la bannière : retour haptique, VoiceOver, notification ; l'accueil : relire l'historique). */
export function onBackgroundArrival(listener: (ready: ReadySearch) => void): () => void {
  arrivals.add(listener);
  return () => {
    arrivals.delete(listener);
  };
}

/** « Continuer à naviguer » : l'écran d'attente confie sa recherche en cours ; rend le ticket de son issue. */
export function handOverSearch(): number {
  const ticket = nextTicket++;
  pending.add(ticket);
  publish({ ...state, running: state.running + 1 });
  return ticket;
}

/** Ce que la bannière dit d'un résultat. Le nombre : les propositions connues à cet instant (d'autres boutiques peuvent
 * arriver ensuite sur la page) ; « dès » : seulement quand tous les prix ont la même devise. */
export function readyFromResult(result: SpotResult | null, searchId: string | null, id: number): ReadySearch {
  const base = { id, searchId: searchId ?? result?.searchId ?? null, count: 0, from: null, imageUrl: null, result };
  if (!result) return { ...base, kind: searchId ? "found" : "failed" };
  if (result.status !== "success") {
    // Lu et terminé sans pièce (« rien trouvé ») : la page dit quoi faire ; sinon, une panne ou un refus.
    return { ...base, kind: result.failReason === "no_match" ? "empty" : result.failReason === "running" ? "running" : "failed" };
  }
  // Les propositions de la recherche visuelle, puis celles des boutiques déjà arrivées (une recherche peut n'avoir que
  // celles-là) ; chacune une fois.
  const seen = new Set<string>();
  const pieces = [...result.pieces, ...(result.complement?.shopping ?? []), ...(result.complement?.words ?? [])].filter((piece) => !seen.has(piece.id) && seen.add(piece.id));
  if (pieces.length === 0) return { ...base, kind: "empty" };
  const priced = pieces.filter((piece) => typeof piece.priceFrom === "number" && piece.priceFrom > 0 && typeof piece.currency === "string");
  const currencies = new Set(priced.map((piece) => piece.currency));
  const lowest = currencies.size === 1 ? Math.min(...priced.map((piece) => piece.priceFrom as number)) : null;
  return {
    ...base,
    kind: "found",
    count: pieces.length,
    from: lowest !== null ? { amount: lowest, currency: priced[0]!.currency as string } : null,
    imageUrl: pieces[0]!.imageUrl || null,
  };
}

/** L'issue d'une recherche confiée. Une recherche trouvée prend « Nouveau » jusqu'à son ouverture (seules celles-là
 * paraissent dans « Récemment spottées »). Annulée, ou ticket oublié : rien. */
export function settleHandedOver(ticket: number, issue: HandedIssue): void {
  if (!pending.delete(ticket)) return;
  const running = Math.max(0, state.running - 1);
  if (issue.kind === "cancelled") {
    publish({ ...state, running });
    return;
  }
  const id = nextReady++;
  const ready: ReadySearch =
    issue.kind === "result"
      ? readyFromResult(issue.result, issue.searchId, id)
      : issue.kind === "unsettled"
        ? { id, kind: "running", searchId: issue.searchId, count: 0, from: null, imageUrl: null, result: null }
        : { id, kind: "failed", searchId: null, count: 0, from: null, imageUrl: null, result: null };
  const fresh = ready.kind === "found" && ready.searchId ? new Set([...state.fresh, ready.searchId]) : state.fresh;
  publish({ running, ready, fresh });
  for (const listener of [...arrivals]) listener(ready);
}

/** La bannière s'en va (« Voir », glissée vers le haut, ou au bout de READY_BANNER_MS) : seulement l'issue `id`. */
export function dismissReady(id: number): void {
  if (state.ready?.id !== id) return;
  publish({ ...state, ready: null });
}

/** La recherche est ouverte (sa case, la bannière, la notification) : plus de « Nouveau », plus de bannière pour elle. */
export function markSearchOpened(searchId: string): void {
  const bannerFor = state.ready?.searchId === searchId;
  if (!state.fresh.has(searchId) && !bannerFor) return;
  const fresh = new Set(state.fresh);
  fresh.delete(searchId);
  publish({ ...state, fresh, ready: bannerFor ? null : state.ready });
}

export function isFreshSearch(current: BackgroundState, searchId: string): boolean {
  return current.fresh.has(searchId);
}

/** Déconnexion ou autre compte : tout est oublié ; une issue encore attendue n'affichera rien. */
export function forgetBackgroundSearches(): void {
  pending.clear();
  publish(EMPTY);
}

/** Le titre et la ligne de la bannière (et de la notification locale), dans la langue de l'app. */
export function readyTexts(ready: ReadySearch, locale: Locale): { title: string; detail: string | null } {
  switch (ready.kind) {
    case "found": {
      const count = ready.count > 0 ? t.result.count(ready.count, null) : null;
      const from = ready.from ? t.searchReady.from(formatPrice(ready.from.amount, ready.from.currency, locale)) : null;
      return { title: t.searchReady.found, detail: [count, from].filter(Boolean).join(" · ") || null };
    }
    case "empty":
      return { title: t.searchReady.empty, detail: null };
    case "running":
      return { title: t.searchRecovery.runningTitle, detail: t.searchReady.runningDetail };
    case "failed":
      return { title: t.searchReady.failed, detail: null };
  }
}

/** Tests seulement : comme au démarrage de l'app. */
export function __resetBackgroundSearches(): void {
  pending.clear();
  listeners.clear();
  arrivals.clear();
  nextTicket = 1;
  nextReady = 1;
  state = EMPTY;
}
