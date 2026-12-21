// Retours du fondateur sur le build 11 (16 décembre 2026, points 17, 19 et 20 : « Chercher une autre pièce renvoie à
// un écran sans intérêt. Voulu : revenir à la vidéo pour choisir un autre moment », « Reprendre la vidéo : on retombe
// sur une image, pas sur la vidéo ») : depuis les résultats, « Une autre pièce de cette vidéo › » ne rouvre plus un
// écran par-dessus ; elle REVIENT à l'étape « vidéo » restée dessous dans la pile (le lecteur, ou le choix du moment
// d'une vidéo de la galerie), au même moment. Cet écran-là ne sait pas, en reprenant la main, pourquoi on revient : un
// simple retour (« ‹ », le geste) le retrouve tel qu'on l'a laissé (la pièce entourée) ; « Une autre pièce » lui
// demande en plus d'effacer la zone et de reprendre la vidéo, comme « Reprendre la vidéo ». La demande passe par ici :
// posée juste avant le retour, lue une fois par l'écran visé quand il reprend la main.
// Logique pure, testée (tests/retour-etape.test.ts) ; aucun import de React Native : fichier lu par vitest.
// Recette du build 12 dans le simulateur (17 décembre 2026, point 48 : « depuis la vidéo rouverte par « Une autre
// pièce », ‹ mène à Spotter au lieu de revenir au résultat ») : la demande porte aussi la recherche de la page quittée.
// Le lecteur la retient : « ‹ » et le geste depuis le bord gauche rouvrent cette page (l'étape d'avant) au lieu de
// quitter le lecteur (playerBack). Revenu ensuite par un simple retour, il l'oublie : jamais d'aller-retour sans fin.

/** Les écrans « vidéo » du parcours de Spotter (routes de app/(app)/spot). */
export type VideoStep = "spot/lecteur" | "spot/video";

/** Au-delà, une demande n'est plus lue (l'écran visé n'a pas repris la main : retour coupé, écran fermé). */
export const VIDEO_RETURN_MAX_MS = 5_000;

/** Une demande lue par l'écran visé : la recherche dont la page des résultats vient d'être quittée (null : inconnue). */
export interface VideoReturn {
  searchId: string | null;
}

let pending: { step: VideoStep; at: number; searchId: string | null } | null = null;

/** « Une autre pièce de cette vidéo » : l'écran `step` reprendra la vidéo en revenant au premier plan. `searchId` (point
 * 48) : la recherche de la page des résultats quittée, que « ‹ » rouvrira depuis la vidéo. */
export function requestVideoReturn(step: VideoStep, now: number = Date.now(), searchId: string | null = null): void {
  pending = { step, at: now, searchId: typeof searchId === "string" && searchId.length > 0 ? searchId : null };
}

/** L'écran `step` reprend la main : la demande, une seule fois, si une demande récente le vise (elle est alors
 * oubliée) ; sinon null. Une demande pour un autre écran reste en place ; une demande trop ancienne est oubliée. */
export function takeVideoReturnFrom(step: VideoStep, now: number = Date.now()): VideoReturn | null {
  const asked = pending;
  if (!asked) return null;
  if (now - asked.at > VIDEO_RETURN_MAX_MS) {
    pending = null;
    return null;
  }
  if (asked.step !== step) return null;
  pending = null;
  return { searchId: asked.searchId };
}

/** La même lecture, réduite à « y a-t-il une demande pour cet écran ? » (vrai une seule fois). */
export function takeVideoReturn(step: VideoStep, now: number = Date.now()): boolean {
  return takeVideoReturnFrom(step, now) !== null;
}

/** Ce que font « ‹ » et le geste depuis le bord gauche sur le lecteur (point 48) : la pièce entourée, l'étape sur place
 * (la vidéo au même moment, « step ») ; revenu par « Une autre pièce » (`resultBehind` : sa recherche), rouvrir la page
 * des résultats quittée (« result ») ; sinon, quitter le lecteur comme avant (« leave »). */
export type PlayerBack = "step" | "result" | "leave";

export function playerBack(input: { circled: boolean; resultBehind: string | null }): PlayerBack {
  if (input.circled) return "step";
  return input.resultBehind ? "result" : "leave";
}

/** Point 48 (relecture finale du build 12) : la recherche que « ‹ » rouvrira, lue quand le lecteur revient au premier
 * plan. La demande de « Une autre pièce » (`request`, lue par takeVideoReturnFrom) donne la sienne. Sans demande, le
 * lecteur revenu par router.dismissTo avec une AUTRE recherche (l'ancien chemin de « Une autre pièce »,
 * components/another-piece-link.tsx : sa clé `startKey` a changé depuis son dernier passage au premier plan,
 * `focusedKey`) donne celle-ci : la navigation signale le retour au premier plan APRÈS l'effet de cette clé, une simple
 * remise à null l'effaçait. Sinon (simple retour d'une page posée par-dessus) : aucune, « ‹ » quitte le lecteur. */
export function resultBehindOnFocus(input: { request: VideoReturn | null; startKey: string | null | undefined; focusedKey: string | null | undefined }): string | null {
  if (input.request) return input.request.searchId;
  const key = typeof input.startKey === "string" && input.startKey.length > 0 ? input.startKey : null;
  return key !== null && key !== (input.focusedKey ?? null) ? key : null;
}

/** Tests seulement : oublie la demande. */
export function forgetVideoReturn(): void {
  pending = null;
}
