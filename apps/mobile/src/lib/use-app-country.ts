// Le pays de l'App Store, lu une fois à l'ouverture (monté à la racine, app/_layout.tsx). Personne ne l'attend : un appel parti
// avant porte seulement la région de l'iPhone, les suivants portent les deux (lib/app-country.ts).
import { useEffect } from "react";
import { setStoreCountry } from "./app-country";
import { readStoreCountry } from "./store-purchase";

export function useAppCountry(): void {
  useEffect(() => {
    void readStoreCountry().then(setStoreCountry);
  }, []);
}
