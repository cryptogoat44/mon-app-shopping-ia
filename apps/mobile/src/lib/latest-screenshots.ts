// « Vos dernières captures » (app iPhone, croquis 32) — option décrite dans latest-screenshots-state.ts. Aucune demande
// d'accès aux photos tant que le membre n'a pas touché « Afficher » ; ensuite la fenêtre d'iOS (texte : app.json et
// locales/*.json) n'apparaît qu'une fois. Spotto relit sur l'appareil les métadonnées des images les plus récentes
// (60 au plus) et garde celles qu'iOS marque « capture d'écran » (10 au plus) ; rien n'est envoyé, la galerie n'est
// jamais modifiée. Une capture n'est ouverte (fichier) qu'au toucher, pour « Entourez la pièce ».
// Module de la galerie : expo-media-library 57 (déjà installé, celui de « Proposer ma dernière vidéo ») ; ses requêtes
// ne filtrent pas par sous-type, d'où la relecture du sous-type image par image (Asset.getMediaSubtypes, iOS).
// Version site : latest-screenshots.web.ts (un navigateur n'a pas accès à la galerie).
import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Asset, AssetField, MediaType, Query, getPermissionsAsync, requestPermissionsAsync } from "expo-media-library";
import { galleryAccessFrom, type GalleryAccess } from "./latest-video-state";
import {
  SCREENSHOTS_SCANNED,
  formatScreenshotsChoice,
  parseHiddenScreenshots,
  parseScreenshotsChoice,
  pickScreenshots,
  screenshotsAskDue,
  screenshotsChoiceKey,
  screenshotsHiddenKey,
  withHiddenScreenshot,
  withoutHiddenScreenshots,
  type LatestScreenshot,
  type LatestScreenshotsState,
  type ScreenshotsChoice,
} from "./latest-screenshots-state";

export type { LatestScreenshot } from "./latest-screenshots-state";

/** Accès actuel, sans rien demander. */
async function currentAccess(): Promise<GalleryAccess> {
  return galleryAccessFrom(await getPermissionsAsync());
}

/** Les captures d'écran parmi les images les plus récentes, la plus récente d'abord, sans celles masquées sur cet
 * appareil (retours du build 11, point 1) : la suivante prend leur place. */
async function findLatestScreenshots(hidden: readonly string[]): Promise<{ shots: LatestScreenshot[]; hiddenCount: number }> {
  const images = await new Query()
    .eq(AssetField.MEDIA_TYPE, MediaType.IMAGE)
    .orderBy({ key: AssetField.CREATION_TIME, ascending: false })
    .limit(SCREENSHOTS_SCANNED)
    .exeForMetadata();
  // Une capture masquée n'est pas relue (son sous-type ne sert plus) ; elle compte pour « Réafficher ».
  const { visible, hiddenCount } = withoutHiddenScreenshots(images, hidden);
  // Une image illisible (supprimée entre-temps) ne compte simplement pas comme capture.
  const subtypes = await Promise.all(visible.map((image) => new Asset(image.id).getMediaSubtypes().catch((): string[] => [])));
  const shots = pickScreenshots(visible, subtypes).map((image) => ({ id: image.id, width: image.width, height: image.height, createdAt: image.creationTime }));
  return { shots, hiddenCount };
}

/** Réglages : la réponse donnée et l'accès accordé par iOS, sans rien demander. */
export async function latestScreenshotsSettings(userId: string): Promise<{ choice: ScreenshotsChoice | null; access: GalleryAccess }> {
  const [stored, access] = await Promise.all([AsyncStorage.getItem(screenshotsChoiceKey(userId)), currentAccess()]);
  return { choice: parseScreenshotsChoice(stored), access };
}

/** Ce que Spotter montre. L'accès n'est demandé à iOS qu'après « Afficher ». */
export async function loadLatestScreenshots(userId: string | null, now: number = Date.now()): Promise<LatestScreenshotsState> {
  if (Platform.OS !== "ios" || !userId) return { kind: "off" };
  const choice = parseScreenshotsChoice(await AsyncStorage.getItem(screenshotsChoiceKey(userId)));
  if (choice === null || choice.kind === "later") return screenshotsAskDue(choice, now) ? { kind: "ask" } : { kind: "off" };
  if (choice.kind === "no") return { kind: "off" };
  let access = await currentAccess();
  if (access === "undetermined") access = galleryAccessFrom(await requestPermissionsAsync());
  if (access !== "full") return { kind: "no_access", access: access === "limited" ? "limited" : "denied" };
  const { shots, hiddenCount } = await findLatestScreenshots(parseHiddenScreenshots(await AsyncStorage.getItem(screenshotsHiddenKey(userId))));
  return shots.length > 0 ? { kind: "ready", shots, hiddenCount } : { kind: "none" };
}

/** Enregistre la réponse (sur l'appareil, pour ce compte). Après « Afficher », le chargement suivant
 * (loadLatestScreenshots) fait demander l'accès par iOS. */
export async function saveScreenshotsChoice(userId: string, choice: ScreenshotsChoice): Promise<void> {
  await AsyncStorage.setItem(screenshotsChoiceKey(userId), formatScreenshotsChoice(choice));
}

/** « Masquer cette capture » (retours du build 11, point 1) : elle quitte la rangée sur cet appareil, pour ce compte.
 * Rien n'est supprimé ni modifié dans la photothèque. */
export async function hideScreenshot(userId: string, id: string): Promise<void> {
  const key = screenshotsHiddenKey(userId);
  const hidden = parseHiddenScreenshots(await AsyncStorage.getItem(key));
  await AsyncStorage.setItem(key, JSON.stringify(withHiddenScreenshot(hidden, id)));
}

/** « Réafficher les captures masquées » : la liste des captures masquées est vidée (sur cet appareil, pour ce compte). */
export async function showHiddenScreenshots(userId: string): Promise<void> {
  await AsyncStorage.removeItem(screenshotsHiddenKey(userId));
}

/** Le fichier de la capture touchée (téléchargé depuis iCloud si besoin), pour « Entourez la pièce ». */
export function screenshotFileUri(id: string): Promise<string> {
  return new Asset(id).getUri();
}
