// « Votre pièce » sur l'écran Résultat (lot résultats lisibles) : la zone
// montrée à Spotto, en petite vignette au-dessus de la grande image, pour
// juger « est-ce la même ? » sans avoir à s'en souvenir. Seulement quand
// l'image est encore sur l'appareil (brouillon en mémoire, celui de ce
// résultat). Une recherche rouverte sans elle (autre brouillon, « Fermer »,
// page rechargée, app relancée) n'en montre aucune : le serveur ne garde pas
// l'image analysée, et rien n'est écrit pour cela. Logique pure, testée.
// Imports relatifs : fichier testé par vitest.
// Recette du build 12 dans le simulateur (17 décembre 2026, point 53 : « la vignette « Votre pièce » disparaît de la
// photo quand on revient au résultat ») : revenue par « ‹ » depuis la vidéo rouverte par « Une autre pièce » (point 48),
// la page des résultats est une NOUVELLE page (l'ancienne a été retirée de la pile) ; la copie du lancement était déjà
// oubliée (lue une fois), la page se croyait rouverte depuis l'historique et perdait la vignette, alors que son image
// était toujours là. La vignette de chaque recherche lancée est donc retenue EN MÉMOIRE le temps de la session (jamais
// écrite sur l'appareil, rien n'est envoyé : son adresse et sa zone seulement), et reprise par la page rouverte tant que
// le brouillon en cours montre encore la même image (c'est lui qui l'efface : « Fermer », brouillon suivant).
import type { CropRect, VideoPlatform } from "@monapp/shared-types";
import { WHOLE_IMAGE, croppedView, type Box, type Size } from "./crop-geometry";
import { draftImageUri, type DraftVideoContext, type ImageSize, type SpotDraft } from "./spot-draft";
import { visualCaptureDiagnostic } from "./visual-capture-texts";

export interface YourPieceImage {
  uri: string;
  /** Taille de l'image entière ; null si inconnue (elle est alors montrée entière). */
  size: ImageSize | null;
  /** Zone analysée ; null : l'image entière est partie. */
  crop: CropRect | null;
  /** Build 9 (lot 7a) : image venue de la recherche d'image d'iOS — la ligne locale « Reçu d'iOS : … » montrée par un
   * appui long sur « Votre pièce » (rien n'est envoyé). Absente pour toute autre image. */
  diagnostic?: string;
}

function knownSize(size: ImageSize | null): size is ImageSize {
  return size !== null && size.width > 0 && size.height > 0;
}

/** L'image de « Votre pièce » (celle de l'écran d'attente), ou null :
 * résultat rouvert, brouillon absent, ou zone impossible à retrouver faute
 * de connaître la taille de l'image. */
export function yourPieceImage(fromLaunch: boolean, draft: SpotDraft | null): YourPieceImage | null {
  if (!fromLaunch || !draft) return null;
  const uri = draftImageUri(draft);
  if (!uri) return null;
  const size = knownSize(draft.imageSize) ? draft.imageSize : null;
  if (draft.crop && !size) return null;
  const capture = draft.visualCapture;
  return capture ? { uri, size, crop: draft.crop, diagnostic: visualCaptureDiagnostic(capture) } : { uri, size, crop: draft.crop };
}

/** Point 53 : au plus ces recherches retenues (les plus anciennes sont oubliées), comme les mentions du lancement
 * (api/spotSession.ts, rememberLaunchExtras). */
export const YOUR_PIECES_KEPT_MAX = 20;
const launched = new Map<string, YourPieceImage>();

const knownSearch = (searchId: string | null | undefined): searchId is string => typeof searchId === "string" && searchId.length > 0;

/** Point 53 : la vignette montrée au lancement de la recherche `searchId`, retenue en mémoire pour la session (null :
 * aucune, rien n'est retenu). Ce qu'iOS a envoyé ne vit que dans le brouillon (build 9, lot 7a) : la ligne locale
 * d'une capture d'iOS n'est pas retenue, seules l'adresse de l'image, sa taille et la zone le sont. */
export function rememberYourPiece(searchId: string | null | undefined, image: YourPieceImage | null): void {
  if (!knownSearch(searchId) || !image) return;
  launched.delete(searchId);
  launched.set(searchId, { uri: image.uri, size: image.size, crop: image.crop });
  if (launched.size > YOUR_PIECES_KEPT_MAX) {
    const oldest = launched.keys().next().value;
    if (oldest !== undefined) launched.delete(oldest);
  }
}

/** Point 53 : la vignette d'une page des résultats rouverte (« ‹ » depuis la vidéo, historique, même session) : celle
 * retenue au lancement de cette recherche, tant que le brouillon en cours montre encore la même image (le fichier est
 * alors toujours sur l'appareil) ; sinon null, comme avant. La zone reste celle du lancement, même si le brouillon a été
 * entouré de nouveau depuis sur la même image. */
