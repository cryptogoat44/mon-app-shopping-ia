// « Spotter ce moment » (retours du build 3 ; lot 4b) : quelle image part vers « Entourez la pièce » ? Logique pure,
// testée. Imports relatifs : fichier testé par vitest.
// Build 9 (lot « branchement ») : l'image du moment demandée à notre serveur est RETIRÉE (notre service téléchargeait
// la vidéo : règle Apple 5.2.3). Reste l'instantané de l'écran, s'il a passé le contrôle (ni noir, ni blanc, ni flou :
// player-snapshot.ts) ; sinon aucune image : instantané flou (lot 4b), on reste sur le lecteur (« Image floue à ce
// moment… ») ; noir, blanc ou impossible, l'écran de secours (snapshot_failed). L'instant est celui du doigt
// (timeAtTap). C'est l'écran du build 6 (site exclu, Android exclu : il ne sert plus que si l'iPhone ouvre un lien non
// reconnu) ; le lecteur officiel du build 9 a sa propre prise (lib/player-capture.ts).

/** Instantané contrôlé (player-snapshot.ts). */
export interface SnapshotFrame {
  uri: string;
  width: number;
  height: number;
}

export type SnapshotError = "blank_frame" | "blurry_frame" | "other";

export type SpotImageChoice =
  | { source: "snapshot"; uri: string; width: number; height: number }
  | { source: "none"; reason: "snapshot_failed" | "snapshot_blurry" };

/** L'instantané net ; sinon le secours (flou : on reste sur le lecteur). */
export function chooseSpotImage(input: { snapshot: SnapshotFrame | null; snapshotError: SnapshotError | null }): SpotImageChoice {
  if (input.snapshot) return { source: "snapshot", uri: input.snapshot.uri, width: input.snapshot.width, height: input.snapshot.height };
  return { source: "none", reason: input.snapshotError === "blurry_frame" ? "snapshot_blurry" : "snapshot_failed" };
}

/** Au-delà de ce délai depuis le dernier temps reçu, on ne prolonge plus (le lecteur ne parle plus). */
export const TAP_EXTEND_MAX_MS = 1_500;

/** L'instant du doigt (lot 4b, lu AVANT toute attente) : en pause, la dernière position (que les sauts et
 * les pas écrivent) ; en lecture, le dernier temps reçu prolongé du temps écoulé depuis, s'il a moins de
 * 1,5 s, borné à la durée ; sinon le dernier temps tel quel ; aucun temps : null. */
export function timeAtTap(input: { lastTime: number | null; lastTimeAt: number | null; now: number; state: string | null; duration: number | null }): number | null {
  const { lastTime, lastTimeAt, now, state, duration } = input;
  if (lastTime === null || !Number.isFinite(lastTime) || lastTime < 0) return null;
  if (state !== "playing" || lastTimeAt === null) return lastTime;
  const elapsed = now - lastTimeAt;
  if (!(elapsed >= 0 && elapsed < TAP_EXTEND_MAX_MS)) return lastTime;
  const extended = Math.round((lastTime + elapsed / 1000) * 1000) / 1000;
  return duration !== null && Number.isFinite(duration) && duration > 0 ? Math.min(duration, extended) : extended;
}

/** Code d'erreur de l'instantané (message de l'erreur levée par snapshotPlayer). */
export function snapshotErrorCode(error: unknown): SnapshotError {
  const message = error instanceof Error ? error.message : "";
  return message === "blank_frame" || message === "blurry_frame" ? message : "other";
}

/** Pourquoi l'image du serveur n'était pas venue (statistique player_frame_failed, builds 3 à 8) : gardé dans le
 * catalogue des statistiques pour les apps déjà installées, qui l'envoient encore ; le build 9 ne l'envoie plus. */
export const FRAME_FAILURES = [
  "video_unavailable",
  "video_private",
  "video_too_long",
  "video_busy",
  "video_timeout",
  "invalid_link",
  "invalid_moment",
  "rate_limited",
  "server",
  "timeout",
  "network",
  "disabled",
  "invalid",
] as const;
export type FrameFailure = (typeof FRAME_FAILURES)[number];
