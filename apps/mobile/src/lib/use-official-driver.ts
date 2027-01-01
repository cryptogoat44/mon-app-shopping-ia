// Build 9 (lot « branchement ») : le pilote commun de l'écran du lecteur officiel (components/official-spot.tsx). Un seul
// écran pour TikTok et pour Instagram (croquis v3 : même cadre, mêmes commandes, même ligne) ; seul ce que la plateforme
// dessine dans le cadre change. Chaque plateforme garde sa machine et son crochet, écrits par leur lot :
// - TikTok : lib/use-tiktok-official.ts (lecteur player/v1, ses messages officiels) ;
// - Instagram : lib/use-instagram-player.ts (la carte officielle d'Instagram, son en-tête gardé, pilotée par le script
//   de lib/instagram-frame-script.ts ; coupé par le serveur ou en échec : la carte telle quelle).
// Ce fichier les ramène à la même forme (OfficialDriver) : l'état que l'écran lit, les commandes qu'il appelle, la page
// hôte et les scripts à donner à la vue web. Le script du canevas (lib/player-canvas.ts, décision du fondateur du
// 8 décembre 2026 « redessin puis script ») est donné aux deux : c'est le secours du redessin pour l'image posée
// (lib/player-capture.ts). Aucun appel réseau ici, aucun média lu ni gardé : seulement des messages.
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { View } from "react-native";
import type { WebView } from "react-native-webview";
import type { CropRect } from "@monapp/shared-types";
import { t } from "@/i18n";
import { canvasFrameScript, createCanvasChannel, joinFrameScripts, type CanvasChannel } from "@/lib/player-canvas";
import { TIKTOK_SOUND_SCRIPT } from "@/lib/tiktok-sound-script";
import { hostOrigin } from "@/lib/player-host-page";
import type { PlayerPlatform } from "@/lib/player-link";
import type { HostMessage } from "@/lib/player-state";
import { instagramWholeCrop, officialFrame, postAspect, tiktokWholeCrop, type OfficialKind } from "@/lib/official-layout";
import { TIKTOK_SEEK_SPACING_MS, type TikTokKind } from "@/lib/tiktok-official";
import { useTikTokOfficial, type PlayerHolder } from "@/lib/use-tiktok-official";
import { freezeAvailable } from "@/lib/player-capture";
import { useInstagramPlayer } from "@/lib/use-instagram-player";
import { igArriving, igCanGoForward, igForwardEndAfter, igLayersShown, igRevealed, type IgCardReason } from "@/lib/instagram-official";
import type { IgFrameFlags } from "@/lib/instagram-frame-script";

/** L'état que l'écran lit (mêmes noms que la machine de TikTok, que l'écran lisait déjà). */
export interface OfficialDriverState {
  /** La mise en page : une vidéo (notre barre) ou des photos (« ‹ 3 / 8 › »). */
  kind: OfficialKind;
  /** Des photos dont un élément est une vidéo (carrousel d'Instagram) : la rangée « ‹ 3 / 8 › » et notre barre. */
  mixed: boolean;
  /** Build 11 : le format de la publication mêlée (largeur ÷ hauteur), lu par la pré-lecture AVANT l'ouverture : le
   * cadre le suit (lib/official-layout.ts, officialFrame) ; null ailleurs (TikTok, cadre 9:16). Fixé à l'ouverture. */
  postAspect: number | null;
  /** L'élément montré se lit (une vidéo, ou l'élément vidéo d'un carrousel d'Instagram) : toucher = lecture/pause. */
  itemPlays: boolean;
  /** Les arrêts confirmés : l'écran prend l'image posée à chacun (jamais en lecture). */
  still: number;
  playing: boolean;
  /** L'instant MONTRÉ. */
  currentTime: number;
  duration: number | null;
  muted: boolean;
  photoIndex: number;
  photoCount: number | null;
  /** Une photo demandée n'a pas encore répondu. */
  pendingPhoto: number | null;
  /** Build 10, photos TikTok : la musique du diaporama peut être lancée (null : pas de bouton), et joue-t-elle ? */
  music: boolean | null;
}

