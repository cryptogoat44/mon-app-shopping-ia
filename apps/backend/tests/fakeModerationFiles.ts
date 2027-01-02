import { randomUUID } from "node:crypto";
import type { Row, fakeSupabase } from "./fakeSupabase.js";

// Les fonctions de la migration 0069 (photos masquées), imitées sur la fausse
// base, au plus près du SQL. Le vrai SQL est essayé par
// supabase/verifications/0069-essai.sql, sur une base Postgres.

type Fake = ReturnType<typeof fakeSupabase>;
type Result = { data: unknown; error: { code?: string; message: string } | null };

const OWNED = /\/storage\/v1\/object\/public\/(?:post-media|vault-media|avatars)\/([0-9a-f-]{36})\/[^/?#]+$/;
const owned = (url: unknown, owner: unknown): url is string => typeof url === "string" && OWNED.exec(url)?.[1] === owner;
const TODO = ["pending", "restoring", "purging"];

function uses(fake: Fake): { owner: string; url: string; hidden: boolean; shown: boolean }[] {
  const found: { owner: string; url: string; hidden: boolean; shown: boolean }[] = [];
  const add = (owner: unknown, urls: unknown[], hidden: boolean, shown: boolean) => {
    for (const url of urls) if (owned(url, owner)) found.push({ owner: owner as string, url, hidden, shown });
  };
  const isHidden = (row: Row) => (row.hidden_at ?? null) !== null;
  for (const post of fake.table("posts")) {
    add(post.user_id, [post.media_url, post.media_thumb_url], isHidden(post), !isHidden(post));
    for (const photo of fake.table("post_media")) if (photo.post_id === post.id) add(post.user_id, [photo.media_url, photo.media_thumb_url], isHidden(post), !isHidden(post));
  }
  for (const piece of fake.table("piece_sends")) add(piece.sender_id, [piece.image_url, piece.image_thumb_url], isHidden(piece), !isHidden(piece));
  for (const item of fake.table("vault_items")) add(item.user_id, [item.image_url], false, false);
  for (const profile of fake.table("profiles")) {
    const suspended = fake.table("suspensions").some((row) => row.user_id === profile.id);
    add(profile.id, [profile.avatar_url], suspended, !suspended);
  }
  return found;
}

const reset = { attempts: 0, next_try_at: 0, claimed_until: 0 };

/** Imite une fonction de 0069 ; undefined : ce n'en est pas une. */
export function moderationFilesRpc(fake: Fake, fn: string, args: Record<string, unknown>, now: () => number = Date.now): Result | undefined {
  const files = () => fake.table("moderation_files");
  const ok = (data: unknown): Result => ({ data, error: null });
  if (fn === "moderation_files_version") return ok(1);
  if (fn === "moderation_files_sync") {
    const byUrl = new Map<string, { owner: string; hidden: boolean; shown: boolean }>();
    for (const use of uses(fake)) {
      const seen = byUrl.get(use.url);
      byUrl.set(use.url, { owner: use.owner, hidden: use.hidden || seen?.hidden === true, shown: use.shown || seen?.shown === true });
    }
    for (const [url, use] of byUrl) {
      if (use.hidden && !use.shown && !files().some((file) => file.url === url)) {
        files().push({ id: randomUUID(), user_id: use.owner, url, reason: "hidden", state: "pending", purge_after: null, moderation_action_id: null, created_at: new Date().toISOString(), ...reset });
      }
    }
    for (const file of files()) {
      if (file.reason === "removed") {
        if (Date.parse(String(file.purge_after)) <= now() && file.state !== "purging") Object.assign(file, { state: "purging", ...reset });
        continue;
      }
      const use = byUrl.get(String(file.url));
      const wanted = !use ? "purging" : use.hidden && !use.shown ? "pending" : "restoring";
      if (file.state === wanted || (wanted === "pending" && ["held", "missing"].includes(String(file.state)))) continue;
      Object.assign(file, { state: wanted, attempts: 0, next_try_at: 0 });
    }
    return ok(files().filter((file) => TODO.includes(String(file.state))).length);
  }
  if (fn === "moderation_files_claim") {
    const due = files()
      .filter((file) => TODO.includes(String(file.state)) && Number(file.next_try_at) <= now() && Number(file.claimed_until) <= now())
      .slice(0, Number(args.p_limit));
    for (const file of due) Object.assign(file, { claimed_until: now() + 5 * 60_000, attempts: Number(file.attempts) + 1 });
    return ok(due.map(({ id, user_id, url, state, attempts }) => ({ id, user_id, url, state, attempts })));
  }
  if (fn === "moderation_files_done") {
    const file = files().find((row) => row.id === args.p_id);
    if (!file) return ok("gone");
    if (file.state !== args.p_worked) {
      Object.assign(file, reset);
      return ok("changed");
    }
    if (args.p_result === "failed") {
      Object.assign(file, { claimed_until: 0, next_try_at: now() + Math.min(60, 2 ** Number(file.attempts)) * 60_000 });
      return ok("retry");
    }
    if (file.state === "pending") Object.assign(file, { state: args.p_result === "done" ? "held" : "missing", claimed_until: 0, attempts: 0 });
    else files().splice(files().indexOf(file), 1);
    return ok("ok");
  }
  return undefined;
}

/** moderation_files_keep : les fichiers d'une image retirée, gardés `days` jours. */
export function keepFiles(fake: Fake, owner: unknown, urls: unknown[], actionId: string, days: number): void {
  for (const url of urls) {
    if (!owned(url, owner)) continue;
    const kept = { reason: "removed", moderation_action_id: actionId, purge_after: new Date(Date.now() + days * 86_400_000).toISOString() };
    const existing = fake.table("moderation_files").find((file) => file.url === url);
    if (existing) Object.assign(existing, kept, { state: existing.state === "held" ? "held" : "pending", attempts: 0, next_try_at: 0 });
    else fake.table("moderation_files").push({ id: randomUUID(), user_id: owner, url, state: "pending", created_at: new Date().toISOString(), ...reset, ...kept });
  }
}
