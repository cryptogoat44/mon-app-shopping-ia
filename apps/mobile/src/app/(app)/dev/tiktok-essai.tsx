// Route d'essai de la PAUSE du lecteur officiel de TikTok (prototype du build 10) — DÉVELOPPEMENT SEULEMENT. Elle ne
// rend rien dans un build publié (première ligne : `__DEV__` faux → retour à l'accueil) et aucun lien n'y mène. Elle
// sert sur un VRAI iPhone (build de développement relié au Mac) : TikTok refuse le Mac, donc seul l'iPhone montre son
// lecteur.
//   spotto://dev/tiktok-essai?auto=1                tout se déroule seul : les cinq réglages, l'un après l'autre
//   spotto://dev/tiktok-essai?demo=1                la démonstration de la « pause propre » (40 s), seule elle aussi
//   spotto://dev/tiktok-essai                       l'écran et ses boutons, sans rien lancer
//   spotto://dev/tiktok-essai?id=<identifiant>      une autre vidéo (au moins 10 secondes)
// Ce qu'elle mesure (retours du build 9 : en pause, TikTok assombrit sa vidéo et affiche « More videos on TikTok ») :
// - pour chaque réglage (échelle du cadre : 0,5 = build 9, 0,75, 1 = builds 4 à 6 ; paramètres : build 9 ou build 6) :
//   une image prise PENDANT la lecture (redraw-live : redessin de la vue web sans pause avant), puis « pause » et des
//   images à +0,1 / +0,3 / +0,6 / +1 / +2 s (l'écran de TikTok apparaît-il, et quand ?), un saut en pause, la reprise,
//   la prise du build 9 (pause native d'abord), puis la « pause propre ». Pour chaque image : sa durée et sa luminosité
//   moyenne (une image assombrie par l'écran de TikTok est nettement plus sombre). La cadence des temps annoncés par
//   TikTok (onCurrentTime) est relevée aussi.
// - « Pause propre » : la solution décidée le 10 décembre. L'image est prise pendant que la vidéo joue, posée
//   par-dessus le lecteur, puis « pause » est envoyé : on doit voir l'image nette, jamais l'écran de TikTok.
// Tout est écrit dans le journal de développement, lignes « [tiktok-essai] … » et « [tiktok-essai] RESULTAT {…} » ;
// rien n'est envoyé ailleurs. Les images restent dans le cache de l'app (dossier vidé à chaque lancement). Rien n'est
// lu dans la page de TikTok : seulement ses messages officiels et des images de NOTRE vue web.
import { useEffect, useMemo, useRef, useState } from "react";
import { Image, PixelRatio, Platform, Pressable, ScrollView, Text, TextInput, View, findNodeHandle, useWindowDimensions } from "react-native";
import { Redirect, useLocalSearchParams } from "expo-router";
import { File } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import type { WebView } from "react-native-webview";
import { EmbeddedPlayer } from "@/components/embedded-player";
import { PUBLIC_WEB_URL } from "@/constants/brand";
import { tiktokHostPage } from "@/lib/player-host-page";
import { TIKTOK_OFFICIAL_PARAMS, TIKTOK_PLAYER_PARAMS, playerBaseUrl } from "@/lib/player-link";
import { capturePlayerRaw, type RawCaptureMethod } from "@/lib/player-snapshot";
import { playerCommand, seekCommand, type HostMessage } from "@/lib/player-state";
import { base64ToBytes, decodePngSample } from "@/lib/png-pixels";
import { discardLocalFile } from "@/lib/video-frames";
import { color, font, radius, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

export default function TiktokEssai() {
  if (!__DEV__) return <Redirect href="/" />;
  if (Platform.OS !== "ios") return <Redirect href="/" />;
  return <Essai />;
}

/** La vidéo d'exemple de la documentation du lecteur intégré de TikTok (10,6 s). */
const EXAMPLE_ID = "6718335390845095173";

type Method = RawCaptureMethod;

interface Setting {
  key: string;
  label: string;
  scale: number;
  params: string;
}

const SETTINGS: Setting[] = [
  { key: "A", label: "A · 0,5 · build 9", scale: 0.5, params: TIKTOK_OFFICIAL_PARAMS },
  { key: "B", label: "B · 1 · build 9", scale: 1, params: TIKTOK_OFFICIAL_PARAMS },
  { key: "C", label: "C · 1 · build 6", scale: 1, params: TIKTOK_PLAYER_PARAMS },
  { key: "D", label: "D · 0,5 · build 6", scale: 0.5, params: TIKTOK_PLAYER_PARAMS },
  { key: "E", label: "E · 0,75 · build 9", scale: 0.75, params: TIKTOK_OFFICIAL_PARAMS },
];

interface Shot {
  key: string;
  label: string;
  method: Method;
  uri: string | null;
  /** Luminosité moyenne (0 noir, 255 blanc) ; null : illisible. */
  light: number | null;
  /** Finesse des détails au centre de l'image, à sa pleine résolution (plus grand = plus net) ; null : illisible. */
  detail: number | null;
  /** Durée de la prise seule, en ms. */
  ms: number;
  error: string | null;
}

interface Live {
  startedAt: number;
  ready: boolean;
  state: string;
  time: number;
  duration: number;
  times: { at: number; time: number }[];
  errors: number[];
  /** Heure (ms) du dernier « lecture » annoncé par TikTok. */
  playingAt: number;
  coverUntilTime: boolean;
  /** Dernier saut demandé (instant de la demande, temps visé) : les temps annoncés avant lui ne comptent plus. */
  seekAt: number;
  seekTarget: number;
}

/** Un morceau de notre image posée sur le lecteur : sa place (en points) dans le cadre. */
interface CoverPart {
  uri: string;
  top: number;
  height: number;
}

/** Une image posée (un ou deux morceaux). La nouvelle se monte PAR-DESSUS l'ancienne, retirée une fois la nouvelle
 * affichée : aucun trou entre deux images. */
interface CoverLayer {
  id: number;
  parts: CoverPart[];
}

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Retard estimé entre la demande d'image et l'image prise (l'instantané attend le prochain rafraîchissement). */
const FRAME_DELAY_S = 0.03;

const freshLive = (): Live => ({ startedAt: Date.now(), ready: false, state: "?", time: -1, duration: 0, times: [], errors: [], playingAt: 0, coverUntilTime: false, seekAt: 0, seekTarget: 0 });

/** Délai entre « lecture » annoncé par TikTok et le retrait de notre image : l'écran de pause de TikTok a disparu
 * 100 ms après « play » (mesures du 11 décembre sur iPhone). */
const LIFT_AFTER_PLAYING_MS = 150;

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Luminosité moyenne d'une petite copie de 96 px (effacée aussitôt), comme le contrôle « image noire » de l'app. */
async function meanLight(uri: string): Promise<number | null> {
  try {
    const context = ImageManipulator.manipulate(uri);
    context.resize({ width: 96 });
    const rendered = await context.renderAsync();
    const saved = await rendered.saveAsync({ format: SaveFormat.PNG, base64: true });
    discardLocalFile(saved.uri);
    if (!saved.base64) return null;
    const sample = decodePngSample(base64ToBytes(saved.base64));
    if (sample.gray.length === 0) return null;
    let sum = 0;
    for (let index = 0; index < sample.gray.length; index += 1) sum += sample.gray[index] ?? 0;
    return Math.round(sum / sample.gray.length);
  } catch {
    return null;
  }
}

/** Taille d'une ligne du journal quand une image y est recopiée. */
const EXPORT_CHUNK = 6000;

/** Recopie une image (base64) dans le journal de Metro, par lignes : le seul moyen de VOIR, depuis le Mac, l'image
 * exacte que l'iPhone a posée sur le lecteur. Développement seulement, rien ne quitte le Mac. */
async function logChunks(name: string, data: string, bytes: number): Promise<void> {
  const total = Math.ceil(data.length / EXPORT_CHUNK);
  console.info(`[tiktok-essai] IMAGE-DEBUT ${name} octets=${bytes} lettres=${data.length} lignes=${total}`);
  for (let index = 0; index < total; index += 1) {
    console.info(`[tiktok-essai] IMAGE-PART ${name} ${index} ${data.slice(index * EXPORT_CHUNK, (index + 1) * EXPORT_CHUNK)}`);
    if (index % 6 === 5) await wait(25);
  }
  console.info(`[tiktok-essai] IMAGE-FIN ${name}`);
}

/** Le fichier entier, tel qu'il a été posé. */
async function exportFile(uri: string | null | undefined, name: string): Promise<void> {
  if (!uri) return;
  try {
    const file = new File(uri);
    await logChunks(name, await file.base64(), file.size);
  } catch (error) {
    console.info(`[tiktok-essai] IMAGE-ECHEC ${name} ${error instanceof Error ? error.message.slice(0, 80) : "erreur"}`);
  }
}

/** Un carré de 320 px découpé au centre, à pleine résolution (aucune réduction). */
async function exportCrop(uri: string | null | undefined, name: string): Promise<void> {
  if (!uri) return;
  try {
    const { width, height } = await imageSize(uri);
    const side = Math.min(320, width, height);
    const context = ImageManipulator.manipulate(uri);
    context.crop({ originX: Math.round((width - side) / 2), originY: Math.round((height - side) / 2), width: side, height: side });
    const rendered = await context.renderAsync();
    const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.92, base64: true });
    discardLocalFile(saved.uri);
    if (saved.base64) await logChunks(name, saved.base64, 0);
  } catch (error) {
    console.info(`[tiktok-essai] IMAGE-ECHEC ${name} ${error instanceof Error ? error.message.slice(0, 80) : "erreur"}`);
  }
}

