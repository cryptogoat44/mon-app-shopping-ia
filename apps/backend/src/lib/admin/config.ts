// Site d'administration : ses réglages, lus en un seul endroit. Une valeur
// absente ou mal recopiée laisse le site fermé, et sa page dit laquelle (son
// nom seulement) : le fondateur ne lit jamais les journaux de Render.
import { env } from "../../env.js";
import { parisDateTime } from "./clock.js";

export const ADMIN_API_PREFIX = "/api/admin/v1";

/** La page d'installation des codes reste ouverte deux heures au plus. */
export const ENROLL_MAX_MS = 2 * 60 * 60_000;

/** Ce qu'il faut pour reconnaître la porte de Cloudflare. */
export interface GateConfig {
  origin: string;
  team: string;
  audience: string;
  email: string;
}

/** Tout ce qu'il faut pour ouvrir une session. */
export interface AdminConfig extends GateConfig {
  accountId: string;
  factorIds: readonly string[];
  passwordMark: string;
  alertEmail: string;
  alertWord: string;
  anonKey: string;
}

export interface EnrollConfig extends GateConfig {
  accountId: string;
  anonKey: string;
}

export type AdminEnv = Pick<
  typeof env,
  | "ADMIN_SITE_ENABLED"
  | "ADMIN_ENROLL_UNTIL"
  | "ADMIN_ORIGIN"
  | "ADMIN_GATE_TEAM"
  | "ADMIN_GATE_AUD"
  | "ADMIN_GATE_EMAIL"
  | "ADMIN_ACCOUNT_ID"
  | "ADMIN_FACTOR_IDS"
  | "ADMIN_PASSWORD_MARK"
  | "ADMIN_ALERT_EMAIL"
  | "ADMIN_ALERT_WORD"
  | "ADMIN_STOP_HASH"
  | "SUPABASE_ANON_KEY"
>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const EMAIL = /^[^\s@<>,;]{1,64}@[a-z0-9.-]{1,180}\.[a-z]{2,24}$/;

const lower = (value: string | undefined) => value?.trim().toLowerCase() ?? "";
const matching = (value: string, pattern: RegExp) => (pattern.test(value) ? value : null);

function origin(value: string | undefined): string | null {
  try {
    const url = new URL(value?.trim() ?? "");
    // Une adresse exacte : « https://nom.exemple », sans chemin ni port ajouté.
    return url.protocol === "https:" && (value!.trim() === url.origin || value!.trim() === `${url.origin}/`) ? url.origin : null;
  } catch {
    return null;
  }
}

