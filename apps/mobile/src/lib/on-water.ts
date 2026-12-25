import { createContext, useContext } from "react";

/** Sur l'ivoire du logo (l'accueil, la connexion, l'inscription ; le noir la nuit) : la barre laisse voir l'eau, les champs
 * et les boutons gris prennent la chaleur de l'ivoire (`eauSurface`, `eauPose`), sinon leur gris y paraît froid. Comme
 * `InSheet` (lib/in-sheet.ts), les composants communs le lisent eux-mêmes. */
export const OnWater = createContext(false);

export const useOnWater = (): boolean => useContext(OnWater);
