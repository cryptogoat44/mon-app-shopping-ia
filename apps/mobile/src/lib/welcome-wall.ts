// Le mur du premier écran (components/welcome-wall.tsx ; croquis 55 « Écran d'accueil », piste C, validée par le
// fondateur le 16 décembre 2026 en version simple : des tuiles unies, gris, noir et blanc, toujours en mouvement).
// Ici, le calcul sans écran, lu par vitest : la taille des tuiles et des colonnes, leurs teintes, leur vitesse, et le
// voile posé dessus. Aucun import de React Native ni de l'app.

/** Les tuiles du croquis : 114 × 162 points sur un écran de 390 (trois colonnes, 8 pt entre elles ; version 6 : 20 pt des bords). */
export const WALL_TILE_RATIO = 162 / 114;
const SIDE = 20;
const GAP = 8;

/** La vitesse du mur, en points par seconde : lente, on la remarque à peine (environ un tour de colonne par minute). */
export const WALL_SPEED = 16;
/** Chaque colonne a sa vitesse (une part de WALL_SPEED) : le mur ne bouge jamais d'un bloc. */
const COLUMN_PACE = [1, 0.8, 1.15] as const;
/** Les colonnes extérieures montent, celle du milieu descend (le croquis la décale aussi d'un quart de tuile). */
const COLUMN_UP = [true, false, true] as const;

/** Les teintes de chaque colonne, dans l'ordre (des numéros dans la liste des teintes du composant), choisies pour que
 * deux tuiles voisines, dans une colonne comme d'une colonne à l'autre, n'aient jamais la même. */
const PATTERNS = [
  [0, 3, 1, 5, 2, 4],
  [2, 5, 0, 4, 3, 1],
  [4, 1, 3, 0, 5, 2],
] as const;

export interface WallColumn {
  index: number;
  /** Les teintes (numéros) d'un tour de colonne ; le composant l'écrit deux fois. */
  tiles: number[];
  /** La hauteur d'un tour (les tuiles et leurs écarts) : la colonne glisse de cette hauteur, puis recommence. */
  cycle: number;
  /** La durée d'un tour, en millisecondes. */
  durationMs: number;
  up: boolean;
  /** Le décalage de la colonne vers le haut (la colonne du milieu, comme le croquis). */
  offset: number;
}

/** Les colonnes d'un mur de `width` × `height` points. Un tour est toujours plus haut que le mur (plus une tuile, pour
 * le décalage du milieu) : jamais de vide en bas, quelle que soit la hauteur de l'écran. */
export function wallColumns(width: number, height: number, tintCount: number): { tileWidth: number; tileHeight: number; list: WallColumn[] } {
  const tileWidth = Math.max(1, (width - 2 * SIDE - 2 * GAP) / 3);
  const tileHeight = Math.round(tileWidth * WALL_TILE_RATIO);
  const step = tileHeight + GAP;
  const count = Math.max(PATTERNS[0].length, Math.ceil(Math.max(0, height) / step) + 1);
  const list = PATTERNS.map((pattern, index) => {
    const cycle = count * step;
    return {
      index,
      tiles: Array.from({ length: count }, (_, i) => pattern[i % pattern.length]! % Math.max(1, tintCount)),
      cycle,
      durationMs: Math.round((cycle / (WALL_SPEED * COLUMN_PACE[index]!)) * 1000),
      up: COLUMN_UP[index]!,
      offset: index === 1 ? -Math.round(step / 4) : 0,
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

/** Le voile du croquis : 45 % sur le haut du mur, 88 % un peu plus bas, plein au-dessus du nom. Texte très grand (la
 * page défile, le texte passe sur le mur) : 96 % partout, le texte reste lisible où qu'il soit (R22). */
export const VEIL = { light: 0.45, mid: 0.88, dense: 0.96 } as const;
/** Sous la barre du haut, le voile passe du plein au léger sur cette hauteur (les tuiles sortent de sous la langue). */
export const WALL_FADE = 56;
/** Au-dessus du nom, il redevient plein sur cette hauteur (le croquis : de 88 % à plein en 150 points environ). */
const SOLID_FADE = 150;

/** Le voile d'un écran de `height` points. `clearFrom` : le bas de la barre du haut (langue, « Aide ») ; `solidFrom` :
 * un peu au-dessus du nom (le texte ne se pose que sur le fond plein) ; tous deux depuis le haut de l'écran.
 * `dense` : la page défile. Rien encore de mesuré, ou pas de place entre les deux : le voile presque plein. */
export function wallVeil({ height, clearFrom, solidFrom, dense }: { height: number; clearFrom: number; solidFrom: number; dense: boolean }): WallVeil {
  if (!(height > 0)) return [{ offset: 0, opacity: 1 }, { offset: 1, opacity: 1 }];
  const at = (y: number) => Math.min(1, Math.max(0, y / height));
  const top = Math.max(0, clearFrom);
  const light = top + WALL_FADE;
  if (dense || !(solidFrom - light >= WALL_FADE)) {
    return [
      { offset: 0, opacity: 1 },
      { offset: at(top), opacity: 1 },
      { offset: at(light), opacity: VEIL.dense },
      { offset: 1, opacity: VEIL.dense },
    ];
  }
  // Essai de décembre : le mur net presque partout, un seul fondu au-dessus du nom.
  const mid = Math.max(light, solidFrom - 150);
  return [
    { offset: 0, opacity: 0 },
    { offset: at(mid), opacity: 0 },
    { offset: at(mid + (solidFrom - mid) * 0.5), opacity: 0.55 },
    { offset: at(solidFrom), opacity: 1 },
    { offset: 1, opacity: 1 },
  ];
}
