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
import { Animated, Image, PixelRatio, Platform, Pressable, ScrollView, Text, TextInput, View, findNodeHandle, useWindowDimensions } from "react-native";
import { Redirect, useLocalSearchParams } from "expo-router";
import * as Clipboard from "expo-clipboard";
import { Directory, File, Paths } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import { EmbeddedPlayer } from "@/components/embedded-player";
import { PUBLIC_WEB_URL } from "@/constants/brand";
import { lookupVideoLink } from "@/lib/api";
import { tiktokHostPage } from "@/lib/player-host-page";
import { TIKTOK_OFFICIAL_PARAMS, TIKTOK_PLAYER_PARAMS, playerBaseUrl } from "@/lib/player-link";
import { capturePlayerRaw, holdPlayerFrame, playerHoldAvailable, releasePlayerFrame, type RawCaptureMethod } from "@/lib/player-snapshot";
import { PLAYER_SNAPSHOT_FOLDER } from "@/lib/player-snapshot-files";
import { frameSharpness, isBlurryFrame, playerCommand, seekCommand, type HostMessage } from "@/lib/player-state";
import { base64ToBytes, decodePngSample } from "@/lib/png-pixels";
import { discardLocalFile } from "@/lib/video-frames";
import { color, font, radius, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

export default function TiktokEssai() {
  if (!__DEV__) return <Redirect href="/" />;
  if (Platform.OS !== "ios") return <Redirect href="/" />;
  return <Essai />;
}

/** Numéro de cette version de l'écran d'essai, affiché dans son titre. Un lien qui demande une version plus récente
 * (&v=) n'est pas exécuté par une app restée sur un ancien code : elle dit de fermer et de rouvrir l'app. */
const ESSAI_VERSION = 9;

/** La vidéo d'exemple de la documentation du lecteur intégré de TikTok (10,6 s). */
const EXAMPLE_ID = "6718335390845095173";

type Method = RawCaptureMethod;

interface Setting {
  key: string;
  label: string;
  scale: number;
  params: string;
  /** Identité de navigateur annoncée (essai) ; absent : celle d'iOS. */
  userAgent?: string;
}

/** L'identité de Safari sur un ordinateur : TikTok envoie-t-il alors une vidéo plus fine à son lecteur ? */
const DESKTOP_AGENT = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15";

const SETTINGS: Setting[] = [
  { key: "A", label: "A · 0,5 · build 9", scale: 0.5, params: TIKTOK_OFFICIAL_PARAMS },
  { key: "B", label: "B · 1 · build 9", scale: 1, params: TIKTOK_OFFICIAL_PARAMS },
  { key: "C", label: "C · 1 · build 6", scale: 1, params: TIKTOK_PLAYER_PARAMS },
  { key: "D", label: "D · 0,5 · build 6", scale: 0.5, params: TIKTOK_PLAYER_PARAMS },
  { key: "E", label: "E · 0,75 · build 9", scale: 0.75, params: TIKTOK_OFFICIAL_PARAMS },
  // La vidéo reprend au début (comme dans TikTok) au lieu de finir sur l'écran des vidéos suggérées.
  { key: "F", label: "F · 0,5 · en boucle", scale: 0.5, params: TIKTOK_OFFICIAL_PARAMS.replace("loop=0", "loop=1") },
  // Le lecteur de TikTok se croit trois fois plus grand (autant de points que l'écran a de pixels) : envoie-t-il alors
  // une vidéo plus fine ?
  { key: "G", label: "G · 0,33 · en boucle", scale: 1 / 3, params: TIKTOK_OFFICIAL_PARAMS.replace("loop=0", "loop=1") },
  // Le même, annoncé comme un ordinateur.
  { key: "H", label: "H · 0,33 · ordinateur", scale: 1 / 3, params: TIKTOK_OFFICIAL_PARAMS.replace("loop=0", "loop=1"), userAgent: DESKTOP_AGENT },
];

/** ESSAI « image renforcée » : une page de l'app, sans réseau, qui accentue les contours d'une image (masque flou
 * sur la luminance : flou binomial 5 points appliqué deux fois, puis image + quantité × (image − flou)). Lent ici
 * (quelques dixièmes de seconde) ; la vraie version serait dans la partie native, instantanée. */
const ENHANCE_HTML = `<!doctype html><html><head><meta name="viewport" content="width=device-width"></head><body><script>
(function () {
  var seen = {};
  function post(o) { window.ReactNativeWebView.postMessage(JSON.stringify(o)); }
  function blur(src, dst, tmp, w, h) {
    var x, y, r;
    for (y = 0; y < h; y++) {
      r = y * w;
      for (x = 0; x < w; x++) {
        var a = x > 1 ? x - 2 : 0, b = x > 0 ? x - 1 : 0, c = x < w - 1 ? x + 1 : w - 1, d = x < w - 2 ? x + 2 : w - 1;
        tmp[r + x] = (src[r + a] + 4 * src[r + b] + 6 * src[r + x] + 4 * src[r + c] + src[r + d]) / 16;
      }
    }
    for (y = 0; y < h; y++) {
      var ya = (y > 1 ? y - 2 : 0) * w, yb = (y > 0 ? y - 1 : 0) * w, yc = (y < h - 1 ? y + 1 : h - 1) * w, yd = (y < h - 2 ? y + 2 : h - 1) * w;
      r = y * w;
      for (x = 0; x < w; x++) dst[r + x] = (tmp[ya + x] + 4 * tmp[yb + x] + 6 * tmp[r + x] + 4 * tmp[yc + x] + tmp[yd + x]) / 16;
    }
  }
  function sharpen(img, amount) {
    var w = img.naturalWidth, h = img.naturalHeight, n = w * h;
    var c = document.createElement('canvas');
    c.width = w; c.height = h;
    var g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    var d = g.getImageData(0, 0, w, h), p = d.data;
    var L = new Float32Array(n), B = new Float32Array(n), B2 = new Float32Array(n), T = new Float32Array(n);
    var i, j, k;
    for (i = 0, j = 0; i < n; i++, j += 4) L[i] = 0.299 * p[j] + 0.587 * p[j + 1] + 0.114 * p[j + 2];
    blur(L, B, T, w, h);
    blur(B, B2, T, w, h);
    for (i = 0, j = 0; i < n; i++, j += 4) {
      k = (L[i] - B2[i]) * amount;
      if (k > 48) k = 48; else if (k < -48) k = -48;
      p[j] = p[j] + k; p[j + 1] = p[j + 1] + k; p[j + 2] = p[j + 2] + k;
    }
    g.putImageData(d, 0, 0);
    return c.toDataURL('image/jpeg', 0.95);
  }
  function onMessage(e) {
    var m;
    try { m = JSON.parse(e.data); } catch (err) { return; }
    if (!m || !m.id || seen[m.id]) return;
    seen[m.id] = true;
    var img = new Image();
    img.onload = function () {
      var t = Date.now();
      try { var out = sharpen(img, m.amount); post({ id: m.id, ms: Date.now() - t, width: img.naturalWidth, data: out }); } catch (err) { post({ id: m.id, error: String(err) }); }
    };
    img.onerror = function () { post({ id: m.id, error: 'image' }); };
    img.src = 'data:image/jpeg;base64,' + m.data;
  }
  window.addEventListener('message', onMessage);
  document.addEventListener('message', onMessage);
})();
</script></body></html>`;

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

/** Retard estimé entre la demande d'image et l'image prise (l'instantané attend le prochain rafraîchissement). */
const FRAME_DELAY_S = 0.03;

const freshLive = (): Live => ({ startedAt: Date.now(), ready: false, state: "?", time: -1, duration: 0, times: [], errors: [], playingAt: 0, coverUntilTime: false, seekAt: 0, seekTarget: 0 });

/** Délai entre « lecture » annoncé par TikTok et le retrait de notre image : l'écran de pause de TikTok a disparu
 * 100 ms après « play » (mesures du 11 décembre sur iPhone). */
const LIFT_AFTER_PLAYING_MS = 150;

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Range une image « data: » dans le dossier des instantanés (vidé à chaque lancement) et rend son adresse. */
function saveDataImage(dataUri: string): string | null {
  try {
    const folder = new Directory(Paths.cache, PLAYER_SNAPSHOT_FOLDER);
    folder.create({ idempotent: true, intermediates: true });
    const file = new File(folder, `essai-renforcee-${Date.now()}.jpg`);
    file.create({ overwrite: true });
    file.write(base64ToBytes(dataUri.slice(dataUri.indexOf(",") + 1)));
    return file.uri;
  } catch {
    return null;
  }
}

/** Les mesures du contrôle de l'app sur une petite copie de 96 px : luminosité moyenne, netteté des bords, et son
 * verdict « fond flou » (isBlurryFrame, lib/player-state.ts). */
async function judge(uri: string | null | undefined): Promise<{ light: number; sharpness: number | null; blurry: boolean } | null> {
  if (!uri) return null;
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
    const sharpness = frameSharpness(sample);
    return { light: Math.round(sum / sample.gray.length), sharpness: sharpness === null ? null : Math.round(sharpness * 100) / 100, blurry: isBlurryFrame(sample) };
  } catch {
    return null;
  }
}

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

