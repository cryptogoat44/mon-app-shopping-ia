import { createHash, createSign, generateKeyPairSync, randomUUID, type KeyObject } from "node:crypto";
import { vi } from "vitest";

// Tout ce que le site d'administration appelle, imité au niveau du RÉSEAU : le
// vrai code de la bibliothèque de Supabase tourne donc entièrement (connexion,
// codes, clé envoyée à chaque appel). Quatre faux : les clés de la porte
// Cloudflare, l'authentification de Supabase, la base (fonctions et tables de la
// migration 0070, telles que supabase/verifications/0070-essai.sql les prouve
// sur une vraie base) et les alertes (Resend, Expo).

export const SUPABASE = "http://127.0.0.1:9";
export const TEAM = "equipe-essai";
export const ORIGIN = "https://page-essai.exemple";
export const AUDIENCE = "ab".repeat(32);
export const ADMIN_ID = "ad000000-0000-4000-8000-000000000001";
export const ADMIN_EMAIL = "porte@boite-essai.example";
export const FACTOR_ID = "fa000000-0000-4000-8000-000000000001";
export const PASSWORD = "sept chevaux de bois verts";
export const PASSWORD_MARK = createHash("sha256").update(PASSWORD).digest("hex").slice(0, 32);
export const MEMBER_ID = "a0000000-0000-4000-8000-000000000001";
export const SERVICE_KEY = "faux-cle-service";
export const ANON_KEY = "faux-cle-anon";
/** Marque tous les jetons de Supabase : aucune réponse du site ne doit la contenir. */
export const TOKEN_MARK = "c2VjcmV0c3VwYWJhc2U";

/** Les réglages d'un site complet et allumé. */
export const ADMIN_SETTINGS = {
  ADMIN_SITE_ENABLED: true,
  ADMIN_ENROLL_UNTIL: undefined as string | undefined,
  ADMIN_ORIGIN: ORIGIN,
  ADMIN_GATE_TEAM: TEAM,
  ADMIN_GATE_AUD: AUDIENCE,
  ADMIN_GATE_EMAIL: ADMIN_EMAIL,
  ADMIN_ACCOUNT_ID: ADMIN_ID as string | undefined,
  ADMIN_FACTOR_IDS: FACTOR_ID,
  ADMIN_PASSWORD_MARK: PASSWORD_MARK,
  ADMIN_ALERT_EMAIL: "tous-les-jours@boite-essai.example",
  ADMIN_ALERT_WORD: "mirabelle",
  ADMIN_ALERT_PUSH_ENABLED: false,
  ADMIN_ALERT_MEMBER_ID: MEMBER_ID,
  ADMIN_STOP_HASH: createHash("sha256").update("ABCDEFGHJKLMNPQRSTUVWXYZ2").digest("hex") as string | undefined,
  RESEND_API_KEY: "faux-cle-resend" as string | undefined,
  SUPABASE_URL: SUPABASE,
  SUPABASE_ANON_KEY: ANON_KEY as string | undefined,
  SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY,
};
export type AdminSettings = typeof ADMIN_SETTINGS;

const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
const otherKeys = generateKeyPairSync("rsa", { modulusLength: 2048 });
const base64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

export interface PassOptions {
  email?: string;
  audience?: string | string[];
  issuer?: string;
  issuedAt?: number;
  expiresAt?: number;
  notBefore?: number;
  type?: string;
  country?: string;
  kid?: string;
  algorithm?: string;
  signWith?: "good" | "other" | "none";
  id?: string;
}

/** Un laissez-passer de Cloudflare Access, signé comme les vrais. */
export function makePass(options: PassOptions = {}): string {
  const now = Math.floor(Date.now() / 1000);
  const head = base64({ alg: options.algorithm ?? "RS256", kid: options.kid ?? "cle-1", typ: "JWT" });
  const issuedAt = options.issuedAt ?? now;
  const body = base64({
    aud: options.audience ?? [AUDIENCE],
    email: options.email ?? ADMIN_EMAIL,
    exp: options.expiresAt ?? issuedAt + 3_600,
    iat: issuedAt,
    nbf: options.notBefore ?? issuedAt,
    iss: options.issuer ?? `https://${TEAM}.cloudflareaccess.com`,
    type: options.type ?? "app",
    identity_nonce: options.id ?? "nonce",
    sub: randomUUID(),
    country: options.country ?? "FR",
  });
  if (options.signWith === "none") return `${head}.${body}.`;
  const key: KeyObject = options.signWith === "other" ? otherKeys.privateKey : keys.privateKey;
  return `${head}.${body}.${createSign("RSA-SHA256").update(`${head}.${body}`).sign(key).toString("base64url")}`;
}

