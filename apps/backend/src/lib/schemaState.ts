// Sondes des migrations (messages, collections, notifications…) : ce que veut
// dire une réponse de la base. Une erreur ne dit PAS toujours « la migration
// manque » : la base peut être injoignable, ou trop lente. Avant le build 16,
// ces sondes rangeaient toute erreur comme « absente » : une panne d'un
// instant, juste après un redémarrage, éteignait la fonction 5 minutes, et
// l'export des données partait incomplet sans le dire.
// Ici, seulement les codes et leur lecture. Chaque sonde garde sa mémoire et
// son message : présente, mémorisée ; absente, relue au bout de 5 minutes ;
// illisible, voir chacune (jamais mémorisée comme absente).

/** Présente, absente (la base le dit), ou inconnue (elle n'a pas répondu). */
export type SchemaState = "ready" | "absent" | "unknown";

/** Sondes d'une recherche ou de l'historique : base illisible, la sonde n'est
 * refaite qu'au bout de 30 secondes (comme lib/wishAlertsSchema.ts). Une
 * recherche n'attend donc pas la base à chaque fois ; elle continue sans. */
export const SCHEMA_UNKNOWN_RETRY_MS = 30_000;

/** Réponses de la base qui veulent dire « la colonne ou la table n'existe
 * pas » (Postgres : 42703, 42P01 ; PostgREST : PGRST204, PGRST205). */
const ABSENT_CODES = new Set(["42703", "42P01", "PGRST204", "PGRST205"]);
/** « La fonction n'existe pas » (PostgREST, puis Postgres). */
const FUNCTION_ABSENT_CODES = new Set(["PGRST202", "42883"]);

interface ProbeError {
  code?: string | null;
}

/** La base dit-elle que la table ou la colonne n'existe pas ? */
export function schemaAbsent(error: ProbeError | null): boolean {
  return ABSENT_CODES.has(error?.code ?? "");
}

/** La base dit-elle que la fonction n'existe pas ? */
export function functionAbsent(error: ProbeError | null): boolean {
  return FUNCTION_ABSENT_CODES.has(error?.code ?? "");
}

/** L'erreur d'une sonde faite de plusieurs lectures (null : aucune). Une
 * seule qui dit « n'existe pas » suffit : la migration manque, même si une
 * autre lecture n'a pas reçu de réponse. */
export function probeError(checks: readonly { error: ProbeError | null }[]): ProbeError | null {
  const errors = checks.flatMap((check) => (check.error ? [check.error] : []));
  return errors.find(schemaAbsent) ?? errors[0] ?? null;
}
