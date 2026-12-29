// Images de la marque : icône de l'app (jour et nuit), écrans de démarrage,
// icônes Android et icônes du site. Le « S » est un TRACÉ vectoriel — celui de
// Bodoni Moda Medium (la police du logo, choisie par le fondateur le
// 2026-11-17), lu dans le fichier de police du dépôt et converti en contours —
// posé, net, sur une image de soie ou d'eau de 1024 pixels (assets/marque),
// jamais agrandie.
//
// Dessin : « Le sillage », choisi par le fondateur le 2026-12-23, en deux
// versions. Le JOUR : un « S » noir sur une soie ivoire. La NUIT : un « S »
// ivoire sur une soie noire. L'icône, elle, n'a qu'UNE couleur (`ICONE`) ;
// l'ouverture de l'app suit le mode clair ou sombre. Dans les deux, le « S » file, et la soie se plisse
// derrière lui, vers la droite. Il remplace « L'ombre qui file » (même « S »,
// même place, simple ombre ; 2026-12-23) et, avant elle, « Émail de
// chevalière » (or sur vert, 2026-11-25). Depuis le 2026-12-27, l'icône a
// l'eau de l'accueil TOUT AUTOUR du « S » (fondateur : « Icône 1 ») : seule
// l'image de la nuit a changé, le « S » et sa place restent les mêmes. Pour
// changer ces images : scripts/soie-marque.py, en tête du fichier.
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

/** Une version du logo : la couleur de la soie au repos, et celle du « S ». */
export interface Version {
  fond: string;
  s: string;
}

/** Les deux versions choisies : le noir de l'une est le « S » de l'autre. */
export const LOGO = {
  jour: { fond: "#EFE4CB", s: "#0F0F0E" },
  nuit: { fond: "#0F0F0E", s: "#EFE2C6" },
} as const satisfies Record<"jour" | "nuit", Version>;

export type NomVersion = keyof typeof LOGO;

/** La version de l'icône : une seule, partout, en mode clair comme en mode
 * sombre (fondateur, 2026-12-24). Pour prendre l'autre : changer ce mot et
 * `android.adaptiveIcon.backgroundColor` d'app.json, puis relancer le script. */
export const ICONE = "nuit" as NomVersion;

/** Ce qu'il y a sous le « S », 1024 × 1024, sans lui : le jour, une soie (scripts/soie-marque.py) ; la nuit, l'eau noire du
 * film de l'accueil (apps/mobile/assets/marque/eau), ses reflets bronze et ivoire tout autour du « S ». */
export const SOIE = {
  jour: join(import.meta.dirname, "../assets/marque/soie-jour.png"),
  nuit: join(import.meta.dirname, "../assets/marque/soie-nuit.png"),
} as const;

/** Icône Android monochrome : le système la teinte lui-même. */
export const BLANC = "#FFFFFF";

/** La place du « S » sur le dessin de 1024 unités : au centre exact (fondateur,
 * 2026-12-24 ; il était 50 unités plus à gauche). La soie est cadrée de même
 * (CADRE, scripts/soie-marque.py), les films de l'app aussi (assets/marque/eau). */
export const S = { cx: 512, cy: 512, hauteur: 640 } as const;

/** Part du dessin où les plis s'effacent, avant le bord, quand la soie est posée
 * sur un autre fond que le sien (démarrage, Android) : aucune coupure visible. */
export const FONDU = 0.34;

/** Écart avec le fond (de 0 à 1) sous lequel la soie est tenue pour lisse. */
const CALME = 0.045;

/** Écran de démarrage : le fond de l'ouverture, nu. L'ouverture commence sur une eau
 * calme et vide, d'où sort le « S » (apps/mobile/src/components/opening.tsx) :
 * un logo déjà posé ici disparaîtrait avant de renaître. Expo exige une image :
 * elle est carrée et tout à fait transparente, 176 points de côté. */
export const DEMARRAGE = { cotePoints: 176 } as const;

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

/** Document SVG carré : dessin de 1024 unités, rendu à `cote` pixels ;
 * `echelle` réduit le dessin autour de son centre (icône Android). */
export function document(contenu: string, cote = 1024, echelle = 1): string {
  const cadre = echelle === 1 ? contenu : `<g transform="translate(512 512) scale(${echelle}) translate(-512 -512)">${contenu}</g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${cote}" height="${cote}" viewBox="0 0 1024 1024">${cadre}</svg>`;
}

/** Le « S » seul, sur fond transparent (1024 unités). */
export function sSeul(version: Version, cote = 1024, echelle = 1): string {
  return document(lettre(version.s, S.cx, S.cy, S.hauteur), cote, echelle);
}

