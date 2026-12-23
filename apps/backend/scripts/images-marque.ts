// Images de la marque : icône de l'app (jour et nuit), écrans de démarrage,
// icônes Android et icônes du site. Toutes sont calculées à partir d'un TRACÉ
// vectoriel — le « S » de Bodoni Moda Medium (la police du logo, choisie par
// le fondateur le 2026-11-17), lu dans le fichier de police du dépôt et
// converti en contours — et rendues DIRECTEMENT à leur taille finale : aucune
// image n'est jamais agrandie.
//
// Dessin : « L'ombre qui file », validé par le fondateur le 2026-12-23, en
// deux versions. Le JOUR : un « S » noir sur ivoire. La NUIT : un « S » ivoire
// sur noir. Dans les deux, une ombre naît au bord du « S », file vers la droite
// et se dissout. Il remplace « Émail de chevalière » (or sur vert, 2026-11-25).
//
//   pnpm --filter backend images-marque
//
// Police Bodoni Moda : SIL Open Font License 1.1 (usage dans un logo permis) ;
// fichier et licence dans assets/fonts/ (voir LISEZ-MOI.md, au même endroit).
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { contourLettre } from "./lib/contour-police.js";

const MOBILE = join(import.meta.dirname, "../../mobile");
const IMAGES = join(MOBILE, "assets/images");
const MARQUE_DIR = join(MOBILE, "assets/marque");
/** Images servies par le site : icône de l'écran d'accueil et aperçu d'un lien partagé. */
const SITE = join(MOBILE, "public");
/** Images de l'écran de démarrage, aux noms attendus par Xcode : recopiées
 * telles quelles par apps/mobile/plugins/demarrage-exact.js. */
const DEMARRAGE_DIR = join(MARQUE_DIR, "demarrage");

/** Fichier de la police du logo : Bodoni Moda Medium, droite. */
export const POLICE_DU_LOGO = join(import.meta.dirname, "../assets/fonts/BodoniModa_500Medium.ttf");

/** Une version du logo : fond, « S », couleur de l'ombre et force de l'ombre au bord du « S ». */
export interface Version {
  fond: string;
  s: string;
  ombre: string;
  force: number;
}

/** Les deux versions validées : chacune est le miroir de l'autre. */
export const LOGO = {
  jour: { fond: "#EFE4CB", s: "#0F0F0E", ombre: "#7A6B4C", force: 0.72 },
  nuit: { fond: "#0F0F0E", s: "#EFE2C6", ombre: "#A89A7C", force: 0.8 },
} as const satisfies Record<"jour" | "nuit", Version>;

/** Icône Android monochrome : le système la teinte lui-même. */
export const BLANC = "#FFFFFF";

/** La place du « S » sur le dessin de 1024 unités : un peu à gauche du centre,
 * pour que le « S » et son ombre, ensemble, soient équilibrés. */
export const S = { cx: 462, cy: 506, hauteur: 640 } as const;

/** L'ombre qui file : des copies du « S », de la plus lointaine à la plus
 * proche, de plus en plus fondues et de plus en plus effacées en s'éloignant.
 * Assez nombreuses pour qu'aucune marche ne se voie. */
export const OMBRE = { copies: 44, versDroite: 128, versBas: 34, flouProche: 2, flouLointain: 22 } as const;

/** Écran de démarrage : le dessin de l'icône, sans son fond, dans une image
 * CARRÉE (Expo n'accepte que des images carrées : une autre forme serait
 * réduite, donc adoucie). 176 points de côté : le « S » y mesure 110 points de
 * haut, comme avant ; le reste est la place de l'ombre. Sur le fond presque
 * blanc de l'app, l'ombre de jour est grise : celle de l'icône y paraissait
 * beige. */
export const DEMARRAGE = { cotePoints: 176, jour: { ...LOGO.jour, ombre: "#7A7670" }, nuit: LOGO.nuit } as const;

/** Android : part du dessin gardée dans l'icône adaptative (zone sûre : 72 sur 108). */
export const ANDROID = 72 / 108;

