// Les deux étages du lecteur (components/found-floor.tsx) : la logique sans écran, testée (tests/onglet-sous-le-lecteur.test.ts).

/** Le lecteur ne défile plus sous le doigt : seulement quand tout ce qu'il montre tient à l'écran, qu'il est à sa place et que
 * rien n'est entouré (la question, elle, peut être longue). Sinon (très grand texte, petit iPhone, message en plus), il défile
 * comme avant : aucune ligne n'est jamais hors d'atteinte. VoiceOver garde toujours le défilement. */
export function foldLocked({ height, fold, atTop, circled, screenReader }: { height: number; fold: number; atTop: boolean; circled: boolean; screenReader: boolean }): boolean {
  if (circled || screenReader || !atTop) return false;
  return height > 0 && fold > 0 && fold <= height + 1;
}

/** L'onglet dit « 9 pièces, déjà trouvées » (27 décembre 2026). Quand la place manque (texte agrandi, écran étroit ou zoomé), ses
 * vignettes laissent la leur aux mots, pour que « Ouvrir dans Instagram » reste entier à côté : c'est la largeur de l'écran,
 * rapportée à la taille du texte, qui le dit. Aux tailles d'accessibilité, l'onglet passe dessous et les retrouve. */
const THUMBS_FROM_WIDTH = 345;

export function tabThumbs(screen: { width: number; fontScale: number }, wrapped: boolean): number {
  return wrapped || screen.width / screen.fontScale >= THUMBS_FROM_WIDTH ? 2 : 0;
}

/** Tirer la page du dessous vers le bas, d'au moins ceci, ramène au lecteur. */
const PULL_TO_GO_UP = 64;

export function pulledUp(offsetY: number): boolean {
  return offsetY <= -PULL_TO_GO_UP;
}
