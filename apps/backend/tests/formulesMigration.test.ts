import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FORMULA_RETENTION_MONTHS, FORMULAS } from "../src/lib/formulas/formula.js";

// Les trois formules (migration 0063) : ce que le FICHIER de la migration doit
// garantir, vérifié sans base. Son comportement (mois glissant, abonnement,
// bonus, trois modes d'essayage, direct à la seconde) est essayé par
// supabase/verifications/0063-essai.sql sur une base Postgres locale et
// jetable, jamais Supabase. Le comportement du serveur, avec et sans elle :
// formulesRecherches.test.ts et les essais voisins de l'essayage et des achats.

const SUPABASE = join(__dirname, "../supabase");
const SQL = readFileSync(join(SUPABASE, "migrations/0063_formules.sql"), "utf8");
const SQL_0053 = readFileSync(join(SUPABASE, "migrations/0053_quotas_membres.sql"), "utf8");
const VERIFICATION = readFileSync(join(SUPABASE, "verifications/0063-verification.sql"), "utf8");
const TRIAL = readFileSync(join(SUPABASE, "verifications/0063-essai.sql"), "utf8");
const REGISTRY = readFileSync(join(SUPABASE, "REGISTRE-MIGRATIONS.md"), "utf8");

/** Le fichier sans ses commentaires ni ses lignes vides. */
function statements(sql: string): string {
  return sql
    .split("\n")
    .filter((line) => line.trim() !== "" && !line.trimStart().startsWith("--"))
    .join("\n");
}
/** Les commentaires remis en une seule phrase (sans retours à la ligne). */
function prose(sql: string): string {
  return sql.replace(/\n--\s*/g, " ").replace(/\s+/g, " ");
}
/** Le corps d'une fonction plpgsql, entre ses deux « $$ ». */
function body(sql: string, name: string): string {
  const start = sql.indexOf(`function ${name}(`);
  expect(start, name).toBeGreaterThanOrEqual(0);
  const open = sql.indexOf("as $$", start) + "as $$".length;
  return sql.slice(open, sql.indexOf("$$;", open));
}
/** Une instruction remise sur une ligne, espaces réduits. */
const flat = (text: string) => text.replace(/\s+/g, " ").trim();

const STATEMENTS = statements(SQL);
/** Ce que la migration exécute en passant : le fichier sans le corps de ses fonctions. */
const TOP_LEVEL = STATEMENTS.replace(/create or replace function[\s\S]*?as \$\$[\s\S]*?\$\$;/g, "");
const HEADER = SQL.slice(0, SQL.indexOf("\ndo $$"));
const ROLLBACK = SQL.slice(SQL.indexOf("-- Retour en arrière"), SQL.indexOf("-- Ce qu'elle ajoute :"));
const V3 = body(SQL, "serpapi_quota_v3");
const V2 = body(SQL_0053, "serpapi_quota_v2");

const TABLES = ["formula_settings", "apple_transactions", "apple_notifications", "purchase_bonuses", "reward_refs", "member_usage"];
const PERSONAL_TABLES = ["purchase_bonuses", "reward_refs", "member_usage"];
const FUNCTIONS = [
  "apple_transactions_release",
  "apple_periods",
  "member_formula",
  "serpapi_quota_v3",
  "tryon_remaining_v2",
  "tryon_spend",
  "tryon_note_usage",
  "tryon_unreported_seconds",
  "tryon_close_stale",
  "tryon_reserve_v2",
  "tryon_finish",
  "tryon_live_beat",
  "grant_purchase_bonus",
  "subscription_apply",
  "formulas_purge",
  "member_formulas_version",
];

