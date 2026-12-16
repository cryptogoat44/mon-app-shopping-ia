// Build 11, troisième vague (essai du fondateur du 15 décembre 2026 : « slider vers la droite pour retourner, avec une
// transition fluide », « inspire-toi de Instagram ») : sur les écrans du parcours de Spotter où « ‹ Retour » revient
// simplement en arrière (le moment d'une vidéo, le cadre à entourer, le lancement, le lecteur, une recherche restée
// sans issue), le geste de l'iPhone revient en arrière en suivant le doigt, mais DEPUIS LE BORD GAUCHE SEULEMENT.
// Sous iOS 26, react-native-screens 4.26 l'accepte par défaut n'importe où sur l'écran (`fullScreenGestureEnabled`) :
// il prendrait le tracé de la zone sur l'image, la frise d'une vidéo ou la barre du lecteur. Coupé tant qu'une
// recherche part ou attend sa réponse : revenir l'abandonnerait (une recherche peut-être payée, sans son résultat) ;
// retour par « Annuler » ou « Fermer ». Ces options ne valent que pour l'iPhone : le bouton retour d'Android et le
// site ne changent pas. Logique pure, testée ; aucun import de React Native : fichier lu par vitest.

/** Le geste depuis le bord gauche de l'écran ; jamais depuis le milieu (tracé, frise, barre du lecteur). */
export const EDGE_BACK_GESTURE = { gestureEnabled: true, fullScreenGestureEnabled: false } as const;
/** Aucun geste de retour (une recherche en cours) : « Annuler » ou « Fermer ». */
export const NO_BACK_GESTURE = { gestureEnabled: false, fullScreenGestureEnabled: false } as const;

/** Les options de l'écran : le geste depuis le bord quand revenir ne perd rien (`allowed`), sinon aucun. */
export function backGestureOptions(allowed: boolean): typeof EDGE_BACK_GESTURE | typeof NO_BACK_GESTURE {
  return allowed ? EDGE_BACK_GESTURE : NO_BACK_GESTURE;
}

/** Une recherche part ou attend sa réponse (l'attente plein écran), ou l'accord pour l'analyse automatique
 * s'enregistre juste avant de la lancer : revenir en arrière par le geste l'abandonnerait. */
export function searchUnderway(flow: { phase: { kind: string }; saving?: boolean }): boolean {
  return flow.phase.kind === "working" || flow.saving === true;
}
