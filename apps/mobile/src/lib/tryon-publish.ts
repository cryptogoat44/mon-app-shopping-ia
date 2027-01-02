import type { Post } from "@monapp/shared-types";
import { t } from "../i18n";
import { tryonText } from "../i18n/tryon";
import { ApiError } from "./api-error";
import { errorKind, loadErrorMessage } from "./load-error";
import { photosOf } from "./post-extras";
import type { TryonPiece } from "./tryon-cabin";

// Publier un ou plusieurs essais dans son Fil (components/tryon-publish-sheet.tsx), sans écran.
// Logique pure, testée (tests/avis-fil.test.ts). Imports relatifs : fichier lu par vitest.

/** Une image d'essai et la pièce qu'elle montre. La cabine en publie une ; le miroir en donnera plusieurs. */
export interface TryonEntry {
  /** L'image telle que le serveur l'a rendue (« data: ») : elle repart à l'octet près. */
  image: string;
  piece: TryonPiece;
}

/** La légende d'une publication, partout dans l'app. */
export const POST_CAPTION_MAX = 280;

/** La bande « Image générée par IA » du serveur tient sur 5,5 % de la hauteur de l'image, en bas (lib/tryon/band.ts). Dans le
 * Fil, illisible à cette taille, elle passe entièrement sous le cadre, quelle que soit la forme de la photo ; l'app écrit alors
 * la mention elle-même, à la taille du texte et dans la langue de celui qui lit. Jamais les deux l'une sur l'autre. */
export const TRYON_BAND_OUT = 0.06;

/** Le cadre d'une image seule, 4:5 : une photo d'iPhone en hauteur (3:4) y tient tout entière, sa bande en moins. */
export const TRYON_PHOTO_RATIO = 4 / 5;

/** Une photo plus haute encore (un écran de téléphone) y paraît entière, le fond neutre sur les côtés : la pièce jugée est
 * peut-être le pantalon ou les chaussures. Plus large, elle remplit le cadre, et sa bande passe toujours dessous. */
export function tryonPhotoFit({ width, height }: { width: number; height: number }): "contain" | "cover" {
  return width / height > TRYON_PHOTO_RATIO * (1 - TRYON_BAND_OUT) ? "cover" : "contain";
}

/** Deux ou trois images se jugent d'un coup d'œil, côte à côte ; au-delà, le carrousel de toute publication. */
export function imagesSideBySide(count: number): boolean {
  return count === 2 || count === 3;
}

/** Ce qui est parti, et quand : de quoi reconnaître la publication si la réponse s'est perdue. */
export interface SentTryonPost {
  caption: string;
  ask: boolean;
  images: number;
  /** L'heure du téléphone à l'envoi (ms). */
  at: number;
}

/** Les mêmes images, dans le même ordre : le même essai, donc la même publication. */
export function sameImages(a: readonly TryonEntry[], b: readonly TryonEntry[]): boolean {
  return a.length === b.length && a.every(({ image }, index) => image === b[index]!.image);
}

/** L'envoi a pu réussir sans que l'app le sache : réseau coupé en route, serveur en panne après avoir écrit. Un refus du
 * serveur (400, 409, 422…) ou une session finie, eux, n'ont rien publié. */
export function mayHavePublished(error: unknown): boolean {
  const kind = errorKind(error);
  return kind === "offline" || kind === "slow" || kind === "server" || kind === "other";
}

/** Pourquoi la publication n'est pas partie : la phrase du serveur, sauf la sienne pour une image trop ancienne, qui parle
 * d'un envoi à un ami. */
export function publishErrorMessage(error: unknown): string {
  if (error instanceof ApiError && error.body?.error === "tryon_image_unknown") return tryonText.publish.imageUnknown;
  return loadErrorMessage(error, t.publish.error);
}

/** L'écart admis entre l'heure du téléphone et celle du serveur. */
const CLOCK_GAP_MS = 2 * 60_000;

/** Les publications dont l'app a eu la réponse : un autre essai, publié juste avant avec la même légende (la question
 * proposée est toujours la même), n'est pas celui dont la réponse s'est perdue. */
const confirmed = new Set<string>();

export function noteConfirmedPost(postId: string): void {
  confirmed.add(postId);
}

const words = (caption: string | null) => (caption ?? "").replace(/\s+/g, " ").trim();

/** Avant de renvoyer après un ou plusieurs envois sans réponse : l'un d'eux est-il déjà là ? La même légende (aux espaces
 * près), autant d'images (les pièces, elles, peuvent manquer), et pas plus vieille que cet envoi. */
export function publishedAlready(mine: readonly Post[], sent: readonly SentTryonPost[]): { post: Post; sent: SentTryonPost } | null {
  for (const one of sent) {
    const post = mine.find(
      (mienne) => mienne.tryon && !confirmed.has(mienne.id) && photosOf(mienne).length === one.images && words(mienne.caption) === words(one.caption) && Date.parse(mienne.createdAt) >= one.at - CLOCK_GAP_MS
    );
    if (post) return { post, sent: one };
  }
  return null;
}

/** Le texte ou la question ont changé depuis cet envoi. Une publication ne se récrit pas : la première version reste, et
 * l'app le dit au lieu de « Publié ». (La visibilité, elle, se change : components/tryon-publish-sheet.tsx.) */
export function rewordedSince(sent: SentTryonPost, now: Pick<SentTryonPost, "caption" | "ask">): boolean {
  return words(sent.caption) !== words(now.caption) || sent.ask !== now.ask;
}
