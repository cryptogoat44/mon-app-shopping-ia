// Tokens validés dans les maquettes Claude Design du projet "Spotto"
// (https://claude.ai/design — projet "Spotto"). Deux palettes (lot 3) :
// claire, et sombre dans l'esprit « chambre noire » de la planche B du
// Lot S (docs/lot-s-design/) — brun très profond et chaud, jamais de noir
// pur. Contrastes WCAG AA vérifiés pour chaque texte dans les deux thèmes
// (voir docs/journal-decisions.md, lot 3).
//
// Lot « couleurs et logo » (validé par le fondateur, 25 novembre 2026) :
// « Noir et ivoire ». Plus aucune couleur d'accent dans l'app : l'accent
// (jeton `vert`, nom gardé) est l'encre en clair et l'ivoire en sombre. Un
// lien ne se distingue donc plus par sa couleur : il est souligné
// (`lienSouligne`, theme/accent.ts). Seule exception, le « + » de la barre du
// bas, aux couleurs du logo (`vertAnglais` et `dorure`, identiques dans les
// deux thèmes).

export interface Palette {
  porcelaine: string; // fond de toute l'app
  surface: string; // cartes, bandeaux, feuilles posés sur le fond
  plinthe: string; // fond derrière les pièces photographiées uniquement — ne porte jamais de texte
  encre: string; // texte principal ; aussi fond des éléments « pleins » (puces, bulles)
  acier: string; // texte secondaire (AA sur fond et surface)
  acierSurPlinthe: string; // texte exceptionnel sur plinthe (AA)
  filet: string; // séparateurs, bordures fines
  vert: string; // l'accent (il n'est plus vert, le nom est resté) : action principale, liens (soulignés), marque « vérifié » ; même teinte que le texte
  blanc: string; // texte ou icône posé sur un élément plein (accent ou encre)
  surImage: string; // texte ou icône posé sur une PHOTO : toujours clair
  danger: string; // actions destructrices uniquement
  erreur: string; // messages d'erreur uniquement (même teinte que danger, rôle distinct)
  nuit: string; // fond de l'écran d'attente du Spotter (sombre dans les deux thèmes)
  surNuit: string; // texte principal sur nuit
  brume: string; // texte secondaire sur nuit
  nuitCadre: string; // cadre de l'image sur nuit
  nuitFilet: string; // bordures et étapes à venir sur nuit
  lueur: string; // ligne de balayage de l'analyse (sur nuit)
  voile: string; // fond assombri derrière une feuille ou un menu
  voileImage: string; // voile posé sur une photo (hors de la zone entourée, badges)
  inactif: string; // fond d'un bouton plein désactivé
  surInactif: string; // texte d'un bouton désactivé (AA sur inactif)
  vertAnglais: string; // marque : disque du « + » de la barre du bas (vert british racing du logo), identique dans les deux thèmes
  dorure: string; // marque : cercle fin et signe du « + » de la barre du bas (or du logo), identique dans les deux thèmes
  barre: string; // fond de la barre du bas flottante : la surface à 94 %, très très légèrement translucide (retours du build 3, point 5 ; réglable entre 0,90 et 0,96)
  // Build 11 (décision du fondateur du 14 décembre 2026, croquis « Barre en verre ») : la barre du bas en verre, sur
  // un iPhone sous iOS 26 et sans « Réduire la transparence » (ailleurs, `barre` reste).
  barreVerre: string; // teinte posée sur le verre : la surface à 80 %, pour que les icônes gardent 3:1 même sur une photo noire ou blanche (réglable entre 0,79 et 0,94 ; le croquis montrait 0,58)
  barreReflet: string; // le bord du haut du verre, 1 point plus clair (la matière du verre)
  barreOmbre: string; // l'ombre douce sous la barre en verre
  // Build 11 (après la revue) : le menu en verre et le message soulevé avaient une ombre à l'encre, ivoire en sombre :
  // un halo clair sur le voile au lieu d'une ombre.
  ombre: string; // couleur d'une ombre portée (shadowColor, avec son opacité) : l'encre en clair, le noir en sombre
  // Build 11 (point 4 des retours du build 10, décision du fondateur du 14 décembre 2026) : en thème sombre, un
  // interrupteur allumé paraissait parfois tout blanc (curseur blanc d'iOS sur la piste ivoire : 1,1:1).
  interrupteur: string; // piste d'un interrupteur allumé, sous un curseur toujours blanc (theme/accent.ts) : l'accent en clair, une pierre moyenne en sombre
}

