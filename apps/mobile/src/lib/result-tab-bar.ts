// Retours du build 4 (29 novembre 2026, 22 h) — lot « résultats, barre du bas » :
// le fondateur garde sa proposition, « conserver la barre d'icône en bas… et
// juste avoir à appuyer sur l'icône avec la loupe pour remonter ». La barre
// flottante des onglets est donc dessinée aussi sur l'écran des résultats
// (components/result-tab-bar.tsx). Ce que fait chaque icône, en logique pure,
// testée ; l'écran ne fait qu'exécuter.
import type { Viewport } from "./result-scroll";
import { FLOATING_BAR, barBottom } from "./tab-bar-metrics";

/** Les cinq places de la barre, dans l'ordre des onglets ((tabs)/_layout.tsx). Croquis 53 (validé par le fondateur le
 * 16 décembre 2026) : Messages au milieu, à la place du « + » ; caché comme sur les onglets quand la messagerie n'est
 * pas disponible (resultBarTabs). */
export const RESULT_BAR_TABS = ["index", "feed", "messages", "activite", "profile"] as const;
export type ResultBarTab = (typeof RESULT_BAR_TABS)[number];

/** Les places montrées : toutes, sauf Messages quand l'onglet est caché (lib/messages-tab.ts), comme sur les onglets. */
export function resultBarTabs(messagesShown: boolean): readonly ResultBarTab[] {
  return messagesShown ? RESULT_BAR_TABS : RESULT_BAR_TABS.filter((tab) => tab !== "messages");
}

/** L'adresse de chaque onglet qu'une icône ouvre après avoir fermé les résultats. */
export const TAB_HREFS = { index: "/", feed: "/feed", messages: "/messages", activite: "/activite", profile: "/profile" } as const;

/** Au-delà de ce défilement (en points), la page est « descendue ». Un point
 * de marge : le rebond d'iOS et les arrondis laissent parfois 0,3 en haut. */
export const SCROLLED_FROM = 1;

/** La page est-elle descendue (la loupe remonte) plutôt qu'en haut (la loupe ferme) ? */
export function pageScrolled(viewport: Viewport): boolean {
  return Number.isFinite(viewport.scrollY) && viewport.scrollY > SCROLLED_FROM;
}

/** Les pages que l'écran des résultats peut montrer sous la barre. Chacune a
 * sa propre vue qui défile (ou aucune : chargement, erreur), remplacée quand
 * la page change. */
export type ResultPage = "loading" | "error" | "failure" | "results";

/** Quelle page est montrée : l'état de l'écran (chargement, erreur ou résultat
 * introuvable, prêt) et, une fois prêt, « rien trouvé » ou un échec
 * (`failure`) plutôt que la liste des résultats. */
export function resultPage(stateKind: "loading" | "error" | "missing" | "ready", failure: boolean): ResultPage {
  if (stateKind === "loading") return "loading";
  if (stateKind === "error" || stateKind === "missing") return "error";
  return failure ? "failure" : "results";
}

/** La règle unique de la position lue par la loupe : elle repart de 0 chaque
 * fois que la page change (resultPage), car la nouvelle vue s'ouvre en haut
 * sans annoncer de défilement ; sinon la loupe remonterait une page déjà en
 * haut au lieu de fermer, et VoiceOver dirait « Revenir en haut ». Dans une
 * même page, la vue reste et chaque mouvement (doigt, heure touchée, tri,
 * filtre, autre proposition, défilement de l'app) redonne sa position. */
export function resetPagePosition(viewport: Viewport): Viewport {
  viewport.scrollY = 0;
  return viewport;
}

export type ResultBarAction =
  /** Tout en haut de la page, en douceur (d'un coup avec « Réduire les animations »). */
  | { kind: "top" }
  /** Fermer les résultats (même ménage que « Fermer ») puis ouvrir cet onglet ; "/" : l'accueil, comme « Fermer ». */
  | { kind: "close"; href: (typeof TAB_HREFS)[keyof typeof TAB_HREFS] };

/** Ce que fait le toucher d'une icône de la barre sur l'écran des résultats. Messages (croquis 53) : comme les autres
 * onglets, les résultats se ferment et la liste des conversations s'ouvre. */
export function resultBarAction(tab: ResultBarTab, viewport: Viewport): ResultBarAction {
  if (tab === "index") return pageScrolled(viewport) ? { kind: "top" } : { kind: "close", href: TAB_HREFS.index };
  return { kind: "close", href: TAB_HREFS[tab] };
}

/** Hauteur du bas de la page des résultats que la pilule recouvre, depuis le bas de l'écran. Recette dans le simulateur
 * (retours du fondateur sur le build 11, point 34, 17 décembre 2026) : la page était coupée net au-dessus du bas de
 * l'écran, une bande vide dessous ; l'écran retirait la zone sûre du bas (SafeAreaView) alors que la pilule y descend.
 * Comme sur les onglets, la page va désormais jusqu'au bas de l'écran et passe sous la pilule (et sous le trait
 * d'accueil) : la pilule recouvre barBottom + hauteur (26 + 60 = 86 sur un iPhone à Face ID). Aussi la marge de
 * l'indicateur de défilement. */
export function resultBarCover(insetBottom: number, height: number = FLOATING_BAR.height): number {
  const inset = Number.isFinite(insetBottom) && insetBottom > 0 ? insetBottom : 0;
  return Math.max(0, barBottom(inset) + height);
}

/** Espace à laisser sous le contenu de la page des résultats : la dernière ligne remonte entièrement au-dessus de la
 * pilule, avec les 16 d'air des onglets (le même espace que sous les listes des onglets, tabBarSpace) ; jamais moins
 * que les 48 d'avant la barre au-dessus du trait d'accueil. */
export function resultBottomSpace(insetBottom: number, height: number = FLOATING_BAR.height, atLeast = 48): number {
  const inset = Number.isFinite(insetBottom) && insetBottom > 0 ? insetBottom : 0;
  return Math.max(inset + atLeast, resultBarCover(inset, height) + FLOATING_BAR.contentGap);
}
