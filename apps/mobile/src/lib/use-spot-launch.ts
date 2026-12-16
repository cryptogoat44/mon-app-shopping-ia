// Enchaînement de l'écran unique du Spotter (lot 4 ter) : « Lancer », l'accord
// au premier usage, l'attente, les replis. La logique sans écran est dans
// spot-launch.ts (testée).
import { useCallback, useEffect, useRef, useState } from "react";
import { useFocusEffect, useRouter } from "expo-router";
import { Image } from "expo-image";
import { acceptLanguage, t } from "../i18n";
import { getLastSpotResult } from "../api/spotSession";
import { recordVideoAiChoice } from "./api";
import { track } from "./analytics";
import { closeSpotter } from "./spot-navigation";
import { draftImageUri, getDraft, type SpotDraft } from "./spot-draft";
import { checkVideoAi, identifyNextMoment, launchPhoto, launchVideo, photoCrop, recheckSearch, relaunchDraft, type LaunchOutcome, type VideoAiChoice, type VideoAiReadiness } from "./spot-launch";
import { notifyAppForeground, recheckOnReturn, type UnsettledState } from "./spot-recovery";
import { searchCountryFrom } from "./foreign-shop";
import { handOverSearch, settleHandedOver, type HandedIssue } from "./background-search";
import { HERO_PREFETCH_MS, heroPrefetchUri, holdBeforeOpen, WAITING_ENTRY } from "./waiting-timeline";
import { useForegroundReturn } from "./use-foreground-return";
import type { CropRect } from "@monapp/shared-types";
import type { AutoFailure } from "./video-auto";
import type { FramePreview, OpenedVideo } from "./video-timeline";
import type { WaitingImage } from "../components/spot-waiting";

/** États de l'écran unique ; pendant « working », l'attente occupe tout
 * l'écran. `cancelled` : retour après « Annuler » d'une photo (la recherche a
 * pu continuer). `unsettled` : recherche coupée dont l'issue reste inconnue. */
export type LaunchPhase =
  | { kind: "ask"; cancelled?: boolean }
  | { kind: "consent" }
  | { kind: "working" }
  | { kind: "not_found" }
  | { kind: "failed"; reason: Exclude<AutoFailure, "consent"> | "check" }
  | { kind: "prepare_failed" }
  | { kind: "unsettled"; searchId: string; state: UnsettledState };

/** Disponibilité de l'IA et accord de la personne : demandés en arrière-plan
 * dès l'ouverture (vidéo seulement), redemandés au lancement en cas d'échec. */
function useVideoAiReadiness(active: boolean) {
  const pending = useRef<Promise<VideoAiReadiness> | null>(null);
  const [readiness, setReadiness] = useState<VideoAiReadiness | null>(null);
  const load = useCallback(() => {
    const request = checkVideoAi();
    pending.current = request;
    request.then(
      (value) => pending.current === request && setReadiness(value),
      () => {
        if (pending.current === request) pending.current = null;
      }
    );
    return request;
  }, []);
  useEffect(() => {
    if (active) load().catch(() => undefined);
  }, [active, load]);
  /** Choix fait sur cet écran : une réponse plus ancienne, arrivée en retard, est ignorée. */
  function decide(choice: VideoAiChoice) {
    const next = { enabled: readiness?.enabled ?? true, choice };
    pending.current = Promise.resolve(next);
    setReadiness(next);
  }
  return { readiness, decide, ensure: () => pending.current ?? load() };
}

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Avant d'ouvrir les résultats depuis l'attente (build 7) : au moins 500 ms de squelette depuis le toucher, et la
 * grande image préchargée (500 ms au plus ; un échec ne retient rien). Les deux en même temps. */
export async function waitBeforeResults(startedAt: number): Promise<void> {
  const uri = heroPrefetchUri(getLastSpotResult(), searchCountryFrom(acceptLanguage()));
  const prefetch = uri ? Image.prefetch(uri, "memory-disk").catch(() => false) : Promise.resolve(false);
  await Promise.all([delay(holdBeforeOpen(Date.now() - startedAt)), Promise.race([prefetch, delay(HERO_PREFETCH_MS)])]);
}

function draftImage(draft: SpotDraft, crop = draft.crop): WaitingImage | null {
  const uri = draftImageUri(draft);
  return uri ? { source: { uri }, size: draft.imageSize, crop } : null;
}

/** Chaque lancement a son numéro : le résultat d'un lancement annulé est
 * ignoré. Le résultat s'ouvre par-dessus l'écran : la vidéo reste ouverte
 * pour les corrections, et un retour ramène à la question, mots compris. */
