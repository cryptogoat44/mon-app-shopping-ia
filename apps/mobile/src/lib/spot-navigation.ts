import type { useRouter } from "expo-router";
import { clearDraft } from "./spot-draft";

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

/** Retours du build 5 (demande 9) : un nouveau partage arrive pendant un autre
 * écran qu'il peut refermer (lib/shared-item.ts) : exactement « Fermer » quand
 * des écrans sont empilés (même ménage du brouillon : instantané du lecteur,
 * capture d'iOS), sinon simple changement d'onglet. L'accueil du Spotter,
 * affiché, ouvre ensuite l'élément comme d'habitude. */
export function backToSpotterForShare(router: Router): void {
  if (router.canDismiss()) closeSpotter(router);
  else router.navigate("/");
}
