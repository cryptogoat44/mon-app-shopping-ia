// Le lecteur officiel (components/official-gate.tsx) réessaie tout seul, sans que le membre le voie.
//
// Retour du fondateur sur le build 15 (29 décembre 2026) : « quand on tape réessayer, la plupart du temps ça refonctionne ».
// Puis sa demande du 30 décembre 2026 au soir : « je veux que nous, automatiquement, on réessaye tout seul, sans que
// l'utilisateur le voit ». Le bouton « Réessayer » de cet écran n'existe donc plus :
//  1. une panne PASSAGÈRE (réseau qui hoquette, serveur ou plateforme muets, page arrivée sans la vidéo) est retentée sous
//     « Préparation… », avec des attentes qui s'allongent et un peu de hasard (PLAYER_RETRY_DELAYS_MS, retryDelay) ;
//  2. au bout de PLAYER_GUIDE_AFTER_MS, l'écran propose la capture, et les essais continuent DERRIÈRE : la vidéo s'ouvre
//     d'elle-même dès qu'elle répond, sauf si le membre a commencé autre chose ;
//  3. NOS limites par membre (429) : le délai donné par le serveur est attendu, puis l'essai repart tout seul ;
//  4. un vrai refus (session, lecteur coupé) est dit tout de suite, sans essai ; un « non » d'Instagram ou de Meta est relu
//     avant d'être dit (lib/instagram-verdict.ts, 1er janvier 2027).
// Jamais de rafale : au plus AUTO_RETRIES_PER_HOUR essais automatiques par heure, toutes vidéos confondues (au plus la
// moitié de chaque limite du serveur, apps/backend/src/lib/rateLimits.ts : le reste est pour les ouvertures du membre).
// Logique pure, testée par vitest (tests/player-patience.test.ts) : imports relatifs, aucun appel ni minuteur ici ; le
// crochet qui la fait tourner : lib/use-player-patience.ts.
import type { IgCardReason } from "./instagram-official";

/** L'attente avant chaque nouvel essai ; la dernière vaut pour tous les suivants. Les quatre premières tiennent dans
 * PLAYER_GUIDE_AFTER_MS : cinq essais (0 ; 0,8 ; 2,8 ; 6,8 ; 14,8 s) avant de proposer la capture. */
export const PLAYER_RETRY_DELAYS_MS = [800, 2_000, 4_000, 8_000, 15_000, 30_000, 60_000] as const;
/** Le hasard ajouté à chaque attente (± 20 %) : après une panne générale, les téléphones ne reviennent pas tous ensemble. */
export const PLAYER_RETRY_JITTER = 0.2;
/** « Préparation… » seule, puis la capture proposée. 15 s : un peu plus que les 12 s déjà laissées à un lecteur muet
 * (PLAYER_TIMINGS.noAnswerMs), le temps de cinq essais ; au-delà, le membre a mieux à faire que regarder une attente. */
export const PLAYER_GUIDE_AFTER_MS = 15_000;
/** Un premier échec tardif (un appel pendu) laisse toujours le temps d'un nouvel essai : la capture n'apparaît pas pour
 * disparaître aussitôt. */
export const PLAYER_GUIDE_GRACE_MS = 4_000;
/** Un appel à notre serveur sans réponse est abandonné après ce délai et compte comme une panne passagère (avant, un appel
 * pendu laissait « Préparation… » jusqu'à la minute d'iOS). */
export const PLAYER_ATTEMPT_TIMEOUT_MS = 20_000;
/** Nos limites par membre sans délai donné : une attente prudente. */
export const PLAYER_LIMITED_DELAY_MS = 5 * 60_000;
/** Pas de réseau : l'essai repart au retour du réseau (lib/connectivity.ts) ; au plus tard après cette attente. */
export const PLAYER_OFFLINE_DELAY_MS = 30_000;
/** La page d'Instagram arrivée sans la vidéo est rouverte au plus ce nombre de fois, sous le même voile ; ensuite, la carte
 * (avant le 30 décembre 2026 : une seule fois). Chaque page se charge chez Instagram : pas davantage. */
export const PLAYER_PAGE_REOPENINGS = 2;

/** Une vidéo perdue en route (sa balise retirée par la page) est rouverte ce nombre de fois au même instant ; au-delà, la
 * carte d'Instagram telle quelle la lit. */
