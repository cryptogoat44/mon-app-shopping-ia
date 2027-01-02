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
// lien ne se distingue donc plus par sa couleur : il était souligné ; depuis
// le 16 décembre 2026 (décision du fondateur : plus aucun lien souligné), il
// est en demi-gras (`lienSouligne`, theme/accent.ts). Seule exception, le « + » de la barre du
// bas, aux couleurs du logo (`vertAnglais` et `dorure`, identiques dans les
// deux thèmes).
//
// Lot « noir, ivoire et bronze » (choix du fondateur, 25 décembre 2026) : ce qui agit est noir le jour, ivoire la nuit
// (`action`) ; le bronze du logo dit ce qui est nouveau et ce qui est à vous (`signe`, `signeMot`). Aucune autre couleur.

export interface Palette {
  porcelaine: string; // fond de toute l'app
  surface: string; // cartes, bandeaux, feuilles posés sur le fond
  plinthe: string; // fond derrière les pièces photographiées ; aussi le fond des champs de recherche (croquis 14, 15) : le texte qui s'y pose est `acierSurPlinthe` ou `acier`, tous deux AA
  encre: string; // texte principal ; aussi fond des éléments « pleins » (puces, bulles)
  acier: string; // texte secondaire (AA sur fond, surface et plinthe)
  acierSurPlinthe: string; // texte exceptionnel sur plinthe (AA)
  filet: string; // séparateurs, bordures fines
  vert: string; // l'accent (il n'est plus vert, le nom est resté) : action principale, liens (demi-gras, sans trait), marque « vérifié » ; même teinte que le texte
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
  flou: string; // teinte posée sur l'écran flouté derrière le menu d'un message (components/screen-blur.tsx) : le fond, à moitié transparent
  bulleLevee: string; // bulle reçue, soulevée au-dessus de l'écran flouté : la nuit, sa couleur de toujours s'y confondait (1,00:1)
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
  ombreDouce: string; // nouveau look : l'ombre légère sous une pastille posée sur une photo (la langue et « Aide » du premier écran)
  eau: string; // le fond de l'ouverture (et de l'écran de démarrage, app.json) : l'ivoire du logo en clair, le noir en sombre ; exactement la couleur que rend le film, pour qu'aucun carré ne se voie
  // L'accueil, la connexion et l'inscription (choix du fondateur, 25 décembre 2026) se posent sur ce fond-là
  // (lib/on-water.ts) ; leurs gris prennent la chaleur de l'ivoire.
  eauMot: string; // le nom SPOTTO : la couleur du « S » du logo
  eauAcier: string; // texte secondaire (AA sur eau)
  eauSurface: string; // la langue et « Aide », un champ
  eauPose: string; // le bouton gris, le bouton principal qui attend
  // Build 11 (point 4 des retours du build 10, décision du fondateur du 14 décembre 2026) : en thème sombre, un
  // interrupteur allumé paraissait parfois tout blanc (curseur blanc d'iOS sur la piste ivoire : 1,1:1).
  interrupteur: string; // piste d'un interrupteur allumé, sous un curseur toujours blanc (theme/accent.ts) : l'accent en clair, un gris moyen en sombre
  pisteEteinte: string; // version 6 : piste d'un interrupteur éteint, telle qu'on la voit (le filet était trop pâle)
  pisteEteinteIos: string; // la même sur iPhone : iOS pose son gris translucide par-dessus, le total donne `pisteEteinte`
  // Croquis 56 « Le petit message » (validé par le fondateur le 16 décembre 2026) : le message court (lib/toast-context.tsx)
  // est une petite capsule sombre dans les deux thèmes, texte clair (`surNuit`), comme sur iPhone ; plus la grande
  // pilule blanche. Pleine (pas de verre : R15), un filet clair à peine visible pour la détacher du fond sombre.
  capsule: string; // fond du message court : sombre dans les deux thèmes
  capsuleFilet: string; // le bord fin de la capsule
  pose: string;
  poseBloc: string; // version 6 : ce qui se pose SUR un bloc (bouton gris, champ, case sans image) : `pose` le jour ; la nuit, un cran plus clair, sinon il se perd dans le bloc
  // Ce qui agit (bouton principal, « Coller », envoyer) : le noir et l'ivoire du logo, exactement ceux de l'image de soie
  // posée au bout des grands boutons (components/button.tsx).
  action: string; // fond du bouton principal
  surAction: string; // texte ou icône posé dessus
  // Le bronze du logo : ce qui est nouveau et ce qui est à vous (gardé, aimé, une baisse, l'onglet ouvert) ; jamais pour
  // une erreur. Ce qui signale du nouveau est ivoire et tourne au bronze (demande du fondateur, 23 décembre 2026).
  signe: string; // fond d'une petite pastille (badge, cloche allumée) et le bout bronze du dégradé d'un avis
  surSigne: string; // texte ou icône posé dessus, sur tout le dégradé
  signeMot: string; // une icône, un mot ou un trait seul, posé sur le fond ; plus clair la nuit, pour s'y lire
  signeFonce: string; // le bronze d'un rond plein posé sur une photo, le même le jour et la nuit : un signe ivoire s'y lit (components/verified-mark.tsx)
  avisIvoire: string; // le bout ivoire du dégradé d'un avis (components/notice-fill.tsx) ; la marque d'un achat vérifié
  pointClair: string; // un point sans rien d'écrit dessus : le même dégradé, plus soutenu, sinon son bout ivoire se perd
  pointFonce: string;
  disque: string;
  surDisque: string;
  bulle: string;
  surBulle: string;
  fondGroupes: string; // version 6 : derrière les blocs blancs des Réglages, seulement là
  lisere: string; // version 6 : le trait très fin posé PAR-DESSUS une photo (garde ses coins quand elle est blanche ; components/photo-edge.tsx)
}

