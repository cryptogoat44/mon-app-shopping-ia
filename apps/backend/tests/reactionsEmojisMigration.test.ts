import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Le petit « + » des réactions (migration FACULTATIVE 0061, retour du
// fondateur sur le build 15 du 28 décembre 2026) : ce que le FICHIER de la
// migration doit garantir, vérifié sans base. Son passage (refus clair sans
// 0044 puis sans 0060, deux fois de suite, réactions d'avant inchangées, tous
// les émojis de la grille acceptés, texte, chiffre, espace, valeur vide et
// émoji trop long refusés, vérification « false | false | true | true » avant
// et « true | true | true | true » après, retour en arrière puis de nouveau) a
// été essayé le 28 décembre 2026 sur une base PostgreSQL 16 locale et jetable
// (jamais Supabase). Le comportement du serveur, avec et sans elle :
// messagerieConfort.test.ts ; sur la vraie base de développement :
// messagerieConfortBase.test.ts (sauté sans 0061).

const SUPABASE = join(__dirname, "../supabase");
const SQL = readFileSync(join(SUPABASE, "migrations/0061_reactions_emojis.sql"), "utf8");
const VERIFICATION = readFileSync(join(SUPABASE, "verifications/0061-verification.sql"), "utf8");
const REGISTRY = readFileSync(join(SUPABASE, "REGISTRE-MIGRATIONS.md"), "utf8");
const source = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");

const statements = (sql: string) => sql.split("\n").filter((line) => line.trim() !== "" && !line.trimStart().startsWith("--")).join("\n");
const STATEMENTS = statements(SQL);
const AFTER_GUARD = STATEMENTS.slice(STATEMENTS.indexOf("$$;") + "$$;".length).trim();
const HEADER = SQL.slice(0, SQL.indexOf("\ndo $$")).replace(/\n--\s*/g, " ").replace(/\s+/g, " ");

describe("0061", () => {
  it("l'en-tête dit pourquoi, le retour en arrière et ce qu'il perd, qu'elle est facultative, rejouable, et après quoi l'appliquer", () => {
    for (const expected of ["Retour du fondateur sur le build 15", "Aucune donnée personnelle de plus", "Chaque émoji choisi avec le « + » redevient un cœur", "Facultative pour le serveur", "APRÈS 0060", "spotto-dev-2", "Rejouable sans effet", "ne supprime ni ne modifie aucune donnée", "RLS active, aucune politique"]) {
      expect(HEADER, expected).toContain(expected);
    }
    expect(SQL.split("\n").filter((line) => line.startsWith("--   alter"))).toEqual([
      "--   alter table message_reactions drop constraint if exists message_reactions_emoji_check;",
      "--   alter table message_reactions drop column if exists emoji;",
    ]);
  });

  it("refuse de s'appliquer sans 0060, puis ajoute une colonne vide et sa règle, sans rien d'autre", () => {
    expect(STATEMENTS.startsWith("do $$\nbegin\n  if to_regclass('public.message_reactions') is null or not exists (")).toBe(true);
    expect(STATEMENTS).toContain("raise exception '0061 demande la migration 0060");
    expect(AFTER_GUARD.match(/^alter table .+$/gm)).toEqual([
      "alter table message_reactions add column if not exists emoji text;",
      "alter table message_reactions drop constraint if exists message_reactions_emoji_check;",
      "alter table message_reactions add constraint message_reactions_emoji_check",
    ]);
    expect(AFTER_GUARD).toContain("check (emoji is null or (char_length(emoji) between 1 and 16 and emoji !~ '[A-Za-z0-9<>&[:space:]]'));");
    // La règle des six (0060) n'est jamais touchée.
    expect(AFTER_GUARD).not.toContain("message_reactions_kind_check");
    expect(AFTER_GUARD).not.toMatch(/\b(delete from|truncate|update |insert into|drop table|drop column|drop index)\b/i);
    expect(AFTER_GUARD).not.toMatch(/create (or replace )?(trigger|function|table|policy)|create (unique )?index|security definer|^\s*(grant|revoke)\b/im);
    expect(STATEMENTS.trimEnd().endsWith("notify pgrst, 'reload schema';")).toBe(true);
    const numbers = readdirSync(join(SUPABASE, "migrations")).map((name) => name.slice(0, 4));
    expect(numbers.filter((number) => number === "0061")).toHaveLength(1);
  });

  it("le serveur ne nomme la colonne que lorsque la sonde l'a vue", () => {
    expect(source("lib/messaging.ts")).toContain('from("message_reactions").select("message_id, user_id, kind, emoji").limit(0)');
    expect(source("lib/messageActions.ts")).toContain('.select(kinds && emojis ? "message_id, user_id, kind, emoji" :');
    expect(source("routes/conversations.ts")).toContain('.select(emojis ? "message_id, kind, emoji" :');
    expect(source("lib/exportData.ts")).toContain('kinds && emojis ? "message_id, kind, emoji, created_at" :');
  });

  it("la vérification est en lecture seule, chaque colonne expliquée ; le registre la porte", () => {
    const body = statements(VERIFICATION);
    expect(body.startsWith("select")).toBe(true);
    expect(body.replace(/'[^']*'/g, "''")).not.toMatch(/\b(insert|update|delete|alter|drop|create|grant|revoke|truncate)\b/i);
    expect(body).not.toContain("::regclass");
    for (const column of ["colonne", "regle", "six_intactes", "fermee_au_public"]) {
      expect(body).toContain(`as ${column}`);
      expect(VERIFICATION).toContain(`--   ${column} = true`);
    }
    expect(REGISTRY.match(/^\| 0061 \|/gm)).toHaveLength(2);
    expect(REGISTRY).toContain("| 0061 | le fichier de la migration lui-même (**après 0060**) | `supabase/verifications/0061-verification.sql` (une ligne, quatre `true`) |");
    expect(REGISTRY).toContain("Sans 0061, les six réactions fonctionnent comme avant : un autre émoji répond « indisponible », et l'app ne montre pas le « + »");
  });
});
