// Build 9 (lot « branchement », plan 8.3 lot 6 corrigé par sa partie 9) : l'aiguillage de l'écran « vidéo partagée »
// (app/(app)/spot/lecteur.tsx) vers le lecteur OFFICIEL de TikTok ou d'Instagram, dans l'app iPhone. Il remplace le
// lecteur de Spotto des builds 7 et 8 (qui téléchargeait la publication) : plus AUCUN média n'est téléchargé (règle
// Apple 5.2.3) ; le lecteur est chargé chez la plateforme par la vue web, et l'image cherchée est une photo du lecteur
// en pause, prise sur le téléphone (lib/player-capture.ts). Le site et Android gardent l'écran du build 6, inchangé :
// rien de ce fichier n'y est monté.
//
// Le chemin :
//  1. la recherche gratuite du lien sur notre serveur (GET /api/video-links/lookup : le lien résolu, les
//     coupe-circuits des lecteurs, les pièces déjà repérées), l'accord et la trace d'une recherche à rouvrir (« Une
//     autre pièce de cette vidéo », « Mes vidéos ») sont lus ensemble, sous la page déjà dessinée ;
//  2. l'accord (règle CNIL du build 6, TikTok compris désormais) : la toute première fois pour une plateforme, rien
//     n'est chargé chez elle ; notre bouton Lecture vaut accord (une fois), puis la vidéo joue ; les fois suivantes
//     (build 10), un lien partagé se lit tout seul à l'arrivée, sans toucher ;
//  3. la décision (lib/player-decision.ts) : lecteur coupé par le build ou le serveur, serveur injoignable, module de
//     l'image absent → le guide de capture ;
//  4. TikTok : l'écran commun (components/official-spot.tsx, OfficialSpot) sur la publication résolue ;
//     Instagram : le code d'intégration officiel (demandé à notre serveur, comme au build 6), la pré-lecture des oui/non
//     de la page EN MÊME TEMPS (components/instagram-precheck-gate.tsx) et l'écran commun piloté par le script de la
//     carte (OfficialInstagramSpot), sauf si le serveur le coupe (`instagramControls: false` : la carte telle quelle) ;
//     Instagram ne met pas de lecteur → la carte « À voir dans Instagram », avec les pièces déjà trouvées ;
//  5. erreurs (plan 2.6 ; demande du fondateur du 30 décembre 2026 : « je veux que nous, automatiquement, on réessaye
//     tout seul, sans que l'utilisateur le voit ») : une panne passagère est retentée toute seule sous « Préparation… »
//     (lib/player-patience.ts), sans bouton « Réessayer ». Après 15 s, le guide de capture « Spottez cette vidéo »
//     (components/video-fallback.tsx, avec le lien « en attente » 10 minutes) est POSÉ PAR-DESSUS : les essais continuent
//     derrière, et la vidéo prend sa place dès qu'elle est prête, sauf si le membre a commencé autre chose. Un vrai refus
//     garde le guide tout de suite, sans essai.
// La trace : chaque recherche montrée qui vient de ce lecteur est notée sur le téléphone (lib/use-moment-trace.ts) ;
// « Une autre pièce » revient à ce même lecteur (le paramètre `search` change sans démontage) ou l'ouvre au moment
// gardé, la copie du moment posée aussitôt.
import { useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Linking, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useIsFocused, useRouter } from "expo-router";
import type { VideoLookupResponse } from "@monapp/shared-types";
import { clearLastSpotResult } from "@/api/spotSession";
import { color, font, lineHeight, radius, size as sizes, space } from "@/theme/tokens";
import { lienDansUnePhrase, lienSouligne } from "@/theme/accent";
import { t } from "@/i18n";
import { track } from "@/lib/analytics";
import { fetchInstagramEmbed, lookupVideoLink } from "@/lib/api";
import { NoSessionError } from "@/lib/api-error";
import { connectivity } from "@/lib/connectivity";
import { features } from "@/lib/features";
import { importPhotoForSpotter } from "@/lib/image-import";
import { photoPickerEntry } from "@/lib/journey-entries";
import { grantPlayerConsent, readPlayerConsent } from "@/lib/player-access";
import { LOST_REOPENINGS, PLAYER_ATTEMPT_TIMEOUT_MS, PLAYER_PAGE_REOPENINGS, type RetryKind } from "@/lib/player-patience";
import { useNow } from "@/lib/use-clock";
import { usePlayerPatience, type WaitingGuide } from "@/lib/use-player-patience";
import { withTimeout } from "@/lib/retry";
import { decidePlayer, embedFailureReason, type FallbackReason } from "@/lib/player-decision";
import { FINE_STEP_SECONDS } from "@/lib/circled-row";
import { instagramHostPage } from "@/lib/player-host-page";
import { videoOpenUrl, type PlayerPlatform } from "@/lib/player-link";
import { CONTROLS_HEIGHT, isInstagramPost } from "@/lib/player-state";
import { snapshotAvailable } from "@/lib/player-snapshot";
import { PLAYER_CONSENT_GATE } from "@/lib/spot-flags";
import { closeSpotter } from "@/lib/spot-navigation";
import { officialFrame, OFFICIAL_GAP, OFFICIAL_LINE_HEIGHT, OFFICIAL_LINE_LIFT, type OfficialKind } from "@/lib/official-layout";
import { officialTikTokTarget } from "@/lib/tiktok-official";
import { useOwnPieces } from "@/lib/use-own-pieces";
import { useMomentTraceRecorder, useTraceStart, type TraceShot } from "@/lib/use-moment-trace";
import { beginPhotoSearch, pendingVideoLinks } from "@/lib/video-context";
import { standardInstagramEmbed } from "@/lib/instagram-standard-embed";
import { IG_NO_READINGS, igCard, igRead, igRefused, type IgReader, type IgReading, type IgReadings } from "@/lib/instagram-verdict";
import { Button } from "@/components/button";
import { MediaPreparing } from "@/components/media-preparing";
import { SpotFlowHeader } from "@/components/spot-flow-header";
import { OfficialInstagramSpot, OfficialSpot, forgetMomentCopy, leaveOfficialSpot, officialKept, type OfficialMomentImage, type OfficialResume, type OfficialShot, type OfficialStart } from "@/components/official-spot";
import { IgKnownKindContext, IgPreReadContext, InstagramPrecheckGate } from "@/components/instagram-precheck-gate";
import { PlayIcon, PlayerControls } from "@/components/player-controls";
import { VideoFallback } from "@/components/video-fallback";
import { NothingFound, VideoProducts, useFoundPieces } from "@/components/video-products";
import { themedStyles } from "@/theme/themed-styles";

