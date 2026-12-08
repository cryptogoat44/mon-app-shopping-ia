// Boutiques lancées tôt (build 9, lot « vitesse de la recherche »,
// interrupteur EARLY_COMPLEMENT_ENABLED, ÉTEINT par défaut). Avec les
// boutiques ensuite, l'étape « Cette pièce dans d'autres boutiques » (l'IA,
// puis Google Shopping) attend la demande de l'app (POST
// /api/searches/:id/complement), qui part quand l'app a reçu les résultats de
// Lens : un aller-retour du téléphone de plus. Allumé, le serveur démarre
// cette étape lui-même dès que la réponse du lancement est partie, et la
// demande de l'app REJOINT ce travail au lieu d'en lancer un second.
//
// Règles tenues (routes/searches.ts) :
// - mêmes verrou (claimDeferred : l'étape payante une seule fois par
//   recherche), mêmes plafonds, même budget de temps (14 s, compté depuis le
//   départ de l'étape) que la demande de l'app ;
// - « Annuler » pendant la recherche (connexion coupée avant que la réponse
//   soit partie) : rien ne démarre, rien de payant ne part ;
// - une fois la réponse partie, l'étape lancée tôt va à son terme, même si la
//   personne quitte l'écran (coût connu : une recherche Google Shopping et un
//   appel à l'IA, peut-être pour rien) ;
// - les mots du membre (lot 7A) partiraient avec la demande de l'app : dans ce
//   cas, rien n'est lancé tôt, la demande de l'app fait l'étape, comme avant ;
// - la première demande de l'app qui rejoint l'étape reçoit la requête de
//   l'IA et fait observer les boutiques pour les alertes, comme la demande qui
//   fait l'étape aujourd'hui ; sans demande de l'app (personne partie), les
//   boutiques sont rangées mais pas observées ;
// - éteint : rien de ce fichier ne sert, le chemin d'avant est inchangé.
//
// Ici, sans réseau : la décision et le registre EN MÉMOIRE des étapes lancées
// tôt (par recherche, avec le compte du lancement), que la demande de l'app
// rejoint. Un autre processus, ou un serveur redémarré, n'a pas l'étape en
// mémoire : la demande de l'app retombe sur la relecture de la base d'avant
// (une autre demande fait l'étape).
import type { SearchComplement } from "@monapp/shared-types";
import type { ShoppingMatch } from "../services/textSearch.js";

/** Issue d'une étape lancée tôt : faite (la réponse du complément, avec la
 * requête de l'IA, et les boutiques rangées pour l'observation des alertes),
 * faite mais non enregistrée, ou pas faite (verrou pris ailleurs, plus rien à
 * attendre, mots du membre, erreur) : la demande de l'app fait alors comme avant. */
export type EarlyOutcome = { kind: "done"; reply: SearchComplement; matches: ShoppingMatch[]; fresh: boolean } | { kind: "save_failed" } | null;

/** Une demande de l'app jointe à l'étape lancée tôt : `first` pour la
 * première seulement (elle reçoit la requête de l'IA et l'observation, comme
 * la demande qui fait l'étape aujourd'hui) ; « late » : pas fini à temps. */
export type EarlyJoin = { outcome: EarlyOutcome; first: boolean } | "late";

/** Démarrer tôt ? Seulement interrupteur allumé, résultats de Lens
 * enregistrés avec des boutiques à chercher (« pending »), et réponse du
 * lancement partie (jamais après « Annuler »). */
export function earlyComplementWanted(input: { enabled: boolean; shopsPending: boolean; replySent: boolean }): boolean {
  return input.enabled && input.shopsPending && input.replySent;
}

/** Après la fin d'une étape, son issue reste ce temps pour la demande de l'app. */
export const EARLY_KEEP_MS = 2 * 60_000;
const EARLY_MAX = 200;

interface EarlyJob {
  userId: string;
  promise: Promise<EarlyOutcome>;
  joined: boolean;
  timer: ReturnType<typeof setTimeout> | null;
}

const jobs = new Map<string, EarlyJob>();

function forget(id: string, job: EarlyJob): void {
  if (job.timer) clearTimeout(job.timer);
  if (jobs.get(id) === job) jobs.delete(id);
}

/** Démarre l'étape lancée tôt de cette recherche (une seule fois : déjà
 * connue, rien). `run` ne doit jamais lever d'erreur ; une erreur vaut
 * « pas faite ». L'issue reste 2 minutes après la fin, 200 étapes au plus. */
export function startEarlyJob(id: string, userId: string, run: () => Promise<EarlyOutcome>, keepMs: number = EARLY_KEEP_MS): void {
  if (jobs.has(id)) return;
  if (jobs.size >= EARLY_MAX) {
    const oldest = jobs.keys().next();
    if (!oldest.done) forget(oldest.value, jobs.get(oldest.value)!);
  }
  const job: EarlyJob = { userId, promise: Promise.resolve(null), joined: false, timer: null };
  job.promise = Promise.resolve()
    .then(run)
    .catch((): EarlyOutcome => null)
    .then((outcome) => {
      job.timer = setTimeout(() => forget(id, job), keepMs);
      job.timer.unref?.();
      return outcome;
    });
  jobs.set(id, job);
}

/** Une étape lancée tôt pour cette recherche, par ce compte ? */
export function hasEarlyJob(id: string, userId: string): boolean {
  return jobs.get(id)?.userId === userId;
}

/** La demande de l'app rejoint l'étape lancée tôt : son issue, attendue au
 * plus `maxWaitMs` (« late » au-delà ; l'étape, elle, continue). null : aucune
 * étape lancée tôt pour cette recherche et ce compte. */
export async function joinEarlyJob(id: string, userId: string, maxWaitMs: number): Promise<EarlyJoin | null> {
  const job = jobs.get(id);
  if (!job || job.userId !== userId) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<"late">((resolve) => {
    timer = setTimeout(() => resolve("late"), Math.max(0, maxWaitMs));
    timer.unref?.();
  });
  try {
    const outcome = await Promise.race([job.promise, late]);
    if (outcome === "late") return "late";
    const first = !job.joined && outcome !== null;
    if (first) job.joined = true;
    return { outcome, first };
  } finally {
    clearTimeout(timer);
  }
}

/** Tests seulement : attend la fin des étapes lancées tôt. */
export async function waitForEarlyJobs(): Promise<void> {
  await Promise.allSettled([...jobs.values()].map((job) => job.promise));
}

/** Tests seulement : oublie les étapes lancées tôt. */
export function resetEarlyJobs(): void {
  for (const [id, job] of [...jobs]) forget(id, job);
}
