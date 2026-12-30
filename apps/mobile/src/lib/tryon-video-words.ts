// Une vidéo d'essayage qui n'a pas abouti : les mots de l'écran. Ceux des refus du serveur sont communs avec le miroir
// (lib/tryon-live-flow.ts) ; ici, ce qui est propre à un clip envoyé : la réponse perdue en route, l'iPhone plein, et si la
// vidéo a été comptée. Un échec ne compte jamais, et le dit ; une réponse perdue, elle, a pu l'être : jamais promis l'inverse.
// Logique pure, testée (tests/tryon-video-words.test.ts). Imports relatifs : fichier lu par vitest.
import type { MembershipStatus, TryonStatus } from "@monapp/shared-types";
import { tryonLiveText } from "../i18n/tryon-live";
import type { Locale } from "./preferences";
import { liveFailureView, type LiveFailureView } from "./tryon-live-flow";
import type { VideoFailure } from "./tryon-video-jobs";

export interface VideoFailedView extends LiveFailureView {
  /** « Cette vidéo n'a pas été comptée. », quand c'est certain et que le message ne le dit pas déjà. */
  note: string | null;
}

/** Leur phrase le dit, ou le compte n'est pas la question. */
const NO_NOTE: ReadonlySet<string> = new Set(["tryon_video_failed", "tryon_provider_unavailable", "tryon_not_found"]);

/** L'échec ne vient pas du clip : le même peut repartir, sans se filmer à nouveau. */
const SAME_CLIP: ReadonlySet<string> = new Set(["tryon_video_failed", "tryon_not_found"]);

export function failedView(why: VideoFailure, status: TryonStatus, member: MembershipStatus | null, locale: Locale): VideoFailedView {
  const { failed } = tryonLiveText.video;
  if (why.kind === "storage") return { title: failed.storageTitle, message: failed.storage, note: null, action: "retry" };
  const { failure, lost } = why;
  const view = liveFailureView("video", failure, status, member, locale);
  if (lost && failure.kind === "offline") return { ...view, message: failed.cut, note: null };
  const certain = failure.kind === "server" && !lost && !NO_NOTE.has(failure.code) && ["retry", "restart", "piece"].includes(view.action);
  return { ...view, action: failure.kind === "server" && SAME_CLIP.has(failure.code) ? "retry" : view.action, note: certain ? failed.notCounted : null };
}
