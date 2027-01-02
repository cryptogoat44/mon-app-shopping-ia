// Fluidité (30 décembre 2026, demande du fondateur : « il y a encore des endroits… pas assez fluides ») : toucher une
// publication, une envie, une pièce, un profil ou une conversation montrait d'abord un écran d'attente, le temps d'un aller-retour
// avec le serveur, alors que l'app avait déjà ce qu'il fallait. Ce qui a été lu ou montré pendant cette session reste en
// mémoire : l'écran s'ouvre avec, et se relit sans bruit derrière (la réponse du serveur fait toujours foi).
// Mêmes règles que les Envies gardées (lib/wishlist-cache.ts) : un seul compte à la fois (un autre compte sur ce téléphone ne
// retrouve jamais rien du précédent), et rien n'est écrit sur l'appareil.
// Logique pure, testée ; aucun import de React Native.
import type { ChatMessage, ConversationsPage, ConversationThread, Post, PostAuthor, SharedCollectionSummary, UserProfile, VaultItem, VaultItemDetail, WishlistItemDetail } from "@monapp/shared-types";
import type { Piece } from "../api/types";

export interface KnownContent<T> {
  /** Ce qui est gardé de cet élément pour ce compte ; null : rien. */
  get(owner: string | null | undefined, id: string | null | undefined): T | null;
  keep(owner: string | null | undefined, id: string | null | undefined, value: T): void;
  /** Introuvable ou supprimé : oublié. */
  forget(id: string | null | undefined): void;
  clear(): void;
}

/** Une petite mémoire : les `max` derniers éléments d'UN compte. */
export function createKnownContent<T>(max: number): KnownContent<T> {
  let account: string | null = null;
  const values = new Map<string, T>();
  return {
    get: (owner, id) => (owner && id && owner === account ? (values.get(id) ?? null) : null),
    keep(owner, id, value) {
      if (!owner || !id) return;
      if (owner !== account) {
        values.clear();
        account = owner;
      }
      values.delete(id);
      values.set(id, value);
      if (values.size > max) values.delete(values.keys().next().value!);
    },
    forget(id) {
      if (id) values.delete(id);
    },
    clear: () => values.clear(),
  };
}

/** Ce que la grille montre d'une envie. */
export type WishPreview = Pick<WishlistItemDetail, "id" | "title" | "imageUrl" | "imageHdUrl" | "edgeColor" | "priceMin" | "currency" | "merchantName">;

/** Les publications touchées ou ouvertes. */
export const knownPosts = createKnownContent<Post>(30);
/** Une envie de la grille : sa fiche s'ouvre sur sa photo, son nom et son prix ; déjà ouverte, sur la fiche entière. */
export const knownWishes = createKnownContent<WishPreview | WishlistItemDetail>(30);
/** Une pièce de Mes achats, de même. */
export const knownVaultItems = createKnownContent<VaultItem | VaultItemDetail>(30);
/** Le profil d'un autre membre déjà ouvert, avec le début de sa grille. */
export const knownProfiles = createKnownContent<{ profile: UserProfile; posts: Post[]; pinnedIds: ReadonlySet<string>; nextCursor: string | null }>(10);
/** Les collections d'un ami, telles que son profil les a montrées (essai du build 17, 1er janvier 2027 : elles arrivaient après le
 * profil et poussaient sa grille). `followed` : suivi ou non à cette lecture ; `fresh` : lues à l'instant avec le profil, à ne pas
 * redemander. */
export const knownFriendCollections = createKnownContent<{ list: SharedCollectionSummary[]; followed: string; fresh: boolean }>(10);
/** Le membre d'une conversation touchée dans la liste : l'en-tête s'ouvre avec son nom et sa photo. */
export const knownPeople = createKnownContent<PostAuthor>(60);
/** La liste des conversations (une seule), lue d'avance (lib/prepared-messages.ts) ou déjà montrée. */
export const knownInbox = createKnownContent<ConversationsPage>(1);
/** Une conversation déjà ouverte, ou lue d'avance : ses derniers messages. */
export const knownThreads = createKnownContent<{ thread: ConversationThread; messages: ChatMessage[] }>(20);

/** Une lecture partie avec un écran, que la partie de l'écran concernée reprend une seule fois si elle n'est pas encore arrivée : jamais
 * deux demandes pour la même chose. Essai du build 17 (1er janvier 2027) : arrivée trop tard pour le profil d'un ami, la liste de ses
 * collections était jetée, puis redemandée. */
export interface StartedReading<T> {
  start(owner: string | null | undefined, id: string, reading: Promise<T>): Promise<T>;
  take(owner: string | null | undefined, id: string): Promise<T> | null;
  drop(): void;
}

/** Plus vieille que cela, elle ne vaut plus : on redemande. */
const STARTED_READING_MS = 15_000;