/** Le message de la plateforme, à la place de notre barre, et son action. */
export interface OfficialNotice {
  text: string;
  action: "open" | null;
  /** Le lecteur ne reviendra pas seul : « Faire une capture à la place » est proposé. */
  terminal: boolean;
}

export interface OfficialDriver {
  platform: PlayerPlatform;
  state: OfficialDriverState;
  webRef: RefObject<WebView | null>;
  frameRef: RefObject<View | null>;
  /** La page hôte (null : refusée, le repli est déjà parti). */
  html: string | null;
  /** Change à chaque rechargement de la page (une nouvelle vue web). */
  generation: number;
  /** Les scripts des cadres (Instagram : son pilote puis le canevas ; TikTok : le canevas seul). */
  frameScript: string | undefined;
  frameScriptAtStart: boolean;
  /** TikTok : le son sort de la vidéo elle-même (lib/tiktok-sound-script.ts) ; Instagram : aucun. */
  startScript: string | undefined;
  /** Le canal du canevas, seulement si la vue web porte son script. */
  captureChannel: CanvasChannel | null;
  /** L'échelle du lecteur de TikTok dans la page (1 pour Instagram). */
  scale: number;
  /** « Toute l'image » : TikTok, sans sa colonne ni son en-tête ; Instagram, l'image de la vidéo sous l'en-tête. */
  wholeCrop: CropRect;
  /** Le voile est levé. */
  revealed: boolean;
  /** Nos couches couvrent le lecteur (faux quand le doigt doit toucher la page : 3002 de TikTok, refus de lecture
   * d'Instagram, carte d'Instagram telle quelle). */
  layersShown: boolean;
  canGoForward: boolean;
  /** L'image montrée est confirmée (Instagram : saut suivi, image affichée) : on peut l'entourer et la photographier. */
  frameConfirmed: boolean;
  /** Instagram, publication mêlée : la photo demandée n'est encore montrée que par sa copie ; aucune image n'est prise. */
  arriving: boolean;
  /** Instagram seulement : la carte d'Instagram telle quelle (script coupé par le serveur ou en échec). */
  card: boolean;
  /** Instagram seulement : la raison de la carte, pour savoir si Instagram ne laisse pas lire la vidéo ici. */
  cardReason: IgCardReason | null;
  /** Instagram seulement : le membre a coupé le son (un lecteur rouvert le garde coupé). */
  silenced: boolean;
  /** Instagram seulement : les oui/non lus par le script dans la page du lecteur (null : il n'a pas encore parlé). */
  flags: IgFrameFlags | null;
  /** « Image en chargement… » (Instagram : un saut pas encore suivi). */
  loadingFrame: boolean;
  notice: OfficialNotice | null;
  /** Le compte affiché dans l'en-tête d'Instagram (la ligne d'attribution seulement, jamais le contexte du spot). */
  pageAuthor: string | null;
  seekSpacingMs: number | undefined;
  onMessage: (message: HostMessage) => void;
  onCrash: () => void;
  onLoadFailure: () => void;
  play: () => void;
  pause: () => void;
  seek: (seconds: number) => void;
  settle: (seconds: number) => void;
  toggleSound: () => void;
  /** Build 10, photos TikTok : lance ou arrête la musique du diaporama. Sans effet pour Instagram. */
  toggleMusic: () => void;
  /** Photos TikTok, musique en route : la photo montrée est gardée, la musique continue. Sans effet pour Instagram. */
  keepPhoto: () => void;
  goToPhoto: (index: number) => void;
  /** Build 10, TikTok seulement : la vidéo est arrêtée par la vue figée (lib/tiktok-official.ts, « pause tenue »). */
  holds: boolean;
  /** Build 10, TikTok seulement : une image se fige ou un pas est en cours ; un toucher sur le lecteur ne relance pas la
   * vidéo pendant ce temps. */
  busy: boolean;
  /** Build 10 : l'écran fournit de quoi figer et relâcher (null : il part). Sans effet pour Instagram. */
  setHolder: (holder: PlayerHolder | null) => void;
  /** Build 10 : l'écran n'a pas d'image pour cet arrêt ; une nouvelle est prise. Sans effet pour Instagram. */
  refresh: () => void;
  /** L'arrêt et l'instant montré, à cet instant (pas ceux du dernier rendu). */
  peek: () => { still: number; seconds: number };
}

