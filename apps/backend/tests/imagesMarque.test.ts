import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { contourLettre } from "../scripts/lib/contour-police.js";
import { ANDROID, BLANC, DEMARRAGE, LOGO, OMBRE, POLICE_DU_LOGO, S, descriptionApple, image, logo, ombre, sSeul } from "../scripts/images-marque.js";

// Lot « identité de marque » (décision du fondateur, 2026-11-17) : l'icône et
// les écrans de démarrage montrent le « S » de Bodoni Moda Medium, lu dans le
// fichier de police du dépôt par scripts/images-marque.ts. Ce fichier vérifie
// la police, la lecture du contour, et que les images enregistrées dans
// apps/mobile/assets sont bien celles que le script produit. Depuis le
// 2026-12-23 : le dessin « L'ombre qui file », en deux versions, « S » noir sur
// ivoire le jour et « S » ivoire sur noir la nuit.
// Pas besoin de la base : il tourne aussi dans « Tests serveur hors base ».
// Aucun module du serveur n'est importé ici : le serveur interdit à sharp de
// lire les SVG (lib/imageSafety.ts), le script en a besoin.

const ASSETS = join(__dirname, "../../mobile/assets");
const PUBLIC = join(__dirname, "../../mobile/public");
const APPLE = join(ASSETS, "marque/Spotto.icon");
const VERSIONS = ["jour", "nuit"] as const;
const BODONI_SHA256 = "ba0aaf95aa18d8c91c67f64085cebce6f6000e2b3e4ab3140400e31e803d6b84";
const police = readFileSync(POLICE_DU_LOGO);

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];

interface Pixels {
  data: Buffer;
  width: number;
  height: number;
  channels: number;
}

async function pixels(source: string | Buffer): Promise<Pixels> {
  const { data, info } = await sharp(source).raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height, channels: info.channels };
}

/** Bornes des pixels pour lesquels `estLettre` dit vrai (bord droit et bas exclus). */
function bornes({ data, width, height, channels }: Pixels, estLettre: (pixel: Buffer) => boolean) {
  let [x0, y0, x1, y1] = [width, height, 0, 0];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const debut = (y * width + x) * channels;
      if (!estLettre(data.subarray(debut, debut + channels))) continue;
      [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x + 1), Math.max(y1, y + 1)];
    }
  }
  return { x0, y0, x1, y1, largeur: x1 - x0, hauteur: y1 - y0, centreX: (x0 + x1) / 2, centreY: (y0 + y1) / 2 };
}

/** Écart moyen entre deux images de même taille, de 0 (identiques) à 255. */
function ecartMoyen(a: Pixels, b: Pixels): number {
  expect([a.width, a.height, a.channels]).toEqual([b.width, b.height, b.channels]);
  let total = 0;
  for (let i = 0; i < a.data.length; i++) total += Math.abs(a.data[i]! - b.data[i]!);
  return total / a.data.length;
}

describe("police du logo : un fichier du dépôt, sous licence libre", () => {
  const dossier = dirname(POLICE_DU_LOGO);

  it("Bodoni Moda Medium et sa licence SIL OFL 1.1 sont dans le dépôt, copie exacte du paquet de l'app", () => {
    expect(existsSync(POLICE_DU_LOGO)).toBe(true);
    expect(createHash("sha256").update(police).digest("hex")).toBe(BODONI_SHA256);
    const licence = readFileSync(join(dossier, "OFL-BodoniModa.txt"), "utf8");
    expect(licence).toContain("SIL OPEN FONT LICENSE Version 1.1");
    expect(licence).toContain("Copyright 2020 The Bodoni Moda Project Authors");
    const notice = readFileSync(join(dossier, "LISEZ-MOI.md"), "utf8");
    expect(notice).toContain(BODONI_SHA256);
    expect(notice).toContain("OFL-BodoniModa.txt");
    expect(notice).toContain("@expo-google-fonts/bodoni-moda");
  });

  it("le fichier est bien Bodoni Moda Medium (nom inscrit dans la police)", () => {
    // Les noms sont écrits en UTF-16 dans le fichier.
    expect(police.includes(Buffer.from("Bodoni Moda Medium", "utf16le").swap16())).toBe(true);
  });
});

