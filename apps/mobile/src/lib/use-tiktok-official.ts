// Build 9, lot « TikTok officiel » : le crochet qui relie la vue web du lecteur officiel (components/embedded-player.tsx,
// ses messages) et la machine pure (lib/tiktok-official.ts). Il envoie les commandes par la vue web (comme le lecteur
// du build 6 : webRef.postMessage), espace les sauts (« le dernier gagne »), tient les minuteries de la machine, et
// recharge la page quand elle le demande (3001, 3002, « Réessayer », arrêt de la vue web). Aucun appel réseau : la page
// hôte est écrite par l'app (lib/player-host-page.ts), le lecteur est chargé par la vue web chez TikTok.
// Statistique : player_error (le code officiel seulement). Le repli est annoncé UNE fois (onFallback).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { View } from "react-native";
import type { WebView } from "react-native-webview";
import { track } from "@/lib/analytics";
import { tiktokHostPage } from "@/lib/player-host-page";
import { TIKTOK_OFFICIAL_PARAMS, TIKTOK_PLAYER_PARAMS_NATIVE } from "@/lib/player-link";
import { navigateCommand, playerCommand, seekCommand, type HostMessage } from "@/lib/player-state";
import { TIKTOK_PLAYER_SCALE } from "@/lib/official-layout";
import {
  HOLD_CLEAR_AFTER_PLAYING_MS,
  HOLD_CLEAR_AFTER_PLAY_MS,
  TIKTOK_SEEK_SPACING_MS,
  canGoForward,
  createSeekScheduler,
  tiktokLayersShown,
  tiktokRevealed,
  tiktokStart,
  tiktokStep,
  type TikTokCommand,
  type TikTokEvent,
  type TikTokKind,
  type TikTokState,
  type TikTokTimer,
} from "@/lib/tiktok-official";

/** Les codes officiels comptés (player_error) ; tout autre code n'est pas envoyé. */
const COUNTED_ERRORS = [1001, 2001, 3001, 3002];

/** Build 10, pause tenue : ce que l'écran fournit au crochet. `freeze` : arrêt, image nette et vue figée d'un seul
 * geste (ok : la vidéo est arrêtée par le téléphone ; held : la vue figée est posée, ce qui peut arriver sans arrêt
 * quand l'app est en retrait) ; `release` : la vue figée s'en va (fondu). */
export interface PlayerHolder {
  freeze(): Promise<{ ok: boolean; held: boolean }>;
  release(fadeMs: number): void;
}

export interface UseTikTokOfficialInput {
  /** L'identifiant de la publication (des chiffres seulement : tiktokPlayerUrl le revérifie). */
  videoId: string;
  kind: TikTokKind;
  /** Vidéo : l'instant d'ouverture (s) ; photos : la photo d'ouverture. */
  startAt?: number;
  photoIndex?: number;
  /** Le titre du cadre (VoiceOver), « Vidéo TikTok ». */
  title: string;
  /** Appelé une seule fois : l'appelant rend l'écran d'avant. */
  onFallback: () => void;
  /** Build 10 : la pause tenue est possible (module natif du build 10 présent). */
  hold?: boolean;
  /** Build 10 : lecture d'arrivée (le voile se lève sur la vidéo qui joue), lue une fois, à l'ouverture. */
  autoplay?: boolean;
}

