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

/** Durée du fondu de l'originale par-dessus la vignette (millisecondes). */
export const HD_FADE_MS = 180;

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
// serveur l'a donnée ; sinon selon HERO_UNFILLED_PHOTO. Une petite image
// n'est jamais agrandie au-delà d'un point d'écran par pixel de l'image
// (sinon elle devient floue en grand).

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
/** Grandes images seulement : au plus ce nombre de points d'écran par pixel de l'image (1 = une vignette de 260 px ne dépasse pas 260 pt). */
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
 * seulement si remplir ne dépasse pas HERO_MAX_POINTS_PER_PIXEL. */
export function fillsTile(natural: Dimensions | null, frame: Dimensions, variant: PieceTileVariant): boolean {
  if (!known(natural)) return false;
  const frameRatio = frame.width > 0 && frame.height > 0 ? frame.width / frame.height : TILE_RATIO;
  const relative = natural.width / natural.height / frameRatio;
  const gap = Math.abs(relative - 1);
  if (variant === "grid") return gap <= (relative >= 1 ? GRID_WIDE_FILL_TOLERANCE : GRID_TALL_FILL_TOLERANCE);
  if (gap > FILL_TOLERANCE) return false;
  // Remplir (comme cover) agrandit l'image du plus grand des deux rapports.
  const scale = Math.max(frame.width / natural.width, frame.height / natural.height);
  return scale <= HERO_MAX_POINTS_PER_PIXEL;
}

/** Taille d'affichage, en points : tient dans le cadre (comme contain). Grille : toujours le plus grand possible dans le cadre. Grande image : jamais plus de HERO_MAX_POINTS_PER_PIXEL point par pixel de l'image. Dimensions inconnues ou nulles : le cadre. */
export function honestSize(natural: Dimensions | null, frame: Dimensions, variant: PieceTileVariant): Dimensions {
  if (!known(natural)) return { width: frame.width, height: frame.height };
  const contain = Math.min(frame.width / natural.width, frame.height / natural.height);
  const scale = variant === "hero" ? Math.min(contain, HERO_MAX_POINTS_PER_PIXEL) : contain;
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
export function edgeColorApplies(natural: Dimensions | null, frame: Dimensions, variant: PieceTileVariant): boolean {
  if (variant === "grid" || !known(natural) || !(frame.width > 0) || !(frame.height > 0)) return true;
  const shown = honestSize(natural, frame, variant);
  return Math.abs(shown.width - frame.width) < 1 || Math.abs(shown.height - frame.height) < 1;
}

// Retours du build 4 (lot « photos sans bandes ») : le cadrage, décidé par
// des règles pures ; la tuile ne fait que le dessiner.

/** Grande image, photo qui ne remplit pas le cadre dans les tolérances et
 * dont la couleur unie des bords n'est pas connue. « crop » (par défaut,
 * cohérent avec « Écrin », la pièce remplit son cadre) : la photo est
 * recadrée au centre pour remplir — sauf si cela l'agrandissait au-delà
 * d'un point par pixel (vignette en attendant la grande image : elle reste
 * alors entière, le temps que la grande image arrive). « whole » : la photo
 * est montrée entière, centrée, sur le fond neutre de la tuile (une marge
 * unie et nette, jamais étirée), coins arrondis. Le fondateur choisit sur
 * captures. */
export type HeroUnfilledPhoto = "crop" | "whole";
export const HERO_UNFILLED_PHOTO: HeroUnfilledPhoto = "crop";

/** Comment une photo est posée dans sa tuile.
 * « fill » : remplit la tuile, recadrée au centre (cover).
 * « whole-on-color » : entière, centrée, sur la couleur unie `color` de ses bords (aucun raccord visible).
 * « whole-on-tile » : entière, centrée, sur le fond neutre de la tuile, coins arrondis. */
export type PieceFraming = { kind: "fill" } | { kind: "whole-on-color"; color: string } | { kind: "whole-on-tile" };

/** Grilles : toujours remplir, quel que soit le format de la photo et
 * qu'une couleur de fond soit connue ou non (aucun paramètre : rien ne
 * peut faire changer ce cadrage). */
export function gridFraming(): PieceFraming {
  return { kind: "fill" };
}

/** Grande image. `edgeColor` : la couleur des bords connue AU PREMIER
 * AFFICHAGE de l'image (la tuile la garde : une couleur arrivée plus tard
 * par la relecture ne fait pas sauter l'image). Taille ou cadre encore
 * inconnus : « fill » n'est pas décidé, la tuile garde la photo contenue
 * (null). */
export function heroFraming(natural: Dimensions | null, frame: Dimensions, edgeColor: string | null | undefined, unfilled: HeroUnfilledPhoto = HERO_UNFILLED_PHOTO): PieceFraming | null {
  if (!known(natural) || !(frame.width > 0) || !(frame.height > 0)) return null;
  if (fillsTile(natural, frame, "hero")) return { kind: "fill" };
  const color = edgeColorApplies(natural, frame, "hero") ? edgeBackground(edgeColor) : null;
  if (color) return { kind: "whole-on-color", color };
  if (unfilled === "crop" && Math.max(frame.width / natural.width, frame.height / natural.height) <= HERO_MAX_POINTS_PER_PIXEL) return { kind: "fill" };
  return { kind: "whole-on-tile" };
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
