// « Spotter ce moment » (mission « liens vidéo », app iPhone) : l'instantané
// de ce que la vue web du lecteur officiel montre, par le module natif local
// modules/spotto-player-snapshot (WKWebView.takeSnapshot, après la pause des
// médias de la vue). Rien d'autre : aucun fichier de la plateforme n'est
// jamais demandé (règle absolue n° 2).
//
// DÉCISION DU FONDATEUR DU 8 DÉCEMBRE 2026 : « REDESSIN PUIS SCRIPT ». Build
// 9, lot 2 : `capturePlayer` passe par la fonction native `capture` (zone du
// lecteur, méthode "redraw" — la vue web redessinée par l'iPhone — ou
// "snapshot", image posée précédente effacée) ; l'ordre des méthodes, le
// script du canevas et le repli vers la capture d'écran faite par la personne
// (écran « Spottez cette vidéo ») sont dans lib/player-capture.ts. Aucune
// autre méthode de capture ne peut être ajoutée sans une nouvelle décision du
// fondateur.
//
// Retours du build 2 : l'image rendue est CONTRÔLÉE (ce n'est pas une autre
// méthode de capture) : noire ou blanche (contrôle repris du commit 93ba4d1,
// player-state.ts isBlankFrame), ou illisible, elle est effacée et refusée ;
// l'écran passe alors à la recherche automatique ou à l'écran de secours
// (snapshot_failed). Le contrôle est fait ici, en JS, et non dans le module
// natif : il marche aussi avec les builds 1 et 2 déjà installés.
//
// Retours du build 3 (accord du fondateur du 26 novembre 2026) : pour TikTok,
// l'image du moment demandée à notre serveur (lot 1, `frame: true`) est
// désormais la voie principale (lecteur.tsx, lib/spot-moment.ts) ;
// l'instantané reste le SECOURS, et pour Instagram la seule voie. Il est
// contrôlé : noir ou blanc (« blank_frame »), et désormais flou
// (« blurry_frame », player-state.ts isBlurryFrame), sur la même petite copie
// de 96 px, sans coût de plus. Refusé, il est effacé avant l'erreur.
// Le refus pour flou ne vaut que pour TikTok (blurCheckApplies) : la mesure
// ne distingue pas un tissu uni à plis doux, net, d'une image floue, et pour
// Instagram l'instantané est la seule voie (le doute profite au membre).
//
// Module absent de l'app installée (les deux lecteurs coupés au build, ou
// Expo Go) : `snapshotAvailable` vaut false, et l'écran montre le secours.
// Version site : player-snapshot.web.ts (jamais de capture sur le site).
import { requireOptionalNativeModule } from "expo";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { Image } from "react-native";
import type { CaptureKind, CaptureRect } from "./player-capture-rules";
import type { PlayerPlatform } from "./player-link";
import type { FrameSample } from "./frame-sample";
import { blurCheckApplies, frameLuma, frameSharpness, framesMatch, isBlankFrame, isBlurryFrame, redrawCarriesOverlay } from "./player-state";
import { base64ToBytes, decodePngSample } from "./png-pixels";
import { discardLocalFile } from "./video-frames";

/** Nom du module natif local (modules/spotto-player-snapshot/ios). */
const NATIVE_MODULE = "SpottoPlayerSnapshot";