describe("contour d'une lettre lu dans le fichier de police", () => {
  const nombres = (trace: string) => [...trace.matchAll(/-?\d+(?:\.\d+)?/g)].map((match) => Number(match[0]));

  it("le « S » : un seul contour fermé, exactement dans les bornes déclarées par la police", () => {
    const s = contourLettre(police, "S");
    expect(s.unitesParCadratin).toBe(2000);
    expect(s.bornes).toEqual({ x0: 108, y0: -29, x1: 1094, y1: 1520 });
    expect(s.trace).toMatch(/^M-?[\d.]+ -?[\d.]+ (?:[LQ]-?[\d.]+(?: -?[\d.]+)+ )+Z$/);
    expect(s.trace.match(/M/g)).toHaveLength(1);
    // Des courbes (un « S » n'a presque pas de droites) et quelques droites (ses empattements).
    expect(s.trace.match(/Q/g)!.length).toBeGreaterThan(30);
    expect(s.trace.match(/L/g)!.length).toBeGreaterThan(5);
    const valeurs = nombres(s.trace);
    const xs = valeurs.filter((_, i) => i % 2 === 0);
    const ys = valeurs.filter((_, i) => i % 2 === 1);
    expect([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]).toEqual([108, -29, 1094, 1520]);
  });

  it("une lettre à deux contours (« O » : l'extérieur et le trou) ; chaque lettre a son dessin", () => {
    const o = contourLettre(police, "O");
    expect(o.trace.match(/M/g)).toHaveLength(2);
    expect(o.trace.match(/Z/g)).toHaveLength(2);
    expect(contourLettre(police, "P").trace).not.toBe(o.trace);
    // Un « H » de Bodoni : rien que des droites.
    expect(contourLettre(police, "H").trace).not.toContain("Q");
  });

  it("le dessin rendu est bien un « S » : plein au centre, en haut à gauche et en bas à droite, vide en haut à droite et en bas à gauche", async () => {
    const { trace, bornes: b } = contourLettre(police, "S");
    const [largeur, hauteur] = [b.x1 - b.x0, b.y1 - b.y0];
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${largeur / 10}" height="${hauteur / 10}" viewBox="${b.x0} ${-b.y1} ${largeur} ${hauteur}"><path transform="scale(1 -1)" d="${trace}"/></svg>`;
    const image = await pixels(await sharp(Buffer.from(svg)).ensureAlpha().png().toBuffer());
    const encre = (x: number, y: number) => image.data[(Math.round(y * image.height) * image.width + Math.round(x * image.width)) * image.channels + 3]! > 128;
    // La diagonale du « S » descend de gauche à droite et passe par le centre
    // (une lettre dessinée à l'envers, ou en miroir, échouerait ici).
    expect(encre(0.5, 0.5)).toBe(true);
    expect(encre(0.15, 0.3)).toBe(true);
    expect(encre(0.9, 0.7)).toBe(true);
    expect(encre(0.8, 0.35)).toBe(false);
    expect(encre(0.2, 0.65)).toBe(false);
    const dessin = bornes(image, (pixel) => pixel[3]! > 128);
    expect(Math.abs(dessin.largeur - image.width)).toBeLessThanOrEqual(2);
    expect(Math.abs(dessin.hauteur - image.height)).toBeLessThanOrEqual(2);
  });

  it("ce qui n'est pas géré est refusé par une erreur claire, jamais dessiné à moitié", () => {
    expect(() => contourLettre(police, "É")).toThrow("composé de plusieurs dessins");
    expect(() => contourLettre(police, " ")).toThrow("n'a pas de dessin");
    expect(() => contourLettre(police, "字")).toThrow("ne contient pas le caractère");
    expect(() => contourLettre(police, "SS")).toThrow("Un seul caractère");
    expect(() => contourLettre(police, "")).toThrow("Un seul caractère");
    expect(() => contourLettre(Buffer.from("ceci n'est pas une police"), "S")).toThrow("fichier TrueType");
    expect(() => contourLettre(Buffer.alloc(0), "S")).toThrow("fichier TrueType");
  });
});

