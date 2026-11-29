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
 * comme « Voir mes envies » (lib/wishlist-link.ts). */
export function closeSpotter(router: Router, href: "/" | "/feed" | "/activite" | "/profile" = "/"): void {
  clearDraft();
  router.dismissTo(href);
}
