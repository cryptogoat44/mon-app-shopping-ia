import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Effacer l'historique (migration FACULTATIVE 0059) : ce que le FICHIER de la
// migration doit garantir, vérifié sans base. Son passage (refus clair sans
// la table des recherches, deux fois de suite, ligne d'avant laissée vide,
// compte du mois inchangé après un effacement, vérification « false | false |
// true » avant, « true | true | true » après, « true | true | false » après un
// effacement, retour en arrière puis de nouveau) a été essayé le 30 novembre
// 2026 sur une base PostgreSQL 16 locale et jetable (jamais Supabase). Sur la
// vraie base de développement : effacerHistoriqueBase.test.ts (sauté sans 0059).

const SQL = readFileSync(join(__dirname, "../supabase/migrations/0059_effacer_historique.sql"), "utf8");
const VERIFICATION = readFileSync(join(__dirname, "../supabase/verifications/0059-verification.sql"), "utf8");
const REGISTRY = readFileSync(join(__dirname, "../supabase/REGISTRE-MIGRATIONS.md"), "utf8");
const statements = (sql: string) =>
  sql
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("--"))
    .join("\n");
const STATEMENTS = statements(SQL);

describe("0059 : une seule colonne vide sur les recherches", () => {
  it("permis : une date vide par défaut, rejouable, gardée par la présence de 0001, puis le rechargement du schéma ; l'en-tête dit pourquoi et ce que fait le serveur sans elle", () => {
    expect(SQL).toMatch(/^-- 0059 \(lot « effacer l'historique »/);
    for (const words of ["serpapi_quota_v2", "Facultative pour le serveur", "lib/searchErase.ts", "spotto-dev-2", "Rejouable sans effet", "Retour en arrière"]) expect(SQL, words).toContain(words);
    expect(STATEMENTS).toContain("if to_regclass('public.product_searches') is null then");
    expect(STATEMENTS).toContain("raise exception '0059 demande la migration 0001");
    expect(STATEMENTS.match(/^alter table .+$/gm)).toEqual(["alter table product_searches"]);
    expect(STATEMENTS).toContain("add column if not exists erased_at timestamptz;");
    expect(STATEMENTS.trimEnd().endsWith("notify pgrst, 'reload schema';")).toBe(true);
  });

  it("refusé : aucune donnée supprimée ni modifiée, aucune autre table, fonction, index ni valeur d'office ; le retour en arrière ne retire que la colonne", () => {
    expect(STATEMENTS).not.toMatch(/\b(delete from|update |truncate|drop table|drop column|insert into)\b/i);
    expect(STATEMENTS).not.toMatch(/create (or replace )?(trigger|function|table|policy)|create (unique )?index|security definer|^\s*(grant|revoke)\b|\bdefault\b|\bnot null\b/im);
    expect(SQL.slice(SQL.indexOf("-- Retour en arrière")).match(/^--   .+$/gm)).toEqual(["--   alter table product_searches drop column if exists erased_at;"]);
  });
});

describe("0059 : vérification et registre", () => {
  it("la vérification est en lecture seule et rend trois colonnes, chacune expliquée", () => {
    const body = statements(VERIFICATION);
    expect(body.trimStart().startsWith("select")).toBe(true);
    expect(body.replace(/'[^']*'/g, "''")).not.toMatch(/\b(insert|update|delete|alter|drop|create|grant|revoke|truncate)\b/i);
    for (const column of ["colonne", "vide_par_defaut", "aucune_effacee"]) {
      expect(body).toContain(`as ${column}`);
      expect(VERIFICATION).toContain(`--   ${column} = true`);
    }
  });

  it("le registre la porte « appliquée en production » le 2 déc. 2026 (lot juridique du build 6), avec sa vérification, et dit ce que fait le serveur sans elle", () => {
    expect(REGISTRY).toMatch(/^\| 0059 \| Effacer l'historique[^\n]*\| appliquée en production \([^\n]*trois `true`\) \| 2 déc\. 2026 \|$/m);
    expect(REGISTRY).not.toMatch(/^\| 0059 \| Effacer l'historique[^\n]*\*\*à appliquer\*\*/m);
    expect(REGISTRY).toContain("| 0059 | le fichier de la migration lui-même | `supabase/verifications/0059-verification.sql`");
    expect(REGISTRY).toContain("Sans 0059, aucune recherche ne peut être effacée");
  });
});
