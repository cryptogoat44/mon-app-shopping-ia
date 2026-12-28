// L'eau du premier écran (choix du fondateur, 25 décembre 2026 : « Le S dans l'eau », de grandes vagues sur tout le haut) :
// où poser le film sur chaque iPhone. Le « S » reste au milieu de la place libre, entre la barre du haut et le nom ; les
// vagues vont d'un bord à l'autre et se fondent dans la page juste au-dessus du nom, qui ne se lit jamais sur elles.

/** Le film (assets/marque/eau/accueil-*), en points pour un écran de 390 de large : sa taille, le milieu du « S » posé, sa
 * demi-hauteur, et jusqu'où descendent les vagues sous ce milieu. À refaire si le film change. */
export const WATER = { width: 390, height: 880, letterY: 352.5, letterHalf: 71, reach: 211 } as const;

/** De l'air au-dessus et au-dessous du « S » ; en dessous, il ne se montre pas (texte très grand). */
const AIR = 16;
/** Le fondu des vagues au-dessus du nom : court quand elles s'arrêtent d'elles-mêmes, long sur un petit écran. */
const VEIL = { gap: 4, short: 12, long: 96 } as const;

export interface WaterPlace {
  left: number;
  top: number;
  width: number;
  height: number;
  /** Le voile de la couleur de la page : rien au-dessus de `veilFrom`, plein à partir de `veilTo`. */
  veilFrom: number;
  veilTo: number;
}

/** Mesures en points depuis le haut de l'écran. `maxWidth` : la largeur du contenu sur le site. Null : pas la place. */
export function waterPlace({ width, maxWidth = width, barBottom, nameTop }: { width: number; maxWidth?: number; barBottom: number; nameTop: number }): WaterPlace | null {
  const filmWidth = Math.min(width, maxWidth);
  const scale = filmWidth / WATER.width;
  if (!(filmWidth > 0) || nameTop - barBottom < 2 * (WATER.letterHalf * scale + AIR)) return null;
  // Trois points plus bas que le milieu exact : l'œil voit les vagues et le nom peser sous le « S ».
  const letterY = (barBottom + nameTop) / 2 + 3;
  // Jamais de vide au-dessus du film.
  const top = Math.min(0, letterY - WATER.letterY * scale);
  const overlap = letterY + WATER.reach * scale - nameTop;
  const veilTo = nameTop - VEIL.gap;
  const fade = Math.min(VEIL.long, Math.max(VEIL.short, VEIL.short + 1.5 * overlap));
  // Jamais sur le « S ».
  const veilFrom = Math.min(veilTo - VEIL.short, Math.max(veilTo - fade, letterY + WATER.letterHalf * scale));
  return { left: (width - filmWidth) / 2, top, width: filmWidth, height: WATER.height * scale, veilFrom, veilTo };
}

/** L'ouverture d'un membre connecté (« B », choisie par le fondateur le 27 décembre 2026) : le même film, posé en haut de l'écran,
 * d'un bord à l'autre ; il descend toujours plus bas que l'écran. Le nom se pose sous les vagues, à cette hauteur pour 390 de large. */
const OPENING_NAME_TOP = 588;

export function openingPlace(width: number): { height: number; nameTop: number } {
  const scale = width / WATER.width;
  return { height: WATER.height * scale, nameTop: OPENING_NAME_TOP * scale };
}
