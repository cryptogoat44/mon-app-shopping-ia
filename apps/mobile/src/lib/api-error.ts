import type { ApiErrorBody } from "@monapp/shared-types";

/** Réponse d'erreur de notre serveur ({ error, message }). Module à part :
 * utilisable (et testable) sans la configuration réseau de lib/api.ts.
 * `retryAfterSeconds` (build 11) : l'en-tête Retry-After d'un 429, quand le
 * serveur le donne (sinon null) — « Réessayez dans N min ». */
export class ApiError extends Error {
  constructor(
    public status: number,
    public body: ApiErrorBody,
    public retryAfterSeconds: number | null = null
  ) {
    super(body.message);
  }
}

/** L'en-tête Retry-After : un nombre de secondes, ou une date HTTP ; illisible, absent ou déjà passé : null. */
export function parseRetryAfter(value: string | null | undefined, now: number = Date.now()): number | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (/^\d{1,9}$/.test(text)) {
    const seconds = Number(text);
    return seconds > 0 ? seconds : null;
  }
  const at = Date.parse(text);
  if (!Number.isFinite(at)) return null;
  const seconds = Math.ceil((at - now) / 1000);
  return seconds > 0 ? seconds : null;
}
