import type { GestureResponderEvent } from "react-native";

// Les gestes faits dans une feuille ne concernent qu'elle. Posé à la racine de la feuille (components/sheet.tsx), ceci
// arrête chaque demande de React Native (« qui prend le doigt ? ») avant ce qui porte la feuille. Répondre « faux », jamais
// « vrai » : la racine prendrait le doigt à sa liste et à ses boutons.
// - Le défilement (rapport du simulateur sur d55147f, 27 décembre 2026, « En savoir plus » hors d'atteinte : « le clavier se
//   ferme dès qu'on lève le doigt ») : une feuille posée dans une page qui défile lui appartient encore pour React Native.
//   Clavier ouvert, la page réclamait le doigt à la liste de la feuille ; elle ne défilait pas elle-même, prenait donc le
//   geste pour un simple toucher, et fermait le clavier.
// - Le doigt posé (rapport sur 81e8694, même jour : « Tirer le titre ne fait rien ») : la fenêtre de React Native (Modal)
//   prend tout doigt posé là où il n'y a pas de bouton. Ensuite, seul ce qui la porte est interrogé : la feuille n'apprenait
//   jamais que le doigt descendait. Seule la poignée, un bouton, la tirait. Personne ne le prend plus d'avance : la feuille
//   est interrogée au premier mouvement.
// - Le doigt qui bouge : la fenêtre ne le retenant plus, la page derrière ne doit pas le recevoir.
const staysInside = (event: { stopPropagation: () => void }) => {
  event.stopPropagation();
  return false;
};

export const GESTURES_STAY_INSIDE = {
  onStartShouldSetResponder: staysInside as (event: GestureResponderEvent) => boolean,
  onMoveShouldSetResponder: staysInside as (event: GestureResponderEvent) => boolean,
  // (Absent des types de React Native.)
  onScrollShouldSetResponder: staysInside,
};
