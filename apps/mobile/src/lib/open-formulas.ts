import { router, useSitemap, type Href } from "expo-router";

// « Voir les formules », depuis la vidéo ou le miroir de l'essayage : LE SEUL endroit qui connaît l'adresse de cet écran.
// L'écran des formules arrive d'une autre branche (src/app/(app)/formules.tsx). Tant qu'il n'est pas dans l'app, la route
// n'existe pas : `useFormulasRoute` le dit, et aucun bouton n'est montré (jamais un bouton qui ne mène nulle part).
// À la fusion : l'écran posé, tout s'allume sans rien changer ici. Cette branche-là a sa propre règle, plus complète (ce build
// sait acheter, l'essayage est ouvert à ce membre : lib/formulas-for-sale.ts, `formulasForSale`) : l'ajouter dans
// `useFormulasRoute`, et garder son `onFormulas` de components/tryon-window.tsx, le même que celui d'ici.

export const FORMULAS_ROUTE = "/formules";

interface RouteNode {
  href: unknown;
  children: readonly RouteNode[];
}

/** La route est-elle dans cette app ? Les groupes (« /(app)/formules ») ne font pas partie de l'adresse. */
export function hasRoute(map: RouteNode | null, route: string): boolean {
  if (!map) return false;
  if (typeof map.href === "string" && map.href.replace(/\/\([^/]+\)/g, "") === route) return true;
  return map.children.some((child) => hasRoute(child, route));
}

export function useFormulasRoute(): boolean {
  return hasRoute(useSitemap(), FORMULAS_ROUTE);
}

/** À appeler une fois la cabine fermée (components/tryon-window.tsx) : l'écran s'ouvre derrière une fenêtre, sinon. */
export function openFormulas(): void {
  router.push(FORMULAS_ROUTE as Href);
}
