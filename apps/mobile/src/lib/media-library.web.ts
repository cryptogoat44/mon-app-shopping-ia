// Site : « Mes vidéos » n'existe que dans l'app iPhone (build 7, lot
// « garder » ; build 9, lot « traces »). Le navigateur ne garde rien et ne
// télécharge rien : chaque fonction répond « rien », et le site garde l'écran
// du build 6. Version app iPhone : media-library.ts.
import type { VideoPlatform } from "@monapp/shared-types";
import type { LocalMedia, RemoteMedia } from "./spot-media";
import type { ImportMediaOptions, ImportMediaResult, KeptMedia, LibraryKind, MomentInput, MomentTrace, TraceInput } from "./media-library-rules";

export type { ImportMediaOptions, ImportMediaResult, KeptMedia, MomentInput, MomentTrace, TraceInput } from "./media-library-rules";

export function subscribeLibrary(_listener: () => void): () => void {
  return () => {};
}

export async function findKept(_userId: string, _url: string): Promise<LocalMedia | null> {
  return null;
}

export async function mediaForSearch(_userId: string, _searchId: string): Promise<{ media: LocalMedia; seconds: number | null; itemIndex: number } | null> {
  return null;
}

export async function listKept(_userId: string | null | undefined): Promise<KeptMedia[]> {
  return [];
}

export async function importMedia(_userId: string, _remote: RemoteMedia, _opts: ImportMediaOptions = {}): Promise<ImportMediaResult> {
  return { ok: false, reason: "no_media" };
}

export async function recordMoment(_userId: string, _entryId: string | null, _moment: MomentInput): Promise<void> {}

export async function remove(_userId: string, _entryId: string): Promise<void> {}

export async function removeAll(_userId: string, _how: "all" | "history" = "all"): Promise<void> {}

export async function forgetSearch(_userId: string, _searchId: string): Promise<void> {}

export async function keepOnlyOwner(_userId: string | null): Promise<void> {}

export async function sweep(_userId: string): Promise<void> {}

export async function recordTrace(_userId: string, _input: TraceInput): Promise<void> {}

export async function traceForSearch(_userId: string, _searchId: string, _options: { opened?: boolean } = {}): Promise<MomentTrace | null> {
  return null;
}

export async function anotherPieceFor(_userId: string, _searchId: string): Promise<{ url: string; platform: VideoPlatform; kind: LibraryKind } | null> {
  return null;
}

export const SAVED_MOMENT_MAX_AGE_MS = 10 * 60 * 1000;

export interface SavedMomentImage {
  uri: string;
  seconds?: number | null;
  itemIndex?: number;
  width?: number | null;
  height?: number | null;
}

export function saveMomentImage(_uri: string, _moment: Omit<SavedMomentImage, "uri"> & { searchId: string }): void {}

export function takeSavedMomentImage(_searchId: string, _now: number = Date.now()): SavedMomentImage | null {
  return null;
}