/** Toute l'image, réduite à 360 px de large : pour voir depuis le Mac ce qu'elle contient. */
async function exportSmall(uri: string | null | undefined, name: string): Promise<void> {
  if (!uri) return;
  try {
    const context = ImageManipulator.manipulate(uri);
    context.resize({ width: 360 });
    const rendered = await context.renderAsync();
    const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.8, base64: true });
    discardLocalFile(saved.uri);
    if (saved.base64) await logChunks(name, saved.base64, 0);
  } catch (error) {
    console.info(`[tiktok-essai] IMAGE-ECHEC ${name} ${error instanceof Error ? error.message.slice(0, 80) : "erreur"}`);
  }
}

/** Finesse réelle d'une image : l'écart moyen entre pixels voisins dans un carré central de 512 px, à pleine taille
 * puis réduit de moitié. Une image agrandie depuis peu de pixels (vidéo en basse définition) perd peu de détail à la
 * réduction : le rapport « pleine / moitié » reste près de 0,5 ; une image vraiment fine monte vers 0,7 et plus. */
async function fineness(uri: string | null | undefined): Promise<{ full: number; half: number; ratio: number } | null> {
  if (!uri) return null;
  try {
    const { width, height } = await imageSize(uri);
    const side = Math.min(512, width, height);
    if (side < 128) return null;
    const measure = async (target: number): Promise<number | null> => {
      const context = ImageManipulator.manipulate(uri);
      context.crop({ originX: Math.round((width - side) / 2), originY: Math.round((height - side) / 2), width: side, height: side });
      if (target !== side) context.resize({ width: target, height: target });
      const rendered = await context.renderAsync();
      const saved = await rendered.saveAsync({ format: SaveFormat.PNG, base64: true });
      discardLocalFile(saved.uri);
      if (!saved.base64) return null;
      const { gray, width: w, height: h } = decodePngSample(base64ToBytes(saved.base64));
      let sum = 0;
      let count = 0;
      for (let y = 0; y < h - 1; y += 1) {
        for (let x = 0; x < w - 1; x += 1) {
          const here = gray[y * w + x] ?? 0;
          sum += Math.abs(here - (gray[y * w + x + 1] ?? 0)) + Math.abs(here - (gray[(y + 1) * w + x] ?? 0));
          count += 2;
        }
      }
      return count > 0 ? sum / count : null;
    };
    const full = await measure(side);
    const half = await measure(Math.round(side / 2));
    if (full === null || half === null || half <= 0) return null;
    return { full: Math.round(full * 100) / 100, half: Math.round(half * 100) / 100, ratio: Math.round((full / half) * 100) / 100 };
  } catch {
    return null;
  }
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

/** L'identifiant d'une vidéo TikTok depuis un texte : un lien complet, un identifiant, ou un lien court de TikTok
 * (« Copier le lien » dans TikTok), que notre serveur sait reconnaître comme pour un partage dans l'app. */
async function resolveVideoId(text: string): Promise<string | null> {
  const direct = idFrom(text);
  if (direct) return direct;
  const link = /https?:\/\/\S+/.exec(text)?.[0];
  if (!link) return null;
  try {
    const found = await lookupVideoLink(link);
    if (found.link?.platform === "tiktok" && /^\d{6,25}$/.test(found.link.videoKey)) return found.link.videoKey;
  } catch {
    // Serveur injoignable ou lien refusé : rien à ouvrir.
  }
  return null;
}

function Essai() {
  const params = useLocalSearchParams<{ id?: string; auto?: string; demo?: string; taille?: string; coller?: string; n?: string; v?: string }>();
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
  /** La vue figée (module natif du build 10) est-elle posée ? */
  const frozen = useRef(false);
  /** La page cachée qui renforce une image, et ses demandes en cours. */
  const enhanceRef = useRef<WebView>(null);
  const enhancePending = useRef(new Map<number, (out: { data: string; ms: number } | null) => void>());
  const enhanceSeq = useRef(0);
  /** Opacité de notre image posée (fondu de l'image renforcée). */
  const [coverOpacity] = useState(() => new Animated.Value(1));

  const playerWidth = Math.min(Math.round(screenWidth - space.md * 2), 343);
  const playerHeight = Math.round((playerWidth * 16) / 9);

  const log = (text: string) => {
    const line = `${String(Date.now() - live.current.startedAt).padStart(6, " ")} ms  ${text}`;
    console.info("[tiktok-essai]", line);
    setLines((list) => [...list.slice(-11), line]);
  };

  /** Pose une image (ses morceaux) sur le lecteur ; la promesse est tenue quand elle est VRAIMENT affichée (ou
   * après 500 ms), et les images précédentes sont alors retirées. */
  function mountCover(parts: CoverPart[], fade = false): Promise<void> {
    layerSeq.current += 1;
    const id = layerSeq.current;
    coverShown.current = true;
    coverOpacity.setValue(fade ? 0 : 1);
    const shown = new Promise<void>((resolve) => {
      layerLoads.current.set(id, { left: parts.length, resolve });
    });
    setLayers((list) => [...list, { id, parts }]);
    return Promise.race([shown, wait(500)]).then(() => {
      layerLoads.current.delete(id);
      setLayers((list) => list.filter((layer) => layer.id >= id));
      if (fade) Animated.timing(coverOpacity, { toValue: 1, duration: 180, useNativeDriver: true }).start();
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
    const again = restart || live.current.state === "ended";
    if (again) seekTo(0, "seekTo 0");
    // Déjà en lecture : rien à attendre (TikTok n'annonce pas « lecture » une seconde fois).
    if (!again && live.current.state === "playing") return;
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

  /** LA PAUSE DU BUILD 10. La vue figée d'abord (une copie de ce que le lecteur montre, posée d'un coup), puis, du
   * même geste, la mise en pause et l'image nette (l'iPhone ne peint la vidéo qu'à l'arrêt) : les vidéos suggérées
   * de TikTok apparaissent SOUS la vue figée, jamais à l'écran. */
  async function freeze(method: Method = "redraw-now-full"): Promise<{ held: boolean; heldMs: number; uri: string | null; shotMs: number; error?: string }> {
    const tag = frameRef.current ? findNodeHandle(frameRef.current) : null;
    const tapAt = Date.now();
    const time = estimateTime(tapAt);
    if (typeof tag !== "number") return { held: false, heldMs: 0, uri: null, shotMs: 0, error: "vue absente" };
    // Les deux demandes partent l'une derrière l'autre : la vue figée est posée avant que la vidéo s'arrête.
    const holding = holdPlayerFrame(tag);
    let error: string | undefined;
    const shooting = capturePlayerRaw(tag, method).catch((reason: unknown) => {
      error = reason instanceof Error ? reason.message.slice(0, 80) : "erreur";
      return null;
    });
    const held = await holding;
    const heldMs = Date.now() - tapAt;
    const uri = await shooting;
    const shotMs = Date.now() - tapAt;
    frozen.current = held;
    coverTime.current = time === null ? null : time + FRAME_DELAY_S;
    // L'image n'a pas pu être prise (app en retrait, le temps d'une capture d'écran d'iOS par exemple) : la vidéo
    // n'a donc pas été arrêtée par le module. On l'arrête par le message officiel.
    if (!uri) send(playerCommand("pause"), "pause (repli)");
    log(`pause : vue figée ${held ? "posée" : "ABSENTE"} en ${heldMs} ms · image ${uri ? "prise" : `NON prise (${error ?? "?"})`} en ${shotMs} ms`);
    return { held, heldMs, uri, shotMs, error };
  }

  /** ESSAI : renforce les contours d'une image (page cachée de l'app). null : pas de réponse en 4 s. */
  function enhance(base64: string, amount: number): Promise<{ data: string; ms: number } | null> {
    enhanceSeq.current += 1;
    const id = enhanceSeq.current;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        enhancePending.current.delete(id);
        resolve(null);
      }, 4_000);
      enhancePending.current.set(id, (out) => {
        clearTimeout(timer);
        resolve(out);
      });
      enhanceRef.current?.postMessage(JSON.stringify({ id, amount, data: base64 }));
    });
  }

  function onEnhanced(event: WebViewMessageEvent) {
    try {
      const message = JSON.parse(event.nativeEvent.data) as { id?: number; data?: string; ms?: number; error?: string };
      if (typeof message.id !== "number") return;
      const done = enhancePending.current.get(message.id);
      if (!done) return;
      enhancePending.current.delete(message.id);
      if (message.error) log(`image renforcée : ${message.error}`);
      done(typeof message.data === "string" ? { data: message.data, ms: message.ms ?? 0 } : null);
    } catch {
      // Message illisible : la demande expirera.
    }
  }

  /** ESSAI : la pause du build 10, puis l'image nette RENFORCÉE posée en fondu par-dessus la vue figée. */
  async function freezeEnhanced(amount: number): Promise<{ held: boolean; uri: string | null; enhancedMs: number | null; data: string | null }> {
    const done = await freeze();
    if (!done.uri) return { held: done.held, uri: null, enhancedMs: null, data: null };
    const from = Date.now();
    let data: string | null = null;
    try {
      const out = await enhance(await new File(done.uri).base64(), amount);
      if (out) {
        // Rangée dans un fichier (plus léger à afficher qu'une adresse « data: » d'un mégaoctet).
        data = saveDataImage(out.data) ?? out.data;
        await mountCover([{ uri: data, top: 0, height: playerHeight }], true);
      }
    } catch (reason) {
      log(`image renforcée : ${reason instanceof Error ? reason.message.slice(0, 80) : "erreur"}`);
    }
    const enhancedMs = data ? Date.now() - from : null;
    log(`image renforcée ${data ? `posée en ${enhancedMs} ms` : "ABSENTE"}`);
    return { held: done.held, uri: done.uri, enhancedMs, data };
  }

  /** La reprise : la vidéo repart un peu avant l'image figée, et la vue figée est retirée quand elle y est. */
  async function thaw(): Promise<number | null> {
    const tag = frameRef.current ? findNodeHandle(frameRef.current) : null;
    const from = Date.now();
    const at = coverTime.current;
    if (at !== null) seekTo(Math.max(0, at - LIFT_AFTER_PLAYING_MS / 1000), "seekTo (reprise)");
    send(playerCommand("play"), "play (reprise)");
    const playing = await waitFor(() => live.current.state === "playing" && live.current.playingAt >= from, 2_000);
    await wait(LIFT_AFTER_PLAYING_MS);
    if (typeof tag === "number") await releasePlayerFrame(tag, 0);
    if (coverShown.current) clearCover();
    frozen.current = false;
    coverTime.current = null;
    log("vue figée retirée (lecture reprise)");
    return playing ? Date.now() - from : null;
  }

  /** La démonstration (module natif du build 10), sur la vidéo en boucle. Partie 1, pour les yeux : quatre pauses,
   * en alternant l'image telle quelle (la vue figée) et l'image renforcée (essai). Partie 2, automatique : huit pauses
   * de suite pour compter combien d'images sortent propres (ni vidéos suggérées, ni fond flou), puis l'envoi de
   * quelques images au journal du Mac. */
  async function runDemo() {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    const looping = SETTINGS.find((one) => one.key === "F") ?? SETTINGS[0]!;
    const summary: Record<string, unknown> = { reglage: looping.label, densite: PixelRatio.get(), lecteurPt: [playerWidth, playerHeight], vueFigee: playerHoldAvailable() };
    try {
      if (!playerHoldAvailable()) {
        summary.arret = "ancienne app";
        setBanner("Il faut d'abord installer la NOUVELLE version de développement");
        return;
      }
      setBanner("Démonstration · ne touchez à rien, pas de capture d'écran");
      await mountSetting(looping);
      if (!(await waitFor(() => live.current.ready, 15_000))) {
        summary.arret = "pas pret";
        return;
      }
      send(playerCommand("mute"), "mute");
      await ensurePlaying(true);

      // PARTIE 1 · pour les yeux : la même pause, telle quelle puis renforcée, deux fois.
      const shown: unknown[] = [];
      let plainUri: string | null = null;
      let enhancedData: string | null = null;
      let enhancedFrom: string | null = null;
      for (let index = 0; index < 4; index += 1) {
        const enhanced = index % 2 === 1;
        setBanner("La vidéo joue");
        await wait(index === 0 ? 3_500 : 3_000);
        if (enhanced) {
          const done = await freezeEnhanced(0.9);
          setBanner(`PAUSE ${index + 1} · image RENFORCÉE (essai)`);
          if (done.data && !enhancedData) {
            enhancedData = done.data;
            enhancedFrom = done.uri;
          }
          await wait(5_000);
          shown.push({ pause: index + 1, renforcee: true, figee: done.held, prise: done.uri !== null, renforceeMs: done.enhancedMs });
        } else {
          const done = await freeze();
          setBanner(`PAUSE ${index + 1} · image telle quelle`);
          if (done.uri && !plainUri) plainUri = done.uri;
          await wait(4_500);
          shown.push({ pause: index + 1, renforcee: false, figee: done.held, figeeMs: done.heldMs, prise: done.uri !== null, imageMs: done.shotMs, erreur: done.error });
        }
        setBanner("Reprise");
        const resumedMs = await thaw();
        (shown[shown.length - 1] as Record<string, unknown>).repriseMs = resumedMs;
      }
      summary.pauses = shown;

      // PARTIE 2 · fiabilité : huit pauses de suite. Avant chacune, une image prise en lecture (le fond flou, de même
      // luminosité que la vidéo) sert de repère : une image bien plus sombre contient les vidéos suggérées.
      setBanner("Essai de fiabilité (35 s) · posez l'iPhone, pas de capture d'écran");
      const tag = frameRef.current ? findNodeHandle(frameRef.current) : null;
      const trials: { reference: string | null; held: boolean; heldMs: number; uri: string | null; shotMs: number; error?: string; resumedMs: number | null }[] = [];
      for (let index = 0; index < 8; index += 1) {
        await ensurePlaying(false);
        await wait(1_300 + (index % 3) * 250);
        let reference: string | null = null;
        try {
          if (typeof tag === "number") reference = await capturePlayerRaw(tag, "redraw-live");
        } catch {
          reference = null;
        }
        const done = await freeze();
        await wait(700);
        const resumedMs = await thaw();
        trials.push({ reference, held: done.held, heldMs: done.heldMs, uri: done.uri, shotMs: done.shotMs, error: done.error, resumedMs });
      }
      // La fin se fait sur une vue figée : aucune vidéo suggérée à l'écran pendant les mesures.
      await ensurePlaying(false);
      await wait(1_000);
      await freeze();
      const verdicts: unknown[] = [];
      const counts = { propre: 0, suggestions: 0, floue: 0, echec: 0 };
      let firstBad: string | null = null;
      for (const [index, trial] of trials.entries()) {
        const reference = await judge(trial.reference);
        const image = await judge(trial.uri);
        let verdict: keyof typeof counts = "propre";
        if (!image) verdict = "echec";
        else if (reference && reference.light > 20 && image.light < reference.light * 0.6) verdict = "suggestions";
        else if (image.blurry) verdict = "floue";
        counts[verdict] += 1;
        if (verdict !== "propre" && verdict !== "echec" && !firstBad) firstBad = trial.uri;
        verdicts.push({ essai: index + 1, verdict, figee: trial.held, figeeMs: trial.heldMs, imageMs: trial.shotMs, repriseMs: trial.resumedMs, luminosite: image?.light ?? null, repere: reference?.light ?? null, nettete: image?.sharpness ?? null, erreur: trial.error });
      }
      summary.fiabilite = counts;
      summary.essais = verdicts;
      // La finesse réelle de la vidéo (image de la première pause), pour comparer les vidéos entre elles.
      summary.finesse = await fineness(plainUri);

      // Les images elles-mêmes partent dans le journal du Mac.
      setBanner("Envoi des images au Mac (10 s)");
      await exportSmall(plainUri, "telle-entiere");
      await exportCrop(plainUri, "telle-centre");
      await exportCrop(enhancedFrom, "avant-renfort-centre");
      await exportCrop(enhancedData, "renforcee-centre");
      await exportSmall(firstBad, "mauvaise-entiere");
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

  /** TikTok envoie-t-il une vidéo plus fine quand son lecteur se croit plus grand ? La même vidéo, aux mêmes instants,
   * avec le lecteur à sa taille (B), deux fois plus grand (F), trois fois plus grand (G), puis annoncé comme un
   * ordinateur (H) ; la finesse de l'image
   * nette prise à la pause est mesurée pour chacun. Tout se passe sous la vue figée. */
  async function runSizes() {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    const summary: Record<string, unknown> = { densite: PixelRatio.get(), lecteurPt: [playerWidth, playerHeight] };
    try {
      if (!playerHoldAvailable()) {
        summary.arret = "ancienne app";
        setBanner("Il faut d'abord installer la NOUVELLE version de développement");
        return;
      }
      const tested = ["B", "F", "G", "H"].map((key) => SETTINGS.find((one) => one.key === key)).filter((one): one is Setting => one !== undefined);
      const taken: { setting: Setting; mark: number; time: number; uri: string | null; held: boolean }[] = [];
      for (const [index, one] of tested.entries()) {
        setBanner(`Mesure de la qualité · taille ${index + 1} sur ${tested.length} · ne touchez à rien`);
        await mountSetting(one);
        if (!(await waitFor(() => live.current.ready, 15_000))) continue;
        send(playerCommand("mute"), "mute");
        await ensurePlaying(true);
        await waitFor(() => live.current.duration > 0, 3_000);
        const duration = live.current.duration > 0 ? live.current.duration : 10;
        const marks = duration >= 12 ? [7.2, 10.2] : [Math.max(1.5, duration / 2)];
        for (const mark of marks) {
          await waitFor(() => (estimateTime(Date.now()) ?? -1) >= mark, 14_000);
          const done = await freeze();
          taken.push({ setting: one, mark, time: live.current.time, uri: done.uri, held: done.held });
          await wait(900);
          if (mark !== marks[marks.length - 1]) await thaw();
        }
      }
      setBanner("Calcul (10 s) · vous pouvez poser l'iPhone");
      const sizes: unknown[] = [];
      for (const [index, one] of taken.entries()) {
        const fine = await fineness(one.uri);
        const seen = await judge(one.uri);
        const size = one.uri ? await imageSize(one.uri).catch(() => null) : null;
        sizes.push({ reglage: one.setting.label, echelle: Math.round(one.setting.scale * 100) / 100, repere: one.mark, tempsAnnonce: one.time, figee: one.held, pixels: size ? [size.width, size.height] : null, detail: fine?.full ?? null, moitie: fine?.half ?? null, rapport: fine?.ratio ?? null, luminosite: seen?.light ?? null, nettete: seen?.sharpness ?? null });
        await exportCrop(one.uri, `taille-${one.setting.key}-${index}`);
      }
      summary.tailles = sizes;
      summary.erreurs = live.current.errors;
      setBanner("TERMINÉ : vous pouvez me l'écrire");
    } catch (error) {
      summary.arret = "exception";
      summary.message = error instanceof Error ? error.message.slice(0, 120) : "erreur";
    } finally {
      console.info("[tiktok-essai] RESULTAT-TAILLES", JSON.stringify(summary));
      console.info("[tiktok-essai] LA MESURE DES TAILLES EST FINIE");
      running.current = false;
      setBusy(false);
    }
  }

  // Ouverture avec ?auto=1 (les cinq réglages) ou ?demo=1 (la démonstration) : une fois par lien. Un lien différent
  // (autre vidéo ?id=, ou &n= pour recommencer) relance l'essai même si l'écran est déjà ouvert.
  const autoKey = `${params.auto ?? ""}|${params.demo ?? ""}|${params.taille ?? ""}|${params.coller ?? ""}|${params.id ?? ""}|${params.n ?? ""}`;
  useEffect(() => {
    if (params.auto !== "1" && params.demo !== "1" && params.taille !== "1") return;
    if (autoStarted.current === autoKey) return;
    autoStarted.current = autoKey;
    console.info("[tiktok-essai] VERSION", ESSAI_VERSION, "lien", params.v ?? "-");
    if (Number(params.v ?? 0) > ESSAI_VERSION) {
      setBanner("ANCIENNE VERSION : fermez l'app, rouvrez-la, puis rouvrez le lien");
      return;
    }
    const id = typeof params.id === "string" ? idFrom(params.id) : null;
    if (id) setVideoId(id);
    const start = () => void (params.taille === "1" ? runSizes() : params.demo === "1" ? runDemo() : runSettings(SETTINGS, true));
    // &coller=1 : la vidéo est celle dont le lien vient d'être copié dans TikTok (iOS demande d'autoriser le collage).
    if (params.coller === "1") {
      let cancelled = false;
      void (async () => {
        setBanner("Lecture du lien copié…");
        const text = await Clipboard.getStringAsync().catch(() => "");
        const pasted = await resolveVideoId(text);
        if (cancelled) return;
        if (!pasted) {
          console.info("[tiktok-essai] COLLER aucun lien TikTok reconnu");
          setBanner("Aucun lien TikTok copié : dans TikTok, Partager puis Copier le lien, et rouvrez ce lien");
          return;
        }
        console.info("[tiktok-essai] COLLER vidéo", pasted);
        setVideoId(pasted);
        await wait(600);
        if (!cancelled) start();
      })();
      return () => {
        cancelled = true;
      };
    }
    const timer = setTimeout(start, 800);
    return () => clearTimeout(timer);
    // Une fois par lien : les essais ne lisent que des références et des réglages fixes.
  }, [autoKey]);

  /** La solution décidée : l'image d'abord (prise pendant la lecture), posée sur le lecteur, PUIS « pause ». */
  async function cleanPause() {
    setBusy(true);
    try {
      await freeze();
    } finally {
      setBusy(false);
    }
  }

  function resume() {
    void (frozen.current ? thaw() : resumeUnderCover());
  }

  function choose(next: Setting) {
    setSetting(next);
    setShots([]);
    setMount((value) => value + 1);
  }

  async function openTyped() {
    const id = await resolveVideoId(typed);
    if (!id) {
      setBanner("Lien TikTok non reconnu");
      return;
    }
    setBanner("");
    setVideoId(id);
    setShots([]);
    setMount((value) => value + 1);
  }

  const actions: { label: string; onPress: () => void; always?: boolean }[] = [
    { label: "DÉMONSTRATION (1 min 20)", onPress: () => void runDemo() },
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
      <Text style={styles.title}>{`Essai TikTok · version ${ESSAI_VERSION} · ${setting.label}`}</Text>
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
            userAgent={setting.userAgent}
          />
        ) : null}
        {layers.length > 0 ? (
          <Animated.View pointerEvents="none" style={[styles.cover, { opacity: coverOpacity }]}>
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
          </Animated.View>
        ) : null}
      </View>
      <WebView ref={enhanceRef} source={{ html: ENHANCE_HTML }} originWhitelist={["*"]} onMessage={onEnhanced} pointerEvents="none" style={styles.hidden} />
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
  hidden: { position: "absolute", width: 1, height: 1, opacity: 0 },
  caption: { fontSize: font.caption, color: color.acier },
  input: { minWidth: 200, borderWidth: 1, borderColor: color.filet, borderRadius: radius.piece, paddingHorizontal: space.sm, paddingVertical: space.sm, fontSize: font.caption, color: color.encre, backgroundColor: color.surface },
  shots: { flexDirection: "row", flexWrap: "wrap", gap: space.sm, justifyContent: "center" },
  shot: { width: 104, alignItems: "center", gap: 2 },
  shotCaption: { fontSize: 10, color: color.acier, textAlign: "center" },
  log: { alignSelf: "stretch", gap: 1 },
  logLine: { fontSize: 10, color: color.acier, fontVariant: ["tabular-nums"] },
}));
