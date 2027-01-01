// « Données » : les lectures de la migration 0079. Chaque réponse est relue avec
// zod ; une base muette n'est jamais une liste vide (AdminDbError, donc un refus).
import { z } from "zod";
import { parisNow } from "../clock.js";
import { AdminDbError, call, read, TIME, TIMEOUT_MS, type Db } from "../store.js";
import type { ListName, ObjectKind, PartName } from "./view.js";

const TEXT = z.string().nullable();
const SUM = z.coerce.number();
const IMAGES = z.array(z.string().nullable()).transform((urls) => urls.filter((url) => url !== null));

const FOUND = z.array(z.object({ id: z.guid(), username: TEXT, display_name: TEXT, avatar_url: TEXT, created_at: TIME, suspended: z.boolean() })).max(10);
export type FoundMember = z.infer<typeof FOUND>[number];
export const findMembers = (fastify: Db, start: string) => call(fastify, "admin_find", { p_start: start }, FOUND);

const EMAIL = z.array(z.object({ user_id: z.guid(), email: TEXT })).max(1);
/** L'adresse de ce membre. */
export const emailOf = async (fastify: Db, member: string): Promise<string | null> => (await call(fastify, "admin_email", { p_user: member, p_email: null }, EMAIL))[0]?.email ?? null;
/** Le membre qui porte exactement cette adresse. */
export const memberByEmail = async (fastify: Db, email: string): Promise<string | null> => (await call(fastify, "admin_email", { p_user: null, p_email: email }, EMAIL))[0]?.user_id ?? null;

const OPENED = z.array(z.object({ n: z.number().int() }));
const SHOWN = z.array(z.object({ n: z.number().int(), user_id: z.guid() }));
/** Les derniers membres dont la fiche a été ouverte, le plus récent d'abord. */
export async function recentMembers(fastify: Db, max: number): Promise<FoundMember[]> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  const lines = await read(fastify.supabaseAdmin.from("admin_journal").select("n").eq("action", "fiche_ouverte").order("n", { ascending: false }).limit(40).abortSignal(signal), OPENED);
  if (lines.length === 0) return [];
  const targets = await read(fastify.supabaseAdmin.from("admin_journal_targets").select("n, user_id").in("n", lines.map((line) => line.n)).order("n", { ascending: false }).abortSignal(signal), SHOWN);
  return namedMembers(fastify, [...new Set(targets.map((target) => target.user_id))].slice(0, max));
}

/** Les mêmes lignes, pour des membres déjà connus (« Ouvertes récemment », recherche par e-mail). */
export async function namedMembers(fastify: Db, ids: readonly string[]): Promise<FoundMember[]> {
  if (ids.length === 0) return [];
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  const [profiles, suspended] = await Promise.all([
    read(fastify.supabaseAdmin.from("profiles").select("id, username, display_name, avatar_url, created_at").in("id", [...ids]).abortSignal(signal), z.array(FOUND.element.omit({ suspended: true }))),
    read(fastify.supabaseAdmin.from("suspensions").select("user_id").in("user_id", [...ids]).abortSignal(signal), z.array(z.object({ user_id: z.guid() }))),
  ]);
  return ids.flatMap((id) => profiles.filter((row) => row.id === id).map((row) => ({ ...row, suspended: suspended.some((other) => other.user_id === id) })));
}

const TALLY = z.object({ n: z.number().int(), at: TIME.nullable(), title: TEXT.optional() });
const MEMBER = z
  .object({
    id: z.guid(),
    username: TEXT,
    display_name: TEXT,
    avatar_url: TEXT,
    bio: TEXT,
    link_url: TEXT,
    locale: TEXT,
    is_private: z.boolean(),
    created_at: TIME,
    country: TEXT,
    seen_on: TEXT,
    suspended_at: TIME.nullable(),
    suspension: z.guid().nullable(),
    age_version: TEXT,
    tryon: z.object({ age: TEXT, age_at: TIME.nullable() }).nullable(),
    tryons: z.number().int(),
    settings: z.object({
      default_privacy: z.string(),
      messages_from: z.string(),
      piece_sends_from: z.string(),
      mentions_from: z.string(),
      discoverable: z.boolean(),
      wishes_shown: z.boolean(),
      vault_shown: z.boolean(),
      price_alerts: z.boolean(),
      help_others: z.boolean(),
      read_receipts: z.boolean(),
    }),
    searches: TALLY,
    pieces: TALLY,
    posts: TALLY,
    wishes: TALLY,
    purchases: TALLY,
    consents: z.number().int(),
    reports_received: z.number().int(),
    reports_made: z.number().int(),
    support: z.number().int(),
    rest: z.record(z.string(), z.number().int()),
  })
  .nullable();
