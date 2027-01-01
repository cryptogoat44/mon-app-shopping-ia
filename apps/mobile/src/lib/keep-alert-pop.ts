// La carte de l'alerte, juste après « Garder » (components/keep-alert-pop.tsx ; retour du fondateur sur le build 16, 1er janvier
// 2027) : quand elle paraît, et combien de temps elle reste. Imports relatifs : fichier testé par vitest.
import { keepAlertAllowed, type KeepAlertContext, type KeepAlertPiece, type KeptWish } from "./keep-alert";
import type { WishAlertsStatus } from "@monapp/shared-types";

/** Ignorée, elle s'en va d'elle-même après ce temps : assez pour lire deux lignes, pas assez pour gêner. */
export const KEEP_ALERT_REST_MS = 8000;
/** Un choix enregistré : le temps de voir l'interrupteur à sa place. */
export const KEEP_ALERT_SAVED_MS = 3500;

/** La carte peut-elle paraître pour cette pièce ? Seulement si une alerte y a un sens (la même règle que la ligne de la page),
 * et jamais sous la cabine de l'essayage. Décidé au toucher de « Garder » : sinon, c'est la page qui montre son message. */
export function keepAlertPops(status: Pick<WishAlertsStatus, "available">, piece: KeepAlertPiece, context: KeepAlertContext, tryonOpen: boolean): boolean {
  return !tryonOpen && keepAlertAllowed(status, piece, context);
}

/** Une fois la pièce gardée : la carte a besoin de son Envie pour enregistrer un choix. */
export function keepAlertReady(saved: KeptWish | null): boolean {
  return saved !== null && saved.wishId !== null;
}