export type Row = Record<string, unknown>;
interface Session {
  userId: string;
  aal: "aal1" | "aal2";
  open: boolean;
}
interface Factor {
  id: string;
  factor_type: "totp";
  status: "verified" | "unverified";
  friendly_name: string;
  created_at: string;
  updated_at: string;
}

const HOUR = 3_600_000;
const iso = (at: number) => new Date(at).toISOString();

/** Remplace la base imitée par une vraie (essais locaux) : rend la réponse de
 * PostgREST pour une fonction, ou toutes les lignes d'une table. */
export interface RealDatabase {
  rpc: (fn: string, args: Row) => { data: unknown; error: { code: string; message: string } | null };
  table: (name: string) => Row[];
  update: (name: string, values: Row, where: Row) => Row[];
}

export class FakeAdminBackend {
  // ---- Ce que les tests règlent ----
  /** Le code affiché en ce moment par l'application de codes. */
  code = "111111";
  password = PASSWORD;
  email = ADMIN_EMAIL;
  factors: Factor[] = [this.factor(FACTOR_ID, "verified")];
  registered = true;
  databaseDown = false;
  migrationMissing = false;
  /** Une fonction de la base qui échoue, elle seule. */
  broken: string | null = null;
  authDown = false;
  authTooMany = false;
  gateDown = false;
  resend: "ok" | "refused" | "down" = "ok";
  push: "ok" | "down" = "ok";
  reports: { count: number; oldest: string | null } = { count: 0, oldest: null };
  calls = { month: 60, day: 4, week: 28, weekDays: 7, renewal: "2027-02-03" };
  pushTokens: Row[] = [{ user_id: MEMBER_ID, token: "ExponentPushToken[essai]", updated_at: "2027-01-01T00:00:00Z" }];
  /** Demandes de retrait d'une image (migration 0073) : l'état et la fin du délai. */
  removals: Row[] = [];
  /** Messages à l'équipe (migration 0078) ; `null` : elle manque. */
  support: { threads: Row[]; messages: Row[]; mutes: Row[]; decisions: Row[] } | null = { threads: [], messages: [], mutes: [], decisions: [] };
  real: RealDatabase | null = null;
  /** Vrai : toutes les tables et toutes les fonctions viennent de la vraie base, pas seulement celles du site. */
  realEverywhere = false;
  /** « Données » (migration 0079), sans vraie base : ce que rend chaque fonction. Absente de cette liste : la migration manque. */
  data: Record<string, (args: Row) => unknown> = {};
  /** D'autres tables, telles que PostgREST les rendrait. */
  extra: Record<string, Row[]> = {};
  /** Le stockage : « dossier/chemin » vers le fichier. */
  files: Record<string, Uint8Array> = {};

  // ---- Ce que les tests lisent ----
  emails: { subject: string; text: string; to: string[] }[] = [];
  pushes: string[] = [];
  gateReads = 0;
  logouts: { scope: string | null; token: string }[] = [];
  /** La clé reçue à chaque appel de la base : toujours celle du serveur. */
  databaseKeys = new Set<string>();
  autoHide: Row[] = [];

  state = { site_open: true, stopped_at: null as string | null, attempts: 0, locked_until: null as string | null, absence_since: null as string | null, absence_until: null as string | null, last_number: 0, first_number: 1, morning_on: null as string | null, evening_on: null as string | null };
  sessions: Row[] = [];
  journal: Row[] = [];
  hits: { action: string; at: number }[] = [];
  usedCodes = new Map<string, number>();
  private auth = new Map<string, Session>();
  private challenges = new Map<string, string>();
  private counter = 0;

  factor(id: string, status: Factor["status"]): Factor {
    const at = "2027-01-01T00:00:00Z";
    return { id, factor_type: "totp", status, friendly_name: `Codes ${id.slice(-4)}`, created_at: at, updated_at: at };
  }

  install(): void {
    vi.stubGlobal("fetch", (input: unknown, init: RequestInit = {}) => this.answer(new URL(String(input instanceof Request ? input.url : input)), init));
  }

