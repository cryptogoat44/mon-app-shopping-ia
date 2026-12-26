import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { contourLettre } from "../scripts/lib/contour-police.js";
import { ANDROID, BLANC, DEMARRAGE, ICONE, LOGO, POLICE_DU_LOGO, S, SOIE, descriptionApple, image, sSeul, soie } from "../scripts/images-marque.js";

// Lot « identité de marque » (décision du fondateur, 2026-11-17) : l'icône et
// les écrans de démarrage montrent le « S » de Bodoni Moda Medium, lu dans le
// fichier de police du dépôt par scripts/images-marque.ts. Ce fichier vérifie
// la police, la lecture du contour, et que les images enregistrées dans
// apps/mobile/assets sont bien celles que le script produit. Depuis le
// 2026-12-23 : le dessin « Le sillage », en deux versions, « S » noir sur une
// soie ivoire le jour et « S » ivoire sur une soie noire la nuit. Depuis le
// 2026-12-24, l'icône n'a plus qu'une couleur : `ICONE`.
// Pas besoin de la base : il tourne aussi dans « Tests serveur hors base ».
// Aucun module du serveur n'est importé ici : le serveur interdit à sharp de
// lire les SVG (lib/imageSafety.ts), le script en a besoin.

const ASSETS = join(__dirname, "../../mobile/assets");
const PUBLIC = join(__dirname, "../../mobile/public");
const APPLE = join(ASSETS, "marque/Spotto.icon");
const VERSIONS = ["jour", "nuit"] as const;
/** Les versions dessinées dans l'icône : la sienne, et la nuit pour les icônes teintées. */
const DANS_L_ICONE = [...new Set([ICONE, "nuit" as const])];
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

describe("le dessin validé : « Le sillage », de jour et de nuit (2026-12-23)", () => {
  /** Clarté d'une couleur, de 0 (noir) à 255 (blanc). */
  const clarte = (pixel: ArrayLike<number>, debut = 0) => (pixel[debut]! + pixel[debut + 1]! + pixel[debut + 2]!) / 3;

  /** La soie d'une version, et la distance au « S » : `dansLeS`, et `auBord` (de 3 à 8 pixels dehors). */
  async function etoffe(nom: (typeof VERSIONS)[number]) {
    const image = await pixels(SOIE[nom]);
    const plein = await sharp(Buffer.from(sSeul(LOGO[nom]))).extractChannel(3).png().toBuffer();
    const zone = async (rayon: number) => (rayon === 0 ? sharp(plein) : sharp(plein).blur(rayon)).toColourspace("b-w").raw().toBuffer();
    const [net, large] = [await zone(0), await zone(4)];
    return { image, dansLeS: (i: number) => net[i]! > 0, auBord: (i: number) => net[i]! === 0 && large[i]! > 12 };
  }

  it("le jour : « S » noir sur soie ivoire ; la nuit : « S » ivoire sur soie noire", () => {
    expect(LOGO).toEqual({ jour: { fond: "#EFE4CB", s: "#0F0F0E" }, nuit: { fond: "#0F0F0E", s: "#EFE2C6" } });
    expect(LOGO.jour.s).toBe(LOGO.nuit.fond);
    // Au centre exact (fondateur, 24 décembre 2026 : « le s n'est pas centré »).
    expect(S).toEqual({ cx: 512, cy: 512, hauteur: 640 });
    for (const nom of VERSIONS) {
      // Le « S » seul : aucun flou, une seule forme, celle de la police.
      expect(sSeul(LOGO[nom]), nom).not.toMatch(/<(filter|text|image|feGaussianBlur)\b/);
      expect(sSeul(LOGO[nom]).match(/<path/g), nom).toHaveLength(1);
      expect(sSeul(LOGO[nom]), nom).toContain(contourLettre(police, "S").trace);
    }
  });

  it("les deux soies sont dans le dépôt, 1024 × 1024, pleines ; à gauche du « S », l'étoffe est calme et de la couleur exacte du fond", async () => {
    for (const nom of VERSIONS) {
      expect(await sharp(SOIE[nom]).metadata(), nom).toMatchObject({ format: "png", width: 1024, height: 1024, hasAlpha: false });
      const { data } = await pixels(SOIE[nom]);
      const fond = rgb(LOGO[nom].fond);
      let [total, compte] = [0, 0];
      for (let y = 300; y < 700; y++) for (let x = 0; x < 120; x++) for (let c = 0; c < 3; c++, compte++) total += Math.abs(data[(y * 1024 + x) * 3 + c]! - fond[c]!);
      expect(total / compte, nom).toBeLessThan(6);
    }
  });

  it("la soie se plisse derrière le « S », vers la droite : bien plus de relief à droite qu'à gauche", async () => {
    for (const nom of VERSIONS) {
      const { data } = await pixels(SOIE[nom]);
      const relief = (x0: number, x1: number) => {
        let total = 0;
        for (let y = 250; y < 700; y++) for (let x = x0; x < x1; x++) total += Math.abs(clarte(data, (y * 1024 + x + 1) * 3) - clarte(data, (y * 1024 + x) * 3));
        return total / (450 * (x1 - x0));
      };
      expect(relief(740, 960), nom).toBeGreaterThan(relief(20, 220) * 4);
    }
  });

  it("le « S » reste net et bien visible : tout autour de lui, la soie s'en détache", async () => {
    for (const nom of VERSIONS) {
      const { image: { data }, auBord } = await etoffe(nom);
      const lettre = clarte(rgb(LOGO[nom].s));
      let [bord, confondus] = [0, 0];
      for (let i = 0; i < 1024 * 1024; i++) {
        if (!auBord(i)) continue;
        bord++;
        if (Math.abs(clarte(data, i * 3) - lettre) < 60) confondus++;
      }
      expect(bord, nom).toBeGreaterThan(5000);
      expect(confondus / bord, nom).toBeLessThan(0.02);
    }
  });

  it("jamais de vert : dans la soie, le rouge l'emporte toujours sur le vert, et le vert sur le bleu", async () => {
    for (const nom of VERSIONS) {
      const { image: { data }, dansLeS } = await etoffe(nom);
      let fautes = 0;
      for (let i = 0; i < 1024 * 1024; i++) if (!dansLeS(i) && (data[i * 3 + 1]! > data[i * 3]! + 2 || data[i * 3 + 2]! > data[i * 3 + 1]! + 2)) fautes++;
      expect(fautes, nom).toBe(0);
    }
  });
});