/** Petite copie grise (48 px de large) : pour comparer deux instants de la vidéo. */
async function tinyGray(uri: string | null | undefined): Promise<Uint8Array | null> {
  if (!uri) return null;
  try {
    const context = ImageManipulator.manipulate(uri);
    context.resize({ width: 48 });
    const rendered = await context.renderAsync();
    const saved = await rendered.saveAsync({ format: SaveFormat.PNG, base64: true });
    discardLocalFile(saved.uri);
    if (!saved.base64) return null;
    return decodePngSample(base64ToBytes(saved.base64)).gray;
  } catch {
    return null;
  }
}

/** Écart moyen (0 à 255) entre deux petites copies : proche de 0 = même image. */
function grayDiff(a: Uint8Array | null, b: Uint8Array | null): number | null {
  if (!a || !b || a.length === 0 || a.length !== b.length) return null;
  let sum = 0;
  for (let index = 0; index < a.length; index += 1) sum += Math.abs((a[index] ?? 0) - (b[index] ?? 0));
  return Math.round((sum / a.length) * 10) / 10;
}

function imageSize(uri: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => Image.getSize(uri, (width, height) => resolve({ width, height }), reject));
}

/** Finesse des détails : écart moyen entre pixels voisins dans un carré de 320 px découpé au centre de l'image, à sa
 * pleine résolution (aucune réduction). Une image agrandie depuis peu de pixels (floue) donne un nombre bien plus
 * petit que la même image nette. La copie est effacée aussitôt. */