/** Le canal du canevas d'une vue web (une par écran) et son script. */
function useCanvas(webRef: RefObject<WebView | null>, baseUrl: string) {
  const channel = useMemo(() => createCanvasChannel((message) => webRef.current?.postMessage(message)), [webRef]);
  const script = useMemo(() => canvasFrameScript(hostOrigin(baseUrl)), [baseUrl]);
  return { channel: script ? channel : null, script };
}

export interface TikTokDriverInput {
  videoId: string;
  kind: TikTokKind;
  startAt?: number;
  photoIndex?: number;
  title: string;
  baseUrl: string;
  /** `no_answer` : le lecteur est resté muet, ou la page n'est pas arrivée (passager) ; absent : il ne marche pas. */
  onFallback: (reason?: "no_answer") => void;
  /** Build 10 : lecture d'arrivée (le voile se lève sur la vidéo qui joue). */
  autoplay?: boolean;
}

export function useTikTokDriver(input: TikTokDriverInput): OfficialDriver {
  // Build 10 : la pause tenue, seulement si l'app installée porte le module natif du build 10.
  const hook = useTikTokOfficial({ videoId: input.videoId, kind: input.kind, startAt: input.startAt, photoIndex: input.photoIndex, title: input.title, onFallback: input.onFallback, hold: freezeAvailable(), autoplay: input.autoplay === true });
  const peekTikTok = hook.peek;
  const peek = useCallback(() => {
    const now = peekTikTok();
    return { still: now.still, seconds: now.currentTime };
  }, [peekTikTok]);
  const tk = hook.state;
  const canvas = useCanvas(hook.webRef, input.baseUrl);
  const notice: OfficialNotice | null =
    tk.phase === "tapPlay"
      ? { text: t.player.official.tapPlay, action: null, terminal: false }
      : tk.phase === "gone"
        ? { text: t.player.official.gone, action: "open", terminal: true }
        : // 2001 (« ne répond pas ») : plus de message ni de bouton, la machine recharge toute seule sous le voile.
          null;
  return {
    platform: "tiktok",
    state: {
      kind: tk.kind,
      mixed: false,
      postAspect: null,
      itemPlays: tk.kind === "video",
      still: tk.still,
      playing: tk.playing,
      currentTime: tk.currentTime,
      duration: tk.duration,
      muted: tk.muted,
      photoIndex: tk.photoIndex,
      photoCount: tk.photoCount,
      pendingPhoto: tk.pendingPhoto,
      music: tk.kind === "photos" && tk.phase === "ready" ? tk.music : null,
    },
    webRef: hook.webRef,
    frameRef: hook.frameRef,
    html: hook.html,
    generation: hook.generation,
    frameScript: joinFrameScripts(canvas.script),
    frameScriptAtStart: false,
    startScript: TIKTOK_SOUND_SCRIPT,
    captureChannel: canvas.channel,
    scale: hook.scale,
    wholeCrop: tiktokWholeCrop(hook.scale),
    revealed: hook.revealed,
    layersShown: hook.layersShown,
    canGoForward: hook.canGoForward,
    frameConfirmed: true,
    arriving: false,
    card: false,
    cardReason: null,
    silenced: false,
    flags: null,
    loadingFrame: false,
    notice,
    pageAuthor: null,
    seekSpacingMs: TIKTOK_SEEK_SPACING_MS,
    onMessage: hook.onMessage,
    onCrash: hook.onCrash,
    onLoadFailure: hook.onLoadFailure,
    play: hook.play,
    pause: hook.pause,
    seek: hook.seek,
    settle: hook.settle,
    toggleSound: hook.toggleSound,
    toggleMusic: hook.toggleMusic,
    keepPhoto: hook.keepPhoto,
    goToPhoto: hook.goToPhoto,
    holds: hook.holds,
    busy: hook.busy,
    setHolder: hook.setHolder,
    refresh: hook.refresh,
    peek,
  };
}