/** Les plis seuls, sur fond transparent : ce qui, dans la soie, est plus sombre
 * ou plus clair que la soie au repos (les nuances du calme, sous `CALME`, ne
 * comptent pas). Reposés sur la couleur de la version, ils redonnent la soie ;
 * sur un autre fond, seuls les plis se voient. Ils s'effacent en rond avant le
 * bord ; la nuit, un pli qui s'éteint devient bronze, jamais gris. */
async function plis(nom: NomVersion): Promise<Buffer> {
  const { data, info } = await sharp(SOIE[nom]).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const cote = info.width;
  const fond = rvb(LOGO[nom].fond);
  const doux = (part: number) => {
    const borne = Math.max(0, Math.min(1, part));
    return borne * borne * (3 - 2 * borne);
  };
  const auCentre = (position: number) => Math.abs((position + 0.5) / cote - 0.5) * 2;
  const image = Buffer.alloc(cote * cote * 4);
  for (let i = 0; i < cote * cote; i++) {
    const loin = (auCentre(i % cote) ** 4 + auCentre(Math.floor(i / cote)) ** 4) ** 0.25;
    const reste = doux((1 - loin) / FONDU);
    // L'écart avec la soie au repos ; la nuit, le bleu puis le vert s'éteignent avant le rouge.
    const ecarts = fond.map((f, c) => (data[i * 3 + c]! - f) * (nom === "nuit" ? reste ** [1, 1.3, 1.6][c]! : reste));
    // La plus petite opacité qui, posée sur le fond, redonne la couleur de la soie.
    const opacite = Math.max(...ecarts.map((ecart, c) => (ecart > 0 ? ecart / (255 - fond[c]!) : -ecart / fond[c]!)));
    if (opacite === 0) continue;
    const couleur = ecarts.map((ecart, c) => Math.max(0, Math.min(255, fond[c]! + ecart / opacite)));
    couleur.forEach((canal, c) => (image[i * 4 + c] = Math.round(canal)));
    image[i * 4 + 3] = Math.round(opacite * doux((opacite - CALME) / CALME) * 255);
  }
  return sharp(image, { raw: { width: cote, height: cote, channels: 4 } }).png().toBuffer();
}

/** Ce qui peut changer d'une image à l'autre (voir `soie` et `plis`). */
export interface Rendu {
  cote?: number;
  echelle?: number;
  opaque: boolean;
}

/** La soie sans le « S », à sa taille exacte : pleine (`opaque`), ou ses plis
 * seuls sur fond transparent ; `echelle` réduit le dessin autour du centre. */
export async function soie(nom: NomVersion, { cote = 1024, echelle = 1, opaque }: Rendu): Promise<Buffer> {
  const dessin = Math.round((cote * echelle) / 2) * 2;
  const marge = (cote - dessin) / 2;
  const image = sharp(opaque ? SOIE[nom] : await plis(nom)).resize(dessin, dessin, { kernel: "lanczos3" });
  if (marge > 0) image.extend({ top: marge, bottom: marge, left: marge, right: marge, background: opaque ? LOGO[nom].fond : { r: 0, g: 0, b: 0, alpha: 0 } });
  return (opaque ? image.removeAlpha() : image).png({ compressionLevel: 9 }).toBuffer();
}

