// Le mur du premier écran (components/welcome-wall.tsx) : trois colonnes de photos noir et blanc, toujours en mouvement.
// Ici, le calcul sans écran, lu par vitest : la taille des photos et des colonnes, leur ordre, leur vitesse, et le voile
// posé dessus. Aucun import de React Native ni de l'app.

/** Les tuiles du croquis : 114 × 162 points sur un écran de 390 (trois colonnes, 8 pt entre elles ; 16 pt des bords, la marge de la page). */
export const WALL_TILE_RATIO = 162 / 114;
const SIDE = 16;
const GAP = 8;

/** La vitesse du mur, en points par seconde : lente, on la remarque à peine (environ un tour de colonne par minute). */
export const WALL_SPEED = 16;
/** Chaque colonne a sa vitesse (une part de WALL_SPEED) : le mur ne bouge jamais d'un bloc. */
const COLUMN_PACE = [1, 0.8, 1.15] as const;
/** Les colonnes extérieures montent, celle du milieu descend. */
const COLUMN_UP = [true, false, true] as const;

/** Les photos de chaque colonne, dans l'ordre (des numéros dans la liste du composant) : six par colonne, dix-huit en tout,
 * jamais deux fois la même à l'écran ; une photo sombre suit une claire, et les sacs, chaussures et vêtements alternent. */
const PATTERNS = [
  [10, 0, 3, 1, 8, 17],
  [13, 2, 5, 12, 11, 14],
  [6, 4, 7, 9, 16, 15],
] as const;
/** La place de départ de chaque colonne, en part de tuile vers le haut : le bord de l'écran coupe les trois photos du haut à
 * des hauteurs différentes, comme un mur qui continue. */
const COLUMN_OFFSET = [0.62, 0.25, 0.42] as const;

export interface WallColumn {
  index: number;
  /** Les photos (numéros) d'un tour de colonne ; le composant l'écrit deux fois. */
  tiles: number[];
  /** La hauteur d'un tour (les tuiles et leurs écarts) : la colonne glisse de cette hauteur, puis recommence. */
  cycle: number;
  /** La durée d'un tour, en millisecondes. */
  durationMs: number;
  up: boolean;
  /** Le décalage de la colonne vers le haut. */
  offset: number;
}

/** Les colonnes d'un mur de `width` × `height` points. Un tour est toujours plus haut que le mur et le décalage de la colonne :
 * jamais de vide en bas, quelle que soit la hauteur de l'écran. Un tour compte des séries entières de six photos : à la
 * jointure de deux tours, jamais deux fois la même (tous les iPhone : une seule série). */
export function wallColumns(width: number, height: number, tintCount: number): { tileWidth: number; tileHeight: number; list: WallColumn[] } {
  const tileWidth = Math.max(1, (width - 2 * SIDE - 2 * GAP) / 3);
  const tileHeight = Math.round(tileWidth * WALL_TILE_RATIO);
  const step = tileHeight + GAP;
  const series = PATTERNS[0].length;
  const count = series * Math.max(1, Math.ceil((Math.max(0, height) + step * Math.max(...COLUMN_OFFSET)) / (step * series)));
  const list = PATTERNS.map((pattern, index) => {
    const cycle = count * step;
    return {
      index,
      tiles: Array.from({ length: count }, (_, i) => pattern[i % pattern.length]! % Math.max(1, tintCount)),
      cycle,
      durationMs: Math.round((cycle / (WALL_SPEED * COLUMN_PACE[index]!)) * 1000),
      up: COLUMN_UP[index]!,
      offset: -Math.round(step * COLUMN_OFFSET[index]!),
    };
  });
  return { tileWidth, tileHeight, list };
}

/** Où en était une colonne la dernière fois : `from` (0 à 1, une part de tour) à l'instant `at` ; `moving` : elle a
 * continué depuis, à sa vitesse. */
export interface WallMemory {
  from: number;
  at: number;
  moving: boolean;
}

/** Retour du fondateur sur le build 12 (22 décembre 2026 : « dès que je change de langue, ça se remet à 0, c'est pas
 * fluide ») : changer la langue (ou le thème) reconstruit tout l'écran, et le mur repartait du début. La part de tour où
 * reprendre : celle où la colonne se trouve à cet instant, comme si rien n'avait été reconstruit. Jamais vue : 0. */
export function wallPosition(memory: WallMemory | undefined, now: number, durationMs: number): number {
  if (!memory) return 0;
  const travelled = memory.moving && durationMs > 0 ? Math.max(0, now - memory.at) / durationMs : 0;
  return (memory.from + travelled) % 1;
}

/** Un arrêt du dégradé du voile : sa place (0 en haut, 1 en bas) et son opacité (1 : le fond, plein). */
export interface VeilStop {
  offset: number;
  opacity: number;
}
export type WallVeil = VeilStop[];

/** Le voile, version 6 : `light` sous l'heure et la batterie (au moins 4,5:1 pour l'heure sur les photos du mur : en
 * clair sur la plus noire 6,3:1, en sombre sur la plus claire 4,56:1), rien sur les photos, plein au-dessus du nom. Texte très grand (la page défile, le texte passe sur le mur) :
 * 96 % partout, le texte reste lisible où qu'il soit (R22). */
export const VEIL = { light: 0.6, dense: 0.96 } as const;
/** Sous l'heure, le voile s'efface sur cette hauteur. */
export const WALL_FADE = 32;
/** Au-dessus du nom, le mur se fond dans la page sur cette hauteur, en douceur (deux courbes, aucune ligne visible). */
const SOLID_FADE = 90;
const SOLID_STOPS = [
  [0, 0],
  [0.2, 0.08],
  [0.4, 0.3],
  [0.6, 0.62],
  [0.8, 0.9],
  [1, 1],
] as const;

/** Le voile d'un écran de `height` points. `clearFrom` : le bas de l'heure (0 : pas d'heure, comme sur le site) ;
 * `solidFrom` : un peu au-dessus du nom (le texte ne se pose que sur le fond plein) ; tous deux depuis le haut de l'écran.
 * `dense` : la page défile. Rien encore de mesuré, ou pas de place entre les deux : le voile presque plein. */
export function wallVeil({ height, clearFrom, solidFrom, dense }: { height: number; clearFrom: number; solidFrom: number; dense: boolean }): WallVeil {
  if (!(height > 0)) return [{ offset: 0, opacity: 1 }, { offset: 1, opacity: 1 }];
  const at = (y: number) => Math.min(1, Math.max(0, y / height));
  const top = Math.max(0, clearFrom);
  const light = top > 0 ? top + WALL_FADE : 0;
  if (dense || !(solidFrom - light >= WALL_FADE)) {
    return [
      { offset: 0, opacity: 1 },
      { offset: at(top), opacity: 1 },
      { offset: at(light), opacity: VEIL.dense },
      { offset: 1, opacity: VEIL.dense },
    ];
  }
  const mid = Math.max(light, solidFrom - SOLID_FADE);
  return [
    ...(top > 0
      ? [
          { offset: 0, opacity: VEIL.light },
          { offset: at(top), opacity: VEIL.light * 0.85 },
          { offset: at(top + WALL_FADE / 2), opacity: VEIL.light * 0.3 },
          { offset: at(light), opacity: 0 },
        ]
      : [{ offset: 0, opacity: 0 }]),
    ...SOLID_STOPS.map(([part, opacity]) => ({ offset: at(mid + (solidFrom - mid) * part), opacity })),
    { offset: 1, opacity: 1 },
  ];
}
