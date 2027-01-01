// Build 9, lot « ig-pilotage » : le crochet qui relie la vue web du lecteur
// Instagram (components/embedded-player.tsx : ses messages, son webRef) et la
// machine de lib/instagram-official.ts. Même forme que le pilotage de TikTok
// (lot « TikTok officiel ») : l'écran lit l'état (temps MONTRÉ, durée, son,
// taille et rectangle de la vidéo) et appelle play, pause, seek, step, mute,
// goToItem. Rien n'est encore branché : l'écran (OfficialSpot) le fera au lot
// de branchement, derrière son interrupteur ; sans lui, rien ne change.
// Aucun appel réseau, aucun média lu ni gardé : seulement des messages.
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { WebView } from "react-native-webview";
import { instagramPilotScript, type IgFrameFlags, type IgRect } from "./instagram-frame-script";
import { igCanTrace, igInitialState, igStep, type IgCardReason, type IgEvent, type IgPhase, type IgState, type IgTimer } from "./instagram-official";
import { hostOrigin } from "./player-host-page";
import { PLAYER_TIMINGS, type HostMessage } from "./player-state";

export interface InstagramPlayerOptions {
  /** La vue web du lecteur (EmbeddedPlayer). */
  webRef: RefObject<WebView | null>;
  /** Adresse de la page hôte (playerBaseUrl, lib/player-link.ts) : seule origine admise par le script. */
  baseUrl: string;
  /** Instant d'ouverture, en secondes (0, ou l'instant gardé pour « Une autre pièce »). */
  startAt?: number;
  /** Faux (interrupteur du serveur `instagramControls`, ou constante de l'app) : aucun script, la carte d'Instagram
   * telle quelle. */
  allowed: boolean;
  /** Un lien « /reel/ » ou « /tv/ » : la page sans ses données ne passe pas pour une photo. */
  reel?: boolean;
  /** Le membre avait coupé le son du lecteur que celui-ci remplace. */
  silenced?: boolean;
}

/** L'interface commune avec le lecteur TikTok : état, temps, taille, commandes. */
export interface InstagramPlayer {
  phase: IgPhase;
  cardReason: IgCardReason | null;
  media: "video" | "photo" | null;
  playing: boolean;
  ended: boolean;
  muted: boolean;
  /** Le membre a coupé le son. */
  silenced: boolean;
  /** L'instant de l'image montrée (jamais l'instant demandé). */
  shownTime: number | null;
  duration: number | null;
  /** Taille de la vidéo, en pixels. */
  size: { width: number; height: number } | null;
  /** Hauteur de l'en-tête d'Instagram, en points (comptée dans la hauteur du cadre). */
  headerHeight: number | null;
  /** Rectangle de l'image affichée sous l'en-tête, en points de la vue web : la couche de tracé s'y pose. */
  videoRect: IgRect | null;
  /** On peut entourer (et photographier) : prête, en pause, image confirmée. */
  canTrace: boolean;
  /** « Image en chargement… » : le saut n'a pas encore son image. */
  loadingFrame: boolean;
  /** Lecture refusée : « prepare » → « Touchez la vidéo pour la préparer » ; « play » → « Touchez la vidéo pour la
   * lancer ». Notre couche doit alors se retirer (le toucher va au bouclier de la page). */
  needsTap: "prepare" | "play" | null;
  flags: IgFrameFlags | null;
  author: string | null;
  item: { index: number; count: number | null };
  /** Une flèche du carrousel est en cours (pas encore de réponse du script). */
  navigating: boolean;
  /** Les annonces de suite de l'élément montré (lib/instagram-official.ts, igArriving). */
  announced: number;
  play: () => void;
  pause: () => void;
  toggle: () => void;
  seek: (seconds: number) => void;
  step: (direction: 1 | -1) => void;
  mute: (muted: boolean) => void;
  goToItem: (index: number) => void;
  /** À donner à EmbeddedPlayer : `frameScript` (avec `frameScriptAtStart`), `onMessage`, et `generation` comme clé
   * de la vue web (un repli la recharge sans script). */
  frameScript: string | undefined;
  generation: number;
  onMessage: (message: HostMessage) => void;
}