describe("icône de l'iPhone (Icon Composer) : une seule couleur, noire en mode clair comme en mode sombre", () => {
  const description = JSON.parse(readFileSync(join(APPLE, "icon.json"), "utf8"));

  it("le fichier est exactement celui du script : la même valeur en mode clair, en mode sombre et pour les icônes teintées", () => {
    expect(ICONE).toBe("nuit");
    expect(description).toEqual(descriptionApple());
    expect(description["fill-specializations"]).toEqual([
      { value: { solid: "srgb:0.05882,0.05882,0.05490,1.00000" } },
      { appearance: "dark", value: { solid: "srgb:0.05882,0.05882,0.05490,1.00000" } },
      { appearance: "tinted", value: { solid: "srgb:0.05882,0.05882,0.05490,1.00000" } },
    ]);
    expect(description.groups).toEqual([
      {
        layers: [
          { glass: false, "image-name-specializations": [{ value: "S-nuit.svg" }, { appearance: "dark", value: "S-nuit.svg" }, { appearance: "tinted", value: "S-nuit.svg" }], name: "S" },
          { glass: false, "image-name-specializations": [{ value: "Fond-nuit.png" }, { appearance: "dark", value: "Fond-nuit.png" }, { appearance: "tinted", value: "Fond-nuit.png" }], name: "Fond" },
        ],
        shadow: { kind: "none", opacity: 0 },
        specular: false,
        translucency: { enabled: false, value: 0 },
      },
    ]);
    expect(Object.keys(description).sort()).toEqual(["fill-specializations", "groups", "supported-platforms"]);
  });

  it("jamais une clé simple à côté des valeurs par apparence : Xcode ne lirait qu'elle", () => {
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
    for (const nom of DANS_L_ICONE) {
      expect(readFileSync(join(APPLE, "Assets", `S-${nom}.svg`), "utf8")).toBe(`${sSeul(LOGO[nom])}\n`);
      const fond = join(APPLE, "Assets", `Fond-${nom}.png`);
      expect(await sharp(fond).metadata(), nom).toMatchObject({ format: "png", width: 1024, height: 1024, hasAlpha: false });
      expect(ecartMoyen(await pixels(fond), await pixels(SOIE[nom])), nom).toBe(0);
    }
  });

  it("les deux calques superposés redonnent le dessin de référence", async () => {
    for (const nom of DANS_L_ICONE) {
      const superposes = await sharp(join(APPLE, "Assets", `Fond-${nom}.png`)).composite([{ input: join(APPLE, "Assets", `S-${nom}.svg`) }]).removeAlpha().png().toBuffer();
      expect(ecartMoyen(await pixels(superposes), await pixels(await image(nom, { opaque: true }))), nom).toBeLessThan(0.1);
    }
  });
});