function useLaunchRun(auto: boolean) {
  const router = useRouter();
  const [phase, setPhase] = useState<LaunchPhase>(auto ? { kind: "working" } : { kind: "ask" });
  const [waitingImage, setWaitingImage] = useState<WaitingImage | null>(null);
  const run = useRef<{ id: number; controller: AbortController | null; startedAt: number }>({ id: 0, controller: null, startedAt: Date.now() });
  const showingResult = useRef(false);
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
  async function settle(id: number, outcome: LaunchOutcome, onConsentRequired: () => void) {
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
      const params: Record<string, string> = { entree: WAITING_ENTRY };
      if (outcome.searchId) params.searchId = outcome.searchId;
      router.push({ pathname: "/spot/result", params });
    } else if (outcome.kind === "consent_required") onConsentRequired();
    else setPhase(outcome);
  }
  return { router, phase, setPhase, waitingImage, setWaitingImage, begin, isCurrent, stop, handOver, settle };
}

/** L'issue d'un lancement confié à l'arrière-plan, pour la bannière : un résultat (avec la copie gardée par
 * lib/spot-identify.ts pour l'écran Résultat, si c'est bien la sienne), une issue inconnue, une annulation, ou un autre
 * repli (« n'a pas abouti »). */
export function handedIssue(outcome: LaunchOutcome): HandedIssue {
  if (outcome.kind === "result") {
    const memory = getLastSpotResult();
    const mine = memory && (outcome.searchId === null || memory.searchId === outcome.searchId) ? memory : null;
    return { kind: "result", searchId: outcome.searchId, result: mine };
  }
  if (outcome.kind === "unsettled") return { kind: "unsettled", searchId: outcome.searchId };
  if (outcome.kind === "cancelled") return { kind: "cancelled" };
  return { kind: "other" };
}

/** Écran d'accord : « Accepter », ou le lien discret qui enregistre un refus
 * (la question n'est plus reposée) puis ouvre le curseur, sans IA ni envoi
 * d'image. */
function useConsentChoice(decide: (choice: VideoAiChoice) => void, onGranted: () => void, onDeclined: () => void) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function accept() {
    setSaving(true);
    setError(null);
    try {
      await recordVideoAiChoice(true);
    } catch {
      setError(t.videoAuto.consentFailed);
      return;
    } finally {
      setSaving(false);
    }
    track("video_ai_consent", { decision: "granted", context: "first_use" });
    decide("granted");
    onGranted();
  }
  async function decline() {
    setSaving(true);
    try {
      await recordVideoAiChoice(false);
      track("video_ai_consent", { decision: "declined", context: "first_use" });
      decide("declined");
    } catch {
      // Refus non enregistré (réseau) : sans conséquence — aucune image ne
      // part sans accord ; la question sera simplement reposée.
    } finally {
      setSaving(false);
    }
    onDeclined();
  }
  return { saving, error, accept: () => void accept(), decline: () => void decline() };
}

export interface LaunchInput {
  source: "video" | "photo";
  video: OpenedVideo | null;
  draft: SpotDraft | null;
  preview: FramePreview | null;
  query: string;
  /** Photo : la zone entourée sur l'écran (« Lancer » l'attend) ; null pour une vidéo (cadre trouvé par l'IA). */
  crop: CropRect | null;
  /** Lancer dès l'ouverture (dernière vidéo de la galerie, mots tapés sur l'accueil). */
  auto: boolean;
  /** Précision par écrit (lot 7A) : la note qui annonce que les mots peuvent partir vers les boutiques est affichée sous le champ. */
  shopsNoteShown?: boolean;
  /** Précision par écrit avec l'IA (lot 7B) : mots écrits, fonction allumée, accord donné. */
  pieceAi?: boolean;
}