export function useInstagramPlayer(options: InstagramPlayerOptions): InstagramPlayer {
  const { webRef, baseUrl, startAt, allowed, reel, silenced } = options;
  const script = useMemo(() => (allowed ? instagramPilotScript(hostOrigin(baseUrl)) : null), [allowed, baseUrl]);
  const [state, setState] = useState<IgState>(() => igInitialState({ startAt, scripted: script !== null, reel, silenced }));
  const [generation, setGeneration] = useState(0);
  const stateRef = useRef(state);
  const timers = useRef(new Map<IgTimer, ReturnType<typeof setTimeout>>());
  const alive = useRef(true);
  const dispatchRef = useRef<(event: IgEvent) => void>(() => {});

  const dispatch = useCallback(
    (event: IgEvent) => {
      if (!alive.current) return;
      const out = igStep(stateRef.current, event);
      stateRef.current = out.state;
      for (const id of out.clearTimers) {
        clearTimeout(timers.current.get(id));
        timers.current.delete(id);
      }
      for (const timer of out.timers) {
        clearTimeout(timers.current.get(timer.id));
        timers.current.set(
          timer.id,
          setTimeout(() => {
            timers.current.delete(timer.id);
            dispatchRef.current({ type: "timer", id: timer.id });
          }, timer.ms)
        );
      }
      for (const command of out.commands) webRef.current?.postMessage(command);
      // Repli après que le script a touché la page : la vue web repart sans script (clé suivante).
      if (out.reload) setGeneration((value) => value + 1);
      setState(out.state);
    },
    [webRef]
  );
  dispatchRef.current = dispatch;

  useEffect(() => {
    alive.current = true;
    const pending = timers.current;
    // La page d'Instagram peut ne jamais se dire chargée (embed.js ou la page sans réponse) : la même minuterie part dès
    // le montage ; « embedReady » la remplace par ses 6 s, une vidéo ou une photo trouvée l'arrête.
    if (stateRef.current.phase === "loading")
      pending.set(
        "found",
        setTimeout(() => {
          pending.delete("found");
          dispatchRef.current({ type: "timer", id: "found" });
        }, PLAYER_TIMINGS.noAnswerMs)
      );
    return () => {
      alive.current = false;
      for (const timer of pending.values()) clearTimeout(timer);
      pending.clear();
    };
  }, []);

  const onMessage = useCallback((message: HostMessage) => dispatch({ type: "message", message }), [dispatch]);
  const play = useCallback(() => dispatch({ type: "play" }), [dispatch]);
  const pause = useCallback(() => dispatch({ type: "pause" }), [dispatch]);
  const toggle = useCallback(() => dispatch({ type: "toggle" }), [dispatch]);
  const seek = useCallback((seconds: number) => dispatch({ type: "seek", seconds }), [dispatch]);
  const step = useCallback((direction: 1 | -1) => dispatch({ type: "step", direction }), [dispatch]);
  const mute = useCallback((muted: boolean) => dispatch({ type: "mute", muted }), [dispatch]);
  const goToItem = useCallback((index: number) => dispatch({ type: "goToItem", index }), [dispatch]);

  return {
    phase: state.phase,
    cardReason: state.cardReason,
    media: state.media,
    playing: state.playing,
    ended: state.ended,
    muted: state.muted,
    silenced: state.silenced,
    shownTime: state.shownTime,
    duration: state.duration,
    size: state.size,
    headerHeight: state.layout?.header ?? null,
    videoRect: state.layout?.rect ?? null,
    canTrace: igCanTrace(state),
    loadingFrame: state.loadingFrame,
    needsTap: state.needsTap,
    flags: state.flags,
    author: state.author,
    item: state.item,
    navigating: state.navigating,
    announced: state.announced,
    play,
    pause,
    toggle,
    seek,
    step,
    mute,
    goToItem,
    frameScript: state.scripted && script ? script : undefined,
    generation,
    onMessage,
  };
}