export const lightPalette: Palette = {
  porcelaine: "#FBFAF7",
  surface: "#FFFFFE",
  plinthe: "#F2F1EE",
  encre: "#161615", // 16,3:1 sur porcelaine
  // Charte d'homogénéité (R22, 16 décembre 2026) : un 255e plus sombre que #6E6E73 (invisible à l'œil) pour passer
  // AA sur la plinthe aussi (4,48 → 4,55:1), où 17 textes secondaires et textes d'attente se posent (approfondir/echelles.md).
  acier: "#656460", // 5,0:1 sur porcelaine, 5,1:1 sur surface, 4,55:1 sur plinthe
  acierSurPlinthe: "#57564F", // 6,4:1 sur plinthe
  filet: "#E6E5E1",
  vert: "#161615", // l'encre : 16,3:1 sur porcelaine
  blanc: "#FFFFFE", // 16,8:1 sur l'accent
  surImage: "#FFFFFF",
  danger: "#A83C25", // 6,1:1 ; un cran plus sombre qu'avant (#B3432B), pour se lire aussi sur l'ivoire (eau : 5,0:1)
  erreur: "#A83C25",
  nuit: "#0F0F0E",
  surNuit: "#F4F2EE", // 16,6:1 sur nuit
  brume: "#A7A6A1", // 7,6:1 sur nuit
  nuitCadre: "#1B1B1A",
  nuitFilet: "#3B3B38",
  lueur: "rgba(255,255,255,0.85)",
  voile: "rgba(20,19,18,0.35)",
  flou: "rgba(251, 250, 247, 0.6)", // porcelaine
  bulleLevee: "#F2F1EE", // plinthe : elle se voit déjà
  // 0,62 dans les deux thèmes (analyse « échelles » du 16 décembre 2026, R22) : le texte clair d'une pastille posée
  // sur une photo blanche (pire cas) passe de 4,1:1 à 5,2:1 (surImage) et de 3,7:1 à 4,6:1 (surNuit).
  voileImage: "rgba(20,19,18,0.62)",
  inactif: "#E6E5E1",
  surInactif: "#57564F", // 5,5:1 sur inactif
  vertAnglais: "#004225", // 11,2:1 sur porcelaine
  dorure: "#D4AF37", // 5,5:1 sur vertAnglais
  barre: "rgba(255, 255, 254, 0.95)", // la surface #FFFFFF à 94 %
  barreVerre: "rgba(255, 255, 255, 0.8)", // la surface #FFFFFF à 80 %
  barreReflet: "rgba(255, 255, 255, 0.95)",
  barreOmbre: "rgba(20, 19, 18, 0.05)", // nuit à 5 % : la barre flotte à peine
  ombre: "#161615", // l'encre, comme avant
  ombreDouce: "rgba(15, 15, 14, 0.08)",
  eau: "#EEE4CA",
  eauMot: "#0F0F0E", // 15,1:1 sur eau
  eauAcier: "#5F5B50", // 5,4:1 sur eau
  eauSurface: "#F7F0DF",
  eauPose: "#DED5BC", // encre dessus : 12,4:1
  interrupteur: "#161615", // l'accent (encre) : 16,8:1 sous le curseur blanc, 12,4:1 sur la piste éteinte
  pisteEteinte: "#D6D5D0",
  pisteEteinteIos: "#E8E7E2", // sous les 16 % de gris d'iOS : #D6D5D3
  capsule: "#232322", // surNuit dessus : 13,8:1
  capsuleFilet: "rgba(244, 242, 238, 0.1)",
  pose: "#ECEBE7", // fond d'un bouton secondaire, d'une pastille au repos
  poseBloc: "#ECEBE7",
  action: "#0F0F0E",
  surAction: "#F3E8D0", // 15,8:1 sur action
  signe: "#B98558",
  surSigne: "#161615", // 5,7:1 sur signe, 13,6:1 sur avisIvoire
  signeMot: "#8A5A34", // 5,6:1 sur porcelaine, 5,1:1 sur plinthe
  signeFonce: "#8A5A34", // avisIvoire dessus : 4,4:1
  avisIvoire: "#F0DDBD",
  pointClair: "#B98558",
  pointFonce: "#8A5A34",
  disque: "rgba(255, 255, 254, 0.94)", // petit disque clair posé sur une photo
  surDisque: "#161615",
  bulle: "#161615", // message envoyé
  surBulle: "#FFFFFE",
  fondGroupes: "#F4F4F2",
  lisere: "rgba(22, 22, 21, 0.07)",
};

