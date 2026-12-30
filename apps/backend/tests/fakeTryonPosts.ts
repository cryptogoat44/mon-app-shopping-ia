import type { Row, fakeSupabase } from "./fakeSupabase.js";

// Les trois fonctions de la migration 0067 (« Avis dans le Fil »), imitées en
// mémoire pour les tests des routes (fausse base, tests/fakeSupabase.ts) :
// mêmes règles, mêmes réponses que le SQL (essayé, lui, sur une base Postgres
// jetable). Une panne : `failing` ; une réponse perdue après l'écriture : `lost`.

type Fake = ReturnType<typeof fakeSupabase>;
type RpcResult = { data: unknown; error: { code?: string; message: string } | null };

export interface FakeTryonPostsOptions {
  /** Fonctions en panne, relues à chaque appel. */
  failing?: string[];
  /** L'écriture se fait, mais sa réponse n'arrive pas. */
  lost?: boolean;
}

export function tryonPostsRpc(fake: () => Fake, options: FakeTryonPostsOptions = {}) {
  const table = (name: string) => fake().table(name);
  const calls: string[] = [];
  const refused: RpcResult = { data: null, error: { code: "P0001", message: "paramètres invalides" } };

  function read({ p_viewer_id: viewer, p_post_ids: ids }: Record<string, unknown>): Row[] {
    return table("post_tryons")
      .filter((row) => (ids as unknown[]).includes(row.post_id))
      .map((row) => {
        const votes = table("post_tryon_votes").filter((vote) => vote.post_id === row.post_id);
        const choices = row.vote === "yes_no" ? 2 : (row.pieces as unknown[]).length;
        return {
          post_id: row.post_id,
          pieces: row.pieces,
          vote: row.vote,
          counts: row.vote === null ? null : Array.from({ length: choices }, (_, choice) => votes.filter((vote) => vote.choice === choice).length),
          choice: votes.find((vote) => vote.voter_id === viewer)?.choice ?? null,
        };
      });
  }

  async function publish(args: Record<string, unknown>): Promise<RpcResult> {
    const media = args.p_media as { url: string; thumbUrl: string }[];
    const pieces = args.p_pieces as Row[];
    const vote = args.p_vote as string | null;
    if ((media.length > 1 && pieces.length !== media.length) || (vote === "yes_no" && media.length !== 1) || (vote === "which" && media.length < 2)) return refused;
    const { from } = fake().db;
    const id = args.p_post_id;
    await from("posts").insert({
      id,
      user_id: args.p_user_id,
      type: "lifestyle",
      vault_item_id: null,
      caption: args.p_caption,
      media_kind: "photo",
      media_url: media[0]!.url,
      media_thumb_url: media[0]!.thumbUrl,
      privacy: args.p_privacy,
    });
    for (const [index, photo] of media.slice(1).entries()) {
      await from("post_media").insert({ user_id: args.p_user_id, post_id: id, position: index + 1, media_url: photo.url, media_thumb_url: photo.thumbUrl });
    }
    await from("post_tryons").insert({ post_id: id, pieces, vote });
    for (const [position, match] of [...new Set(args.p_match_ids as string[])].entries()) await from("post_tagged_pieces").insert({ post_id: id, product_match_id: match, position });
    if (options.lost) return { data: null, error: { message: "réponse perdue" } };
    return { data: table("posts").filter((row) => row.id === id), error: null };
  }

  function vote({ p_post_id: postId, p_voter_id: voter, p_choice: choice }: Record<string, unknown>): Row {
    const nothing = (outcome: string) => ({ outcome, vote: null, counts: null, choice: null });
    const post = table("posts").find((row) => row.id === postId && row.hidden_at == null && row.media_removed_at == null && row.media_url != null);
    const tried = table("post_tryons").find((row) => row.post_id === postId);
    if (!post || !tried || tried.vote === null) return nothing("not_found");
    if (post.user_id === voter) return nothing("own_post");
    const choices = tried.vote === "yes_no" ? 2 : (tried.pieces as unknown[]).length;
    if (Number(choice) < 0 || Number(choice) >= choices) return nothing("bad_choice");
    const now = new Date().toISOString();
    const given = table("post_tryon_votes").find((row) => row.post_id === postId && row.voter_id === voter);
    if (given && given.choice !== choice) Object.assign(given, { choice, updated_at: now });
    if (!given) table("post_tryon_votes").push({ post_id: postId, voter_id: voter, choice, created_at: now, updated_at: now });
    const [row] = read({ p_viewer_id: voter, p_post_ids: [postId] });
    return { outcome: "ok", vote: row!.vote, counts: row!.counts, choice: row!.choice };
  }

  const rpc = async (fn: string, args: Record<string, unknown>): Promise<RpcResult> => {
    calls.push(fn);
    if (options.failing?.includes(fn)) return { data: null, error: { code: "57014", message: "panne" } };
    if (fn === "tryon_posts_read") return { data: read(args), error: null };
    if (fn === "tryon_post_publish") return publish(args);
    if (fn === "tryon_vote") return { data: [vote(args)], error: null };
    return { data: null, error: { code: "PGRST202", message: "fonction absente" } };
  };
  return { rpc, calls, options };
}