export const LOST_REOPENINGS = 3;

/** Ce qu'un essai redemande : le lien, un lien court de TikTok, le code d'Instagram, ou la page du lecteur (aucun appel à
 * notre serveur). `look` : la relecture des oui/non d'Instagram par le téléphone (lib/instagram-verdict.ts), comptée à part
 * pour ne jamais prendre la place d'une réouverture. */
export type RetryKind = "lookup" | "shortLink" | "embed" | "page" | "look";
/** Essais automatiques par heure, toutes vidéos confondues. */
export const AUTO_RETRIES_PER_HOUR: Readonly<Record<RetryKind, number>> = { lookup: 60, shortLink: 20, embed: 30, page: 60, look: 60 };
const HOUR_MS = 60 * 60_000;

/** L'attente avant le prochain essai, après `failures` échecs de suite (1 : le premier). */
export function retryDelay(input: { failures: number; limited?: boolean; retryAfterSeconds?: number | null; offline?: boolean }, random: () => number = Math.random): number {
  // Nos limites : jamais plus tôt que le délai donné, un rien plus tard (hasard vers le haut seulement).
  if (input.limited) return Math.round((input.retryAfterSeconds ? input.retryAfterSeconds * 1000 : PLAYER_LIMITED_DELAY_MS) + random() * 5_000);
  const step = Math.min(Math.max(1, input.failures), PLAYER_RETRY_DELAYS_MS.length) - 1;
  const base = PLAYER_RETRY_DELAYS_MS[step]!;
  const delay = Math.round(base * (1 - PLAYER_RETRY_JITTER + 2 * PLAYER_RETRY_JITTER * random()));
  return input.offline ? Math.max(delay, PLAYER_OFFLINE_DELAY_MS) : delay;
}

/** Dans combien de temps proposer la capture : le reste des 15 s (au moins un essai de plus après le premier échec) ; tout de suite quand l'attente les dépasse déjà et qu'elle
 * est annoncée par le serveur (nos limites : rien ne se passera d'ici là). */
export function guideDelay(input: { sinceMs: number; now: number; failures: number; limited?: boolean; waitMs?: number }): number {
  const left = Math.max(input.failures <= 1 ? PLAYER_GUIDE_GRACE_MS : 0, PLAYER_GUIDE_AFTER_MS - (input.now - input.sinceMs));
  return input.limited && (input.waitMs ?? 0) > left ? 0 : left;
}

export interface RetryBudget {
  /** 0 : un essai automatique est permis maintenant ; sinon l'attente (ms) avant qu'une place se libère. */
  waitMs: (kind: RetryKind, now: number) => number;
  /** Un essai automatique part. */
  take: (kind: RetryKind, now: number) => void;
}

/** Le compte des essais automatiques de l'heure écoulée. */
export function createRetryBudget(limits: Readonly<Record<RetryKind, number>> = AUTO_RETRIES_PER_HOUR): RetryBudget {
  const taken: Record<RetryKind, number[]> = { lookup: [], shortLink: [], embed: [], page: [], look: [] };
  const recent = (kind: RetryKind, now: number) => (taken[kind] = taken[kind].filter((at) => now - at < HOUR_MS));
  return {
    waitMs: (kind, now) => {
      const list = recent(kind, now);
      return list.length < limits[kind] ? 0 : list[list.length - limits[kind]]! + HOUR_MS - now;
    },
    take: (kind, now) => void recent(kind, now).push(now),
  };
}

/** Un seul compte pour toute l'app. */
export const autoRetryBudget = createRetryBudget();

/** La page d'Instagram s'est chargée, mais sans la vidéo (ou trop lentement pour être mise en page) : la rouvrir
 * suffit le plus souvent. Quand elle dit elle-même que la vidéo ne se lit pas ici (« not_playable »), c'est une lecture de
 * plus : lib/instagram-verdict.ts. */
export function worthReopening(reason: IgCardReason | null): boolean {
  return reason === "not_found" || reason === "no_answer" || reason === "not_adopted" || reason === "not_primed" || reason === "no_video";
}

/** Page rendue sans vidéo (limite passagère d'Instagram le plus souvent) : le temps de souffler avant de la rouvrir. Les
 * autres raisons ont déjà attendu. */
export const REOPEN_AFTER_NO_VIDEO_MS = 2_000;
