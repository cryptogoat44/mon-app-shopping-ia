// Recherches associées à une vidéo TikTok ou Instagram (mission « liens
// vidéo »), vu de l'app :
// - le lien reçu reste « en attente » 10 minutes (lib/pending-video-link.ts,
//   stockage AsyncStorage) ;
// - une recherche d'image lancée hors du lecteur pendant ce temps lui est
//   associée (source « share », « visual_intelligence », « app » ou « web ») ;
// - après une recherche terminée avec des résultats, le spot est noté
//   (POST /api/video-links/spots ; mémoire absente côté serveur : ignoré) et
//   le lien en attente est oublié ;
// - l'image à ne pas garder (instantané du lecteur, capture de la recherche
//   d'image d'iOS) est effacée dès que la recherche est partie, ou quand le
//   parcours est abandonné (règle n° 4 : jamais gardée sur l'appareil).
import type { ProductSearch, VideoSpotSource } from "@monapp/shared-types";
import { track } from "./analytics";
import { recordVideoSpot } from "./api";
import type { PhotoJourneyEntry } from "./journey-entries";
import type { PendingVideoLink } from "./pending-video-link";
import { pendingVideoLinks } from "./pending-video-link-store";
import { beginFromPhoto } from "./spot-flow";
import { discardSearchedImage, getDraft, setDraftImageDiscarder, updateDraft, type DraftVideoContext, type SpotDraft } from "./spot-draft";
import { onSearchShown } from "./spot-identify";
import { discardLocalFile } from "./video-frames";

export { pendingVideoLinks };

/** D'où vient une image cherchée hors du lecteur. */
export type PhotoOrigin = Extract<VideoSpotSource, "share" | "visual_intelligence" | "app" | "web">;

export function contextFromPending(pending: PendingVideoLink, source: VideoSpotSource): DraftVideoContext {
  return { url: pending.url, platform: pending.platform, creatorHandle: pending.creatorHandle, source, momentSeconds: null };
}

/** Image prête (photo choisie, image partagée, capture de la recherche
 * d'image d'iOS, image déposée sur le site) : le brouillon, associé au lien
 * en attente s'il y en a un. `entry` (mesure du parcours) : d'où vient
 * l'image, pour « journey_started » — chaque écran qui en ouvre une le dit
 * (sans lien à cette entrée : « none », même associée à un lien en attente). */
export async function beginPhotoSearch(
  picked: { uri: string; width: number; height: number },
  origin: PhotoOrigin,
  options: { discardImageAfterSearch?: boolean; entry?: PhotoJourneyEntry } = {}
): Promise<SpotDraft> {
  const pending = await pendingVideoLinks.read();
  const draft = beginFromPhoto(picked.uri, { width: picked.width, height: picked.height }, {
    video: pending ? contextFromPending(pending, origin) : null,
    discardImageAfterSearch: options.discardImageAfterSearch ?? false,
  });
  if (options.entry) track("journey_started", { entry: options.entry, link_platform: "none" });
  // Build 11 (décision du fondateur du 15 décembre 2026) : une photo de la photothèque (un fichier sur le site) : « Entourez
  // la pièce » pourra rouvrir le sélecteur (« Choisir une autre photo »).
  if (options.entry === "photo_library" || options.entry === "photo_file") return updateDraft({ fromLibrary: true }) ?? draft;
  return draft;
}

/** « Retrouver cette pièce » : la photo d'une pièce gardée. Jamais associée au lien de vidéo en attente (elle n'en vient
 * pas), et jamais « Choisir une autre photo » (elle ne vient pas de la photothèque). */
export function beginKeptPieceSearch(picked: { uri: string; width: number; height: number }): SpotDraft {
  const draft = beginFromPhoto(picked.uri, { width: picked.width, height: picked.height });
  track("journey_started", { entry: "photo_kept", link_platform: "none" });
  return draft;
}

/** La croix de « Associée à la vidéo… » : la recherche n'est plus associée, et le lien est oublié. */
export async function detachVideoFromDraft(): Promise<void> {
  updateDraft({ video: null });
  await pendingVideoLinks.clear();
}

/** Recherche terminée avec des résultats : la mémoire collective peut en garder la trace. */
export function spotWorthRecording(search: ProductSearch): boolean {
  return search.status === "completed" && search.matches.length > 0;
}

function onShown(draft: SpotDraft, search: ProductSearch): void {
  // L'image est partie avec la recherche : elle n'a plus rien à faire sur l'appareil.
  discardSearchedImage(draft);
  const video = draft.video;
  if (!video || !spotWorthRecording(search)) return;
  void recordVideoSpot({ url: video.url, searchId: search.id, source: video.source, momentSeconds: video.momentSeconds })
    // 404 « video_memory_unavailable » (migration absente), réseau… : rien à dire à la personne.
    .catch(() => undefined);
  void pendingVideoLinks.clear();
}

// Branché une fois, dès que ce fichier est chargé (Spotter, écran vidéo,
// « Entourez la pièce » : toujours avant la première recherche).
setDraftImageDiscarder(discardLocalFile);
onSearchShown(onShown);

/** La vidéo associée au brouillon en cours (« Entourez la pièce »). */
export function draftVideo(): DraftVideoContext | null {
  return getDraft()?.video ?? null;
}
