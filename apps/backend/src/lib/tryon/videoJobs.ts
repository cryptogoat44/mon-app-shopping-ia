// Suivi des essais vidéo : la vidéo se prépare chez le fournisseur pendant une
// à quelques minutes, et tout ce qu'il faut pour la retrouver est dans la base
// (tryon_events.provider_job). Un redémarrage du serveur ne perd donc rien :
// la prochaine lecture du membre, ou le passage régulier (routes/
// tryonLive.ts), reprend là où l'essai en était.
// Un essai est terminé une seule fois, par la base (tryon_finish) : réussi et
// décompté la première fois que sa vidéo est vue prête ; échoué, jamais
// décompté. Une vidéo perdue de vue est présumée facturée : son prix compte
// dans la dépense du mois, pas dans le quota du membre.
import type { FastifyBaseLogger, FastifyInstance } from "fastify";
import { notifyTryonAlert } from "./alerts.js";
import { monthKeyAt } from "./calendar.js";
import type { TryonConfig } from "./config.js";
import type { TryonFailureCode } from "./failures.js";
import { LiveProviderError, type LiveTryonProvider, type VideoJobState } from "./live.js";
import type { LiveConfig } from "./liveConfig.js";
import { finishV2, readTryonEvent, type TryonEventRow, type V2Finish } from "./storeV2.js";

/** Envoi coupé avant que son numéro soit rangé (serveur arrêté en route). */
export const ORPHAN_AFTER_MS = 5 * 60_000;
/** Un numéro tout neuf peut être inconnu un instant ; au-delà, il est perdu. */
const UNKNOWN_JOB_GRACE_MS = 60_000;
/** Decart abandonne lui-même une vidéo au bout de 10 minutes. */
export const JOB_LOST_AFTER_MS = 30 * 60_000;

export type VideoOutcome = { state: "pending" } | { state: "done" } | { state: "failed"; code: string };

interface Context {
  db: FastifyInstance["supabaseAdmin"];
  provider: LiveTryonProvider;
  config: TryonConfig;
  live: LiveConfig;
  now: () => Date;
}

/** Ce que la base sait déjà d'un essai terminé ; null s'il est en cours. */
function settledOutcome(event: TryonEventRow): VideoOutcome | null {
  if (event.status === "succeeded") return { state: "done" };
  return event.status === "failed" ? { state: "failed", code: event.error_code ?? "internal" } : null;
}

/** Termine un essai vidéo ou direct dans la base, et transmet les alertes du budget. */
export async function finishLiveTry(
  context: Context,
  log: FastifyBaseLogger,
  event: { id: string; userId: string; seconds: number | null; startedAt: Date | null },
  failure: TryonFailureCode | null,
  costUsd: number
): Promise<V2Finish> {
  const { config, live, now } = context;
  const finished = await finishV2(context.db, {
    eventId: event.id,
    userId: event.userId,
    failure,
    credits: 0,
    costUsd,
    seconds: event.seconds,
    durationMs: event.startedAt === null ? null : now().getTime() - event.startedAt.getTime(),
    budgetUsd: live.monthlyBudgetUsd,
    alertThreshold: config.alertThreshold,
    timeZone: config.timeZone,
  });
  for (const kind of finished.newAlerts) notifyTryonAlert(log, kind, { periode: monthKeyAt(now(), config.timeZone), budget_usd: live.monthlyBudgetUsd });
  return finished;
}

/** Où en est un essai vidéo ; le termine s'il vient d'aboutir ou d'échouer.
 * Fournisseur ou base muets : « en cours », rien n'est changé. */
export async function settleVideo(context: Context, log: FastifyBaseLogger, event: TryonEventRow): Promise<VideoOutcome> {
  const known = settledOutcome(event);
  if (known) return known;
  const startedAt = new Date(event.created_at);
  const age = context.now().getTime() - startedAt.getTime();
  const seconds = event.max_seconds ?? 0;
  const price = seconds * context.live.videoPricePerSecondUsd;

  const close = async (failure: TryonFailureCode | null, costUsd: number): Promise<VideoOutcome> => {
    try {
      const finished = await finishLiveTry(context, log, { id: event.id, userId: event.user_id, seconds, startedAt }, failure, costUsd);
      if (finished.status === "not_found") {
        // Terminé entre-temps (deux lectures à la fois) : ce que la base en dit.
        const current = await readTryonEvent(context.db, event.id, event.user_id, "video");
        return (current && settledOutcome(current)) ?? { state: "failed", code: "expired" };
      }
      if (failure === null) log.info({ secondes: seconds, compte: finished.counted }, "Essayage vidéo réussi");
      else log.warn({ code: failure, cout_usd: costUsd }, "Essayage vidéo échoué");
      return failure === null ? { state: "done" } : { state: "failed", code: failure };
    } catch (error) {
      log.error({ error }, "Essayage vidéo : fin non enregistrée");
      return { state: "pending" };
    }
  };

  if (event.provider_job === null) return age > ORPHAN_AFTER_MS ? close("job_lost", price) : { state: "pending" };
  let state: VideoJobState;
  try {
    state = await context.provider.videoState(event.provider_job);
  } catch (error) {
    const kind = error instanceof LiveProviderError ? error.kind : null;
    if (kind === "unauthorized") log.error({ code: kind }, "Essayage vidéo : clé du fournisseur refusée");
    const lost = age > JOB_LOST_AFTER_MS || (kind === "not_found" && age > UNKNOWN_JOB_GRACE_MS);
    return lost ? close("job_lost", price) : { state: "pending" };
  }
  if (state === "done") return close(null, price);
  // Échec annoncé par le fournisseur lui-même : présumé non facturé.
  if (state === "failed") return close("job_failed", 0);
  return age > JOB_LOST_AFTER_MS ? close("job_lost", price) : { state: "pending" };
}