describe("le dessin validé : « L'ombre qui file », de jour et de nuit (2026-12-23)", () => {
  /** Clarté d'une couleur, de 0 (noir) à 255 (blanc). */
  const clarte = (hex: string) => rgb(hex).reduce((somme, canal) => somme + canal, 0) / 3;

  it("le jour : « S » noir sur ivoire ; la nuit : « S » ivoire sur noir ; jamais de vert ni d'or", () => {
    expect(LOGO).toEqual({
      jour: { fond: "#EFE4CB", s: "#0F0F0E", ombre: "#7A6B4C", force: 0.72 },
      nuit: { fond: "#0F0F0E", s: "#EFE2C6", ombre: "#A89A7C", force: 0.8 },
    });
    expect(LOGO.jour.s).toBe(LOGO.nuit.fond);
    expect(S).toEqual({ cx: 462, cy: 506, hauteur: 640 });
    expect(OMBRE).toEqual({ copies: 44, versDroite: 128, versBas: 34, flouProche: 2, flouLointain: 22 });
  });

  it("le « S » reste net et bien visible : même au plus fort, l'ombre s'en détache nettement", () => {
    for (const nom of VERSIONS) {
      const { fond, s, ombre: teinte, force } = LOGO[nom];
      const auBord = clarte(fond) + (clarte(teinte) - clarte(fond)) * force;
      expect(Math.abs(auBord - clarte(s)), nom).toBeGreaterThan(90);
      expect(Math.abs(clarte(fond) - clarte(s)), nom).toBeGreaterThan(200);
      // Le « S » seul : aucun flou, une seule forme.
      expect(sSeul(LOGO[nom]), nom).not.toMatch(/<(filter|text|image|feGaussianBlur)\b/);
      expect(sSeul(LOGO[nom]).match(/<path/g), nom).toHaveLength(1);
      expect(sSeul(LOGO[nom]), nom).toContain(contourLettre(police, "S").trace);
    }
  });

  it("l'ombre ne salit jamais le fond : chaque copie ne peut qu'assombrir l'ivoire, ou éclaircir le noir", () => {
    expect(logo(LOGO.jour).match(/mix-blend-mode:darken/g)).toHaveLength(OMBRE.copies);
    expect(logo(LOGO.nuit).match(/mix-blend-mode:lighten/g)).toHaveLength(OMBRE.copies);
    expect(logo(LOGO.jour)).not.toContain("lighten");
    expect(logo(LOGO.nuit)).not.toContain("darken");
  });
});

