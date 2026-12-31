// Lectures complètes dans la base, sans troncature silencieuse (export RGPD,
// purge de l'historique des recherches). Deux limites de Supabase à contourner :
// - une requête renvoie au plus « Max rows » lignes (1 000 par défaut, réglable
//   dans le tableau de bord) : au-delà, la liste est coupée SANS erreur ;
// - une longue liste d'identifiants dans un filtre .in() allonge l'adresse de
//   la requête jusqu'à la faire refuser : on la découpe en paquets.
import { AsyncLocalStorage } from "node:async_hooks";

/** Taille des listes d'identifiants envoyées à la base (filtres .in()). */
export const ID_CHUNK_SIZE = 100;
/** Lignes demandées par page (la base peut en renvoyer moins : « Max rows »). */
export const PAGE_SIZE = 1000;

export function chunks<T>(items: readonly T[], size = ID_CHUNK_SIZE): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

// Lecture d'une page par lots d'identifiants (lot « vitesse du serveur »,
// 31 décembre 2026). Mesuré : au-delà d'environ 400 identifiants dans une même
// adresse, la requête est refusée après 7 s de nouveaux essais ; « Mes
// publications » perdait alors ses pièces et ses photos 2 à 5, et le fil d'un
// membre qui suit plus de 410 comptes répondait une erreur.

/** Identifiants par lot : environ 5 600 caractères d'adresse, loin de la limite. */
export const ID_BATCH_SIZE = 150;
/** Lots d'UNE liste lus en même temps au plus. Une page de publications lit une
 * dizaine de listes à la fois : leur limite commune est celle de sharingReads. */
const BATCHES_AT_ONCE = 4;
/** Lectures par lots en même temps, au plus, pour une demande entière (sharingReads). */
export const SHARED_READS_AT_ONCE = 12;

/** Les places que se partagent les listes d'une même demande, dans l'ordre d'arrivée. */
class ReadPlaces {
  private free = SHARED_READS_AT_ONCE;
  private readonly waiting: { cost: number; start: () => void }[] = [];

  async take<T>(cost: number, read: () => PromiseLike<T>): Promise<T> {
    // Un lot plus gros que la limite attend d'être seul : jamais bloqué pour toujours.
    const places = Math.min(cost, SHARED_READS_AT_ONCE);
    await new Promise<void>((start) => {
      this.waiting.push({ cost: places, start });
      this.next();
    });
    try {
      return await read();
    } finally {
      this.free += places;
      this.next();
    }
  }

  private next(): void {
    for (let first = this.waiting[0]; first && first.cost <= this.free; first = this.waiting[0]) {
      this.waiting.shift();
      this.free -= first.cost;
      first.start();
    }
  }
}

const shared = new AsyncLocalStorage<ReadPlaces | undefined>();

/** Toutes les longues listes lues par `work` se partagent les mêmes places (31
 * décembre 2026) : la base sert aussi les autres membres, un très gros compte ne
 * l'occupe pas à lui seul. Mesuré sur « Mes publications » : 45 lectures en même
 * temps pour 1 000 publications, sans cette limite. Une liste d'un seul lot n'attend
 * jamais : une page ordinaire ne change pas. */
export function sharingReads<T>(work: () => Promise<T>): Promise<T> {
  return shared.run(new ReadPlaces(), work);
}

/** La réponse d'une lecture Supabase : des lignes, ou une erreur. */
export interface RowsRead<Row> {
  data: Row[] | null;
  error: { code?: string; message?: string } | null;
}

/** Lit chaque lot avec `readLot` et rend leurs lignes bout à bout, dans l'ordre
 * des lots. Tout ou rien : un seul lot en échec, et c'est SON erreur qui est
 * rendue, jamais une liste partielle présentée comme complète. `cost` : combien
 * de lectures `readLot` fait en même temps pour un lot. */
