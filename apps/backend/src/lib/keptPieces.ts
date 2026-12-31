// Pièces déjà gardées par une personne (lot « Retrouver ses pièces ») : dans
// ses Envies (wishlist_items) ou dans son Vault (vault_items), reliées à une
// proposition du Spotter par product_match_id. Toujours filtré sur la
// personne : rien ne dit jamais ce que d'autres ont gardé.
import { WISHLIST_ITEMS_MAX } from "@monapp/shared-types";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { isListingPage } from "./listingPage.js";
import { linkIssue } from "./resultLinks.js";
import { chunks } from "./pagedReads.js";
import { wishAlertsReady } from "./wishAlertsSchema.js";

const KEPT_ROWS = z.array(z.object({ product_match_id: z.guid().nullable() }));

/** Parmi `matchIds`, les propositions que `userId` a déjà dans `table`.
 * « Gardée » et « Ajoutée au Vault » ne sont qu'un repère : lecture
 * impossible, aucun repère (journalisé) plutôt qu'un résultat en erreur ;
 * un second ajout au Vault reste de toute façon sans doublon (POST /api/vault). */
export async function keptMatchIds(
  fastify: FastifyInstance,
  table: "wishlist_items" | "vault_items",
  userId: string,
  matchIds: readonly string[]
): Promise<string[]> {
  const kept = new Set<string>();
  for (const part of chunks(matchIds)) {
    const { data, error } = await fastify.supabaseAdmin
      .from(table)
      .select("product_match_id")
      .eq("user_id", userId)
      .in("product_match_id", part);
    const rows = KEPT_ROWS.safeParse(data);
    if (error || !rows.success) {
      fastify.log.error({ error, table }, "Échec de lecture des pièces déjà gardées");
      return [];
    }
    for (const row of rows.data) if (row.product_match_id) kept.add(row.product_match_id);
  }
  return [...kept];
}

/** Ce que la personne a rangé, par proposition : gardée (Envies), gardée avec une alerte allumée, achetée (Mes achats). */
export interface OwnedPieces {
  kept: ReadonlySet<string>;
  alerted: ReadonlySet<string>;
  bought: ReadonlySet<string>;
}

export const NOTHING_OWNED: OwnedPieces = { kept: new Set(), alerted: new Set(), bought: new Set() };

/** Lignes lues au plus dans chaque table, les plus récentes d'abord : toutes les Envies d'un membre y tiennent. */
const OWNED_ROWS_MAX = WISHLIST_ITEMS_MAX;
const WISH_ROWS = z.array(z.object({ id: z.guid(), product_match_id: z.guid().nullable() }));
const WATCH_ROWS = z.array(z.object({ wishlist_item_id: z.guid(), notify_price_drop: z.boolean(), notify_restock: z.boolean() }));
const BOUGHT_ROWS = z.array(z.object({ wishlist_item_id: z.guid() }));

/** Les pièces rangées par la personne, pour les cases de l'historique (GET /api/searches ; retour du fondateur sur le
 * build 15, 29 décembre 2026 : la pièce gardée est celle de la case, avec une petite cloche). Lu sans attendre les
 * recherches : quatre petites lectures en même temps, quelques colonnes. L'alerte suit la règle de la cloche des Envies
 * (allumée, pièce pas encore achetée ; « Épuisé », caché, ne compte pas). Un repère, comme keptMatchIds : une lecture
 * impossible est journalisée et ne dit rien, l'historique s'affiche toujours. */
export async function readOwnedPieces(fastify: FastifyInstance, userId: string): Promise<OwnedPieces> {
  const db = fastify.supabaseAdmin;
  const read = async <T>(what: string, schema: z.ZodType<T[]>, query: PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> => {
    const { data, error } = await query;
    const rows = schema.safeParse(data);
    if (!error && rows.success) return rows.data;
    fastify.log.error({ error, table: what }, "Échec de lecture des pièces déjà gardées");
    return [];
  };
  const latest = (table: "wishlist_items" | "vault_items", columns: string) =>
    db.from(table).select(columns).eq("user_id", userId).not("product_match_id", "is", null).order("created_at", { ascending: false }).limit(OWNED_ROWS_MAX);
  const alerts = wishAlertsReady(fastify).then((ready) =>
    ready
      ? Promise.all([
          read("wish_watches", WATCH_ROWS, db.from("wish_watches").select("wishlist_item_id, notify_price_drop, notify_restock").eq("user_id", userId).limit(OWNED_ROWS_MAX)),
          read("wish_tracking", BOUGHT_ROWS, db.from("wish_tracking").select("wishlist_item_id").eq("user_id", userId).not("bought_on", "is", null).limit(OWNED_ROWS_MAX)),
        ])
      : ([[], []] as [z.infer<typeof WATCH_ROWS>, z.infer<typeof BOUGHT_ROWS>])
  );
  const [wishes, purchases, [watches, boughtElsewhere]] = await Promise.all([
    read("wishlist_items", WISH_ROWS, latest("wishlist_items", "id, product_match_id")),
    read("vault_items", KEPT_ROWS, latest("vault_items", "product_match_id")),
    alerts,
  ]);
  const bought = new Set(purchases.flatMap((row) => row.product_match_id ?? []));
  const silent = new Set(boughtElsewhere.map((row) => row.wishlist_item_id));
  const ringing = new Set(watches.filter((row) => (row.notify_price_drop || row.notify_restock) && !silent.has(row.wishlist_item_id)).map((row) => row.wishlist_item_id));
  const kept = new Set<string>();
  const alerted = new Set<string>();
  for (const { id, product_match_id: matchId } of wishes) {
    if (!matchId) continue;
    kept.add(matchId);
    if (ringing.has(id) && !bought.has(matchId)) alerted.add(matchId);
  }
  return { kept, alerted, bought };
}

/** La proposition d'une recherche montrée sur sa case (`rows` : celles encore montrées, par rang) : celle dont l'alerte est
 * allumée, sinon une gardée, sinon une achetée, sinon la première, une page de liste (lib/listingPage.ts) seulement faute de
 * vraie page, de même un lien vérifié et reconnu mauvais (lib/resultLinks.ts). L'app l'ouvre ensuite en grand. */
export function shownProposal<T extends { id: string; merchant_url: string }>(rows: readonly T[], owned: OwnedPieces): T | undefined {
  return rows.find((row) => owned.alerted.has(row.id)) ?? rows.find((row) => owned.kept.has(row.id)) ?? rows.find((row) => owned.bought.has(row.id)) ?? rows.find((row) => !isListingPage(row.merchant_url) && linkIssue(row.merchant_url) === null) ?? rows.find((row) => !isListingPage(row.merchant_url)) ?? rows[0];
}
