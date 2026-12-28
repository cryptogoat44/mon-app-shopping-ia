import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_MESSAGE_REACTION, MESSAGE_ACTIONS_ERRORS, MESSAGE_REACTION_KINDS } from "@monapp/shared-types";
import { MESSAGE_REACTIONS_UNAVAILABLE } from "../src/lib/messaging.js";

// Réactions aux messages (migration FACULTATIVE 0060, décision du fondateur
// du 14 décembre 2026, build 11) : ce que le FICHIER de la migration doit
// garantir, vérifié sans base. Son passage (refus clair sans 0044, deux fois
// de suite, « j'aime » d'avant devenus des cœurs, clé inconnue, émoji et
// valeur vide refusés, une seule ligne par membre et par message, réaction
// remplacée par « on conflict », cascade avec le message, vérification
// « false | false | true | true » avant et « true | true | true | true »
// après, retour en arrière puis de nouveau) a été essayé le 14 décembre 2026
// sur une base PostgreSQL 16 locale et jetable (jamais Supabase), avec un
// schéma réduit à ce que 0044 demande. Le comportement du serveur, avec et
// sans elle : messagerieConfort.test.ts ; sur la vraie base de
// développement : messagerieConfortBase.test.ts (sauté sans 0060).

const SUPABASE = join(__dirname, "../supabase");
const SQL = readFileSync(join(SUPABASE, "migrations/0060_reactions_messages.sql"), "utf8");
const VERIFICATION = readFileSync(join(SUPABASE, "verifications/0060-verification.sql"), "utf8");
const REGISTRY = readFileSync(join(SUPABASE, "REGISTRE-MIGRATIONS.md"), "utf8");
const source = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");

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

const STATEMENTS = statements(SQL);
const AFTER_GUARD = STATEMENTS.slice(STATEMENTS.indexOf("$$;") + "$$;".length).trim();
const HEADER = SQL.slice(0, SQL.indexOf("\ndo $$"));
const ROLLBACK = SQL.slice(SQL.indexOf("-- Retour en arrière"), SQL.indexOf("-- Ce qu'elle ajoute :"));

describe("0060 : en-tête", () => {
  it("dit ce qu'elle fait, pourquoi, qu'elle est facultative, rejouable, où et après quoi l'appliquer", () => {
    expect(HEADER).toMatch(/^-- 0060 \(lot « réactions aux messages », 2026-12-14, build 11\)/);
    const words = prose(HEADER);
    for (const expected of [
      "Décision du fondateur du 14 décembre 2026",
      "« on ne peut pas react aux msg »",
      "Aucune donnée personnelle de plus",
      "Retour en arrière",
      "Ce qu'elle ajoute :",
      "Facultative pour le serveur",
      "lib/messaging.ts",
      "APRÈS 0044",
      "spotto-dev-2",
      "Rejouable sans effet",
      "ne supprime aucune donnée",
      "RLS active, aucune politique",
      "jamais l'émoji lui-même",
    ]) {
      expect(words, expected).toContain(expected);
    }
    expect(words).toContain("Toujours une seule réaction par membre et par message : la clé primaire de 0044 (message_id, user_id) le garantit déjà ; en choisir une autre la remplace");
    expect(words).toContain("ne prévient personne (ni « non lu », ni aperçu, ni notification) : aucun déclencheur.");
  });

  it("le retour en arrière est en tête : il retire la règle puis la colonne, et dit ce qui est perdu (la réaction choisie, jamais la réaction)", () => {
    expect(SQL.indexOf("-- Retour en arrière")).toBeLessThan(SQL.indexOf("-- Ce qu'elle ajoute :"));
    expect(ROLLBACK.split("\n").filter((line) => line.startsWith("--   "))).toEqual([
      "--   alter table message_reactions drop constraint if exists message_reactions_kind_check;",
      "--   alter table message_reactions drop column if exists kind;",
    ]);
    expect(prose(ROLLBACK)).toContain("Chaque réaction redevient un « j'aime » (❤️) : la réaction choisie est perdue, la réaction elle-même reste");
  });
});

