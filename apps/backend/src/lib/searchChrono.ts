// Chronomètre d'une recherche (build 9, lot « vitesse de la recherche ») : la
// durée de chaque étape, de la préparation aux autres boutiques, dans UNE
// ligne de journal par recherche (« Chrono recherche »), pour savoir où passe
// le temps. scripts/chrono-recherche.ts en tire la médiane et le 90ᵉ centile
// de chaque étape, à partir de lignes collées dans un fichier.
//
// Rien de personnel : des durées en millisecondes, des issues tirées de
// listes fermées, le code de réponse et les 8 premiers caractères de
// l'identifiant de la recherche (jamais le compte, une adresse, des mots, une
// requête ni un titre). Journal racine (fastify.log), comme « Mesure recherche ».
//
// Le lancement et les autres boutiques se font dans deux requêtes (boutiques
// ensuite) : le chronomètre d'un lancement qui attend ses boutiques est gardé
// EN MÉMOIRE (une minute au plus, 500 au plus), complété par l'étape des
// boutiques, puis écrit. Sans réseau ; horloge et délai injectables (tests).
import type { ComplementStatus } from "@monapp/shared-types";
import type { SearchOutcomeCode } from "./searchMeasure.js";

/** Message de la ligne, lu par scripts/chrono-recherche.ts. */
export const CHRONO_LOG_MESSAGE = "Chrono recherche";

/** Les étapes mesurées, dans l'ordre du parcours, en millisecondes. Une étape
 * qui n'a pas eu lieu (cache trouvé, recherche refusée avant…) vaut null. */
export const CHRONO_STEPS = [
  // Préparation (POST /api/searches/prepare), puis le temps passé sur le
  // téléphone et le réseau jusqu'à l'arrivée du lancement.
  "prepareMs",
  "gapMs",
  // Lancement (POST /api/searches/:id/run).
  /** Arrivée → début du traitement (session vérifiée auprès de Supabase, limites). */
  "authMs",
  /** Réception de la photo (formulaire lu en entier). */
  "photoMs",
  /** Recherche relue, disjoncteur. */
  "checksMs",
  /** Image prête (recadrée, réduite). */
  "imageMs",
  /** Verrou du lancement. */
  "lockMs",
  /** Cadrage par l'IA (lot 7B) ; quelques millisecondes quand il ne sert pas. */
  "framingMs",
  /** Cache de Lens (voie C) : lecture, ou attente d'un appel identique. */
  "cacheMs",
  /** Image déposée, lien signé. */
  "uploadMs",
  /** Place réservée dans les plafonds. */
  "reserveMs",
  /** Google Lens. */
  "lensMs",
  /** Image effacée. */
  "discardMs",
  /** Enregistrement des propositions et de la recherche. */
  "saveMs",
  /** Disjoncteur, après l'appel. */
  "breakerMs",
  /** Total du lancement : arrivée → réponse partie. */
  "launchMs",
  // Autres boutiques.
  /** Réponse du lancement partie → arrivée de la demande des boutiques de l'app. */
  "appRequestMs",
  /** Réponse du lancement partie → début de l'étape payante (verrou posé). */
  "shopsStartMs",
  /** Boutiques lancées tôt : attente de la demande de l'app jointe au travail en cours. */
  "joinWaitMs",
  /** L'IA (requête des boutiques). */
  "aiMs",
  /** Google Shopping. */
  "shoppingMs",
  /** Enregistrement des boutiques. */
  "shopsSaveMs",
  /** Étape des boutiques entière. */
  "shopsMs",
  /** Réponse du lancement partie → boutiques enregistrées. */
  "shopsReadyMs",
] as const;
export type ChronoStep = (typeof CHRONO_STEPS)[number];

/** Issue du lancement, d'après son code de réponse (cancelled : connexion
 * coupée avant la réponse, « Annuler »). */
export type ChronoLaunch = "ok" | "refused" | "error" | "cancelled";

/** Où l'étape des boutiques a tourné : dans le lancement (apps déjà
 * installées), dans la demande de l'app (boutiques ensuite), ou lancée tôt
 * par le serveur (EARLY_COMPLEMENT_ENABLED). */
export type ChronoShopsMode = "launch" | "app" | "early";

/** Issue des boutiques : celle du complément (« none » : il n'a pas tourné),
 * « save_failed » (non enregistrées), « pending » (toujours attendues quand
 * la ligne est écrite : l'app ne les a pas demandées dans la minute). */