describe("en-tête de 0063", () => {
  it("dit ce qu'elle fait, qu'elle est facultative, rejouable, où l'appliquer, ce qu'elle demande", () => {
    expect(HEADER).toMatch(/^-- 0063 \(lot « formules », décisions du fondateur du 30 décembre 2026\)/);
    for (const words of [
      "Retour en arrière",
      "Ce qu'elle ajoute :",
      "Facultative pour le serveur : sans elle, tout fonctionne comme avant",
      "À appliquer APRÈS 0042 et 0053",
      "D'abord sur spotto-dev-2, puis sur spotto-prod",
      "Rejouable sans effet",
      "ne supprime ni ne modifie aucune donnée existante",
      "Aucune règle d'accès public",
    ]) {
      expect(prose(HEADER), words).toContain(words);
    }
  });

  it("le retour en arrière est en tête, retire tout ce qu'elle crée et rien d'autre, et demande de redémarrer le serveur", () => {
    const dropped = (kind: "function" | "table") => [...ROLLBACK.matchAll(new RegExp(`^--   drop ${kind} if exists ([a-z0-9_]+)`, "gm"))].map((match) => match[1]!);
    expect(dropped("function").sort()).toEqual([...FUNCTIONS].sort());
    expect(dropped("table").sort()).toEqual([...TABLES].sort());
    // La sonde part en premier : le serveur ne croit jamais 0063 présente à moitié retirée.
    expect(dropped("function")[0]).toBe("member_formulas_version");
    expect(prose(ROLLBACK)).toContain("puis redémarrer le serveur chez Render");
    // Le déclencheur part avant sa fonction (qui sinon ne se retire pas).
    const trigger = ROLLBACK.indexOf("--   drop trigger if exists apple_transactions_release on profiles;");
    expect(trigger).toBeGreaterThan(0);
    expect(trigger).toBeLessThan(ROLLBACK.indexOf("--   drop function if exists apple_transactions_release();"));
    expect(ROLLBACK.match(/^--   drop /gm)).toHaveLength(FUNCTIONS.length + TABLES.length + 1);
  });

  it("chaque fonction du retour en arrière porte sa vraie signature (sinon elle resterait dans la base)", () => {
    for (const name of FUNCTIONS) {
      const start = STATEMENTS.indexOf(`create or replace function ${name}(`);
      const args = STATEMENTS.slice(STATEMENTS.indexOf("(", start) + 1, STATEMENTS.indexOf("\nreturns", start)).replace(/\)\s*$/, "");
      const types = args
        .split(",")
        .map((arg) => arg.trim().replace(/\s+default\s+.*$/, ""))
        .filter(Boolean)
        .map((arg) => arg.replace(/^\S+\s+/, ""));
      expect(ROLLBACK, name).toContain(`--   drop function if exists ${name}(${types.join(", ")});`);
    }
  });
});

