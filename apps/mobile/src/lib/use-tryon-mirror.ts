import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { AppState } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { requireOptionalNativeModule } from "expo";
import * as Haptics from "expo-haptics";
import { APP_NAME_DISPLAY } from "@/constants/brand";
import { getActiveLocale } from "@/i18n";
import { tryonLiveText } from "@/i18n/tryon-live";
import { announce } from "@/lib/accessibility";
import { useToast } from "@/lib/toast-context";
import { beatLive, changeLivePiece, endLive, startLive } from "@/lib/tryon-live-api";
import { liveFailureView, liveNeedsStatus } from "@/lib/tryon-live-flow";
import { createMirror, type Mirror, type MirrorNews, type MirrorState } from "@/lib/tryon-mirror";
import { decartMirror } from "@/lib/tryon-mirror-decart";
import { mirrorMemo } from "@/lib/tryon-mirror-memo";
import { takeMirrorPicture } from "@/lib/tryon-mirror-picture";
import { applyRemaining } from "@/lib/tryon-modes";
import { showAccessRefused } from "@/lib/tryon-refused";
import { refreshTryonStatus, tryonStatus } from "@/lib/tryon-status";
import { useMembership } from "@/lib/use-membership";
import { countAgain } from "@/lib/use-tryon-result";

// Le miroir (lib/tryon-mirror.ts) branché sur l'app : le vrai serveur, le vrai service, l'heure de l'iPhone, et tout ce qui doit
// l'éteindre. Chargé avec le mode « Miroir », jamais avant.
// ÉTEINT QUAND : la croix ; l'écran quitté (autre mode, cabine fermée, compte déconnecté) ; l'app en arrière-plan ou l'iPhone
// verrouillé, tout de suite ; un appel, le centre de contrôle, Siri… au-delà de quelques secondes ; la connexion perdue ou le
// temps écoulé (le moteur s'en charge).
// L'écran de l'iPhone ne s'endort pas tant qu'il est allumé : on se regarde sans y toucher.

/** Un coup d'œil au centre de contrôle n'éteint pas le miroir. */
const INACTIVE_MS = 3_000;
const AWAKE_TAG = "miroir";
/** Déjà dans l'app avec Expo (expo-keep-awake) ; sinon l'écran s'endort comme d'habitude, et le miroir s'éteint avec lui. */
const awake = requireOptionalNativeModule<{ activate: (tag: string) => Promise<unknown>; deactivate: (tag: string) => Promise<unknown> }>("ExpoKeepAwake");

/** L'heure du démarrage de l'app, qui ne recule jamais (l'horloge de l'iPhone peut être remise à l'heure en route). */
const now = () => (typeof performance === "undefined" ? Date.now() : performance.now());

/** « Image modifiée par IA » et le nom de l'app : la bande gravée au bas d'une photo, comme celle du serveur. */
const mention = () => `${tryonLiveText.mirror.modified} · ${APP_NAME_DISPLAY}`;

let hear: ((news: MirrorNews) => void) | null = null;
let one: { userId: string | null; mirror: Mirror } | null = null;

/** LE miroir du membre : un seul, qui survit à l'écran le temps de dire sa fin au serveur. */
function mirrorOf(userId: string | null): Mirror {
  if (one?.userId === userId) return one.mirror;
  one?.mirror.cut("away");
  const mirror = createMirror({
    provider: decartMirror,
    api: { start: startLive, beat: beatLive, end: endLive, change: changeLivePiece },
    shoot: takeMirrorPicture ? (feed) => takeMirrorPicture!(feed, mention()) : null,
    memo: mirrorMemo(AsyncStorage, userId),
    clock: {
      now,
      after: (run, ms) => {
        const timer = setTimeout(run, ms);
        return () => clearTimeout(timer);
      },
    },
    tell: (news) => {
      // Le temps du mois est tenu à jour même quand l'écran est parti entre-temps.
      if (news.kind === "counted") {
        if (news.remaining !== null) applyRemaining("miroir", news.remaining);
        countAgain();
      }
      hear?.(news);
    },
  });
  one = { userId, mirror };
  return mirror;
}

/** `onRefused` : le serveur ne peut pas poser cette pièce. */
export function useTryonMirror(userId: string | null, onRefused: (itemId: string) => void): { mirror: Mirror; state: MirrorState } {
  const mirror = mirrorOf(userId);
  const state = useSyncExternalStore(mirror.subscribe, mirror.state, mirror.state);
  const { showToast } = useToast();
  const member = useMembership();
  const { phase, trouble, itemId } = state;
  const lit = phase === "connecting" || phase === "live";

  // Lus au moment où le moteur parle, pas à celui où il a été créé.
  const latest = useRef<(news: MirrorNews) => void>(() => {});
  useLayoutEffect(() => {
    latest.current = (news) => {
      if (news.kind === "left") {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
        announce(tryonLiveText.mirror.live.soon(news.seconds));
      } else if (news.kind === "refused") {
        const view = liveFailureView("miroir", news.failure, tryonStatus(), member, getActiveLocale());
        showToast(view.message);
        if (view.action === "piece") onRefused(news.itemId);
        if (liveNeedsStatus(news.failure)) refreshTryonStatus().catch(() => {});
      }
    };
  });

  useEffect(() => {
    const listener = (news: MirrorNews) => latest.current(news);
    hear = listener;
    void mirror.recover();
    return () => {
      if (hear === listener) hear = null;
      mirror.cut("away");
      mirror.forget();
      decartMirror.leave();
    };
  }, [mirror]);

  useEffect(() => {
    let sleeping: ReturnType<typeof setTimeout> | null = null;
    const wake = () => {
      if (sleeping) clearTimeout(sleeping);
      sleeping = null;
    };
    const changes = AppState.addEventListener("change", (next) => {
      wake();
      if (next === "active") void mirror.recover();
      else if (next === "background") mirror.cut("away");
      // La question de l'iPhone sur l'appareil photo rend elle aussi l'app inactive, le temps d'y répondre.
      else if (mirror.state().phase !== "opening") sleeping = setTimeout(() => mirror.cut("away"), INACTIVE_MS);
    });
    return () => {
      wake();
      changes.remove();
    };
  }, [mirror]);

  useEffect(() => {
    if (!lit || !awake) return;
    awake.activate(AWAKE_TAG).catch(() => {});
    return () => void awake.deactivate(AWAKE_TAG).catch(() => {});
  }, [lit]);

  useEffect(() => {
    if (trouble?.kind === "denied") return showAccessRefused("camera");
    if (trouble?.kind !== "server") return;
    if (liveNeedsStatus(trouble.failure)) refreshTryonStatus().catch(() => {});
    if (itemId && liveFailureView("miroir", trouble.failure, tryonStatus(), member, getActiveLocale()).action === "piece") onRefused(itemId);
  }, [trouble]);

  return { mirror, state };
}
