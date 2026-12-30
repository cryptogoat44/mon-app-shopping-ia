// Où ranger une pièce achetée (30 décembre 2026, demande du fondateur : « je
// ne comprends pas pourquoi on doit sélectionner des catégories après »).
// L'app ne demande plus rien : le serveur lit la catégorie dans le titre de la
// proposition, puis, s'il ne nomme aucune pièce (« Nike Dunk Low »), dans ceux
// des autres propositions de la même recherche. Dans le doute : « Autre ». Le
// membre la change quand il veut, sur la fiche de la pièce (« Modifier »).
// Aucun appel extérieur ; une lecture impossible n'empêche jamais l'ajout.
import type { FastifyBaseLogger, FastifyInstance } from "fastify";
import { z } from "zod";
import type { VaultCategory } from "@monapp/shared-types";
import { MOTS_MAISON } from "../listes/motsMaison.js";
import { categoryOf } from "./usageStats/pieceFacts.js";
import { wordsOf } from "./wordSort.js";

/** Les catégories des tendances (pieceFacts.ts) qui ne sont pas des vêtements. */
const NOT_CLOTHING: Readonly<Record<string, VaultCategory>> = {
  Chaussures: "shoes",
  Sacs: "bags",
  Bagages: "bags",
  "Petite maroquinerie": "accessories",
  Ceintures: "accessories",
  "Écharpes et foulards": "accessories",
  "Chapeaux, casquettes et bonnets": "accessories",
  Lunettes: "accessories",
  Montres: "watches",
  Bijoux: "accessories",
  Gants: "accessories",
};

/** Au moins deux titres d'accord, et plus de la moitié de ceux qui disent quelque chose. */
const VOTES_MIN = 2;
const TITLES_MAX = 60;

const isHomeWord = (word: string) => MOTS_MAISON.has(word) || (/[sx]$/.test(word) && MOTS_MAISON.has(word.slice(0, -1)));

/** La catégorie que nomme ce titre ; null : il n'en nomme aucune. */
export function vaultCategoryOf(title: string): VaultCategory | null {
  const worn = categoryOf(title);
  if (worn !== null) return NOT_CLOTHING[worn] ?? "clothing";
  return wordsOf(title).some(isHomeWord) ? "home" : null;
}

/** Celle de la pièce : son titre, sinon l'avis des autres titres de la recherche, sinon « Autre ». */
export function chooseVaultCategory(title: string, others: readonly string[]): VaultCategory {
  const own = vaultCategoryOf(title);
  if (own !== null) return own;
  const votes = new Map<VaultCategory, number>();
  let voters = 0;
  for (const other of others) {
    const category = vaultCategoryOf(other);
    if (category === null) continue;
    voters += 1;
    votes.set(category, (votes.get(category) ?? 0) + 1);
  }
  for (const [category, count] of votes) if (count >= VOTES_MIN && count * 2 > voters) return category;
  return "other";
}

const MATCH_ROW = z.object({ search_id: z.guid(), product_name: z.string() });
const TITLES = z.array(z.object({ product_name: z.string() }));

/** Pour la proposition `matchId`, déjà vérifiée comme étant celle du membre (lib/ownMatches.ts). */
export async function guessVaultCategory(fastify: Pick<FastifyInstance, "supabaseAdmin">, log: FastifyBaseLogger, matchId: string): Promise<VaultCategory> {
  const db = fastify.supabaseAdmin;
  const read = await db.from("product_matches").select("search_id, product_name").eq("id", matchId).maybeSingle();
  const match = MATCH_ROW.safeParse(read.data);
  if (read.error || !match.success) {
    log.warn({ code: read.error?.code ?? null }, "Catégorie d'un achat : titre illisible, rangé dans « Autre »");
    return "other";
  }
  const own = vaultCategoryOf(match.data.product_name);
  if (own !== null) return own;
  const { data, error } = await db.from("product_matches").select("product_name").eq("search_id", match.data.search_id).limit(TITLES_MAX);
  const titles = TITLES.safeParse(data);
  if (error || !titles.success) {
    log.warn({ code: error?.code ?? null }, "Catégorie d'un achat : autres titres illisibles, rangé dans « Autre »");
    return "other";
  }
  return chooseVaultCategory(match.data.product_name, titles.data.map((row) => row.product_name));
}
