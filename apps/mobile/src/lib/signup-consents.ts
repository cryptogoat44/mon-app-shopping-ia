// Ce qui a été accepté à l'inscription (déclaration d'âge, conditions, politique),
// gardé en mémoire pour la seule session en cours (Lot Q, bloc 5 — décision
// du fondateur, 2026-09-25 ; sans case à cocher depuis le 1er janvier 2027 :
// « Créer mon compte » accepte la phrase écrite au-dessus de lui).
//
// La « Dernière étape » n'enregistre ces accords sans rien réécrire que si la
// personne vient de les donner à l'inscription, dans cette même session et
// pour ce même e-mail. Sinon — compte créé ailleurs (tableau de bord
// Supabase), inscription sur un autre appareil, page rechargée, ancien compte
// — la phrase y est écrite de nouveau : jamais de déclaration enregistrée sans
// avoir été faite. Volontairement en mémoire seulement : rien n'est écrit sur
// l'appareil.

let givenFor: string | null = null;
// L'âge certifié : 18 ans aux États-Unis, 15 ailleurs (lib/app-country.ts). Certifier 15 ans ne vaut pas pour 18.
let givenAge = 0;

function normalize(email: string): string {
  return email.trim().toLowerCase();
}

/** À appeler quand « Créer mon compte » est touché, sous la phrase qui dit ce qu'il accepte. */
export function rememberSignupConsents(email: string, minimumAge: number): void {
  givenFor = normalize(email);
  givenAge = minimumAge;
}

/** Vrai si l'inscription vient d'avoir lieu pour cet e-mail. */
export function hasSignupConsents(email: string | null | undefined): boolean {
  return !!email && givenFor !== null && givenFor === normalize(email);
}

/** L'âge certifié à l'inscription pour cet e-mail ; 0 : aucune inscription dans cette session. */
export function signupAge(email: string | null | undefined): number {
  return hasSignupConsents(email) ? givenAge : 0;
}

/** Après enregistrement (ou déconnexion) : la mémoire ne sert qu'une fois. */
export function forgetSignupConsents(): void {
  givenFor = null;
  givenAge = 0;
}
