// Build 9, lot « TikTok officiel » : l'image posée sur le lecteur officiel en pause, prise SUR LE TÉLÉPHONE, derrière
// une interface remplaçable. La première réalisation enveloppe l'instantané d'aujourd'hui (lib/player-snapshot.ts :
// module natif local, pause des médias de la vue web puis photo de la vue ; contrôles noir, blanc et flou inchangés).
// Le lot 2 ajoutera le redessin derrière la même interface (méthode « redraw »), après le prototype sur l'iPhone.
// Aucune requête réseau, aucun fichier de la plateforme : la photo de ce que la vue web affiche.
//
// Une seule image posée non cherchée existe à la fois : chaque nouvelle image posée efface la précédente ; la reprise
// de la lecture, la sortie de l'écran et « Fermer » l'effacent aussi. L'image réellement cherchée passe au brouillon
// de la recherche (beginFromPhoto, discardImageAfterSearch), qui l'efface à « Fermer » (KEEP_SEARCHED_IMAGE_UNTIL_CLOSE,
// lib/spot-flags.ts) ; le dossier des instantanés est vidé à chaque lancement (lib/player-snapshot-files.ts).
// Aucune prise tant que l'app n'est pas au premier plan (AppState « active ») et l'écran visible : sinon la vue web
// serait photographiée par le repeint logiciel, l'image serait noire ou fausse.
// Logique pure, testée (types seulement en import : la vraie prise est donnée par l'appelant).
import type { PlayerPlatform } from "./player-link";

export type PlayerCaptureMethod = "snapshot" | "redraw" | "canvas";
export type PlayerCaptureFailure = "blank" | "blurry" | "failed" | "unavailable";
export type PlayerCaptureResult = { ok: true; uri: string; width: number; height: number } | { ok: false; reason: PlayerCaptureFailure };

export interface PlayerCapture {
  readonly method: PlayerCaptureMethod;
  capture(input: { viewTag: number; platform: PlayerPlatform }): Promise<PlayerCaptureResult>;
}

/** Ce que l'instantané d'aujourd'hui donne (lib/player-snapshot.ts) : sa présence dans l'app, et la prise elle-même,
 * qui lève « blank_frame » (noire, blanche, illisible) ou « blurry_frame » (floue, TikTok seulement). */
export interface SnapshotPort {
  available: boolean;
  snapshot(viewTag: number, platform: PlayerPlatform): Promise<{ uri: string; width: number; height: number }>;
}

/** L'erreur de l'instantané → la raison de l'échec. */
export function snapshotFailure(error: unknown): PlayerCaptureFailure {
  const message = error instanceof Error ? error.message : "";
  if (message === "blank_frame") return "blank";
  if (message === "blurry_frame") return "blurry";
  return "failed";
}

/** La première réalisation : l'instantané d'aujourd'hui, ses contrôles tels quels. */
export function createSnapshotCapture(port: SnapshotPort): PlayerCapture {
  return {
    method: "snapshot",
    async capture({ viewTag, platform }) {
      if (!port.available) return { ok: false, reason: "unavailable" };
      try {
        const shot = await port.snapshot(viewTag, platform);
        return { ok: true, uri: shot.uri, width: shot.width, height: shot.height };
      } catch (error) {
        return { ok: false, reason: snapshotFailure(error) };
      }
    },
  };
}

/** Une prise est-elle permise ? L'app au premier plan et l'écran visible, seulement. */
export function captureAllowed(input: { appState: string; focused: boolean }): boolean {
  return input.appState === "active" && input.focused;
}

/** Cet arrêt confirmé (`still`, lib/tiktok-official.ts) attend-il son image posée ? Pas s'il l'a déjà (`posedStill`),
 * ni si l'image a été jetée pendant ce même arrêt (`droppedStill` : saut, fin d'un glissé, lecture, autre photo) :
 * l'image peinte n'est pas encore la bonne, on attend l'arrêt suivant (le saut en file, la pause, la photo montrée). */
export function stillWantsImage(input: { still: number; posedStill: number | null; droppedStill: number | null }): boolean {
  return input.still !== input.posedStill && input.still !== input.droppedStill;
}

/** Le gardien de l'image posée : au plus UNE image posée non cherchée. `discard` efface un fichier du téléphone. */
export function createPosedImageKeeper(discard: (uri: string) => void) {
  let posed: string | null = null;
  const searched = new Set<string>();
  const drop = (uri: string | null) => {
    if (uri && !searched.has(uri)) discard(uri);
  };
  return {
    /** Une nouvelle image posée : la précédente (non cherchée) est effacée. */
    pose(uri: string) {
      if (posed !== uri) drop(posed);
      posed = uri;
    },
    /** L'image posée en ce moment (null : aucune). */
    current(): string | null {
      return posed;
    },
    /** Cette image part à la recherche : elle appartient désormais au brouillon (effacée par lui à « Fermer »), le
     * gardien ne l'efface plus jamais. */
    searched(uri: string) {
      searched.add(uri);
    },
    /** La lecture reprend, l'écran part, « Fermer » : l'image posée non cherchée est effacée. */
    clear() {
      drop(posed);
      posed = null;
    },
  };
}

export type PosedImageKeeper = ReturnType<typeof createPosedImageKeeper>;