async function centerDetail(uri: string): Promise<number | null> {
  try {
    const { width, height } = await imageSize(uri);
    const side = Math.min(320, width, height);
    if (side < 64) return null;
    const context = ImageManipulator.manipulate(uri);
    context.crop({ originX: Math.round((width - side) / 2), originY: Math.round((height - side) / 2), width: side, height: side });
    const rendered = await context.renderAsync();
    const saved = await rendered.saveAsync({ format: SaveFormat.PNG, base64: true });
    discardLocalFile(saved.uri);
    if (!saved.base64) return null;
    const sample = decodePngSample(base64ToBytes(saved.base64));
    const { gray, width: w, height: h } = sample;
    if (w < 8 || h < 8) return null;
    let sum = 0;
    let count = 0;
    for (let y = 0; y < h - 1; y += 1) {
      for (let x = 0; x < w - 1; x += 1) {
        const here = gray[y * w + x] ?? 0;
        sum += Math.abs(here - (gray[y * w + x + 1] ?? 0)) + Math.abs(here - (gray[(y + 1) * w + x] ?? 0));
        count += 2;
      }
    }
    return count > 0 ? Math.round((sum / count) * 100) / 100 : null;
  } catch {
    return null;
  }
}

function idFrom(raw: string): string | null {
  const text = raw.trim();
  const inLink = /\/(?:video|photo)\/(\d{6,25})/.exec(text);
  if (inLink?.[1]) return inLink[1];
  return /^\d{6,25}$/.test(text) ? text : null;
}

