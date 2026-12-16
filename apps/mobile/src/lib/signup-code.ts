// Inscription sans quitter l'app (croquis 31 « Inscription », validé par le fondateur le 16 décembre 2026) : après
// « Créer mon compte », le code à 6 chiffres de l'e-mail de Supabase, tapé (ou proposé par l'iPhone au-dessus du
// clavier) dans l'app ; supabase.auth.verifyOtp ouvre alors la session, sans lien, sans site, sans seconde connexion.
// Écran : components/signup-code.tsx, derrière l'option EXPO_PUBLIC_FEATURE_SIGNUP_CODE (lib/features.ts), éteinte
// tant que le modèle d'e-mail de Supabase n'envoie pas le code.
// Logique pure, testée. Imports relatifs : fichier testé par vitest.

/** Six chiffres : la longueur par défaut des codes d'e-mail de Supabase (« Email OTP Length », à laisser à 6). */
export const SIGNUP_CODE_LENGTH = 6;

/** Ce que le champ garde d'un texte tapé, collé ou proposé par l'iPhone : les chiffres seuls, six au plus
 * (« 482 913 », « 482-913 » donnent « 482913 »). */
export function codeDigits(text: string): string {
  return text.replace(/\D/g, "").slice(0, SIGNUP_CODE_LENGTH);
}

/** Le code est complet : il part tout seul (aucun bouton « Valider » sur le croquis). */
export function codeComplete(code: string): boolean {
  return code.length === SIGNUP_CODE_LENGTH && /^\d+$/.test(code);
}

/** L'attente avant « Renvoyer le code », comme sur le croquis : « 0:42 », « 1:00 ». */
export function formatCodeWait(seconds: number): string {
  const total = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/** Refus du code par Supabase (auth-js 2.114, POST /verify) : « Token has expired or is invalid » (code
 * « otp_expired », statut 403), pour un code faux comme pour un code expiré ou déjà servi (le lien de l'e-mail
 * touché entre-temps rend le code caduc). Tout autre refus (réseau, trop d'essais) se dit avec les messages
 * communs (lib/auth-errors.ts). */
export function isCodeRejected(error: { message: string; code?: string | null }): boolean {
  return error.code === "otp_expired" || /token has expired or is invalid|invalid (?:otp|token)/i.test(error.message);
}
