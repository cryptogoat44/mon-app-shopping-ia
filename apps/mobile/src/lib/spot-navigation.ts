import type { useRouter } from "expo-router";
import { clearDraft } from "./spot-draft";
import { requestVideoReturn, type VideoStep } from "./spot-return";

type Router = ReturnType<typeof useRouter>;

/** « Fermer » depuis n'importe quelle étape du Spotter (lecteur, ciblage,
 * attente, résultats) : retour à l'accueil du Spotter, avec sa barre de
 * navigation. Les étapes intermédiaires sont retirées de l'historique (pas
 * de « Retour » qui y ramènerait) ; après un rechargement de page (web),
 * l'accueil remplace simplement l'écran courant.
 * Retours du build 4 (barre du bas sur les résultats) : une icône de la barre
 * ferme de la même façon (même ménage), puis ouvre son onglet (`href`),
 * comme « Voir mes envies » (lib/wishlist-link.ts). Croquis 53 (16 décembre 2026) : Messages est un onglet,
 * « /messages » aussi. */
export function closeSpotter(router: Router, href: "/" | "/feed" | "/messages" | "/activite" | "/profile" = "/"): void {
  clearDraft();
  router.dismissTo(href);
}

/** La pile de la navigation, telle que la donne `navigation.getState()` (seuls les noms et l'écran affiché comptent). */
export type FlowStack = { index?: number; routes: readonly { name: string }[] } | null | undefined;

/** Les étapes qu'on traverse en revenant des résultats vers l'image ou la vidéo : entourer, lancer, l'attente. Un autre
 * écran (les onglets, une autre page de résultats…) arrête la recherche : ce n'est plus le même parcours. */
const STEPS_CROSSED: ReadonlySet<string> = new Set(["spot/lancer", "spot/ciblage", "spot/analysis"]);

/** Retours du fondateur sur le build 11 (16 décembre 2026, points 17, 19 et 20 : « un vrai retour à l'étape
 * précédente ») : combien d'écrans retirer pour revenir, depuis l'écran affiché, à l'étape la plus proche dessous dont le
 * nom est dans `names` (sans jamais sortir du parcours de Spotter) ; null si elle n'est pas dans la pile (résultat
 * rouvert depuis l'historique, page rechargée sur le site). Logique pure, testée (tests/retour-etape.test.ts). */
export function stepsBackTo(state: FlowStack, names: readonly string[]): number | null {
  if (!state || !Array.isArray(state.routes)) return null;
  const top = typeof state.index === "number" ? state.index : state.routes.length - 1;
  for (let i = top - 1; i >= 0; i--) {
    const name = state.routes[i]?.name;
    if (!name) return null;
    if (names.includes(name)) return top - i;
    if (!STEPS_CROSSED.has(name)) return null;
  }
  return null;
}

/** L'écran juste dessous de l'écran affiché (son nom), ou null. */
export function routeBelow(state: FlowStack): string | null {
  if (!state || !Array.isArray(state.routes)) return null;
  const top = typeof state.index === "number" ? state.index : state.routes.length - 1;
  return state.routes[top - 1]?.name ?? null;
}

const VIDEO_STEPS: readonly VideoStep[] = ["spot/lecteur", "spot/video"];

/** L'étape « vidéo » sous les résultats : le lecteur (lien TikTok ou Instagram, vidéo partagée) ou le choix du moment
 * d'une vidéo de la galerie, et le nombre d'écrans à retirer pour y revenir ; null s'il n'y en a pas dans la pile. */
export function videoStepBelow(state: FlowStack): { step: VideoStep; count: number } | null {
  if (!state || !Array.isArray(state.routes)) return null;
  const count = stepsBackTo(state, VIDEO_STEPS);
  if (count === null) return null;
  const top = typeof state.index === "number" ? state.index : state.routes.length - 1;
  const name = state.routes[top - count]?.name;
  return name === "spot/lecteur" || name === "spot/video" ? { step: name, count } : null;
}

/** « Une autre pièce de cette vidéo › » (points 17 et 20) : retour à la vidéo restée dessous, au même moment, SANS
 * rouvrir d'écran ni changer ses paramètres (le lecteur ne repose plus la copie figée du moment) ; elle efface la zone
 * et reprend la vidéo en reprenant la main (lib/spot-return.ts), comme « Reprendre la vidéo ». Recette du build 12
 * (point 48) : `searchId`, la recherche de la page quittée ; « ‹ » de la vidéo la rouvre (l'étape d'avant). */
export function returnToVideo(router: Router, target: { step: VideoStep; count: number }, searchId: string | null = null): void {
  requestVideoReturn(target.step, Date.now(), searchId);
  router.dismiss(target.count);
}

/** « ‹ » des résultats et des écrans du parcours (points 19 et 20) : l'étape d'avant, telle qu'on l'a laissée (la vidéo
 * au même moment, la photo entourée) ; sans écran dessous (page rechargée sur le site, adresse ouverte directement),
 * l'accueil de Spotter, comme « Fermer ». */
export function backOneStep(router: Router): void {
  if (router.canGoBack()) router.back();
  else closeSpotter(router);
}

/** Retours du build 5 (demande 9) : un nouveau partage arrive pendant un autre
 * écran qu'il peut refermer (lib/shared-item.ts) : exactement « Fermer » quand
 * des écrans sont empilés (même ménage du brouillon : instantané du lecteur,
 * capture d'iOS), sinon simple changement d'onglet. L'accueil du Spotter,
 * affiché, ouvre ensuite l'élément comme d'habitude. */
export function backToSpotterForShare(router: Router): void {
  if (router.canDismiss()) closeSpotter(router);
  else router.navigate("/");
}