export async function readBatches<Lot, Row>(lots: readonly Lot[], readLot: (lot: Lot, index: number) => PromiseLike<RowsRead<Row>>, cost = 1): Promise<RowsRead<Row>> {
  const places = lots.length > 1 ? shared.getStore() : undefined;
  // Une lecture qui a sa place n'en redemande jamais une seconde (elle pourrait s'attendre elle-même).
  const read = (lot: Lot, index: number) => (places ? places.take(cost, () => shared.run(undefined, async () => readLot(lot, index))) : readLot(lot, index));
  const data: Row[] = [];
  let index = 0;
  for (const together of chunks(lots, BATCHES_AT_ONCE)) {
    const first = index;
    index += together.length;
    for (const answer of await Promise.all(together.map((lot, offset) => read(lot, first + offset)))) {
      if (answer.error) return { data: null, error: answer.error };
      data.push(...(answer.data ?? []));
    }
  }
  return { data, error: null };
}

/** Les lignes de ces identifiants (filtre .in()), par lots de `size` : la même
 * réponse qu'une seule requête, quel que soit leur nombre. Aucun identifiant :
 * aucune lecture. L'ordre demandé à la base vaut à l'intérieur d'un lot : les
 * lignes d'un même identifiant restent donc dans cet ordre. Plusieurs lignes
 * par identifiant : choisir `size` pour qu'un lot tienne en 1 000 lignes. */
export function readByIds<Row>(ids: readonly string[], read: (part: string[]) => PromiseLike<RowsRead<Row>>, size = ID_BATCH_SIZE, cost = 1): Promise<RowsRead<Row>> {
  return readBatches(chunks(ids, size), (part) => read(part), cost);
}

/** Lecture impossible, ou incomplète : jamais une liste partielle présentée
 * comme complète. */
export class IncompleteReadError extends Error {}

export interface PageResult {
  data: unknown[] | null;
  error: unknown;
  count?: number | null;
}

/** Ce dont readAll a besoin d'une requête Supabase (ou d'une fausse requête
 * dans les tests) : un tri, puis une plage de lignes. */
export interface PagedQuery {
  order(column: string, options: { ascending: boolean }): PagedQuery;
  range(from: number, to: number): PromiseLike<PageResult>;
}

/** Lit TOUTES les lignes d'une requête, page après page.
 * - `makeQuery` fabrique une requête neuve à chaque page, demandée avec
 *   `{ count: "exact" }` : la base renvoie alors le nombre total de lignes.
 * - `orderBy` doit donner un ordre total et stable (finir par la clé
 *   primaire) : sans lui, une ligne pourrait être lue deux fois ou sautée
 *   d'une page à l'autre.
 * Une page plus courte que demandé n'est PAS la fin (« Max rows » peut être
 * plus petit que PAGE_SIZE) : on continue tant qu'il manque des lignes, et on
 * s'arrête sur une page vide. Total différent à l'arrivée, ou modifié pendant
 * la lecture : erreur (l'appelant réessaiera), jamais une liste tronquée. */
export async function readAll<T = Record<string, unknown>>(
  what: string,
  makeQuery: () => PagedQuery,
  orderBy: readonly string[],
  pageSize = PAGE_SIZE
): Promise<T[]> {
  const rows: T[] = [];
  let expected: number | null = null;
  for (;;) {
    let query = makeQuery();
    for (const column of orderBy) query = query.order(column, { ascending: true });
    const { data, error, count } = await query.range(rows.length, rows.length + pageSize - 1);
    if (error) throw new IncompleteReadError(`${what} : lecture impossible`);
    if (typeof count !== "number") throw new IncompleteReadError(`${what} : nombre total de lignes inconnu`);
    if (expected === null) expected = count;
    else if (count !== expected) throw new IncompleteReadError(`${what} : données modifiées pendant la lecture`);
    const page = data ?? [];
    if (page.length === 0) break;
    rows.push(...(page as T[]));
    if (rows.length >= expected) break;
  }
  if (rows.length !== expected) throw new IncompleteReadError(`${what} : ${rows.length} lignes lues sur ${expected}`);
  return rows;
}