interface PlayerSnapshotModule {
  /** JPEG de 1 600 px au plus, qualité 0,8, dans le sous-dossier
   * « lecteur-instantane/ » du cache (vidé à chaque lancement :
   * player-snapshot-files.ts) : son adresse file://. */
  snapshot(viewTag: number): Promise<string>;
  /** Build 9, lot 2 : la même chose sur une zone (largeur ou hauteur nulle : toute la vue), par le redessin de la
   * vue web ("redraw") ou l'instantané ("snapshot") ; `replaces` (image posée précédente) est effacée dès que la
   * nouvelle est écrite. Refusée si l'app n'est pas au premier plan (ERR_APP_NOT_ACTIVE). Absente d'une app
   * installée avant le build 9. */
  capture?: (viewTag: number, rect: CaptureRect, method: RawCaptureMethod, replaces: string | null) => Promise<string>;
  /** Build 10 : « la vue figée ». Une copie de ce que le lecteur MONTRE (une vue d'iOS : aucun pixel lu, aucun
   * fichier) posée par-dessus lui le temps de la pause ; `release` la retire (fondu en millisecondes). Absentes
   * d'une app installée avant le build 10. */
  hold?: (viewTag: number) => Promise<boolean>;
  release?: (viewTag: number, fadeMs: number) => Promise<boolean>;
  /** Build 10 : LA PAUSE d'une vidéo TikTok, d'un seul geste : arrêt demandé, image nette demandée au même instant
   * (avant les vidéos suggérées de TikTok, dessinées moins de 4 ms après l'arrêt), puis vue figée posée. `full` :
   * tous les pixels de l'écran au lieu de 1 600 px. Absente d'une app installée avant le build 10. */
  freeze?: (viewTag: number, rect: CaptureRect, full: boolean, replaces: string | null) => Promise<{ uri?: unknown; held?: unknown }>;
  /** Build 10, DÉCISION DU FONDATEUR DU 13 DÉCEMBRE 2026 (image de l'écran, dans le respect des règles d'Apple) : la
   * même pause, avec en plus l'IMAGE DE L'ÉCRAN (`screen`) : ce que le lecteur montrait au moment de la pause, prise
   * avant l'arrêt par la fonction publique d'UIKit (UIView.drawHierarchy) — jamais la page de TikTok en pause, donc
   * jamais ses vidéos suggérées. `uri` reste le redessin, gardé en secours. Absente d'une app installée avant ce build. */
  freezeScreen?: (viewTag: number, rect: CaptureRect, replaces: string | null) => Promise<{ uri?: unknown; held?: unknown; screen?: unknown }>;
}

/** Les deux méthodes du module natif (le canevas est un script de l'app suivi de "snapshot"). */
export type NativeCaptureMethod = "redraw" | "snapshot";

/** Prototype du build 10 : les deux méthodes d'origine, suivies de mots qui règlent l'ordre de la pause et de la
 * prise. "-live" : aucune pause (constat du 11 décembre : l'image ne contient alors PAS la vidéo, seulement le fond
 * flou de TikTok ; l'iPhone ne peint une vidéo qu'à l'arrêt). "-now" : la pause est demandée et l'image prise
 * aussitôt, avant que TikTok dessine ses vidéos suggérées ; "-full" : tous les pixels de l'écran. Seul l'écran
 * d'essai de développement (dev/tiktok-essai) les appelle pour l'instant. */
export type RawCaptureMethod = NativeCaptureMethod | `${NativeCaptureMethod}-${string}`;

const native = requireOptionalNativeModule<PlayerSnapshotModule>(NATIVE_MODULE);

export const snapshotAvailable: boolean = native !== null;

/** Build 9, lot 2 : la fonction native `capture` est dans l'app installée. */
export const captureAvailable: boolean = typeof native?.capture === "function";

export interface PlayerSnapshot {
  uri: string;
  width: number;
  height: number;
}

function imageSize(uri: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => Image.getSize(uri, (width, height) => resolve({ width, height }), reject));
}

/** Côté de la petite copie examinée, en pixels (comme l'ancien contrôle). */
const BLANK_CHECK_EDGE = 96;

/** Petite copie PNG (96 px), décodée dans l'app comme video-frames.ts :
 * noire ou blanche (« blank_frame »), floue (« blurry_frame »), ou bonne
 * (null) ? Sa copie est effacée aussitôt. Illisible : traitée comme vide. */
async function looksUnusable(uri: string, checkBlur: boolean): Promise<"blank_frame" | "blurry_frame" | null> {
  return judgeSample(await sampleOf(uri), checkBlur);
}

/** La petite copie (96 px) d'une image, décodée dans l'app ; null : illisible. Sa copie PNG est effacée aussitôt. */
async function sampleOf(uri: string): Promise<FrameSample | null> {
  try {
    const context = ImageManipulator.manipulate(uri);
    context.resize({ width: BLANK_CHECK_EDGE });
    const rendered = await context.renderAsync();
    const saved = await rendered.saveAsync({ format: SaveFormat.PNG, base64: true });
    discardLocalFile(saved.uri);
    if (!saved.base64) return null;
    const sample = decodePngSample(base64ToBytes(saved.base64));
    return sample;
  } catch {
    return null;
  }
}

