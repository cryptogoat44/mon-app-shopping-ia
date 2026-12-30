import { useEffect, useReducer, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { AppState } from "react-native";
import * as Haptics from "expo-haptics";
import { Camera, type CameraView as Lens } from "expo-camera";
import { tryonLiveText } from "@/i18n/tryon-live";
import { announce } from "@/lib/accessibility";
import { eraseFile, keepRecordedClip } from "@/lib/tryon-clip";
import { NOT_FILMING, cameraOn, film, needsClock, spokenCount, type FilmEvent, type Filming } from "@/lib/tryon-video";
import { eraseRecordings, roomToFilm } from "@/lib/tryon-video-files";
import type { VideoJob } from "@/lib/tryon-video-jobs";
import { videoJobs } from "@/lib/tryon-video-store";

// Se filmer : la caméra d'expo-camera branchée sur les étapes de lib/tryon-video.ts. Ce qu'elle fait vraiment sur l'iPhone, lu
// dans son code (expo-camera 57, ios/Current) :
// - `recordAsync` rend un .mov dans cache/Camera, arrêté par `maxDuration` ; annulée, coupée ou caméra prise ailleurs : la
//   promesse est refusée, ou ne répond jamais (lib/tryon-video.ts a son délai) ;
// - elle ne demande le micro que si la vidéo n'est pas muette : `mute` est posé avant de passer en mode vidéo, ainsi iOS ne pose
//   jamais la question, et la session audio des lecteurs n'est pas touchée ;
// - app quittée : elle arrête sa session. Au retour, la nôtre est refaite à neuf (`session`).

/** La prise fait un rien moins que 10 secondes : un fichier de 10 secondes pile ou plus serait coupé en fragments par iOS, et le
 * serveur refuse au-delà de 11. */
const RECORD_SECONDS = 9.9;
/** 25 Mo au plus côté serveur. À 6 Mbit/s, une prise en fait moins de 8. */
const RECORD_MAX_BYTES = 24 * 1024 * 1024;
export const RECORD_BITS_PER_SECOND = 6_000_000;
/** Le passage en mode vidéo refait la session de la caméra : son image se montre juste après. */
const SETTLE_MS = 350;
const CLOCK_MS = 100;
/** Une prise abandonnée finit d'abord de s'écrire. */
const SWEEP_MS = 1_500;

/** L'autorisation d'iOS : `ask` pose la question (une seule fois dans la vie de l'app), sinon l'état connu. */
export async function cameraAllowed(ask: boolean): Promise<boolean> {
  try {
    const answer = await (ask ? Camera.requestCameraPermissionsAsync() : Camera.getCameraPermissionsAsync());
    return answer.granted;
  } catch {
    return false;
  }
}

export function useVideoJobs(): ReadonlyMap<string, VideoJob> {
  return useSyncExternalStore(videoJobs.subscribe, videoJobs.all, videoJobs.all);
}

export interface FilmingHandle {
  state: Filming;
  tell: (event: FilmEvent) => void;
  camera: RefObject<Lens | null>;
  /** false : l'app est en arrière-plan, la caméra est retirée. */
  present: boolean;
  /** La caméra a répondu : elle peut passer en mode vidéo. */
  onReady: () => void;
  /** Elle dit ne pas pouvoir s'allumer. */
  onDead: () => void;
  mode: "picture" | "video";
  /** La prise est confiée à l'envoi : ce n'est plus à cet écran de l'effacer. */
  handOver: () => void;
  /** L'iPhone a-t-il la place de filmer ? À demander juste avant. */
  room: () => boolean;
}

const buzz = (weight: Haptics.ImpactFeedbackStyle) => void Haptics.impactAsync(weight).catch(() => {});

export function useFilming(): FilmingHandle {
  const [state, dispatch] = useReducer((now: Filming, { event, at }: { event: FilmEvent; at: number }) => film(now, event, at), NOT_FILMING);
  const [present, setPresent] = useState(() => AppState.currentState !== "background");
  const [armed, setArmed] = useState(-1);
  const camera = useRef<Lens>(null);
  /** La session que l'iPhone a dite morte : expo-camera la dit prête juste après, à tort (CameraView.swift, startSessionIfNeeded). */
  const dead = useRef(-1);
  /** La session dont on attend encore le fichier ; -1 : plus aucune (annulée, app quittée, écran parti). */
  const expected = useRef(-1);
  const clip = useRef<string | null>(null);
  const given = useRef<string | null>(null);
  const tell = (event: FilmEvent) => dispatch({ event, at: Date.now() });
  const { step, session, seconds, live } = state;

  useEffect(() => {
    expected.current = session;
  }, [session]);

  // Rien de la fois d'avant dans le dossier de la caméra ; et rien derrière soi en partant.
  useEffect(() => {
    eraseRecordings();
    return () => {
      expected.current = -1;
      if (clip.current && clip.current !== given.current) eraseFile(clip.current);
      setTimeout(eraseRecordings, SWEEP_MS);
    };
  }, []);

  useEffect(() => {
    let away = false;
    const changes = AppState.addEventListener("change", (next) => {
      if (next === "background") {
        away = true;
        expected.current = -1;
        camera.current?.stopRecording();
        setPresent(false);
        tell({ kind: "away" });
      } else if (next === "active" && away) {
        away = false;
        setPresent(true);
        tell({ kind: "back" });
      }
    });
    return () => changes.remove();
  }, []);

  const ticking = needsClock(state);
  useEffect(() => {
    if (!ticking) return;
    const clock = setInterval(() => tell({ kind: "tick" }), CLOCK_MS);
    return () => clearInterval(clock);
  }, [ticking]);

  const settling = cameraOn(step) && present && armed === session && !live;
  useEffect(() => {
    if (!settling) return;
    const timer = setTimeout(() => tell({ kind: "live" }), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [settling]);

  async function record(mine: number) {
    let made: string | null = null;
    try {
      made = (await camera.current?.recordAsync({ maxDuration: RECORD_SECONDS, maxFileSize: RECORD_MAX_BYTES, codec: "avc1" }))?.uri ?? null;
    } catch {
      // Coupée : il n'y a rien à garder.
    }
    const wanted = () => expected.current === mine;
    if (!wanted() || !made) {
      eraseFile(made);
      eraseRecordings();
      if (wanted()) tell({ kind: "missed", why: roomToFilm() ? "failed" : "storage" });
      return;
    }
    try {
      const kept = await keepRecordedClip(made);
      if (wanted()) tell({ kind: "recorded", clip: kept });
      else eraseFile(kept);
    } catch {
      eraseFile(made);
      if (wanted()) tell({ kind: "missed", why: "storage" });
    }
  }

  useEffect(() => {
    if (step === "recording") void record(session);
    else if (step === "saving") camera.current?.stopRecording();
  }, [step]);

  // Une prise remplacée, refaite ou abandonnée quitte l'iPhone.
  useEffect(() => {
    const before = clip.current;
    clip.current = state.clip;
    if (before && before !== state.clip && before !== given.current) eraseFile(before);
  }, [state.clip]);

  // Ce qui se sent et se dit : on ne regarde plus l'écran, on est à deux mètres.
  const { shoot } = tryonLiveText.video;
  const said = spokenCount(state);
  useEffect(() => {
    if (step === "countdown") {
      buzz(Haptics.ImpactFeedbackStyle.Light);
      if (said) announce(String(seconds));
    } else if (said === "half") announce(shoot.spokenHalf);
  }, [step, seconds]);
  useEffect(() => {
    if (step === "countdown") announce(shoot.spokenStart);
    if (step === "recording") {
      buzz(Haptics.ImpactFeedbackStyle.Medium);
      announce(shoot.spokenRolling);
    }
    if (step === "take") {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      announce(shoot.spokenTaken);
    }
  }, [step]);

  return {
    state,
    camera,
    present,
    mode: armed === session ? "video" : "picture",
    onReady: () => {
      if (dead.current !== session) setArmed(session);
    },
    onDead: () => {
      dead.current = session;
      expected.current = -1;
      setArmed(-1);
      tell({ kind: "dead" });
    },
    tell: (event) => {
      if (event.kind === "cancel") {
        expected.current = -1;
        camera.current?.stopRecording();
      }
      tell(event);
    },
    handOver: () => {
      given.current = clip.current;
    },
    room: roomToFilm,
  };
}
