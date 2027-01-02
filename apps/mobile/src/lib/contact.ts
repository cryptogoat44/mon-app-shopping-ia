// « Nous contacter » : Apple demande aux apps où les personnes publient des
// contenus un moyen simple de joindre l'éditeur. Depuis le 31 décembre 2026,
// une adresse par sujet, sur le domaine de Spotto (BRAND_EMAILS,
// constants/brand.ts) : support@ pour « Nous contacter », report@ pour
// signaler. Aucune adresse n'est écrite ici, et jamais une adresse personnelle.
// Sans adresse réelle (domaine absent ou mal formé), l'entrée est masquée :
// jamais de champ à compléter ni de lien cassé à l'écran.
// Imports relatifs : ce fichier est testé par vitest, qui ne connaît pas
// l'alias « @/ ».
import { APP_NAME_DISPLAY, BRAND_EMAILS } from "../constants/brand";

// Adresse plausible : une partie locale, « @ », un domaine avec au moins un
// point. Seulement des caractères qu'un lien « mailto: » garde tels quels :
// ni espace, ni « ? », « & », « # » ou « % », qui en changeraient le sens.
const PLAUSIBLE_EMAIL = /^[A-Za-z0-9_+-]+(?:\.[A-Za-z0-9_+-]+)*@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;

/** L'adresse de contact, ou null si la valeur manque, est vide, est encore
 * un « [À compléter : …] » ou n'est pas une adresse e-mail. */
export function contactEmail(value: string | null | undefined): string | null {
  const email = value?.trim() ?? "";
  return PLAUSIBLE_EMAIL.test(email) ? email : null;
}

/** Objet du message, le même dans les deux langues : l'éditeur retrouve ces
 * messages d'un coup d'œil. */
export const CONTACT_SUBJECT = `${APP_NAME_DISPLAY} — contact`;

/** Lien qui ouvre la messagerie vers l'adresse, objet et texte de départ encodés. */
export function contactMailto(email: string, subject: string = CONTACT_SUBJECT, body: string = ""): string {
  return `mailto:${email}?subject=${encodeURIComponent(subject)}${body ? `&body=${encodeURIComponent(body)}` : ""}`;
}

/** L'adresse de « Nous contacter » (support@), ou null : l'entrée est alors masquée. */
export const CONTACT_EMAIL = contactEmail(BRAND_EMAILS.support);

/** L'adresse des signalements envoyés par e-mail (report@) : « Signaler cette page » d'une page look. */
export const REPORT_EMAIL = contactEmail(BRAND_EMAILS.report);
