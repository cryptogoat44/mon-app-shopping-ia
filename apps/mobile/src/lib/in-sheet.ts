import { createContext, useContext } from "react";

/** Version 6 : dans une feuille (components/sheet.tsx). La nuit, la feuille est un cran au-dessus de la page : les gris
 * posés dedans (champs, boutons gris, silhouettes) prennent `poseBloc`, sinon ils s'y perdraient. Le jour, rien ne change. */
export const InSheet = createContext(false);

export const useInSheet = (): boolean => useContext(InSheet);
