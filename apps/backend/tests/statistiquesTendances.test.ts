import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Statistiques d'usage : les tendances (30 décembre 2026, migration 0066). La
// page du fondateur, le calcul de la nuit, et ce que les FICHIERS SQL doivent
// garantir. Le calcul lui-même (49 membres absents, 50 présents, mois figés) est
// prouvé sur PostgreSQL par supabase/verifications/0066-essai.sql, et la
// soustraction de deux tableaux (0076) par 0076-essai.sql.
const { switches } = vi.hoisted(() => ({ switches: { on: true } }));
vi.mock("../src/env.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/env.js")>();
  return { env: new Proxy(original.env, { get: (target, key) => (key === "USAGE_STATS_ENABLED" ? switches.on : target[key as keyof typeof target]) }) };
});

import { USAGE_TRENDS_CONSENT_VERSIONS } from "@monapp/shared-types";
import { TREND_ACTIONS, TREND_COLUMNS, TREND_TABLES, TRENDS_MIN_MEMBERS, checkedTrends, trendsPage, type TrendRow } from "../scripts/lib/tendances-page.js";
import { TRENDS_ATTEMPTS, resetUsageTrends, startUsageTrends, trendsTick } from "../src/lib/usageStats/night.js";
import { USAGE_RETENTION_MONTHS, resetUsageStats } from "../src/lib/usageStats/record.js";

const read = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");
const SQL = read("supabase/migrations/0066_statistiques_usage.sql");
const statements = (sql: string) => sql.split("\n").filter((line) => !line.trimStart().startsWith("--")).join("\n");
const STATEMENTS = statements(SQL);

const row = (values: Partial<TrendRow> = {}): TrendRow => ({
  ...{ month: "2026-11-01", action: "recherche", dimension: "ensemble", brand: null, category: null, country: null, price_band: null, piece_name: null },
  ...{ members: 60, events: 1240 },
  ...values,
});

beforeEach(() => {
  switches.on = true;
});
afterEach(async () => {
  await resetUsageTrends();
  resetUsageStats();
  vi.useRealTimers();
});

