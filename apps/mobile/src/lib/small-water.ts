import { ACCESSIBILITY_TEXT_SCALE_FROM } from "./text-fit";

// « Le petit S » de la connexion et de l'inscription (choix du fondateur, 25 décembre 2026) : le « S » de l'accueil, plus
// petit, en haut au milieu, derrière la barre ; ses vagues se fondent dans la page avant les bords et avant le titre. La page
// descend d'autant.

/** Le film (assets/marque/eau/petit-*), en points : sa taille, et la demi-hauteur du « S », posé en son milieu. */
export const SMALL_WATER = { width: 220, height: 203, letterHalf: 40 } as const;

/** Du petit iPhone (SE) à un iPhone courant : la taille, le milieu du « S » sous le haut de la zone sûre, l'air entre la
 * barre du retour et le titre. Moins l'écran est haut, moins l'eau en prend : « Se connecter » reste au-dessus du clavier
 * ouvert, comme avant. */
const SHORT = { room: 690, scale: 0.62, letterY: 20, titleGap: 16 } as const;
const TALL = { room: 790, scale: 1, letterY: 33, titleGap: 64 } as const;
/** Sans encoche ni zone sûre (le site) : le « S » n'est pas coupé par le haut. */
const TOP_AIR = 10;

export interface SmallWaterPlace {
  left: number;
  top: number;
  width: number;
  height: number;
  /** L'air entre la barre du retour et le titre. */
  titleGap: number;
}

/** Mesures de l'écran en points ; `top` : la zone sûre du haut. Null au très grand texte : la place est pour les mots. */
export function smallWaterPlace({ width, height, top, fontScale }: { width: number; height: number; top: number; fontScale: number }): SmallWaterPlace | null {
  if (!(width > 0) || fontScale >= ACCESSIBILITY_TEXT_SCALE_FROM) return null;
  const share = Math.min(1, Math.max(0, (height - top - SHORT.room) / (TALL.room - SHORT.room)));
  const between = (name: "scale" | "letterY" | "titleGap") => SHORT[name] + (TALL[name] - SHORT[name]) * share;
  const scale = between("scale");
  const letterY = between("letterY");
  const lower = Math.max(0, SMALL_WATER.letterHalf * scale + TOP_AIR - top - letterY);
  const filmWidth = SMALL_WATER.width * scale;
  const filmHeight = SMALL_WATER.height * scale;
  return { left: (width - filmWidth) / 2, top: top + letterY + lower - filmHeight / 2, width: filmWidth, height: filmHeight, titleGap: between("titleGap") + lower };
}
