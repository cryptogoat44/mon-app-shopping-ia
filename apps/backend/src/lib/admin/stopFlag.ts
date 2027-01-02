// L'arrêt d'urgence quand la base ne répond pas : ce serveur ferme le site tout
// de suite, de mémoire, et réécrit l'arrêt dans la base dès qu'elle revient
// (lib/admin/stop.ts). Un redémarrage l'oublie : la page de la fiche rouge le dit.
let stoppedInMemory = false;

export const isStoppedInMemory = (): boolean => stoppedInMemory;

export function setStoppedInMemory(value: boolean): void {
  stoppedInMemory = value;
}