// « S » de Bodoni Moda Medium (unités de la police, axe vertical vers le
// haut) et ses bornes exactes, débordements compris.
const { trace: S_TRACE, bornes: S_BORNES } = contourLettre(readFileSync(POLICE_DU_LOGO), "S");

/** Le « S » posé au centre (cx, cy), haut de `hauteur` unités du dessin. */
export function lettre(couleur: string, cx: number, cy: number, hauteur: number): string {
  const k = hauteur / (S_BORNES.y1 - S_BORNES.y0);
  const tx = cx - ((S_BORNES.x0 + S_BORNES.x1) / 2) * k;
  const ty = cy + ((S_BORNES.y0 + S_BORNES.y1) / 2) * k;
  return `<path fill="${couleur}" transform="translate(${tx} ${ty}) scale(${k} ${-k})" d="${S_TRACE}"/>`;
}

const rvb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
const hex = (couleur: readonly number[]) => `#${couleur.map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`;

/** Document SVG carré : dessin de 1024 unités, rendu à `cote` pixels ;
 * `echelle` réduit le dessin autour de son centre (icône Android). */
export function document(contenu: string, cote = 1024, echelle = 1): string {
  const cadre = echelle === 1 ? contenu : `<g transform="translate(512 512) scale(${echelle}) translate(-512 -512)">${contenu}</g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${cote}" height="${cote}" viewBox="0 0 1024 1024">${cadre}</svg>`;
}

/** Les copies de l'ombre. Chacune ne peut qu'éclaircir un fond sombre, ou
 * assombrir un fond clair : sans cela, une copie lointaine salirait le fond
 * autour de la suivante (un halo). */
function copiesOmbre({ fond, ombre, force }: Version): string {
  const [de, vers] = [rvb(fond), rvb(ombre)];
  const melange = vers[0] > de[0] ? "lighten" : "darken";
  let filtres = "";
  let copies = "";
  for (let i = OMBRE.copies; i > 0; i--) {
    const loin = i / OMBRE.copies;
    const part = (1 - loin) ** 1.5 * force;
    const couleur = hex(de.map((c, canal) => c + (vers[canal]! - c) * part));
    const flou = OMBRE.flouProche + (OMBRE.flouLointain - OMBRE.flouProche) * loin;
    filtres += `<filter id="f${i}" x="-25%" y="-15%" width="150%" height="130%" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="${flou.toFixed(3)}"/></filter>`;
    copies += `<g style="mix-blend-mode:${melange}" filter="url(#f${i})">${lettre(couleur, S.cx + OMBRE.versDroite * loin, S.cy + OMBRE.versBas * loin, S.hauteur)}</g>`;
  }
  return `<defs>${filtres}</defs>${copies}`;
}

/** Le logo entier, vectoriel (1024 unités) : fond, ombre, « S ». C'est le dessin validé, la référence. */
export function logo(version: Version, cote = 1024): string {
  return document(`<rect width="1024" height="1024" fill="${version.fond}"/>${copiesOmbre(version)}${lettre(version.s, S.cx, S.cy, S.hauteur)}`, cote);
}

/** Le « S » seul, sur fond transparent (1024 unités). */
export function sSeul(version: Version, cote = 1024, echelle = 1): string {
  return document(lettre(version.s, S.cx, S.cy, S.hauteur), cote, echelle);
}

/** Force de l'ombre en chaque point (0 à 255), une fois pour les deux
 * versions : le même dessin, en blanc sur noir. Permet une ombre vraiment
 * transparente (démarrage, Android), donc juste sur n'importe quel fond.
 * Longue à calculer (44 flous) : gardée pour la taille suivante identique. */
const cartes = new Map<string, Promise<Buffer>>();
function carteOmbre(cote: number, echelle: number): Promise<Buffer> {
  const cle = `${cote} ${echelle}`;
  const deja = cartes.get(cle);
  if (deja) return deja;
  const dessin = `<rect x="-1024" y="-1024" width="3072" height="3072" fill="#000000"/>${copiesOmbre({ fond: "#000000", s: "", ombre: "#ffffff", force: 1 })}`;
  const carte = sharp(Buffer.from(document(dessin, cote, echelle))).removeAlpha().extractChannel(0).raw().toBuffer();
  cartes.set(cle, carte);
  return carte;
}

