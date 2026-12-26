// Ordre des images d'une proposition selon la taille de sa case (lot
// résultats lisibles). Une petite case (grilles des résultats, récentes,
// Envies, Vault) charge d'abord la vignette légère de Google : télécharger
// l'image d'origine du marchand pour une case de 100 points laissait les
// cases grises en 4G. La grande carte et les fiches chargent d'abord
// l'originale, nette en grand. L'autre image ne sert qu'en repli, en cas
// d'erreur. Logique pure, testée.
//
// Carte des résultats (« card », grille « Autres propositions » et
// compléments) : chargement en deux temps (demande du fondateur, 17 novembre
// 2026 — la vignette de Google, agrandie dans ces cartes plus grandes, était
// floue) : la vignette s'affiche tout de suite, puis l'originale la remplace
// dès qu'elle est arrivée ; si le marchand la bloque, la vignette reste.
//
// Retours du build 2 (24 novembre 2026, « la qualité est très mauvaise quand
// je reviens dans ma wishlist ») : la grande carte et les fiches (« large »)
// passent aussi en deux temps (plus de cadre vide pendant le chargement), et
// les grilles des Envies et du Vault aussi (« card », lot Envies et images ;
// la grille des résultats reste en « small », pour la 4G). Partout en deux
// temps, l'originale ne remplace la vignette que si elle n'est pas plus
// étroite qu'elle : certains marchands donnent une « originale » plus petite
// que la vignette de Google (lib/wishShare.ts du serveur) ; on garde alors la
// plus nette des deux, jamais la plus petite (keepHdImage, twoStepLayers).

import { duration } from "../theme/motion";
/** « small » : case d'une grille ; « card » : carte des résultats (deux
 * temps) ; « large » : grande carte, fiche. */
export type PieceImageSize = "small" | "card" | "large";

/** Carte des résultats, grande carte, fiche : la vignette à montrer d'abord et l'originale qui la
 * remplacera, quand les deux existent et diffèrent ; sinon null (une seule
 * image, chargée comme dans une petite case). */
export function twoStepSources(size: PieceImageSize, hdUri: string | null | undefined, thumbUri: string | null | undefined): { thumb: string; hd: string } | null {
  if (size === "small" || !hdUri || !thumbUri || hdUri === thumbUri) return null;
  return { thumb: thumbUri, hd: hdUri };
}

/** Adresses à essayer, dans l'ordre, sans adresse vide ni doublon (une même
 * adresse en échec n'est jamais redemandée). */
export function imageSources(size: PieceImageSize, hdUri: string | null | undefined, thumbUri: string | null | undefined): string[] {
  const ordered = size === "large" ? [hdUri, thumbUri] : [thumbUri, hdUri];
  return ordered.filter((uri, position): uri is string => Boolean(uri) && ordered.indexOf(uri) === position);
}

/** L'image à afficher après `errors` échecs ; null quand toutes ont échoué :
 * le fond de la case reste, sans nouvel essai. */
export function imageAfterErrors(sources: readonly string[], errors: number): string | null {
  return sources[errors] ?? null;
}

/** L'originale arrivée remplace-t-elle la vignette ? Non seulement quand les
 * deux largeurs réelles sont connues et que l'originale est plus étroite ;
 * une largeur inconnue (0, absente) ne retire jamais l'originale. */
export function keepHdImage(hdWidth: number | null | undefined, thumbWidth: number | null | undefined): boolean {
  if (!hdWidth || !thumbWidth || hdWidth <= 0 || thumbWidth <= 0) return true;
  return hdWidth >= thumbWidth;
}

/** État du chargement en deux temps : l'originale (en cours, arrivée avec sa
 * largeur, en échec) et la vignette (arrivée avec sa largeur, en échec). */
export interface TwoStepState {
  hd: "loading" | "loaded" | "failed";
  hdWidth: number | null;
  thumbLoaded: boolean;
  thumbWidth: number | null;
  thumbFailed: boolean;
  /** false tant que l'originale arrivée apparaît en fondu (HD_FADE_MS) :
   * la vignette reste dessous, sinon le fond opaque de la tuile se verrait
   * un instant (lot « vitrine »). Absent : fondu terminé. */
  hdFaded?: boolean;
}

