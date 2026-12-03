// ffmpeg : lecture du fichier vidéo, que yt-dlp a déjà téléchargé en
// mémoire et que memserve.js sert sur la boucle locale (127.0.0.1, requêtes
// partielles, rien n'est écrit sur le disque), et images candidates écrites
// dans deux tuyaux :
// - sortie standard (pipe:1) : les images JPEG, 1 280 px au plus sur le
//   grand côté (image2pipe, mjpeg, -q:v 2, peu compressé : LIMITS.jpegQscale) ;
// - descripteur 3 (pipe:3) : les mêmes images en 96 × 96 px, rouge-vert-bleu
//   brut, pour juger netteté et doublons sans décoder un JPEG en JavaScript.
// Le filtre showinfo écrit l'instant de chaque image sur la sortie d'erreur.
//
// ffmpeg ne parle jamais à TikTok ni à Instagram : leurs serveurs de
// fichiers lui refusent la vidéo (« 403 », constaté le 16 novembre 2026).
// Sécurité : liste blanche de protocoles imposée par l'appelant (« http,tcp »
// pour la boucle locale ; « pipe » dans les tests), -f mp4 (démultiplexeur
// imposé), lecture plafonnée à 91 s de vidéo, arrêt net au délai.
import { LIMITS, WorkerError } from "./contract.js";
import { splitJpegStream } from "./jpeg.js";
import { runProgram } from "./run.js";
import { grayDifference, motionPerFrame, SCORING_BYTES, SCORING_EDGE, scoreFrame } from "./selection.js";

/**
 * @typedef {"full" | "keyframes"} DecodeMode
 * « full » : toutes les images sont décodées, une candidate toutes les
 * `stepSeconds` ; « keyframes » : seules les images clés sont décodées
 * (-skip_frame nokey), beaucoup plus rapide pour une longue vidéo.
 */

/**
 * @typedef {object} FfmpegInput
 * @property {string} url Adresse lue par ffmpeg (boucle locale, ou « pipe:0 » dans les tests).
 * @property {string} protocolWhitelist Ex. « http,tcp » ; « pipe » dans les tests.
 * @property {Buffer} [stdin] Tests seulement : vidéo envoyée sur l'entrée standard.
 */

/**
 * Mode de décodage et écart entre deux candidates.
 * @param {number | null} durationSeconds
 * @param {number | null} fps
 * @returns {{ mode: DecodeMode, stepSeconds: number }}
 */
export function decodePlan(durationSeconds, fps) {
  const duration = durationSeconds ?? LIMITS.maxVideoSeconds;
  const stepSeconds = Math.max(LIMITS.minCandidateSpacingSeconds, duration / LIMITS.maxCandidates);
  const frames = duration * (fps ?? 30);
  const mode = durationSeconds !== null && frames <= LIMITS.fullDecodeMaxFrames ? "full" : "keyframes";
  return { mode, stepSeconds: Math.round(stepSeconds * 1000) / 1000 };
}

/**
 * Arguments de ffmpeg. Aucune sortie n'est un fichier : pipe:1 et pipe:3.
 * @param {{ input: FfmpegInput, mode: DecodeMode, stepSeconds: number }} plan
 * @returns {string[]}
 */
export function ffmpegArgs({ input, mode, stepSeconds }) {
  const maxFrames = String(LIMITS.maxCandidates + 2);
  const edge = LIMITS.maxFrameEdge;
  const args = ["-hide_banner", "-nostdin", "-nostats", "-loglevel", "info", "-filter_complex_threads", "1"];
  args.push("-protocol_whitelist", input.protocolWhitelist);
  if (input.url.startsWith("http://")) args.push("-rw_timeout", String(LIMITS.networkTimeoutSeconds * 1_000_000));
  if (mode === "keyframes") args.push("-skip_frame", "nokey");
  args.push("-threads", "1", "-t", String(LIMITS.maxVideoSeconds + 1), "-f", "mp4", "-i", input.url);
  const graph = [
    `[0:v:0]select='isnan(prev_selected_t)+gte(t-prev_selected_t,${stepSeconds})',showinfo,split=2[big][small]`,
    `[big]scale=w='min(${edge},iw)':h='min(${edge},ih)':force_original_aspect_ratio=decrease:force_divisible_by=2[bigout]`,
    `[small]scale=${SCORING_EDGE}:${SCORING_EDGE}:flags=area,format=rgb24[smallout]`,
  ].join(";");
  args.push("-filter_complex", graph);
  args.push("-map", "[bigout]", "-an", "-sn", "-dn", "-fps_mode", "passthrough", "-frames:v", maxFrames, "-c:v", "mjpeg", "-q:v", String(LIMITS.jpegQscale), "-f", "image2pipe", "pipe:1");
  args.push("-map", "[smallout]", "-an", "-sn", "-dn", "-fps_mode", "passthrough", "-frames:v", maxFrames, "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:3");
  return args;
}

