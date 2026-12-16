// Retour dans l'app : relire ou non ce qui est affiché (lib/use-resume-refresh.ts). Logique pure, testée
// (tests/connectivity.test.ts). Imports relatifs : vitest.

/** Parti au moins aussi longtemps : ce qui est affiché a pu changer (messages, activité, fil), on le relit. */
export const RESUME_REFRESH_AFTER_MS = 5 * 60_000;

/** `leftAt` : quand l'app a quitté le premier plan (null : inconnu, rien à relire). */
export function resumeRefreshDue(leftAt: number | null, now: number): boolean {
  return leftAt !== null && now - leftAt >= RESUME_REFRESH_AFTER_MS;
}
