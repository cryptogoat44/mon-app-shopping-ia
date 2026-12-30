import { t } from "../i18n";
import { ApiError, NoSessionError } from "./api-error";
import { noteShownError } from "./contact-trail";
import { isNetworkError } from "./network-error";
import { AttemptTimeoutError } from "./retry";

// Une seule façon de dire un échec (build 11, erreurs, « dire, garder, proposer » ; approfondir/erreurs.md §5) : la
// cause sur laquelle le membre peut agir, puis ce qu'il peut faire. Avant, ce fichier ne reconnaissait le réseau
// coupé que sur le site (TypeError) : sur iPhone (expo/fetch, « fetch failed: … »), une vingtaine d'écrans disaient
// « Impossible de charger… » au lieu de « hors ligne ». Imports relatifs : fichier testé par vitest.

/** La sorte d'échec, d'où vient la phrase. */
export type ErrorKind = "offline" | "slow" | "session" | "limited" | "server" | "refused" | "other";

export function errorKind(error: unknown): ErrorKind {
  if (isNetworkError(error)) return "offline";
  if (error instanceof AttemptTimeoutError) return "slow";
  if (error instanceof NoSessionError) return "session";
  if (error instanceof ApiError) {
    if (error.status === 401) return "session";
    if (error.status === 429) return "limited";
    // Réponse illisible (page d'un déploiement, portail d'un Wi-Fi) ou panne.
    if (error.status >= 500 || error.body?.error === "unknown") return "server";
    return "refused";
  }
  // Une page HTML lue comme du JSON (portail d'un Wi-Fi) : le serveur n'a pas pu répondre.
  if (error instanceof SyntaxError) return "server";
  return "other";
}

/** La phrase d'un échec : hors ligne, lent, session finie ; sinon la phrase de la réponse du serveur (traduite, et
 * jamais technique : lib/api-error.ts, memberErrorBody) ; sinon `fallback`, la phrase de l'écran. */
export function errorMessage(error: unknown, fallback: string): string {
  const text = errorText(error, fallback);
  // Pour « Nous contacter » : la phrase montrée, et le code de la réponse du serveur.
  noteShownError(error, text, errorCode(error));
  return text;
}

/** « 500 internal_error » : la réponse du serveur, sans son texte ; null pour tout le reste. */
function errorCode(error: unknown): string | null {
  if (!(error instanceof ApiError)) return null;
  const slug = error.body?.error;
  return typeof slug === "string" && /^[a-z0-9_]{1,40}$/.test(slug) ? `${error.status} ${slug}` : String(error.status);
}

function errorText(error: unknown, fallback: string): string {
  const kind = errorKind(error);
  if (kind === "offline") return t.common.offline;
  if (kind === "slow") return t.common.slow;
  if (kind === "session") return t.common.sessionEnded;
  if (error instanceof ApiError) return error.message || fallback;
  if (kind === "server") return t.common.serverDown;
  return fallback;
}

/** Message d'un chargement en échec (charte, règle 1) : la phrase de l'échec classé (errorMessage). */
export function loadErrorMessage(error: unknown, fallback: string): string {
  return errorMessage(error, fallback);
}