function Essai() {
  const params = useLocalSearchParams<{ id?: string; auto?: string; demo?: string; n?: string }>();
  const { width: screenWidth } = useWindowDimensions();
  const webRef = useRef<WebView>(null);
  const frameRef = useRef<View>(null);
  const [videoId, setVideoId] = useState(() => (typeof params.id === "string" ? idFrom(params.id) : null) ?? EXAMPLE_ID);
  const [typed, setTyped] = useState("");
  const [setting, setSetting] = useState<Setting>(SETTINGS[0]!);
  const [mount, setMount] = useState(0);
  const [lines, setLines] = useState<string[]>([]);
  const [shots, setShots] = useState<Shot[]>([]);
  const [busy, setBusy] = useState(false);
  const [layers, setLayers] = useState<CoverLayer[]>([]);
  const [shownTime, setShownTime] = useState<string>("—");
  const [banner, setBanner] = useState<string>("");

  // L'état vivant du lecteur, lu par les essais (jamais rendu tel quel).
  const live = useRef<Live>(freshLive());
  const coverShown = useRef(false);
  const running = useRef(false);
  const autoStarted = useRef<string | null>(null);
  const liftTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const layerSeq = useRef(0);
  const layerLoads = useRef(new Map<number, { left: number; resolve: () => void }>());
  /** Le temps de la vidéo montré par notre image posée (pour reprendre exactement là). */
  const coverTime = useRef<number | null>(null);

  const playerWidth = Math.min(Math.round(screenWidth - space.md * 2), 343);
  const playerHeight = Math.round((playerWidth * 16) / 9);

  const log = (text: string) => {
    const line = `${String(Date.now() - live.current.startedAt).padStart(6, " ")} ms  ${text}`;
    console.info("[tiktok-essai]", line);
    setLines((list) => [...list.slice(-11), line]);
  };

  /** Pose une image (ses morceaux) sur le lecteur ; la promesse est tenue quand elle est VRAIMENT affichée (ou
   * après 500 ms), et les images précédentes sont alors retirées. */
  function mountCover(parts: CoverPart[]): Promise<void> {
    layerSeq.current += 1;
    const id = layerSeq.current;
    coverShown.current = true;
    const shown = new Promise<void>((resolve) => {
      layerLoads.current.set(id, { left: parts.length, resolve });
    });
    setLayers((list) => [...list, { id, parts }]);
    return Promise.race([shown, wait(500)]).then(() => {
      layerLoads.current.delete(id);
      setLayers((list) => list.filter((layer) => layer.id >= id));
    });
  }

  function onPartLoad(id: number) {
    const entry = layerLoads.current.get(id);
    if (!entry) return;
    entry.left -= 1;
    if (entry.left <= 0) entry.resolve();
  }

  function clearCover() {
    coverShown.current = false;
    coverTime.current = null;
    layerLoads.current.clear();
    setLayers([]);
  }

  const showCover = (uri: string | null) => {
    if (uri === null) clearCover();
    else void mountCover([{ uri, top: 0, height: playerHeight }]);
  };

  const html = useMemo(() => tiktokHostPage(videoId, "TikTok", setting.params, setting.scale < 1 ? setting.scale : undefined), [videoId, setting]);
  const baseUrl = playerBaseUrl(PUBLIC_WEB_URL);

  // Chaque réglage (ou vidéo) recharge la page : l'état repart de zéro.
  useEffect(() => {
    live.current = freshLive();
    setLines([]);
    coverShown.current = false;
    coverTime.current = null;
    layerLoads.current.clear();
    setLayers([]);
    setShownTime("—");
    console.info("[tiktok-essai]", `=== réglage ${setting.label} · vidéo ${videoId} · montage ${mount}`);
  }, [videoId, setting, mount]);

  const send = (command: string, label: string) => {
    webRef.current?.postMessage(command);
    log(`→ ${label}`);
  };

  /** Un saut, mémorisé pour l'estimation du temps. */
  const seekTo = (target: number, label: string) => {
    live.current.seekAt = Date.now();
    live.current.seekTarget = target;
    send(seekCommand(target), label);
  };

  function onMessage(message: HostMessage) {
    const now = Date.now();
    if (message.kind === "ready") {
      live.current.ready = true;
      log("← prêt (onPlayerReady)");
    } else if (message.kind === "state") {
      live.current.state = message.state;
      log(`← état : ${message.state}`);
      if (message.state === "playing") {
        live.current.playingAt = now;
        // « Pause propre », à la reprise : notre image est retirée peu après « lecture » (TikTok n'annonce le temps que
        // toutes les 0,5 s : l'attendre ferait sauter l'image).
        if (live.current.coverUntilTime) {
          if (liftTimer.current) clearTimeout(liftTimer.current);
          liftTimer.current = setTimeout(() => {
            if (!live.current.coverUntilTime) return;
            live.current.coverUntilTime = false;
            showCover(null);
            log("image retirée (lecture reprise)");
          }, LIFT_AFTER_PLAYING_MS);
        }
      }
    } else if (message.kind === "time") {
      live.current.time = message.currentTime;
      live.current.duration = message.duration;
      live.current.times.push({ at: now, time: message.currentTime });
      if (live.current.times.length > 600) live.current.times.shift();
      setShownTime(`${message.currentTime.toFixed(2)} / ${message.duration.toFixed(1)} s`);
    } else if (message.kind === "muted") {
      log(`← son coupé : ${message.muted ? "oui" : "non"}`);
    } else if (message.kind === "error") {
      live.current.errors.push(message.code);
      log(`← ERREUR ${message.code} ${message.errorType ?? ""}`);
    } else if (message.kind === "other") {
      log(`← autre : ${message.type}`);
    }
  }

  /** La prise seule (chronométrée) ; `done` rend l'image avec sa luminosité, mesurée ensuite sans retarder la prise
   * suivante (un objet, pour que la promesse ne soit pas attendue avec la prise). */
  async function capture(method: Method, label: string): Promise<{ uri: string | null; done: Promise<Shot> }> {
    const started = Date.now();
    const base = { key: `${label}-${started}`, label, method };
    const viewTag = frameRef.current ? findNodeHandle(frameRef.current) : null;
    const failed = (reason: string, ms: number): { uri: null; done: Promise<Shot> } => {
      const shot: Shot = { ...base, uri: null, light: null, detail: null, ms, error: reason };
      setShots((list) => [...list, shot]);
      log(`image « ${label} » (${method}) : ÉCHEC ${reason} (${ms} ms)`);
      return { uri: null, done: Promise.resolve(shot) };
    };
    if (typeof viewTag !== "number") return failed("vue absente", 0);
    let uri: string;
    try {
      uri = await capturePlayerRaw(viewTag, method);
    } catch (error) {
      return failed(error instanceof Error ? error.message.slice(0, 80) : "erreur", Date.now() - started);
    }
    const ms = Date.now() - started;
    const done = Promise.all([meanLight(uri), centerDetail(uri)]).then(([light, detail]) => {
      const shot: Shot = { ...base, uri, light, detail, ms, error: null };
      setShots((list) => [...list, shot]);
      log(`image « ${label} » (${method}) : ${ms} ms · luminosité ${light ?? "?"} · détail ${detail ?? "?"}`);
      return shot;
    });
    return { uri, done };
  }

  async function waitFor(test: () => boolean, timeoutMs: number): Promise<boolean> {
    const until = Date.now() + timeoutMs;
    while (Date.now() < until) {
      if (test()) return true;
      await wait(40);
    }
    return test();
  }

  /** La vidéo avance-t-elle depuis `since` ? Deux temps annoncés qui croissent, ou l'état « lecture » faute de temps. */
  function advancingSince(since: number): boolean {
    const times = live.current.times.filter((entry) => entry.at >= since);
    return times.length >= 2 && times[times.length - 1]!.time > times[0]!.time;
  }

  /** Des images aux instants voulus après `from` (ms) ; une prise plus lente que l'écart décale les suivantes. */
  async function captureAt(from: number, offsets: number[], prefix: string): Promise<Shot[]> {
    const pending: Promise<Shot>[] = [];
    for (const offset of offsets) {
      const remaining = from + offset - Date.now();
      if (remaining > 0) await wait(remaining);
      pending.push((await capture("redraw-live", `${prefix} +${Date.now() - from} ms`)).done);
    }
    return Promise.all(pending);
  }

  function cadence(sinceMs: number) {
    const times = live.current.times.filter((entry) => entry.at >= sinceMs);
    const gaps: number[] = [];
    for (let index = 1; index < times.length; index += 1) gaps.push(times[index]!.at - times[index - 1]!.at);
    gaps.sort((a, b) => a - b);
    return {
      nombre: times.length,
      ecartMedianMs: gaps.length > 0 ? gaps[Math.floor(gaps.length / 2)]! : null,
      ecartMinMs: gaps[0] ?? null,
      ecartMaxMs: gaps[gaps.length - 1] ?? null,
      premiersTemps: times.slice(0, 16).map((entry) => Number(entry.time.toFixed(3))),
    };
  }

  const brief = (shot: Shot) => ({ image: shot.label, luminosite: shot.light, detail: shot.detail, ms: shot.ms, erreur: shot.error ?? undefined });

  /** Un réglage, de bout en bout. La vidéo doit être chargée (page montée avec ce réglage). */
  async function runOne(current: Setting): Promise<Record<string, unknown>> {
    const summary: Record<string, unknown> = { reglage: current.label, echelle: current.scale, video: videoId };
    log(`ESSAI · ${current.label}`);
    if (!(await waitFor(() => live.current.ready, 15_000))) {
      log("le lecteur n'a jamais dit « prêt » : essai arrêté");
      return { ...summary, arret: "pas pret", erreurs: live.current.errors };
    }
    send(playerCommand("mute"), "mute");
    // Repartir du début : la vidéo d'exemple est courte, et l'essai dure une dizaine de secondes.
    const startAt = Date.now();
    send(seekCommand(0), "seekTo 0");
    send(playerCommand("play"), "play");
    const started = await waitFor(() => advancingSince(startAt) && live.current.time < 3, 8_000);
    summary.tempsAnnonces = live.current.times.filter((entry) => entry.at >= startAt).length;
    if (!started && live.current.state !== "playing") {
      log(`la lecture n'a pas démarré (état ${live.current.state}, erreurs ${live.current.errors.join(",") || "aucune"}) : essai arrêté`);
      return { ...summary, arret: "pas de lecture", etat: live.current.state, erreurs: live.current.errors };
    }
    if (!started) log("lecture annoncée, mais aucun temps (onCurrentTime) reçu : on continue à l'aveugle");
    summary.delaiLectureMs = Date.now() - startAt;
    const playingSince = Date.now();
    await wait(2_500);
    summary.cadence = cadence(playingSince);

    // 1. Pendant la lecture : l'image sans pause avant (la solution), puis l'instantané sans pause.
    const timeBefore = live.current.time;
    const liveShot = await (await capture("redraw-live", "en lecture")).done;
    summary.enLecture = { ...brief(liveShot), tempsAvant: timeBefore, tempsApres: live.current.time };
    const liveSnapshot = await (await capture("snapshot-live", "en lecture (instantané)")).done;
    summary.enLectureInstantane = brief(liveSnapshot);

    // 2. Pause par le message officiel : l'écran de TikTok apparaît-il, et quand ?
    const pauseAt = Date.now();
    send(playerCommand("pause"), "pause");
    summary.pause = (await captureAt(pauseAt, [100, 300, 600, 1_000, 2_000], "pause")).map(brief);
    summary.etatApresPause = live.current.state;

    // 3. Un saut en pause : l'image change-t-elle sous l'écran ?
    const timesBeforeSeek = live.current.times.length;
    const seekAt = Date.now();
    send(seekCommand(1), "seekTo 1.0 (en pause)");
    const seeked = await captureAt(seekAt, [600, 1_500], "saut en pause");
    summary.sautEnPause = { images: seeked.map(brief), tempsRecus: live.current.times.length - timesBeforeSeek, tempsAnnonce: live.current.time };

    // 4. La reprise : en combien de temps l'écran disparaît-il ?
    const resumeAt = Date.now();
    send(playerCommand("play"), "play (reprise)");
    summary.reprise = (await captureAt(resumeAt, [100, 400, 800, 1_500], "reprise")).map(brief);

    // 5. La prise du build 9 (pause native de la vue web d'abord, puis redessin) pendant la lecture.
    const b9 = await (await capture("redraw", "build 9 (pause native puis redessin)")).done;
    summary.build9 = brief(b9);
    const afterNative = await captureAt(Date.now(), [600], "après la pause native");
    summary.apresPauseNative = { luminosite: afterNative[0]?.light ?? null, etat: live.current.state };

    // 6. La « pause propre » : lecture, image prise en lecture, posée sur le lecteur, puis « pause ».
    const againAt = Date.now();
    send(playerCommand("play"), "play (avant la pause propre)");
    await waitFor(() => advancingSince(againAt), 3_000);
    await wait(1_200);
    const tapAt = Date.now();
    const taken = await capture("redraw-live", "pause propre");
    // L'image est posée dès qu'elle existe, puis « pause » part : le délai mesuré est celui que verrait le membre.
    if (taken.uri) showCover(taken.uri);
    const coverMs = Date.now() - tapAt;
    send(playerCommand("pause"), "pause (après l'image)");
    const clean = await taken.done;
    const under = await captureAt(Date.now(), [1_500], "sous notre image");
    summary.pausePropre = { image: brief(clean), imagePoseeMs: coverMs, dessous: under[0]?.light ?? null };
    await wait(1_500);
    // Reprise : notre image reste jusqu'à ce qu'un temps prouve que la vidéo avance.
    summary.repriseApresPausePropre = { imageRetireeMs: await resumeUnderCover() };
    await wait(800);
    send(playerCommand("pause"), "pause (fin)");
    summary.erreurs = live.current.errors;
    return summary;
  }

  /** Change de réglage et attend que la nouvelle page soit montée (l'état repart de zéro). */
  async function mountSetting(next: Setting) {
    setSetting(next);
    setShots([]);
    setMount((value) => value + 1);
    await wait(500);
  }

  async function runSettings(list: Setting[], remount: boolean) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      for (const [index, one] of list.entries()) {
        setBanner(`Essai ${index + 1} sur ${list.length} · ${one.label} · ne touchez à rien`);
        if (remount) await mountSetting(one);
        let summary: Record<string, unknown>;
        try {
          summary = await runOne(one);
        } catch (error) {
          summary = { reglage: one.label, arret: "exception", message: error instanceof Error ? error.message.slice(0, 120) : "erreur" };
        }
        console.info("[tiktok-essai] RESULTAT", JSON.stringify(summary));
        log("essai fini");
        await wait(600);
      }
      console.info("[tiktok-essai] TOUS LES ESSAIS SONT FINIS");
      setBanner("TERMINÉ : vous pouvez me l'écrire");
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  /** Remet la vidéo en lecture si elle s'est arrêtée (vidéo d'exemple courte), et attend qu'elle joue. */
  async function ensurePlaying(restart: boolean) {
    const from = Date.now();
    if (restart || live.current.state === "ended") seekTo(0, "seekTo 0");
    send(playerCommand("play"), "play");
    await waitFor(() => live.current.state === "playing" && live.current.playingAt >= from - 50, 3_000);
  }

  /** Reprise après une pause propre : « play », puis notre image retirée peu après « lecture ». Rend le délai (ms). */
  async function resumeUnderCover(): Promise<number | null> {
    const from = Date.now();
    live.current.coverUntilTime = coverShown.current;
    // Reprendre un peu AVANT l'image posée : quand notre image est retirée, la vidéo est à cet instant précis.
    const at = coverTime.current;
    if (coverShown.current && at !== null) {
      const target = Math.max(0, at - LIFT_AFTER_PLAYING_MS / 1000);
      seekTo(target, `seekTo ${target.toFixed(2)} (reprise)`);
    }
    send(playerCommand("play"), "play (reprise)");
    const lifted = await waitFor(() => !live.current.coverUntilTime, 2_000);
    if (!lifted) {
      live.current.coverUntilTime = false;
      showCover(null);
    }
    return lifted ? Date.now() - from : null;
  }

  /** Le temps de la vidéo à l'instant `at` : dernier temps annoncé (toutes les 0,5 s) plus le temps écoulé. */
  function estimateTime(at: number): number | null {
    const last = live.current.times[live.current.times.length - 1];
    const { seekAt, seekTarget, state, playingAt } = live.current;
    // Aucun temps annoncé depuis le dernier saut : on part du temps visé.
    if (seekAt > 0 && (!last || last.at < seekAt)) {
      const played = state === "playing" && playingAt >= seekAt ? Math.min(Math.max(0, at - playingAt) / 1000, 1.5) : 0;
      return seekTarget + played;
    }
    if (!last) return null;
    const elapsed = live.current.state === "playing" ? Math.min(Math.max(0, at - last.at) / 1000, 1) : 0;
    return last.time + elapsed;
  }

  /** Les morceaux demandés, pris ENSEMBLE (même instant) par l'instantané, sans arrêter la vidéo. Deux moitiés
   * restent chacune sous le plafond de 1 600 px du module : l'image garde tous les pixels de l'écran. */
  async function captureParts(rects: Rect[]): Promise<CoverPart[] | null> {
    const viewTag = frameRef.current ? findNodeHandle(frameRef.current) : null;
    if (typeof viewTag !== "number") return null;
    try {
      const uris = await Promise.all(rects.map((rect) => capturePlayerRaw(viewTag, "snapshot-live", rect)));
      return uris.map((uri, index) => ({ uri, top: rects[index]!.y, height: rects[index]!.height }));
    } catch (error) {
      log(`image non prise : ${error instanceof Error ? error.message.slice(0, 80) : "erreur"}`);
      return null;
    }
  }

  const wholeRect = (): Rect[] => [{ x: 0, y: 0, width: playerWidth, height: playerHeight }];
  const halfRects = (): Rect[] => {
    const half = Math.round(playerHeight / 2);
    return [
      { x: 0, y: 0, width: playerWidth, height: half },
      { x: 0, y: half, width: playerWidth, height: playerHeight - half },
    ];
  };

  /** La pause propre : l'image (prise en lecture), AFFICHÉE, puis seulement « pause ». Aucune mesure pendant. */
  async function pauseClean(sharp: boolean, forcedTime?: number): Promise<{ parts: CoverPart[] | null; takenMs: number; shownMs: number }> {
    const tapAt = Date.now();
    const time = forcedTime ?? estimateTime(tapAt);
    const parts = await captureParts(sharp ? halfRects() : wholeRect());
    const takenMs = Date.now() - tapAt;
    if (parts) {
      await mountCover(parts);
      coverTime.current = time === null ? null : time + (forcedTime === undefined ? FRAME_DELAY_S : 0);
    }
    const shownMs = Date.now() - tapAt;
    send(playerCommand("pause"), "pause (après l'image affichée)");
    return { parts, takenMs, shownMs };
  }

  /** La démonstration. Partie 1, pour les yeux : la vidéo joue, une pause propre (image à pleine résolution), deux
   * moments annoncés pour une capture d'écran de l'iPhone. Partie 2, automatique : la même image de la vidéo atteinte
   * de trois façons, l'écart entre notre image et la vidéo à la pause et à la reprise, puis l'envoi des images au
   * journal du Mac. */
  async function runDemo() {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    const summary: Record<string, unknown> = { reglage: SETTINGS[0]!.label, densite: PixelRatio.get(), lecteurPt: [playerWidth, playerHeight] };
    try {
      setBanner("Démonstration · ne touchez à rien");
      await mountSetting(SETTINGS[0]!);
      if (!(await waitFor(() => live.current.ready, 15_000))) {
        summary.arret = "pas pret";
        return;
      }
      send(playerCommand("mute"), "mute");
      await ensurePlaying(true);

      // PARTIE 1 · pour les yeux, et deux captures d'écran de l'iPhone (la seule preuve de ce que l'écran montre).
      setBanner("La vidéo joue");
      await wait(2_500);
      setBanner("CAPTURE D'ÉCRAN n° 1 MAINTENANT (la vidéo joue)");
      await wait(4_500);
      const first = await pauseClean(true);
      setBanner("CAPTURE D'ÉCRAN n° 2 MAINTENANT (en pause)");
      await wait(6_000);
      setBanner("Reprise");
      const firstResume = await resumeUnderCover();
      await wait(2_500);
      const second = await pauseClean(true);
      setBanner("En pause");
      await wait(2_500);
      setBanner("Reprise");
      const secondResume = await resumeUnderCover();
      await wait(1_200);
      summary.partie1 = [
        { imagePriseMs: first.takenMs, imageAfficheeMs: first.shownMs, repriseMs: firstResume },
        { imagePriseMs: second.takenMs, imageAfficheeMs: second.shownMs, repriseMs: secondResume },
      ];

      // PARTIE 2 · mesures automatiques : plus rien à regarder.
      setBanner("Mesures automatiques (40 s) · vous pouvez poser l'iPhone");
      const top = halfRects()[0]!;
      const takeTop = async () => (await captureParts([top]))?.[0]?.uri ?? null;
      const duration = live.current.duration > 0 ? live.current.duration : 10;
      const mark = Math.max(2, Math.min(8, Math.floor(duration - 2)));

      // a) La MÊME image de la vidéo, atteinte de trois façons : après 5 s de lecture continue, 0,5 s après un saut,
      // et par le pas (pause, saut, courte lecture). Si l'image est plus molle juste après un saut, on le verra.
      const reach = async (from: number) => {
        seekTo(from, `seekTo ${from.toFixed(1)}`);
        send(playerCommand("play"), "play");
        const reached = await waitFor(() => (estimateTime(Date.now()) ?? -1) >= mark, (mark - from) * 1000 + 5_000);
        return { reached, uri: await takeTop(), time: live.current.time };
      };
      const long = await reach(Math.max(0, mark - 5));
      const short = await reach(Math.max(0, mark - 0.5));
      send(playerCommand("pause"), "pause");
      await wait(500);
      const stepAt = Date.now();
      seekTo(mark, `seekTo ${mark.toFixed(1)}`);
      send(playerCommand("play"), "play (courte lecture)");
      await waitFor(() => live.current.state === "playing" && live.current.playingAt >= stepAt, 1_500);
      await wait(120);
      const step = { reached: true, uri: await takeTop(), time: live.current.time };
      const same: Record<string, unknown> = { repere: mark, duree: duration };
      for (const [name, one] of [["longue", long], ["courte", short], ["pas", step]] as const) {
        same[name] = { atteint: one.reached, tempsAnnonce: one.time, detail: one.uri ? await centerDetail(one.uri) : null, luminosite: one.uri ? await meanLight(one.uri) : null };
      }
      summary.memeImage = same;

      // b) La pause et la reprise : l'image qui joue SOUS la nôtre quand elle apparaît, puis quand on la retire.
      const variants = [
        { name: "saut 0,15 s, retrait 150 ms", seek: true, lead: 0.15, lift: 150 },
        { name: "sans saut, retrait 150 ms", seek: false, lead: 0, lift: 150 },
        { name: "saut 0,30 s, retrait 300 ms", seek: true, lead: 0.3, lift: 300 },
        { name: "saut 0,05 s, retrait 50 ms", seek: true, lead: 0.05, lift: 50 },
      ];
      const transitions: unknown[] = [];
      for (const variant of variants) {
        if (live.current.state !== "playing") await ensurePlaying(live.current.state === "ended");
        await wait(1_600);
        const tapAt = Date.now();
        const time = estimateTime(tapAt);
        const parts = await captureParts(halfRects());
        if (!parts) continue;
        await mountCover(parts);
        const shownMs = Date.now() - tapAt;
        const under = await takeTop();
        send(playerCommand("pause"), "pause (après l'image affichée)");
        await wait(1_200);
        const from = Date.now();
        if (variant.seek && time !== null) seekTo(Math.max(0, time + FRAME_DELAY_S - variant.lead), "seekTo (reprise)");
        send(playerCommand("play"), "play (reprise)");
        const playing = await waitFor(() => live.current.state === "playing" && live.current.playingAt >= from, 2_000);
        const playingMs = Date.now() - from;
        await wait(variant.lift);
        const atLift = await takeTop();
        clearCover();
        await wait(200);
        const after = await takeTop();
        const coverGray = await tinyGray(parts[0]?.uri);
        const liftGray = await tinyGray(atLift);
        transitions.push({
          variante: variant.name,
          imageAfficheeMs: shownMs,
          lectureAnnoncee: playing,
          lectureMs: playingMs,
          ecartPause: grayDiff(coverGray, await tinyGray(under)),
          ecartRetrait: grayDiff(coverGray, liftGray),
          ecart200ms: grayDiff(liftGray, await tinyGray(after)),
          luminositeRetrait: atLift ? await meanLight(atLift) : null,
        });
      }
      summary.transitions = transitions;
      send(playerCommand("pause"), "pause (fin)");

      // c) Les images elles-mêmes partent dans le journal du Mac.
      setBanner("Envoi des images au Mac (10 s)");
      await exportFile(first.parts?.[0]?.uri, "pause1-haut");
      await exportFile(first.parts?.[1]?.uri, "pause1-bas");
      await exportCrop(long.uri, "meme-longue");
      await exportCrop(short.uri, "meme-courte");
      await exportCrop(step.uri, "meme-pas");
      summary.erreurs = live.current.errors;
      setBanner("TERMINÉ : vous pouvez me l'écrire");
    } catch (error) {
      summary.arret = "exception";
      summary.message = error instanceof Error ? error.message.slice(0, 120) : "erreur";
    } finally {
      console.info("[tiktok-essai] RESULTAT-DEMO", JSON.stringify(summary));
      console.info("[tiktok-essai] LA DEMONSTRATION EST FINIE");
      running.current = false;
      setBusy(false);
    }
  }

  // Ouverture avec ?auto=1 (les cinq réglages) ou ?demo=1 (la démonstration) : une fois par lien. Un lien différent
  // (autre vidéo ?id=, ou &n= pour recommencer) relance l'essai même si l'écran est déjà ouvert.
  const autoKey = `${params.auto ?? ""}|${params.demo ?? ""}|${params.id ?? ""}|${params.n ?? ""}`;
  useEffect(() => {
    if (params.auto !== "1" && params.demo !== "1") return;
    if (autoStarted.current === autoKey) return;
    autoStarted.current = autoKey;
    const id = typeof params.id === "string" ? idFrom(params.id) : null;
    if (id) setVideoId(id);
    const timer = setTimeout(() => void (params.demo === "1" ? runDemo() : runSettings(SETTINGS, true)), 800);
    return () => clearTimeout(timer);
    // Une fois par lien : les essais ne lisent que des références et des réglages fixes.
  }, [autoKey]);

  /** La solution décidée : l'image d'abord (prise pendant la lecture), posée sur le lecteur, PUIS « pause ». */
  async function cleanPause() {
    setBusy(true);
    try {
      const done = await pauseClean(true);
      log(`pause propre : image prise en ${done.takenMs} ms, affichée en ${done.shownMs} ms`);
    } finally {
      setBusy(false);
    }
  }

  function resume() {
    void resumeUnderCover();
  }

  function choose(next: Setting) {
    setSetting(next);
    setShots([]);
    setMount((value) => value + 1);
  }

  function openTyped() {
    const id = idFrom(typed);
    if (!id) return;
    setVideoId(id);
    setShots([]);
    setMount((value) => value + 1);
  }

  const actions: { label: string; onPress: () => void; always?: boolean }[] = [
    { label: "DÉMONSTRATION (1 min)", onPress: () => void runDemo() },
    { label: "Tout mesurer (2 min)", onPress: () => void runSettings(SETTINGS, true) },
    { label: "Essayer ce réglage", onPress: () => void runSettings([setting], false) },
    { label: "Pause propre", onPress: () => void cleanPause() },
    { label: "Reprendre", onPress: resume, always: true },
    { label: "Pause de TikTok", onPress: () => send(playerCommand("pause"), "pause (seule)"), always: true },
    { label: "Lecture", onPress: () => send(playerCommand("play"), "play"), always: true },
    { label: "Son", onPress: () => send(playerCommand("unMute"), "unMute"), always: true },
    { label: "Muet", onPress: () => send(playerCommand("mute"), "mute"), always: true },
  ];

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text style={styles.title}>{`Essai TikTok · ${setting.label}`}</Text>
      {banner ? <Text style={styles.banner}>{banner}</Text> : null}
      <View style={{ width: playerWidth, height: playerHeight }}>
        {html ? (
          <EmbeddedPlayer
            key={`${videoId}-${setting.key}-${mount}`}
            html={html}
            baseUrl={baseUrl}
            width={playerWidth}
            height={playerHeight}
            scrollable={false}
            webRef={webRef}
            frameRef={frameRef}
            onMessage={onMessage}
            onLeave={() => log("lien du lecteur ignoré")}
            onLoadFailure={() => log("page non chargée")}
            onCrash={() => log("vue web arrêtée")}
          />
        ) : null}
        {layers.length > 0 ? (
          <View pointerEvents="none" style={styles.cover}>
            {layers.map((layer) =>
              layer.parts.map((part) => (
                <Image
                  key={`${layer.id}-${part.top}`}
                  source={{ uri: part.uri }}
                  onLoad={() => onPartLoad(layer.id)}
                  onError={() => onPartLoad(layer.id)}
                  style={{ position: "absolute", left: 0, top: part.top, width: playerWidth, height: part.height }}
                  resizeMode="stretch"
                />
              )),
            )}
          </View>
        ) : null}
      </View>
      <Text style={styles.caption}>{`temps annoncé : ${shownTime}${layers.length > 0 ? " · NOTRE IMAGE est posée" : ""}`}</Text>
      <View style={styles.row}>
        {SETTINGS.map((one) => (
          <Pressable key={one.key} accessibilityRole="button" disabled={busy} onPress={() => choose(one)} style={[styles.button, one.key === setting.key ? styles.buttonOn : null]}>
            <Text style={styles.buttonLabel}>{one.label}</Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.row}>
        {actions.map((action) => (
          <Pressable key={action.label} accessibilityRole="button" disabled={busy && !action.always} onPress={action.onPress} style={styles.button}>
            <Text style={styles.buttonLabel}>{action.label}</Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.row}>
        <TextInput value={typed} onChangeText={setTyped} placeholder="lien ou identifiant TikTok" autoCapitalize="none" autoCorrect={false} style={styles.input} />
        <Pressable accessibilityRole="button" disabled={busy} onPress={openTyped} style={styles.button}>
          <Text style={styles.buttonLabel}>Ouvrir</Text>
        </Pressable>
      </View>
      <View style={styles.shots}>
        {shots.map((shot) => (
          <View key={shot.key} style={styles.shot}>
            {shot.uri ? <Image source={{ uri: shot.uri }} style={{ width: 96, height: 171 }} resizeMode="contain" /> : <View style={{ width: 96, height: 171 }} />}
            <Text style={styles.shotCaption}>{shot.label}</Text>
            <Text style={styles.shotCaption}>{shot.error ? `ÉCHEC ${shot.error}` : `lum. ${shot.light ?? "?"} · dét. ${shot.detail ?? "?"} · ${shot.ms} ms`}</Text>
          </View>
        ))}
      </View>
      <View style={styles.log}>
        {lines.map((line, index) => (
          <Text key={`${index}-${line}`} style={styles.logLine}>
            {line}
          </Text>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  content: { padding: space.md, paddingTop: space.xl * 2, gap: space.sm, alignItems: "center" },
  title: { fontSize: font.secondary, color: color.encre },
  banner: { fontSize: font.secondary, fontWeight: "600", color: color.encre, textAlign: "center" },
  row: { flexDirection: "row", flexWrap: "wrap", gap: space.xs, justifyContent: "center", alignItems: "center" },
  button: { paddingHorizontal: space.sm, paddingVertical: space.sm, borderRadius: radius.piece, borderWidth: 1, borderColor: color.filet, backgroundColor: color.surface },
  buttonOn: { borderColor: color.vert, borderWidth: 2 },
  buttonLabel: { fontSize: font.caption, color: color.encre },
  cover: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, overflow: "hidden", borderRadius: radius.piece, borderCurve: "continuous" },
  caption: { fontSize: font.caption, color: color.acier },
  input: { minWidth: 200, borderWidth: 1, borderColor: color.filet, borderRadius: radius.piece, paddingHorizontal: space.sm, paddingVertical: space.sm, fontSize: font.caption, color: color.encre, backgroundColor: color.surface },
  shots: { flexDirection: "row", flexWrap: "wrap", gap: space.sm, justifyContent: "center" },
  shot: { width: 104, alignItems: "center", gap: 2 },
  shotCaption: { fontSize: 10, color: color.acier, textAlign: "center" },
  log: { alignSelf: "stretch", gap: 1 },
  logLine: { fontSize: 10, color: color.acier, fontVariant: ["tabular-nums"] },
}));