/** Le logo en PNG, à sa taille exacte ; `opaque` : avec son fond et sans couche de transparence (exigé par Apple). */
export async function image(nom: NomVersion, options: Rendu): Promise<Buffer> {
  const avecS = await sharp(await soie(nom, options))
    .composite([{ input: Buffer.from(sSeul(LOGO[nom], options.cote, options.echelle)) }])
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
 * les jours (sans « appearance »), puis la MÊME en mode sombre, écrite en
 * toutes lettres : sinon iOS assombrit l'icône à sa façon. Les icônes teintées,
 * coloriées par iOS, prennent toujours la nuit (« S » clair sur fond noir). La
 * clé SIMPLE du même nom (« fill », « image-name ») ne doit JAMAIS être écrite
 * à côté : Xcode ne lirait qu'elle, sans rien dire. */
function selonApparence<T>(valeur: (nom: NomVersion) => T) {
  return [{ value: valeur(ICONE) }, { appearance: "dark", value: valeur(ICONE) }, { appearance: "tinted", value: valeur("nuit") }];
}

/** `icon.json` de l'icône iPhone (Icon Composer, iOS 26). Deux calques plein
 * cadre : le « S », vectoriel, et dessous la soie, une image. Le verre (« Liquid Glass »),
 * le reflet, l'ombre d'Apple et la transparence sont désactivés : avec une
 * simple image, iOS 26 les ajoute d'office. Ne peut pas être essayé ici (il
 * faut Xcode) : voir BUILD-IPHONE.md, section 10. */
export function descriptionApple() {
  return {
    "fill-specializations": selonApparence((nom) => ({ solid: srgb(LOGO[nom].fond) })),
    groups: [
      {
        layers: [
          { glass: false, "image-name-specializations": selonApparence((nom) => `S-${nom}.svg`), name: "S" },
          { glass: false, "image-name-specializations": selonApparence((nom) => `Fond-${nom}.png`), name: "Fond" },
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
  for (const nom of new Set([ICONE, "nuit" as const])) {
    writeFileSync(join(dossier, "Assets", `S-${nom}.svg`), `${sSeul(LOGO[nom])}\n`);
    writeFileSync(join(dossier, "Assets", `Fond-${nom}.png`), await soie(nom, { opaque: true }));
  }
  writeFileSync(join(dossier, "icon.json"), `${JSON.stringify(descriptionApple(), null, 2)}\n`);
}

function verifierAppJson(): void {
  const app = JSON.parse(readFileSync(join(MOBILE, "app.json"), "utf8")) as {
    expo: { android: { adaptiveIcon: { backgroundColor: string } }; plugins: unknown[] };
  };
  if (app.expo.android.adaptiveIcon.backgroundColor !== LOGO[ICONE].fond) {
    throw new Error(`app.json : le fond de l'icône Android doit être celui du logo (${LOGO[ICONE].fond}).`);
  }
  const splash = app.expo.plugins.find((p): p is [string, { imageWidth: number }] => Array.isArray(p) && p[0] === "expo-splash-screen");
  if (!splash || splash[1].imageWidth !== DEMARRAGE.cotePoints) {
    throw new Error(`app.json : l'écran de démarrage doit avoir imageWidth = ${DEMARRAGE.cotePoints}.`);
  }
}

async function main(): Promise<void> {
  verifierAppJson();
  mkdirSync(DEMARRAGE_DIR, { recursive: true });
  // iPhone : format d'Apple, la même icône en mode clair et en mode sombre.
  await iconeApple(join(MARQUE_DIR, "Spotto.icon"));
  // Partout ailleurs : la même.
  writeFileSync(join(IMAGES, "icon.png"), await image(ICONE, { opaque: true }));
  // La même, en petit : celle que l'app montre à 48 points au plus (apps/mobile/src/components/app-icon.tsx).
  writeFileSync(join(IMAGES, "icon-petite.png"), await image(ICONE, { cote: 180, opaque: true }));
  writeFileSync(join(IMAGES, "favicon.png"), await image(ICONE, { cote: 48, opaque: true }));
  writeFileSync(join(SITE, "apple-touch-icon.png"), await image(ICONE, { cote: 180, opaque: true }));
  writeFileSync(join(SITE, "apercu.png"), await image(ICONE, { cote: 600, opaque: true }));
  // Écrans de démarrage : rien que le fond de l'ouverture (sa couleur vient d'app.json), à chaque échelle d'écran (×1, ×2, ×3).
  for (const [fois, suffixe] of [[1, ""], [2, "@2x"], [3, "@3x"]] as const) {
    const cote = DEMARRAGE.cotePoints * fois;
    const vide = await sharp({ create: { width: cote, height: cote, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png({ compressionLevel: 9 }).toBuffer();
    for (const fichier of ["image", "dark_image"]) writeFileSync(join(DEMARRAGE_DIR, `${fichier}${suffixe}.png`), vide);
  }
  // Android (icône adaptative) : le dessin dans la zone sûre, fond uni = couleur d'app.json ; et le « S » blanc, centré.
  writeFileSync(join(IMAGES, "android-icon-foreground.png"), await image(ICONE, { echelle: ANDROID, opaque: false }));
  await sharp(Buffer.from(document(lettre(BLANC, 512, 512, S.hauteur * ANDROID)))).png({ compressionLevel: 9 }).toFile(join(IMAGES, "android-icon-monochrome.png"));
  process.stdout.write("Images de la marque générées : marque/Spotto.icon, marque/demarrage/*.png, icon.png, icon-petite.png, favicon.png, android-icon-*.png, public/apple-touch-icon.png, public/apercu.png\n");
}

if (process.argv[1]?.endsWith("images-marque.ts")) {
  main().catch((error: unknown) => {
    console.error(`Erreur : ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}
