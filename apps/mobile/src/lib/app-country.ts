// Ce que l'app dit au serveur du pays du membre (lot « États-Unis », 30 décembre 2026) : la région réglée sur l'iPhone (ou
// dans le navigateur) et le pays de son App Store. Rien d'autre : ni position, ni adresse IP, aucune autorisation demandée.
// C'est le serveur qui décide (lib/memberCountry.ts) ; l'app ne fait que transmettre. Imports relatifs (vitest).
import { APP_REGION_HEADER, STORE_COUNTRY_HEADER } from "@monapp/shared-types";
import { getDeviceRegion } from "../i18n";

// Lu une fois à l'ouverture (use-app-country.ts) ; null sur le site, et tant que l'App Store n'a pas répondu.
let storeCountry: string | null = null;

/** Trois lettres (« USA »), comme les donne StoreKit ; tout le reste est ignoré. */
export function setStoreCountry(country: string | null): void {
  storeCountry = country !== null && /^[A-Za-z]{2,3}$/.test(country) ? country.toUpperCase() : null;
}

/** Ajoutés à chaque appel du serveur ; un signe inconnu n'est pas envoyé. */
export function countryHeaders(): Record<string, string> {
  const region = getDeviceRegion();
  return { ...(region ? { [APP_REGION_HEADER]: region } : {}), ...(storeCountry ? { [STORE_COUNTRY_HEADER]: storeCountry } : {}) };
}