export type Member = NonNullable<z.infer<typeof MEMBER>>;
export const readMember = (fastify: Db, id: string) => call(fastify, "admin_member", { p_user: id }, MEMBER);

const LINES = z.array(z.object({ ref: z.string(), user_id: z.guid().nullable(), username: TEXT, at: TIME, title: TEXT, data: z.record(z.string(), z.unknown()) }));
export type Line = z.infer<typeof LINES>[number];
/** La page suivante part d'ici. */
export interface Cursor {
  at: string;
  ref: string;
}
export type Listed = Exclude<ListName, "costs"> | "removals" | "tryon_reports" | Exclude<PartName, "plan" | "costs" | "rest" | "settings" | "reports"> | "periods" | "rewards" | "reports_made" | "reports_received" | "decisions";
export const readLines = (fastify: Db, list: Listed, options: { filter?: string; member?: string | null; before?: Cursor | null; limit: number }) =>
  call(
    fastify,
    "admin_list",
    { p_list: list, p_filter: options.filter ?? "all", p_user: options.member ?? null, p_before: options.before?.at ?? null, p_before_ref: options.before?.ref ?? null, p_limit: options.limit },
    LINES
  );

const LOCK = z.array(z.object({ user_id: z.guid().nullable(), locked: z.enum(["private", "reported"]).nullable() })).max(1);
/** À qui est cette fiche, et faut-il un code ? null : elle n'existe pas. */
export async function readLock(fastify: Db, kind: ObjectKind, ref: string): Promise<{ member: string | null; locked: "private" | "reported" | null } | null> {
  const [row] = await call(fastify, "admin_lock", { p_kind: kind, p_ref: ref }, LOCK);
  return row ? { member: row.user_id, locked: row.locked } : null;
}