describe("icône de l'iPhone (Icon Composer) : ivoire en mode clair, noire en mode sombre", () => {
  const description = JSON.parse(readFileSync(join(APPLE, "icon.json"), "utf8"));

  it("le fichier est exactement celui du script : une valeur de jour, puis la nuit en mode sombre et pour les icônes teintées", () => {
    expect(description).toEqual(descriptionApple());
    expect(description["fill-specializations"]).toEqual([
      { value: { solid: "srgb:0.93725,0.89412,0.79608,1.00000" } },
      { appearance: "dark", value: { solid: "srgb:0.05882,0.05882,0.05490,1.00000" } },
      { appearance: "tinted", value: { solid: "srgb:0.05882,0.05882,0.05490,1.00000" } },
    ]);
    expect(description.groups).toEqual([
      {
        layers: [
          { glass: false, "image-name-specializations": [{ value: "S-jour.svg" }, { appearance: "dark", value: "S-nuit.svg" }, { appearance: "tinted", value: "S-nuit.svg" }], name: "S" },
          { glass: false, "image-name-specializations": [{ value: "Fond-jour.png" }, { appearance: "dark", value: "Fond-nuit.png" }, { appearance: "tinted", value: "Fond-nuit.png" }], name: "Fond" },
        ],
        shadow: { kind: "none", opacity: 0 },
        specular: false,
        translucency: { enabled: false, value: 0 },
      },
    ]);
    expect(Object.keys(description).sort()).toEqual(["fill-specializations", "groups", "supported-platforms"]);
  });

  it("jamais une clé simple à côté des versions jour et nuit : Xcode ne lirait qu'elle, et l'icône resterait claire la nuit", () => {
    /** Les clés écrites deux fois (« fill » et « fill-specializations »), à tous les étages du fichier. */
    const doublons = (valeur: unknown): string[] => {
      if (typeof valeur !== "object" || valeur === null) return [];
      const cles = Object.keys(valeur);
      return [...cles.filter((cle) => cles.includes(`${cle}-specializations`)), ...Object.values(valeur).flatMap(doublons)];
    };
    expect(doublons(description)).toEqual([]);
    // Le garde-fou voit bien l'erreur.
    expect(doublons({ groups: [{ layers: [{ "image-name": "S.svg", "image-name-specializations": [] }] }] })).toEqual(["image-name"]);
  });

  it("chaque dessin cité existe, aucun autre ne traîne ; le « S » est vectoriel, le fond une image pleine de 1024 × 1024", async () => {
    const cites = description.groups[0].layers.flatMap((calque: Record<string, { value: string }[]>) => calque["image-name-specializations"]!.map(({ value }) => value));
    expect(readdirSync(join(APPLE, "Assets")).sort()).toEqual([...new Set(cites)].sort());
    for (const nom of VERSIONS) {
      expect(readFileSync(join(APPLE, "Assets", `S-${nom}.svg`), "utf8")).toBe(`${sSeul(LOGO[nom])}\n`);
      const fond = join(APPLE, "Assets", `Fond-${nom}.png`);
      expect(await sharp(fond).metadata(), nom).toMatchObject({ format: "png", width: 1024, height: 1024, hasAlpha: false });
      expect(ecartMoyen(await pixels(fond), await pixels(await ombre(LOGO[nom], { opaque: true }))), nom).toBeLessThan(1);
    }
  });

  it("les deux calques superposés redonnent le dessin de référence, de jour comme de nuit", async () => {
    for (const nom of VERSIONS) {
      const superposes = await sharp(join(APPLE, "Assets", `Fond-${nom}.png`)).composite([{ input: join(APPLE, "Assets", `S-${nom}.svg`) }]).removeAlpha().png().toBuffer();
      // Comparés à 256 pixels de côté : les 44 flous de la référence sont longs à dessiner en grand.
      const reduits = await sharp(superposes).resize(256).png().toBuffer();
      const reference = await sharp(Buffer.from(logo(LOGO[nom], 256))).removeAlpha().png().toBuffer();
      expect(ecartMoyen(await pixels(reduits), await pixels(reference)), nom).toBeLessThan(1);
    }
  });
});

