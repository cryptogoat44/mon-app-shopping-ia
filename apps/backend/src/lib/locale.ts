import type { FastifyRequest } from "fastify";
import { APP_REGION_HEADER } from "@monapp/shared-types";
import type { SearchLocale } from "../services/lensSettings.js";
import { countryCode } from "./countryCodes.js";

// Langue de l'utilisateur, transmise par l'app dans l'en-tête Accept-Language
// (lot 3) : « fr », « en » ou « en-GB » (langue choisie dans l'app sur cet
// appareil — pas celle enregistrée dans le profil —, suivie de la région de
// l'appareil pour l'anglais). Sans en-tête exploitable : français.

export type Locale = "fr" | "en";

function firstTag(request: Pick<FastifyRequest, "headers">): string {
  const header = request.headers["accept-language"];
  return (Array.isArray(header) ? header[0] : header)?.split(",")[0]?.split(";")[0]?.trim() ?? "";
}

export function requestLocale(request: Pick<FastifyRequest, "headers">): Locale {
  const language = firstTag(request).toLowerCase().split("-")[0];
  return language === "en" ? "en" : "fr";
}

/** Paramètres hl et country de la recherche visuelle. Français : toujours
 * fr/fr (réglage validé au Lot S). Anglais : pays de l'appareil s'il est
 * fourni, sinon les États-Unis. */
export function searchLocaleFor(request: Pick<FastifyRequest, "headers">): SearchLocale {
  if (requestLocale(request) === "fr") return { hl: "fr", country: "fr" };
  const region = firstTag(request).split("-")[1]?.toLowerCase();
  return { hl: "en", country: region && /^[a-z]{2}$/.test(region) ? region : "us" };
}

/** Le pays réglé sur le téléphone (« en-GB » → « GB »), pour les statistiques
 * d'usage et les fonctions fermées dans un pays. Seulement ce que l'app envoie :
 * jamais l'adresse IP, jamais une supposition d'après la langue (« fr » seul ne
 * dit pas « France »). X-App-Region d'abord (toutes les langues), puis la région
 * de la langue. Absent ou inconnu : null. */
export function deviceCountry(request: Pick<FastifyRequest, "headers">): string | null {
  const region = firstTag(request)
    .split("-")
    .slice(1)
    .find((part) => /^[a-z]{2}$/i.test(part));
  return headerCountry(request, APP_REGION_HEADER) ?? countryCode(region);
}

/** Un pays envoyé par l'app dans son propre en-tête. */
export function headerCountry(request: Pick<FastifyRequest, "headers">, name: string): string | null {
  const value = request.headers[name.toLowerCase()];
  return countryCode(Array.isArray(value) ? value[0] : value);
}
