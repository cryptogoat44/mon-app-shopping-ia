// Site : « Mes vidéos » n'existe que dans l'app iPhone (build 7, lot
// « garder »). Le navigateur ne garde rien et ne télécharge rien : chaque
// fonction répond « rien », et le site garde l'écran du build 6.
// Version app iPhone : media-library.ts.
import type { LocalMedia, RemoteMedia } from "./spot-media";
import type { ImportMediaOptions, ImportMediaResult, KeptMedia, MomentInput } from "./media-library-rules";

export type { ImportMediaOptions, ImportMediaResult, KeptMedia, MomentInput } from "./media-library-rules";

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