export type ChronoShops = ComplementStatus | "none" | "save_failed" | "pending";

export interface SearchChrono {
  /** Identifiant complet, en mémoire seulement : la ligne n'en garde que 8 caractères. */
  readonly id: string;
  /** Arrivée du lancement (horloge en ms). */
  readonly arrivedAt: number;
  steps: Partial<Record<ChronoStep, number>>;
  lensFrom: "call" | "cache" | null;
  lens: SearchOutcomeCode | null;
  launch: ChronoLaunch | null;
  http: number | null;
  shopsMode: ChronoShopsMode | null;
  shops: ChronoShops | null;
  /** Les boutiques viennent après la réponse (boutiques ensuite) : la ligne attend leur issue. */
  shopsAwaited: boolean;
  /** Réponse du lancement partie (horloge en ms) ; null avant. */
  launchEndAt: number | null;
}

/** Ajoute `ms` à une étape (jamais négatif). */
export function addStep(chrono: SearchChrono | null | undefined, step: ChronoStep, ms: number): void {
  if (!chrono || !Number.isFinite(ms)) return;
  chrono.steps[step] = (chrono.steps[step] ?? 0) + Math.max(0, ms);
}

/** Mesure `run` sous le nom `step`, qu'il réussisse ou lève une erreur ; sans chronomètre, `run` tel quel. */
export async function timed<T>(chrono: SearchChrono | null | undefined, step: ChronoStep, run: () => Promise<T>, now: () => number = Date.now): Promise<T> {
  if (!chrono) return run();
  const started = now();
  try {
    return await run();
  } finally {
    addStep(chrono, step, now() - started);
  }
}

// ---- Préparation : sa durée, gardée jusqu'au lancement ----

const PREPARED_MAX = 500;
const PREPARED_TTL_MS = 10 * 60_000;
const prepared = new Map<string, { prepareMs: number; endedAt: number }>();

/** Une recherche vient d'être préparée : sa durée, et l'heure de la réponse
 * (500 au plus, 10 minutes au plus ; jamais rien d'autre). */
export function notePrepared(id: string, prepareMs: number, endedAt: number): void {
  for (const [key, entry] of prepared) {
    if (prepared.size < PREPARED_MAX && endedAt - entry.endedAt <= PREPARED_TTL_MS) break;
    prepared.delete(key);
  }
  prepared.set(id, { prepareMs: Math.max(0, prepareMs), endedAt });
}

/** Un lancement commence : un chronomètre neuf, avec la préparation de cette
 * recherche si elle est connue (même processus, moins de 10 minutes). */
export function startChrono(id: string, arrivedAt: number): SearchChrono {
  const chrono: SearchChrono = {
    id,
    arrivedAt,
    steps: {},
    lensFrom: null,
    lens: null,
    launch: null,
    http: null,
    shopsMode: null,
    shops: null,
    shopsAwaited: false,
    launchEndAt: null,
  };
  const prep = prepared.get(id);
  prepared.delete(id);
  if (prep && arrivedAt - prep.endedAt <= PREPARED_TTL_MS) {
    chrono.steps.prepareMs = prep.prepareMs;
    chrono.steps.gapMs = Math.max(0, arrivedAt - prep.endedAt);
  }
  return chrono;
}

// ---- La ligne ----

export type ChronoLogLine = {
  /** Les 8 premiers caractères de l'identifiant de la recherche. */
  id: string;
  launch: ChronoLaunch | null;
  http: number | null;
  lensFrom: "call" | "cache" | null;
  lens: SearchOutcomeCode | null;
  shopsMode: ChronoShopsMode | null;
  shops: ChronoShops | null;
} & Record<ChronoStep, number | null>;

export function chronoLogLine(chrono: SearchChrono): ChronoLogLine {
  const steps = Object.fromEntries(CHRONO_STEPS.map((step) => [step, chrono.steps[step] === undefined ? null : Math.round(chrono.steps[step]!)])) as Record<ChronoStep, number | null>;
  return {
    id: chrono.id.slice(0, 8),
    launch: chrono.launch,
    http: chrono.http,
    lensFrom: chrono.lensFrom,
    lens: chrono.lens,
    shopsMode: chrono.shopsMode,
    shops: chrono.shops ?? (chrono.shopsAwaited ? "pending" : null),
    ...steps,
  };
}