describe("images de la marque enregistrées (apps/mobile) : celles que le script produit", () => {
  const presDe = (pixel: Buffer, couleur: readonly number[]) => couleur.every((canal, i) => Math.abs(pixel[i]! - canal) <= 24);

  it("les dessins vectoriels de référence sont exactement ceux du script", () => {
    for (const nom of VERSIONS) expect(readFileSync(join(ASSETS, `marque/icone-${nom}.svg`), "utf8"), nom).toBe(`${logo(LOGO[nom])}\n`);
  });

  it("icône de l'app : 1024 × 1024, opaque, le « S » noir sur ivoire, à sa place, l'ombre vers la droite", async () => {
    const fichier = join(ASSETS, "images/icon.png");
    expect(await sharp(fichier).metadata()).toMatchObject({ format: "png", width: 1024, height: 1024, hasAlpha: false });
    const icone = await pixels(fichier);
    const s = bornes(icone, (pixel) => presDe(pixel, rgb(LOGO.jour.s)));
    expect(Math.abs(s.hauteur - S.hauteur)).toBeLessThanOrEqual(3);
    expect(Math.abs(s.centreX - S.cx)).toBeLessThanOrEqual(2);
    expect(Math.abs(s.centreY - S.cy)).toBeLessThanOrEqual(2);
    // Le « S » et son ombre tiennent dans l'icône, avec une marge d'au moins 15 % partout ; les quatre coins sont l'ivoire exact.
    const dessin = bornes(icone, (pixel) => !presDe(pixel, rgb(LOGO.jour.fond)));
    expect(Math.min(dessin.x0, dessin.y0, 1024 - dessin.x1, 1024 - dessin.y1)).toBeGreaterThanOrEqual(1024 * 0.15);
    expect(dessin.x1 - s.x1).toBeGreaterThan(30);
    expect(s.x0 - dessin.x0).toBeLessThanOrEqual(3);
    for (const debut of [0, 1023, 1023 * 1024, 1024 * 1024 - 1]) expect([...icone.data.subarray(debut * 3, debut * 3 + 3)]).toEqual(rgb(LOGO.jour.fond));
    expect(ecartMoyen(icone, await pixels(await image(LOGO.jour, { opaque: true })))).toBeLessThan(1);
  });

  it("site : icône d'onglet (48), icône de l'écran d'accueil (180) et aperçu d'un lien (600), opaques, le même dessin de jour", async () => {
    for (const [fichier, cote] of [[join(ASSETS, "images/favicon.png"), 48], [join(PUBLIC, "apple-touch-icon.png"), 180], [join(PUBLIC, "apercu.png"), 600]] as const) {
      expect(await sharp(fichier).metadata(), fichier).toMatchObject({ format: "png", width: cote, height: cote, hasAlpha: false });
      expect(ecartMoyen(await pixels(fichier), await pixels(await image(LOGO.jour, { cote, opaque: true }))), fichier).toBeLessThan(2);
    }
  });

  it("icônes Android : fond transparent, dans la zone sûre ; le « S » noir et son ombre, ou le « S » blanc centré", async () => {
    expect(ANDROID).toBeCloseTo(72 / 108, 6);
    for (const [nom, couleur, cx, cy] of [
      ["android-icon-foreground.png", LOGO.jour.s, 512 + (S.cx - 512) * ANDROID, 512 + (S.cy - 512) * ANDROID],
      ["android-icon-monochrome.png", BLANC, 512, 512],
    ] as const) {
      const fichier = join(ASSETS, "images", nom);
      expect(await sharp(fichier).metadata(), nom).toMatchObject({ format: "png", width: 1024, height: 1024, hasAlpha: true });
      const dessin = await pixels(fichier);
      const s = bornes(dessin, (pixel) => pixel[3]! > 240 && presDe(pixel, rgb(couleur)));
      expect(Math.abs(s.hauteur - S.hauteur * ANDROID), nom).toBeLessThanOrEqual(3);
      expect(Math.abs(s.centreX - cx), nom).toBeLessThanOrEqual(2);
      expect(Math.abs(s.centreY - cy), nom).toBeLessThanOrEqual(2);
      const visible = bornes(dessin, (pixel) => pixel[3]! > 8);
      expect(Math.max(512 - visible.x0, 512 - visible.y0, visible.x1 - 512, visible.y1 - 512), nom).toBeLessThanOrEqual(512 * ANDROID);
      expect(dessin.data[3], nom).toBe(0);
    }
  });

  it("écrans de démarrage : carrés de 176 points en ×1, ×2 et ×3, « S » de 110 points, noir le jour et ivoire la nuit, bords transparents", async () => {
    expect(DEMARRAGE.cotePoints).toBe(176);
    // Sur le fond presque blanc de l'app, l'ombre de jour est grise : jamais beige ni jaune (moins de 12 d'écart entre ses couleurs).
    const grise = rgb(DEMARRAGE.jour.ombre);
    expect(Math.max(...grise) - Math.min(...grise)).toBeLessThan(12);
    expect(DEMARRAGE.nuit).toEqual(LOGO.nuit);
    for (const [nom, version] of [["image", DEMARRAGE.jour], ["dark_image", DEMARRAGE.nuit]] as const) {
      for (const [echelle, suffixe] of [[1, ""], [2, "@2x"], [3, "@3x"]] as const) {
        const fichier = join(ASSETS, "marque/demarrage", `${nom}${suffixe}.png`);
        const cote = DEMARRAGE.cotePoints * echelle;
        expect(await sharp(fichier).metadata(), fichier).toMatchObject({ format: "png", width: cote, height: cote, hasAlpha: true });
        const dessin = await pixels(fichier);
        const s = bornes(dessin, (pixel) => pixel[3]! > 240 && presDe(pixel, rgb(version.s)));
        expect(Math.abs(s.hauteur - 110 * echelle), fichier).toBeLessThanOrEqual(3);
        // L'ombre s'éteint avant le bord de l'image : aucune coupure visible.
        for (let i = 0; i < cote; i++) {
          for (const [x, y] of [[i, 0], [i, cote - 1], [0, i], [cote - 1, i]] as const) expect(dessin.data[(y * cote + x) * 4 + 3], fichier).toBe(0);
        }
        expect(ecartMoyen(dessin, await pixels(await image(version, { cote, opaque: false }))), fichier).toBeLessThan(2);
      }
    }
  });
});
