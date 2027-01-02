// Lot limites annoncées (2026-11-03) : le compteur des recherches partagé par
// l'accueil du Spotter et l'écran de cadrage. Relu à chaque visite si la
// dernière lecture a plus de 20 s, après chaque recherche lancée, et une fois
// minuit (ou le renouvellement) passé ; jamais en boucle. Lecture échouée :
// rien n'est annoncé, rien n'est bloqué. La logique est dans search-limits.ts (testée).
// Formules : le compteur du mois et la feuille de la limite viennent d'ici aussi (lib/month-searches.ts, testé) ;
// serveur sans formules : tout ce qui suit rend exactement ce qu'il rendait.
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useFocusEffect } from "expo-router";
import { getActiveLocale } from "../i18n";
import { fetchSearchCapacity } from "./api";
import { useAuth } from "./auth-context";
import { ensureMembership, membership, onMembership, refreshMembership } from "./membership";
import { counterNotice, createMembershipRereads, dayNotice, membershipMoved, monthReached, monthSearches } from "./month-searches";
import { capacityCopy, createLimitsStore, deviceClock, limitsNotice, nextBoundary, onSearchLaunched, remainingNotice, type LimitsNotice } from "./search-limits";
import type { CapacityFailReason } from "./spot-capacity";
import { storeAvailable } from "./store-purchase";
import { useMembership, useMembershipReading, useMembershipRecalled } from "./use-membership";

const store = createLimitsStore(fetchSearchCapacity);
onSearchLaunched(store.markStale);

const rereads = createMembershipRereads(membership, refreshMembership);
onSearchLaunched(rereads.markLaunched);
// Autre formule, nouvelle période ou recherches gagnées : le compteur lu avant ne vaut plus.
let knownMember = membership();
onMembership(() => {
  const next = membership();
  if (membershipMoved(knownMember, next)) store.markStale();
  knownMember = next;
});

// Un minuteur long peut être suspendu (app en arrière-plan) : jamais plus d'une heure, puis il se recale.
const MAX_TIMER_MS = 3_600_000;

export function useSearchLimits() {
  const { session } = useAuth();
  const owner = session?.user.id ?? null;
  const read = useCallback(() => store.current(owner), [owner]);
  const status = useSyncExternalStore(store.subscribe, read, read);
  const [now, setNow] = useState(() => Date.now());
  const member = useMembership();
  const reading = useMembershipReading();
  const recalled = useMembershipRecalled();
  const month = monthSearches(member, status, now, storeAvailable());

  /** Une recherche a pu partir : les deux compteurs relus s'ils ne valent plus (rien sinon). */
  const reread = useCallback(() => {
    setNow(Date.now());
    void store.refresh(owner);
    // Demandée ici si la connexion manquait au premier affichage ; déjà connue (ou serveur sans formules) : rien ne part.
    void ensureMembership(owner);
    void rereads.check(Date.now());
  }, [owner]);
  useFocusEffect(reread);
  // La formule vient de changer : le compteur suit, sans attendre la visite suivante (rien s'il vaut encore).
  useEffect(() => {
    if (member) void store.refresh(owner);
  }, [member, owner]);

  // À minuit (ou au renouvellement), l'annonce tombe d'elle-même : « Lancer »
  // n'attend pas une nouvelle visite. La relecture viendra à la prochaine visite.
  useEffect(() => {
    const boundary = nextBoundary(status, now);
    if (boundary === null) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(boundary - now + 1_000, MAX_TIMER_MS));
    return () => clearTimeout(timer);
  }, [status, now]);

  // Formules : la date du membre passée, écran ouvert, les deux compteurs repartent (une seule demande par date).
  const periodEnd = member ? Date.parse(member.periodEnd) : null;
  useEffect(() => {
    if (periodEnd === null) return;
    if (periodEnd <= now) {
      void rereads.check(now).then(() => store.refresh(owner));
      return;
    }
    const timer = setTimeout(() => setNow(Date.now()), Math.min(periodEnd - now + 1_000, MAX_TIMER_MS));
    return () => clearTimeout(timer);
  }, [periodEnd, now, owner]);

  // Précision par écrit (lot 7A) : le serveur dit que les mots peuvent partir vers les boutiques (la note sous le champ le dit alors).
  // Lot 7B : la précision par écrit avec l'IA est allumée sur le serveur (note sous le champ, demande d'accord).
  // Croquis 48 : `remaining`, la ligne des recherches restantes de l'écran où l'on entoure (toujours, compteur connu).
  const today = month ? dayNotice(month, status, now) : null;
  // La part du mois attend qu'on sache si le serveur a les formules : l'encadré d'avant passait un instant, puis laissait place au compteur.
  const known = (notice: LimitsNotice | null) => (reading && (notice?.kind === "month_used_up" || notice?.kind === "month_low") ? null : notice);
  return {
    notice: month ? today : known(limitsNotice(status, now)),
    remaining: month ? counterNotice(month, today) : known(remainingNotice(status, now)),
    /** Formules : « 212 recherches restantes », toujours là pour un compte gratuit ; null : sans formules, ou abonné. */
    counter: month ? counterNotice(month) : null,
    /** Son mois vient de finir, le nouveau nombre n'est pas encore lu : sa ligne garde sa place, la page ne bouge pas. */
    counterRoom: month?.formula === "free" && month.counter === null,
    /** Formules : la part du mois utilisée (`reached`), une recherche demandée ouvre la feuille (components/limit-sheet.tsx) ;
     * null : sans formules, le refus garde ses messages d'avant. Le compteur gardé de la dernière ouverture n'arrête rien : une
     * formule a pu s'ouvrir depuis, et le serveur n'a pas répondu (même après une lecture échouée). */
    month: month ? { reached: !recalled && monthReached(month) } : null,
    refresh: () => Promise.all([store.refresh(owner, true), membership() ? refreshMembership().catch(() => null) : null]).then(() => undefined),
    reread,
    wordsShop: status?.wordsShop === true,
    namedPieceAi: status?.namedPieceAi === true,
  };
}

/** Messages de limite (écran Résultat, « Que cherchez-vous ? »), avec le
 * dernier compteur lu : celui de ce compte, lu à l'accueil ou au cadrage. */
export function capacityMessages(reason: CapacityFailReason, resumesOn?: string | null): [string, string] {
  return capacityCopy(reason, resumesOn, store.latest(), Date.now(), getActiveLocale(), deviceClock, membership()?.formula ?? null);
}
