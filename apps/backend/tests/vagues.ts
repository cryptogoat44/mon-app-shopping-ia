// Compte les « vagues » d'une route (lot « vitesse du serveur », 31 décembre
// 2026) : combien de fois elle attend la base, l'une après l'autre. Des
// lectures lancées ensemble ne font qu'une vague ; une lecture qui part après la
// réponse d'une autre en ouvre une nouvelle. C'est ce nombre, pas celui des
// lectures, qui fait la durée d'une réponse. Autour de la fausse base en
// mémoire (tests/fakeSupabase.ts) ; aucune mesure de temps, donc rien
// d'instable : une vague s'ouvre à sa première lecture et répond quand plus
// aucune autre ne part.
type AnyRecord = Record<string, unknown>;

/** Ce qui envoie la requête : le reste ne fait que la composer. */
const SENDS = new Set(["then", "single", "maybeSingle", "range"]);

interface Database {
  from: (table: string) => unknown;
  rpc: (fn: string, args?: AnyRecord) => Promise<unknown>;
}

/** La même base, où chaque envoi passe par `around` (la table, puis de quoi envoyer). */
function aroundReads<Db extends Database>(db: Db, around: <T>(table: string, send: () => Promise<T>) => Promise<T>): Db {
  const wrap = (table: string, chain: object): object =>
    new Proxy(chain, {
      get(target, key) {
        const value = (target as AnyRecord)[key as string];
        if (typeof value !== "function") return value;
        if (key === "then") {
          return (resolve: (answer: unknown) => unknown, reject?: (reason: unknown) => unknown) => around(table, () => new Promise((done, fail) => value.call(target, done, fail))).then(resolve, reject);
        }
        if (SENDS.has(key as string)) return (...args: unknown[]) => around(table, async () => value.apply(target, args));
        return (...args: unknown[]) => {
          const next = value.apply(target, args) as object;
          return next === target ? wrap(table, target) : next;
        };
      },
    });
  return { ...db, from: (table: string) => wrap(table, db.from(table) as object), rpc: (fn: string, args?: AnyRecord) => around(fn, () => db.rpc(fn, args)) };
}

export function inWaves<Db extends Database>(db: Db) {
  /** Les tables lues, vague par vague. */
  const waves: string[][] = [];
  let open: Promise<void> | null = null;

  /** Attend la fin de la vague en cours (en ouvre une s'il n'y en a pas). */
  const wave = (table: string): Promise<void> => {
    if (!open) {
      waves.push([]);
      // Deux tours de la boucle d'événements : tout ce qui part sans attendre la base est déjà parti.
      open = new Promise((resolve) => setImmediate(() => setImmediate(() => ((open = null), resolve()))));
    }
    waves.at(-1)!.push(table);
    return open;
  };

  return { waves, reset: () => void waves.splice(0), db: aroundReads(db, (table, send) => wave(table).then(send)) };
}

/** Combien de lectures la base a eues en même temps, au plus. Chacune dure deux
 * tours de la boucle d'événements : toutes celles qui partent ensemble se croisent. */
export function atOnce<Db extends Database>(db: Db) {
  const reads = { now: 0, most: 0, total: 0 };
  const counted = aroundReads(db, async (_table, send) => {
    reads.total += 1;
    reads.most = Math.max(reads.most, ++reads.now);
    await new Promise<void>((resolve) => setImmediate(() => setImmediate(() => resolve())));
    try {
      return await send();
    } finally {
      reads.now -= 1;
    }
  });
  return { reads, reset: () => void Object.assign(reads, { most: 0, total: 0 }), db: counted };
}
