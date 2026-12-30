// Retour du fondateur sur le build 15 (29 décembre 2026) : « quand on tape réessayer, la plupart du temps ça refonctionne ».
// Une seule panne passagère (réseau mobile qui hoquette, serveur ou plateforme muets un instant) donnait aussitôt l'écran de
// secours. Le lecteur officiel (components/official-gate.tsx) réessaie désormais tout seul, sous « Préparation… », avant de
// montrer un message ; jamais pour un refus (compte privé, session, lien refusé, nos limites). Logique pure, testée par
// vitest : imports relatifs, aucun appel ici.
import type { VideoLookupResponse } from "@monapp/shared-types";
import type { IgCardReason } from "./instagram-official";
import { embedFailureReason } from "./player-decision";
import { retryWithDelays, type RetryOptions } from "./retry";

/** Les attentes avant le deuxième et le troisième essai : moins de 3 secondes en tout. */
export const PLAYER_RETRY_DELAYS_MS = [800, 2_000] as const;

type Patience = Pick<RetryOptions, "isCancelled" | "sleep">;

/** Un appel à notre serveur pour le lecteur, relancé tout seul tant que la panne est passagère. */
export function patiently<T>(call: () => Promise<T>, options: Patience = {}): Promise<T> {
  return retryWithDelays(call, { ...options, delaysMs: PLAYER_RETRY_DELAYS_MS, shouldRetry: (error) => embedFailureReason(error) === "embed_busy" });
}

class LinkSilent extends Error {
  constructor(readonly response: VideoLookupResponse) {
    super("La plateforme n'a pas répondu pour ce lien court.");
  }
}

/** Le lien lu par notre serveur : de même, et aussi quand c'est TikTok qui n'a pas répondu pour un lien court. Null : notre
 * serveur est resté injoignable ; un lien court toujours muet rend sa dernière réponse. */
export async function lookupPatiently(lookup: () => Promise<VideoLookupResponse>, options: Patience = {}): Promise<VideoLookupResponse | null> {
  try {
    return await patiently(async () => {
      const response = await lookup();
      if (!response.link && response.linkIssue === "unreachable") throw new LinkSilent(response);
      return response;
    }, options);
  } catch (error) {
    // Nos limites par membre : l'écran dit dans combien de minutes réessayer.
    if (embedFailureReason(error) === "embed_limited") throw error;
    return error instanceof LinkSilent ? error.response : null;
  }
}

/** La page d'Instagram s'est chargée, mais sans la vidéo (ou trop lentement pour être mise en page) : la rouvrir une fois
 * suffit le plus souvent. Jamais quand elle dit elle-même que la vidéo ne se lit pas ici (« not_playable »). */
export function worthReopening(reason: IgCardReason | null): boolean {
  return reason === "not_found" || reason === "no_answer" || reason === "not_adopted" || reason === "not_primed" || reason === "no_video";
}

/** Page rendue sans vidéo (limite passagère d'Instagram le plus souvent) : le temps de souffler avant de la rouvrir. Les
 * autres raisons ont déjà attendu. */
export const REOPEN_AFTER_NO_VIDEO_MS = 2_000;