export function useSpotLaunch({ source, video, draft, preview, query, crop, auto, shopsNoteShown = false, pieceAi = false }: LaunchInput) {
  const flow = useLaunchRun(auto);
  const { router, setPhase } = flow;
  const ai = useVideoAiReadiness(source === "video");
  const consent = useConsentChoice(
    ai.decide,
    () => void runVideo(),
    () => {
      setPhase({ kind: "ask" });
      chooseMyself();
    }
  );
  const previewImage = preview ? { source: preview } : null;
  const consentRequired = () => {
    ai.decide("ask");
    setPhase({ kind: "consent" });
  };
  const showPrepared = (id: number) => (prepared: SpotDraft) => flow.isCurrent(id) && flow.setWaitingImage(draftImage(prepared));

  async function runVideo() {
    if (!video) return closeSpotter(router);
    const { id, signal } = flow.begin(previewImage);
    flow.settle(id, await launchVideo(video, query, signal, showPrepared(id)), consentRequired);
  }
  // Les moments sont déjà trouvés : réessayer ne refait que la préparation (aucun appel à l'IA).
  async function retryPrepare() {
    if (!video) return closeSpotter(router);
    const { id, signal } = flow.begin(previewImage);
    flow.settle(id, await identifyNextMoment(video, signal, showPrepared(id)), consentRequired);
  }
  async function runPhoto(withPieceAi = pieceAi) {
    if (!draft) return closeSpotter(router);
    const zone = crop ?? photoCrop(draft);
    const { id, signal } = flow.begin(draftImage(draft, zone));
    flow.settle(id, await launchPhoto(draft, signal, zone, query, shopsNoteShown, withPieceAi), consentRequired);
  }
  // Recherche coupée (lib/spot-recovery.ts) : « Relancer » reprend le même
  // brouillon (photo, ou image du moment de la vidéo), sans refaire l'analyse ;
  // « Vérifier à nouveau » ne fait que relire.
  async function relaunch() {
    const current = getDraft();
    if (!current) return closeSpotter(router);
    const { id, signal } = flow.begin(draftImage(current));
    flow.settle(id, await relaunchDraft(current, signal), consentRequired);
  }
  async function recheck(searchId: string) {
    const current = getDraft();
    const { id, signal } = flow.begin(current ? draftImage(current) : flow.waitingImage);
    flow.settle(id, await recheckSearch(searchId, signal), consentRequired);
  }
  // Retour dans l'app : le lancement en cours relit sa recherche ; une
  // recherche restée sans issue est relue (gratuit), jamais relancée seule.
  useForegroundReturn(() => {
    notifyAppForeground();
    if (flow.phase.kind === "unsettled" && recheckOnReturn(flow.phase.state)) void recheck(flow.phase.searchId);
  });

  /** Curseur manuel : l'image choisie part seule, sans les mots (petit lot, 2026-10-25). */
  function chooseMyself() {
    router.push({ pathname: "/spot/video" });
  }
  function proceed(ready: VideoAiReadiness) {
    if (!ready.enabled) return setPhase({ kind: "failed", reason: "disabled" });
    if (ready.choice === "ask") return setPhase({ kind: "consent" });
    if (ready.choice === "declined") {
      setPhase({ kind: "ask" });
      return chooseMyself();
    }
    void runVideo();
  }
  /** « Lancer ». Vidéo : selon l'IA et l'accord ; si leur vérification n'a
   * pas encore répondu (réveil du serveur), l'attente s'affiche déjà. */
  async function launch() {
    if (source === "photo") return runPhoto();
    if (ai.readiness) return proceed(ai.readiness);
    const { id } = flow.begin(previewImage);
    try {
      const ready = await ai.ensure();
      if (flow.isCurrent(id)) proceed(ready);
    } catch {
      if (flow.isCurrent(id)) setPhase({ kind: "failed", reason: "check" });
    }
  }

  useEffect(() => {
    if (auto) void launch();
    // Une seule fois, à l'ouverture.
  }, []);

  return {
    phase: flow.phase,
    waitingImage: flow.waitingImage,
    saving: consent.saving,
    consentError: consent.error,
    declined: ai.readiness?.choice === "declined",
    launch: () => void launch(),
    /** Lot 7B : « Accepter » (avec l'IA, accord enregistré) ou « Non merci » (sans) lancent aussitôt la photo. */
    launchPhotoWith: (withPieceAi: boolean) => void runPhoto(withPieceAi),
    cancel: () => {
      flow.stop();
      track("spot_cancelled");
      // Photo : relancée sans rien changer, la recherche annulée est relue (vidéo : l'analyse serait refaite).
      setPhase({ kind: "ask", cancelled: source === "photo" });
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
    accept: consent.accept,
    decline: consent.decline,
    chooseMyself,
    retry: () => void (flow.phase.kind === "failed" && flow.phase.reason === "check" ? launch() : runVideo()),
    retryPrepare: () => void retryPrepare(),
    relaunch: () => void relaunch(),
    recheck: () => void (flow.phase.kind === "unsettled" && recheck(flow.phase.searchId)),
    ask: () => setPhase({ kind: "ask" }),
    enableAi: () => setPhase({ kind: "consent" }),
  };
}
