import { AppState } from "react-native";
import { tryonLiveText } from "@/i18n/tryon-live";
import { clipFile, eraseFile, fileIsThere, keepResultClip } from "@/lib/tryon-clip";
import { downloadVideo, fetchVideoJob, startVideo } from "@/lib/tryon-live-api";
import { createVideoJobs } from "@/lib/tryon-video-jobs";
import { waitingVideos } from "@/lib/tryon-waiting-store";
import { countAgain } from "@/lib/use-tryon-result";

// LA vidéo d'essayage du membre, tant que l'app est ouverte (lib/tryon-video-jobs.ts, les règles) : ses vrais appels, ses vrais
// fichiers, et le message court quand elle finit pendant qu'il est ailleurs. Chargé avec le mode « Vidéo », jamais avant.

/** Un nom de pièce trop long ferait un message de quatre lignes. */
const NAME_MAX = 40;
const short = (name: string) => (name.length > NAME_MAX ? `${name.slice(0, NAME_MAX - 1).trimEnd()}…` : name);

let show: ((message: string) => void) | null = null;

/** Le message court de l'app (lib/toast-context.tsx) : le même tant qu'elle est ouverte, donc gardé quand la cabine se ferme. */
export function tellVideoNews(showToast: (message: string) => void): void {
  show = showToast;
}

export const videoJobs = createVideoJobs({
  send: (itemId, clip, signal) => startVideo({ itemId, clip: clipFile(clip), attestSelf: true, signal }),
  look: fetchVideoJob,
  bring: downloadVideo,
  keepFilm: keepResultClip,
  there: fileIsThere,
  erase: eraseFile,
  waiting: waitingVideos,
  now: Date.now,
  after: (ms, run) => {
    const timer = setTimeout(run, ms);
    return () => clearTimeout(timer);
  },
  counted: countAgain,
  tell: (what, job) => show?.(tryonLiveText.video.news[what](short(job.name))),
});

AppState.addEventListener("change", (state) => {
  if (state === "active") videoJobs.resume();
  else if (state === "background") videoJobs.pause();
});