  /** Un jeton de Supabase, comme si quelqu'un s'était connecté hors du site. */
  token(userId: string, aal: Session["aal"]): string {
    this.counter += 1;
    const claims = { sub: userId, aal, exp: Math.floor(Date.now() / 1000) + 3_600, session_id: randomUUID(), n: this.counter, email: userId === ADMIN_ID ? this.email : null };
    const token = `${base64({ alg: "HS256", typ: "JWT" })}.${base64(claims)}.${TOKEN_MARK}${this.counter}`;
    this.auth.set(token, { userId, aal, open: true });
    return token;
  }

  private user(userId: string) {
    return userId === ADMIN_ID
      ? { id: ADMIN_ID, aud: "authenticated", email: this.email, factors: this.factors, app_metadata: {}, user_metadata: {}, created_at: "2027-01-01T00:00:00Z" }
      : { id: userId, aud: "authenticated", email: "membre@boite-essai.example", factors: [], app_metadata: {}, user_metadata: {}, created_at: "2027-01-01T00:00:00Z" };
  }

  private session(userId: string, aal: Session["aal"]) {
    return { access_token: this.token(userId, aal), refresh_token: `${TOKEN_MARK}-renouvellement-${this.counter}`, token_type: "bearer", expires_in: 3_600, expires_at: Math.floor(Date.now() / 1000) + 3_600, user: this.user(userId) };
  }

  private async answer(url: URL, init: RequestInit): Promise<Response> {
    const headers = new Headers(init.headers);
    const json = (status: number, body: unknown) => new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json", "x-supabase-api-version": "2024-01-01" } });
    const body = typeof init.body === "string" && init.body ? (JSON.parse(init.body) as Row) : {};
    if (url.hostname === `${TEAM}.cloudflareaccess.com`) {
      this.gateReads += 1;
      if (this.gateDown) throw new TypeError("fetch failed");
      return json(200, { keys: [{ kid: "cle-1", alg: "RS256", use: "sig", ...keys.publicKey.export({ format: "jwk" }) }], public_cert: {}, public_certs: [] });
    }
    if (url.hostname === "api.resend.com") {
      if (this.resend === "down") throw new TypeError("fetch failed");
      if (this.resend === "refused") return json(403, { message: "refusé" });
      this.emails.push(body as never);
      return json(200, { id: randomUUID() });
    }
    if (url.hostname === "exp.host") {
      if (this.push === "down") throw new TypeError("fetch failed");
      const messages = (Array.isArray(body) ? body : [body]) as Row[];
      if (url.pathname.endsWith("/getReceipts")) return json(200, { data: {} });
      this.pushes.push(...messages.map((message) => String(message.body)));
      return json(200, { data: messages.map(() => ({ status: "ok", id: randomUUID() })) });
    }
    if (url.origin !== SUPABASE) throw new Error(`Adresse imprévue : ${url.hostname}`);
    if (url.pathname.startsWith("/storage/v1/object/")) {
      const file = this.files[decodeURIComponent(url.pathname.slice("/storage/v1/object/".length))];
      return file ? new Response(new Uint8Array(file), { status: 200, headers: { "content-type": "image/png" } }) : json(400, { statusCode: "404", error: "not_found", message: "Object not found" });
    }
    if (url.pathname.startsWith("/auth/v1/")) return this.answerAuth(url, init.method ?? "GET", headers, body, json);
    return this.answerDatabase(url, init.method ?? "GET", headers, body, json);
  }

