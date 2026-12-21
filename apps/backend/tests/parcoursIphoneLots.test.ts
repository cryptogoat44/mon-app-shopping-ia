import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import {
  COLONNES_0044,
  QUESTION_CITEE,
  colonnesAbsentes,
  memesColonnes,
  messagesConversation,
  messagesSpeciaux,
  type LigneMessage,
} from "../scripts/parcours-iphone/donnees-completes.js";

// Outil « preparer-complet » (scripts/parcours-iphone), recette du lot 8 au simulateur :
// - point 78 : la réponse citée et la carte d'une publication n'étaient jamais créées (« null value in column
//   shared_post »). supabase-js range un lot sous l'UNION des colonnes de ses lignes et met null dans celles qu'une
//   ligne n'a pas : la réponse, sans `shared_post`, recevait null dans cette colonne non nulle (migration 0044), et le
//   lot entier était refusé — tu, réduit à un avertissement « migration 0044 absente ? » ;
// - point 79 : la connexion attendait « Récemment spottées », sous le bas de l'écran de l'iPhone SE.
// Sans réseau ni base : la vraie requête de supabase-js est interceptée (fetch simulé), la base est imitée pour les
// seules règles en jeu (colonnes non nulles et contrôle du contenu des messages, 0044).

const MAINTENANT = new Date(2026, 11, 18, 14, 30, 0);
const CONVERSATION = "c0000000-0000-4000-8000-000000000001";
const PUBLICATION = "p0000000-0000-4000-8000-000000000001";
const LOUISE = "a0000000-0000-4000-8000-000000000001";
const CAMILLE = "a0000000-0000-4000-8000-000000000002";
const SCRIPTS = join(__dirname, "../scripts/parcours-iphone");
const source = (fichier: string) => readFileSync(join(SCRIPTS, fichier), "utf8");

const plan = messagesConversation(MAINTENANT);
const ids = plan.map((_, i) => `m${String(i).padStart(7, "0")}-0000-4000-8000-000000000000`);
const ligne = (i: number): LigneMessage => ({
  id: ids[i]!,
  conversation_id: CONVERSATION,
  sender_id: plan[i]!.auteur === "louise" ? LOUISE : CAMILLE,
  body: plan[i]!.texte,
  created_at: plan[i]!.date.toISOString(),
});

/** La requête que supabase-js envoie vraiment pour un lot (aucun réseau : fetch simulé). */
async function requeteInsert(lignes: object[]): Promise<{ colonnes: string[]; corps: Record<string, unknown>[] }> {
  let envoyee: { url: string; body: string } | null = null;
  const client = createClient("http://127.0.0.1:9", "cle-factice", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (entree: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
        envoyee = { url: entree instanceof Request ? entree.url : String(entree), body: String(init?.body ?? "") };
        return new Response(null, { status: 201 });
      },
    },
  });
  const { error } = await client.from("messages").insert(lignes);
  expect(error).toBeNull();
  const { url, body } = envoyee!;
  const colonnes = (new URL(url).searchParams.get("columns") ?? "").split(",").map((c) => c.replaceAll('"', ""));
  return { colonnes, corps: JSON.parse(body) as Record<string, unknown>[] };
}

/** Ce que la base range pour ce lot : chaque colonne nommée par `columns`, null quand la ligne ne l'a pas (PostgREST
 * sans « missing=default », ce que supabase-js envoie par défaut), puis les règles de 0044 sur messages. */
function commeLaBase(colonnes: string[], corps: Record<string, unknown>[]): string | null {
  for (const brute of corps) {
    const rangee = Object.fromEntries(colonnes.map((c) => [c, c in brute ? brute[c] : null]));
    if ("shared_post" in rangee && rangee.shared_post === null) return 'null value in column "shared_post" of relation "messages" violates not-null constraint';
    if (rangee.body === null && rangee.shared_post !== true) return 'new row for relation "messages" violates check constraint "messages_content_check"';
  }
  return null;
}

