import { GENERIC_CLIENT_ERROR_MESSAGES, type ApiErrorBody } from "@monapp/shared-types";
import { t } from "../i18n";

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

/** Refus d'un compte suspendu par la modération (403, plugins/moderation.ts du serveur) : sa phrase, déjà traduite,
 * dit pourquoi ; réessayer ne sert à rien. */
export function isAccountSuspended(error: unknown): boolean {
  return error instanceof ApiError && error.body.error === "account_suspended";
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

/** Appel au serveur sans session sur l'appareil (build 11, erreurs : une erreur typée, jamais montrée telle quelle).
 * Le message reste celui d'avant : du texte pour les journaux, que lib/player-decision.ts reconnaît (« session »). */
export class NoSessionError extends Error {
  constructor() {
    super("Aucune session active — impossible d'appeler le backend.");
    this.name = "NoSessionError";
  }
}

/** Les phrases génériques du serveur (lib/messages.ts du serveur, dans les deux langues) : du texte technique. */
const GENERIC_INVALID_REQUEST = new Set<string>(Object.values(GENERIC_CLIENT_ERROR_MESSAGES));

/** Ce que l'app garde d'une réponse d'erreur (build 11, erreurs, « dire, garder, proposer » ; approfondir/erreurs.md,
 * point 17) : environ 45 écrans montrent `error.message` tel quel. Les phrases du serveur sont déjà traduites et
 * parlent au membre (« Ce nom d'utilisateur est déjà pris. ») : gardées. Jamais plus le texte technique : une page
 * illisible (déploiement, portail d'un Wi-Fi) → « Spotto ne répond pas pour le moment. Réessayez dans un instant. »
 * (une 5xx) ou « Le serveur n'a pas répondu comme prévu. Réessayez. » ; une erreur interne → « Une erreur est survenue.
 * Réessayez. » ; une session refusée (401, « Jeton d'authentification… ») → « Votre session a pris fin.
 * Reconnectez-vous. » (et lib/session-expiry.ts s'en occupe) ; « Requête invalide. » → « Une erreur est survenue.
 * Réessayez. ». Le code (`error`) ne change jamais : les écrans qui le lisent voient le même. */
export function memberErrorBody(status: number, body: ApiErrorBody | null): ApiErrorBody {
  const unreadable = status >= 500 ? t.common.serverDown : t.common.unknownServerError;
  if (!body || typeof body !== "object") return { error: "unknown", message: unreadable };
  // Un code sans phrase : le code est gardé, la phrase est celle d'une réponse illisible.
  if (typeof body.message !== "string" || body.message === "") return { ...body, error: typeof body.error === "string" ? body.error : "unknown", message: unreadable };
  if (status === 401) return { ...body, message: t.common.sessionEnded };
  if (status >= 500 && body.error === "internal_error") return { ...body, message: t.common.genericError };
  if (GENERIC_INVALID_REQUEST.has(body.message)) return { ...body, message: t.common.genericError };
  return body;
}