/** Durée du fondu de l'originale par-dessus la vignette (millisecondes) : le fondu court commun (theme/motion.ts). */
export const HD_FADE_MS = duration.quick;

/** Ce qui est affiché. L'originale reste par-dessus sauf en échec ou plus
 * étroite que la vignette. La vignette est retirée seulement quand
 * l'originale arrivée est gardée ET que la vignette est réglée (arrivée ou en
 * échec) : avant, on ne pourrait plus comparer les deux largeurs. Et
 * seulement une fois le fondu de l'originale fini (hdFaded). */
export function twoStepLayers(state: TwoStepState): { showThumb: boolean; showHd: boolean } {
  const showHd = state.hd !== "failed" && !(state.hd === "loaded" && !keepHdImage(state.hdWidth, state.thumbWidth));
  const thumbSettled = state.thumbLoaded || state.thumbFailed;
  const showThumb = !state.thumbFailed && !(showHd && state.hd === "loaded" && thumbSettled && state.hdFaded !== false);
  return { showThumb, showHd };
}

// Fluidité de Spotter (26 décembre 2026, « l'application manque de fluidité sur l'onglet spotter […] quand on descend dans
// les récemment spotté ») : sur l'iPhone, expo-image réduit une image plus grande que sa case sur le fil qui dessine
// l'écran (ImageView.swift, processImage), au moment où elle arrive, donc en plein défilement ; l'originale d'une boutique
// fait souvent plusieurs milliers de pixels. `enforceEarlyResizing` la fait réduire pendant sa lecture, hors de ce fil, mais
// en la faisant TENIR dans la vue : dans une case 4:5 qu'elle doit remplir, une photo carrée y perdrait de sa netteté. La vue
// de l'originale prend donc la forme de la photo, assez grande pour couvrir la case, qui coupe ce qui dépasse : mêmes
// pixels à l'écran, même recadrage au centre.

/** Deux formes assez proches pour que rien ne se voie (2 %). */
export function sameShape(a: { width: number; height: number } | null, b: { width: number; height: number } | null): boolean {
  if (!a || !b) return false;
  const ratio = (a.width * b.height) / (a.height * b.width);
  return ratio > 0.98 && ratio < 1.02;
}

/** La forme qui donne sa place à l'originale : celle de la vignette, connue la première ; l'originale arrivée ne la change
 * que si elle est vraiment d'une autre forme (jamais pour un pixel d'arrondi : elle serait relue sans fin). Sans forme
 * connue au départ, aucune : l'originale remplit la case comme avant. */
export function hdShape(current: { width: number; height: number } | null, arrived: { width: number; height: number } | null): { width: number; height: number } | null {
  return current && arrived && !sameShape(current, arrived) ? arrived : current;
}

/** Une vignette qui n'arrive pas : l'originale est demandée quand même, au bout de ce délai (millisecondes). */
export const HD_ALONE_MS = 1500;

/** La place d'une photo de cette forme qui couvre une case de forme `frameRatio` (largeur / hauteur), en parts de la case,
 * centrée ; rien n'est mesuré. */
export function coverBox(photo: { width: number; height: number }, frameRatio: number): { left: `${number}%`; top: `${number}%`; width: `${number}%`; height: `${number}%` } {
  const wider = photo.width / photo.height / frameRatio;
  const width = Math.max(1, wider) * 100;
  const height = Math.max(1, 1 / wider) * 100;
  return { left: `${(100 - width) / 2}%`, top: `${(100 - height) / 2}%`, width: `${width}%`, height: `${height}%` };
}

// Tuile de pièce « Écrin » (retours du build 3, 26 novembre 2026,
// components/piece-tile.tsx) : la même tuile 4:5 partout.
// Retours du build 4 (29 novembre 2026, lot « photos sans bandes ») : plus
// rien n'est jamais étiré (les « bords prolongés » sont retirés : traînées
// floues et fines lignes autour des photos, captures 02, 12, 14 et 15).
// Grilles : la photo remplit TOUJOURS sa case, recadrée au centre, quel que
// soit son format (gridFraming) : le cadrage d'une tuile de grille ne dépend
// de rien d'autre, il ne change jamais sous les yeux du membre.
// Grande image (heroFraming) : remplie quand le recadrage reste dans les
// tolérances ; sinon entière sur la couleur unie de ses bords quand le
// serveur l'a donnée ; sinon selon HERO_UNFILLED_PHOTO (« whole » : entière
// dans un passe-partout du fond de la carte). Une image seule n'est jamais
// agrandie au-delà d'un point d'écran par pixel (sinon elle devient floue en
// grand) ; une vignette qu'une originale plus nette va remplacer prend déjà
// la place de l'originale. Le cadrage est décidé UNE fois, au premier
// affichage (heroFirstSight) : il ne change jamais sous les yeux du membre.