export const lightPalette: Palette = {
  porcelaine: "#FBFBFA",
  surface: "#FFFFFF",
  plinthe: "#F1F1EE",
  encre: "#1D1D1F", // 16,3:1 sur porcelaine
  acier: "#6E6E73", // 4,9:1
  acierSurPlinthe: "#57575C", // 6,4:1 sur plinthe
  filet: "#E4E4E0",
  vert: "#1D1D1F", // l'encre : 16,3:1 sur porcelaine
  blanc: "#FFFFFF", // 16,8:1 sur l'accent
  surImage: "#FFFFFF",
  danger: "#B3432B", // 5,4:1
  erreur: "#B3432B",
  nuit: "#141312",
  surNuit: "#F4F2EE", // 16,6:1 sur nuit
  brume: "#A9A6A0", // 7,6:1 sur nuit
  nuitCadre: "#1E1C1A",
  nuitFilet: "#4A4744",
  lueur: "rgba(255,255,255,0.85)",
  voile: "rgba(20,19,18,0.35)",
  voileImage: "rgba(20,19,18,0.55)",
  inactif: "#E4E4E0",
  surInactif: "#57575C", // 5,5:1 sur inactif
  vertAnglais: "#004225", // 11,2:1 sur porcelaine
  dorure: "#D4AF37", // 5,5:1 sur vertAnglais
  barre: "rgba(255, 255, 255, 0.94)", // la surface #FFFFFF à 94 %
  barreVerre: "rgba(255, 255, 255, 0.8)", // la surface #FFFFFF à 80 %
  barreReflet: "rgba(255, 255, 255, 0.95)",
  barreOmbre: "rgba(20, 19, 18, 0.12)", // nuit à 12 %
  ombre: "#1D1D1F", // l'encre, comme avant
  interrupteur: "#1D1D1F", // l'accent (encre) : 16,8:1 sous le curseur blanc, 13:1 sur la piste éteinte
};

export const darkPalette: Palette = {
  porcelaine: "#141312",
  surface: "#1E1C1A",
  plinthe: "#24221F",
  encre: "#F4F2EE", // 16,6:1 sur porcelaine, 15,2:1 sur surface
  acier: "#A9A6A0", // 7,6:1
  acierSurPlinthe: "#B3AFA8", // 7,3:1 sur plinthe
  filet: "#35322F",
  vert: "#F4F2EE", // l'ivoire (comme encre) : 16,6:1 sur porcelaine, 15,2:1 sur surface
  blanc: "#141312", // 16,6:1 sur l'accent et sur encre
  surImage: "#FFFFFF",
  danger: "#E8917B", // 7,8:1
  erreur: "#E8917B",
  nuit: "#141312",
  surNuit: "#F4F2EE",
  brume: "#A9A6A0",
  nuitCadre: "#1E1C1A",
  nuitFilet: "#4A4744",
  lueur: "rgba(255,255,255,0.85)",
  voile: "rgba(0,0,0,0.6)",
  voileImage: "rgba(20,19,18,0.6)",
  inactif: "#35322F",
  surInactif: "#B3AFA8", // 5,9:1 sur inactif
  vertAnglais: "#004225", // le cercle doré le détache du fond (8,8:1 sur porcelaine)
  dorure: "#D4AF37", // 5,5:1 sur vertAnglais
  barre: "rgba(30, 28, 26, 0.94)", // la surface #1E1C1A à 94 %
  barreVerre: "rgba(30, 28, 26, 0.8)", // la surface #1E1C1A à 80 %
  barreReflet: "rgba(244, 242, 238, 0.2)", // l'ivoire (encre) à 20 %
  barreOmbre: "rgba(0, 0, 0, 0.45)",
  ombre: "#000000", // une ombre, jamais un halo (le fond, lui, n'est jamais un noir pur)
  interrupteur: "#918D87", // pierre : 3,3:1 sous le curseur blanc, 3,9:1 sur la piste éteinte (filet), au moins 3,2:1 sur celle d'iOS
};

export type ColorScheme = "light" | "dark";