export function useTikTokOfficial(input: UseTikTokOfficialInput) {
  const webRef = useRef<WebView>(null);
  const frameRef = useRef<View>(null);
  const first = useRef<ReturnType<typeof tiktokStart> | null>(null);
  if (first.current === null) first.current = tiktokStart({ kind: input.kind, startAt: input.startAt, photoIndex: input.photoIndex, hold: input.hold === true, autoplay: input.autoplay === true });
  const [state, setState] = useState<TikTokState>(first.current.state);
  const stateRef = useRef<TikTokState>(first.current.state);
  const [generation, setGeneration] = useState(0);
  const timers = useRef(new Map<TikTokTimer, ReturnType<typeof setTimeout>>());
  const fellBack = useRef(false);
  const alive = useRef(true);
  // Pause tenue : ce que l'écran fournit, et le retrait de la vue figée en attente (annulé par une nouvelle image).
  const holder = useRef<PlayerHolder | null>(null);
  const releaseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Pause tenue (retour du fondateur du 13 décembre 2026 : « quand je veux zoomer ou entourer les suggestions
  // reviennent ») : après un arrêt, la page de TikTok porte ses vidéos suggérées, et les garde un court instant après la
  // reprise. Une image figée pendant cet instant (pause redemandée aussitôt, pas en pause, image à reprendre) les
  // montrerait : elle attend qu'elles soient parties. `stopped` : la page a été arrêtée au moins une fois ; `clearAt` :
  // l'heure à partir de laquelle une image peut être figée.
  const overlay = useRef({ stopped: false, clearAt: 0 });
  const pendingFreeze = useRef<{ timer: ReturnType<typeof setTimeout>; cancel: () => void } | null>(null);
  const latest = useRef(input);
  latest.current = input;

  // Journal de développement des publications de photos (jamais en production) : ce que l'app envoie au lecteur et ce
  // qu'il annonce, pour comprendre sur l'iPhone un carrousel mal calé.
  const trace = useCallback((direction: string, what: unknown) => {
    if (typeof __DEV__ !== "undefined" && __DEV__ && stateRef.current.kind === "photos") console.info("[photos]", direction, JSON.stringify(what));
  }, []);
  const post = useCallback(
    (command: string) => {
      trace(">", command);
      webRef.current?.postMessage(command);
    },
    [trace]
  );
  const scheduler = useMemo(
    () =>
      createSeekScheduler(TIKTOK_SEEK_SPACING_MS, (seconds) => post(seekCommand(seconds)), {
        now: () => Date.now(),
        schedule: (run, ms) => setTimeout(run, ms),
        cancel: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
      }),
    [post]
  );

  // La machine et ses commandes : une ref (lue par les minuteries et les messages, jamais l'état d'un rendu passé).
  const dispatchRef = useRef<(event: TikTokEvent) => void>(() => {});
  const run = useCallback(
    (commands: readonly TikTokCommand[]) => {
      for (const command of commands) {
        switch (command.kind) {
          case "send":
            if (command.command === "play") {
              if (overlay.current.stopped) overlay.current.clearAt = Date.now() + HOLD_CLEAR_AFTER_PLAY_MS;
              // La lecture est redemandée pendant qu'une image attendait son tour : elle n'est plus figée.
              pendingFreeze.current?.cancel();
            } else if (command.command === "pause") {
              overlay.current.stopped = true;
            }
            post(playerCommand(command.command));
            break;
          case "seek":
            scheduler.request(command.seconds);
            break;
          case "seekNow":
            // Hors de la file : ce saut précède une lecture, il part tout de suite (ceux qui attendaient ne partent pas).
            scheduler.cancel();
            post(seekCommand(command.seconds));
            break;
          case "freeze": {
            // Un retrait en attente retirerait la NOUVELLE vue figée.
            if (releaseTimer.current) clearTimeout(releaseTimer.current);
            releaseTimer.current = null;
            const answer = (ok: boolean, held: boolean) => {
              // Rien n'a pu être figé ni posé : aucune vue figée ne doit rester sur le lecteur.
              if (!ok && !held) holder.current?.release(0);
              if (alive.current) dispatchRef.current({ type: "frozen", ok, held, now: Date.now() });
            };
            const current = holder.current;
            if (!current) {
              // Jamais dans le même pas que la commande : la machine finit d'abord le sien.
              void Promise.resolve().then(() => answer(false, false));
              break;
            }
            const start = () => {
              pendingFreeze.current = null;
              current.freeze().then(
                (result) => {
                  // La vidéo est arrêtée : la page de TikTok porte ses vidéos suggérées jusqu'après la reprise suivante.
                  if (result.ok || result.held) overlay.current.stopped = true;
                  answer(result.ok, result.held);
                },
                () => answer(false, false)
              );
            };
            pendingFreeze.current?.cancel();
            const wait = overlay.current.stopped ? overlay.current.clearAt - Date.now() : 0;
            if (wait <= 0) {
              start();
              break;
            }
            const waiting = setTimeout(start, wait);
            pendingFreeze.current = {
              timer: waiting,
              cancel: () => {
                clearTimeout(waiting);
                pendingFreeze.current = null;
                // Rien n'a été figé ni retiré : la machine le sait après son pas en cours.
                void Promise.resolve().then(() => {
                  if (alive.current) dispatchRef.current({ type: "unfreeze" });
                });
              },
            };
            break;
          }
          case "release": {
            if (releaseTimer.current) clearTimeout(releaseTimer.current);
            const fadeMs = command.fadeMs;
            releaseTimer.current = setTimeout(() => {
              releaseTimer.current = null;
              holder.current?.release(fadeMs);
            }, command.afterMs);
            break;
          }
          case "navigate":
            post(navigateCommand(command.index));
            break;
          case "reload":
            // Une nouvelle vue web (clé) : les sauts en attente de l'ancienne ne partent pas ; sa page n'a jamais été arrêtée.
            overlay.current = { stopped: false, clearAt: 0 };
            scheduler.cancel();
            setGeneration((value) => value + 1);
            break;
          case "timer": {
            const existing = timers.current.get(command.name);
            if (existing) clearTimeout(existing);
            const name = command.name;
            timers.current.set(
              name,
              setTimeout(() => {
                timers.current.delete(name);
                if (alive.current) dispatchRef.current({ type: "timer", name, now: Date.now() });
              }, command.ms)
            );
            break;
          }
          case "cancel": {
            const existing = timers.current.get(command.name);
            if (existing) clearTimeout(existing);
            timers.current.delete(command.name);
            break;
          }
        }
      }
    },
    [post, scheduler]
  );

  const dispatch = useCallback(
    (event: TikTokEvent) => {
      if (!alive.current) return;
      const step = tiktokStep(stateRef.current, event);
      if (step.state !== stateRef.current) {
        stateRef.current = step.state;
        setState(step.state);
      }
      run(step.commands);
      if (step.state.phase === "fallback" && !fellBack.current) {
        fellBack.current = true;
        latest.current.onFallback();
      }
    },
    [run]
  );
  dispatchRef.current = dispatch;

  // Les minuteries de l'ouverture ; tout est arrêté quand l'écran part.
  useEffect(() => {
    alive.current = true;
    run(first.current?.commands ?? []);
    const owned = timers.current;
    return () => {
      alive.current = false;
      for (const handle of owned.values()) clearTimeout(handle);
      owned.clear();
      scheduler.cancel();
      if (releaseTimer.current) clearTimeout(releaseTimer.current);
      releaseTimer.current = null;
      if (pendingFreeze.current) clearTimeout(pendingFreeze.current.timer);
      pendingFreeze.current = null;
    };
    // Une fois par écran.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // La page hôte : nos réglages (commandes cachées, lecteur réduit), ou ceux de TikTok après un 3002 (ses propres
  // commandes, à taille réelle : son bouton Lecture doit rester facile à toucher).
  const native = state.params === "native";
  // Build 10 (capture du fondateur du 14 décembre 2026) : des photos à taille réelle. Dans un cadre réduit de moitié,
  // le carrousel de photos de TikTok se cale à mi-chemin sur l'iPhone (la photo décalée d'une demi-largeur, la
  // mauvaise photo montrée) ; et son interface de photos garde de toute façon sa taille, réduction ou non.
  // Décidé par le lien, une fois : la page ne change jamais d'échelle en cours de route.
  const fullSize = native || input.kind === "photos";
  const scale = fullSize ? 1 : TIKTOK_PLAYER_SCALE;
  const html = useMemo(
    () => tiktokHostPage(input.videoId, input.title, native ? TIKTOK_PLAYER_PARAMS_NATIVE : TIKTOK_OFFICIAL_PARAMS, fullSize ? undefined : TIKTOK_PLAYER_SCALE),
    [input.videoId, input.title, native, fullSize]
  );
  // Identifiant refusé : aucune page, le repli tout de suite.
  useEffect(() => {
    if (html === null) dispatch({ type: "fail" });
  }, [html, dispatch]);

  const onMessage = useCallback(
    (message: HostMessage) => {
      if (message.kind === "error" && COUNTED_ERRORS.includes(message.code)) track("player_error", { link_platform: "tiktok", code: String(message.code) });
      // « Lecture » annoncée après un arrêt : les vidéos suggérées de TikTok s'en vont ; une image peut être figée peu après.
      if (message.kind !== "time" && message.kind !== "other") trace("<", message);
      if (message.kind === "state" && message.state === "playing" && overlay.current.stopped) {
        overlay.current.clearAt = Math.min(overlay.current.clearAt, Date.now() + HOLD_CLEAR_AFTER_PLAYING_MS);
      }
      dispatch({ type: "message", message, now: Date.now() });
    },
    [dispatch, trace]
  );
  // Le cadre et l'échelle de la page, à chaque changement (photos seulement).
  useEffect(() => {
    trace("=", { kind: state.kind, phase: state.phase, scale, generation, music: state.music, index: state.photoIndex, count: state.photoCount });
  }, [trace, state.kind, state.phase, scale, generation, state.music, state.photoIndex, state.photoCount]);

  return {
    state,
    webRef,
    frameRef,
    html,
    generation,
    /** L'échelle du lecteur dans la page (1 après un 3002). */
    scale,
    revealed: tiktokRevealed(state),
    layersShown: tiktokLayersShown(state),
    canGoForward: canGoForward(state),
    onMessage,
    onCrash: useCallback(() => dispatch({ type: "crash" }), [dispatch]),
    onLoadFailure: useCallback(() => dispatch({ type: "fail" }), [dispatch]),
    play: useCallback(() => dispatch({ type: "play", now: Date.now() }), [dispatch]),
    pause: useCallback(() => dispatch({ type: "pause", now: Date.now() }), [dispatch]),
    seek: useCallback((seconds: number) => dispatch({ type: "seek", seconds, now: Date.now() }), [dispatch]),
    settle: useCallback((seconds: number) => dispatch({ type: "settle", seconds, now: Date.now() }), [dispatch]),
    toggleSound: useCallback(() => dispatch({ type: "sound" }), [dispatch]),
    /** Build 10 : des photos, la musique du diaporama, lancée ou arrêtée par le membre. */
    toggleMusic: useCallback(() => dispatch({ type: "music" }), [dispatch]),
    goToPhoto: useCallback((index: number) => dispatch({ type: "photo", index, now: Date.now() }), [dispatch]),
    retry: useCallback(() => dispatch({ type: "retry" }), [dispatch]),
    /** Build 10 : la vidéo est arrêtée par la vue figée (jamais par le message « pause »). */
    holds: state.hold && state.kind === "video",
    /** Build 10 : une image se fige (ou attend son tour, ou un pas est en cours) : un toucher sur le lecteur ne relance
     * pas la vidéo pendant ce temps (le premier toucher d'un double toucher la relançait). */
    busy: state.freezing !== null || state.stepping,
    /** Build 10 : l'écran fournit de quoi figer et relâcher (null : il part). */
    setHolder: useCallback((next: PlayerHolder | null) => {
      holder.current = next;
    }, []),
    /** Build 10 : l'écran n'a pas d'image pour cet arrêt ; une nouvelle est prise. */
    refresh: useCallback(() => dispatch({ type: "refresh", now: Date.now() }), [dispatch]),
    /** Build 10 : l'état de la machine à cet instant (l'instant montré, l'arrêt), lu par l'écran quand il fige. */
    peek: useCallback(() => stateRef.current, []),
  };
}

export type TikTokOfficial = ReturnType<typeof useTikTokOfficial>;