/** Ratio largeur / hauteur de toute tuile de pièce. */
export const TILE_RATIO = 4 / 5;
/** Écart de ratio en dessous duquel la photo remplit la tuile (12 %), dans les
 * deux sens : grandes images (jamais recadrées au-delà). */
export const FILL_TOLERANCE = 0.12;
/** Grilles, photo PLUS LARGE que la tuile : jusqu'à un carré (écart 25 %), elle
 * remplit la tuile, rognée de 10 % au plus de chaque côté (les pièces sont
 * centrées, les côtés sont du fond) — règle « recadrée » des maquettes Écrin
 * (lot « fidélité aux maquettes ») ; jamais pour une grande image. */
export const GRID_WIDE_FILL_TOLERANCE = 0.26;
/** Grilles, photo PLUS HAUTE que la tuile : 12 % seulement (une photo 3:4
 * remplit ; une photo en pied 2:3, écart 17 %, reste entière) : ni la tête
 * ni les pieds ne sont coupés. */
export const GRID_TALL_FILL_TOLERANCE = FILL_TOLERANCE;
/** Grandes images seulement : au plus ce nombre de points d'écran par pixel de l'image (1 = une vignette de 260 px ne dépasse pas 260 pt),
 * quand aucune image plus nette ne doit la remplacer. */
export const HERO_MAX_POINTS_PER_PIXEL = 1;

export type PieceTileVariant = "hero" | "grid";

type Dimensions = { width: number; height: number };

function known(natural: Dimensions | null | undefined): natural is Dimensions {
  return Boolean(natural) && Number.isFinite(natural!.width) && Number.isFinite(natural!.height) && natural!.width > 0 && natural!.height > 0;
}

/** La photo remplit-elle la tuile ? L'écart se mesure au ratio du cadre réel
 * (4:5 tant que le cadre n'est pas mesuré ; carré pour la grande image du
 * Résultat). Grille : selon le ratio SEUL (jamais selon une couleur de fond
 * connue ou non, pour que le cadrage d'une tuile ne change pas après son
 * affichage) — GRID_WIDE_FILL_TOLERANCE (26 %) pour une photo plus large que
 * le cadre, GRID_TALL_FILL_TOLERANCE (12 %) pour une photo plus haute.
 * Grande image : FILL_TOLERANCE (12 %) dans les deux sens et, en plus,
 * seulement si remplir ne dépasse pas `maxPointsPerPixel`
 * (HERO_MAX_POINTS_PER_PIXEL ; Infinity quand une image plus nette va
 * remplacer celle-ci : heroFraming). */
export function fillsTile(natural: Dimensions | null, frame: Dimensions, variant: PieceTileVariant, maxPointsPerPixel: number = HERO_MAX_POINTS_PER_PIXEL): boolean {
  if (!known(natural)) return false;
  const frameRatio = frame.width > 0 && frame.height > 0 ? frame.width / frame.height : TILE_RATIO;
  const relative = natural.width / natural.height / frameRatio;
  const gap = Math.abs(relative - 1);
  if (variant === "grid") return gap <= (relative >= 1 ? GRID_WIDE_FILL_TOLERANCE : GRID_TALL_FILL_TOLERANCE);
  if (gap > FILL_TOLERANCE) return false;
  // Remplir (comme cover) agrandit l'image du plus grand des deux rapports.
  const scale = Math.max(frame.width / natural.width, frame.height / natural.height);
  return scale <= maxPointsPerPixel;
}