describe("point 78 : la réponse citée et la carte d'une publication sont rangées", () => {
  const speciaux = messagesSpeciaux(plan, ligne, ids, PUBLICATION);

  it("une réponse citée et une carte, chacune avec les trois colonnes de 0044 et sa vraie valeur", () => {
    expect(speciaux).toHaveLength(2);
    for (const rangee of speciaux) expect(Object.keys(rangee).sort()).toEqual([...Object.keys(ligne(0)), ...COLONNES_0044].sort());
    const reponse = speciaux.find((rangee) => rangee.reply_to_id !== null)!;
    expect(plan[ids.indexOf(reponse.reply_to_id!)]!.texte).toBe(QUESTION_CITEE);
    expect(reponse).toMatchObject({ post_id: null, shared_post: false });
    expect(typeof reponse.body).toBe("string");
    const carte = speciaux.find((rangee) => rangee.shared_post)!;
    expect(carte).toMatchObject({ reply_to_id: null, post_id: PUBLICATION, shared_post: true, body: null });
  });

  it("la vraie requête de supabase-js : aucune colonne laissée à null par erreur ; la base les accepte", async () => {
    const { colonnes, corps } = await requeteInsert(speciaux);
    expect(colonnes.sort()).toEqual(Object.keys(speciaux[0]!).sort());
    for (const rangee of corps) expect(typeof rangee.shared_post).toBe("boolean");
    expect(commeLaBase(colonnes, corps)).toBeNull();
  });

  it("refusé : les lignes d'avant, aux colonnes différentes (la panne de la recette, reproduite) ; la garde les arrête", async () => {
    const avant = plan
      .map((message, i) => ({ message, i }))
      .filter(({ message }) => message.repondA !== null || message.publication)
      .map(({ message, i }) => ({
        ...ligne(i),
        ...(message.repondA !== null ? { reply_to_id: ids[message.repondA]! } : {}),
        ...(message.publication ? { post_id: PUBLICATION, shared_post: true } : {}),
      }));
    const { colonnes, corps } = await requeteInsert(avant);
    expect(commeLaBase(colonnes, corps)).toMatch(/null value in column "shared_post"/);
    expect(() => memesColonnes(avant, "Réponse citée et carte de publication")).toThrow(/la ligne \d+ n'a pas les colonnes de la première/);
  });

  it("un message cité introuvable : erreur claire, jamais une ligne à moitié remplie", () => {
    expect(() => messagesSpeciaux(plan, ligne, ids.slice(0, 1), PUBLICATION)).toThrow(/Message cité introuvable/);
  });
});

describe("point 78 : chaque lot de l'outil, les mêmes colonnes ; une colonne absente n'est jamais confondue avec une valeur refusée", () => {
  it("memesColonnes : permis, un lot homogène (ordre des clés indifférent) ou vide ; refusé, une colonne de plus ou de moins", () => {
    expect(() => memesColonnes([], "Vide")).not.toThrow();
    expect(() => memesColonnes([{ a: 1, b: null }, { b: 2, a: 3 }], "Lot")).not.toThrow();
    expect(() => memesColonnes([{ a: 1 }, { a: 1, b: 2 }], "Lot")).toThrow("Lot : la ligne 2 n'a pas les colonnes de la première (a, b au lieu de a).");
    expect(() => memesColonnes([{ a: 1, b: 2 }, { a: 1 }], "Lot")).toThrow(/la ligne 2/);
  });

  it("colonnesAbsentes : seulement « colonne inconnue » (PGRST204, 42703) ; refusé : une valeur nulle refusée (23502)", () => {
    expect(colonnesAbsentes({ code: "PGRST204", message: "Could not find the 'shared_post' column of 'messages' in the schema cache" }, COLONNES_0044)).toEqual(["shared_post"]);
    expect(colonnesAbsentes({ code: "42703", message: 'column "in_stock" of relation "product_matches" does not exist' }, ["in_stock"])).toEqual(["in_stock"]);
    expect(colonnesAbsentes({ code: "23502", message: 'null value in column "shared_post" of relation "messages" violates not-null constraint' }, COLONNES_0044)).toEqual([]);
    expect(colonnesAbsentes({ message: "shared_post" }, COLONNES_0044)).toEqual([]);
  });

  it("chaque insertion de l'outil passe par la garde ; la panne de la réponse citée arrête l'outil (plus un simple avertissement)", () => {
    const complet = source("preparer-complet.ts");
    // Les seules insertions : dans insererLot et insererAvecRepli (gardés), et celle des messages spéciaux (gardée).
    expect(complet.match(/\.insert\(/g)).toHaveLength(4);
    expect(complet).toMatch(/async function insererLot\([^)]*\): Promise<void> \{\n  memesColonnes\(lignes, quoi\);/);
    expect(complet).toMatch(/async function insererAvecRepli\([^)]*\): Promise<void> \{\n  memesColonnes\(lignes, quoi\);/);
    expect(complet).toContain("const absentes = colonnesAbsentes(error, facultatives);");
    expect(complet).not.toContain("error.message.includes(colonne)");
    expect(complet).toContain("const speciaux = messagesSpeciaux(plan, ligne, ids, publicationId);\n  memesColonnes(speciaux, \"Réponse citée et carte de publication\");");
    expect(complet).toContain("if (absentes.length === 0) throw new Error(`Réponse citée et carte de publication impossibles : ${error.message}`);");
    expect(complet).not.toContain("migration 0044 absente ?");
    // Les acceptations des comptes de test (boite-a-outils.ts) : les mêmes colonnes à chaque ligne.
    const outils = source("boite-a-outils.ts");
    expect(outils).toContain('memesColonnes(lignes, "Acceptations du compte de test");');
    expect(outils).toContain('{ user_id: id, type: "analytics", granted_at: null, revoked_at: now, document_version: CONSENT_VERSIONS.analytics },');
  });
});

describe("point 79 : connectée, le haut de Spotter (jamais « Récemment spottées », sous le bas de l'écran de l'iPhone SE)", () => {
  const index = source("index.ts");
  const mobile = (fichier: string) => readFileSync(join(__dirname, "../../mobile/src", fichier), "utf8");

  it("le repère attendu après la connexion est la case « Photo » des tuiles du haut de Spotter", () => {
    // Recette du lot 9 : Maestro compare le nom lu en entier ; le repère l'entoure de « .* ».
    expect(index).toContain('const REPERE_SPOTTER = ".*Ajouter une photo.*";');
    expect(index).toContain('ACCUEIL: ".*Add a photo.*",');
    expect(index).toContain("Récemment spottées|.*Ajouter une photo.*|Nouveau mot de passe");
    expect(index).not.toMatch(/[|"]Ajouter une photo[|"]/);
    expect(index).toContain("async function connecter(o: Outils, compte: Compte, ecranConnecte = REPERE_SPOTTER): Promise<void> {");
    expect(index).toContain("ACCUEIL: REPERE_SPOTTER,");
    expect(index).not.toMatch(/ecranConnecte = "Récemment spottées"/);
    // « preparer » et « preparer-complet » se connectent sans repère à eux : celui du haut de Spotter.
    expect(index).toContain("await connecter(o, d.louise);");
    // Dans l'app : « Ajouter une photo » est le nom lu de la case « Photo », posée dans l'en-tête de Spotter, avant
    // l'historique (« Récemment spottées », qui vient après les tuiles, les captures et les plus spottées).
    expect(mobile("i18n/fr.ts")).toContain('addPhoto: "Ajouter une photo",');
    expect(mobile("components/spot-entry.tsx")).toContain("accessibilityLabel={`${t.spotter.tilePhoto}, ${t.spotter.addPhoto}`}");
    const spotter = mobile("app/(app)/(tabs)/index.tsx");
    const header = spotter.slice(spotter.indexOf("const header = ("));
    expect(header.indexOf("<EntryTiles")).toBeGreaterThan(-1);
    expect(header.indexOf("<LinkEntry")).toBeLessThan(header.indexOf("<EntryTiles"));
  });
});
