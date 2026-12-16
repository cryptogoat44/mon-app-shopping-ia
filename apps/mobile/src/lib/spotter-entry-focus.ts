// « Spotter une pièce », d'abord dans le menu du « + » de la barre du bas (décision du fondateur du 16 décembre 2026),
// menu retiré le même jour (croquis 53 : Messages au milieu de la barre, on publie depuis le Fil ; plus aucun appelant
// aujourd'hui) : l'onglet Spotter s'ouvre et son champ du lien prend la main, clavier ouvert. Le menu ne connaît pas l'écran : il dépose une demande
// ici, puis ouvre l'onglet ; Spotter la prend quand il est à l'écran (tout de suite s'il y est déjà).
// Logique pure, sans React Native : lue par vitest.

let pending = false;
const listeners = new Set<() => void>();

/** Demande que le champ du lien de Spotter prenne la main (à appeler juste avant d'ouvrir l'onglet). */
export function requestSpotterEntryFocus(): void {
  pending = true;
  for (const listener of listeners) listener();
}

/** Une demande attend-elle ? Elle est prise (une seule fois). */
export function takeSpotterEntryFocus(): boolean {
  const was = pending;
  pending = false;
  return was;
}

/** Être prévenu d'une nouvelle demande (Spotter déjà à l'écran) ; renvoie de quoi se désabonner. */
export function onSpotterEntryFocus(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