describe("la page des tendances", () => {
  it("49 membres : refusée tout entière ; 50 : montrée ; illisible : refusée", () => {
    expect(TRENDS_MIN_MEMBERS).toBe(50);
    expect(checkedTrends([row({ members: 50, events: 50 })])).toHaveLength(1);
    for (const members of [49, 1, 0, -50]) {
      const rows = [row(), row({ dimension: "marque", brand: "Dior", members })];
      expect(() => checkedTrends(rows)).toThrow(/moins de 50 membres/);
      expect(() => trendsPage(rows, [], "Base")).toThrow(/moins de 50 membres/);
    }
    for (const bad of [{ members: null }, { members: "60" }, { members: Number.NaN }, { month: "2026-11-15" }, { action: "vente" }, { dimension: "membre" }]) {
      expect(() => checkedTrends([{ ...row(), ...bad }]), JSON.stringify(bad)).toThrow(/illisibles/);
    }
  });

  it("chaque mois, chaque action, chaque tableau ; le plus récent et le plus grand d'abord", () => {
    const page = trendsPage(
      [
        row(),
        row({ dimension: "marque", brand: "Zara", members: 50, events: 80 }),
        row({ dimension: "marque", brand: "Dior", members: 60, events: 90 }),
        row({ dimension: "pays", country: "FR" }),
        row({ dimension: "categorie_pays", category: "Sacs", country: "BE" }),
        row({ action: "achat_membre", dimension: "prix", price_band: "50 à 99,99 EUR" }),
      ],
      ["2026-11-01", "2026-12-01"],
      "Base visée"
    );
    expect(page.indexOf("Décembre 2026")).toBeLessThan(page.indexOf("Novembre 2026"));
    expect(page).toContain("Mois calculé : aucun groupe n'atteint 50 membres.");
    expect(page.indexOf(">Dior<")).toBeLessThan(page.indexOf(">Zara<"));
    for (const words of ["Recherches", "Achats signalés par les membres", "Par marque", "Par pays", "Par catégorie et par pays", ">France<", ">Belgique<", "50 à 99,99 EUR", "1\u202f240", "Base visée"]) expect(page, words).toContain(words);
    expect(trendsPage([], [], "Base")).toContain("Aucun mois n'est encore calculé.");
  });

  it("les groupes cachés : une phrase, jamais un nombre ni une ligne « autres »", () => {
    const page = trendsPage([row()], [], "Base");
    expect(page).toContain("Les groupes de moins de 50 membres ne sont pas montrés.");
    expect(page).toContain("arrondis à la cinquantaine en dessous");
    expect(page).not.toMatch(/autres?\b|masqu/i);
  });

  it("aucun script, aucune demande vers Internet, et une pièce ne peut rien injecter", () => {
    const page = trendsPage([row({ dimension: "piece", piece_name: `<img src=x onerror="alert(1)"> & "co"` })], [], "<b>Base</b>");
    expect(page).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; &quot;co&quot;");
    expect(page).toContain("&lt;b&gt;Base&lt;/b&gt;");
    expect(page).toContain(`content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"`);
    expect(page).not.toMatch(/<script|<img|<link|<iframe|https?:|url\(|@import/i);
  });

  it("le script lit seulement les tendances, jamais le détail, n'écrit rien dans la base ; la page n'entre jamais dans le dépôt", () => {
    const script = read("scripts/tendances.ts");
    expect(script.match(/\.from\("[a-z_]+"\)/g)).toEqual(['.from("usage_trends")', '.from("usage_trend_months")']);
    expect(script).not.toMatch(/\.(rpc|insert|update|upsert|delete)\(|usage_events/);
    expect(TREND_COLUMNS).not.toMatch(/user|piece_key/);
    expect(read("../../.gitignore")).toContain("\napps/backend/tendances.html\n");
  });
});

describe("le calcul de la nuit", () => {
  const at = (iso: string) => new Date(iso);
  function base(answers: { data?: unknown; error?: unknown }[] = []) {
    const calls: { fn: string; args: unknown }[] = [];
    const log = { info: vi.fn(), warn: vi.fn() };
    const rpc = async (fn: string, args: unknown) => {
      if (fn === "usage_stats_version") return { data: 2, error: null };
      calls.push({ fn, args });
      return { data: 0, error: null, ...answers.shift() };
    };
    return { target: { log, supabaseAdmin: { rpc } } as unknown as FastifyInstance, calls, log };
  }

  it("à partir de 3 h (Paris), une fois par jour ; un serveur endormi rattrape au réveil", async () => {
    const { target, calls, log } = base([{ data: 1 }]);
    await trendsTick(target, at("2027-01-04T01:59:00Z"));
    expect(calls).toEqual([]);
    await trendsTick(target, at("2027-01-04T02:00:00Z"));
    await trendsTick(target, at("2027-01-04T14:00:00Z"));
    expect(calls).toEqual([{ fn: "usage_trends_compute", args: { p_versions: [...USAGE_TRENDS_CONSENT_VERSIONS], p_months: 3 } }]);
    expect(log.info).toHaveBeenCalledWith({ mois: 1 }, "Statistiques d'usage : tendances calculées");
    await trendsTick(target, at("2027-01-05T14:00:00Z"));
    expect(calls).toHaveLength(2);
  });

  it("en panne : trois essais par jour au plus, le code seulement au journal ; éteint : rien", async () => {
    const { target, calls, log } = base(Array.from({ length: 9 }, () => ({ data: null, error: { code: "57014", message: "secret" } })));
    for (let i = 0; i < 6; i += 1) await trendsTick(target, at(`2027-01-04T1${i}:00:00Z`));
    expect(calls).toHaveLength(TRENDS_ATTEMPTS);
    expect(JSON.stringify(log.warn.mock.calls)).not.toContain("secret");
    switches.on = false;
    await trendsTick(target, at("2027-01-05T14:00:00Z"));
    expect(startUsageTrends(target)).toBe(false);
    expect(calls).toHaveLength(TRENDS_ATTEMPTS);
    switches.on = true;
    expect(startUsageTrends(target, 60_000)).toBe(true);
    expect(startUsageTrends(target, 60_000)).toBe(false);
  });

  it("démarré par server.ts ; l'interrupteur n'est jamais réglable par les outils", async () => {
    expect(read("src/server.ts")).toMatch(/\.listen\([\s\S]*?startUsageTrends\(fastify\);/);
    const { assertEditableVariable } = await import("../scripts/lib/render-guard.js");
    for (const service of ["spotto-api", "site"] as const) for (const value of ["true", "false"]) expect(() => assertEditableVariable(service, "USAGE_STATS_ENABLED", value)).toThrow(/refusée/);
  });
});

describe("0066 : ce que le fichier garantit", () => {
  it("50 membres : dans le calcul, dans la table et dans la vue ; nombres arrondis en dessous", () => {
    expect(STATEMENTS).toContain("c_members constant integer := 50;");
    expect(STATEMENTS).toContain("having count(distinct e.user_id) >= c_members");
    expect(STATEMENTS).toContain("constraint usage_trends_50_membres check (members >= 50)");
    expect(STATEMENTS).toContain("where t.members >= 50");
    expect(STATEMENTS).toContain("g.members / 10 * 10, g.events / 10 * 10");
  });

  it("un mois calculé ne l'est plus jamais : le serveur ne peut ni modifier ni effacer une tendance ou un mois", () => {
    expect(STATEMENTS).toContain("grant select, insert on table usage_trend_months, usage_trends to service_role;");
    expect(STATEMENTS).toContain("not exists (select 1 from usage_trend_months m where m.month = s::date)");
    expect(STATEMENTS).not.toMatch(/(update|delete from) usage_trend/);
    // Aucune période au choix : ni début ni fin dans les paramètres.
    expect(STATEMENTS).toContain("function usage_trends_compute(p_versions text[], p_months integer, p_today date default null)");
  });

  it("le détail : ces colonnes et aucune autre ; les tendances : aucun membre", () => {
    const columns = (table: string) => {
      const body = STATEMENTS.slice(STATEMENTS.indexOf(`create table if not exists ${table} (`)).split("\n").slice(1);
      return body.slice(0, body.findIndex((line) => /^\);/.test(line))).flatMap((line) => /^  ([a-z_]+) (?:uuid|text|date|numeric|integer)/.exec(line)?.[1] ?? []);
    };
    expect(columns("usage_events")).toEqual(["id", "user_id", "kind", "day", "piece_key", "piece_name", "brand", "category", "price", "currency", "country", "source"]);
    expect(columns("usage_trends")).toEqual(["id", "month", "action", "dimension", "brand", "category", "country", "price_band", "piece_key", "piece_name", "members", "events"]);
    expect(STATEMENTS).toContain("user_id uuid not null references profiles (id) on delete cascade");
    expect(STATEMENTS).not.toMatch(/timestamptz|created_at timestamp|inet|user_agent/);
  });

  it("les actions et les regroupements de la page sont ceux de la base", () => {
    const actions = /action text not null check \(action in \(([^)]+)\)\)/.exec(STATEMENTS)![1]!;
    expect(actions.match(/[a-z_]+/g)).toEqual(Object.keys(TREND_ACTIONS));
    const table = STATEMENTS.slice(STATEMENTS.indexOf("constraint usage_trends_dimension"), STATEMENTS.indexOf("create unique index if not exists usage_trends_once"));
    expect([...table.matchAll(/when '([a-z_]+)' then/g)].map((match) => match[1]).sort()).toEqual(["ensemble", ...Object.keys(TREND_TABLES)].sort());
  });

  it("la durée et les textes acceptés viennent du serveur ; seul le serveur lit, écrit et appelle", () => {
    // 3 mois et non plus 12 : avis de l'avocat du 30 décembre 2026, point 15.
    expect(USAGE_RETENTION_MONTHS).toBe(3);
    expect(STATEMENTS).not.toMatch(/statistiques-pieces|interval '12/);
    for (const table of ["usage_events", "usage_trend_months", "usage_trends"]) expect(STATEMENTS).toContain(`alter table ${table} enable row level security;`);
    expect(STATEMENTS).toContain("revoke all on table usage_events, usage_trend_months, usage_trends from public, anon, authenticated, service_role;");
    expect(STATEMENTS).toContain("revoke all on table tendances from public, anon, authenticated, service_role;");
    expect(STATEMENTS).toContain("from public, anon, authenticated', v_function)");
    expect(STATEMENTS).not.toMatch(/create policy|security definer|grant [^;]* to (?:anon|authenticated)/i);
  });

  it("retour en arrière complet, vérification en lecture seule, essai annulé, registre à jour", () => {
    const reverse = SQL.slice(0, SQL.indexOf("-- Ce qu'elle ajoute"));
    const created = [...STATEMENTS.matchAll(/^create (?:or replace )?(table|function|view)(?: if not exists)? ([a-z_]+)/gm)].map((match) => `drop ${match[1]} if exists ${match[2]}`);
    expect(created).toHaveLength(10);
    for (const drop of created) expect(reverse, drop).toMatch(new RegExp(`^--   ${drop}\\b`, "m"));
    const verification = statements(read("supabase/verifications/0066-verification.sql"));
    expect(verification.replace(/'[^']*'/g, "''")).not.toMatch(/\b(insert|update|delete|alter|drop|create|grant|revoke|truncate)\b/i);
    const trial = statements(read("supabase/verifications/0066-essai.sql")).trim();
    expect(trial).toMatch(/^begin;/);
    expect(trial).toMatch(/rollback;$/);
    expect(trial).not.toMatch(/^\s*commit;/m);
    const registry = read("supabase/REGISTRE-MIGRATIONS.md");
    expect(registry.match(/^\| 0066 \|/gm)).toHaveLength(2);
    expect(registry).toContain("`supabase/verifications/0066-verification.sql`");
  });
});

describe("0076 : « pièces qui plaisent », sa case, la majorité, la soustraction", () => {
  const file = read("supabase/migrations/0076_pieces_qui_plaisent.sql");
  const sql = statements(file);

  it("la case à part, et un membre connu comme majeur : relus par la base avant chaque ligne", () => {
    expect(sql).toContain("alter type consent_type add value if not exists 'piece_trends';");
    const consent = sql.slice(sql.indexOf("function usage_consent_day"), sql.indexOf("function usage_trends_compute"));
    expect(consent.match(/type::text = 'piece_trends'/g)).toHaveLength(2);
    expect(consent).toContain("from tryon_profiles a where a.user_id = p_user_id and a.age_status = 'adult'");
    expect(sql).not.toContain("'analytics'");
  });

  it("50 membres, même en soustrayant : le grand moins le petit, et le grand moins ses morceaux ; à la cinquantaine en dessous", () => {
    expect(sql).toContain("c_members constant integer := 50;");
    expect(sql).toContain("having count(distinct p.user_id) >= c_members");
    expect(sql.match(/between 1 and c_members - 1/g)).toHaveLength(3);
    expect(sql).toContain("where c.cell not in (select r.small from revealing r)");
    expect(sql).toContain("where k.cell not in (select w.cell from withdrawn w)");
    expect(sql).toContain("k.members / 50 * 50, k.events / 50 * 50");
    expect(sql).toContain("check (members % 50 = 0 and events % 50 = 0 and events >= members)");
  });

  it("aucune donnée supprimée ; retour, vérification en lecture seule, essai annulé, registre à jour", () => {
    expect(sql).not.toMatch(/\b(delete from|truncate|drop table|drop column)\b/i);
    expect(file.slice(0, file.indexOf("-- ---- 1."))).toContain("-- Retour en arrière");
    expect(statements(read("supabase/verifications/0076-verification.sql")).replace(/'[^']*'/g, "''")).not.toMatch(/\b(insert|update|delete|alter|drop|create|grant|revoke|truncate)\b/i);
    const trial = statements(read("supabase/verifications/0076-essai.sql")).trim();
    expect(trial).toMatch(/^begin;/);
    expect(trial).toMatch(/rollback;$/);
    expect(read("supabase/REGISTRE-MIGRATIONS.md").match(/^\| 0076 \|/gm)).toHaveLength(2);
  });
});
