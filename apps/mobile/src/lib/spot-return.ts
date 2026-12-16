// Retours du fondateur sur le build 11 (16 décembre 2026, points 17, 19 et 20 : « Chercher une autre pièce renvoie à
// un écran sans intérêt. Voulu : revenir à la vidéo pour choisir un autre moment », « Reprendre la vidéo : on retombe
// sur une image, pas sur la vidéo ») : depuis les résultats, « Une autre pièce de cette vidéo › » ne rouvre plus un
// écran par-dessus ; elle REVIENT à l'étape « vidéo » restée dessous dans la pile (le lecteur, ou le choix du moment
// d'une vidéo de la galerie), au même moment. Cet écran-là ne sait pas, en reprenant la main, pourquoi on revient : un
// simple retour (« ‹ », le geste) le retrouve tel qu'on l'a laissé (la pièce entourée) ; « Une autre pièce » lui
// demande en plus d'effacer la zone et de reprendre la vidéo, comme « Reprendre la vidéo ». La demande passe par ici :
// posée juste avant le retour, lue une fois par l'écran visé quand il reprend la main.
// Logique pure, testée (tests/retour-etape.test.ts) ; aucun import de React Native : fichier lu par vitest.

/** Les écrans « vidéo » du parcours de Spotter (routes de app/(app)/spot). */
export type VideoStep = "spot/lecteur" | "spot/video";

/** Au-delà, une demande n'est plus lue (l'écran visé n'a pas repris la main : retour coupé, écran fermé). */
export const VIDEO_RETURN_MAX_MS = 5_000;

let pending: { step: VideoStep; at: number } | null = null;

/** « Une autre pièce de cette vidéo » : l'écran `step` reprendra la vidéo en revenant au premier plan. */
export function requestVideoReturn(step: VideoStep, now: number = Date.now()): void {
  pending = { step, at: now };
}

/** L'écran `step` reprend la main : vrai une seule fois, si une demande récente le vise (elle est alors oubliée). Une
 * demande pour un autre écran reste en place ; une demande trop ancienne est oubliée. */
export function takeVideoReturn(step: VideoStep, now: number = Date.now()): boolean {
  const asked = pending;
  if (!asked) return false;
  if (now - asked.at > VIDEO_RETURN_MAX_MS) {
    pending = null;
    return false;
  }
  if (asked.step !== step) return false;
  pending = null;
  return true;
}

/** Tests seulement : oublie la demande. */
export function forgetVideoReturn(): void {
  pending = null;
}