/** Le contrôle d'une petite copie : noire, blanche ou illisible (« blank_frame »), floue (« blurry_frame »), ou bonne. */
function judgeSample(sample: FrameSample | null, checkBlur: boolean): "blank_frame" | "blurry_frame" | null {
  if (!sample) return "blank_frame";
  if (isBlankFrame(sample)) return "blank_frame";
  if (!checkBlur) return null;
  // Calibrage du seuil sur l'iPhone (BLUR_LIMITS) : la valeur seule, jamais l'image.
  if (typeof __DEV__ !== "undefined" && __DEV__) console.info("[player] netteté", frameSharpness(sample)?.toFixed(3) ?? "rien à juger");
  return isBlurryFrame(sample) ? "blurry_frame" : null;
}

/** Instantané du conteneur natif `viewTag` (celui qui entoure la vue web du
 * lecteur). Le fichier est à effacer par l'appelant (discardLocalFile) dès
 * que la recherche est partie, ou si elle est abandonnée. Taille illisible :
 * le fichier est effacé ici, avant l'erreur (son adresse serait perdue).
 * Image noire, blanche ou illisible : effacée ici, puis « blank_frame » ;
 * floue (TikTok seulement) : effacée ici, puis « blurry_frame »
 * (lib/spot-moment.ts). */
export async function snapshotPlayer(viewTag: number, platform: PlayerPlatform): Promise<PlayerSnapshot> {
  if (!native) throw new Error("player snapshot module missing");
  const uri = await native.snapshot(viewTag);
  if (typeof uri !== "string" || !uri.startsWith("file://")) throw new Error("player snapshot: unexpected answer");
  try {
    const { width, height } = await imageSize(uri);
    const unusable = await looksUnusable(uri, blurCheckApplies(platform));
    if (unusable) throw new Error(unusable);
    return { uri, width, height };
  } catch (error) {
    discardLocalFile(uri);
    throw error;
  }
}

/** Build 10, photos TikTok : l'attente entre deux prises de suite, et le nombre de reprises au plus (la méthode
 * entière reste sous CAPTURE_TIMINGS.nativeMs). */
export const SETTLE_TIMINGS = { gapMs: 150, maxRetakes: 6 } as const;

/** Build 9, lot 2 : image de la zone `rect` du lecteur (null : toute la vue), par `method`, l'image posée
 * précédente (`replaces`) effacée par le module dès que la nouvelle est écrite. Contrôlée comme l'instantané :
 * noire, blanche ou illisible → effacée, puis « blank_frame » ; fond flou (vidéo TikTok seulement : une photo
 * n'est jamais refusée pour flou) → effacée, puis « blurry_frame ». Le fichier gardé est à effacer par
 * l'appelant (lib/player-capture.ts : une seule image posée à la fois). */
export async function capturePlayer(input: {
  viewTag: number;
  rect: CaptureRect | null;
  method: NativeCaptureMethod;
  replaces: string | null;
  platform: PlayerPlatform;
  kind: CaptureKind;
  /** Build 10 : sans arrêter les médias de la vue web (la musique d'un diaporama, lancée par le membre, continue). */
  live?: boolean;
  /** Build 10, photos TikTok : l'image n'est gardée que lorsque le lecteur ne bouge plus (SETTLE_TIMINGS). */
  settle?: boolean;
  /** La prise ne sert plus (autre photo demandée entre-temps) : les reprises s'arrêtent. */
  abandoned?: () => boolean;
}): Promise<PlayerSnapshot> {
  if (!native || typeof native.capture !== "function") throw new Error("player capture unavailable");
  const rect = input.rect ?? { x: 0, y: 0, width: 0, height: 0 };
  const method: RawCaptureMethod = input.live ? `${input.method}-live` : input.method;
  let uri: string | null = null;
  let sample: FrameSample | null = null;
  try {
    // Photos TikTok (`settle`) : il les fait glisser ; l'image est reprise tant que deux prises de suite diffèrent
    // (chaque nouvelle prise efface la précédente). Jamais sans fin : au bout des reprises, la dernière est gardée.
    for (let retake = 0; ; retake += 1) {
      const taken: unknown = await native.capture(input.viewTag, rect, method, uri ?? input.replaces);
      if (typeof taken !== "string" || !taken.startsWith("file://")) throw new Error("player capture: unexpected answer");
      uri = taken;
      const next = await sampleOf(uri);
      const still = sample !== null && next !== null && framesMatch(sample, next);
      sample = next;
      if (!input.settle || still || sample === null || retake >= SETTLE_TIMINGS.maxRetakes) break;
      await new Promise<void>((resolve) => setTimeout(resolve, SETTLE_TIMINGS.gapMs));
      if (input.abandoned?.()) break;
    }
    const { width, height } = await imageSize(uri);
    const unusable = judgeSample(sample, input.kind === "video" && blurCheckApplies(input.platform));
    if (unusable) throw new Error(unusable);
    return { uri, width, height };
  } catch (error) {
    if (uri !== null) discardLocalFile(uri);
    throw error;
  }
}

