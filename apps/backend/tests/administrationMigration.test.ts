import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Migration 0070 (site d'administration), lue comme un texte : ce qui ne doit
// jamais en disparaître. Son comportement est prouvé sur une vraie base par
// supabase/verifications/0070-essai.sql et tests/adminVraieBase.test.ts.
const folder = new URL("../supabase/", import.meta.url);
const migration = readFileSync(new URL("migrations/0070_site_administration.sql", folder), "utf8");
const code = migration.replace(/--.*$/gm, "");
const registry = readFileSync(new URL("REGISTRE-MIGRATIONS.md", folder), "utf8");

const TABLES = [...code.matchAll(/create table if not exists (\w+)/g)].map((match) => match[1]!);
const FUNCTIONS = [...code.matchAll(/create or replace function (admin_\w+)\([^]*?\nas \$\$/g)].map((match) => ({ name: match[1]!, head: match[0] }));

describe("Migration 0070 : le site d'administration", () => {
  it("six tables, toutes fermées ; le serveur n'en lit que quatre et n'en écrit aucune", () => {
    expect(TABLES).toEqual(["admin_state", "admin_sessions", "admin_journal", "admin_journal_targets", "admin_hits", "admin_used_codes"]);
    const locked = /foreach t in array array\[([^\]]+)\] loop([^]*?)end loop;/.exec(code)!;
    expect([...locked[1]!.matchAll(/'(\w+)'/g)].map((match) => match[1])).toEqual(TABLES);
    expect(locked[2]).toContain("enable row level security");
    expect(locked[2]).toContain("revoke all on table %I from public, anon, authenticated, service_role");
    expect([...code.matchAll(/grant (\w+)[^;]* on table ([^;]+) to (\w+)/g)].map((match) => [match[1], match[2], match[3]])).toEqual([["select", "admin_state, admin_sessions, admin_journal, admin_journal_targets", "service_role"]]);
  });

  it("chaque fonction a un chemin de recherche fixe, et n'est ouverte qu'au serveur", () => {
    expect(FUNCTIONS.length).toBeGreaterThanOrEqual(17);
    for (const { name, head } of FUNCTIONS) expect(head, name).toContain("set search_path = pg_catalog, public, pg_temp");
    expect(code).not.toMatch(/grant execute on function[^;]*to[^;]*(anon|authenticated|public)/);
  });

  it("le journal : modifier, effacer et vider sont refusés ; la purge ne prend aucun paramètre et vise 12 mois", () => {
    expect(code).toContain("before update or delete on admin_journal for each row execute function admin_journal_guard()");
    expect(code).toContain("before truncate on admin_journal for each statement execute function admin_journal_guard()");
    expect(code).toMatch(/create or replace function admin_purge\(\)/);
    expect(code.match(/interval '12 months'/g)!.length).toBeGreaterThanOrEqual(3);
  });

  it("inscrite au registre, avec sa vérification en une ligne, son essai et son retour en arrière", () => {
    expect(registry.match(/^\| 0070 \|/gm)).toHaveLength(2);
    const verification = readFileSync(new URL("verifications/0070-verification.sql", folder), "utf8").replace(/^--.*$/gm, "");
    expect(verification.match(/;/g)).toHaveLength(1);
    const essai = readFileSync(new URL("verifications/0070-essai.sql", folder), "utf8");
    expect(essai).toContain("tout est bon");
    expect(essai.trimEnd()).toMatch(/rollback;$/);
    for (const name of [...TABLES, ...FUNCTIONS.map((fn) => fn.name)]) expect(migration, name).toMatch(new RegExp(`^--   drop [^\\n]*\\b${name}\\b`, "m"));
  });

  it("dépôt public : ni e-mail, ni adresse, ni numéro de compte", () => {
    expect(migration).not.toMatch(/@[a-z0-9-]+\.|https?:|[0-9a-f]{8}-[0-9a-f]{4}-/i);
  });
});