function launchOutcome(http: number | null): ChronoLaunch {
  if (http === null) return "cancelled";
  if (http >= 500) return "error";
  if (http >= 400) return "refused";
  return "ok";
}

// ---- Lancements qui attendent leurs boutiques ----

/** Le journal où la ligne est écrite (fastify.log, le journal racine). */
export interface ChronoLog {
  info(line: object, msg: string): void;
}

/** Au plus ce temps après la réponse du lancement, la ligne attend l'issue des boutiques. */
export const CHRONO_HOLD_MS = 60_000;
const PARKED_MAX = 500;

interface Parked {
  chrono: SearchChrono;
  log: ChronoLog;
  shopsDone: boolean;
  appSeen: boolean;
  timer: ReturnType<typeof setTimeout>;
}

const parked = new Map<string, Parked>();

function emit(chrono: SearchChrono, log: ChronoLog): void {
  try {
    log.info(chronoLogLine(chrono), CHRONO_LOG_MESSAGE);
  } catch {
    // Le chronomètre ne fait jamais tomber une recherche.
  }
}

function release(id: string): void {
  const entry = parked.get(id);
  if (!entry) return;
  clearTimeout(entry.timer);
  parked.delete(id);
  emit(entry.chrono, entry.log);
}

/** La réponse du lancement est partie (`http`), ou la connexion a été coupée
 * avant (null) : le total du lancement est noté ; la ligne est écrite tout de
 * suite, ou, si les boutiques viennent après, gardée jusqu'à leur issue (et
 * l'arrivée de la demande de l'app), une minute au plus. */
export function settleLaunch(chrono: SearchChrono, log: ChronoLog, http: number | null, at: number, holdMs: number = CHRONO_HOLD_MS): void {
  chrono.launchEndAt = at;
  chrono.http = http;
  chrono.launch ??= launchOutcome(http);
  chrono.steps.launchMs = Math.max(0, at - chrono.arrivedAt);
  if (!chrono.shopsAwaited || http === null || http >= 300) {
    // Coupée avant la réponse, ou réponse en erreur : l'app n'attend aucune boutique.
    chrono.shopsAwaited = false;
    emit(chrono, log);
    return;
  }
  release(chrono.id);
  if (parked.size >= PARKED_MAX) {
    const oldest = parked.keys().next().value;
    if (oldest !== undefined) release(oldest);
  }
  const timer = setTimeout(() => release(chrono.id), holdMs);
  timer.unref?.();
  parked.set(chrono.id, { chrono, log, shopsDone: false, appSeen: false, timer });
}

/** Le chronomètre gardé de cette recherche (null : aucun, ou déjà écrit). */
export function parkedChrono(id: string): SearchChrono | null {
  return parked.get(id)?.chrono ?? null;
}

function releaseIfComplete(id: string): void {
  const entry = parked.get(id);
  if (!entry || !entry.shopsDone || !entry.appSeen) return;
  // Lancées tôt : ce que la demande de l'app a encore attendu après son arrivée.
  const { steps } = entry.chrono;
  if (entry.chrono.shopsMode === "early" && steps.appRequestMs !== undefined && steps.shopsReadyMs !== undefined) steps.joinWaitMs = Math.max(0, steps.shopsReadyMs - steps.appRequestMs);
  release(id);
}

/** La demande des boutiques de l'app est arrivée (la première compte). */
export function noteAppRequest(id: string, at: number): void {
  const entry = parked.get(id);
  if (!entry || entry.appSeen) return;
  entry.appSeen = true;
  if (entry.chrono.launchEndAt !== null) entry.chrono.steps.appRequestMs = Math.max(0, at - entry.chrono.launchEndAt);
  releaseIfComplete(id);
}

/** L'étape des boutiques est finie (ses durées sont notées) : la ligne est
 * écrite dès que la demande de l'app est arrivée aussi. */
export function noteShopsDone(id: string): void {
  const entry = parked.get(id);
  if (!entry) return;
  entry.shopsDone = true;
  releaseIfComplete(id);
}

/** Tests seulement : écrit tout de suite les lignes gardées. */
export function flushParkedChronos(): void {
  for (const id of [...parked.keys()]) release(id);
}

/** Tests seulement : oublie tout, sans rien écrire. */
export function resetSearchChronos(): void {
  for (const entry of parked.values()) clearTimeout(entry.timer);
  parked.clear();
  prepared.clear();
}
