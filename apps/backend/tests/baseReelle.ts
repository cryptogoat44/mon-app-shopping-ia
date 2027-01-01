import { spawnSync } from "node:child_process";
import type { RealDatabase } from "./fakeAdminBackend.js";

// Une vraie base d'essai, locale et jetable, derrière le faux Supabase de
// tests/fakeAdminBackend.ts. Sans ADMIN_TEST_PSQL, ces essais sont sautés.
const command = process.env.ADMIN_TEST_PSQL?.split(" ") ?? [];
export const withDatabase = command.length > 0;

export function sql(text: string, role: "service_role" | null = null): string {
  const run = spawnSync(command[0]!, [...command.slice(1), "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1"], { input: `${role ? `set role ${role};\n` : ""}${text}`, encoding: "utf8" });
  if (run.status !== 0) throw new Error(run.stderr);
  return run.stdout.trim();
}
export const literal = (value: unknown) => (value === null || value === undefined ? "null" : `'${String(value).replaceAll("'", "''")}'`);

let many: Set<string> | null = null;
/** Les fonctions qui rendent des lignes, et non une valeur. */
const givesRows = (fn: string) => (many ??= new Set(sql("select proname from pg_proc where proretset and pronamespace = 'public'::regnamespace;").split("\n"))).has(fn);

/** Comme PostgREST, avec le rôle du serveur : ses droits sont donc éprouvés aussi. */
export const real: RealDatabase = {
  rpc: (fn, args) => {
    const list = Object.entries(args).map(([name, value]) => `${name} => ${literal(value)}`).join(", ");
    try {
      const text = sql(givesRows(fn) ? `select coalesce(jsonb_agg(to_jsonb(r)), '[]') from ${fn}(${list}) r;` : `select to_jsonb(${fn}(${list}));`, "service_role");
      return { data: text === "" || text === '""' ? null : JSON.parse(text), error: null };
    } catch (error) {
      return { data: null, error: { code: "P0001", message: (error as Error).message } };
    }
  },
  table: (name) => JSON.parse(sql(`select coalesce(jsonb_agg(to_jsonb(r)), '[]') from ${name} r;`, "service_role")),
  update: (name, values, where) =>
    JSON.parse(sql(`with changed as (update ${name} set ${Object.entries(values).map(([column, value]) => `${column} = ${literal(value)}`).join(", ")} where ${Object.entries(where).map(([column, value]) => `${column}::text = ${literal(value)}`).join(" and ")} returning *) select coalesce(jsonb_agg(to_jsonb(changed)), '[]') from changed;`, "service_role")),
};