/** Taille d'affichage, en points : tient dans le cadre (comme contain). Grille : toujours le plus grand possible dans le cadre. Grande image : jamais plus de `maxPointsPerPixel` (HERO_MAX_POINTS_PER_PIXEL par défaut) point par pixel de l'image. Dimensions inconnues ou nulles : le cadre. */
export function honestSize(natural: Dimensions | null, frame: Dimensions, variant: PieceTileVariant, maxPointsPerPixel: number = HERO_MAX_POINTS_PER_PIXEL): Dimensions {
  if (!known(natural)) return { width: frame.width, height: frame.height };
  const contain = Math.min(frame.width / natural.width, frame.height / natural.height);
  const scale = variant === "hero" ? Math.min(contain, maxPointsPerPixel) : contain;
  return { width: natural.width * scale, height: natural.height * scale };
}

/** Couleur de fond donnée par le serveur (lot 9) : "#RRGGBB" seulement, sinon null. */
export function edgeBackground(value: string | null | undefined): string | null {
  return typeof value === "string" && /^#[0-9A-Fa-f]{6}$/.test(value) ? value : null;
}

/** Lot « couleur des bords » : le serveur ne mesure que les deux bords où une
 * photo contenue dans la tuile 4:5 laisse des bandes ; il suppose qu'elle
 * touche les deux autres côtés. Le fond uni ne vaut donc que si la photo
 * affichée touche le cadre sur un axe : toujours en grille, et en grande
 * image seulement quand la règle d'un point par pixel ne la réduit pas en
 * une petite boîte centrée (marges sur les quatre côtés, dont deux que le
 * serveur n'a pas mesurées).
 * Taille ou cadre encore inconnus : oui. */
export function edgeColorApplies(natural: Dimensions | null, frame: Dimensions, variant: PieceTileVariant, maxPointsPerPixel: number = HERO_MAX_POINTS_PER_PIXEL): boolean {
  if (variant === "grid" || !known(natural) || !(frame.width > 0) || !(frame.height > 0)) return true;
  const shown = honestSize(natural, frame, variant, maxPointsPerPixel);
  return Math.abs(shown.width - frame.width) < 1 || Math.abs(shown.height - frame.height) < 1;
}

// Retours du build 4 (lot « photos sans bandes ») : le cadrage, décidé par
// des règles pures ; la tuile ne fait que le dessiner.

/** Grande image, photo qui ne remplit pas le cadre dans les tolérances et
 * dont la couleur unie des bords n'est pas connue. « whole » (par défaut :
 * choix du fondateur sur l'image de comparaison, 29 novembre 2026, « je
 * préfère la deuxième version, la entière ») : la photo est montrée entière,
 * centrée dans un passe-partout (une marge unie et nette du fond neutre de la
 * carte, HERO_WHOLE_INSET tout autour, jamais rien d'étiré ni de coupé),
 * coins arrondis. « crop » (ancienne valeur par défaut, gardée et testée) :
 * la photo est recadrée au centre pour remplir — sauf si cela agrandissait
 * l'image au-delà d'un point par pixel alors qu'aucune image plus nette ne
 * doit arriver (elle reste alors entière). */
export type HeroUnfilledPhoto = "crop" | "whole";
export const HERO_UNFILLED_PHOTO: HeroUnfilledPhoto = "whole";

/** Photo entière sur le fond neutre (« whole-on-tile ») : marge minimale, en
 * points, entre la photo et chaque bord de la carte. La photo ne touche
 * jamais le bord : la marge se lit comme un passe-partout voulu, pas comme
 * une bande restée vide. */
export const HERO_WHOLE_INSET = 12;

/** Comment une photo est posée dans sa tuile.
 * « fill » : remplit la tuile, recadrée au centre (cover).
 * « whole-on-color » : entière, centrée, sur la couleur unie `color` de ses bords (aucun raccord visible).
 * « whole-on-tile » : entière, centrée dans un passe-partout du fond neutre de la tuile, coins arrondis. */
export type PieceFraming = { kind: "fill" } | { kind: "whole-on-color"; color: string } | { kind: "whole-on-tile" };

/** Grilles : toujours remplir, quel que soit le format de la photo et
 * qu'une couleur de fond soit connue ou non (aucun paramètre : rien ne
 * peut faire changer ce cadrage). */
export function gridFraming(): PieceFraming {
  return { kind: "fill" };
}

