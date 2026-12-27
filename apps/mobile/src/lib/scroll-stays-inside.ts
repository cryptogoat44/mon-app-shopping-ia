// Le défilement d'une liste de feuille ne concerne qu'elle. Rapport du simulateur sur d55147f (27 décembre 2026, alerte de prix,
// « En savoir plus » hors d'atteinte : « le clavier se ferme dès qu'on lève le doigt ») : une feuille posée dans une page qui
// défile lui appartient encore pour React Native. Clavier ouvert, au premier point de défilement, la page réclamait le doigt à la
// liste de la feuille ; elle ne défilait pas elle-même, prenait donc le geste pour un simple toucher, et fermait le clavier.
// Posé à la racine de la feuille, ceci arrête la demande avant la page : la liste garde le doigt. Répondre « faux », jamais
// « vrai » : la racine prendrait le doigt à sa liste. (Absent des types de React Native, d'où l'objet à part.)
export const SCROLL_STAYS_INSIDE = {
  onScrollShouldSetResponder: (event: { stopPropagation: () => void }) => {
    event.stopPropagation();
    return false;
  },
};