  private answerAuth(url: URL, method: string, headers: Headers, body: Row, json: (status: number, body: unknown) => Response): Response {
    if (this.authDown) throw new TypeError("fetch failed");
    if (this.authTooMany && method === "POST") return json(429, { code: "over_request_rate_limit", message: "trop d'essais" });
    const refused = (status: number, code: string) => json(status, { code, message: "refusé" });
    const path = url.pathname.slice("/auth/v1/".length);
    if (path === "token") return body.email === this.email && body.password === this.password ? json(200, this.session(ADMIN_ID, "aal1")) : refused(400, "invalid_credentials");
    const token = headers.get("authorization")?.replace("Bearer ", "") ?? "";
    const session = this.auth.get(token);
    if (!session?.open) return refused(403, "session_not_found");
    if (path === "logout") {
      const scope = url.searchParams.get("scope");
      this.logouts.push({ scope, token });
      for (const [other, value] of this.auth) if (value.userId === session.userId && (scope === "global" || (scope === "others") !== (other === token))) value.open = false;
      return json(204, null);
    }
    if (path === "user" && method === "GET") return json(200, this.user(session.userId));
    if (path === "user" && method === "PUT") {
      this.password = String(body.password);
      return json(200, this.user(session.userId));
    }
    if (path === "factors" && method === "POST") {
      const id = randomUUID();
      this.factors = [...this.factors, { ...this.factor(id, "unverified"), friendly_name: String(body.friendly_name) }];
      return json(200, { id, type: "totp", friendly_name: body.friendly_name, totp: { qr_code: "<svg xmlns='http://www.w3.org/2000/svg'/>", secret: "JBSWY3DPEHPK3PXP", uri: "otpauth://totp/Administration?secret=JBSWY3DPEHPK3PXP&issuer=Administration" } });
    }
    const [, factorId, step] = path.split("/");
    const factor = this.factors.find((candidate) => candidate.id === factorId);
    if (!factor) return refused(404, "mfa_factor_not_found");
    if (method === "DELETE") {
      this.factors = this.factors.filter((candidate) => candidate !== factor);
      return json(200, { id: factorId });
    }
    if (step === "challenge") {
      const id = randomUUID();
      this.challenges.set(id, factorId!);
      return json(200, { id, type: "totp", expires_at: Math.floor(Date.now() / 1000) + 300 });
    }
    if (this.challenges.get(String(body.challenge_id)) !== factorId || body.code !== this.code) return refused(422, "mfa_verification_failed");
    factor.status = "verified";
    return json(200, this.session(session.userId, "aal2"));
  }

  private answerDatabase(url: URL, method: string, headers: Headers, body: Row, json: (status: number, body: unknown) => Response): Response {
    this.databaseKeys.add(headers.get("authorization") ?? "");
    if (this.databaseDown) throw new TypeError("fetch failed");
    const path = url.pathname.slice("/rest/v1/".length);
    if (path.startsWith("rpc/")) {
      const fn = path.slice(4);
      if (fn === this.broken) return json(500, { code: "XX000", message: "panne" });
      if (fn.startsWith("admin_") && this.migrationMissing) return json(404, { code: "PGRST202", message: "absente" });
      if (fn.startsWith("support_") && !this.support) return json(404, { code: "PGRST202", message: "absente" });
      const { data, error } = this.real && (this.realEverywhere || /^(admin|support)_/.test(fn)) ? this.real.rpc(fn, body) : this.rpc(fn, body);
      return error ? json(400, error) : json(200, data);
    }
    if (path.startsWith("admin_") && this.migrationMissing) return json(404, { code: "PGRST205", message: "absente" });
    if (path.startsWith("support_") && !this.support) return json(404, { code: "PGRST205", message: "absente" });
    if (path === "support_mutes" && method !== "GET" && this.support) this.support.mutes = method === "DELETE" ? [] : [body];
    if (path === "removal_requests" && method === "PATCH") {
      const where = Object.fromEntries([...url.searchParams].filter(([, condition]) => condition.startsWith("eq.")).map(([column, condition]) => [column, condition.slice(3)]));
      if (this.real && this.realEverywhere) return json(200, this.real.update(path, body, where));
      return json(200, this.removals.filter((row) => Object.entries(where).every(([column, value]) => String(row[column]) === value)).map((row) => Object.assign(row, body)));
    }
    if (method !== "GET") return json(201, null);
    return json(200, this.read(path, url.searchParams));
  }