/** Prototype du build 10 : la prise brute de toute la vue web du lecteur par `method`, sans contrôle de l'image
 * (l'écran d'essai mesure lui-même sa luminosité). L'adresse rendue (file://) est à effacer par l'appelant ; le
 * dossier est de toute façon vidé à chaque lancement. Absente d'une app installée avant le build 9. */
export async function capturePlayerRaw(viewTag: number, method: RawCaptureMethod, rect?: { x: number; y: number; width: number; height: number }): Promise<string> {
  if (!native || typeof native.capture !== "function") throw new Error("player capture unavailable");
  const uri = await native.capture(viewTag, rect ?? { x: 0, y: 0, width: 0, height: 0 }, method, null);
  if (typeof uri !== "string" || !uri.startsWith("file://")) throw new Error("player capture: unexpected answer");
  return uri;
}

/** Build 10 : la vue figée existe-t-elle dans cette app (module natif du build 10) ? */
export function playerHoldAvailable(): boolean {
  return !!native && typeof native.hold === "function" && typeof native.release === "function";
}

/** Build 10 : pose la vue figée sur le lecteur. false : rien n'a été posé (app trop ancienne, lecteur hors écran). */
export async function holdPlayerFrame(viewTag: number): Promise<boolean> {
  if (!native || typeof native.hold !== "function") return false;
  try {
    return (await native.hold(viewTag)) === true;
  } catch {
    return false;
  }
}

/** Build 10 : retire la vue figée (fondu de `fadeMs` millisecondes, 0 : d'un coup). */
export async function releasePlayerFrame(viewTag: number, fadeMs = 0): Promise<boolean> {
  if (!native || typeof native.release !== "function") return false;
  try {
    return (await native.release(viewTag, fadeMs)) === true;
  } catch {
    return false;
  }
}

/** Build 10 : la pause en un seul geste existe-t-elle dans cette app ? */
export function playerFreezeAvailable(): boolean {
  return !!native && typeof native.freeze === "function" && typeof native.release === "function";
}

/** Build 10 : l'erreur d'une pause en un seul geste. `held` : la vue figée a quand même été posée (la vidéo est
 * arrêtée et cachée ; seule l'image ne vaut rien). */
export class FreezeError extends Error {
  readonly held: boolean;
  constructor(message: string, held: boolean) {
    super(message);
    this.name = "FreezeError";
    this.held = held;
  }
}

/** Build 10 : la pause avec l'image de l'écran est-elle dans cette app (module natif du 13 décembre 2026) ? */
export function playerScreenFreezeAvailable(): boolean {
  return !!native && typeof native.freezeScreen === "function" && typeof native.release === "function";
}

/** Build 10 : LA PAUSE d'une vidéo TikTok en un seul geste (arrêt, image nette prise au même instant, vue figée
 * posée). `full` : tous les pixels de l'écran (l'image posée sur le lecteur doit être celle de la vue figée, au pixel
 * près). L'image est contrôlée comme celle de capturePlayer : noire, blanche ou illisible → effacée, puis
 * « blank_frame » ; fond flou → effacée, puis « blurry_frame » ; l'erreur dit alors si la vue figée est posée. */