export interface OfficialGateProps {
  /** Le lien reçu (paramètre `url` de l'écran). */
  url: string;
  platform: PlayerPlatform;
  /** « Une autre pièce de cette vidéo » / « Mes vidéos » : la recherche dont on rouvre le moment, sinon null. */
  search: string | null;
}

/** Ce que le lecteur dit d'une page passagère : jamais un refus (build 16), donc rouverte toute seule. */
const SILENT_PAGE: readonly FallbackReason[] = ["no_answer", "embed_busy", "webview_error"];

/** Où s'ouvrir : la trace de la recherche rouverte. */
interface Opening {
  startAt: OfficialStart;
  image: OfficialMomentImage | null;
}

type Stage =
  /** Les lectures (lien, accord, trace) : quelques centaines de millisecondes, la page déjà dessinée. */
  | { kind: "checking" }
  /** La toute première fois pour cette plateforme : notre Lecture vaut accord. */
  | { kind: "consent" }
  /** `reopened` : le lecteur resté muet a été rouvert tant de fois, tout seul. */
  | { kind: "tiktok"; videoId: string; tiktokKind: "video" | "photos"; canonicalUrl: string; playNow: boolean; reopened: number }
  /** `html` null : le code d'intégration est demandé à notre serveur. `readings` : ce que disent Meta et les lectures de la
   * page d'Instagram ; la carte « À voir dans Instagram » ne vient que lorsqu'elles s'accordent (lib/instagram-verdict.ts).
   * `reopened` : la page chargée sans la vidéo a été rouverte tant de fois, toute seule ; `silent` : ces pages-là, réseau
   * présent (après PLAYER_PAGE_REOPENINGS, la carte ; sans réseau, une page vide ne prouve rien). `resume` : le lecteur
   * a été remplacé (vidéo perdue, vue web arrêtée par iOS, page muette) et rend au membre ce qu'il voyait, tant que celui-ci
   * n'a pas choisi une autre recherche (`opening`). */
  | { kind: "instagram"; html: string | null; canonicalUrl: string; playNow: boolean; readings: IgReadings; mount: number; resume: { at: OfficialResume; opening: Opening | null } | null; reopened: number; silent: number }
  /** Un refus, ou un lecteur absent : le guide de capture, sans autre essai. */
  | { kind: "fallback"; reason: FallbackReason };

/** Les essais continuent derrière le guide : la vidéo s'ouvrira toute seule ; build 11 (essai du fondateur du 15 décembre
 * 2026) : beaucoup de vidéos ouvertes d'un coup, dit tel quel, avec le délai. */
function waitingLead(reason: FallbackReason, post: boolean, waitMinutes: number | null): string {
  if (reason === "embed_limited") return post ? t.videoLink.leadWaitingLimitedPost(waitMinutes) : t.videoLink.leadWaitingLimited(waitMinutes);
  return post ? t.videoLink.leadWaitingPost : t.videoLink.leadWaiting;
}

function fallbackLead(reason: FallbackReason, post = false): string {
  if (reason === "consent_refused") return post ? t.videoLink.fallbackLead.refusedPost : t.videoLink.fallbackLead.refused;
  if (reason === "embed_not_playable") return post ? t.videoLink.leadNotPlayablePost : t.videoLink.leadNotPlayable;
  if (reason === "embed_refused") return post ? t.videoLink.leadRefusedPost : t.videoLink.leadRefused;
  if (reason === "snapshot_failed" || reason === "snapshot_blurry") return t.videoLink.fallbackLead.snapshot;
  if (reason === "server_unknown") return post ? t.videoLink.fallbackLead.uncheckedPost : t.videoLink.fallbackLead.unchecked;
  return post ? t.videoLink.fallbackLead.notHerePost : t.videoLink.fallbackLead.notHere;
}

