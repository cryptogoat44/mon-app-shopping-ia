// La copie de secours de la production (scripts/copie-de-secours.sh), lancée sur le Mac avant une migration : l'offre
// gratuite de Supabase n'en garde aucune. Ici, de faux pg_dump et pg_restore : rien ne sort de l'ordinateur.
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PROD_PROJECT_REF } from "../scripts/lib/dev-database.js";

const SCRIPT = join(__dirname, "../scripts/copie-de-secours.sh");
const HOST = "aws-0-eu-west-3.pooler.supabase.com";
const PASTED = `postgresql://postgres.${PROD_PROJECT_REF}:[YOUR-PASSWORD]@${HOST}:5432/postgres`;
const TYPED = "mot-de-passe-invente !";
const TABLES = ["profiles", "product_searches", "messages", "consents", ...Array.from({ length: 30 }, (_, i) => `table_${i}`)];

function run(pasted: string, typed: string, options: { dumpFails?: string; tables?: string[]; accounts?: number } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "copie-"));
  const tool = (name: string, body: string) => {
    writeFileSync(join(dir, name), `#!/bin/bash\n${body}\n`);
    chmodSync(join(dir, name), 0o755);
  };
  // Le faux pg_dump note ce qu'il reçoit : l'adresse d'un côté, le mot de passe de l'autre.
  tool("pg_dump", options.dumpFails
    ? `echo ${JSON.stringify(options.dumpFails)} >&2; exit 1`
    : `printf '%s\\n' "$@" > "${dir}/recu.txt"; printf '%s' "$PGPASSWORD" > "${dir}/mot.txt"; while [ $# -gt 0 ]; do [ "$1" = --file ] && echo copie > "$2"; shift; done`);
  const list = [...(options.tables ?? TABLES).map((table) => `1; 0 1 TABLE DATA public ${table} postgres`), "2; 0 2 TABLE DATA auth users postgres"].join("\n");
  const rows = Array.from({ length: options.accounts ?? 2 }, (_, i) => `membre-${i}`).join("\n");
  writeFileSync(join(dir, "liste.txt"), `${list}\n`);
  writeFileSync(join(dir, "comptes.txt"), `COPY public.profiles (id) FROM stdin;\n${rows}${rows ? "\n" : ""}\\.\n`);
  tool("pg_restore", `if [ "$1" = --list ]; then cat "${dir}/liste.txt"; else cat "${dir}/comptes.txt"; fi`);
  const result = spawnSync("bash", [SCRIPT], { input: `${pasted}\n${typed}\n`, encoding: "utf8", env: { PATH: `${dir}:${process.env.PATH}`, HOME: dir } });
  const folder = join(dir, "Spotto-copies-de-secours");
  return { code: result.status, text: `${result.stdout}${result.stderr}`, dir, folder, copies: existsSync(folder) ? readdirSync(folder) : [] };
}

describe("copie de secours de la production", () => {
  it("une copie faite, relue, rangée pour ce seul compte du Mac ; le mot de passe n'est ni montré, ni dans l'adresse, ni écrit", () => {
    const { code, text, dir, folder, copies } = run(PASTED, TYPED);
    expect(code).toBe(0);
    expect(text).toContain("COPIE FAITE ET RELUE");
    expect(text).toContain("Tables de Spotto : 34");
    expect(text).toContain("Comptes : 2");
    expect(copies).toHaveLength(1);
    expect(copies[0]).toMatch(/^spotto-prod-\d{4}-\d{2}-\d{2}-\d{6}\.dump$/);
    expect(statSync(folder).mode & 0o777).toBe(0o700);
    expect(statSync(join(folder, copies[0] ?? "")).mode & 0o777).toBe(0o600);
    const received = readFileSync(join(dir, "recu.txt"), "utf8");
    expect(received).toContain(`postgresql://postgres.${PROD_PROJECT_REF}@${HOST}:5432/postgres?sslmode=require`);
    expect(readFileSync(join(dir, "mot.txt"), "utf8")).toBe(TYPED);
    for (const seen of [received, text]) expect(seen).not.toContain("invente");
  });

  it.each([
    ["un autre projet (la base d'essai, par exemple)", PASTED.replace(PROD_PROJECT_REF, "abcdefghijklmnopqrst"), "pas celle de la base de production"],
    ["« Transaction pooler », qui ne sait pas faire de copie", PASTED.replace(":5432/", ":6543/"), "Session pooler"],
    ["un serveur inconnu", PASTED.replace(HOST, "exemple.fr"), "ne ressemble pas"],
    ["rien de collé", "", "pas celle de la base de production"],
  ])("refusé avant toute connexion : %s", (_name, pasted, message) => {
    const { code, text, dir, copies } = run(pasted, TYPED);
    expect(code).toBe(1);
    expect(text).toContain(message);
    expect(text).toContain("Rien n'a été changé dans la base.");
    expect(existsSync(join(dir, "recu.txt"))).toBe(false);
    expect(copies).toEqual([]);
  });

  it.each([
    ["mot de passe refusé", { dumpFails: "FATAL: password authentication failed for user" }, "mot de passe refusé"],
    ["erreur inconnue : sans l'adresse ni le projet", { dumpFails: `pg_dump: error: ${PROD_PROJECT_REF} ${HOST} étrange` }, "<projet> <adresse> étrange"],
    ["une table importante manque", { tables: TABLES.filter((table) => table !== "messages") }, "« messages » manque"],
    ["presque vide", { tables: TABLES.slice(0, 10) }, "10 tables"],
    ["aucun compte", { accounts: 0 }, "aucun compte"],
  ])("jamais « copie faite » sur une copie ratée : %s", (_name, options, message) => {
    const { code, text, copies } = run(PASTED, TYPED, options);
    expect(code).toBe(1);
    expect(text).toContain(message);
    expect(text).not.toContain("COPIE FAITE");
    expect(copies).toEqual([]);
  });

  it("l'outil ne fait que lire : ni psql, ni restauration vers une base, ni mot de passe gardé", () => {
    const code = readFileSync(SCRIPT, "utf8").split("\n").filter((line) => !line.trim().startsWith("#")).join("\n");
    expect(code).not.toMatch(/\bpsql\b|--dbname|pgpass|set -x/);
    expect(code.match(/pg_restore (?!>)[^|]*/g)?.every((call) => /--list|--file=-/.test(call))).toBe(true);
  });
});

// Le pas-à-pas du build 17 : la copie vient avant la base, et chaque fichier qu'il fait ouvrir ou lancer existe.
describe("guide du build 17", () => {
  const root = join(__dirname, "../../..");
  const guide = readFileSync(join(root, "apps/backend/supabase/mise-en-ligne/BUILD-17.md"), "utf8");

  it("la copie de secours avant la base, le serveur avant l'app", () => {
    const at = (title: string) => {
      const index = guide.indexOf(`\n## ${title}`);
      expect(index, title).toBeGreaterThan(0);
      return index;
    };
    const order = ["2. Le serveur", "3. Le site", "5. L'app", "6. La copie de secours", "7. La base", "8. Le lendemain"].map(at);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it("les fichiers cités existent", () => {
    const paths = [...new Set(guide.match(/apps\/[\w./-]+\.(?:sql|sh|ts|md)/g))];
    expect(paths.length).toBeGreaterThanOrEqual(5);
    for (const path of paths) expect(existsSync(join(root, path)), path).toBe(true);
  });
});
