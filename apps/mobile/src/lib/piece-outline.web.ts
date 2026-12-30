import { contourSteps } from "@/lib/piece-contour";
import { aroundLight, pieceLayers, softLayers, type Layer } from "@/lib/piece-light-layers";
import { duration } from "@/theme/motion";
import type { OutlineRequest, PieceOutline } from "@/lib/piece-outline-types";

// Site : le même calcul que sur l'iPhone (lib/piece-outline.ts), dans la page, à partir de l'image déjà affichée. Rien
// n'est envoyé. Image illisible (adresse d'un autre site, format inconnu) : null, la pastille est posée sans lumière.

/** Plus grand côté de l'image lue : au-delà, plus lent sans rien gagner (même valeur que l'iPhone). */
const READ_SIDE = 480;

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function openImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image.naturalWidth > 0 && image.naturalHeight > 0 ? image : null);
    image.onerror = () => resolve(null);
    image.src = url;
  });
}

function toDataUrl({ data, width, height }: Layer): string {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d")?.putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0);
  return canvas.toDataURL("image/png");
}

export async function pieceOutline({ uri, trace, pointsWide, wanted = () => true }: OutlineRequest): Promise<PieceOutline | null> {
  try {
    // Le calcul occupe la page un instant : il attend que la photo ait fini de rétrécir (sur l'iPhone, il se fait à part).
    await pause(duration.standard);
    const image = wanted() ? await openImage(uri) : null;
    if (!image) return null;
    const scale = Math.min(1, READ_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
    const width = Math.max(1, Math.round(image.naturalWidth * scale));
    const height = Math.max(1, Math.round(image.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return null;
    context.imageSmoothingQuality = "high";
    context.drawImage(image, 0, 0, width, height);
    const { data } = context.getImageData(0, 0, width, height);
    // Entre deux recherches, la page respire : la lumière du doigt continue de s'éteindre.
    const steps = contourSteps({ data, width, height, loop: trace });
    let step = steps.next();
    while (!step.done) {
      await pause(0);
      if (!wanted()) return null;
      step = steps.next();
    }
    const contour = step.value;
    await pause(0);
    if (!contour || !wanted()) return null;
    const { mask, center, window } = contour;
    const day = aroundLight(data, mask, width, height, pointsWide);
    const layers = contour.level === "soft" ? softLayers(mask, width, height, center, pointsWide, day) : pieceLayers(mask, width, height, center, pointsWide, day, window);
    return { level: contour.level, center, day, layers: { wide: toDataUrl(layers.wide), near: toDataUrl(layers.near), edge: layers.edge && toDataUrl(layers.edge), flash: toDataUrl(layers.flash) } };
  } catch {
    return null;
  }
}
