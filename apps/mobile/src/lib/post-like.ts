import type { Post } from "@monapp/shared-types";
import { nextMoment } from "./history-marks";

// Le cœur d'une publication et son nombre (components/post-card.tsx), sans écran. Comme le signet (lib/saved-posts.ts) :
// un toucher s'affiche tout de suite, la réponse du serveur fait foi, un refus revient en arrière, et la publication relue
// (aimée sur un autre écran) recale la carte, qui reste montée dans le Fil. Ménage d'avant le build 16 : avant, le cœur
// n'était copié qu'une fois ; resté vide, le retoucher retirait le « j'aime » (le serveur bascule à chaque demande).

/** Ce que le serveur dit d'une publication (fil relu, ou réponse à un « j'aime »). */
type ServerLikes = Pick<Post, "viewerHasReacted" | "reactionCount">;

/** La dernière réponse du serveur à un « j'aime », par publication, et quand elle est arrivée. */
const answers = new Map<string, { at: number; likes: ServerLikes }>();

/** Le serveur vient de répondre à un « j'aime » (lib/api.ts, reactToPost). */
export function noteLikeAnswer(postId: string, { viewerHasReacted, reactionCount }: ServerLikes): void {
  answers.set(postId, { at: nextMoment(), likes: { viewerHasReacted, reactionCount } });
}

/** Des publications lues par une demande partie au moment `askedAt` : celles dont un « j'aime » a eu sa réponse DEPUIS ont
 * pu être lues avant ce « j'aime » ; elles prennent la réponse. Sans cela, un cœur touché pendant que le Fil se relit
 * montrait ensuite le contraire de la vérité. */
export function withLikeAnswers<T extends Pick<Post, "id"> & ServerLikes>(posts: readonly T[], askedAt: number): T[] {
  return posts.map((post) => {
    const answer = answers.get(post.id);
    return answer && answer.at > askedAt ? { ...post, ...answer.likes, likesUnread: undefined } : post;
  });
}

export interface LikeState {
  reacted: boolean;
  count: number;
  /** Demandes parties, pas encore répondues : pendant ce temps, une relecture ne change rien. */
  sending: number;
}

export type LikeAction =
  /** Un toucher : affiché tout de suite, la demande part. */
  | { type: "toggled" }
  /** La réponse du serveur : elle fait foi. */
  | { type: "confirmed"; post: ServerLikes }
  /** Refusé (ou réseau coupé) : ce qui était affiché juste avant le toucher. */
  | { type: "rollback"; before: LikeState }
  /** La publication relue par l'écran ; ignorée pendant une demande, dont la réponse fait foi. */
  | { type: "synced"; post: ServerLikes };

export function likeStateOf(post: ServerLikes): LikeState {
  return { reacted: post.viewerHasReacted, count: post.reactionCount, sending: 0 };
}

export function likeReducer(state: LikeState, action: LikeAction): LikeState {
  switch (action.type) {
    case "toggled":
      return { reacted: !state.reacted, count: state.count + (state.reacted ? -1 : 1), sending: state.sending + 1 };
    case "confirmed":
      return { reacted: action.post.viewerHasReacted, count: action.post.reactionCount, sending: state.sending - 1 };
    case "rollback":
      return { reacted: action.before.reacted, count: action.before.count, sending: state.sending - 1 };
    case "synced":
      if (state.sending > 0 || (state.reacted === action.post.viewerHasReacted && state.count === action.post.reactionCount)) return state;
      return { ...state, reacted: action.post.viewerHasReacted, count: action.post.reactionCount };
  }
}