describe("0060 : ce qu'elle exécute", () => {
  it("refuse de s'appliquer sans les « j'aime » des messages (0044), avant de modifier quoi que ce soit", () => {
    expect(STATEMENTS.startsWith("do $$\nbegin\n  if to_regclass('public.message_reactions') is null then")).toBe(true);
    expect(STATEMENTS).toContain("raise exception '0060 demande la migration 0044 (« j''aime » des messages) : appliquez-la d''abord.';");
  });

  it("une colonne jamais vide, « heart » par défaut (chaque « j'aime » d'avant en est un), puis la règle des six clés, retirée puis remise", () => {
    expect(AFTER_GUARD.match(/^alter table .+$/gm)).toEqual([
      "alter table message_reactions add column if not exists kind text not null default 'heart';",
      "alter table message_reactions drop constraint if exists message_reactions_kind_check;",
      "alter table message_reactions add constraint message_reactions_kind_check",
    ]);
    expect(AFTER_GUARD).toContain("check (kind in ('heart', 'laugh', 'wow', 'sad', 'angry', 'thumbs'));");
    // La colonne existe avant la règle qui la nomme.
    expect(AFTER_GUARD.indexOf("add column if not exists kind")).toBeLessThan(AFTER_GUARD.indexOf("add constraint message_reactions_kind_check"));
  });

  it("la base, le serveur et l'app parlent des mêmes six clés, dans le même ordre ; la valeur par défaut est celle des apps plus anciennes", () => {
    const inBase = [...(AFTER_GUARD.match(/check \(kind in \(([^)]*)\)\)/)?.[1] ?? "").matchAll(/'([a-z_]+)'/g)].map((match) => match[1]);
    expect(inBase).toEqual([...MESSAGE_REACTION_KINDS]);
    expect(AFTER_GUARD).toContain(`default '${DEFAULT_MESSAGE_REACTION}'`);
    // Des clés, jamais d'émoji dans la base.
    expect(STATEMENTS).not.toMatch(/[\u{1F300}-\u{1FAFF}❤]/u);
  });

  it("rejouable : aucune donnée supprimée ni modifiée, aucune table, fonction, déclencheur, index, politique ni droit ; le schéma est rechargé", () => {
    expect(AFTER_GUARD).not.toMatch(/\b(delete from|truncate|update |insert into|drop table|drop column|drop index)\b/i);
    expect(AFTER_GUARD).not.toMatch(/create (or replace )?(trigger|function|table|policy)|create (unique )?index|security definer|^\s*(grant|revoke)\b/im);
    expect(STATEMENTS.trimEnd().endsWith("notify pgrst, 'reload schema';")).toBe(true);
  });

  it("le fichier se termine par un retour à la ligne, et porte le numéro qui suit 0059", () => {
    expect(SQL.endsWith("\n")).toBe(true);
    const numbers = readdirSync(join(SUPABASE, "migrations")).map((name) => name.slice(0, 4));
    expect(numbers.filter((number) => number === "0060")).toHaveLength(1);
    expect(numbers).toContain("0059");
    expect(new Set(numbers).size).toBe(numbers.length);
  });
});

