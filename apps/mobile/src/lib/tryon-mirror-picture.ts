import { requireOptionalNativeModule } from "expo";
import type { MirrorShot } from "./tryon-mirror";

// Une photo du miroir : notre module natif prend l'image à la source du direct et y grave la mention (modules/mirror-picture).
// Rien n'est écrit sur l'iPhone, l'image ne vit qu'en mémoire. Un ancien build sans ce module : `null`, le miroir marche sans
// déclencheur. Lu avec le miroir seulement (lib/use-tryon-mirror.ts).

interface NativePicture {
  take: (feed: string, mention: string) => Promise<MirrorShot | null>;
}
const native = requireOptionalNativeModule<NativePicture>("MirrorPicture");

/** Prend une photo de ce que montre `feed`, avec `mention` gravée en bas. Absente : l'app installée ne sait pas. */
export const takeMirrorPicture: ((feed: string, mention: string) => Promise<MirrorShot | null>) | null = native ? (feed, mention) => native.take(feed, mention).catch(() => null) : null;
