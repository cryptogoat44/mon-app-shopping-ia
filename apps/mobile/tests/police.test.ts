import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { font, serifDisplayLetterSpacing, serifFont, serifLineHeight } from "../src/theme/tokens";

// Lot « identité de marque » (décision du fondateur, 2026-11-17) : Bodoni Moda
// Medium remplace Newsreader pour le nom de l'app, les titres et les noms de
// pièces. Pas de rendu de composants ici (vitest.config.ts) : les fichiers
// sont lus.
const MOBILE = join(__dirname, "..");
const SRC = join(MOBILE, "src");
const read = (path: string) => readFileSync(join(MOBILE, path), "utf8");

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

/** Chaque style écrit avec la police éditoriale : son fichier et le contenu de ses accolades. */
function serifStyles(): { file: string; style: string }[] {
  return sources(SRC).flatMap((path) => {
    const source = readFileSync(path, "utf8");
    return [...source.matchAll(/fontFamily: serifFont/g)].map((match) => ({
      file: relative(SRC, path),
      style: source.slice(source.lastIndexOf("{", match.index) + 1, source.indexOf("}", match.index)),
    }));
  });
}

describe("police éditoriale : Bodoni Moda Medium", () => {
  it("le nom de la police est celui du fichier chargé au démarrage", () => {
    expect(serifFont).toBe("BodoniModa_500Medium");
    const fonts = read("src/theme/fonts.ts");
    expect(fonts).toContain(`import { ${serifFont} } from "@expo-google-fonts/bodoni-moda/500Medium";`);
    expect(fonts).toMatch(new RegExp(`useFonts\\(\\{\\s*${serifFont},\\s*\\}\\)`));
  });

  it("une seule graisse part dans le site : jamais le paquet entier (12 fichiers de police)", () => {
    const imports = sources(SRC).flatMap((path) => [...readFileSync(path, "utf8").matchAll(/from "(@expo-google-fonts\/[^"]+)"/g)].map((match) => match[1]));
    expect(imports).toEqual(["@expo-google-fonts/bodoni-moda/500Medium"]);
  });

  it("l'ancienne police n'est plus installée ; la nouvelle l'est, à une version fixée par pnpm-lock.yaml", () => {
    const dependencies: Record<string, string> = JSON.parse(read("package.json")).dependencies;
    expect(Object.keys(dependencies).filter((name) => name.startsWith("@expo-google-fonts/"))).toEqual(["@expo-google-fonts/bodoni-moda"]);
    expect(read("../../pnpm-lock.yaml")).not.toContain("@expo-google-fonts/newsreader");
  });

  it("le démarrage n'attend pas une police qui ne se charge pas : l'app s'ouvre avec la police de secours", () => {
    const layout = read("src/app/_layout.tsx");
    expect(layout).toContain("const [fontsLoaded, fontError] = useAppFonts();");
    expect(layout).toContain("const fontsReady = fontsLoaded || fontError !== null;");
  });

  it("le logo est dessiné avec le fichier de police que l'app charge (copie exacte, côté serveur)", () => {
    const sha256 = (path: string) => createHash("sha256").update(readFileSync(path)).digest("hex");
    const loaded = createRequire(import.meta.url).resolve("@expo-google-fonts/bodoni-moda/500Medium/BodoniModa_500Medium.ttf");
    expect(sha256(join(MOBILE, "../backend/assets/fonts/BodoniModa_500Medium.ttf"))).toBe(sha256(loaded));
  });
});

describe("hauteur de ligne : ni les 1,5 fois la taille du texte que Bodoni Moda réserve d'elle-même, ni une ligne qui coupe les accents", () => {
  // Nouveau look (version 6) : `part` (20 pt), les titres de partie et les noms des grandes pièces.
  const SIZES = ["display", "part", "title", "body"] as const;
  // Lu dans le fichier de police, en part de la taille du texte : la place réservée sous la ligne
  // d'écriture (« descender » : 800 sur 2000) et le haut de la plus haute capitale accentuée (« İ » :
  // 2096 sur 2000, le plus haut dessin de toute la police ; « É » : 1969, « Å » : 2040).
  const BELOW_BASELINE = 0.4;
  const ACCENTED_CAPITAL = 1.048;

  it("une hauteur par taille : assez pour que l'iPhone, qui cale le texte en bas de la ligne, ne coupe pas l'accent d'une capitale", () => {
    for (const size of SIZES) {
      expect(serifLineHeight[size], size).toBeGreaterThanOrEqual(font[size] * (BELOW_BASELINE + ACCENTED_CAPITAL));
      // … sans dépasser ce que la police réserve d'elle-même.
      expect(serifLineHeight[size], size).toBeLessThan(font[size] * 1.525);
    }
  });

  it("chaque texte en police éditoriale prend la hauteur de ligne prévue pour sa taille, jamais un nombre à lui", () => {
    const styles = serifStyles();
    // Le relevé trouve bien les styles (charte d'homogénéité, R21, 16 décembre 2026 : la police éditoriale recule aux
    // grands titres ; les titres de rubrique et des feuilles sont passés à la police du système).
    expect(styles.length).toBeGreaterThan(20);
    const faulty = styles.filter(({ file, style }) => {
      // Le mot-symbole calcule la sienne avec sa taille (lib/wordmark.ts, tests/wordmark.test.ts).
      if (file === "components/wordmark.tsx") return false;
      // Les initiales d'une photo de profil (version 6) : une taille calculée d'après le rond, et la ligne prend tout le rond
      // (2,6 fois la taille du texte), vérifiée plus bas.
      if (file === "components/avatar.tsx") return false;
      // Le grand chiffre du minuteur de l'essayage vidéo (croquis du 30 décembre 2026) : 148 points, sa ligne vérifiée plus bas.
      if (file === "components/tryon-video-countdown.tsx") return false;
      const size = /fontSize: font\.(display|part|title|body)\b/.exec(style)?.[1];
      return !size || !style.includes(`lineHeight: serifLineHeight.${size}`) || (style.match(/lineHeight:/g) ?? []).length !== 1;
    });
    expect(faulty.map(({ file, style }) => `${file} : ${style.trim()}`)).toEqual([]);
    const initials = styles.filter(({ file }) => file === "components/avatar.tsx");
    expect(initials).toHaveLength(1);
    expect(initials[0]!.style).toContain("fontSize: Math.max(11, Math.round(size * 0.38)), lineHeight: size,");
    const countdown = read("src/components/tryon-video-countdown.tsx");
    const [numeral, numeralLine] = [/NUMERAL = (\d+);/, /NUMERAL_LINE = (\d+);/].map((line) => Number(line.exec(countdown)?.[1]));
    expect(numeralLine).toBeGreaterThanOrEqual(numeral! * (BELOW_BASELINE + ACCENTED_CAPITAL));
    // Du plus petit rond de l'app (24) au plus grand (96) : la place d'une capitale accentuée.
    for (const size of [24, 32, 44, 48, 72, 96]) expect(size).toBeGreaterThanOrEqual(Math.max(11, Math.round(size * 0.38)) * (BELOW_BASELINE + ACCENTED_CAPITAL));
  });

  it("les grands titres sont un peu resserrés, tous de la même façon", () => {
    expect(serifDisplayLetterSpacing).toBeLessThan(0);
    expect(serifDisplayLetterSpacing).toBeGreaterThanOrEqual(-1);
    const display = serifStyles().filter(({ style }) => style.includes("fontSize: font.display"));
    expect(display.length).toBeGreaterThanOrEqual(8);
    expect(display.filter(({ style }) => !style.includes("letterSpacing: serifDisplayLetterSpacing")).map(({ file }) => file)).toEqual([]);
  });

  it("petits textes, prix et boutons restent dans la police du téléphone : la police éditoriale ne sert qu'aux grands titres", () => {
    const sizes = serifStyles().map(({ style }) => /fontSize: font\.(\w+)/.exec(style)?.[1]).filter((size) => size !== undefined);
    // Charte d'homogénéité (R21, 16 décembre 2026) : plus de titre de section éditorial à la taille du texte courant
    // (« Comment ça marche », « Pièces repérées », la section de la page look) : le surtitre commun.
    // Nouveau look (version 6) : « part » (20 pt) aussi, le titre d'une partie ; rien de plus petit.
    expect([...new Set(sizes)].sort()).toEqual(["display", "part", "title"]);
    expect(font.part).toBeGreaterThan(font.body);
    expect(font.part).toBe(20);
  });
});
