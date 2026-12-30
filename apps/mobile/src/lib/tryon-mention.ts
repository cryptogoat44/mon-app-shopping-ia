import { requireOptionalNativeModule } from "expo";

// La mention gravée dans la vidéo produite, quand elle sort de l'app (« Enregistrer », « Avis ») : la même bande que sous une
// photo du miroir, faite par le même module natif (modules/mirror-picture, VideoMention.swift). À l'écran, la mention est posée
// par-dessus (components/tryon-video-frame.tsx) ; dans Photos ou chez un ami, rien d'autre ne la dirait.

interface NativeMention {
  label?: (source: string, target: string, mention: string) => Promise<boolean>;
}
const native = requireOptionalNativeModule<NativeMention>("MirrorPicture");

/** Copie `source` vers `target`, `mention` gravée en bas. Faux : pas faite, et rien ne doit sortir sans elle. */
export async function labelVideo(source: string, target: string, mention: string): Promise<boolean> {
  try {
    return (await native?.label?.(source, target, mention)) === true;
  } catch {
    return false;
  }
}
