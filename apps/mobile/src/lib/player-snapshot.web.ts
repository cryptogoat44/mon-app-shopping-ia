// Site : jamais de lecteur intégré, donc jamais d'instantané. Version app
// iPhone : player-snapshot.ts.
import type { NativeCaptureMethod, PlayerSnapshot } from "./player-snapshot";
import type { CaptureKind, CaptureRect } from "./player-capture-rules";
import type { PlayerPlatform } from "./player-link";

export type { NativeCaptureMethod, PlayerSnapshot };

export const snapshotAvailable = false;

/** Build 9, lot 2 : jamais de prise d'image sur le site. */
export const captureAvailable = false;

export async function snapshotPlayer(_viewTag: number, _platform: PlayerPlatform): Promise<PlayerSnapshot> {
  throw new Error("player snapshot unsupported on the web");
}

export async function capturePlayer(_input: {
  viewTag: number;
  rect: CaptureRect | null;
  method: NativeCaptureMethod;
  replaces: string | null;
  platform: PlayerPlatform;
  kind: CaptureKind;
}): Promise<PlayerSnapshot> {
  throw new Error("player capture unsupported on the web");
}