export function createStartedReading<T>(now: () => number = Date.now): StartedReading<T> {
  let started: { owner: string; id: string; reading: Promise<T>; at: number } | null = null;
  return {
    start(owner, id, reading) {
      started = owner ? { owner, id, reading, at: now() } : null;
      // En échec : oubliée, celle qui la voulait redemande.
      reading.catch(() => {
        if (started?.reading === reading) started = null;
      });
      return reading;
    },
    take(owner, id) {
      if (!started || started.owner !== owner || started.id !== id) return null;
      const { reading, at } = started;
      started = null;
      return now() - at < STARTED_READING_MS ? reading : null;
    },
    drop() {
      started = null;
    },
  };
}

export const startedFriendCollections = createStartedReading<SharedCollectionSummary[]>();

/** Une lecture qui complète un écran : sa réponse si elle arrive dans ce délai, sinon null (l'écran n'attend pas davantage, et se
 * complète après) ; un échec aussi. */
export function withinTime<T>(reading: Promise<T>, waitMs: number): Promise<T | null> {
  return new Promise((resolve) => {
    const late = setTimeout(() => resolve(null), waitMs);
    const end = (value: T | null) => {
      clearTimeout(late);
      resolve(value);
    };
    reading.then(end, () => end(null));
  });
}

let forgotten = 0;
/** Combien de fois tout a été oublié : une lecture partie avant ne se garde plus après. */
export const timesForgotten = (): number => forgotten;

/** Un membre vient d'être bloqué : tout est oublié (son profil, ses publications, ses messages), sans chercher ce qui le
 * concerne ; le prochain écran se relit, comme avant. */
export function forgetKnownContent(): void {
  forgotten += 1;
  for (const known of [knownPosts, knownWishes, knownVaultItems, knownProfiles, knownFriendCollections, knownPeople, knownInbox, knownThreads]) known.clear();
  startedFriendCollections.drop();
}

/** Une envie telle que la grille la montre (components/wishlist-panel.tsx), pour ouvrir sa fiche. */
export function wishPreviewOf(piece: Pick<Piece, "id" | "name" | "imageUrl" | "imageHdUrl" | "edgeColor" | "priceFrom" | "currency" | "merchantName">): WishPreview {
  return {
    id: piece.id,
    title: piece.name,
    imageUrl: piece.imageUrl ?? "",
    imageHdUrl: piece.imageHdUrl ?? null,
    edgeColor: piece.edgeColor ?? undefined,
    priceMin: piece.priceFrom ?? null,
    currency: piece.currency ?? null,
    merchantName: piece.merchantName ?? null,
  };
}

/** La fiche entière (publication liée, « achetée » comprises), ou seulement ce que montrait la grille ? */
export const isWishDetail = (wish: WishPreview | WishlistItemDetail | null): wish is WishlistItemDetail => wish !== null && "sharedPost" in wish;
export const isVaultDetail = (item: VaultItem | VaultItemDetail | null): item is VaultItemDetail => item !== null && "sharedPost" in item;

/** Combien de messages une conversation gardée rouvre d'emblée (les plus anciens se remontent comme d'habitude). */
export const KNOWN_MESSAGES = 40;

/** Ce qui est gardé d'une conversation : sa fin seulement. */
export function threadToKeep(thread: ConversationThread, messages: ChatMessage[]): { thread: ConversationThread; messages: ChatMessage[] } {
  if (messages.length <= KNOWN_MESSAGES) return { thread, messages };
  return { thread: { ...thread, hasOlder: true }, messages: messages.slice(-KNOWN_MESSAGES) };
}

/** Une conversation relue (à l'ouverture, au retour sur l'écran) : `page`, ses derniers messages, fusionnée avec ce qui est
 * affiché. Les messages plus anciens déjà remontés restent (avant, ils étaient perdus au retour d'un profil) ; ceux qui sont
 * arrivés PENDANT la lecture aussi (`before` : ce qui était affiché à son départ) ; ceux de la page prennent leur état frais,
 * sans changer d'objet quand rien n'a bougé. `keepOlder` faux : on ne sait pas depuis quand les plus anciens sont affichés
 * (conversation rouverte de mémoire), ils sont relus avec « messages précédents ». `keptOlder` : il en reste d'affichés. */
export function messagesAfterReload(current: readonly ChatMessage[], page: readonly ChatMessage[], { before: shownBefore, keepOlder }: { before: readonly ChatMessage[]; keepOlder: boolean }): { messages: ChatMessage[]; keptOlder: boolean } {
  if (current.length === 0) return { messages: [...page], keptOlder: false };
  const before = new Map(current.map((message) => [message.id, message]));
  const read = new Set(page.map((message) => message.id));
  const fresh = page.map((message) => {
    const old = before.get(message.id);
    return old && JSON.stringify(old) === JSON.stringify(message) ? old : message;
  });
  const firstAt = page.length === 0 ? -1 : current.findIndex((message) => message.id === page[0]!.id);
  const older = keepOlder && firstAt > 0 ? current.slice(0, firstAt) : [];
  const known = new Set(shownBefore.map((message) => message.id));
  const newer = current.filter((message) => !read.has(message.id) && !known.has(message.id));
  const messages = [...older, ...fresh, ...newer];
  const same = messages.length === current.length && messages.every((message, index) => message === current[index]);
  return { messages: same ? (current as ChatMessage[]) : messages, keptOlder: older.length > 0 };
}