export function OfficialGate({ url, platform, search }: OfficialGateProps) {
  const router = useRouter();
  const platformName = t.spotter.platformName[platform];
  const [lookup, setLookup] = useState<VideoLookupResponse | null | undefined>(undefined);
  const [consent, setConsent] = useState<boolean | null>(null);
  const [stage, setStage] = useState<Stage>({ kind: "checking" });
  const [handle, setHandle] = useState<string | null>(null);
  // Build 10 : l'heure d'ouverture, de l'attente au lecteur (« Préparation… » ne repart pas de zéro quand il arrive).
  const openedAt = useRef(Date.now()).current;
  const alive = useRef(true);
  useEffect(
    () => () => {
      alive.current = false;
    },
    []
  );

  // ---- Les essais automatiques (lib/player-patience.ts) ----
  // Le membre a commencé autre chose : il choisit sa capture, ou il est parti la faire dans l'app de la vidéo. Plus rien ne
  // part et rien ne prend la place du guide, jusqu'à ce qu'il renonce ou demande la vidéo.
  const [elsewhere, setElsewhere] = useState<"choosing" | "away" | null>(null);
  /** Il entoure une pièce, écrit ses mots ou attend sa recherche, sur l'image posée : rien ne recharge ni ne recouvre le
   * lecteur avant qu'il ait fini (relecture du 1er janvier 2027 : une réouverture effaçait sa pièce et sa recherche). */
  const [occupied, setOccupied] = useState(false);
  const focused = useIsFocused();
  /** Ce qui suit le membre d'un lecteur au suivant (components/official-spot.tsx). */
  const [kept] = useState(officialKept);
  const keptRef = useRef(kept);
  useEffect(() => () => leaveOfficialSpot(keptRef.current), []);
  const lastStart = useRef<Opening | null>(null);
  const pageFailedOffline = useRef(false);
  /** La publication se lit ou se voit dans le lecteur : un « non » du téléphone arrivé après ne l'arrête plus. */
  const opened = useRef(false);
  /** Une lecture de la page d'Instagram, par le téléphone ou par le lecteur. */
  const note = useCallback((reading: IgReading, reader: IgReader) => {
    if (opened.current && reading.playable !== true) return;
    setStage((current) => (current.kind === "instagram" ? { ...current, readings: igRead(current.readings, reading, reader) } : current));
  }, []);
  const onRead = useCallback((reading: IgReading) => note(reading, "phone"), [note]);
  const onAttempt = useCallback((kind: RetryKind) => {
    // Le lien est relu ; sinon ce qui est su est gardé, et seul ce qui a manqué est redemandé.
    if (kind === "lookup" || kind === "shortLink") return setLookup(undefined);
    if (kind === "page") {
      opened.current = false;
      const counted = pageFailedOffline.current ? 0 : 1;
      const { at } = keptRef.current;
      const resume = at ? { at, opening: lastStart.current } : null;
      setStage((current) =>
        current.kind === "tiktok" ? { ...current, reopened: current.reopened + 1 } : current.kind === "instagram" ? { ...current, resume, reopened: current.reopened + 1, silent: current.silent + counted } : current
      );
    }
  }, []);
  const patience = usePlayerPatience({ paused: !focused || elsewhere !== null || occupied, onAttempt });
  const { waiting, failed, settled, begin } = patience;
  const pageSilent = useCallback(() => {
    pageFailedOffline.current = connectivity.state() === "offline";
    failed("no_answer", "page");
  }, [failed]);
  /** Ce que dit la page du lecteur : ses oui/non, ou rien (arrivée sans la publication, ou muette ; sans réseau, cela ne
   * prouve rien). Un « non » : la page repart, sous le voile, sauf si la carte est sûre. */
  const onSaid = useCallback(
    (flags: IgReading) => {
      if (flags.playable === true) opened.current = true;
      if (flags.playable === "unknown" && connectivity.state() === "offline") return;
      note(flags, "player");
      if (flags.playable === false) failed("embed_busy", "page");
    },
    [failed, note]
  );
  /** L'écran est prêt. `raw` : c'est la carte d'Instagram telle quelle (script coupé par le serveur, ou sans effet) ; rien
   * ne dit qu'elle se lit, et le téléphone peut encore montrer « À voir dans Instagram ». Sinon la publication est là :
   * plus aucune relecture. */
  const onReady = useCallback(
    (raw: boolean) => {
      if (!raw) opened.current = true;
      note(raw ? { playable: "unknown", reason: "timeout" } : { playable: true }, "player");
      settled();
    },
    [note, settled]
  );
  /** Le lecteur s'est arrêté : une page neuve, à ce que le membre voyait ; son attente commence maintenant. */
  const resumePlayer = useCallback(
    (at: OfficialResume) => {
      opened.current = false;
      const resume = { at, opening: lastStart.current };
      setStage((current) => (current.kind !== "instagram" ? current : { ...current, mount: current.mount + 1, resume }));
      begin();
    },
    [begin]
  );

  // ---- 1. Les lectures : le lien sur notre serveur (gratuit), l'accord, la trace ----
  const needsLookup = lookup === undefined && !waiting;
  useEffect(() => {
    if (!needsLookup) return;
    let live = true;
    withTimeout(PLAYER_ATTEMPT_TIMEOUT_MS, (signal) => lookupVideoLink(url, signal))
      .then((response) => {
        if (!live) return;
        setLookup(response);
        if (response.link) {
          setHandle(response.link.creatorHandle);
          void pendingVideoLinks.learn(url, { url: response.link.canonicalUrl, creatorHandle: response.link.creatorHandle });
        }
      })
      .catch((error: unknown) => {
        if (!live) return;
        const reason = embedFailureReason(error);
        // Un refus de notre serveur (session, compte suspendu) ou un lecteur absent de ce build : dit tout de suite. Sans
        // session SUR L'APPAREIL (NoSessionError), rien n'a été refusé : elle n'a pas pu être renouvelée, faute de réseau ; un
        // membre vraiment déconnecté n'est plus sur cet écran.
        const blocked = decidePlayer({ platform, os: "ios", build: features, server: null, snapshotReady: snapshotAvailable, consent: false });
        const absent = blocked.kind === "fallback" && blocked.reason !== "server_unknown";
        if (!absent && (reason === "embed_busy" || error instanceof NoSessionError)) return failed("server_unknown", "lookup");
        if (!absent && reason === "embed_limited") return failed("embed_limited", "lookup", error);
        setLookup(null);
      });
    return () => {
      live = false;
    };
  }, [needsLookup, url, platform, failed]);
  useEffect(() => {
    let live = true;
    void readPlayerConsent().then((value) => live && setConsent(!PLAYER_CONSENT_GATE || value[platform]));
    return () => {
      live = false;
    };
  }, [platform]);
  const start = useTraceStart(search);

  const link = lookup?.link ?? null;
  const canonicalUrl = link?.canonicalUrl ?? url;
  const openUrl = videoOpenUrl(url, platform, link);

  // ---- 2 et 3. L'accord et la décision ----
  const decide = useCallback(
    (response: VideoLookupResponse | null, consentNow: boolean, playNow: boolean) => {
      // Un lien que le serveur ne reconnaît pas (un lien court TikTok qui ne mène à aucune vidéo) : le guide.
      if (response && !response.link && response.linkIssue !== "unreachable" && response.linkIssue !== "rate_limited") return setStage({ kind: "fallback", reason: "player_error" });
      const decision = decidePlayer({ platform, os: "ios", build: features, server: response?.players ?? null, snapshotReady: snapshotAvailable, consent: consentNow });
      if (decision.kind === "consent") return setStage({ kind: "consent" });
      if (decision.kind !== "player") return setStage({ kind: "fallback", reason: decision.kind === "fallback" ? decision.reason : "not_ios" });
      const resolved = response?.link?.canonicalUrl ?? url;
      if (platform === "tiktok") {
        const target = officialTikTokTarget(resolved);
        // Un lien court que TikTok n'a pas ouvert à temps (ou trop de liens courts d'un coup) : passager, redemandé tout seul.
        if (!target && (response?.linkIssue === "unreachable" || response?.linkIssue === "rate_limited")) {
          setStage({ kind: "checking" });
          return failed(response.linkIssue === "unreachable" ? "embed_busy" : "embed_limited", "shortLink");
        }
        if (!target) return setStage({ kind: "fallback", reason: "player_error" });
        return setStage({ kind: "tiktok", videoId: target.videoId, tiktokKind: target.kind, canonicalUrl: target.canonicalUrl, playNow, reopened: 0 });
      }
      setStage({ kind: "instagram", html: null, canonicalUrl: resolved, playNow, readings: IG_NO_READINGS, mount: 0, resume: null, reopened: 0, silent: 0 });
    },
    [platform, url, failed]
  );

  useEffect(() => {
    if (waiting) return;
    if (stage.kind !== "checking" || lookup === undefined || consent === null || start.pending) return;
    // Décision du fondateur du 26 décembre 2026 (retour sur le build 14 : « pour toutes les vidéos, je veux qu'elle se
    // lise par défaut dès qu'elle est chargée ») : un lien partagé comme une recherche rouverte (« Une autre pièce de
    // cette vidéo », « Mes vidéos », à partir de son moment) se lisent tout seuls. Avant (12 décembre), une recherche
    // rouverte s'ouvrait en pause. L'accord de la toute première fois (règle CNIL) n'est pas touché : sans lui, rien
    // n'est chargé chez la plateforme.
    decide(lookup, consent, true);
  }, [waiting, stage.kind, lookup, consent, start.pending, decide]);

  // Instagram : le code d'intégration officiel, demandé à notre serveur (oEmbed de Meta), comme au build 6.
  const igCanonical = stage.kind === "instagram" ? stage.canonicalUrl : null;
  // La carte « À voir dans Instagram » a pris la place du lecteur : plus rien à demander, sauf si une lecture la retire.
  const cardReason = stage.kind === "instagram" && !occupied ? igCard(stage.readings) : null;
  const driven = lookup?.players.instagramControls !== false;
  const igNeedsHtml = stage.kind === "instagram" && stage.html === null && cardReason === null && !waiting;
  useEffect(() => {
    if (!igNeedsHtml || !igCanonical) return;
    let live = true;
    const title = isInstagramPost(igCanonical) ? t.player.postTitle(platformName) : t.player.frameTitle(platformName);
    withTimeout(PLAYER_ATTEMPT_TIMEOUT_MS, (signal) => fetchInstagramEmbed(igCanonical, signal))
      .then((embed) => {
        if (!live) return;
        if (embed.creatorHandle) {
          setHandle((current) => current ?? embed.creatorHandle);
          void pendingVideoLinks.learn(url, { creatorHandle: embed.creatorHandle });
        }
        const html = instagramHostPage(embed.html, title);
        setStage((current) => (current.kind !== "instagram" ? current : html ? { ...current, html } : { kind: "fallback", reason: "embed_unavailable" }));
      })
      .catch((error: unknown) => {
        if (!live) return;
        const reason = embedFailureReason(error);
        // Une panne passagère : redemandé tout seul ; build 11 : nos limites par membre (429), après le délai donné par le
        // serveur (en-tête Retry-After).
        if (reason === "embed_busy" || reason === "embed_limited") return failed(reason, "embed", error);
        if (error instanceof NoSessionError) return failed("embed_busy", "embed");
        // Meta refuse d'intégrer la publication (compte privé, retirée, partage désactivé… ou à tort) : le lecteur s'ouvre
        // quand même, et la page d'Instagram confirme (la carte, raison « refusée ») ou montre la vidéo.
        const html = reason === "embed_refused" ? instagramHostPage(standardInstagramEmbed(igCanonical), title) : null;
        setStage((current) => (current.kind !== "instagram" ? current : html ? { ...current, html, readings: igRefused(current.readings, driven) } : { kind: "fallback", reason }));
      });
    return () => {
      live = false;
    };
  }, [igNeedsHtml, igCanonical, platformName, url, failed, driven]);

  /** Notre Lecture, la toute première fois : vaut accord (retenu par plateforme, retirable dans Réglages). */
  const acceptAndPlay = useCallback(async () => {
    track("player_consent", { platform, choice: "play", link_platform: platform });
    await grantPlayerConsent(platform);
    if (!alive.current) return;
    setConsent(true);
    begin();
    decide(lookup ?? null, true, true);
  }, [platform, decide, lookup, begin]);

  // ---- 5. Le guide de capture : le lien reste en attente 10 minutes ----
  const toFallback = useCallback(
    (reason: FallbackReason) => {
      if (!alive.current) return;
      // Le lecteur est resté muet, sa page est arrivée sans la vidéo, ou sur une page de connexion : passager, rouvert tout
      // seul, derrière le voile (ou derrière le guide). « Que dans son app » seulement quand la page le dit elle-même.
      if (SILENT_PAGE.includes(reason)) return pageSilent();
      setStage({ kind: "fallback", reason });
    },
    [pageSilent]
  );
  // Une réponse nette (accord à donner, refus, carte « À voir dans Instagram ») : les essais s'arrêtent, et elle se voit.
  const answered = stage.kind === "consent" || stage.kind === "fallback" || cardReason !== null;
  useEffect(() => {
    if (answered) settled();
  }, [answered, settled]);
  // La carte vient d'être retirée : la vidéo est demandée à nouveau, l'attente repart de zéro.
  const carded = cardReason !== null;
  const wasCarded = useRef(false);
  useEffect(() => {
    if (wasCarded.current && !carded) begin();
    wasCarded.current = carded;
  }, [carded, begin]);
  const guide = answered || occupied ? null : patience.guide;
  // Il a fini ce qu'il faisait sur l'image posée, et la page n'est toujours pas là : l'attente commence maintenant. L'heure du
  // guide était passée pendant ce temps : il couvrait tout l'écran d'un coup, puis s'en allait. Dans le même rendu : un effet
  // laissait passer une image du guide.
  const overdue = useRef(false);
  overdue.current = waiting || patience.guide !== null;
  const wasOccupied = useRef(false);
  const onBusy = useCallback(
    (now: boolean) => {
      if (alive.current && wasOccupied.current && !now && overdue.current) begin();
      wasOccupied.current = now;
      setOccupied(now);
    },
    [begin]
  );
  const guideShown = guide !== null;
  const fallbackShown = stage.kind === "fallback" || guideShown;
  useEffect(() => {
    if (!fallbackShown) return;
    track("player_unavailable", { platform, reason: stage.kind === "fallback" ? stage.reason : (guide?.reason ?? "player_error"), next: "screenshot", link_platform: platform });
    void pendingVideoLinks.hold({ url: canonicalUrl, platform, creatorHandle: handle });
    // Une fois par repli.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fallbackShown]);

  /** Parti chercher sa capture, le membre préfère finalement la vidéo : l'attente reprend, sans le guide. */
  const playHere = useCallback(() => {
    track("player_fallback", { platform, choice: "retry", link_platform: platform });
    setElsewhere(null);
    begin();
  }, [platform, begin]);

  const [busy, setBusy] = useState(false);
  const addScreenshot = useCallback(async () => {
    setBusy(true);
    setElsewhere("choosing");
    track("player_fallback", { platform, choice: "screenshot", link_platform: platform });
    try {
      const picked = await importPhotoForSpotter();
      // Il a renoncé : les essais reprennent.
      if (picked.kind !== "picked") return setElsewhere((current) => (current === "choosing" ? null : current));
      await beginPhotoSearch(picked, "app", { entry: photoPickerEntry("ios") });
      if (alive.current) router.push({ pathname: "/spot/lancer", params: { source: "photo" } });
    } finally {
      if (alive.current) setBusy(false);
    }
  }, [platform, router]);

  // ---- La trace (« Une autre pièce de cette vidéo », « Mes vidéos ») ----
  const lastShot = useRef<TraceShot | null>(null);
  const onShot = useCallback((shot: OfficialShot) => {
    lastShot.current = { itemIndex: shot.itemIndex, seconds: shot.seconds, kind: shot.kind };
  }, []);
  const playerUrl = stage.kind === "tiktok" || stage.kind === "instagram" ? stage.canonicalUrl : null;
  useMomentTraceRecorder(playerUrl, () => lastShot.current);

  // Où s'ouvrir : la trace de la recherche rouverte (l'instant, l'élément, la copie du moment). La recherche peut changer
  // sans démontage (« Une autre pièce » revient à ce lecteur) : l'écran garde la précédente le temps de la relire.
  if (!start.pending) {
    const trace = start.trace;
    const startAt: OfficialStart = { key: search ?? "", ...(trace ? { photoIndex: trace.itemIndex, ...(trace.seconds !== null ? { seconds: trace.seconds } : {}) } : {}) };
    const image = trace?.image && trace.image.width && trace.image.height ? { uri: trace.image.uri, width: trace.image.width, height: trace.image.height } : null;
    if (lastStart.current?.startAt.key !== startAt.key) lastStart.current = { startAt, image };
  }
  const opening = lastStart.current;
  // La copie du moment vit aussi longtemps que sa recherche est celle du lecteur : un lecteur rouvert la repose.
  const copy = opening?.image?.uri ?? null;
  useEffect(() => {
    if (copy !== null) return () => forgetMomentCopy(copy, keptRef.current);
  }, [copy]);

  const products = lookup?.products ?? [];
  // Retour du build 13 : ses propres pièces spottées ici, gardées sur ce téléphone (lib/use-own-pieces.ts), même quand
  // le serveur ne répond pas ; en toucher une rouvre ses résultats (gratuit), et « ‹ » revient à ce lecteur.
  const own = useOwnPieces(canonicalUrl);
  const openOwn = useCallback(
    (searchId: string) => {
      clearLastSpotResult();
      router.push({ pathname: "/spot/result", params: { searchId } });
    },
    [router]
  );
  // Build 10 : Instagram « /p/ » (des photos le plus souvent) : la mise en page des photos dès la toute première attente,
  // comme le lecteur qui prendra sa place (rien ne saute ; une vidéo « /p/ » est corrigée par la page d'Instagram).
  const playerKind: OfficialKind =
    (platform === "tiktok" && officialTikTokTarget(canonicalUrl)?.kind === "photos") || (platform === "instagram" && isInstagramPost(canonicalUrl)) ? "photos" : "video";
  // Build 10 (textes FR + EN) : des photos, ou une publication Instagram (« /p/ ») — « cette publication », pas « cette vidéo ».
  // Relecture du build 10 : aussi un lien « /video/ » qui se révèle être des photos (la sorte montrée par le lecteur).
  const [shownKind, setShownKind] = useState<{ url: string; kind: OfficialKind } | null>(null);
  const post = playerKind === "photos" || (shownKind?.url === canonicalUrl && shownKind.kind === "photos");
  const onKind = useCallback(
    (kind: OfficialKind) => setShownKind((current) => (current?.url === canonicalUrl && current.kind === kind ? current : { url: canonicalUrl, kind })),
    [canonicalUrl]
  );
  // Sous le lecteur : l'onglet et la page du dessous (components/found-floor.tsx) ; sur la page de secours : l'aperçu et sa feuille.
  const found = useFoundPieces({ products, own, videoUrl: canonicalUrl });
  const showEmpty = Boolean(lookup?.memoryAvailable && link);
  const below = { found, onOpenOwn: openOwn, nothingFound: showEmpty ? <NothingFound post={post} /> : null };

  // Le membre est occupé à sa capture : le lecteur qui se préparait derrière le guide est retiré (ni son, ni surprise).
  const heldBack = guideShown && elsewhere !== null;
  const openVideo = openUrl
    ? () => {
        setElsewhere("away");
        void Linking.openURL(openUrl).catch(() => {});
      }
    : null;
  const guideProps = { post, onOpenVideo: openVideo, onAddScreenshot: () => void addScreenshot(), busy };
  const guidePage = (steps: ReactNode, whilePaused: ReactNode) => (
    <GatePage>
      <View style={styles.content}>
        {steps}
        {whilePaused}
        {lookup || own.length > 0 ? <VideoProducts products={products} own={own} onOpenOwn={openOwn} onBrowse={() => setElsewhere("away")} videoUrl={canonicalUrl} showEmpty={showEmpty} post={post} /> : null}
      </View>
    </GatePage>
  );

  let screen: ReactNode;
  if (stage.kind === "tiktok") {
    screen = heldBack ? null : (
      <OfficialSpot
        videoId={stage.videoId}
        key={stage.reopened}
        kind={stage.tiktokKind}
        url={stage.canonicalUrl}
        creatorHandle={handle}
        startAt={opening?.startAt}
        momentImage={opening?.image ?? null}
        keptRef={keptRef}
        playWhenReady={stage.playNow}
        onFallback={(reason) => toFallback(reason ?? "player_error")}
        onReady={onReady}
        onBusy={onBusy}
        onShot={onShot}
        onKind={onKind}
        {...below}
        waitingSince={openedAt}
      />
    );
  } else if (stage.kind === "instagram") {
    const html = heldBack ? null : stage.html;
    const resume = stage.resume !== null && stage.resume.opening === opening ? stage.resume.at : null;
    const initialKind: OfficialKind = (resume ? resume.item : opening?.startAt.photoIndex) ? "photos" : "video";
    screen = (
      <InstagramPrecheckGate url={stage.canonicalUrl} readings={stage.readings} paused={!focused} held={occupied} onRead={onRead}>
        <InstagramMount post={isInstagramPost(stage.canonicalUrl)} waiting={<InstagramWaiting platform={platform} url={url} handle={handle} openUrl={openUrl} since={openedAt} />}>
          {html ? (
            <OfficialInstagramSpot
              key={`${stage.mount}-${stage.reopened}`}
              html={html}
              kind={initialKind}
              controlsAllowed={driven}
              url={stage.canonicalUrl}
              creatorHandle={handle}
              startAt={resume ? { key: opening?.startAt.key ?? "", photoIndex: resume.item, seconds: resume.seconds } : opening?.startAt}
              momentImage={opening?.image ?? null}
              keptRef={keptRef}
              silenced={resume?.silenced}
              starting={start.pending}
              playWhenReady={stage.playNow && (resume === null || resume.play)}
              onFallback={(reason) => toFallback(reason ?? "player_error")}
              onReady={onReady}
              onReopen={stage.silent >= PLAYER_PAGE_REOPENINGS ? undefined : pageSilent}
              onSaid={onSaid}
              onBusy={onBusy}
              // La vidéo était là, et la page l'a perdue : rouverte au même endroit, comme après l'arrêt d'une vue web. Trois
              // fois au plus : ensuite, la carte d'Instagram telle quelle.
              onLost={stage.mount < LOST_REOPENINGS ? resumePlayer : undefined}
              onCrash={(from) => {
                // Une première fois, la page repart aussitôt ; ensuite c'est une panne passagère comme une autre : rouverte
                // toute seule, avec des attentes qui s'allongent (avant : « ne peut pas être lue ici », sans autre essai).
                if (stage.mount >= 1) return toFallback("webview_error");
                resumePlayer(from);
              }}
              onShot={onShot}
              {...below}
              waitingSince={openedAt}
            />
          ) : null}
        </InstagramMount>
      </InstagramPrecheckGate>
    );
  } else if (stage.kind === "consent") {
    screen = <OfficialConsent platform={platform} kind={playerKind} handle={handle} openUrl={openUrl} onPlay={() => void acceptAndPlay()} />;
  } else if (stage.kind === "fallback") {
    screen = guidePage(<VideoFallback lead={fallbackLead(stage.reason, post)} {...guideProps} />, null);
  } else {
    screen = <OfficialWaiting platform={platform} kind={playerKind} url={url} handle={handle} openUrl={openUrl} since={openedAt} />;
  }
  // Le guide est posé PAR-DESSUS l'écran qui se prépare : quand la vidéo est prête, il s'en va, et le lecteur est déjà là
  // (la même vue, jamais remontée : `collapsable` garde les deux vues, une vue web ne supporte pas d'être déplacée).
  return (
    <View style={styles.screen}>
      <View
        style={styles.behind}
        collapsable={false}
        pointerEvents={guideShown ? "none" : "auto"}
        accessibilityElementsHidden={guideShown}
        importantForAccessibility={guideShown ? "no-hide-descendants" : "auto"}
      >
        {screen}
      </View>
      {guide ? (
        <View style={styles.guide} testID="guide-en-attendant">
          {guidePage(
            <WaitingFallback guide={guide} {...guideProps} />,
            elsewhere !== null && !busy ? <Button variant="secondary" label={t.player.gate.play} onPress={playHere} fullWidth style={styles.secondary} /> : null
          )}
        </View>
      ) : null}
    </View>
  );
}

/** Le guide pendant que les essais continuent : les minutes de nos limites avancent à l'heure du téléphone. */
function WaitingFallback({ guide, post, ...rest }: { guide: WaitingGuide; post: boolean; onOpenVideo: (() => void) | null; onAddScreenshot: () => void; busy: boolean }) {
  const now = useNow();
  const minutes = guide.readyAt === null ? null : Math.max(1, Math.ceil((guide.readyAt - now) / 60_000));
  return <VideoFallback post={post} lead={waitingLead(guide.reason, post, minutes)} {...rest} />;
}

/** La barre du haut et la page. Charte d'homogénéité (R11, 16 décembre 2026) : la barre commune des écrans du Spotter
 * (components/spot-flow-header.tsx), la même que celle du lecteur qui prend sa place : rien ne change à l'écran. */
function GatePage({ children }: { children: ReactNode }) {
  const router = useRouter();
  // Les marges de l'écran dès la première image (comme le lecteur, qui prend sa place : rien ne saute).
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right }]}>
      <SpotFlowHeader onBack={() => router.back()} onClose={() => closeSpotter(router)} />
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>{children}</ScrollView>
    </View>
  );
}