describe("0060 : le serveur et la migration parlent de la même colonne", () => {
  it("la sonde de 0060 nomme la colonne ; celle de 0044 ne la nomme pas : sans 0060, « Aimer » fonctionne comme avant", () => {
    const lib = source("lib/messaging.ts");
    expect(lib).toContain('fastify.supabaseAdmin.from("message_reactions").select("message_id, user_id, kind").limit(0)');
    expect(lib).toContain('db.from("message_reactions").select("message_id, user_id, created_at").limit(0)');
  });

  it("la colonne n'est lue ou écrite que lorsque la sonde l'a vue", () => {
    // Le petit « + » (0061, 28 décembre 2026) : sa colonne vient devant, seulement si la base l'a (reactionsEmojisMigration.test.ts).
    expect(source("lib/messageActions.ts")).toContain('kinds ? "message_id, user_id, kind" : "message_id, user_id")');
    const routes = source("routes/conversations.ts");
    expect(routes).toContain('kinds ? "message_id, kind" : "message_id")');
    // Avec 0060 : une écriture qui remplace la réaction ; sans elle : un cœur, sans nommer la colonne.
    expect(routes).toContain('upsert({ message_id: params.id, user_id: userId, ...(emojis ? reactionColumns(wanted) : { kind: wanted }) }, { onConflict: "message_id,user_id" })');
    expect(routes).toContain('insert({ message_id: params.id, user_id: userId })');
    expect(routes.match(/from\("message_reactions"\)\.(insert|upsert)\(/g)).toEqual(['from("message_reactions").upsert(', 'from("message_reactions").insert(']);
    expect(source("lib/exportData.ts")).toContain('kinds ? "message_id, kind, created_at" : "message_id, created_at"');
  });

  it("une base sans 0060 : un code d'erreur propre, connu de l'app, et sa phrase", () => {
    expect(MESSAGE_REACTIONS_UNAVAILABLE.error).toBe(MESSAGE_ACTIONS_ERRORS.reactionsUnavailable);
  });
});

describe("0060 : vérification et registre", () => {
  it("la vérification est en lecture seule et rend quatre colonnes, chacune expliquée ; elle ne plante pas sans 0044", () => {
    const body = statements(VERIFICATION);
    expect(body.startsWith("select")).toBe(true);
    expect(body.replace(/'[^']*'/g, "''")).not.toMatch(/\b(insert|update|delete|alter|drop|create|grant|revoke|truncate)\b/i);
    for (const column of ["colonne", "six_reactions", "une_par_membre", "fermee_au_public"]) {
      expect(body).toContain(`as ${column}`);
      expect(VERIFICATION).toContain(`--   ${column} = true`);
    }
    expect(VERIFICATION).toContain("true | true | true | true");
    expect(VERIFICATION).toContain("elle répond false | false | true | true, sans erreur");
    // to_regclass : jamais d'erreur sur une base sans la table.
    expect(body).not.toContain("::regclass");
    expect(body).toContain("array['angry', 'heart', 'laugh', 'sad', 'thumbs', 'wow']");
    expect([...MESSAGE_REACTION_KINDS].sort()).toEqual(["angry", "heart", "laugh", "sad", "thumbs", "wow"]);
  });

  // 20 décembre 2026 : appliquée sur spotto-dev-2 (base de test, script migrer-dev et sa vérification, quatre « true ») ;
  // 27 décembre 2026 : appliquée en production par le fondateur.
  it("le registre la porte appliquée sur spotto-dev-2 puis en production (après 0044), avec sa vérification, et dit ce que fait le serveur sans elle", () => {
    expect(REGISTRY).toMatch(/^\| 0060 \| Réactions aux messages[^\n]*\| appliquée sur spotto-dev-2 \(20 déc\. 2026, avec `migrer-dev` et sa vérification : quatre `true`\) ; appliquée en production \(par le fondateur, après 0044[^\n]*\) \| 27 déc\. 2026 \|$/m);
    expect(REGISTRY).not.toMatch(/^\| 0060 \|[^\n]*à appliquer/m);
    expect(REGISTRY).toContain("| 0060 | le fichier de la migration lui-même (**après 0044**) | `supabase/verifications/0060-verification.sql` (une ligne, quatre `true`) |");
    expect(REGISTRY).toContain("Sans 0060, chacun peut toujours aimer un message (un cœur) : une autre réaction répond « indisponible », et l'app ne propose que « Aimer » (sonde du schéma, lib/messaging.ts).");
    expect(REGISTRY.match(/^\| 0060 \|/gm)).toHaveLength(2);
  });
});
