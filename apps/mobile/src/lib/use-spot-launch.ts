// Enchaînement de l'écran unique du Spotter (lot 4 ter) : « Spotter cette pièce », l'attente, les replis. La logique
// sans écran est dans spot-launch.ts (testée).
// Décision du fondateur du 16 décembre 2026 (au soir) : plus d'analyse automatique d'une vidéo par l'IA, donc plus
// d'accord à demander ni de repli « pièce non repérée » ici : une vidéo passe par le choix du moment (spot/video.tsx)
// et arrive sur cet écran comme une photo, avec la zone à entourer.
import { useCallback, useEffect, useRef, useState } from "react";
import { useFocusEffect, useRouter } from "expo-router";
import { Image } from "expo-image";
import { acceptLanguage } from "../i18n";
import { clearLastSpotResult, getLastSpotResult } from "../api/spotSession";
import { track } from "./analytics";
import { closeSpotter } from "./spot-navigation";
import { monthRefusal } from "./month-searches";
import { draftImageUri, getDraft, type PieceAi, type SpotDraft } from "./spot-draft";
import { launchPhoto, photoCrop, recheckSearch, relaunchDraft, type LaunchOutcome } from "./spot-launch";
import { getSpotVideo } from "./spot-video";
import { rememberLaunch } from "./your-piece";
import { notifyAppForeground, recheckOnReturn, type UnsettledState } from "./spot-recovery";
import { searchCountryFrom } from "./foreign-shop";
import { handOverSearch, settleHandedOver, type HandedIssue } from "./background-search";
import { HERO_PREFETCH_MS, heroPrefetchUri, holdBeforeOpen, WAITING_ENTRY } from "./waiting-timeline";
import { settleSea } from "./waiting-sea";
import { useForegroundReturn } from "./use-foreground-return";
import type { CropRect } from "@monapp/shared-types";
import type { WaitingImage } from "../components/spot-waiting";

/** États de l'écran unique ; pendant « working », l'attente occupe tout
 * l'écran. `cancelled` : retour après « Annuler » (la recherche a pu
 * continuer). `unsettled` : recherche coupée dont l'issue reste inconnue. */
export type LaunchPhase =
  | { kind: "ask"; cancelled?: boolean }
  | { kind: "working" }
  | { kind: "unsettled"; searchId: string; state: UnsettledState };

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Avant d'ouvrir les résultats depuis l'attente (build 7) : au moins 500 ms de squelette depuis le toucher, et la
 * grande image préchargée (500 ms au plus ; un échec ne retient rien) ; pendant ce temps, les vagues se posent sur l'image
 * que les résultats reprennent. Tout en même temps. */
export async function waitBeforeResults(startedAt: number): Promise<void> {
  const uri = heroPrefetchUri(getLastSpotResult(), searchCountryFrom(acceptLanguage()));
  const prefetch = uri ? Image.prefetch(uri, "memory-disk").catch(() => false) : Promise.resolve(false);
  await Promise.all([delay(holdBeforeOpen(Date.now() - startedAt)), Promise.race([Promise.all([prefetch, settleSea()]), delay(HERO_PREFETCH_MS)])]);
}

function draftImage(draft: SpotDraft, crop = draft.crop): WaitingImage | null {
  const uri = draftImageUri(draft);
  return uri ? { source: { uri }, size: draft.imageSize, crop } : null;
}

/** Chaque lancement a son numéro : le résultat d'un lancement annulé est
 * ignoré. Le résultat s'ouvre par-dessus l'écran : la vidéo (s'il y en a une)
 * reste ouverte pour les corrections, et un retour ramène à la question, mots
 * compris. */
