// Site : jamais de lecteur intégré, donc jamais d'instantané. Version app
// iPhone : player-snapshot.ts.
import type { NativeCaptureMethod, PlayerSnapshot, RawCaptureMethod } from "./player-snapshot";
import type { CaptureKind, CaptureRect } from "./player-capture-rules";
import type { PlayerPlatform } from "./player-link";

export type { NativeCaptureMethod, PlayerSnapshot, RawCaptureMethod };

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

/** Prototype du build 10 : jamais de prise d'image sur le site. */
export async function capturePlayerRaw(_viewTag: number, _method: RawCaptureMethod, _rect?: { x: number; y: number; width: number; height: number }): Promise<string> {
  throw new Error("player capture unsupported on the web");
}

/** Build 10 : jamais de vue figée sur le site. */
export function playerHoldAvailable(): boolean {
  return false;
}

export async function holdPlayerFrame(_viewTag: number): Promise<boolean> {
  return false;
}

export async function releasePlayerFrame(_viewTag: number, _fadeMs = 0): Promise<boolean> {
  return false;
}

/** Build 10 : jamais de pause « en un seul geste » sur le site. */
export function playerFreezeAvailable(): boolean {
  return false;
}

export class FreezeError extends Error {
  readonly held: boolean;
  constructor(message: string, held: boolean) {
    super(message);
    this.name = "FreezeError";
    this.held = held;
  }
}

export async function freezePlayer(_input: { viewTag: number; rect: unknown; full: boolean; replaces: string | null; platform: unknown }): Promise<PlayerSnapshot & { held: boolean }> {
  throw new Error("player freeze unsupported on the web");
}