describe("ce que 0063 exécute", () => {
  it("refuse de s'appliquer sans 0053 ni sans 0042, avant de créer quoi que ce soit", () => {
    expect(STATEMENTS.startsWith("do $$\nbegin\n  if to_regprocedure('public.member_quotas_version()') is null then")).toBe(true);
    expect(STATEMENTS).toContain("raise exception '0063 demande la migration 0053 (quotas par membre) : appliquez-la d''abord.';");
    expect(STATEMENTS).toContain("if to_regprocedure('public.tryon_version()') is null then");
    expect(STATEMENTS).toContain("raise exception '0063 demande la migration 0042 (essayage virtuel) : appliquez-la d''abord.';");
    expect(STATEMENTS.indexOf("end;\n$$;")).toBeLessThan(STATEMENTS.indexOf("create table"));
  });

  it("chaque table : RLS active, fermée aux visiteurs et aux comptes connectés, ouverte au serveur seul ; aucune politique, un seul déclencheur", () => {
    const created = [...STATEMENTS.matchAll(/create table (?:if not exists )?([a-z_]+)/g)].map((match) => match[1]!);
    expect(created.sort()).toEqual([...TABLES].sort());
    for (const table of TABLES) {
      expect(STATEMENTS, table).toContain(`alter table ${table} enable row level security;`);
      expect(STATEMENTS, table).toContain(`revoke all on table ${table} from public, anon, authenticated;`);
      expect(STATEMENTS, table).toContain(`grant select, insert, update, delete on table ${table} to service_role;`);
    }
    expect(STATEMENTS).not.toMatch(/create policy|disable row level security/i);
    // Un déclencheur (aucun avant) : le compte supprimé laisse son achat en cours, sans lui, avec ce
    // qu'il en a utilisé. Sinon un seul paiement ouvrait un mois entier à chaque nouveau compte.
    expect(STATEMENTS.match(/create trigger[\s\S]*?;/gi)).toEqual(["create trigger apple_transactions_release before delete on profiles\n  for each row execute function apple_transactions_release();"]);
    expect(STATEMENTS).toContain("drop trigger if exists apple_transactions_release on profiles;");
    expect(STATEMENTS).not.toMatch(/\bto (anon|authenticated|public)\b/i);
  });

  it("ce qui parle d'un membre part avec son compte ; les réglages et les messages d'Apple ne nomment personne", () => {
    const table = (name: string) => STATEMENTS.slice(STATEMENTS.indexOf(`create table if not exists ${name} (`), STATEMENTS.indexOf("\n);", STATEMENTS.indexOf(`create table if not exists ${name} (`)));
    for (const name of PERSONAL_TABLES) expect(table(name), name).toContain("user_id uuid not null references profiles(id) on delete cascade");
    // Membre facultatif : un achat remboursé avant d'être présenté, ou en cours quand son compte est supprimé, est gardé sans membre pour ne pas servir deux fois.
    expect(table("apple_transactions")).toContain("user_id uuid references profiles(id) on delete cascade");
    for (const name of ["formula_settings", "apple_notifications"]) expect(table(name), name).not.toMatch(/user_id|profiles|transaction/);
  });

  it("chaque fonction : réservée au serveur, avec son chemin de recherche fixé, sans pouvoir de plus que son appelant, sauf celle de la suppression", () => {
    const created = [...STATEMENTS.matchAll(/create or replace function ([a-z0-9_]+)\(/g)].map((match) => match[1]!);
    expect(created.sort()).toEqual([...FUNCTIONS].sort());
    const loop = STATEMENTS.slice(STATEMENTS.lastIndexOf("do $$"));
    for (const name of FUNCTIONS) expect(loop, name).toContain(`'${name}'`);
    expect(loop.match(/'[a-z0-9_]+'/g)!.filter((name) => name !== "'public'")).toHaveLength(FUNCTIONS.length);
    expect(loop).toContain("execute format('revoke all on function %s from public, anon, authenticated', v_function);");
    expect(loop).toContain("execute format('grant execute on function %s to service_role', v_function);");
    // Après toutes les créations : aucune fonction créée ensuite n'échappe à la boucle.
    expect(STATEMENTS.lastIndexOf("create or replace function")).toBeLessThan(STATEMENTS.lastIndexOf("do $$"));
    expect(STATEMENTS.match(/set search_path = public/g)).toHaveLength(FUNCTIONS.length);
    // Une seule exception : la suppression d'un compte passe par un rôle de Supabase sans droit sur nos tables (comme 0038).
    expect(STATEMENTS.match(/security definer/gi)).toHaveLength(1);
    expect(STATEMENTS).toContain("create or replace function apple_transactions_release()\nreturns trigger\nlanguage plpgsql\nsecurity definer\nset search_path = public");
  });

  it("rejouable : tout est « if not exists », « or replace » ou « on conflict do nothing » ; un quota réglé à la main n'est jamais écrasé", () => {
    expect(STATEMENTS).not.toMatch(/create table (?!if not exists)/);
    expect(STATEMENTS).not.toMatch(/create (unique )?index (?!if not exists)/);
    expect(STATEMENTS).not.toMatch(/add column (?!if not exists)/);
    expect(STATEMENTS).not.toMatch(/create function/);
    const inserts = TOP_LEVEL.match(/insert into[\s\S]*?;/g) ?? [];
    expect(inserts).toHaveLength(1);
    expect(inserts[0]).toContain("insert into formula_settings");
    expect(inserts[0]).toContain("on conflict (formula) do nothing;");
  });

  it("rien n'est détruit ni réécrit en passant : seule la liste des alertes de l'essayage est reposée, plus longue", () => {
    expect(TOP_LEVEL).not.toMatch(/\b(drop table|drop column|drop function|truncate|delete from)\b/i);
    expect(TOP_LEVEL).not.toMatch(/^\s*update\b/im);
    expect(TOP_LEVEL).not.toMatch(/alter column/i);
    expect(TOP_LEVEL.match(/drop constraint/g)).toHaveLength(1);
    expect(TOP_LEVEL).toContain("alter table tryon_alerts drop constraint if exists tryon_alerts_kind_check;");
    expect(TOP_LEVEL).toContain("check (kind in ('budget_80', 'budget_100', 'low_credits', 'live_budget_80', 'live_budget_100'));");
    // Une colonne ajoutée à une table déjà remplie est vide, ou a une valeur par défaut.
    for (const [column] of STATEMENTS.matchAll(/add column if not exists [^;]*;/g)) {
      if (column.includes("not null")) expect(column).toContain("default");
    }
  });

  it("les droits de 0053 ne changent pas : l'abonnement Apple a sa table, une ligne par période payée", () => {
    expect(STATEMENTS).not.toMatch(/alter table member_entitlements/);
    const apply = body(SQL, "subscription_apply");
    expect(apply).not.toMatch(/member_entitlements|delete from/);
    expect(apply).toContain("on conflict (transaction_id) do update");
  });

  it("horloge d'Apple en avance : cinq minutes admises pour une période déjà commencée quand Apple l'a signée, et son début ne bouge plus", () => {
    const apply = flat(body(SQL, "subscription_apply"));
    expect(apply).toContain("if p_signed_at >= p_period_started_at and p_period_started_at <= clock_timestamp() + interval '5 minutes' then v_started := least(p_period_started_at, clock_timestamp()); end if;");
    expect(apply).toContain("started_at = least(m.started_at, excluded.started_at),");
  });

  it("un compte supprimé vaut « sans compte », avant de chercher à qui est l'abonnement ; jamais de passage entre deux comptes vivants", () => {
    const apply = flat(body(SQL, "subscription_apply"));
    const gone = apply.indexOf("if not exists (select 1 from profiles p where p.id = v_user) then v_user := null; end if;");
    expect(gone).toBeGreaterThan(0);
    expect(gone).toBeLessThan(apply.indexOf("v_owner := v_row.user_id;"));
    expect(apply).toContain("if v_owner <> v_user then return 'other_member'; end if;");
    // Payé par un compte supprimé : même après une interruption, l'abonnement reste à qui l'a repris.
    expect(apply).toContain("if v_user is not null and not p_from_deleted and p_period_started_at > v_last_end then");
  });

  it("un compte supprimé : ses achats en cours restent sans lui, avec ce qu'il en a utilisé ; la suppression n'échoue jamais pour cela", () => {
    const release = flat(body(SQL, "apple_transactions_release"));
    expect(release).toContain("set user_id = null, (used_searches, used_photos, used_videos, used_live_seconds) = (");
    expect(release).toContain("where t.user_id = old.id and t.ends_at > clock_timestamp();");
    expect(release).toMatch(/exception when others then raise warning '[^']+', sqlstate; return old; end;$/);
    // Retirés du reste du mois de qui reprend l'achat, jamais écrits dans SA consommation.
    expect(flat(V3)).toContain("v_user_period := v_user_period + v_formula.used_searches;");
    expect(flat(V3)).toContain("v_formula.formula, v_user_period - v_formula.used_searches, 1, v_at)");
    const left = flat(body(SQL, "tryon_remaining_v2"));
    for (const used of ["v_formula.photos - v_photos - v_formula.used_photos", "v_formula.videos - v_videos - v_formula.used_videos", "v_formula.live_seconds - v_seconds - v_formula.used_live_seconds"]) expect(left).toContain(used);
  });

  it("les fonctions des versions plus anciennes restent telles quelles : un serveur d'avant marche sur une base qui a 0063", () => {
    for (const name of ["serpapi_quota", "serpapi_quota_v2", "serpapi_release", "member_quotas_version", "tryon_version", "tryon_reserve", "tryon_purge"]) {
      expect(STATEMENTS, name).not.toMatch(new RegExp(`(create or replace|drop) function (if exists )?${name}\\(`));
    }
  });

  it("les quotas de départ : ceux du fondateur (30 décembre 2026)", () => {
    expect(FORMULAS).toEqual(["gratuit", "video", "miroir"]);
    expect(flat(STATEMENTS)).toContain("(formula, searches, searches_per_day, searches_shown, photos, videos, live_minutes, bonus_searches, bonus_photos)");
    // Vidéo et Miroir sans limite du jour (50 avant) : le fondateur n'a demandé qu'un plafond du mois.
    expect(flat(STATEMENTS)).toContain("('gratuit', 250, 50, true, 5, 0, 0, 100, 5), ('video', 500, null, false, 100, 30, 0, 100, 0), ('miroir', 500, null, false, 200, 50, 30, 100, 0)");
    expect(STATEMENTS).toContain("searches_per_day integer check (searches_per_day between 1 and 10000),");
  });
});

describe("serpapi_quota_v3 : le corps de 0053, avec la période du membre", () => {
  it("même verrou, mêmes comptes (cache, pannes et recherche en cours exclus), même réserve arrondie", () => {
    for (const line of [
      "perform pg_advisory_xact_lock(hashtext('serpapi_quota'));",
      "v_next := serpapi_next_renewal(p_renewal_day, v_at);",
      "and c.released_at is null;",
      "and s.status in ('processing', 'completed', 'failed')",
      "and s.id is distinct from p_exclude_search",
      "and s.failure_kind is null",
      "and not s.served_from_cache;",
      "and m.stores_requested_at >= v_day_start and m.stores_requested_at <= v_at;",
      "v_user := v_user + v_stores;",
    ]) {
      expect(V2, line).toContain(line);
      expect(V3, line).toContain(line);
    }
    expect(V3).toContain("v_daily_cap := ((p_daily_cap::bigint * (100 - v_percent)) / 100)::integer;");
    expect(V3).toContain("or p_reserve_percent is null or p_reserve_percent < 0 or p_reserve_percent > 90 then");
  });

  it("la formule et la période viennent de la base ; la réserve ne touche qu'un compte gratuit, abonnements allumés", () => {
    expect(V3).toContain("select * into v_formula from member_formula(p_user_id, p_subscriptions, v_at);");
    expect(V3).toContain("v_percent := case when p_subscriptions and v_formula.formula = 'gratuit' then p_reserve_percent else 0 end;");
    expect(V3).toContain("v_resets := (v_formula.period_end at time zone 'Europe/Paris')::date;");
    // Les recherches comptent depuis counts_from (le début de la période, ou 30 jours pour un achat d'essai d'Apple).
    expect(V3).toContain("count(*) filter (where s.created_at >= v_formula.counts_from)");
    // Une part du jour ne dépasse jamais le tiers du plafond du jour du service. Une formule payante
    // n'en a plus (avant : la même borne pour tous) : passé ce tiers, elle laisse la réserve aux autres.
    // Compté en appels (avant : en recherches, quand une seule en prend jusqu'à trois).
    expect(V3).toContain("v_third := ceil(p_daily_cap / 3.0)::integer;");
    expect(V3).toContain("v_user_daily_cap := case when v_formula.formula = 'gratuit' or v_formula.searches_per_day is not null then least(v_formula.searches_per_day, v_third) end;");
    expect(flat(V3)).toContain("if v_user_daily_cap is null and v_user_calls >= v_third then v_daily_cap := ((p_daily_cap::bigint * (100 - p_reserve_percent)) / 100)::integer; end if;");
    expect(flat(V3)).toContain("coalesce(sum(case when s.lens_from_cache then 0 else 1 end + s.shopping_calls) filter (where s.created_at >= v_day_start), 0)");
    // Les « Voir les boutiques » ne comptent que dans la part du jour.
    expect(V3).not.toMatch(/v_user_period := v_user_period \+ v_stores/);
  });

  it("l'ordre des refus de 0053 : mois du service, part de la période, part du jour, jour du service ; un refus n'écrit rien", () => {
    const order = ["then 'month'", "then 'user_month'", "then 'user'", "then 'day'"].map((refusal) => V3.indexOf(refusal));
    expect(order.every((index) => index > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    const reserve = V3.slice(V3.indexOf("if v_refused is null and p_reserve then"), V3.indexOf("end if;", V3.indexOf("if v_refused is null and p_reserve then")));
    expect(V3.match(/insert into/g)).toHaveLength(2);
    expect(reserve.match(/insert into/g)).toHaveLength(2);
  });
});

describe("purge, vérification et registre de 0063", () => {
  it("formulas_purge : 13 mois par défaut, comme le serveur ; les quatre journaux et les périodes payées (0063 garde une ligne par achat Apple), jamais les réglages ni les droits", () => {
    expect(STATEMENTS).toContain(`create or replace function formulas_purge(p_months integer default ${FORMULA_RETENTION_MONTHS})`);
    const purge = body(SQL, "formulas_purge");
    expect([...purge.matchAll(/delete from ([a-z_]+)/g)].map((match) => match[1]!).sort()).toEqual(["apple_notifications", "apple_transactions", "member_usage", "purchase_bonuses", "reward_refs"]);
    expect(purge.match(/make_interval\(months => p_months\)/g)).toHaveLength(5);
    // Un achat gardé sans compte : pas un jour de plus que sa période.
    expect(purge).toContain("or (t.user_id is null and t.ends_at < clock_timestamp());");
    expect(purge).toContain("if p_months is null or p_months < 2 or p_months > 120 then");
  });

  it("finit par le rechargement du schéma (le serveur voit les fonctions tout de suite)", () => {
    expect(STATEMENTS.trimEnd().endsWith("notify pgrst, 'reload schema';")).toBe(true);
  });

  it("la vérification est en lecture seule, et dit ce qu'on attend de chaque colonne", () => {
    expect(statements(VERIFICATION)).not.toMatch(/^\s*(insert|update|delete|drop|alter|create|grant|revoke|truncate)\b/im);
    expect(statements(VERIFICATION).trimStart().startsWith("with")).toBe(true);
    for (const column of ["tables", "fermees", "fonctions", "colonnes"]) {
      expect(VERIFICATION).toContain(`as ${column}`);
      expect(VERIFICATION).toMatch(new RegExp(`^--   ${column} : `, "m"));
    }
    for (const name of [...TABLES, ...FUNCTIONS]) expect(statements(VERIFICATION), name).toContain(`('${name}')`);
    expect(VERIFICATION).toContain("Résultat attendu : une seule ligne, true | true | true | true");
  });

  it("l'essai complet annule tout ce qu'il écrit", () => {
    const trial = statements(TRIAL);
    expect(trial.startsWith("begin;")).toBe(true);
    expect(trial.trimEnd().endsWith("rollback;")).toBe(true);
    expect(trial).not.toMatch(/^\s*commit\b/im);
    expect(prose(TRIAL)).toContain("jamais spotto-prod");
  });

  it("le registre a sa ligne, ses fichiers, et ce que fait le serveur sans elle", () => {
    expect(REGISTRY).toMatch(/\| 0063 \| Les trois formules[^\n]*0042 et 0053/);
    expect(REGISTRY).toContain("| 0063 | le fichier de la migration lui-même (**après 0042 et 0053**) | `supabase/verifications/0063-verification.sql` (une ligne, quatre `true`)");
    expect(REGISTRY).toContain("Sans 0063, les recherches et l'essayage sont comptés exactement comme avant");
    expect(REGISTRY.indexOf("| 0063 | Les trois formules")).toBeGreaterThan(REGISTRY.indexOf("| 0062 | Accord"));
  });
});