/** Ce que la grande image montre : un cadrage de heroFraming, ou « contain »
 * (filet de secours sans couleur connue : la photo paraît contenue quand
 * elle s'est chargée sans donner sa taille, ou au bout de
 * HERO_REVEAL_FALLBACK_MS, components/piece-tile.tsx). Filet avec la couleur
 * des bords connue : « whole-on-color » sans taille (`natural` null), la
 * photo contenue en plein cadre sur cette couleur. */
export type HeroShown = PieceFraming | { kind: "contain" };

/** La décision UNIQUE d'une grande image (une par image affichée, `key`) :
 * ce qui était connu quand la photo a pu paraître pour la première fois (la
 * taille de la première image arrivée, vignette ou originale en cache, le
 * cadre, la couleur des bords connue à cet instant, une originale annoncée ou
 * non) et le cadrage qui en découle (`shown`). `natural` : null quand la
 * photo a paru par le filet de secours, sans taille connue. */
export type HeroFirstSight = { key: string; natural: Dimensions | null; color: string | null; sharperComing: boolean; shown: HeroShown; reframed?: true };

/** Retours du build 5 (demande 11, capture 12 : la ceinture petite au milieu d'un grand cadre gris) : la SEULE
 * retouche de la règle « une décision par image ». Une photo montrée petite (un point par pixel, aucune image plus
 * nette annoncée) dont une image plus grande finit de charger après coup (l'originale, ou l'image principale vérifiée
 * par notre serveur, components/piece-gallery.tsx) prend sa vraie place UNE fois, en douceur ; puis plus rien ne
 * bouge. À `false` : la règle d'avant, la photo reste à sa première place. */
export const HERO_SHARPER_REFRAME: boolean = true;

/** Une seule règle (relectures des tours 1 à 3 : chaque correction partielle
 * ouvrait un nouvel ordre d'événements où la photo sautait) : la photo reste
 * cachée tant que rien n'est décidé ; la décision est prise au PREMIER des
 * deux moments, taille ET cadre connus (cadrage de heroFraming) ou filet de
 * secours (`timedOut` : image chargée sans taille, ou dernier recours du
 * minuteur ; « contain », ou entière sur la couleur des bords si elle est
 * déjà connue) ; elle est ensuite rendue telle
 * quelle tant que la même image reste (même `key`) : ni l'originale qui
 * remplace la vignette, ni une originale ou une couleur apportées plus tard
 * par la relecture, ni une taille arrivée après le filet ne la changent.
 * Une autre image (autre pièce, ligne de liste réutilisée) repart de zéro. */
export function heroFirstSight(
  previous: HeroFirstSight | null,
  key: string,
  natural: Dimensions | null,
  frame: Dimensions,
  edgeColor: string | null | undefined,
  sharperComing: boolean,
  timedOut: boolean,
  unfilled: HeroUnfilledPhoto = HERO_UNFILLED_PHOTO,
  reframeOnce: boolean = HERO_SHARPER_REFRAME,
): HeroFirstSight | null {
  if (previous && previous.key === key) return reframeOnce ? sharperReframe(previous, natural, frame, unfilled) : previous;
  const color = edgeBackground(edgeColor);
  const framing = heroFraming(natural, frame, color, unfilled, sharperComing);
  if (framing && known(natural)) return { key, natural: { width: natural.width, height: natural.height }, color, sharperComing, shown: framing };
  // Filet : la photo paraît en plein cadre, contenue ; sur la couleur unie de ses bords si le serveur l'a déjà donnée
  // (contenue en plein cadre, elle touche toujours le cadre sur un axe : la condition d'edgeColorApplies), jamais
  // en bandes du fond neutre quand cette couleur est connue.
  if (!timedOut) return null;
  return { key, natural: null, color, sharperComing, shown: color ? { kind: "whole-on-color", color } : { kind: "contain" } };
}

/** HERO_SHARPER_REFRAME : la décision déjà prise, ou, une seule fois, la même décision refaite avec la taille d'une
 * image plus grande arrivée après — seulement quand la photo avait paru limitée à un point par pixel (aucune image plus
 * nette annoncée, cadrage autre que « remplie ») et que la nouvelle image est plus grande dans les deux sens. Jamais
 * après le filet de secours (taille inconnue), jamais deux fois. */
