import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { ImageSourceError, prepareImageForAnalysis } from "../src/lib/imageProcessing.js";

async function image(width: number, height: number, orientation?: number): Promise<Buffer> {
  const base = sharp({ create: { width, height, channels: 3, background: "#806040" } }).jpeg();
  return orientation ? base.withMetadata({ orientation }).toBuffer() : base.toBuffer();
}

describe("préparation de l'image analysée (recadrage côté serveur)", () => {
  it("découpe exactement la zone choisie, en proportions de l'image", async () => {
    const out = await prepareImageForAnalysis(await image(1000, 800), { x: 0.1, y: 0.25, width: 0.5, height: 0.5 });
    expect(await sharp(out).metadata()).toMatchObject({ width: 500, height: 400, format: "jpeg" });
  });

  it("redresse d'abord une photo d'iPhone (orientation EXIF) avant de recadrer", async () => {
    // Stockée en 600 × 400 mais marquée « tournée de 90° » : affichée en
    // 400 × 600. La zone « moitié haute » doit donc faire 400 × 300.
    const out = await prepareImageForAnalysis(await image(600, 400, 6), { x: 0, y: 0, width: 1, height: 0.5 });
    expect(await sharp(out).metadata()).toMatchObject({ width: 400, height: 300 });
  });

  it("limite l'image envoyée à 1 600 px sans l'agrandir", async () => {
    const big = await sharp(await prepareImageForAnalysis(await image(4000, 3000), null)).metadata();
    expect(Math.max(big.width!, big.height!)).toBe(1600);
    const small = await sharp(await prepareImageForAnalysis(await image(300, 200), null)).metadata();
    expect([small.width, small.height]).toEqual([300, 200]);
  });

  it("netteté (lot des retours du build 5) : petite zone (< 800 px) → mêmes dimensions qu'avant, jamais agrandie, couleur 4:4:4 ; grande zone → réglage d'avant (4:2:0)", async () => {
    const source = await image(1000, 800);
    const small = await sharp(await prepareImageForAnalysis(source, { x: 0.1, y: 0.25, width: 0.3, height: 0.15 })).metadata();
    expect(small).toMatchObject({ width: 300, height: 120, chromaSubsampling: "4:4:4" });
    const large = await sharp(await prepareImageForAnalysis(source, { x: 0, y: 0, width: 0.9, height: 0.5 })).metadata();
    expect(large).toMatchObject({ width: 900, height: 400, chromaSubsampling: "4:2:0" });
    // Image entière petite : même règle, jamais agrandie.
    const whole = await sharp(await prepareImageForAnalysis(await image(300, 200), null)).metadata();
    expect(whole).toMatchObject({ width: 300, height: 200, chromaSubsampling: "4:4:4" });
  });

  it("refuse un fichier qui n'est pas une image, et une zone de quelques pixels", async () => {
    await expect(prepareImageForAnalysis(Buffer.from("pas une image"), null)).rejects.toBeInstanceOf(ImageSourceError);
    await expect(
      prepareImageForAnalysis(await image(100, 100), { x: 0, y: 0, width: 0.1, height: 0.1 })
    ).rejects.toBeInstanceOf(ImageSourceError);
  });

  // Lot garde-fous : une seule chaîne sharp (mémoire divisée par deux ou plus
  // sur une photo de 48 Mpx), le même résultat visible.
  it("photo d'iPhone tournée (EXIF 6 et 8) : la zone choisie est bien celle vue à l'écran", async () => {
    // 600 × 400 en quatre couleurs (rouge, vert / bleu, jaune), affichée tournée.
    const raw = Buffer.alloc(600 * 400 * 3);
    const colors = [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 0]];
    for (let y = 0; y < 400; y += 1) for (let x = 0; x < 600; x += 1) raw.set(colors[(y < 200 ? 0 : 2) + (x < 300 ? 0 : 1)]!, (y * 600 + x) * 3);
    const dominant = async (out: Buffer) => {
      const { channels } = await sharp(out).stats();
      return channels.slice(0, 3).map((c) => (c.mean > 128 ? 1 : 0)).join("");
    };
    for (const [orientation, topLeft] of [[6, "001"], [8, "010"]] as const) {
      const input = await sharp(raw, { raw: { width: 600, height: 400, channels: 3 } }).jpeg().withMetadata({ orientation }).toBuffer();
      // Le quart en haut à gauche de l'image affichée (400 × 600).
      const out = await prepareImageForAnalysis(input, { x: 0, y: 0, width: 0.5, height: 0.5 });
      expect(await sharp(out).metadata()).toMatchObject({ width: 200, height: 300, format: "jpeg" });
      expect(await dominant(out)).toBe(topLeft);
    }
  });

  it("les 8 orientations EXIF : les pixels de « redresser l'image entière, puis recadrer », sans la tourner en entier", async () => {
    // Dégradés lisses mais asymétriques : un miroir ou un quart de tour de trop se verrait.
    const [w, h] = [301, 199];
    const raw = Buffer.alloc(w * h * 3);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) raw.set([Math.floor((x * 255) / w), Math.floor((y * 255) / h), Math.floor(((x / w) ** 2 + (y / h) ** 3) * 120)], (y * w + x) * 3);
    }
    const crop = { x: 0.13, y: 0.61, width: 0.71, height: 0.3 };
    for (let orientation = 1; orientation <= 8; orientation += 1) {
      const input = await sharp(raw, { raw: { width: w, height: h, channels: 3 } }).jpeg({ quality: 95 }).withMetadata({ orientation }).toBuffer();
      // Référence : l'image entière redressée par sharp, puis la zone découpée.
      const shown = (await sharp(input, { autoOrient: true }).metadata()).autoOrient;
      const left = Math.round(crop.x * shown.width);
      const top = Math.round(crop.y * shown.height);
      const zone = { left, top, width: Math.min(Math.round(crop.width * shown.width), shown.width - left), height: Math.min(Math.round(crop.height * shown.height), shown.height - top) };
      // Zone de moins de 800 px : même encodage que le serveur (lot « netteté » : qualité 93, couleur 4:4:4).
      const referenceJpeg = await sharp(input, { autoOrient: true }).extract(zone).jpeg({ quality: 93, chromaSubsampling: "4:4:4" }).toBuffer();
      const reference = await sharp(referenceJpeg).raw().toBuffer({ resolveWithObject: true });
      const out = await sharp(await prepareImageForAnalysis(input, crop)).raw().toBuffer({ resolveWithObject: true });
      expect([out.info.width, out.info.height]).toEqual([reference.info.width, reference.info.height]);
      let gap = 0;
      for (let i = 0; i < out.data.length; i += 1) gap += Math.abs(out.data[i]! - reference.data[i]!);
      expect(gap / out.data.length).toBeLessThan(0.5);
    }
  });

  it("une photo tronquée est une image illisible (400), jamais une erreur du serveur", async () => {
    const whole = await image(1200, 900);
    await expect(prepareImageForAnalysis(whole.subarray(0, Math.floor(whole.length / 2)), null)).rejects.toBeInstanceOf(ImageSourceError);
    await expect(prepareImageForAnalysis(whole.subarray(0, Math.floor(whole.length / 2)), { x: 0.1, y: 0.1, width: 0.5, height: 0.5 })).rejects.toBeInstanceOf(ImageSourceError);
  });
});
