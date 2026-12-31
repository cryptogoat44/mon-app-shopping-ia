// Voie B (build 7) : Spotto montrait lui-même la vidéo ou les photos d'une publication TikTok ou Instagram, téléchargées
// sur le téléphone. Ce lecteur est retiré depuis le build 9 (le lecteur officiel a pris sa place) : il ne reste ici que
// ce que l'écran d'aujourd'hui et « Mes vidéos et photos » lisent encore.

/** Un élément une fois sur le téléphone : un fichier local, complet. */
export type LocalMediaItem =
  | { kind: "photo"; uri: string; width: number | null; height: number | null; bytes: number }
  | { kind: "video"; uri: string; width: number | null; height: number | null; durationSeconds: number | null; bytes: number };

/** Une publication a au plus tant d'éléments (Instagram : 20). */
export const MEDIA_MAX_ITEMS = 20;