export const darkPalette: Palette = {
  porcelaine: "#0F0F0E",
  surface: "#1A1A19",
  plinthe: "#1D1D1C",
  encre: "#F4F3EF", // 16,6:1 sur porcelaine, 15,2:1 sur surface
  acier: "#A7A6A1", // 7,6:1
  acierSurPlinthe: "#B2B1AB", // 7,3:1 sur plinthe
  filet: "#2D2D2B",
  vert: "#F4F3EF", // l'ivoire (comme encre) : 16,6:1 sur porcelaine, 15,2:1 sur surface
  blanc: "#0F0F0E", // 16,6:1 sur l'accent et sur encre
  surImage: "#FFFFFF",
  danger: "#E8917B", // 7,8:1
  erreur: "#E8917B",
  nuit: "#0F0F0E",
  surNuit: "#F4F2EE",
  brume: "#A7A6A1",
  nuitCadre: "#1B1B1A",
  nuitFilet: "#3B3B38",
  lueur: "rgba(255,255,255,0.85)",
  voile: "rgba(0,0,0,0.6)",
  flou: "rgba(15, 15, 14, 0.55)", // porcelaine
  bulleLevee: "#2D2D2B", // un cran plus clair que plinthe
  voileImage: "rgba(20,19,18,0.62)",
  inactif: "#2D2D2B",
  surInactif: "#B2B1AB", // 5,9:1 sur inactif
  vertAnglais: "#004225", // le cercle doré le détache du fond (8,8:1 sur porcelaine)
  dorure: "#D4AF37", // 5,5:1 sur vertAnglais
  barre: "rgba(26, 26, 25, 0.95)", // la surface #1E1C1A à 94 %
  barreVerre: "rgba(26, 26, 25, 0.8)", // la surface #1E1C1A à 80 %
  barreReflet: "rgba(244, 242, 238, 0.2)", // l'ivoire (encre) à 20 %
  barreOmbre: "rgba(0, 0, 0, 0.25)",
  ombre: "#000000", // une ombre, jamais un halo (le fond, lui, n'est jamais un noir pur)
  ombreDouce: "rgba(0, 0, 0, 0.30)",
  eau: "#0F0F0F",
  eauMot: "#EFE2C6", // 14,9:1 sur eau
  eauAcier: "#A7A6A1", // 7,9:1 sur eau
  eauSurface: "#1B1B1A",
  eauPose: "#242423", // encre dessus : 14:1
  interrupteur: "#8E8E8B", // gris neutre (version 6 : plus de brun) : 3,3:1 sous le curseur blanc, 3,4:1 sur la piste éteinte, au moins 3,2:1 sur celle d'iOS
  pisteEteinte: "#3B3B38",
  pisteEteinteIos: "#1E1E1B", // sous les 32 % de gris d'iOS : #3B3B3B
  capsule: "#2A2A28", // la capsule du croquis 56, plus claire que le fond (porcelaine) ; surNuit dessus : 12,8:1
  capsuleFilet: "rgba(244, 242, 238, 0.12)",
  pose: "#262624",
  poseBloc: "#31312E", // 1,33:1 sur surface ; encre dessus 11,7:1, acier 5,3:1
  action: "#EEE4CA",
  surAction: "#0F0F0E", // 15,2:1 sur action
  signe: "#B98558",
  surSigne: "#161615",
  signeMot: "#C9986B", // 7,5:1 sur porcelaine
  signeFonce: "#8A5A34",
  avisIvoire: "#F6E3C2",
  pointClair: "#D9AF82",
  pointFonce: "#B98558",
  disque: "rgba(20, 20, 19, 0.82)",
  surDisque: "#F4F3EF",
  bulle: "#3A3A37",
  surBulle: "#F4F3EF",
  fondGroupes: "#0F0F0E",
  lisere: "rgba(244, 243, 239, 0.04)",
};