/** « equipe », « equipe.cloudflareaccess.com » ou son adresse entière : le nom seul. */
function team(value: string | undefined): string | null {
  const name = lower(value).replace(/^https:\/\//, "").replace(/\/$/, "").replace(/\.cloudflareaccess\.com$/, "");
  return matching(name, /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/);
}

function factorIds(value: string | undefined): string[] | null {
  const ids = lower(value).split(/[\s,;]+/).filter(Boolean);
  return ids.length >= 1 && ids.length <= 4 && ids.every((id) => UUID.test(id)) ? ids : null;
}

/** L'heure de fermeture de la page d'installation, si elle est ouverte en ce moment. */
export function enrollOpenUntil(source: Pick<AdminEnv, "ADMIN_ENROLL_UNTIL"> = env, now = Date.now()): number | null {
  const text = source.ADMIN_ENROLL_UNTIL?.trim();
  if (!text) return null;
  const until = parisDateTime(text);
  return until !== null && now < until && until - now <= ENROLL_MAX_MS ? until : null;
}

/** Le numéro du compte d'administration, même site éteint : il est refusé sur
 * toutes les routes des membres (plugins/auth.ts). */
export function adminAccountId(source: Pick<AdminEnv, "ADMIN_ACCOUNT_ID"> = env): string | null {
  return matching(lower(source.ADMIN_ACCOUNT_ID), UUID);
}

/** L'empreinte de l'adresse de la fiche rouge, ou null (l'arrêt n'existe pas). */
export function stopHash(source: Pick<AdminEnv, "ADMIN_STOP_HASH"> = env): string | null {
  return matching(lower(source.ADMIN_STOP_HASH), /^[0-9a-f]{64}$/);
}

const alertEmailOf = (source: Pick<AdminEnv, "ADMIN_ALERT_EMAIL" | "ADMIN_GATE_EMAIL">) =>
  // Jamais la boîte réservée : qui la tient lirait les alertes qui le trahissent.
  lower(source.ADMIN_ALERT_EMAIL) === lower(source.ADMIN_GATE_EMAIL) ? null : matching(lower(source.ADMIN_ALERT_EMAIL), EMAIL);
const alertWordOf = (source: Pick<AdminEnv, "ADMIN_ALERT_WORD">) => matching(source.ADMIN_ALERT_WORD?.trim() ?? "", /^[\p{L}\p{N} '’-]{3,40}$/u);

/** Où écrire les alertes, même quand le site est fermé (arrêt d'urgence, installation). */
export function alertTarget(source: AdminEnv = env): { alertEmail: string; alertWord: string } | null {
  const alertEmail = alertEmailOf(source);
  const alertWord = alertWordOf(source);
  return alertEmail && alertWord ? { alertEmail, alertWord } : null;
}

export type SiteState =
  /** Éteint : ses adresses n'existent pas. */
  | { kind: "off" }
  /** Allumé, mais la porte ne peut pas être reconnue : rien d'autre ne se vérifie. */
  | { kind: "gate_missing"; missing: string[] }
  /** Porte reconnaissable, mais il manque autre chose. */
  | { kind: "missing"; gate: GateConfig; missing: string[] }
  /** Les deux heures d'installation des codes : le site lui-même est fermé. */
  | { kind: "enroll"; gate: GateConfig; config: EnrollConfig; until: number }
  | { kind: "on"; gate: GateConfig; config: AdminConfig };

export function siteState(source: AdminEnv = env, now = Date.now()): SiteState {
  const until = enrollOpenUntil(source, now);
  if (!source.ADMIN_SITE_ENABLED && until === null) return { kind: "off" };

  const missing: string[] = [];
  const need = <T>(name: string, value: T | null): T | null => {
    if (value === null) missing.push(name);
    return value;
  };
  const gate = {
    origin: need("ADMIN_ORIGIN", origin(source.ADMIN_ORIGIN)),
    team: need("ADMIN_GATE_TEAM", team(source.ADMIN_GATE_TEAM)),
    audience: need("ADMIN_GATE_AUD", matching(lower(source.ADMIN_GATE_AUD), /^[0-9a-f]{64}$/)),
    email: need("ADMIN_GATE_EMAIL", matching(lower(source.ADMIN_GATE_EMAIL), EMAIL)),
  };
  if (missing.length > 0) return { kind: "gate_missing", missing };
  const known = gate as GateConfig;

  const accountId = need("ADMIN_ACCOUNT_ID", adminAccountId(source));
  const anonKey = need("SUPABASE_ANON_KEY", source.SUPABASE_ANON_KEY?.trim() || null);
  if (until !== null) {
    return missing.length > 0 ? { kind: "missing", gate: known, missing } : { kind: "enroll", gate: known, config: { ...known, accountId: accountId!, anonKey: anonKey! }, until };
  }

  const config = {
    ...known,
    accountId,
    anonKey,
    factorIds: need("ADMIN_FACTOR_IDS", factorIds(source.ADMIN_FACTOR_IDS)),
    passwordMark: need("ADMIN_PASSWORD_MARK", matching(lower(source.ADMIN_PASSWORD_MARK), /^[0-9a-f]{32}$/)),
    alertEmail: need("ADMIN_ALERT_EMAIL", alertEmailOf(source)),
    alertWord: need("ADMIN_ALERT_WORD", alertWordOf(source)),
  };
  need("ADMIN_STOP_HASH", stopHash(source));
  return missing.length > 0 ? { kind: "missing", gate: known, missing } : { kind: "on", gate: known, config: config as AdminConfig };
}