/** Mode « moment » (image du moment, retours du build 3) : fenêtre décodée
 * autour du moment demandé, et images rendues au plus par ffmpeg (≈ 1 s à
 * 30 images/s ; à 60 images/s, la fenêtre s'arrête un peu après le moment). */
export const MOMENT_LEAD_SECONDS = 0.5;
export const MOMENT_WINDOW_SECONDS = 1;
export const MOMENT_MAX_FRAMES = 32;

/** Point de départ de la fenêtre « moment » (0,5 s avant, jamais avant 0), en secondes. */
export function momentStart(/** @type {number} */ atSeconds) {
  return Math.round(Math.max(0, atSeconds - MOMENT_LEAD_SECONDS) * 1000) / 1000;
}

/**
 * Arguments de ffmpeg en mode « moment » : recherche (-ss AVANT -i : rapide
 * jusqu'à l'image clé, puis exacte), puis TOUTES les images d'une fenêtre
 * d'une seconde, décodées entièrement (jamais -skip_frame) et sans filtre
 * select. Même graphe, mêmes sorties et mêmes protections que ffmpegArgs.
 * Les instants lus par showinfo repartent de 0 au point de départ : voir
 * extractCandidates (le point de départ leur est ajouté).
 * @param {{ input: FfmpegInput, atSeconds: number }} plan
 * @returns {string[]}
 */
export function momentArgs({ input, atSeconds }) {
  const maxFrames = String(MOMENT_MAX_FRAMES);
  const edge = LIMITS.maxFrameEdge;
  const args = ["-hide_banner", "-nostdin", "-nostats", "-loglevel", "info", "-filter_complex_threads", "1"];
  args.push("-protocol_whitelist", input.protocolWhitelist);
  if (input.url.startsWith("http://")) args.push("-rw_timeout", String(LIMITS.networkTimeoutSeconds * 1_000_000));
  args.push("-threads", "1", "-ss", String(momentStart(atSeconds)), "-t", String(MOMENT_WINDOW_SECONDS), "-f", "mp4", "-i", input.url);
  const graph = [
    `[0:v:0]showinfo,split=2[big][small]`,
    `[big]scale=w='min(${edge},iw)':h='min(${edge},ih)':force_original_aspect_ratio=decrease:force_divisible_by=2[bigout]`,
    `[small]scale=${SCORING_EDGE}:${SCORING_EDGE}:flags=area,format=rgb24[smallout]`,
  ].join(";");
  args.push("-filter_complex", graph);
  args.push("-map", "[bigout]", "-an", "-sn", "-dn", "-fps_mode", "passthrough", "-frames:v", maxFrames, "-c:v", "mjpeg", "-q:v", String(LIMITS.jpegQscale), "-f", "image2pipe", "pipe:1");
  args.push("-map", "[smallout]", "-an", "-sn", "-dn", "-fps_mode", "passthrough", "-frames:v", maxFrames, "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:3");
  return args;
}

// ---- Image du moment, règle « v2 » (lot 4a des retours du build 4) ----
// Derrière le réglage MOMENT_SHARP_SELECTION (éteint : momentArgs ci-dessus,
// une seule passe). Deux passes sur le même fichier servi en mémoire, sans
// second téléchargement :
// - passe 1 (momentScanArgs) : TOUTES les images de 1,5 s avant à 1,0 s
//   après le moment, en 96 × 96 px seulement (juger la netteté, trouver les
//   coupures), aucun JPEG ;
// - passe 2 (exactFrameArgs) : UNE image exacte, celle choisie, en 1 280 px
//   au plus, même qualité que l'extraction de toujours.
export const MOMENT_V2_LEAD_SECONDS = 1.5;
export const MOMENT_V2_TRAIL_SECONDS = 1.0;
/** 84 images au plus : 2,5 s à 30 images/s en font 75 (à 64, la fenêtre
 * s'arrêterait vers +0,63 s et le palier ±1,0 s serait amputé). */