// Photo de profil par défaut (lot « profil et icône des réglages ») : les
// initiales sur une couleur stable, tirée de l'identifiant du compte
// (lib/avatar-look.ts). Huit teintes sourdes de la famille de la palette —
// vert british racing en clair et lavande sourde en sombre (lot « couleurs
// et logo » : plus de vert clair à l'écran), brique (proche de `danger`),
// acier, olive, ardoise, prune, camel, et pétrole foncé en clair mais bois de
// rose en sombre (le pétrole clair, un bleu-vert pâle, se lisait comme le
// vert clair écarté par le fondateur) —, déclinées pour chaque thème au même
// rang. Initiales écrites en `blanc` du thème (blanc en clair, brun très
// profond en sombre) : au moins 6:1 partout (tests/avatar-look.test.ts).
export const avatarBackgrounds: Readonly<Record<ColorScheme, readonly string[]>> = {
  light: ["#004225", "#A1412C", "#57575C", "#5B5A2C", "#3E5266", "#6A3F57", "#855A2E", "#2F5D62"],
  dark: ["#B1A8D0", "#E8917B", "#B3AFA8", "#C8C38A", "#A7BBCF", "#D4A7BE", "#D8B48A", "#C4948C"],
};

let activePalette: Palette = lightPalette;
let activeScheme: ColorScheme = "light";

/** Change la palette active (appelé par ThemeProvider). */
export function setActiveScheme(scheme: ColorScheme): void {
  activeScheme = scheme;
  activePalette = scheme === "dark" ? darkPalette : lightPalette;
}

export function getActiveScheme(): ColorScheme {
  return activeScheme;
}

/** Couleurs du thème actif : chaque lecture renvoie la valeur du thème en
 * cours (les usages existants « color.xxx » n'ont pas à changer). */
export const color: Readonly<Palette> = new Proxy({} as Palette, {
  get: (_target, key: string) => activePalette[key as keyof Palette],
});

// Cinq tailles maximum, comme validé dans les maquettes.
export const font = {
  display: 34, // nom de l'app (écran Bienvenue), grands titres
  title: 23, // titres de sous-écrans (police éditoriale)
  body: 17, // texte courant (police système)
  secondary: 15, // texte secondaire (police système, Acier)
  caption: 13, // légendes, prix (police système, Acier)
} as const;

export const space = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24, // padding horizontal standard des écrans
  xl: 32,
  xxl: 48,
} as const;

export const radius = {
  sm: 4, // bulles, verdict, squelettes — plus les pièces (voir piece, pieceGrid, pieceThumb)
  md: 10, // boutons
  lg: 16, // feuilles (sheets) — coins hauts uniquement
  full: 999, // pastilles, avatar
  // Pièces, direction « Écrin » (retours du build 3, 26 novembre 2026) :
  // coins doux, en courbe continue sur iPhone (borderCurve: "continuous").
  piece: 14, // vidéo, grandes images des pièces (grande carte, fiches, look)
  pieceGrid: 10, // tuiles des grilles (100 à 300 pt)
  pieceThumb: 6, // vignettes de moins de 100 pt
} as const;

// Dimensions communes des contrôles (2026-10-15) : zone tactile minimale
// (charte, règle 7), poignée des feuilles, boutons radio, largeur maximale du
// contenu sur grand écran.
export const size = {
  touchTarget: 44,
  sheetHandle: { width: 36, height: 5 },
  radio: { diameter: 22, border: 2 },
  contentMaxWidth: 480,
} as const;

// Police éditoriale serif (nom de l'app, titres, noms de pièces) : Bodoni Moda
// Medium, choisie par le fondateur le 2026-11-17 à la place de Newsreader.
// Chargée via expo-font — voir src/theme/fonts.ts. SIL Open Font License.
// Petits textes, prix et boutons restent dans la police du téléphone.
export const serifFont = "BodoniModa_500Medium";

// Hauteur de ligne de la police éditoriale, pour chaque taille où elle sert.
// À donner à CHAQUE texte écrit avec elle (tests/police.test.ts le vérifie).
// Sans réglage, Bodoni Moda réserve 1,525 fois la taille du texte (Newsreader :
// 1 fois) et chaque titre repousserait ce qui le suit. Mais jamais moins de
// 1,448 fois la taille : sur une ligne plus serrée, l'iPhone cale le texte en
// bas et coupe ce qui dépasse en haut — l'accent d'une capitale (« Écharpe »,
// « Élodie »). La police réserve 0,4 fois la taille sous la ligne d'écriture ;
// sa plus haute capitale monte à 1,048 fois la taille au-dessus : « İ » (un
// prénom ou une marque turcs), plus haut que « É » (0,985) et « Å » (1,02).
// Noms de membres, de collections et de pièces s'écrivent avec cette police.
export const serifLineHeight = {
  display: 50,
  title: 34,
  body: 25,
} as const;

// Grands titres (taille « display ») : resserrés d'un demi-point. Bodoni Moda
// est un peu plus large que Newsreader ; ainsi « Mot de passe oublié » tient
// encore sur une ligne d'un iPhone de 375 points de large, comme avant.
export const serifDisplayLetterSpacing = -0.5;
