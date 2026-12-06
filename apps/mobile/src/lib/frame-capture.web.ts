// Site : le lecteur de Spotto n'existe que dans l'app iPhone (Platform.OS === "ios") ; le site garde l'écran du
// build 6. expo-video ne sait pas y générer d'image (« not supported on Web ») : aucune image n'est prise ici, et
// aucune n'est demandée au serveur à la place. Version iPhone : frame-capture.ts.
import type { VideoPlayer, VideoThumbnail } from "expo-video";

export interface CapturedFrame {
  uri: string;
  width: number;
  height: number;
  actualTime: number;
}

export type FrameCaptureResult = { ok: true; frame: CapturedFrame; retried: boolean } | { ok: false };

export async function captureFrame(
  _player: VideoPlayer,
  _currentTime: number,
  _options: { localUri: string; duration: number | null; frameRate: number | null }
): Promise<FrameCaptureResult> {
  return { ok: false };
}

export function localFileExists(_uri: string): boolean {
  return false;
}

export function documentVideo(_name: string): string | null {
  return null;
}

export async function videoPoster(_localUri: string, _maxEdge: number): Promise<VideoThumbnail | null> {
  return null;
}
