// Le pays du membre, à l'ouverture (monté à la racine, app/_layout.tsx) : le pays de l'App Store, puis les règles de ce pays
// lues sur le serveur, de nouveau à chaque connexion ou déconnexion. Aucun écran ne les attend : sans réponse, ce que dit
// l'appareil suffit (lib/app-country.ts), et le serveur refuse de toute façon ce qui est fermé.
import { useCallback, useEffect, useSyncExternalStore } from "react";
import type { CountryRules } from "@monapp/shared-types";
import { fetchCountryRules } from "./api";
import { countryRules, onCountryRules, setCountryRules, setStoreCountry } from "./app-country";
import { useAuth } from "./auth-context";
import { connectivity } from "./connectivity";
import { readStoreCountry } from "./store-purchase";

export function useAppCountry(): void {
  const userId = useAuth().session?.user.id ?? null;
  const read = useCallback(async () => {
    setStoreCountry(await readStoreCountry());
    const rules = await fetchCountryRules().catch(() => null);
    if (rules) setCountryRules(rules);
  }, []);
  useEffect(() => {
    // Un autre compte : la réponse du précédent ne vaut plus.
    setCountryRules(null);
    void read();
    return connectivity.onRecovered(() => void read());
  }, [read, userId]);
}

/** Les règles du pays, pour un écran ; il se redessine si la réponse du serveur les change. */
export function useCountryRules(): CountryRules {
  return useSyncExternalStore(onCountryRules, countryRules, countryRules);
}