/** L'ombre seule : sur le fond de la version (`opaque`), ou sur fond transparent. */
export async function ombre(version: Version, { cote = 1024, echelle = 1, opaque }: { cote?: number; echelle?: number; opaque: boolean }): Promise<Buffer> {
  const carte = await carteOmbre(cote, echelle);
  const [fond, teinte] = [rvb(version.fond), rvb(version.ombre)];
  const canaux = opaque ? 3 : 4;
  const image = Buffer.alloc(carte.length * canaux);
  for (let i = 0; i < carte.length; i++) {
    const part = (carte[i]! / 255) * version.force;
    for (let c = 0; c < 3; c++) image[i * canaux + c] = opaque ? Math.round(fond[c]! + (teinte[c]! - fond[c]!) * part) : teinte[c]!;
    if (!opaque) image[i * canaux + 3] = Math.round(part * 255);
  }
  return sharp(image, { raw: { width: cote, height: cote, channels: canaux } }).png({ compressionLevel: 9 }).toBuffer();
}

/** Le logo en PNG, à sa taille exacte ; `opaque` : avec son fond et sans couche de transparence (exigé par Apple). */
export async function image(version: Version, options: { cote?: number; echelle?: number; opaque: boolean }): Promise<Buffer> {
  const avecS = await sharp(await ombre(version, options))
    .composite([{ input: Buffer.from(sSeul(version, options.cote, options.echelle)) }])
    .png()
    .toBuffer();
  const finale = sharp(avecS);
  return (options.opaque ? finale.removeAlpha() : finale).png({ compressionLevel: 9 }).toBuffer();
}

/** Couleur « #RRGGBB » au format d'Icon Composer (« srgb:r,g,b,a », de 0 à 1). */
function srgb(couleur: string): string {
  return `srgb:${rvb(couleur).map((c) => (c / 255).toFixed(5)).join(",")},1.00000`;
}

/** Une valeur par apparence, au format d'Icon Composer : d'abord celle de tous
 * les jours (sans « appearance »), puis celle du mode sombre et celle des
 * icônes teintées, toutes deux la version de nuit. La clé SIMPLE du même nom
 * (« fill », « image-name ») ne doit JAMAIS être écrite à côté : Xcode ne
 * lirait qu'elle, sans rien dire, et l'icône resterait claire la nuit. */
function selonApparence<T>(jour: T, nuit: T) {
  return [{ value: jour }, { appearance: "dark", value: nuit }, { appearance: "tinted", value: nuit }];
}

/** `icon.json` de l'icône iPhone (Icon Composer, iOS 26). Deux calques plein
 * cadre : le « S », vectoriel, et dessous le fond avec son ombre, une image (le
 * format d'Apple ne lit pas les flous d'un SVG). Le verre (« Liquid Glass »),
 * le reflet, l'ombre d'Apple et la transparence sont désactivés : avec une
 * simple image, iOS 26 les ajoute d'office. Ne peut pas être essayé ici (il
 * faut Xcode) : voir BUILD-IPHONE.md, section 10. */
export function descriptionApple() {
  return {
    "fill-specializations": selonApparence({ solid: srgb(LOGO.jour.fond) }, { solid: srgb(LOGO.nuit.fond) }),
    groups: [
      {
        layers: [
          { glass: false, "image-name-specializations": selonApparence("S-jour.svg", "S-nuit.svg"), name: "S" },
          { glass: false, "image-name-specializations": selonApparence("Fond-jour.png", "Fond-nuit.png"), name: "Fond" },
        ],
        shadow: { kind: "none", opacity: 0 },
        specular: false,
        translucency: { enabled: false, value: 0 },
      },
    ],
    "supported-platforms": { squares: "shared" },
  };
}