export const MOMENT_V2_MAX_FRAMES = 84;
/** La passe 1 garde les images espacées d'au moins 32 ms, mesuré sur les
 * instants réels des images et JAMAIS sur la cadence annoncée par yt-dlp
 * (elle peut être fausse ou variable) : à 30 images/s, toutes ; à 40, 50
 * ou 60, une sur deux ; à 120, une sur quatre. SAUF de 34 ms avant à 1 ms
 * après le moment (MOMENT_V2_KEEP_BEFORE_SECONDS) : là, toutes les images
 * sont gardées, pour que l'image à l'écran ne soit jamais écartée (à 60
 * images/s, la première image d'un nouveau plan pouvait l'être, et la
 * règle aurait alors travaillé dans le plan d'avant). Sur 2,5 s : 46
 * images avant ce bout, 32 après, et dedans 3 à 60 images/s, 5 à 120 :
 * 83 au plus, le plafond de 84 ne coupe donc jamais la fenêtre. */
export const MOMENT_V2_MIN_SPACING_SECONDS = 0.032;
/** Toute image espacée de moins de 32 ms de la précédente l'est aussi de
 * l'instant demandé (moins d'une image d'écart) : 34 ms couvrent donc
 * toujours l'image à l'écran, avec 2 ms de marge pour les arrondis. */
export const MOMENT_V2_KEEP_BEFORE_SECONDS = 0.034;
/** Passe 2 : 5 ms avant l'image choisie, pour qu'un arrondi ne fasse jamais
 * sauter à l'image suivante (la recherche exacte rend la première image dont
 * l'horodatage atteint ce point). */
const EXACT_FRAME_LEAD_SECONDS = 0.005;

/** Point de départ de la passe 1 (1,5 s avant, jamais avant 0), en secondes. */
export function momentScanStart(/** @type {number} */ atSeconds) {
  return round3(Math.max(0, atSeconds - MOMENT_V2_LEAD_SECONDS));
}

/**
 * Passe 1 de la règle v2 : -ss AVANT -i (rapide jusqu'à l'image clé, puis
 * exacte), toutes les images de la fenêtre décodées (jamais -skip_frame),
 * sortie unique : les petites images rouge-vert-bleu sur pipe:1. Mêmes
 * protections que momentArgs. Les instants de showinfo repartent de 0 au
 * point de départ (scanMoment l'ajoute). Images espacées d'au moins 32 ms
 * (MOMENT_V2_MIN_SPACING_SECONDS), quelle que soit la cadence annoncée,
 * sauf juste autour du moment, où toutes sont gardées.
 * @param {{ input: FfmpegInput, atSeconds: number }} plan
 * @returns {string[]}
 */
export function momentScanArgs({ input, atSeconds }) {
  const start = momentScanStart(atSeconds);
  const window = round3(atSeconds + MOMENT_V2_TRAIL_SECONDS - start);
  const args = ["-hide_banner", "-nostdin", "-nostats", "-loglevel", "info", "-filter_complex_threads", "1"];
  args.push("-protocol_whitelist", input.protocolWhitelist);
  if (input.url.startsWith("http://")) args.push("-rw_timeout", String(LIMITS.networkTimeoutSeconds * 1_000_000));
  args.push("-threads", "1", "-ss", String(start), "-t", String(window), "-f", "mp4", "-i", input.url);
  // Instants de showinfo et de select : 0 au point de départ. L'image à
  // l'écran (la dernière jusqu'à 1 ms après le moment, comme l'ancre de
  // pickSharpMoment) est toujours gardée.
  const at = round3(atSeconds - start);
  const keep = `between(t,${round3(at - MOMENT_V2_KEEP_BEFORE_SECONDS)},${round3(at + 0.001)})`;
  const thin = `select='isnan(prev_selected_t)+gte(t-prev_selected_t,${MOMENT_V2_MIN_SPACING_SECONDS})+${keep}',`;
  args.push("-filter_complex", `[0:v:0]${thin}showinfo,scale=${SCORING_EDGE}:${SCORING_EDGE}:flags=area,format=rgb24[smallout]`);
  args.push("-map", "[smallout]", "-an", "-sn", "-dn", "-fps_mode", "passthrough", "-frames:v", String(MOMENT_V2_MAX_FRAMES), "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1");
  return args;
}