export type ColorScheme = "light" | "dark";

// Photo de profil par défaut : les initiales à l'encre sur un gris neutre, le jour comme la nuit. Quatre gris par thème,
// du même rang ; celui d'un compte ne change jamais (lib/avatar-look.ts, tiré de son identifiant).
export const avatarBackgrounds: Readonly<Record<ColorScheme, readonly string[]>> = {
  light: ["#E8E7E2", "#DFDDD7", "#E3E1DA", "#DAD9D3"],
  dark: ["#2D2D2B", "#363633", "#31312E", "#3B3B38"],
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

/** Lit les couleurs d'un thème choisi, le temps d'un calcul immédiat (la feuille de style d'une scène toujours sombre :
 * theme/themed-styles.ts, `stylesIn`) ; le thème actif revient aussitôt, même si le calcul échoue. */
export function readInScheme<T>(scheme: ColorScheme, read: () => T): T {
  const before = activeScheme;
  setActiveScheme(scheme);
  try {
    return read();
  } finally {
    setActiveScheme(before);
  }
}

/** Couleurs du thème actif : chaque lecture renvoie la valeur du thème en
 * cours (les usages existants « color.xxx » n'ont pas à changer). */
export const color: Readonly<Palette> = new Proxy({} as Palette, {
  get: (_target, key: string) => activePalette[key as keyof Palette],
});

// Cinq tailles maximum, comme validé dans les maquettes — plus deux : `button` et `label`.
// Charte d'homogénéité (décision du fondateur du 16 décembre 2026 : « une application homogène, élégante… ») :
// R9 et les croquis 25 à 28, validés le même jour, écrivent les boutons, les lignes des feuilles et des Réglages
// et le titre de la barre d'un écran poussé en 16 pt demi-gras. Avant, le code mettait 17 (body) ou 15.
// R21 (aucune taille hors des jetons) : les petits libellés de 12 pt des croquis validés (libellés de la rangée
// d'actions du croquis 10, pastilles posées sur une photo des croquis 39 à 52, ligne du jour et « Vu » de la
// conversation, ligne des conditions du croquis 16) prennent `label` ; avant, chaque écran écrivait 11,5, 12 ou
// `font.caption - 1`.
export const font = {
  display: 26, // titre d'un écran principal, nom d'utilisateur (version 6)
  part: 20, // titre d'une partie, nom d'une grande pièce, les deux titres du Fil (version 6)
  title: 23, // le parcours de Spotter (titres, nom de la pièce) et l'écran du lecteur, comme avant
  body: 17, // texte courant (police système)
  button: 16, // boutons (R9), lignes des feuilles et des Réglages, titre de la barre d'un écran poussé (croquis 25 à 28)
  secondary: 15, // texte secondaire (police système, Acier)
  caption: 13, // légendes, prix (police système, Acier)
  label: 12, // petits libellés : rangée d'actions, pastille sur une photo, mention discrète (croquis 10, 16, 39 à 52)
} as const;

// Hauteurs de ligne de la police du téléphone, une par taille (relevé des croquis 1 à 28, approfondir/echelles.md) :
// la police éditoriale garde les siennes (serifLineHeight, plus bas). Pour tout nouveau texte ; les anciens passent
// à ces valeurs écran par écran.
export const lineHeight = {
  body: 22,
  button: 21,
  secondary: 21,
  caption: 18,
  label: 17, // croquis 16 : la ligne des conditions, 12 sur 17
} as const;

// Graisses : trois seulement (le 700 des croquis devient 600, le 500 sert à la police éditoriale et aux surtitres).
export const weight = {
  regular: "400",
  medium: "500",
  semibold: "600",
} as const;

export const space = {
  xs: 4,
  sm: 8,
  cell: 12, // version 6 : entre deux éléments d'une bande
  md: 16,
  page: 16, // marge à gauche et à droite de tous les écrans : celle de l'app d'avant (version 7 ; 20 coupait « En stock »)
  lg: 24,
  section: 28, // version 6 : au-dessus d'une partie, entre deux rangées d'une grille, entre deux groupes
  xl: 32,
  xxl: 48,
} as const;

export const radius = {
  sm: 4, // bulles, verdict, squelettes — plus les pièces (voir piece, thumb)
  md: 10, // de petits blocs d'avant la version 6 (« Coller », une ligne de la carte Instagram) ; plus les boutons
  button: 26, // boutons : une capsule (version 6)
  lg: 20, // feuilles (sheets) — coins hauts uniquement
  full: 999, // pastilles, avatar
  // Pièces, direction « Écrin » (retours du build 3, 26 novembre 2026) :
  // coins doux, en courbe continue sur iPhone (borderCurve: "continuous").
  piece: 14, // vidéo, grandes images des pièces (grande carte, fiches, look)
  // L'écran du lecteur lit ces deux-là : ils gardent leur valeur d'avant la version 6 (vignette de la carte du moment,
  // encadré de la vidéo). Ailleurs : `tile`, `tileSmall`, `vignette`, `photo`.
  thumb: 10,
  card: 12,
  field: 26, // champ de saisie et de recherche : une capsule (version 6)
  // Version 6 : un rayon par rôle.
  vignette: 8, // petite image dans une ligne (40 à 56 pt)
  tile: 14, // photo d'une grille à deux colonnes, affiche, couverture de collection
  tileSmall: 12, // photo d'une grille à trois colonnes
  photo: 18, // grande photo (résultat, fiche, fil) et blocs des Réglages
  bubble: 20, // bulle et photo d'une conversation
} as const;

// Dimensions communes des contrôles (2026-10-15) : zone tactile minimale
// (charte, règle 7), poignée des feuilles, boutons radio, largeur maximale du
// contenu sur grand écran.
export const size = {
  touchTarget: 44,
  sheetHandle: { width: 36, height: 5 },
  radio: { diameter: 22, border: 2 },
  contentMaxWidth: 480,
  // Charte d'homogénéité (16 décembre 2026) : hauteurs MINIMALES (minHeight ; le texte agrandi les fait grandir, R20).
  button: 50, // bouton principal ou secondaire (R9)
  buttonCompact: 36, // bouton compact des lignes (« Suivre », « Message » : croquis 25) ; 44 pt sous le doigt
  field: 52, // champ de saisie (R8)
  settingsRow: 48, // ligne de Réglages (croquis 28)
  sheetRow: 56, // ligne d'une feuille (croquis 27)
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
  display: 38,
  part: 30,
  title: 34, // le parcours de Spotter et l'écran du lecteur
  body: 25,
} as const;

// Grands titres (taille « display ») : resserrés d'un demi-point. Bodoni Moda
// est un peu plus large que Newsreader ; ainsi « Mot de passe oublié » tient
// encore sur une ligne d'un iPhone de 375 points de large, comme avant.
export const serifDisplayLetterSpacing = -0.3;