export interface InstagramDriverInput {
  /** La page hôte avec le code d'intégration officiel (instagramHostPage). */
  html: string;
  baseUrl: string;
  /** Une publication de photos (ou mêlée) déjà connue : le cadre des photos dès l'ouverture. */
  kind: OfficialKind;
  /** Build 10 : la sorte devinée (lien « /p/ ») ou lue par la pré-lecture, montrée tant que la page d'Instagram n'a rien
   * dit ; jamais retenue contre ce qu'elle dit ensuite. */
  guess?: "video" | "photos" | "mixed" | null;
  /** Build 11 : le format de la publication lu par la pré-lecture (null : inconnu). Seul celui de l'ouverture compte. */
  aspect?: number | null;
  startAt?: number;
  /** L'élément du carrousel où reprendre (« Une autre pièce de cette vidéo »). */
  startItem?: number;
  /** Faux : coupé par le serveur (`instagramControls: false`) : la carte telle quelle, sans script. */
  allowed: boolean;
  /** Un lien « /reel/ » ou « /tv/ » (useInstagramPlayer). */
  reel?: boolean;
  /** Le membre avait coupé le son du lecteur que celui-ci remplace. */
  silenced?: boolean;
  /** L'écran sans les encarts du système : le cadre MONTRÉ en découle, avec la sorte du pilote (« Toute l'image » :
   * l'image de la vidéo, en proportions de ce cadre-là). */
  safe: { width: number; height: number };
  onFallback: () => void;
  /** La vue web arrêtée par iOS (mémoire) : l'appelant rouvre le lecteur à l'instant montré (une fois), sinon le repli. */
  onCrash?: (seconds: number) => void;
}

/** Instagram : une image entourable depuis ce temps (sans autre photo demandée) compte comme un arrêt confirmé. */
export const IG_STILL_AFTER_MS = 180;
/** Publication mêlée, retour à une photo : la seconde annonce du script (la photo calée) manque ; l'image est prise quand
 * même après ce délai (elle arrive 0,3 à 0,4 s après la première, mesuré sur une vraie publication). */
export const IG_ARRIVAL_WAIT_MS = 900;
/** Publication Instagram, d'une vidéo à une autre : l'attente (« Préparation… ») n'est montrée que si la vidéo rejointe
 * n'est pas prête après ce délai ; d'ici là, le script garde l'élément quitté à l'écran. */
export const IG_ITEM_VEIL_AFTER_MS = 600;

