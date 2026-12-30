// La cabine de l'essayage dans l'app (croquis validés par le fondateur le 30 décembre 2026) : ce que chaque vue écrit,
// sans écran. Les étapes et les refus du serveur sont ceux du site (lib/tryon-flow.ts) ; ici, seulement la forme que
// prend un essai qui n'aboutit pas, les essais restants, la date de retour et la taille du cadre.
// Logique pure, testée (tests/tryon-cabin.test.ts). Imports relatifs : fichier lu par vitest.
import type { TryonStatus } from "@monapp/shared-types";
import { t } from "../i18n";
import { tryonText } from "../i18n/tryon";
import { linkToShare, type MerchantLinks } from "./affiliate-link";
import type { Locale } from "./preferences";
import type { PhotoRefusal } from "./tryon-photo-rules";
import { failureView, hasTriesLeft, type TryonFailure } from "./tryon-flow";

/** Ce que propose l'écran d'un essai qui n'a pas abouti : une autre photo, le même essai, ou fermer (la pièce ne s'y prête pas). */
export type FailureAction = "photo" | "retry" | "close";

export interface CabinFailure {
  title: string;
  message: string;
  /** La ligne sous le bouton (« Cet essai n'a pas été compté. »), quand le message ne le dit pas déjà. */
  note: string | null;
  action: FailureAction;
}

/** La photo est en cause : la même phrase courte, une autre photo. */
const PHOTO_CODES: ReadonlySet<string> = new Set(["tryon_pose_not_detected", "tryon_photo_invalid"]);
/** Une autre photo peut suffire ; le message du serveur l'explique. */
const OTHER_PHOTO_CODES: ReadonlySet<string> = new Set(["tryon_image_unreadable", "tryon_moderation_blocked", "file_too_large"]);
/** Cette pièce ne s'essaie pas : ni une autre photo ni un autre essai n'y changeraient rien. */
const PIECE_CODES: ReadonlySet<string> = new Set(["tryon_item_not_found", "tryon_item_not_eligible", "tryon_item_not_wearable"]);

/** Plus d'essai (l'écran « Vos essais reviennent le… », jamais celui d'un échec). */
export function isQuotaFailure(failure: TryonFailure): boolean {
  return failure.kind === "server" && failure.code === "tryon_quota_exhausted";
}

export function cabinFailure(failure: TryonFailure, status: TryonStatus, locale: Locale): CabinFailure {
  const code = failure.kind === "server" ? failure.code : "";
  if (PHOTO_CODES.has(code)) return { title: tryonText.cabin.photoFailedTitle, message: tryonText.cabin.photoFailedBody, note: tryonText.cabin.notCounted, action: "photo" };
  const { message } = failureView(failure, status, locale);
  const action: FailureAction = OTHER_PHOTO_CODES.has(code) ? "photo" : PIECE_CODES.has(code) ? "close" : "retry";
  return { title: tryonText.cabin.failedTitle, message, note: null, action };
}

/** « 5 restants », les essais offerts compris ; rien sans limite, ou essayage éteint. */
export function triesLeftText(status: TryonStatus): string | null {
  if (!status.enabled || status.remaining.monthlyLimit === null) return null;
  return tryonText.cabin.left(status.remaining.free + status.remaining.bonus);
}

/** Plus un seul essai. */
export function outOfTries(status: TryonStatus): boolean {
  return status.enabled && !hasTriesLeft(status.remaining);
}

/** La pièce essayée, telle que sa fiche la montre. */
export interface TryonPiece {
  name: string;
  imageHdUrl: string | null | undefined;
  imageUrl: string;
  /** Le prix écrit sur la fiche, ou null. */
  price: string | null;
  shop: string | null;
  /** Le lien qui part avec l'image : toujours celui de la boutique (lib/affiliate-link.ts, linkToShare). */
  link: string | null;
  affiliate: boolean;
}

export function pieceToTry(piece: Omit<TryonPiece, "link" | "affiliate">, links: MerchantLinks): TryonPiece {
  const link = linkToShare(links);
  return { ...piece, link: link.url, affiliate: link.affiliate };
}

/** Le cadre d'une photo dans la place disponible : la photo entière, jamais rognée (les pieds, le bandeau de l'image
 * produite), ses coins arrondis au bord de l'image. Rien de lisible : toute la place. */
export function fitFrame(photo: { width: number; height: number } | null, room: { width: number; height: number }): { width: number; height: number } {
  if (!photo || !(photo.width > 0) || !(photo.height > 0)) return { width: Math.floor(room.width), height: Math.floor(room.height) };
  const scale = Math.min(room.width / photo.width, room.height / photo.height);
  return { width: Math.floor(photo.width * scale), height: Math.floor(photo.height * scale) };
}

/** Ce qui part avec l'image quand on demande un avis : la pièce, sa boutique et le lien direct de la boutique. */
export function opinionMessage(piece: Pick<TryonPiece, "name" | "shop" | "link" | "affiliate">): string {
  const shop = piece.shop && !piece.name.toLowerCase().includes(piece.shop.toLowerCase()) ? piece.shop : null;
  const sentence = tryonText.cabin.opinionMessage(piece.name, shop);
  return piece.link ? `${sentence}\n${piece.link}${piece.affiliate ? ` ${t.wishlistItem.affiliateMention}` : ""}` : sentence;
}

// ---- La photo gardée sur l'iPhone (lib/tryon-own-photo.ts) : son nom de fichier dit à qui elle est et sa taille ----

export interface OwnPhoto {
  uri: string;
  width: number;
  height: number;
}

export type OwnPhotoPick = { kind: "picked"; photo: OwnPhoto } | { kind: "cancelled" } | { kind: "refused"; reason: PhotoRefusal | "camera_denied" };

/** La case obligatoire (avocat, 30 décembre 2026) ne vaut que pour l'image devant laquelle elle a été cochée : une autre photo,
 * une autre prise, une photo effacée, et elle est à recocher. Rien à remettre à zéro, donc rien à oublier. */
export function attestedFor(ticked: string | null, shown: string | null): boolean {
  return shown !== null && ticked === shown;
}

/** « <compte>_<largeur>x<hauteur>_<instant>.jpg » : l'instant change le nom à chaque photo, jamais l'ancienne image montrée. */
export function ownPhotoFileName(userId: string, size: { width: number; height: number }, at: number): string {
  return `${userId}_${Math.round(size.width)}x${Math.round(size.height)}_${at}.jpg`;
}

const OWN_PHOTO_NAME = /^([0-9A-Za-z-]+)_(\d{1,5})x(\d{1,5})_(\d+)\.jpg$/;

/** Le compte, la taille et l'instant lus dans ce nom ; null pour tout autre fichier. */
export function readOwnPhotoFileName(name: string): { userId: string; width: number; height: number; at: number } | null {
  const match = OWN_PHOTO_NAME.exec(name);
  if (!match) return null;
  const [width, height] = [Number(match[2]), Number(match[3])];
  return width > 0 && height > 0 ? { userId: match[1]!, width, height, at: Number(match[4]) } : null;
}