describe("images de la marque enregistrées (apps/mobile) : celles que le script produit", () => {
  const presDe = (pixel: Buffer, couleur: readonly number[]) => couleur.every((canal, i) => Math.abs(pixel[i]! - canal) <= 24);

  /** Combien de pixels du « S » (`seul`, sur fond transparent) n'ont pas sa couleur dans `dessin`. */
  const horsDuS = (dessin: Pixels, seul: Pixels) => {
    let fautes = 0;
    for (let i = 0; i < seul.width * seul.height; i++) {
      if (seul.data[i * 4 + 3] !== 255) continue;
      if (!presDe(dessin.data.subarray(i * dessin.channels, i * dessin.channels + 3), [...seul.data.subarray(i * 4, i * 4 + 3)])) fautes++;
    }
    return fautes;
  };

  it("icône de l'app : 1024 × 1024, opaque, le « S » ivoire sur soie noire, à sa place", async () => {
    const fichier = join(ASSETS, "images/icon.png");
    expect(await sharp(fichier).metadata()).toMatchObject({ format: "png", width: 1024, height: 1024, hasAlpha: false });
    const icone = await pixels(fichier);
    // Les reflets de la soie noire ont presque l'ivoire du « S » : sa place se lit sur le « S » seul, et l'icône doit en être pleine.
    const seul = await pixels(await sharp(Buffer.from(sSeul(LOGO[ICONE]))).png().toBuffer());
    const s = bornes(seul, (pixel) => pixel[3]! > 128);
    expect(horsDuS(icone, seul)).toBe(0);
    expect(Math.abs(s.hauteur - S.hauteur)).toBeLessThanOrEqual(3);
    expect(Math.abs(s.centreX - S.cx)).toBeLessThanOrEqual(2);
    expect(Math.abs(s.centreY - S.cy)).toBeLessThanOrEqual(2);
    // Le « S » garde une marge d'au moins 15 % de chaque côté ; la soie, elle, va jusqu'aux bords.
    expect(Math.min(s.x0, s.y0, 1024 - s.x1, 1024 - s.y1)).toBeGreaterThanOrEqual(1024 * 0.15);
    expect(ecartMoyen(icone, await pixels(await image(ICONE, { opaque: true })))).toBeLessThan(1);
  });

  it("site : icône d'onglet (48), icône de l'écran d'accueil (180) et aperçu d'un lien (600), opaques, le même dessin", async () => {
    for (const [fichier, cote] of [[join(ASSETS, "images/favicon.png"), 48], [join(PUBLIC, "apple-touch-icon.png"), 180], [join(PUBLIC, "apercu.png"), 600]] as const) {
      expect(await sharp(fichier).metadata(), fichier).toMatchObject({ format: "png", width: cote, height: cote, hasAlpha: false });
      expect(ecartMoyen(await pixels(fichier), await pixels(await image(ICONE, { cote, opaque: true }))), fichier).toBeLessThan(2);
    }
  });

  it("icônes Android : fond transparent, dans la zone sûre ; le « S » ivoire et ses plis, ou le « S » blanc centré", async () => {
    expect(ANDROID).toBeCloseTo(72 / 108, 6);
    for (const [nom, couleur, cx, cy] of [
      ["android-icon-foreground.png", LOGO[ICONE].s, 512 + (S.cx - 512) * ANDROID, 512 + (S.cy - 512) * ANDROID],
      ["android-icon-monochrome.png", BLANC, 512, 512],
    ] as const) {
      const fichier = join(ASSETS, "images", nom);
      expect(await sharp(fichier).metadata(), nom).toMatchObject({ format: "png", width: 1024, height: 1024, hasAlpha: true });
      const dessin = await pixels(fichier);
      const enCouleur = nom === "android-icon-foreground.png";
      const seul = enCouleur ? await pixels(await sharp(Buffer.from(sSeul(LOGO[ICONE], 1024, ANDROID))).png().toBuffer()) : dessin;
      if (enCouleur) expect(horsDuS(dessin, seul), nom).toBe(0);
      const s = bornes(seul, (pixel) => pixel[3]! > 240 && presDe(pixel, rgb(couleur)));
      expect(Math.abs(s.hauteur - S.hauteur * ANDROID), nom).toBeLessThanOrEqual(3);
      expect(Math.abs(s.centreX - cx), nom).toBeLessThanOrEqual(2);
      expect(Math.abs(s.centreY - cy), nom).toBeLessThanOrEqual(2);
      const visible = bornes(dessin, (pixel) => pixel[3]! > 8);
      expect(Math.max(512 - visible.x0, 512 - visible.y0, visible.x1 - 512, visible.y1 - 512), nom).toBeLessThanOrEqual(512 * ANDROID);
      expect(dessin.data[3], nom).toBe(0);
    }
  });

  it("écrans de démarrage : le fond de l'ouverture, nu (le « S » sort ensuite d'une eau vide) : carrés de 176 points en ×1, ×2 et ×3, tout à fait transparents", async () => {
    expect(DEMARRAGE.cotePoints).toBe(176);
    for (const nom of ["image", "dark_image"]) {
      for (const [echelle, suffixe] of [[1, ""], [2, "@2x"], [3, "@3x"]] as const) {
        const fichier = join(ASSETS, "marque/demarrage", `${nom}${suffixe}.png`);
        const cote = DEMARRAGE.cotePoints * echelle;
        expect(await sharp(fichier).metadata(), fichier).toMatchObject({ format: "png", width: cote, height: cote, hasAlpha: true });
        const { data } = await pixels(fichier);
        let visibles = 0;
        for (let i = 3; i < data.length; i += 4) if (data[i] !== 0) visibles++;
        expect(visibles, fichier).toBe(0);
      }
    }
  });

  it("les films de l'app : le « S » posé est au centre exact de l'image, à l'ouverture comme sur l'image fixe", async () => {
    for (const nom of VERSIONS) {
      // L'ouverture montre 1536 unités du dessin sur 800 pixels, l'image fixe 1152 sur 480. L'ancien film d'attente
      // (sillage-*.webp) n'est plus dans l'app depuis les six animations du 26 décembre 2026.
      for (const [film, cote, unites] of [[`sortie-${nom}`, 800, 1536], [`fixe-${nom}`, 480, 1152]] as const) {
        const fichier = join(ASSETS, "marque/eau", `${film}.webp`);
        const { pages = 1 } = await sharp(fichier).metadata();
        const posee = await pixels(await sharp(fichier, { page: pages - 1 }).ensureAlpha().png().toBuffer());
        const seul = await pixels(await sharp(Buffer.from(sSeul(LOGO[nom], cote, 1024 / unites))).png().toBuffer());
        const s = bornes(seul, (pixel) => pixel[3] === 255);
        expect(Math.abs(s.centreX - cote / 2), film).toBeLessThanOrEqual(1);
        let plein = 0;
        for (let i = 3; i < seul.data.length; i += 4) if (seul.data[i] === 255) plein++;
        expect(horsDuS(posee, seul) / plein, film).toBeLessThan(0.02);
      }
    }
  });

  it("l'ouverture : l'eau du film a exactement la couleur de l'écran de démarrage, en clair comme en sombre, jusqu'au bord et sans transparence : aucun carré", async () => {
    const app = JSON.parse(readFileSync(join(ASSETS, "../app.json"), "utf8")) as { expo: { plugins: unknown[] } };
    const [, demarrage] = app.expo.plugins.find((p): p is [string, { backgroundColor: string; dark: { backgroundColor: string } }] => Array.isArray(p) && p[0] === "expo-splash-screen")!;
    for (const [film, couleur] of [["sortie-jour.webp", demarrage.backgroundColor], ["sortie-nuit.webp", demarrage.dark.backgroundColor]] as const) {
      const fichier = join(ASSETS, "marque/eau", film);
      for (const page of [0, 30, 60, 75, 100]) {
        const { data, info } = await sharp(fichier, { page }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
        const pixel = (x: number, y: number) => [...data.subarray((y * info.width + x) * 4, (y * info.width + x) * 4 + 4)];
        for (const [x, y] of [[0, 0], [400, 0], [0, 400], [799, 400], [400, 799], [90, 90], [90, 700], [700, 90]] as const) expect(pixel(x, y), `${film} ${page}`).toEqual([...rgb(couleur), 255]);
      }
    }
  });
});
