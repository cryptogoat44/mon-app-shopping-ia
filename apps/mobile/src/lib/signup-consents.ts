// Cases cochées à l'inscription (déclaration d'âge, conditions, politique),
// gardées en mémoire pour la seule session en cours (Lot Q, bloc 5 — décision
// du fondateur, 2026-09-25).
//
// La « Dernière étape » n'enregistre ces consentements sans redemander que
// si la personne vient de les donner à l'inscription, dans cette même
// session et pour ce même e-mail. Sinon — compte créé ailleurs (tableau de
// bord Supabase), inscription sur un autre appareil, page rechargée, ancien
// compte — les cases sont affichées et obligatoires : jamais de déclaration
// enregistrée sans avoir été faite. Volontairement en mémoire seulement :
// rien n'est écrit sur l'appareil.

let givenFor: string | null = null;
// L'âge certifié : 18 ans aux États-Unis, 15 ailleurs (lib/app-country.ts). Une case cochée à 15 ans ne vaut pas pour 18.
let givenAge = 0;
// Case facultative « statistiques d'usage » cochée ou non à l'inscription.
let analyticsChoice = false;

function normalize(email: string): string {
  return email.trim().toLowerCase();
}

/** À appeler quand l'inscription a été acceptée avec les cases cochées. */
export function rememberSignupConsents(email: string, minimumAge: number, analytics = false): void {
  givenFor = normalize(email);
  givenAge = minimumAge;
  analyticsChoice = analytics;
}

/** Choix « statistiques d'usage » fait à l'inscription (faux par défaut). */
export function signupAnalyticsChoice(email: string | null | undefined): boolean {
  return hasSignupConsents(email) && analyticsChoice;
}

/** Vrai si les cases viennent d'être cochées à l'inscription pour cet e-mail. */
export function hasSignupConsents(email: string | null | undefined): boolean {
  return !!email && givenFor !== null && givenFor === normalize(email);
}

/** L'âge certifié à l'inscription pour cet e-mail ; 0 : aucune case cochée dans cette session. */
export function signupAge(email: string | null | undefined): number {
  return hasSignupConsents(email) ? givenAge : 0;
}

/** Après enregistrement (ou déconnexion) : la mémoire ne sert qu'une fois. */
export function forgetSignupConsents(): void {
  givenFor = null;
  givenAge = 0;
  analyticsChoice = false;
}