  /** Le peu de PostgREST que ces routes emploient : eq, in, is, lt, gt, gte, order, limit. */
  private read(table: string, query: URLSearchParams): Row[] {
    const tables: Record<string, Row[]> = { admin_state: [this.state], admin_sessions: this.sessions, admin_journal: this.journal, push_tokens: this.pushTokens,
      admin_journal_targets: this.journal.filter((line) => line.target).map((line) => ({ n: line.n, user_id: line.target })),
      removal_requests: this.removals,
      profiles: [{ id: MEMBER_ID, username: "membre_essai", display_name: "Membre", avatar_url: null, created_at: "2026-12-01T09:00:00+00:00", locale: "fr" }],
      support_threads: this.support?.threads ?? [],
      support_messages: this.support?.messages ?? [],
      support_mutes: this.support?.mutes ?? [],
      moderation_actions: this.support?.decisions ?? [],
      ...this.extra,
    };
    let rows = [...(this.real && (this.realEverywhere || /^(admin|support)_/.test(table)) ? this.real.table(table) : (tables[table] ?? []))];
    const comparable = (value: unknown) => (typeof value === "string" && !Number.isNaN(Date.parse(value)) && value.includes("T") ? Date.parse(value) : typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value) as number;
    for (const [column, condition] of query) {
      if (["select", "order", "limit", "or"].includes(column)) continue;
      const dot = condition.indexOf(".");
      const [operator, wanted] = [condition.slice(0, dot), condition.slice(dot + 1)];
      rows = rows.filter((row) => {
        const value = row[column];
        if (operator === "is") return wanted === "null" ? value === null || value === undefined : String(value) === wanted;
        if (operator === "eq") return String(value) === wanted;
        if (operator === "in") return wanted.slice(1, -1).split(",").includes(String(value));
        if (operator === "lt") return comparable(value) < comparable(wanted);
        if (operator === "gt") return comparable(value) > comparable(wanted);
        if (operator === "gte") return comparable(value) >= comparable(wanted);
        return true;
      });
    }
    const order = query.get("order")?.split(".");
    if (order) rows.sort((a, b) => (comparable(a[order[0]!]) - comparable(b[order[0]!])) * (order[1] === "desc" ? -1 : 1));
    const columns = query.get("select")?.split(",").map((column) => column.trim());
    if (query.get("limit")) rows = rows.slice(0, Number(query.get("limit")));
    return columns ? rows.map((row) => Object.fromEntries(columns.map((column) => [column, row[column] ?? null]))) : rows;
  }

  // ---- Les fonctions de la migration 0078 ----

  /** Un membre vient d'écrire. Rend le numéro de la conversation. */
  memberWrote(topic: string, text: string, at = Date.now(), details: Row = {}): number {
    const number = this.support!.threads.length + 1;
    const id = randomUUID();
    this.support!.threads.push({ id, number, user_id: MEMBER_ID, topic, language: "fr", state: "waiting", waiting_since: iso(at), last_at: iso(at), closed_at: null, due_at: topic === "data" ? iso(at + 31 * 24 * HOUR) : null, app_version: null, device: null, screen: null, error_code: null, error_at: null, ...details });
    this.support!.messages.push({ id: randomUUID(), thread_id: id, from_team: false, body: text, at: iso(at), read_at: null, notified_at: null });
    return number;
  }

  private settle(thread: Row): void {
    const mine = this.support!.messages.filter((message) => message.thread_id === thread.id);
    const time = (message: Row) => Date.parse(String(message.at));
    const answered = Math.max(-Infinity, ...mine.filter((message) => message.from_team).map(time), thread.closed_at ? Date.parse(String(thread.closed_at)) : -Infinity);
    const waiting = mine.filter((message) => !message.from_team && time(message) > answered).map(time);
    Object.assign(thread, { state: waiting.length > 0 ? "waiting" : "answered", waiting_since: waiting.length > 0 ? iso(Math.min(...waiting)) : null, last_at: iso(Math.max(...mine.map(time))) });
  }

  private supportRpc(fn: string, p: Row, now: number): unknown {
    const { threads, messages } = this.support!;
    const thread = threads.find((row) => row.id === p.p_thread);
    if (fn === "support_list") {
      return threads
        .filter((row) => (p.p_state === null || row.state === p.p_state) && (p.p_user === null || row.user_id === p.p_user))
        .map((row) => {
          const last = messages.filter((message) => message.thread_id === row.id).at(-1)!;
          return { ...row, username: "membre_essai", last_at: last.at, excerpt: String(last.body).slice(0, 200), last_from_team: last.from_team, unread: false };
        })
        .slice(0, Number(p.p_limit));
    }
    if (fn === "support_reply") {
      if (!thread) return [{ outcome: "not_found", message_id: null, leaves_at: null }];
      if (messages.some((row) => row.thread_id === thread.id && row.from_team && Date.parse(String(row.at)) > now)) return [{ outcome: "pending", message_id: null, leaves_at: null }];
      const reply = { id: randomUUID(), thread_id: thread.id, from_team: true, body: p.p_body, at: iso(now + Number(p.p_delay) * 1_000), read_at: null, notified_at: null };
      messages.push(reply);
      this.settle(thread);
      return [{ outcome: "ok", message_id: reply.id, leaves_at: reply.at }];
    }
    if (fn === "support_cancel") {
      const index = messages.findIndex((row) => row.id === p.p_message && row.from_team && Date.parse(String(row.at)) > now);
      if (index < 0) return null;
      const [gone] = messages.splice(index, 1);
      this.settle(threads.find((row) => row.id === gone!.thread_id)!);
      return gone!.thread_id;
    }
    if (fn === "support_close") {
      if (!thread) return false;
      Object.assign(thread, { state: "closed", waiting_since: null, closed_at: p.p_closed ? iso(now) : null });
      if (!p.p_closed) this.settle(thread);
      return true;
    }
    return undefined;
  }

