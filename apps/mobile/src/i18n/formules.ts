// Textes des formules et de l'abonnement, dans la langue de l'app : même principe que `t` (src/i18n/index.ts). Toujours lus à
// l'affichage, jamais figés au chargement d'un module. Les textes : formules-fr.ts et formules-en.ts.
import { getActiveLocale } from "./index";
import type { Locale } from "../lib/preferences";
import { formulesFr, type FormulesCatalog } from "./formules-fr";
import { formulesEn } from "./formules-en";

const catalogs: Record<Locale, FormulesCatalog> = { fr: formulesFr, en: formulesEn };

export const formulesText: Readonly<FormulesCatalog> = new Proxy({} as FormulesCatalog, {
  get: (_target, key: string) => catalogs[getActiveLocale()][key as keyof FormulesCatalog],
});
