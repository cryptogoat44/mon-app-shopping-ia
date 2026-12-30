// Les annonces qui ne sont plus en ligne, vues sur ce téléphone : à la dernière ouverture, la boutique a renvoyé ailleurs
// que sur la page de la pièce (lib/shop-arrival.ts). Toutes les fiches qui montrent ce lien le savent aussitôt.
//
// - Une envie à soi : gardé sur ce téléphone (jamais envoyé au serveur ni aux statistiques), 200 au plus.
// - Tout le reste (une envie d'une amie, une pièce reçue) : le temps de la visite de l'app, rien d'écrit.
// - Rouverte et bien arrivée : l'annonce est de nouveau en ligne.
// Seule une empreinte du lien est gardée, jamais l'adresse : ce qui reste sur le téléphone ne dit rien des envies de
// personne. Logique pure, testée ; le stockage est passé en paramètre, et un stockage indisponible ne bloque rien.

export const GONE_LISTINGS_KEY = "spotto.annonces-retirees";
export const GONE_LISTINGS_MAX = 200;

export interface GoneListingsStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

/** Une empreinte courte du lien (53 bits), dans un seul sens : elle se compare, elle ne se relit pas. */
export function linkMark(link: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < link.length; i += 1) {
    const code = link.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/** Les empreintes gardées ; rien si le stockage est illisible. */
export function parseGoneListings(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const data: unknown = JSON.parse(raw);
    return Array.isArray(data) ? data.filter((mark): mark is string => typeof mark === "string" && /^[0-9a-z]{1,11}$/.test(mark)).slice(-GONE_LISTINGS_MAX) : [];
  } catch {
    return [];
  }
}

export interface GoneListings {
  /** L'annonce de ce lien n'est plus en ligne, à la dernière ouverture. */
  isGone(link: string): boolean;
  /** Ce qu'une ouverture a appris. `keep` : une envie à soi, gardée sur ce téléphone. */
  note(link: string, gone: boolean, keep: boolean): void;
  /** Prévenu à chaque changement ; la première écoute lit ce que le téléphone a gardé. */
  subscribe(listener: () => void): () => void;
}

export function createGoneListings(storage: GoneListingsStorage): GoneListings {
  const gone = new Set<string>();
  // Celles du téléphone, dans l'ordre où elles sont parties : la plus ancienne sort la première.
  let kept: string[] = [];
  const listeners = new Set<() => void>();
  const tell = () => listeners.forEach((listener) => listener());

  let loaded: Promise<void> | null = null;
  // Ce que cette visite a appris avant la fin de la lecture passe avant ce qui était gardé.
  const learned = new Set<string>();
  const load = (): Promise<void> => {
    loaded ??= storage
      .getItem(GONE_LISTINGS_KEY)
      .then(parseGoneListings, () => [])
      .then((marks) => {
        kept = marks;
        const unseen = marks.filter((mark) => !learned.has(mark));
        if (unseen.length === 0) return;
        unseen.forEach((mark) => gone.add(mark));
        tell();
      });
    return loaded;
  };

  let writing: Promise<unknown> = Promise.resolve();
  const save = (change: (marks: string[]) => string[]): void => {
    writing = writing
      .then(load)
      .then(() => {
        const next = change(kept);
        if (next.length === kept.length && next.every((mark, index) => mark === kept[index])) return;
        kept = next.slice(-GONE_LISTINGS_MAX);
        return storage.setItem(GONE_LISTINGS_KEY, JSON.stringify(kept));
      })
      // Stockage indisponible : la fiche le dit pour cette visite.
      .catch(() => {});
  };

  return {
    isGone: (link) => gone.has(linkMark(link)),
    note(link, isGone, keep) {
      const mark = linkMark(link);
      learned.add(mark);
      if (gone.has(mark) !== isGone) {
        if (isGone) gone.add(mark);
        else gone.delete(mark);
        tell();
      }
      if (isGone && keep) save((marks) => [...marks.filter((one) => one !== mark), mark]);
      // Revenue : oubliée, d'où que le lien ait été ouvert.
      else if (!isGone) save((marks) => marks.filter((one) => one !== mark));
    },
    subscribe(listener) {
      listeners.add(listener);
      void load();
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
