// Brouillon du parcours Spotter en cours (Ciblage → Attente →
// Résultat), gardé en mémoire le temps du parcours. L'identifiant de la
// recherche passe aussi dans l'adresse de chaque écran : après un
// rechargement de page (web), l'écran relit la recherche sur le serveur
// quand c'est possible, ou renvoie proprement vers Spotter.
import type { CropRect, VideoPlatform, VideoSpotSource } from "@monapp/shared-types";
import type { UnsettledLaunch } from "./spot-recovery";
import { KEEP_SEARCHED_IMAGE_UNTIL_CLOSE } from "./spot-flags";
import type { VisualCaptureFacts } from "./visual-search-link";

/** Vidéo TikTok ou Instagram à laquelle la recherche est associée (mission
 * « liens vidéo ») : après une recherche réussie, le spot est noté pour elle
 * (POST /api/video-links/spots). Jamais d'image de la vidéo : son lien seul. */
export interface DraftVideoContext {
  url: string;
  platform: VideoPlatform;
  creatorHandle: string | null;
  source: VideoSpotSource;
  /** Moment de la vidéo (secondes entières), quand le lecteur l'a donné. */
  momentSeconds: number | null;
}

export interface ImageSize {
  width: number;
  height: number;
}

/** L'IA et la pièce écrite, au lancement : true, la chercher ; « shown », déjà trouvée et montrée au membre ; false, non. */
export type PieceAi = boolean | "shown";

export interface SpotDraft {
  /** Recherche préparée, encore jamais lancée. Null une fois lancée (même
   * annulée) : un nouveau lancement prépare une nouvelle recherche, gratuite —
   * sauf relance à l'identique d'un lancement resté sans issue (`unsettled`). */
  searchId: string | null;
  /** Photo ou capture importée, ou image d'une vidéo de la personne : la
   * seule image analysée. */
  localImageUri: string | null;
  /** Taille de l'image affichée, connue une fois chargée. */
  imageSize: ImageSize | null;
  crop: CropRect | null;
  /** Croquis 42 (« Entourer à nouveau » garde le cercle) : la dernière zone entourée au doigt, avec son tracé ; elle ne
   * sert que si son rectangle est toujours `crop` (lib/piece-trace.ts, previousZone). En mémoire seulement. */
  circle?: { crop: CropRect; trace: readonly { x: number; y: number }[] | null } | null;
  /** Zone trouvée par l'IA (moment d'une vidéo) : comptée « ajustée » dans la
   * statistique, même quand elle couvre toute l'image. Retombe à faux quand
   * la personne entoure la pièce elle-même (« Recadrer »). */
  zoneByAi?: boolean;
  /** Retours du build 5 : capture LARGE reçue de la recherche d'image d'iOS, ouverte avec toute l'image choisie —
   * « Entourez la pièce » le dit sous le titre, jusqu'à ce que la personne change la zone. */
  zoneByCapture?: boolean;
  /** Build 9 (lot 7a) : capture reçue de la recherche d'image d'iOS — ce qu'iOS a envoyé (tout l'écran ou une zone),
   * sa taille d'origine, l'écran, le rang de son appel et le nombre d'appels : la phrase de « Entourez la pièce » et la
   * ligne locale de « Votre pièce » (appui long). En mémoire seulement, jamais envoyé ni enregistré. */
  visualCapture?: VisualCaptureFacts | null;
  /** Mots tapés sous une photo (ou description écrite pour l'analyse d'un
   * lien vidéo) : ils trient les propositions, sans partir avec l'image ;
   * repris par « Recadrer » (petit lot 2). Jamais enregistrés. */
  words: string | null;
  /** Lien vidéo sans prix (décision du fondateur du 17 novembre 2026) :
   * recherche partie d'un moment d'une vidéo TikTok ou Instagram analysée
   * (video-link-run.ts). Si aucune proposition n'a de prix, l'écran Résultat
   * lance de lui-même la recherche avec `words` (« Que cherchez-vous ? »,
   * 1 crédit de plus, lib/auto-text-search.ts). Jamais pour une photo ni une
   * vidéo du téléphone : un nouveau brouillon (beginFromPhoto, startDraft)
   * ou clearDraft l'efface. */
  textSearchIfNoPrice?: boolean;
  /** Précision par écrit (lot 7A) : au moment du lancement, l'écran
   * « Entourez la pièce » montrait sous le champ la note qui annonce que les
   * mots peuvent partir vers les boutiques (photoWordsShopNote). Seulement
   * alors les mots accompagnent la demande des boutiques (lib/api.ts,
   * runSearch). Faux ou absent (note de l'avocat, compteur inconnu ou
   * ancien, « Entourer une autre pièce », lien analysé, vidéo) : jamais. */
  wordsShopAnnounced?: boolean;
  /** Précision par écrit avec l'IA (lot 7B) : au lancement, le membre avait
   * écrit la pièce dans le champ, la fonction était allumée et son accord
   * donné. Seulement alors l'IA est demandée au serveur. Faux ou absent
   * (« Entourer une autre pièce », lien analysé, vidéo, refus) : jamais.
   * « shown » : la pièce est déjà repérée et montrée, `crop` est la sienne. */
  pieceAiAsked?: PieceAi;
  /** Dernier lancement dont l'issue n'a pas encore été montrée (annulé,
   * écran quitté, réponse perdue) : relancé à l'identique, il est relu au
   * lieu d'être repayé (lib/spot-recovery.ts). */
  unsettled?: UnsettledLaunch | null;
  /** Vidéo associée (lecteur, ou lien en attente) ; null : aucune. */
  video?: DraftVideoContext | null;
  /** Image à ne pas garder sur l'appareil (instantané du lecteur, capture
   * reçue de la recherche d'image d'iOS) : effacée à la fermeture des
   * résultats (« Fermer »), à tout nouveau brouillon, ou dès que le parcours
   * est abandonné — et, si KEEP_SEARCHED_IMAGE_UNTIL_CLOSE est faux, dès que
   * la recherche est partie (build 4). */
  discardImageAfterSearch?: boolean;
  /** Build 11 (décision du fondateur du 15 décembre 2026, « Croquis 22 23 validés ») : photo choisie dans la photothèque
   * du membre (un fichier sur le site) : « Entourez la pièce » propose « Choisir une autre photo », qui rouvre le
   * sélecteur au lieu de revenir à la même photo. Jamais pour une image du lecteur, une capture d'iOS ou une photo prise. */
  fromLibrary?: boolean;
}