/**
 * Passe 2 de la règle v2 : UNE image exacte (-ss avant -i, 5 ms avant
 * l'image choisie, jamais sous 0 ; -frames:v 1), 1 280 px au plus, même
 * qualité JPEG et mêmes protections que l'extraction de toujours.
 * `maxEdge` (lot « netteté », réglage MOMENT_HIGH_RES) : grand côté maximal,
 * 1 920 px au plus ; absent : 1 280, comme toujours.
 * @param {{ input: FfmpegInput, atSeconds: number, maxEdge?: number }} plan `atSeconds` : horodatage de l'image choisie en passe 1.
 * @returns {string[]}
 */
export function exactFrameArgs({ input, atSeconds, maxEdge }) {
  const edge = momentEdge(maxEdge);
  const args = ["-hide_banner", "-nostdin", "-nostats", "-loglevel", "info", "-filter_complex_threads", "1"];
  args.push("-protocol_whitelist", input.protocolWhitelist);
  if (input.url.startsWith("http://")) args.push("-rw_timeout", String(LIMITS.networkTimeoutSeconds * 1_000_000));
  args.push("-threads", "1", "-ss", String(round3(Math.max(0, atSeconds - EXACT_FRAME_LEAD_SECONDS))), "-t", "1", "-f", "mp4", "-i", input.url);
  args.push("-filter_complex", `[0:v:0]scale=w='min(${edge},iw)':h='min(${edge},ih)':force_original_aspect_ratio=decrease:force_divisible_by=2[bigout]`);
  args.push("-map", "[bigout]", "-an", "-sn", "-dn", "-fps_mode", "passthrough", "-frames:v", "1", "-c:v", "mjpeg", "-q:v", String(LIMITS.jpegQscale), "-f", "image2pipe", "pipe:1");
  return args;
}

/**
 * Passe 1 : les petites images de la fenêtre, jugées (netteté, empreinte,
 * couleurs), avec leurs instants dans le temps de la vidéo. Aucune image
 * gardée : les octets lus sont effacés avant de rendre.
 * @param {{ input: FfmpegInput, atSeconds: number }} plan
 * @param {{ env: Record<string, string>, signal: AbortSignal, timeoutMs: number, command?: string }} options
 * @returns {Promise<{ candidates: (import("./selection.js").FrameScore & { timeSeconds: number, motionBefore?: number })[], durationSeconds: number | null }>}
 */
export async function scanMoment(plan, { env, signal, timeoutMs, command = "ffmpeg" }) {
  const watch = stderrWatcher();
  const start = momentScanStart(plan.atSeconds);
  const result = await runProgram(command, momentScanArgs(plan), {
    env,
    signal,
    timeoutMs,
    maxStdoutBytes: (MOMENT_V2_MAX_FRAMES + 2) * SCORING_BYTES,
    maxStderrBytes: 32 * 1024,
    stdin: plan.input.stdin,
    onStderrLine: watch.onLine,
  });
  try {
    throwIfFailed(result);
    const count = Math.floor(result.stdout.length / SCORING_BYTES);
    const candidates = [];
    for (let index = 0; index < count; index += 1) {
      const small = result.stdout.subarray(index * SCORING_BYTES, (index + 1) * SCORING_BYTES);
      // Instant lu par showinfo (à défaut : une image tous les 1/30 s), point de départ ajouté.
      const timeSeconds = start + (watch.times[index] ?? index / 30);
      /** @type {import("./selection.js").FrameScore & { timeSeconds: number, motionBefore?: number }} */
      const candidate = { timeSeconds, ...scoreFrame(small) };
      // Règle v3 : mouvement depuis l'image précédente (mêmes petites images, aucune passe de plus).
      if (index > 0) {
        const previous = result.stdout.subarray((index - 1) * SCORING_BYTES, index * SCORING_BYTES);
        candidate.motionBefore = motionPerFrame(grayDifference(previous, small), timeSeconds - candidates[index - 1].timeSeconds);
      }
      candidates.push(candidate);
    }
    return { candidates, durationSeconds: watch.durationSeconds() };
  } finally {
    result.stdout.fill(0);
  }
}

/** Grand côté de l'image exacte : `maxEdge` s'il est un entier de 1 280 à
 * 1 920 (LIMITS.maxMomentHighResEdge), sinon 1 280. */
