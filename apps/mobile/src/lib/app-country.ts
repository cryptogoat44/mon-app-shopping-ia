// Ce que l'app dit au serveur du pays du membre (lot « États-Unis », 30 décembre 2026) : la région réglée sur l'iPhone (ou
// dans le navigateur) et le pays de son App Store. Rien d'autre : ni position, ni adresse IP, aucune autorisation demandée.
// C'est le serveur qui décide (lib/memberCountry.ts) ; l'app transmet, puis applique sa réponse (GET /api/country-rules) : l'âge
// minimum et les statistiques d'usage. Tant qu'il n'a pas répondu, ce que l'appareil dit suffit. Imports relatifs (vitest).
import { APP_REGION_HEADER, MINIMUM_AGE, STORE_COUNTRY_HEADER, minimumAgeFor, type CountryRules } from "@monapp/shared-types";
import { acceptLanguage, getDeviceRegion } from "../i18n";
import { searchCountryFrom } from "./foreign-shop";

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

// ---- Ce qui en dépend ----

/** L'App Store américain, dit à la façon d'Apple. */
const US_STORE = "USA";
let answered: CountryRules | null = null;
let local: CountryRules | null = null;
const listeners = new Set<() => void>();

/** Sans réponse du serveur : là où l'âge minimum est relevé, les statistiques sont tenues pour éteintes. */
function localRules(): CountryRules {
  const minimumAge = minimumAgeFor([getDeviceRegion() ?? "", searchCountryFrom(acceptLanguage()).toUpperCase(), storeCountry === US_STORE ? "US" : ""]);
  if (local?.minimumAge !== minimumAge) local = { minimumAge, usageStats: minimumAge === MINIMUM_AGE };
  return local;
}

export function countryRules(): CountryRules {
  return answered ?? localRules();
}

/** La réponse du serveur ; illisible, elle ne change rien. */
export function readCountryRules(value: unknown): CountryRules | null {
  const rules = value as Partial<CountryRules> | null;
  if (typeof rules !== "object" || rules === null || !Number.isInteger(rules.minimumAge) || typeof rules.usageStats !== "boolean") return null;
  return { minimumAge: Math.max(MINIMUM_AGE, rules.minimumAge as number), usageStats: rules.usageStats };
}

export function setCountryRules(rules: CountryRules | null): void {
  answered = rules;
  for (const listener of listeners) listener();
}

export function onCountryRules(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