const OWNER = { user_id: z.guid(), username: TEXT };
const PRICE = { price: z.number().nullable(), currency: TEXT };
const OBJECTS = {
  search: z.object({
    ...OWNER,
    id: z.guid(),
    created_at: TIME,
    source_platform: z.string(),
    source_url: TEXT,
    status: z.string(),
    outcome: TEXT,
    failure_kind: TEXT,
    kept_count: z.number().nullable(),
    total_seconds: z.number().nullable(),
    shopping_calls: z.number().nullable(),
    lens_from_cache: z.boolean().nullable(),
    erased_at: TIME.nullable(),
    typed: z.boolean(),
    moment: z.number().nullable(),
    from: TEXT,
    pieces: z.array(z.object({ id: z.guid(), name: z.string(), shop: TEXT, image: TEXT, wrong: z.boolean(), ...PRICE })),
  }),
  piece: z.object({ ...OWNER, ...PRICE, id: z.guid(), search_id: z.guid(), at: TIME, name: z.string(), brand: TEXT, shop: TEXT, url: TEXT, price_max: z.number().nullable(), image: TEXT, origin: TEXT, in_stock: z.boolean().nullable(), wrong: TEXT }),
  post: z.object({
    ...OWNER,
    id: z.guid(),
    account_private: z.boolean(),
    at: TIME,
    caption: TEXT,
    privacy: z.string(),
    hidden_at: TIME.nullable(),
    media_removed_at: TIME.nullable(),
    video: z.boolean(),
    images: IMAGES,
    likes: z.number(),
    comments: z.number(),
    votes: z.record(z.string(), z.number()).nullable(),
    reports: z.number(),
    open_report: z.guid().nullable(),
    piece: TEXT,
  }),
  wish: z.object({
    ...OWNER,
    ...PRICE,
    id: z.guid(),
    at: TIME,
    title: z.string(),
    shop: TEXT,
    url: TEXT,
    image: TEXT,
    last_price: z.number().nullable(),
    last_currency: TEXT,
    last_seen_on: TEXT,
    stock: TEXT,
    stock_on: TEXT,
    alert: z.boolean(),
    restock: z.boolean(),
    target: z.number().nullable(),
    target_currency: TEXT,
    collections: z.array(z.string()),
    friends: z.boolean(),
  }),
  purchase: z.object({ ...OWNER, id: z.guid(), at: TIME, title: TEXT, image: TEXT, category: TEXT, friends: z.boolean(), shop: TEXT, network: TEXT, reported_at: TIME.nullable(), state: z.string() }),
  subscription: z.object({ ...OWNER, id: z.string(), formula: z.string(), ends_at: TIME, will_renew: z.boolean().nullable(), renews_as: TEXT, revoked_at: TIME.nullable(), at: TIME }),
  report: z.object({
    user_id: z.guid().optional(),
    username: TEXT.optional(),
    id: z.guid(),
    target_type: z.string(),
    target_id: z.guid(),
    handled_at: TIME.nullable(),
    first_at: TIME,
    people: z.number(),
    reasons: z.record(z.string(), z.number()),
    notes: z.array(z.string()),
    actions: z.array(z.object({ id: z.guid(), action: z.string(), reason: TEXT, at: TIME, automatic: z.boolean(), undone: z.boolean() })),
    gone: z.boolean().optional(),
    text: TEXT.optional(),
    images: IMAGES.optional(),
    at: TIME.optional(),
    hidden_at: TIME.nullable().optional(),
    piece: TEXT.optional(),
    deleted: z.boolean().optional(),
    tryon: z.boolean().optional(),
    items: z.number().optional(),
    suspended: z.boolean().nullable(),
  }),
  tryon_report: z.object({ ...OWNER, id: z.guid(), at: TIME, reason: z.string(), comment: TEXT, piece: TEXT, image: TEXT }),
  removal: z.object({
    id: z.guid(),
    reference: z.string(),
    kind: z.string(),
    location: TEXT,
    work: TEXT,
    language: z.string(),
    created_at: TIME,
    due_at: TIME,
    state: z.string(),
    handled_at: TIME.nullable(),
    answer: TEXT,
    taken_down: z.number().nullable(),
    erased_at: TIME.nullable(),
  }),
} satisfies Record<ObjectKind, z.ZodType>;
export type ObjectOf<Kind extends ObjectKind> = z.infer<(typeof OBJECTS)[Kind]>;

/** null : la fiche vient de disparaître. */
export async function readObject<Kind extends ObjectKind>(fastify: Db, kind: Kind, ref: string): Promise<ObjectOf<Kind> | null> {
  const schema = OBJECTS[kind] as unknown as z.ZodType<ObjectOf<Kind>>;
  return call(fastify, "admin_object", { p_kind: kind, p_ref: ref }, schema.nullable());
}

const COSTS = z.object({
  calls: SUM,
  failures_today: SUM,
  searches: SUM,
  photos: SUM,
  videos: SUM,
  live_seconds: SUM,
  tryon_usd: SUM,
  members: z.array(z.object({ user_id: z.guid(), username: TEXT, calls: SUM, searches: SUM, photos: SUM, videos: SUM, live_seconds: SUM, usd: SUM })),
});
export type Costs = z.infer<typeof COSTS>;
/** `month` : un jour de ce mois, « 2027-01-14 ». */
export const readCosts = (fastify: Db, month: string) => call(fastify, "admin_costs", { p_month: month }, COSTS);

/** Le mois en cours, pour le premier écran ; null : sans la migration 0079. */
export async function monthCosts(fastify: Db, now: number): Promise<Costs | null> {
  try {
    return await readCosts(fastify, parisNow(new Date(now)).day);
  } catch (error) {
    if (error instanceof AdminDbError && error.why === "absent") return null;
    throw error;
  }
}
