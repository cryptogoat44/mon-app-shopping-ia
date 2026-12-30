import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { nextMoment } from "../src/lib/history-marks";
import { likeReducer, likeStateOf, noteLikeAnswer, withLikeAnswers, type LikeAction, type LikeState } from "../src/lib/post-like";

// Ménage d'avant le build 16 (erreurs-2) : la carte du Fil copiait les « j'aime » une seule fois, à sa création. Aimer sur
// l'écran de la publication puis revenir laissait un cœur vide, et le retoucher RETIRAIT le « j'aime » (le serveur
// bascule). Le cœur suit maintenant la publication relue, comme le signet à côté de lui (lib/saved-posts.ts).
const card = readFileSync(join(__dirname, "../src/components/post-card.tsx"), "utf8");
const api = readFileSync(join(__dirname, "../src/lib/api.ts"), "utf8");

const publication = (viewerHasReacted: boolean, reactionCount: number) => ({ viewerHasReacted, reactionCount });
const jouer = (state: LikeState, ...actions: LikeAction[]) => actions.reduce(likeReducer, state);
const vu = ({ reacted, count }: LikeState) => ({ reacted, count });

describe("le cœur d'une publication (logique)", () => {
  it("aimée sur un autre écran : la publication relue remplit le cœur et met le nombre à jour ; retirée, elle le vide", () => {
    const depart = likeStateOf(publication(false, 4));
    const relue = jouer(depart, { type: "synced", post: publication(true, 5) });
    expect(vu(relue)).toEqual({ reacted: true, count: 5 });
    expect(vu(jouer(relue, { type: "synced", post: publication(false, 4) }))).toEqual({ reacted: false, count: 4 });
  });

  it("la même chose que ce qui est affiché : rien ne change (aucun dessin de plus)", () => {
    const depart = likeStateOf(publication(true, 5));
    expect(jouer(depart, { type: "synced", post: publication(true, 5) })).toBe(depart);
  });

  it("un geste : affiché tout de suite, puis la réponse du serveur fait foi", () => {
    const geste = jouer(likeStateOf(publication(false, 4)), { type: "toggled" });
    expect(vu(geste)).toEqual({ reacted: true, count: 5 });
    expect(vu(jouer(geste, { type: "confirmed", post: publication(true, 7) }))).toEqual({ reacted: true, count: 7 });
    expect(vu(jouer(likeStateOf(publication(true, 5)), { type: "toggled" }))).toEqual({ reacted: false, count: 4 });
  });

  it("une relecture pendant l'envoi ne fait pas clignoter le cœur ; après la réponse, la suivante compte de nouveau", () => {
    const envoi = jouer(likeStateOf(publication(false, 4)), { type: "toggled" });
    expect(jouer(envoi, { type: "synced", post: publication(false, 6) })).toBe(envoi);
    const repondu = jouer(envoi, { type: "confirmed", post: publication(true, 7) });
    expect(vu(jouer(repondu, { type: "synced", post: publication(true, 9) }))).toEqual({ reacted: true, count: 9 });
  });

  it("deux envois en même temps (double toucher, puis le cœur) : la relecture attend la fin des deux", () => {
    const deux = jouer(likeStateOf(publication(false, 4)), { type: "toggled" }, { type: "toggled" });
    const un = jouer(deux, { type: "confirmed", post: publication(true, 5) });
    expect(jouer(un, { type: "synced", post: publication(false, 3) })).toBe(un);
    expect(vu(jouer(un, { type: "confirmed", post: publication(false, 4) }, { type: "synced", post: publication(false, 3) }))).toEqual({ reacted: false, count: 3 });
  });

  it("refusé : retour à ce qui était affiché juste avant le toucher, et la relecture suivante compte", () => {
    const avant = jouer(likeStateOf(publication(false, 4)), { type: "toggled" }, { type: "confirmed", post: publication(true, 8) });
    const refuse = jouer(avant, { type: "toggled" }, { type: "rollback", before: avant });
    expect(vu(refuse)).toEqual({ reacted: true, count: 8 });
    expect(vu(jouer(refuse, { type: "synced", post: publication(true, 9) }))).toEqual({ reacted: true, count: 9 });
  });
});

// Relecture du ménage (29 décembre 2026) : une page du Fil préparée AVANT un « j'aime » mais reçue APRÈS sa réponse
// remettait l'ancien cœur ; le retoucher retirait le « j'aime ».
describe("une page lue pendant un « j'aime »", () => {
  const page = (viewerHasReacted: boolean, reactionCount: number) => [{ id: "a", ...publication(viewerHasReacted, reactionCount) }, { id: "b", ...publication(false, 1) }];

  it("partie avant la réponse : la réponse du serveur est gardée, les autres publications ne changent pas", () => {
    const partie = nextMoment();
    noteLikeAnswer("a", publication(true, 7));
    const lue = page(false, 6);
    const vue = withLikeAnswers(lue, partie);
    expect(vue[0]).toMatchObject({ id: "a", viewerHasReacted: true, reactionCount: 7 });
    expect(vue[1]).toBe(lue[1]);
    // La carte, elle, ne bouge plus : la page dit ce qu'elle montre déjà.
    const affiche = jouer(likeStateOf(publication(false, 6)), { type: "toggled" }, { type: "confirmed", post: publication(true, 7) });
    expect(jouer(affiche, { type: "synced", post: vue[0]! })).toBe(affiche);
  });

  it("partie après la réponse : c'est la page qui dit vrai (retirée depuis un autre appareil, par exemple)", () => {
    noteLikeAnswer("a", publication(true, 7));
    const lue = page(false, 6);
    expect(withLikeAnswers(lue, nextMoment())[0]).toBe(lue[0]);
  });

  it("toutes les lectures de publications passent par là, et le « j'aime » note sa réponse", () => {
    expect(api).toContain("noteLikeAnswer(postId, result);");
    expect(api.match(/return readPostsPage<(FeedPage|ForYouPage|UserPostsPage|SavedPostsPage)>\(/g)).toHaveLength(4);
    expect(api).toContain("withLikeAnswers<Post>(await response.json(), askedAt)");
    // La publication seule passe aussi par les avis des essais publiés (lib/post-vote.ts), dans la même parenthèse.
    expect(api).toContain("withLikeAnswers<Post>([await response.json()], askedAt), askedAt)[0]!");
  });
});

describe("la carte (branchement)", () => {
  it("le cœur se recale quand la publication relue dit autre chose", () => {
    expect(card).toContain("const [likes, dispatchLikes] = useReducer(likeReducer, post, likeStateOf);");
    // « j'aime » illisibles côté serveur (0 partout) : la carte garde son vrai cœur, puis se recale à la lecture suivante.
    expect(card).toContain('if (!post.likesUnread) dispatchLikes({ type: "synced", post });');
    expect(card).toContain("}, [post.viewerHasReacted, post.reactionCount, post.likesUnread]);");
  });

  it("en échec, jamais les valeurs de la publication (elles peuvent dater d'avant) : celles d'avant le toucher", () => {
    expect(card.match(/dispatchLikes\(\{ type: "rollback", before \}\);/g)).toHaveLength(2);
    expect(card.match(/const before = likes;/g)).toHaveLength(2);
    expect(card).not.toContain("setReacted(");
  });
});
