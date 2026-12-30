import type { Post, PostTryonVote } from "@monapp/shared-types";
import { nextMoment } from "./history-marks";

// L'avis demandé avec un essai publié dans le Fil (components/post-tryon.tsx), sans écran : « Oui » ou « Non », ou l'une des
// pièces. La même mécanique que le cœur (lib/post-like.ts) : un toucher s'affiche tout de suite, la réponse du serveur fait
// foi, un refus revient en arrière, et la publication relue sur un autre écran recale la carte, restée montée dans le Fil.
// Optimiste, mais vrai : à une première réponse, l'app ne connaît pas les autres (`counts` null). Elle montre le choix, et
// attend le serveur pour les pourcentages ; en changeant d'avis, elle déplace la sienne d'un choix à l'autre.
// Logique pure, testée (tests/avis-fil.test.ts). Imports relatifs : fichier lu par vitest.

/** La dernière réponse du serveur à un avis, par publication, et quand elle est arrivée. */
const answers = new Map<string, { at: number; vote: PostTryonVote }>();

/** Le serveur vient de répondre à un avis (lib/api.ts, voteOnTryonPost). */
export function noteVoteAnswer(postId: string, vote: PostTryonVote): void {
  answers.set(postId, { at: nextMoment(), vote });
}

/** Des publications lues par une demande partie au moment `askedAt` : un avis donné DEPUIS y garde sa réponse. */
export function withVoteAnswers<T extends Pick<Post, "id" | "tryon">>(posts: readonly T[], askedAt: number): T[] {
  return posts.map((post) => {
    const answer = answers.get(post.id);
    return post.tryon?.vote && answer && answer.at > askedAt ? { ...post, tryon: { ...post.tryon, vote: answer.vote } } : post;
  });
}

export interface VoteState {
  vote: PostTryonVote;
  /** Un avis parti, pas encore répondu : pendant ce temps, une relecture ne change rien. */
  sending: boolean;
}

export type VoteAction =
  /** Un toucher : affiché tout de suite, la demande part. */
  | { type: "chosen"; choice: number }
  /** La réponse du serveur : elle fait foi. */
  | { type: "confirmed"; vote: PostTryonVote }
  /** Refusé (ou réseau coupé) : ce qui était affiché juste avant le toucher. */
  | { type: "rollback"; before: VoteState }
  /** La publication relue par l'écran ; ignorée pendant une demande. */
  | { type: "synced"; vote: PostTryonVote };

export function voteStateOf(vote: PostTryonVote): VoteState {
  return { vote, sending: false };
}

export function sameVote(a: PostTryonVote, b: PostTryonVote): boolean {
  return a.kind === b.kind && a.choice === b.choice && a.counts?.join() === b.counts?.join();
}

/** Les réponses, la vôtre passée d'un choix à l'autre ; inconnues avant la première. */
function movedCounts({ counts, choice }: PostTryonVote, to: number): number[] | null {
  if (!counts) return null;
  return counts.map((count, index) => Math.max(0, count + (index === to ? 1 : 0) - (index === choice ? 1 : 0)));
}

export function voteReducer(state: VoteState, action: VoteAction): VoteState {
  switch (action.type) {
    case "chosen":
      return { vote: { ...state.vote, counts: movedCounts(state.vote, action.choice), choice: action.choice }, sending: true };
    case "confirmed":
      return { vote: action.vote, sending: false };
    case "rollback":
      return { vote: action.before.vote, sending: false };
    case "synced":
      return state.sending || sameVote(state.vote, action.vote) ? state : { ...state, vote: action.vote };
  }
}

/** Où mène un toucher, une fois le serveur entendu : la réponse, ou le retour à la dernière vérité connue et pourquoi. */
export type VoteOutcome = { action: Extract<VoteAction, { type: "confirmed" }> } | { action: Extract<VoteAction, { type: "rollback" }>; error: unknown };

/** Envoie les réponses d'une publication, une seule à la fois. Corrigé pendant l'envoi (« Oui », puis « Non » aussitôt), le
 * dernier choix part dès que la première réponse arrive : null pour ce toucher-là, celui d'avant s'en charge. `before` : ce
 * qui était affiché juste avant le toucher. */
export function voteSender(send: (choice: number) => Promise<PostTryonVote>): (choice: number, before: VoteState) => Promise<VoteOutcome | null> {
  let wanted: number | null = null;
  return async (choice, before) => {
    const busy = wanted !== null;
    wanted = choice;
    if (busy) return null;
    let known = before;
    try {
      for (;;) {
        const asked: number = wanted;
        const vote = await send(asked);
        if (wanted === asked) return { action: { type: "confirmed", vote } };
        // La première réponse est enregistrée : c'est à elle qu'un refus de la suivante ramène.
        known = voteStateOf(vote);
      }
    } catch (error) {
      return { action: { type: "rollback", before: known }, error };
    } finally {
      wanted = null;
    }
  };
}

/** Le bronze de la barre d'un résultat, derrière les mots : assez pâle pour qu'ils s'y lisent (tests/contrast.test.ts). */
export const RESULT_BAR_OPACITY = 0.26;

/** Les pourcentages, entiers, dont la somme fait toujours 100 : les points perdus à l'arrondi vont aux plus grands restes
 * (à égalité, le premier). Aucune réponse : zéro partout. */
export function voteShares(counts: readonly number[]): number[] {
  const total = counts.reduce((sum, count) => sum + count, 0);
  if (total === 0) return counts.map(() => 0);
  const exact = counts.map((count) => (count * 100) / total);
  const shares = exact.map(Math.floor);
  const missing = 100 - shares.reduce((sum, share) => sum + share, 0);
  const byRest = exact.map((value, index) => ({ index, rest: value - shares[index]! })).sort((a, b) => b.rest - a.rest || a.index - b.index);
  for (const { index } of byRest.slice(0, missing)) shares[index]! += 1;
  return shares;
}