export function momentEdge(/** @type {number | undefined} */ maxEdge) {
  return Number.isInteger(maxEdge) && /** @type {number} */ (maxEdge) > LIMITS.maxFrameEdge && /** @type {number} */ (maxEdge) <= LIMITS.maxMomentHighResEdge ? /** @type {number} */ (maxEdge) : LIMITS.maxFrameEdge;
}

/**
 * Passe 2 : l'image exacte. `release()` l'efface (à appeler dès qu'elle ne
 * sert plus). Aucune image lisible : « no_frames », comme l'extraction de
 * toujours quand elle ne rend rien.
 * @param {{ input: FfmpegInput, atSeconds: number, maxEdge?: number }} plan
 * @param {{ env: Record<string, string>, signal: AbortSignal, timeoutMs: number, command?: string }} options
 * @returns {Promise<{ jpeg: Buffer, width: number, height: number, durationSeconds: number | null, release: () => void }>}
 */
export async function extractExactFrame(plan, { env, signal, timeoutMs, command = "ffmpeg" }) {
  const watch = stderrWatcher();
  const result = await runProgram(command, exactFrameArgs(plan), {
    env,
    signal,
    timeoutMs,
    maxStdoutBytes: 2 * (momentEdge(plan.maxEdge) > LIMITS.maxFrameEdge ? LIMITS.maxMomentHighResBytes : LIMITS.maxFrameBytes),
    maxStderrBytes: 32 * 1024,
    stdin: plan.input.stdin,
    onStderrLine: watch.onLine,
  });
  const release = () => result.stdout.fill(0);
  try {
    throwIfFailed(result);
    const [image] = splitJpegStream(result.stdout);
    if (!image) throw new WorkerError("unavailable", "no_frames");
    return { jpeg: image.data, width: image.width, height: image.height, durationSeconds: watch.durationSeconds(), release };
  } catch (error) {
    release();
    throw error;
  }
}

/** Lecture de la sortie d'erreur de ffmpeg : instants (showinfo) et durée,
 * avec le même arrêt qu'extractCandidates pour une vidéo trop longue. */
function stderrWatcher() {
  /** @type {number[]} */
  const times = [];
  /** @type {number | null} */
  let duration = null;
  return {
    times,
    durationSeconds: () => duration,
    onLine(/** @type {string} */ line) {
      const time = parseShowinfoLine(line);
      if (time !== null) {
        times.push(time);
        return undefined;
      }
      const parsed = duration === null ? parseDurationLine(line) : null;
      if (parsed !== null) {
        duration = parsed;
        if (parsed > LIMITS.maxVideoSeconds + 1) return "too_long";
      }
      return undefined;
    },
  };
}

function round3(/** @type {number} */ value) {
  return Math.round(value * 1000) / 1000;
}

