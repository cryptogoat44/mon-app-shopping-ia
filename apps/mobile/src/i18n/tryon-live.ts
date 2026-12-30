// Textes de la vidéo et du miroir de l'essayage, dans la langue de l'app : même principe que tryonText (tryon.ts). Toujours
// lus à l'affichage, jamais au chargement d'un module (tests/tryon-live-catalog.test.ts).
import { getActiveLocale } from "./index";
import type { Locale } from "../lib/preferences";
import { tryonLiveEn } from "./tryon-live-en";
import { tryonLiveFr, type TryonLiveCatalog } from "./tryon-live-fr";

const catalogs: Record<Locale, TryonLiveCatalog> = { fr: tryonLiveFr, en: tryonLiveEn };

export const tryonLiveText: Readonly<TryonLiveCatalog> = new Proxy({} as TryonLiveCatalog, {
  get: (_target, key: string) => catalogs[getActiveLocale()][key as keyof TryonLiveCatalog],
});