async function iconeApple(dossier: string): Promise<void> {
  // Dossier entièrement produit ici : vidé d'abord, pour qu'aucun ancien calque ne parte dans le build.
  rmSync(join(dossier, "Assets"), { recursive: true, force: true });
  mkdirSync(join(dossier, "Assets"), { recursive: true });
  for (const nom of ["jour", "nuit"] as const) {
    writeFileSync(join(dossier, "Assets", `S-${nom}.svg`), `${sSeul(LOGO[nom])}\n`);
    writeFileSync(join(dossier, "Assets", `Fond-${nom}.png`), await ombre(LOGO[nom], { opaque: true }));
  }
  writeFileSync(join(dossier, "icon.json"), `${JSON.stringify(descriptionApple(), null, 2)}\n`);
}

function verifierAppJson(): void {
  const app = JSON.parse(readFileSync(join(MOBILE, "app.json"), "utf8")) as {
    expo: { android: { adaptiveIcon: { backgroundColor: string } }; plugins: unknown[] };
  };
  if (app.expo.android.adaptiveIcon.backgroundColor !== LOGO.jour.fond) {
    throw new Error(`app.json : le fond de l'icône Android doit être l'ivoire du logo (${LOGO.jour.fond}).`);
  }
  const splash = app.expo.plugins.find((p): p is [string, { imageWidth: number }] => Array.isArray(p) && p[0] === "expo-splash-screen");
  if (!splash || splash[1].imageWidth !== DEMARRAGE.cotePoints) {
    throw new Error(`app.json : l'écran de démarrage doit avoir imageWidth = ${DEMARRAGE.cotePoints}.`);
  }
}

async function main(): Promise<void> {
  verifierAppJson();
  mkdirSync(DEMARRAGE_DIR, { recursive: true });
  // Le dessin de référence, vectoriel, de jour et de nuit.
  for (const nom of ["jour", "nuit"] as const) writeFileSync(join(MARQUE_DIR, `icone-${nom}.svg`), `${logo(LOGO[nom])}\n`);
  // iPhone : format d'Apple, une icône qui change avec le mode clair ou sombre.
  await iconeApple(join(MARQUE_DIR, "Spotto.icon"));
  // Partout où une seule image est possible : la version de jour.
  writeFileSync(join(IMAGES, "icon.png"), await image(LOGO.jour, { opaque: true }));
  writeFileSync(join(IMAGES, "favicon.png"), await image(LOGO.jour, { cote: 48, opaque: true }));
  writeFileSync(join(SITE, "apple-touch-icon.png"), await image(LOGO.jour, { cote: 180, opaque: true }));
  writeFileSync(join(SITE, "apercu.png"), await image(LOGO.jour, { cote: 600, opaque: true }));
  // Écrans de démarrage (fond transparent : la couleur de fond vient d'app.json),
  // rendus directement à chaque échelle d'écran (×1, ×2, ×3).
  for (const [fichier, version] of [["image", DEMARRAGE.jour], ["dark_image", DEMARRAGE.nuit]] as const) {
    for (const [fois, suffixe] of [[1, ""], [2, "@2x"], [3, "@3x"]] as const) {
      writeFileSync(join(DEMARRAGE_DIR, `${fichier}${suffixe}.png`), await image(version, { cote: DEMARRAGE.cotePoints * fois, opaque: false }));
    }
  }
  // Android (icône adaptative) : le dessin dans la zone sûre, fond uni = couleur d'app.json ; et le « S » blanc, centré.
  writeFileSync(join(IMAGES, "android-icon-foreground.png"), await image(LOGO.jour, { echelle: ANDROID, opaque: false }));
  await sharp(Buffer.from(document(lettre(BLANC, 512, 512, S.hauteur * ANDROID)))).png({ compressionLevel: 9 }).toFile(join(IMAGES, "android-icon-monochrome.png"));
  process.stdout.write("Images de la marque générées : marque/Spotto.icon, marque/icone-*.svg, marque/demarrage/*.png, icon.png, favicon.png, android-icon-*.png, public/apple-touch-icon.png, public/apercu.png\n");
}

if (process.argv[1]?.endsWith("images-marque.ts")) {
  main().catch((error: unknown) => {
    console.error(`Erreur : ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}