export async function freezePlayer(input: {
  viewTag: number;
  rect: CaptureRect | null;
  full: boolean;
  replaces: string | null;
  platform: PlayerPlatform;
}): Promise<PlayerSnapshot & { held: boolean; screen: boolean }> {
  if (!native || typeof native.freeze !== "function") throw new Error("player freeze unavailable");
  const rect = input.rect ?? { x: 0, y: 0, width: 0, height: 0 };
  const answer: { uri?: unknown; held?: unknown; screen?: unknown } =
    typeof native.freezeScreen === "function" ? await native.freezeScreen(input.viewTag, rect, input.replaces) : await native.freeze(input.viewTag, rect, input.full, input.replaces);
  const uri = answer?.uri;
  const held = answer?.held === true;
  // L'image de l'écran d'abord : celle que le membre regardait, sans rien de la page de TikTok en pause. Contrôlée
  // comme une image prise pendant la lecture : noire (l'iPhone n'a pas donné l'image de la vidéo) ou floue (seulement
  // le fond de TikTok) → effacée, et le redessin, pris au même instant, sert de secours comme avant.
  const screen = answer?.screen;
  // Journal de développement (jamais l'image) : laquelle des deux images sert, pour le vérifier sur l'iPhone.
  const note = (which: string) => {
    if (typeof __DEV__ !== "undefined" && __DEV__) console.info("[player] pause image:", which);
  };
  if (typeof screen === "string" && screen.startsWith("file://")) {
    try {
      const witness = await sampleOf(screen);
      const refused = judgeSample(witness, true);
      if (refused === null && witness) {
        // Retour du fondateur du 13 décembre 2026 (« la netteté a largement baissé ») : la copie de l'écran est plus
        // douce que le redessin. Le redessin, pris au même instant, est donc préféré CHAQUE FOIS qu'il est propre :
        // comparé à l'image de l'écran, il n'est pas assombri par les vidéos suggérées de TikTok.
        if (typeof uri === "string" && uri.startsWith("file://")) {
          const redraw = await sampleOf(uri);
          const clean = redraw !== null && !isBlankFrame(redraw) && !redrawCarriesOverlay(witness, redraw);
          if (typeof __DEV__ !== "undefined" && __DEV__) {
            console.info("[player] pause luma:", frameLuma(witness)?.toFixed(0) ?? "-", frameLuma(redraw ?? witness)?.toFixed(0) ?? "-", "sharp:", frameSharpness(redraw ?? witness)?.toFixed(3) ?? "-");
          }
          if (clean) {
            discardLocalFile(screen);
            const size = await imageSize(uri);
            note("redraw (clean)");
            return { uri, width: size.width, height: size.height, held, screen: false };
          }
          discardLocalFile(uri);
        }
        const { width, height } = await imageSize(screen);
        note("screen");
        return { uri: screen, width, height, held, screen: true };
      }
      note(`redraw (screen ${refused})`);
    } catch {
      // Image illisible : le redessin sert de secours.
      note("redraw (screen unreadable)");
    }
    discardLocalFile(screen);
  } else {
    note(typeof native.freezeScreen === "function" ? "redraw (no screen image)" : "redraw (older app)");
  }
  if (typeof uri !== "string" || !uri.startsWith("file://")) throw new FreezeError("player freeze: unexpected answer", held);
  try {
    const { width, height } = await imageSize(uri);
    // Jamais refusée pour flou (retour du fondateur du 13 décembre 2026) : le contrôle du flou écarte une image prise
    // PENDANT la lecture (le fond flou de TikTok) ; ici la vidéo est arrêtée avant la prise, et il refusait à tort
    // l'image nette d'une vidéo au rendu doux — sans image, plus rien n'était possible (ni zoom, ni recherche).
    const unusable = await looksUnusable(uri, false);
    if (unusable) throw new Error(unusable);
    return { uri, width, height, held, screen: false };
  } catch (error) {
    discardLocalFile(uri);
    throw new FreezeError(error instanceof Error ? error.message : "failed", held);
  }
}