const SHOWINFO = /\bn:\s*\d+\s+pts:\s*-?\d+\s+pts_time:\s*(-?[0-9.]+(?:e[-+]?\d+)?)/;
const DURATION = /^\s*Duration:\s*(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/;

/** Durée annoncée par ffmpeg (« Duration: 00:01:02.50 »), en secondes, ou null. */
export function parseDurationLine(/** @type {string} */ line) {
  const match = DURATION.exec(line);
  if (!match) return null;
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
}

/** Instant d'une image (ligne du filtre showinfo), ou null. */
export function parseShowinfoLine(/** @type {string} */ line) {
  if (!line.includes("showinfo")) return null;
  const match = SHOWINFO.exec(line);
  if (!match) return null;
  const time = Number(match[1]);
  return Number.isFinite(time) ? Math.max(0, time) : null;
}

/**
 * Erreurs de ffmpeg → code du contrat.
 * @param {string} stderr
 */
export function classifyFfmpegError(stderr) {
  if (/403 Forbidden|Server returned 401|Server returned 451/i.test(stderr)) return new WorkerError("blocked", "media_forbidden");
  if (/404 Not Found|Server returned 410/i.test(stderr)) return new WorkerError("unavailable", "media_not_found");
  if (/Protocol not on whitelist|not on whitelist/i.test(stderr)) return new WorkerError("unavailable", "media_protocol_refused");
  return new WorkerError("unavailable", "ffmpeg_failed");
}

/**
 * @typedef {object} Candidate
 * @property {number} timeSeconds
 * @property {Buffer} jpeg Vue sur la sortie de ffmpeg (effacée avec elle).
 * @property {number} width
 * @property {number} height
 * @property {number} sharpness
 * @property {string} hash
 * @property {number[]} colors
 */

/**
 * Lance ffmpeg et rend les images candidates. `release()` efface toutes les
 * images (à appeler dès qu'elles ne servent plus). Plan « moment » : les
 * images de la fenêtre autour de `atSeconds` (momentArgs), avec leurs
 * instants dans le temps de la vidéo (point de départ ajouté).
 * @param {{ input: FfmpegInput, mode: DecodeMode, stepSeconds: number } | { input: FfmpegInput, mode: "moment", atSeconds: number }} plan
 * @param {{ env: Record<string, string>, signal: AbortSignal, timeoutMs: number, command?: string }} options
 * @returns {Promise<{ candidates: Candidate[], durationSeconds: number | null, release: () => void }>}
 */
export async function extractCandidates(plan, { env, signal, timeoutMs, command = "ffmpeg" }) {
  /** @type {number[]} */
  const times = [];
  /** @type {number | null} */
  let durationSeconds = null;
  const moment = plan.mode === "moment";
  const start = plan.mode === "moment" ? momentStart(plan.atSeconds) : 0;
  const args = plan.mode === "moment" ? momentArgs(plan) : ffmpegArgs(plan);
  const result = await runProgram(command, args, {
    env,
    signal,
    timeoutMs,
    maxStdoutBytes: LIMITS.maxFfmpegOutputBytes,
    extraOutputFd: 3,
    maxExtraBytes: (LIMITS.maxCandidates + 2) * SCORING_BYTES,
    maxStderrBytes: 32 * 1024,
    stdin: plan.input.stdin,
    onStderrLine(line) {
      const time = parseShowinfoLine(line);
      if (time !== null) {
        times.push(time);
        return;
      }
      const duration = durationSeconds === null ? parseDurationLine(line) : null;
      if (duration !== null) {
        durationSeconds = duration;
        // Seconde vérification de la durée (yt-dlp ne la donne pas toujours),
        // avec une seconde de tolérance pour les arrondis des deux outils.
        if (duration > LIMITS.maxVideoSeconds + 1) return "too_long";
      }
    },
  });
  const release = () => {
    result.stdout.fill(0);
    result.extra.fill(0);
  };
  try {
    throwIfFailed(result);

    const images = splitJpegStream(result.stdout);
    const smallCount = Math.floor(result.extra.length / SCORING_BYTES);
    const count = Math.min(images.length, smallCount);
    /** @type {Candidate[]} */
    const candidates = [];
    for (let index = 0; index < count; index += 1) {
      const small = result.extra.subarray(index * SCORING_BYTES, (index + 1) * SCORING_BYTES);
      const image = images[index];
      // Instant lu par showinfo ; à défaut, déduit de l'écart demandé (en
      // mode « moment », d'une image toutes les 1/30 s). Après un -ss placé
      // avant l'entrée, showinfo compte depuis le point de départ : on l'ajoute.
      const timeSeconds = moment ? start + (times[index] ?? index / 30) : (times[index] ?? index * /** @type {{ stepSeconds: number }} */ (plan).stepSeconds);
      candidates.push({ timeSeconds, jpeg: image.data, width: image.width, height: image.height, ...scoreFrame(small) });
    }
    return { candidates, durationSeconds, release };
  } catch (error) {
    release();
    throw error;
  }
}

/**
 * Échec d'un ffmpeg lancé (délai, annulation, durée, sortie trop grande,
 * programme absent, code de sortie) → erreur du contrat. Commun à toutes les
 * extractions : la règle v2 échoue exactement comme l'extraction de toujours.
 * @param {import("./run.js").RunResult} result
 */
function throwIfFailed(result) {
  if (result.stopReason === "aborted") throw new WorkerError("timeout", "deadline");
  if (result.stopReason === "timeout") throw new WorkerError("timeout", "ffmpeg_timeout");
  if (result.stopReason === "too_long") throw new WorkerError("too_long", "too_long_ffmpeg");
  if (result.stopReason === "overflow") throw new WorkerError("unavailable", "ffmpeg_output_too_large");
  if (result.spawnError) throw new WorkerError("unavailable", "ffmpeg_missing");
  if (result.exitCode !== 0) throw classifyFfmpegError(result.stderr);
}