function useLaunchRun(auto: boolean) {
  const router = useRouter();
  const [phase, setPhase] = useState<LaunchPhase>(auto ? { kind: "working" } : { kind: "ask" });
  const [waitingImage, setWaitingImage] = useState<WaitingImage | null>(null);
  const run = useRef<{ id: number; controller: AbortController | null; startedAt: number }>({ id: 0, controller: null, startedAt: Date.now() });
  const showingResult = useRef(false);
  // L'image partie avec le lancement en cours.
  const launchedUri = useRef<string | null>(null);
  // Croquis 45 « Ne plus attendre sans rien faire » (validé par le fondateur le 16 décembre 2026) : les lancements
  // confiés à l'arrière-plan par « Continuer à naviguer » (leur numéro → le ticket de lib/background-search.ts). Leur
  // issue n'ouvre plus rien ici : elle part à la bannière, où que soit le membre.
  const handedOver = useRef(new Map<number, number>());

  useFocusEffect(
    useCallback(() => {
      if (!showingResult.current) return;
      showingResult.current = false;
      setPhase({ kind: "ask" });
    }, [])
  );
  // Quitter l'écran abandonne la requête en cours ; son numéro reste dans le
  // brouillon : relancée à l'identique, elle est relue, pas repayée. Le numéro
  // change aussi : un résultat attendu (squelette, préchargement) ne s'ouvre plus.
  useEffect(
    () => () => {
      run.current.controller?.abort();
      run.current = { ...run.current, id: run.current.id + 1, controller: null };
    },
    []
  );

  function begin(image: WaitingImage | null) {
    run.current.controller?.abort();
    const controller = new AbortController();
    run.current = { id: run.current.id + 1, controller, startedAt: Date.now() };
    const sent = image?.source as { uri?: unknown } | undefined;
    launchedUri.current = typeof sent?.uri === "string" ? sent.uri : null;
    setWaitingImage(image);
    setPhase({ kind: "working" });
    return { id: run.current.id, signal: controller.signal };
  }
  const isCurrent = (id: number) => id === run.current.id;
  function stop() {
    run.current.controller?.abort();
    run.current = { ...run.current, id: run.current.id + 1, controller: null };
  }
  /** « Continuer à naviguer » : le lancement en cours n'est plus suivi par l'écran, mais sa requête n'est PAS
   * abandonnée (l'écran quitté ne l'annule plus : plus de contrôleur à lui). false : rien ne tourne (le résultat
   * s'ouvre déjà, ou le lancement attend autre chose qu'une recherche) — l'écran reste. */
  function handOver(): boolean {
    if (!run.current.controller) return false;
    handedOver.current.set(run.current.id, handOverSearch());
    run.current = { ...run.current, id: run.current.id + 1, controller: null };
    return true;
  }
  /** Fin d'un lancement : résultats, ou état de repli (sauf annulation). */
  /** Build 7 : les résultats s'ouvrent après le squelette minimal et le préchargement de la grande image, sans
   * animation (`entree: "attente"`, app/(app)/_layout.tsx) ; le squelette reste affiché jusque-là, « Annuler »
   * compris. Un « Annuler », un nouveau lancement ou l'écran quitté pendant ce temps : rien ne s'ouvre. Le numéro
   * change avant d'ouvrir : jamais deux ouvertures pour un lancement. */
  async function settle(id: number, outcome: LaunchOutcome) {
    const ticket = handedOver.current.get(id);
    if (ticket !== undefined) {
      handedOver.current.delete(id);
      settleHandedOver(ticket, handedIssue(outcome));
      return;
    }
    if (!isCurrent(id) || outcome.kind === "cancelled") return;
    run.current.controller = null;
    if (outcome.kind === "result") {
      await waitBeforeResults(run.current.startedAt);
      if (!isCurrent(id)) return;
      run.current = { ...run.current, id: run.current.id + 1, controller: null };
      showingResult.current = true;
      // Version 6 : l'image vue, sa zone, son moment et ses mots prennent le numéro de cette recherche (lib/your-piece.ts).
      rememberLaunch(outcome.searchId, getDraft(), launchedUri.current, getSpotVideo() !== null);
      const params: Record<string, string> = { entree: WAITING_ENTRY };
      if (outcome.searchId) params.searchId = outcome.searchId;
      router.push({ pathname: "/spot/result", params });
    } else setPhase(outcome);
  }
  return { router, phase, setPhase, waitingImage, setWaitingImage, begin, isCurrent, stop, handOver, settle };
}

/** L'issue d'un lancement confié à l'arrière-plan, pour la bannière : un résultat (avec la copie gardée par
 * lib/spot-identify.ts pour l'écran Résultat, si c'est bien la sienne), une issue inconnue ou une annulation. */
export function handedIssue(outcome: LaunchOutcome): HandedIssue {
  if (outcome.kind === "result") {
    const memory = getLastSpotResult();
    const mine = memory && (outcome.searchId === null || memory.searchId === outcome.searchId) ? memory : null;
    return { kind: "result", searchId: outcome.searchId, result: mine };
  }
  if (outcome.kind === "unsettled") return { kind: "unsettled", searchId: outcome.searchId };
  return { kind: "cancelled" };
}