/** La ligne de l'attribution, comme sous le lecteur (croquis v3). */
function AttributionLine({ platform, kind, handle, openUrl, url }: { platform: PlayerPlatform; kind: OfficialKind; handle: string | null; openUrl: string | null; url: string }) {
  const insets = useSafeAreaInsets();
  const name = t.spotter.platformName[platform];
  const post = platform === "instagram" && isInstagramPost(url);
  const caption =
    kind === "photos"
      ? handle
        ? t.player.photos.photosBy(name, handle)
        : t.player.photos.photosTitle(name)
      : post
        ? handle
          ? t.player.postBy(name, handle)
          : t.player.postTitle(name)
        : handle
          ? t.player.videoBy(name, handle)
          : t.player.frameTitle(name);
  return (
    <View style={[styles.line, insets.bottom > 0 ? null : styles.lineAtEdge]}>
      <View style={styles.attribution}>
        <Text style={styles.caption} numberOfLines={1}>
          {caption}
        </Text>
        {openUrl ? (
          <Pressable onPress={() => void Linking.openURL(openUrl).catch(() => {})} hitSlop={HIT_SLOP} style={styles.openLink} accessibilityRole="link" accessibilityLabel={t.player.openIn(name)}>
            <Text style={styles.link} numberOfLines={1}>
              {t.player.openIn(name)}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

function useFrame(kind: OfficialKind, mixed = false, aspect: number | null = null) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  return officialFrame(width - insets.left - insets.right, height - insets.top - insets.bottom, kind, mixed, aspect);
}

/** Build 11 (croquis 20, « Instagram mêlé en plein cadre », validé par le fondateur le 15 décembre 2026 : la première
 * photo d'une publication mêlée restait vide, la vue web changeant de taille à l'adoption) : le lecteur d'une
 * publication (« /p/ » : photos, carrousel, mêlée) n'est monté qu'une fois la pré-lecture finie (son verdict, ou
 * l'attente de IG_PRECHECK_WAIT_MS passée), le code d'intégration arrivé : son cadre est calculé AVANT, au format de la
 * publication, et ne change plus. D'ici là, la page d'attente (les deux lectures partent ensemble : l'attente n'est
 * allongée que si la pré-lecture finit après le code). Un reel (une vidéo) n'attend pas. */
function InstagramMount({ post, waiting, children }: { post: boolean; waiting: ReactNode; children: ReactNode }) {
  const preRead = useContext(IgPreReadContext);
  return children && (preRead.settled || !post) ? children : waiting;
}

/** La page déjà dessinée pendant les lectures (le lien, l'accord, le code d'intégration) : le cadre et « Préparation de
 * la vidéo… » (dès l'arrivée), la barre au repos, la ligne de l'attribution — rien ne saute quand le
 * lecteur prend la place. */
/** Instagram, avant la page : la sorte lue par la pré-lecture, sinon celle du lien (« /p/ » : des photos le plus
 * souvent) ; rien ne saute quand le lecteur prend la place. */
function InstagramWaiting({ platform, url, handle, openUrl, since }: { platform: PlayerPlatform; url: string; handle: string | null; openUrl: string | null; since: number }) {
  const known = useContext(IgKnownKindContext);
  const guess = known ?? (isInstagramPost(url) ? "photos" : "video");
  // Publication mêlée (photos et vidéo) lue par la pré-lecture : le cadre et la place de la barre du lecteur, dès
  // l'attente (le cadre ne change jamais de taille quand le lecteur prend la place).
  // Build 11 : son cadre, au format lu par la pré-lecture, est celui que le lecteur prendra (calculé de même).
  const { aspect } = useContext(IgPreReadContext);
  return <OfficialWaiting platform={platform} kind={guess === "video" ? "video" : "photos"} mixed={guess === "mixed"} aspect={aspect} url={url} handle={handle} openUrl={openUrl} since={since} />;
}

function OfficialWaiting({
  platform,
  kind,
  mixed = false,
  aspect = null,
  url,
  handle,
  openUrl,
  since,
}: {
  platform: PlayerPlatform;
  kind: OfficialKind;
  mixed?: boolean;
  aspect?: number | null;
  url: string;
  handle: string | null;
  openUrl: string | null;
  since: number;
}) {
  const frame = useFrame(kind, mixed && kind === "photos", aspect);
  const post = platform === "instagram" && isInstagramPost(url);
  return (
    <GatePage>
      <View style={styles.content}>
        <View style={[styles.stage, { height: frame.height }]}>
          <MediaPreparing kind={kind === "photos" ? "photos" : post ? "post" : "video"} progress={null} since={since} width={frame.width} height={frame.height} />
        </View>
        {kind === "photos" ? (
          <>
            <View style={styles.photoRow} />
            {mixed ? <View style={styles.reserved} /> : null}
          </>
        ) : (
          <View style={styles.controls} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {/* Retours du build 11 (point 16) : la rangée de l'écran du lecteur (le temps, « ‹ » Lecture « › », le son),
                au repos : rien ne change de place quand le lecteur prend le relais. */}
            <PlayerControls duration={null} currentTime={0} playing={false} sound="muted" onPlay={noop} onPause={noop} onSeek={noop} onSound={noop} step={FINE_STEP_SECONDS} fineSteps hint={t.player.scrub.hint} locked />
          </View>
        )}
        <AttributionLine platform={platform} kind={kind} handle={handle} openUrl={openUrl} url={url} />
      </View>
    </GatePage>
  );
}

/** La toute première fois pour cette plateforme (retours du build 3, règle CNIL) : RIEN n'est chargé chez TikTok ni
 * chez Instagram ; un fond sobre au cadre du lecteur, notre bouton Lecture au centre, la barre au repos, la phrase
 * d'accord avec son lien vers Réglages. Le premier appui vaut accord (une fois), puis la vidéo joue.
 * Recette du build 12 dans le simulateur (17 décembre 2026, point 42 : « la phrase d'accord est sous le bas de l'écran
 * sur un iPhone 6,1 pouces, alors que toucher Lecture vaut accord ») : le cadre, la barre et la ligne du compte prennent
 * toute la hauteur de l'écran (390 × 844 : 44 + 563 + 4 + 108 + 44 = les 763 points sûrs), la phrase placée dessous ne
 * se voyait qu'en faisant défiler. Elle est désormais DANS le cadre, juste sous le bouton Lecture (le texte validé,
 * inchangé ; « Réglages » toujours touchable) : visible sans défiler sur tout iPhone, et rien d'autre ne bouge (le cadre
 * garde la taille du lecteur qui prend sa place). Tout le cadre reste le bouton Lecture, sauf la phrase, qui est le lien
 * vers Réglages. */
function OfficialConsent({ platform, kind, handle, openUrl, onPlay }: { platform: PlayerPlatform; kind: OfficialKind; handle: string | null; openUrl: string | null; onPlay: () => void }) {
  const router = useRouter();
  const frame = useFrame(kind);
  const name = t.spotter.platformName[platform];
  const lineLead = t.player.firstPlay.lineLead(name);
  const lineLabel = `${lineLead}${t.player.firstPlay.lineLink}${t.player.firstPlay.lineEnd}`;
  return (
    <GatePage>
      <View style={styles.content}>
        <View style={[styles.stage, { height: frame.height }]}>
          <View style={[styles.poster, { width: frame.width, height: frame.height }]}>
            {/* Tout le cadre lance la lecture (dessous) ; le disque et la phrase sont posés par-dessus. */}
            <Pressable
              onPress={onPlay}
              style={StyleSheet.absoluteFill}
              accessibilityRole="button"
              accessibilityLabel={t.player.firstPlay.play(name)}
              accessibilityHint={t.player.firstPlay.hint}
              testID="accord-lecture"
            />
            <View style={styles.playDisc} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <PlayIcon size={28} fill={color.surNuit} />
            </View>
            <Pressable onPress={() => router.push("/settings")} style={styles.consentLine} accessibilityRole="link" accessibilityLabel={lineLabel} testID="accord-phrase">
              <Text style={styles.consentText} maxFontSizeMultiplier={CONSENT_MAX_FONT_SCALE}>
                {lineLead}
                <Text style={styles.consentLink}>{t.player.firstPlay.lineLink}</Text>
                {t.player.firstPlay.lineEnd}
              </Text>
            </Pressable>
          </View>
        </View>
        <View style={styles.controls}>
          <PlayerControls duration={null} currentTime={null} playing={false} sound="unknown" onPlay={onPlay} onPause={onPlay} onSeek={noop} onSound={noop} step={FINE_STEP_SECONDS} fineSteps idle />
        </View>
        <AttributionLine platform={platform} kind={kind} handle={handle} openUrl={openUrl} url={openUrl ?? ""} />
      </View>
    </GatePage>
  );
}

/** La phrase d'accord grandit avec le texte, au plus de 60 % : elle tient dans le cadre (qui garde la taille du lecteur,
 * il ne peut pas grandir) jusqu'à l'iPhone SE, en français comme en anglais (charte d'homogénéité, R20 : un plafond
 * seulement là où la mise en page ne peut pas grandir, et jamais sous 1,4). */
const CONSENT_MAX_FONT_SCALE = 1.6;

const noop = () => {};
const HIT_SLOP = { top: 6, bottom: 10, left: 8, right: 8 };

// Mêmes mesures que components/official-spot.tsx : la page ne bouge pas quand le lecteur prend sa place.
const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  // Ce qui se prépare, et le guide de capture posé par-dessus en attendant (GatePage a son propre fond, opaque).
  behind: { flex: 1 },
  guide: { ...StyleSheet.absoluteFill },
  scroll: { flexGrow: 1 },
  content: { paddingHorizontal: space.md, paddingBottom: space.xxl, maxWidth: sizes.contentMaxWidth, alignSelf: "center", width: "100%" },
  stage: { width: "100%", alignItems: "center" },
  controls: { marginTop: OFFICIAL_GAP },
  photoRow: { marginTop: OFFICIAL_GAP, height: 52 },
  // La place de la barre d'un élément vidéo, sous les points d'une publication mêlée (comme dans le lecteur).
  reserved: { height: CONTROLS_HEIGHT },
  line: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.sm, minHeight: OFFICIAL_LINE_HEIGHT },
  lineAtEdge: { marginTop: -OFFICIAL_LINE_LIFT },
  attribution: { flexShrink: 1, minWidth: 0 },
  caption: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  openLink: { alignSelf: "flex-start" },
  link: { ...lienSouligne, fontSize: font.caption, color: color.vert },
  poster: {
    backgroundColor: color.nuitCadre,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.nuitFilet,
    borderRadius: radius.piece,
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
  },
  playDisc: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: color.voileImage,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.surNuit,
    alignItems: "center",
    justifyContent: "center",
    paddingLeft: 3,
  },
  // Point 42 : la phrase d'accord dans le cadre sombre, sous le disque Lecture (texte secondaire et lien sur la nuit,
  // jetons des deux thèmes : `brume` 7,0:1 et `surNuit` 15,2:1 sur `nuitCadre`).
  consentLine: { minHeight: sizes.touchTarget, justifyContent: "center", alignSelf: "stretch", marginTop: space.lg, paddingHorizontal: space.lg },
  consentText: { fontSize: font.caption, color: color.brume, lineHeight: lineHeight.caption, textAlign: "center" },
  consentLink: { ...lienDansUnePhrase, color: color.surNuit },
  // Charte d'homogénéité (R9, 16 décembre 2026) : la place du bouton secondaire commun.
  secondary: { marginTop: space.md },
}));
