// Le corps de l'e-mail de « Nous contacter » (30 décembre 2026) : quelques
// lignes vides pour écrire, puis la version de l'app, l'appareil, les derniers
// écrans et la dernière erreur. Tout est lisible par le membre, et s'efface
// comme du texte ordinaire ; ni son nom, ni son compte, ni ce qu'il cherchait.
// Imports relatifs : ce fichier est testé par vitest, qui ne connaît pas
// l'alias « @/ ».
import { APP_NAME_DISPLAY } from "../constants/brand";
import { t } from "../i18n";
import type { ShownError } from "./contact-trail";
import { clockTime } from "./message-thread";
import type { Locale } from "./preferences";

export interface ContactDetails {
  /** « 1.0.0 » ; null : inconnue. */
  version: string | null;
  /** Le numéro de build de l'app iPhone ; null sur le site. */
  build: number | null;
  /** « iPhone 15 Pro, iOS 18.5 » ; null sur le site, ou inconnu. */
  device: string | null;
  web: boolean;
  screens: readonly string[];
  error: ShownError | null;
}

/** Une longue phrase d'erreur est coupée : l'adresse d'un lien ne doit pas grossir sans fin. */
const ERROR_MAX = 200;

export function contactBody(details: ContactDetails, locale: Locale): string {
  const { contact } = t;
  const app = [APP_NAME_DISPLAY, details.version, details.build === null ? null : `(${details.build})`].filter(Boolean).join(" ");
  const lines = [`${contact.detailsVersion} ${details.web ? `${app}, ${contact.detailsSite}` : app}`];
  if (details.device) lines.push(`${contact.detailsDevice} ${details.device}`);
  if (details.screens.length > 0) lines.push(`${contact.detailsScreens} ${details.screens.join(" > ")}`);
  if (details.error) {
    const { text, code, at } = details.error;
    // Par caractères entiers : un emoji coupé en deux ne s'écrit pas dans l'adresse d'un lien.
    const letters = Array.from(text);
    const cut = letters.length > ERROR_MAX ? `${letters.slice(0, ERROR_MAX).join("")}…` : text;
    lines.push(`${contact.detailsError} ${clockTime(new Date(at), locale)}, ${cut}${code ? ` (${code})` : ""}`);
  }
  // Les lignes vides d'abord : le curseur est en haut, prêt à écrire.
  return ["", "", "", contact.detailsIntro, ...lines].join("\r\n");
}