  // ---- Les fonctions de la migration 0070 ----

  private note(line: Row): number {
    this.state.last_number += 1;
    this.journal.push({ session_id: null, account_id: null, reason: null, old_value: null, new_value: null, code_asked: false, device: null, country: null, about: null, ...line, n: this.state.last_number, at: iso(Date.now()) });
    return this.state.last_number;
  }

  private close(reason: string, note = false): number {
    const session = this.sessions.find((candidate) => candidate.closed_at === null);
    if (session) Object.assign(session, { closed_at: iso(Date.now()), closed_reason: reason });
    if (session || note) this.note({ kind: "c", action: "session_fermee", outcome: "done", session_id: session?.id ?? null, account_id: session?.account_id ?? null, reason, device: session?.device ?? null, country: session?.country ?? null });
    return session ? 1 : 0;
  }

  private lock(action: string | null, session: unknown = null): void {
    Object.assign(this.state, { attempts: 0, locked_until: iso(Date.now() + HOUR / 2) });
    this.close("cinq_codes");
    this.note({ kind: "c", action: "cinq_codes_refuses", outcome: "refused", session_id: session, reason: action });
  }

  private rpc(fn: string, p: Row): { data: unknown; error: { code: string; message: string } | null } {
    const now = Date.now();
    const state = this.state;
    const ok = (data: unknown) => ({ data, error: null });
    const locked = state.locked_until !== null && Date.parse(state.locked_until) > now;
    const support = fn.startsWith("support_") ? this.supportRpc(fn, p, now) : undefined;
    if (support !== undefined) return ok(support);
    switch (fn) {
      case "admin_enter": {
        this.hits = this.hits.filter((hit) => hit.at > now - 24 * HOUR);
        const mine = this.hits.filter((hit) => hit.action === p.p_action);
        let verdict = "ok";
        let session: Row | undefined;
        if (mine.filter((hit) => hit.at > now - HOUR).length >= Number(p.p_hour) || mine.length >= Number(p.p_day)) verdict = "limited";
        else {
          this.hits.push({ action: String(p.p_action), at: now });
          if (!state.site_open) verdict = "stopped";
          else if (locked) verdict = "locked";
          else if (p.p_token_hash !== null) {
            session = this.sessions.find((candidate) => candidate.token_hash === p.p_token_hash);
            if (!session) verdict = "session_none";
            else if (session.closed_at) verdict = "session_closed";
            else {
              const reason =
                now >= Date.parse(String(session.expires_at)) ? "une_heure" : now >= Number(session.seen) + HOUR / 4 ? "inactivite" : session.gate_hash !== p.p_gate_hash ? "autre_laissez_passer" : null;
              if (reason) {
                this.close(reason);
                verdict = "session_closed";
              } else session.seen = now;
            }
          }
        }
        const live = verdict === "ok" ? session : undefined;
        return ok([
          {
            verdict,
            session_id: live?.id ?? null,
            opened_at: live?.opened_at ?? null,
            expires_at: live?.expires_at ?? null,
            code_fresh: live ? Number(live.code_seen ?? 0) > now - HOUR / 6 : false,
            read_only: live?.read_only ?? null,
            locked_until: state.locked_until,
            stopped_at: state.stopped_at,
            absence_since: state.absence_since,
            absence_until: state.absence_until,
          },
        ]);
      }
      case "admin_note":
        return ok(
          this.note({ kind: p.p_kind, action: p.p_action, outcome: p.p_outcome, session_id: p.p_session, account_id: p.p_account, reason: p.p_reason, old_value: p.p_old, new_value: p.p_new, code_asked: p.p_code, device: p.p_device, country: p.p_country, about: p.p_about, target: p.p_target ?? null })
        );
      case "admin_attempt": {
        if (!state.site_open && !p.p_even_stopped) return ok("stopped");
        if (locked) return ok("locked");
        if (state.attempts >= 5) {
          this.lock(null);
          return ok("locked");
        }
        state.attempts += 1;
        if (p.p_code_hash !== null) {
          const code = String(p.p_code_hash);
          if ((this.usedCodes.get(code) ?? 0) > now - HOUR / 6) return ok("used");
          this.usedCodes.set(code, now);
        }
        return ok("ok");
      }
      case "admin_attempt_failed": {
        this.note({ kind: "c", action: "code_refuse", outcome: "refused", session_id: p.p_session, reason: p.p_action, new_value: `${Math.max(state.attempts, 1)}_sur_5`, code_asked: true, device: p.p_device, country: p.p_country });
        if (state.attempts < 5) return ok([{ left_count: 5 - state.attempts, locked: false }]);
        this.lock(String(p.p_action), p.p_session);
        return ok([{ left_count: 0, locked: true }]);
      }
      case "admin_attempt_undo":
        state.attempts = Math.max(state.attempts - 1, 0);
        this.usedCodes.delete(String(p.p_code_hash));
        return ok(null);
      case "admin_code_right": {
        state.attempts = 0;
        const session = this.sessions.find((candidate) => candidate.id === p.p_session && candidate.closed_at === null);
        if (p.p_fresh && session) session.code_seen = now;
        return ok(null);
      }
      case "admin_open_session": {
        if (!state.site_open || locked) return ok([]);
        const replaced = this.close("nouvelle_session") > 0;
        const id = this.sessions.length + 1;
        this.sessions.push({ id, token_hash: p.p_token_hash, gate_hash: p.p_gate_hash, account_id: p.p_account, opened_at: iso(now), expires_at: iso(now + HOUR), seen: now, closed_at: null, device: p.p_device, country: p.p_country, read_only: p.p_read_only });
        state.attempts = 0;
        this.note({ kind: "c", action: "session_ouverte", outcome: "done", session_id: id, account_id: p.p_account, new_value: p.p_read_only ? "lecture_seule" : null, code_asked: true, device: p.p_device, country: p.p_country });
        return ok([{ session_id: id, opened_at: iso(now), expires_at: iso(now + HOUR), replaced }]);
      }
      case "admin_close_sessions":
        return ok(this.close(String(p.p_reason), Boolean(p.p_note)));
      case "admin_stop":
        Object.assign(state, { site_open: false, stopped_at: state.stopped_at ?? iso(now), absence_since: state.absence_since ?? iso(now), absence_until: null });
        this.close("arret_urgence");
        this.note({ kind: "c", action: "arret_urgence", outcome: "done" });
        return ok(null);
      case "admin_set_absence":
        Object.assign(state, { absence_since: p.p_until ? iso(now) : null, absence_until: p.p_until });
        return ok(null);
      case "admin_account_check":
        return ok(this.registered && p.p_user === ADMIN_ID ? [{ registered: true, password_mark: createHash("sha256").update(this.password).digest("hex").slice(0, 32) }] : []);
      case "admin_numbers":
        return ok([{ reports: this.reports.count, oldest_report: this.reports.oldest, month_calls: this.calls.month, day_calls: this.calls.day, week_calls: this.calls.week, week_days: this.calls.weekDays, next_renewal: this.calls.renewal }]);
      case "admin_journal_check":
        return ok([{ complete: this.journal.length === state.last_number - state.first_number + 1, first_n: state.first_number, last_n: state.last_number }]);
      case "admin_purge":
        return ok(0);
      case "admin_claim_daily": {
        const column = p.p_which === "matin" ? "morning_on" : "evening_on";
        if (state[column] === p.p_day) return ok(false);
        state[column] = String(p.p_day);
        return ok(true);
      }
      case "moderation_auto_hide":
        this.autoHide.push(p);
        return ok([{ outcome: "below_threshold", action_id: null }]);
      default:
        if (this.data[fn]) return ok(this.data[fn](p));
        return { data: null, error: { code: "PGRST202", message: `Fonction absente : ${fn}` } };
    }
  }
}
