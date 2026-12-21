// Retours du fondateur sur le build 11 (16 décembre 2026, point 19) : sur le lecteur, la pièce entourée, le geste de
// retour revient à la vidéo au lieu de quitter l'écran (lib/use-back-step.ts). Ici, la règle seule : quels départs sont
// « un retour d'un écran » (le geste depuis le bord gauche de l'iPhone, « ‹ », le retour d'Android) ; tous les autres
// (« Fermer » qui revient à Spotter, un partage qui arrive, plusieurs écrans d'un coup) partent tels quels.
// Logique pure, testée (tests/retour-etape.test.ts) ; aucun import de React Native : fichier lu par vitest.

/** Une action de navigation, réduite à ce que la règle lit. */
export interface NavigationActionLike {
  type: string;
  payload?: unknown;
}

/** Vrai pour un retour d'un seul écran : GO_BACK, ou POP d'un écran (le geste d'iOS retenu par l'écran arrive ainsi). */
export function isOneStepBack(action: NavigationActionLike | null | undefined): boolean {
  if (!action) return false;
  if (action.type === "GO_BACK") return true;
  if (action.type !== "POP") return false;
  const count = (action.payload as { count?: unknown } | undefined)?.count;
  return count === undefined || count === 1;
}