function sharperReframe(previous: HeroFirstSight, natural: Dimensions | null, frame: Dimensions, unfilled: HeroUnfilledPhoto): HeroFirstSight {
  if (previous.reframed || previous.sharperComing || !previous.natural || previous.shown.kind === "fill" || !known(natural)) return previous;
  if (!(natural.width > previous.natural.width && natural.height > previous.natural.height)) return previous;
  const framing = heroFraming(natural, frame, previous.color, unfilled, false);
  if (!framing) return previous;
  return { ...previous, natural: { width: natural.width, height: natural.height }, shown: framing, reframed: true };
}

/** Limite d'agrandissement de la grande image : un point par pixel, sauf
 * quand une image plus nette va remplacer celle-ci (`sharperComing` :
 * chargement en deux temps, twoStepSources) — la vignette prend alors déjà
 * le cadrage et la place de l'originale (un peu douce le temps qu'elle
 * arrive) : rien ne change de forme ni de taille quand l'originale paraît. */
function heroMaxPointsPerPixel(sharperComing: boolean): number {
  return sharperComing ? Number.POSITIVE_INFINITY : HERO_MAX_POINTS_PER_PIXEL;
}

/** Grande image. `natural` et `edgeColor` : ceux du PREMIER affichage
 * (heroFirstSight). `sharperComing` : une originale plus nette doit
 * remplacer la vignette (même photo, même format) ; le cadrage ne dépend
 * alors que du format de la photo, jamais de la résolution de la vignette.
 * Taille ou cadre encore inconnus : rien n'est décidé (null ; la tuile
 * n'affiche pas encore la photo). */
export function heroFraming(natural: Dimensions | null, frame: Dimensions, edgeColor: string | null | undefined, unfilled: HeroUnfilledPhoto = HERO_UNFILLED_PHOTO, sharperComing = false): PieceFraming | null {
  if (!known(natural) || !(frame.width > 0) || !(frame.height > 0)) return null;
  const maxPoints = heroMaxPointsPerPixel(sharperComing);
  if (fillsTile(natural, frame, "hero", maxPoints)) return { kind: "fill" };
  const color = edgeColorApplies(natural, frame, "hero", maxPoints) ? edgeBackground(edgeColor) : null;
  if (color) return { kind: "whole-on-color", color };
  if (unfilled === "crop" && Math.max(frame.width / natural.width, frame.height / natural.height) <= maxPoints) return { kind: "fill" };
  return { kind: "whole-on-tile" };
}

/** Boîte de la photo entière d'une grande image, au pixel près : sur sa
 * couleur unie, aussi grande que le cadre le permet ; sur le fond neutre,
 * dans le passe-partout (HERO_WHOLE_INSET de chaque côté). Jamais plus d'un
 * point par pixel, sauf quand une image plus nette doit arriver. */
export function heroPhotoBox(natural: Dimensions, frame: Dimensions, framing: PieceFraming, pixelRatio: number, sharperComing = false): { left: number; top: number; width: number; height: number } {
  const inset = framing.kind === "whole-on-tile" ? HERO_WHOLE_INSET : 0;
  const inner = { width: Math.max(0, frame.width - 2 * inset), height: Math.max(0, frame.height - 2 * inset) };
  return photoBox(honestSize(natural, inner, "hero", heroMaxPointsPerPixel(sharperComing)), frame, pixelRatio);
}

/** Boîte de la photo entière, centrée, posée au pixel près de l'écran
 * (`pixelRatio` : PixelRatio.get()) : ses quatre bords tombent sur des
 * pixels entiers, jamais sur un demi-pixel où la photo se mélangerait à ce
 * qu'il y a dessous (fine ligne de la capture 14). */
export function photoBox(shown: Dimensions, frame: Dimensions, pixelRatio: number): { left: number; top: number; width: number; height: number } {
  const ratio = Number.isFinite(pixelRatio) && pixelRatio > 0 ? pixelRatio : 1;
  const snap = (value: number) => Math.round(value * ratio) / ratio;
  const left = snap((frame.width - shown.width) / 2);
  const top = snap((frame.height - shown.height) / 2);
  return { left, top, width: snap(left + shown.width) - left, height: snap(top + shown.height) - top };
}
