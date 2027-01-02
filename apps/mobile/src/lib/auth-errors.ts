import { t } from "../i18n";

// Supabase (GoTrue) renvoie ses messages d'erreur en anglais, quel que soit
// le projet — il n'y a pas d'option de localisation côté service. On mappe
// ici les cas les plus courants vers un message dans la langue de l'app ;
// tout le reste tombe sur un message générique plutôt que d'afficher du
// texte technique brut à un utilisateur non-technique. Imports relatifs :
// fichier testé par vitest.
export type AuthErrorKey = keyof typeof t.auth.errors;

const KNOWN_PATTERNS: Array<{ match: RegExp; key: AuthErrorKey }> = [
  { match: /invalid login credentials/i, key: "invalidCredentials" },
  { match: /email not confirmed/i, key: "emailNotConfirmed" },
  { match: /user already registered/i, key: "alreadyRegistered" },
  { match: /password should be at least/i, key: "passwordTooShort" },
  { match: /should be different from the old password/i, key: "samePassword" },
  { match: /auth session missing|session.*expired|jwt expired/i, key: "linkExpired" },
  // « Email address "…" is invalid » (code email_address_invalid) : l'adresse est bien écrite, Supabase la refuse quand même
  // (un domaine qui ne reçoit pas d'e-mails). Sans cette ligne, l'inscription disait « Une erreur est survenue ».
  { match: /unable to validate email address|email address .*is invalid/i, key: "invalidEmail" },
  { match: /rate limit/i, key: "rateLimited" },
  // Build 11 (erreurs) : Supabase reprend le message de l'échec du réseau (AuthRetryableFetchError) : « fetch failed: … »
  // sur iPhone (expo/fetch), « Failed to fetch » (Chrome), « Load failed » (Safari), « NetworkError… » (Firefox).
  // Avant, seul l'ancien texte de React Native était reconnu : hors ligne, la connexion disait « Une erreur est survenue ».
  { match: /network request failed|^fetch failed|failed to fetch|^load failed$|networkerror when attempting/i, key: "network" },
  { match: /signups? not allowed/i, key: "signupsClosed" },
];

/** Cas reconnu (ex. « e-mail non confirmé » : l'écran propose alors de
 * renvoyer l'e-mail), ou null. */
export function authErrorKey(message: string): AuthErrorKey | null {
  return KNOWN_PATTERNS.find((p) => p.match.test(message))?.key ?? null;
}

/** Jeton anti-robots refusé par Supabase (« captcha protection: … »), point 17. */
export function isCaptchaError(message: string): boolean {
  return /captcha/i.test(message);
}

export function translateAuthError(message: string): string {
  if (isCaptchaError(message)) return t.robotCheck.rejected;
  const key = authErrorKey(message);
  return key ? t.auth.errors[key] : t.common.genericError;
}