export function useInstagramDriver(input: InstagramDriverInput): OfficialDriver {
  const webRef = useRef<WebView>(null);
  const frameRef = useRef<View>(null);
  const ig = useInstagramPlayer({ webRef, baseUrl: input.baseUrl, startAt: input.startAt, allowed: input.allowed, reel: input.reel, silenced: input.silenced });
  const canvas = useCanvas(webRef, input.baseUrl);

  // Build 11 (croquis 20 validé par le fondateur le 15 décembre 2026 ; la première photo d'une publication mêlée restait
  // vide) : le format d'une publication mêlée lue par la pré-lecture AVANT l'ouverture (la porte attend son verdict) :
  // le cadre le suit, calculé avant que la vue web soit montée, et seul celui-là compte (il ne change plus).
  const openingAspect = useRef(input.guess === "mixed" ? postAspect(input.aspect) : null).current;
  // « Mêlée » ne vient que de la pré-lecture (la publication elle-même, jamais une devinette du lien) : une fois lue, la
  // mise en page mêlée reste. Avant, si la page ne relisait pas ses oui/non, la photo adoptée faisait retomber la mise
  // en page sur celle des photos seules : la vue web changeait de taille au moment même où la photo était calée.
  const readMixed = input.guess === "mixed";
  // Des photos (ou un carrousel) : une fois connues, la mise en page des photos reste (rien ne saute).
  const photosSeen = useRef(input.kind === "photos");
  const flags = ig.flags && ig.flags.playable === true ? ig.flags : null;
  if (ig.media === "photo" || (ig.item.count ?? 0) > 1 || flags?.kind === "photos" || flags?.kind === "mixed" || readMixed) photosSeen.current = true;
  // Rien encore de la page : la sorte devinée (lien, pré-lecture) ; une vidéo annoncée par la page l'emporte.
  const pageSaid = flags !== null || ig.media !== null;
  const guessed = !pageSaid && (input.guess === "photos" || input.guess === "mixed");
  const kind: OfficialKind = photosSeen.current || guessed ? "photos" : "video";
  // Un carrousel dont un élément est une vidéo : la rangée et notre barre (seek, pas de 0,1 s, son), réservées dès les
  // oui/non ; sinon au premier élément vidéo, sous le voile de son amorçage. Une fois vu, cela reste.
  const mixedSeen = useRef(false);
  if (photosSeen.current && (ig.media === "video" || (flags !== null && flags.items > 1 && flags.itemKinds.includes("video")))) mixedSeen.current = true;
  if (readMixed) mixedSeen.current = true;
  const mixed = mixedSeen.current || (!pageSaid && input.guess === "mixed");
  // Le cadre réellement montré (le même calcul que l'écran) : « Toute l'image » est rapportée à lui.
  const frame = officialFrame(input.safe.width, input.safe.height, kind, mixed, openingAspect);

  // Les arrêts confirmés : chaque fois que l'image montrée devient entourable (pause, saut suivi, photo montrée), et
  // qu'elle le reste un instant (`IG_STILL_AFTER_MS`) : un doigt qui glisse sur les points ne déclenche pas une prise
  // d'image à chaque photo traversée.
  // Publication mêlée : une photo rejointe n'est photographiée qu'une fois calée (seconde annonce du script). Avant, la
  // vidéo d'avant se voit encore autour de sa copie, et cette mauvaise image restait à l'écran.
  const [still, setStill] = useState(0);
  const arriving = igArriving(ig, mixed);
  const stillAfter = arriving ? IG_ARRIVAL_WAIT_MS : IG_STILL_AFTER_MS;
  useEffect(() => {
    if (!ig.canTrace) return;
    const timer = setTimeout(() => setStill((value) => value + 1), stillAfter);
    return () => clearTimeout(timer);
  }, [ig.canTrace, ig.item.index, stillAfter]);

  // La photo demandée, jusqu'à la réponse du script, quel que soit l'élément qu'il montre (flèche d'Instagram
  // introuvable, élément inchangé), jusqu'au refus de la machine, ou jusqu'à la carte. Resté avant l'élément demandé
  // sans nombre connu : « › » s'éteint au-delà (forwardEnd, comme pour TikTok).
  const [pending, setPending] = useState<number | null>(null);
  const [forwardEnd, setForwardEnd] = useState<number | null>(null);
  const answering = useRef(false);
  useEffect(() => {
    if (pending === null) return;
    if (ig.navigating && ig.phase !== "card") {
      answering.current = true;
      return;
    }
    if (answering.current && ig.phase !== "card") {
      const answer = { requested: pending, shown: ig.item.index, count: ig.item.count };
      setForwardEnd((end) => igForwardEndAfter({ ...answer, forwardEnd: end }));
    }
    answering.current = false;
    setPending(null);
  }, [ig.navigating, ig.item.index, ig.item.count, ig.phase, pending]);

  // « Une autre pièce » dans un carrousel : l'élément gardé, une fois la publication prête.
  const startItemSent = useRef(false);
  useEffect(() => {
    if (startItemSent.current || ig.phase !== "ready") return;
    startItemSent.current = true;
    const target = input.startItem ?? 0;
    if (Number.isInteger(target) && target > 0) {
      setPending(target);
      ig.goToItem(target);
    }
  }, [ig.phase, ig.goToItem, input.startItem]);

  // Le repli de la vue web elle-même (page hôte refusée, vue web arrêtée par iOS deux fois) : l'appelant rend le guide.
  const fellBack = useRef(false);
  const latestFallback = useRef(input.onFallback);
  latestFallback.current = input.onFallback;
  const fallBack = useCallback(() => {
    if (fellBack.current) return;
    fellBack.current = true;
    latestFallback.current();
  }, []);
  // La machine d'Instagram ne repart pas seule d'une page rechargée : l'appelant rouvre tout le lecteur à l'instant
  // montré (nouvelle machine, nouvel amorçage, sous le voile) ; sans lui, le repli.
  const shownRef = useRef(0);
  shownRef.current = ig.shownTime ?? input.startAt ?? 0;
  const latestCrash = useRef(input.onCrash);
  latestCrash.current = input.onCrash;
  const onCrash = useCallback(() => {
    if (fellBack.current) return;
    const reopen = latestCrash.current;
    if (reopen) reopen(shownRef.current);
    else fallBack();
  }, [fallBack]);

  const card = ig.phase === "card";
  const scripted = ig.frameScript !== undefined;
  const needsTap = ig.phase === "needsTap" || ig.needsTap !== null;
  const notice: OfficialNotice | null = needsTap ? { text: ig.needsTap === "play" ? t.player.tapToPlay : t.player.igPilot.tapToPrepare, action: null, terminal: false } : null;
  const count = ig.item.count;
  const peekStill = useRef(still);
  peekStill.current = still;
  const peekShown = useRef(ig.shownTime ?? input.startAt ?? 0);
  peekShown.current = ig.shownTime ?? input.startAt ?? 0;
  return {
    platform: "instagram",
    state: {
      kind,
      mixed,
      postAspect: openingAspect,
      itemPlays: ig.media === "video",
      still,
      playing: ig.playing,
      currentTime: ig.shownTime ?? input.startAt ?? 0,
      duration: ig.duration,
      muted: ig.muted,
      photoIndex: ig.item.index,
      photoCount: count,
      pendingPhoto: pending,
      music: null,
    },
    webRef,
    frameRef,
    html: input.html,
    // Un repli du script recharge la carte sans lui.
    generation: ig.generation,
    frameScript: scripted ? joinFrameScripts(ig.frameScript, canvas.script) : joinFrameScripts(canvas.script),
    frameScriptAtStart: scripted,
    startScript: undefined,
    captureChannel: canvas.channel,
    scale: 1,
    wholeCrop: card ? { x: 0, y: 0, width: 1, height: 1 } : instagramWholeCrop(frame, ig.headerHeight, ig.videoRect),
    // Le voile couvre le chargement, l'adoption et l'amorçage ; nos couches aussi (doigt et VoiceOver loin de la page),
    // sauf quand le doigt doit l'atteindre : refus de lecture, carte telle quelle.
    revealed: igRevealed(ig),
    layersShown: igLayersShown(ig),
    canGoForward: igCanGoForward(ig.item, forwardEnd),
    frameConfirmed: ig.canTrace,
    arriving,
    card,
    cardReason: ig.cardReason,
    silenced: ig.silenced,
    flags: ig.flags,
    loadingFrame: ig.loadingFrame,
    notice,
    pageAuthor: ig.author,
    seekSpacingMs: undefined,
    onMessage: ig.onMessage,
    onCrash,
    onLoadFailure: fallBack,
    play: ig.play,
    pause: ig.pause,
    seek: ig.seek,
    // La barre envoie déjà la position finale (onSeek forcé au lâcher) ; le script garde « le dernier gagne ».
    settle: noop,
    toggleSound: useCallback(() => ig.mute(!ig.muted), [ig.mute, ig.muted]),
    toggleMusic: noop,
    keepPhoto: noop,
    goToPhoto: useCallback(
      (index: number) => {
        setPending(index);
        ig.goToItem(index);
      },
      [ig.goToItem]
    ),
    // La pause tenue est celle du lecteur de TikTok ; Instagram garde sa pause (aucune vidéo suggérée).
    holds: false,
    busy: false,
    setHolder: noop,
    refresh: noop,
    peek: useCallback(() => ({ still: peekStill.current, seconds: peekShown.current }), []),
  };
}

const noop = () => {};
