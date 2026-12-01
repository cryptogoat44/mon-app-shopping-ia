// Retours du build 4, point 15 (barre d'état), reste du lot « zoom » fait à l'assemblage 5 : un écran qui n'est pas
// à nous (navigateur d'une boutique, feuille de partage, sélecteur de photos, appareil photo) peut remettre l'heure
// en blanc sans faire passer l'app en arrière-plan. Chaque ouverture d'un tel écran passe donc par
// `afterForeignScreen`, qui réaffirme le style de la barre d'état quand il se referme (lib/preferences-context.tsx,
// reaffirmStatusBar). Aucun import de React Native ici : fichier lu par vitest, et par des fichiers qui le sont.

let reaffirm: () => void = () => {};

/** Branché une fois par lib/preferences-context.tsx (sa réaffirmation de la barre d'état). */
export function setForeignScreenReturn(callback: () => void): void {
  reaffirm = callback;
}

/** L'écran étranger, tel quel (même valeur, même erreur) ; une fois refermé, la barre d'état est réaffirmée. Une
 * réaffirmation qui échoue ne casse jamais le parcours. */
export function afterForeignScreen<T>(screen: Promise<T>): Promise<T> {
  return Promise.resolve(screen).finally(() => {
    try {
      reaffirm();
    } catch {
      // La barre d'état n'est qu'une finition : le partage, la boutique ou la photo continuent.
    }
  });
}