let current: SpotDraft | null = null;

// Effacement des images à ne pas garder (lib/video-context.ts le branche) :
// ce fichier reste sans dépendance, testé tel quel.
let discardImage: (uri: string) => void = () => {};

export function setDraftImageDiscarder(discard: (uri: string) => void): void {
  discardImage = discard;
}

/** Brouillon abandonné ou remplacé : son image à ne pas garder est effacée. */
function letGo(draft: SpotDraft | null, keepUri: string | null): void {
  if (draft?.discardImageAfterSearch && draft.localImageUri && draft.localImageUri !== keepUri) discardImage(draft.localImageUri);
}

export function startDraft(draft: Omit<SpotDraft, "crop" | "imageSize" | "words"> & Partial<SpotDraft>): SpotDraft {
  letGo(current, draft.localImageUri);
  current = { crop: null, imageSize: null, words: null, ...draft };
  return current;
}

export function getDraft(): SpotDraft | null {
  return current;
}

export function updateDraft(patch: Partial<SpotDraft>): SpotDraft | null {
  if (!current) return null;
  current = { ...current, ...patch };
  return current;
}

/** Précision par écrit (lot 7A) : les mots du brouillon peuvent accompagner
 * la demande des boutiques seulement si la note qui l'annonce était affichée
 * au lancement — jamais pour la description d'un lien analysé par l'IA
 * (textSearchIfNoPrice : son chemin reste celui du build 4). */
export function shopWordsAllowed(draft: Pick<SpotDraft, "words" | "wordsShopAnnounced" | "textSearchIfNoPrice">): boolean {
  return draft.wordsShopAnnounced === true && draft.textSearchIfNoPrice !== true && (draft.words?.trim() ?? "") !== "";
}

/** Précision par écrit avec l'IA (lot 7B) : demander au serveur de repérer
 * la pièce écrite — jamais pour la description d'un lien analysé, ni sans mots. */
export function pieceAiAllowed(draft: Pick<SpotDraft, "words" | "pieceAiAsked" | "textSearchIfNoPrice">): boolean {
  return Boolean(draft.pieceAiAsked) && draft.textSearchIfNoPrice !== true && (draft.words?.trim() ?? "") !== "";
}

/** L'image à analyser : celle que la personne a importée. */
export function draftImageUri(draft: SpotDraft): string | null {
  return draft.localImageUri;
}

export function clearDraft(): void {
  letGo(current, null);
  current = null;
}

/** L'écran « Entourez la pièce » est quitté (« ‹ », ou écran retiré) : un
 * brouillon dont l'image n'est pas à garder (instantané du lecteur, capture
 * de la recherche d'image d'iOS) est abandonné, et son image effacée. Tant
 * que l'écran reste (recherche échouée, « Relancer »), rien ne change ; les
 * autres brouillons (photo choisie) sont gardés tels quels. */
export function leaveLaunchScreen(): void {
  if (current?.discardImageAfterSearch) clearDraft();
}

/** La recherche de `searched` est partie. Retours du build 4
 * (KEEP_SEARCHED_IMAGE_UNTIL_CLOSE) : son image à ne pas garder reste sur
 * l'appareil tant que le brouillon en cours y renvoie, pour « Entourer une
 * autre pièce » sur la même image ; elle est effacée avec le brouillon
 * (clearDraft à « Fermer », startDraft, leaveLaunchScreen) et, app fermée
 * entre-temps, par le ménage du lancement suivant. Sinon (constante fausse,
 * ou image que le brouillon en cours ne montre plus) : effacée tout de
 * suite, et le brouillon n'y renvoie plus (« Recadrer » n'est alors plus
 * proposé), comme au build 4. */
export function discardSearchedImage(searched: SpotDraft, keepUntilClose: boolean = KEEP_SEARCHED_IMAGE_UNTIL_CLOSE): void {
  const uri = searched.localImageUri;
  if (!searched.discardImageAfterSearch || !uri) return;
  if (keepUntilClose && current?.discardImageAfterSearch && current.localImageUri === uri) return;
  discardImage(uri);
  if (current?.localImageUri === uri) current = { ...current, localImageUri: null };
}