export interface LaunchInput {
  /** La photo, la capture ou l'image du moment d'une vidéo (son brouillon). */
  draft: SpotDraft | null;
  query: string;
  /** La zone entourée sur l'écran (« Spotter cette pièce » l'attend). */
  crop: CropRect | null;
  /** Lancer dès l'ouverture (photo entière remise par la recherche d'image d'iOS). */
  auto: boolean;
  /** Précision par écrit (lot 7A) : la note qui annonce que les mots peuvent partir vers les boutiques est affichée sous le champ. */
  shopsNoteShown?: boolean;
  /** Précision par écrit avec l'IA (lot 7B) : mots écrits, fonction allumée, accord donné. */
  pieceAi?: boolean;
  /** Formules (croquis « limite » validé par le fondateur le 30 décembre 2026) : la part du mois utilisée (`reached`), ou
   * refusée par le serveur, `show` ouvre la feuille et l'écran reste là (photo, pièce entourée, mots). null : sans
   * formules, le refus s'affiche sur l'écran Résultat, comme avant. */
  monthLimit?: { reached: boolean; show: (resumesOn: string | null) => void } | null;
}

export function useSpotLaunch({ draft, query, crop, auto, shopsNoteShown = false, pieceAi = false, monthLimit = null }: LaunchInput) {
  const flow = useLaunchRun(auto);
  const { router, setPhase } = flow;

  /** Le refus du mois ne quitte pas l'écran ; tout le reste suit son chemin (confié à l'arrière-plan compris). */
  function settle(id: number, outcome: LaunchOutcome) {
    const refusal = monthLimit && flow.isCurrent(id) && outcome.kind === "result" ? monthRefusal(getLastSpotResult()) : null;
    if (!monthLimit || !refusal) return void flow.settle(id, outcome);
    flow.stop();
    clearLastSpotResult();
    setPhase({ kind: "ask" });
    monthLimit.show(refusal.resumesOn);
  }

  async function runPhoto(withPieceAi: PieceAi = pieceAi, chosen = crop) {
    if (!draft) return closeSpotter(router);
    if (monthLimit?.reached) return monthLimit.show(null);
    const zone = chosen ?? photoCrop(draft);
    const { id, signal } = flow.begin(draftImage(draft, zone));
    settle(id, await launchPhoto(draft, signal, zone, query, shopsNoteShown, withPieceAi));
  }
  // Recherche coupée (lib/spot-recovery.ts) : « Relancer » reprend le même
  // brouillon (photo, ou image du moment de la vidéo) ; « Vérifier à nouveau »
  // ne fait que relire.
  async function relaunch() {
    const current = getDraft();
    if (!current) return closeSpotter(router);
    const { id, signal } = flow.begin(draftImage(current));
    settle(id, await relaunchDraft(current, signal));
  }
  async function recheck(searchId: string) {
    const current = getDraft();
    const { id, signal } = flow.begin(current ? draftImage(current) : flow.waitingImage);
    settle(id, await recheckSearch(searchId, signal));
  }
  // Retour dans l'app : le lancement en cours relit sa recherche ; une
  // recherche restée sans issue est relue (gratuit), jamais relancée seule.
  useForegroundReturn(() => {
    notifyAppForeground();
    if (flow.phase.kind === "unsettled" && recheckOnReturn(flow.phase.state)) void recheck(flow.phase.searchId);
  });

  /** « Spotter cette pièce » : la zone entourée part à l'identification. */
  function launch() {
    void runPhoto();
  }

  useEffect(() => {
    if (auto) launch();
    // Une seule fois, à l'ouverture.
  }, []);

  return {
    phase: flow.phase,
    waitingImage: flow.waitingImage,
    launch,
    /** Lot 7B : avec l'IA, ou sans (« Non merci ») ; « shown » : la pièce écrite est déjà repérée, `zone` est la sienne. */
    launchPhotoWith: (withPieceAi: PieceAi, zone?: CropRect) => void runPhoto(withPieceAi, zone),
    cancel: () => {
      flow.stop();
      track("spot_cancelled");
      // Relancée sans rien changer, la recherche annulée est relue (jamais repayée).
      setPhase({ kind: "ask", cancelled: true });
    },
    close: () => {
      flow.stop();
      closeSpotter(router);
    },
    /** Croquis 45 : « Continuer à naviguer » — la recherche continue en arrière-plan, le parcours se referme comme
     * « Fermer » (retour à Spotter) ; son issue arrive par la bannière (components/search-ready-banner.tsx). */
    leave: () => {
      // Aucune statistique de plus : le catalogue des événements est fermé (lib/analytics-events.ts).
      if (!flow.handOver()) return;
      closeSpotter(router);
    },
    relaunch: () => void relaunch(),
    recheck: () => void (flow.phase.kind === "unsettled" && recheck(flow.phase.searchId)),
    ask: () => setPhase({ kind: "ask" }),
  };
}