export function reopenedYourPiece(searchId: string | null | undefined, draft: SpotDraft | null): YourPieceImage | null {
  if (!knownSearch(searchId) || !draft) return null;
  const kept = launched.get(searchId);
  if (!kept) return null;
  return draftImageUri(draft) === kept.uri ? kept : null;
}

/** D'où vient l'image vue, pour la légende de la paire (version 6). */
export type SeenSource = { kind: "moment"; seconds: number } | { kind: "video" | "photo"; platform: VideoPlatform } | { kind: "yourVideo" } | { kind: "yourImage" };

export function seenSource(video: DraftVideoContext | null | undefined, galleryVideo: boolean): SeenSource {
  if (video && video.momentSeconds !== null && video.momentSeconds !== undefined) return { kind: "moment", seconds: video.momentSeconds };
  if (video?.source === "tiktok_player") return { kind: "video", platform: video.platform };
  if (video?.source === "instagram_player") return { kind: "photo", platform: video.platform };
  return { kind: !video && galleryVideo ? "yourVideo" : "yourImage" };
}

/** Version 6 : ce que le lancement d'une recherche a laissé, rangé avec le NUMÉRO de cette recherche. L'écran Résultat le
 * lit par ce numéro, jamais dans le brouillon en cours (il peut déjà être celui d'une autre pièce). En mémoire seulement. */
export interface LaunchNotes {
  source: SeenSource;
  /** Le brouillon tel qu'il est parti (les mots, la vidéo et ses règles), sans ce qu'iOS a envoyé. */
  draft: SpotDraft;
}
const notes = new Map<string, LaunchNotes>();

/** À la fin d'un lancement, avant d'ouvrir ses résultats : l'image, sa zone, son moment et ses mots prennent le numéro de
 * la recherche. `imageUri` : l'image partie avec elle ; un brouillon qui en montre une autre n'est pas le sien (rien). */
export function rememberLaunch(searchId: string | null | undefined, draft: SpotDraft | null, imageUri: string | null, galleryVideo = false): void {
  if (!knownSearch(searchId) || !draft || !imageUri || draftImageUri(draft) !== imageUri) return;
  rememberYourPiece(searchId, yourPieceImage(true, draft));
  notes.delete(searchId);
  notes.set(searchId, { source: seenSource(draft.video, galleryVideo), draft: { ...draft, visualCapture: null } });
  if (notes.size > YOUR_PIECES_KEPT_MAX) {
    const oldest = notes.keys().next().value;
    if (oldest !== undefined) notes.delete(oldest);
  }
}

/** Ce que le lancement de cette recherche a laissé ; null : une autre session, ou une recherche confiée à la bannière. */
export function launchNotes(searchId: string | null | undefined): LaunchNotes | null {
  return knownSearch(searchId) ? (notes.get(searchId) ?? null) : null;
}

/** L'image vue de cette recherche, par son numéro ; `fromLaunch` : la ligne « Reçu d'iOS » du brouillon s'y ajoute (elle
 * n'est pas retenue). Image d'une autre recherche, effacée ou inconnue : rien. */
export function seenImage(searchId: string | null | undefined, fromLaunch: boolean, draft: SpotDraft | null): YourPieceImage | null {
  const kept = reopenedYourPiece(searchId, draft);
  if (!kept || !fromLaunch) return kept;
  const diagnostic = yourPieceImage(true, draft)?.diagnostic;
  return diagnostic ? { ...kept, diagnostic } : kept;
}

/** Tests seulement : oublie les vignettes retenues. */
export function forgetYourPieces(): void {
  launched.clear();
  notes.clear();
}

/** Cadre de la vignette (au plus maxWidth × maxHeight, aux proportions de la
 * zone) et place de l'image entière dedans, le cadre masquant le reste.
 * `image` null : taille inconnue, l'image entière est contenue dans le cadre. */
export function yourPieceView(image: YourPieceImage, maxWidth: number, maxHeight: number): { frame: Size; image: Box | null } {
  if (!image.size) return { frame: { width: maxWidth, height: maxHeight }, image: null };
  const view = croppedView(image.size, image.crop ?? WHOLE_IMAGE, maxWidth, maxHeight);
  return { frame: view.frame, image: view.image };
}

/** Croquis 29 (validé par le fondateur le 16 décembre 2026) : la vignette ronde de la pastille « Votre pièce », posée
 * sur la grande image. La zone remplit le rond (recadrée au centre, comme une photo de profil) : la place de l'image
 * entière dans un carré de `side` points. Taille inconnue : null (l'image entière, recadrée au centre du rond). */
export function yourPieceChipView(image: YourPieceImage, side: number): Box | null {
  const view = yourPieceView(image, side, side);
  if (!view.image || !(view.frame.width > 0) || !(view.frame.height > 0)) return null;
  const scale = side / Math.min(view.frame.width, view.frame.height);
  return {
    width: view.image.width * scale,
    height: view.image.height * scale,
    left: view.image.left * scale - (view.frame.width * scale - side) / 2,
    top: view.image.top * scale - (view.frame.height * scale - side) / 2,
  };
}
