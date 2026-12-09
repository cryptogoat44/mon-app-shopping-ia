// La barre « aimantée » sur des crans (components/player-controls.tsx, prop `stops`) : retours du build 5. Build 9
// (lot « branchement ») : la pellicule elle-même (quelques images fixes de toute la vidéo, tirées par notre service
// vidéo) est RETIRÉE de l'app (notre service téléchargeait la vidéo : règle Apple 5.2.3) ; restent les règles des
// crans, pures et testées. Imports relatifs : fichier testé par vitest.

/** Le cran le plus proche d'un instant (le premier à égalité). */
export function nearestStopIndex(stops: readonly number[], seconds: number): number {
  let best = 0;
  for (let index = 1; index < stops.length; index += 1) if (Math.abs(stops[index]! - seconds) < Math.abs(stops[best]! - seconds)) best = index;
  return best;
}

/** Le cran le plus proche (la barre « s'aimante » sur les crans). */
export function snapToStop(stops: readonly number[], seconds: number): number {
  return stops.length === 0 ? seconds : stops[nearestStopIndex(stops, seconds)]!;
}

/** « ‹ » « › » : le cran d'avant ou d'après celui qui est montré ; null au bout (rien ne bouge). */
export function adjacentStop(stops: readonly number[], seconds: number, direction: 1 | -1): number | null {
  if (stops.length === 0) return null;
  const next = nearestStopIndex(stops, seconds) + direction;
  return next >= 0 && next < stops.length ? stops[next]! : null;
}
