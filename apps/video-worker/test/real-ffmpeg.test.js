// Vérification avec le VRAI ffmpeg, seulement s'il est installé sur la
// machine (sinon ignorée) : une vidéo de synthèse (lavfi testsrc2, H.264,
// 8 s, 720 × 1280) est fabriquée, puis lue par ffmpeg avec exactement le
// graphe de filtres du service : sur son entrée standard, et servie depuis
// la mémoire sur la boucle locale (memserve.js), y compris un MP4 dont
// l'index est à la fin (illisible depuis un tuyau). Seul réseau : 127.0.0.1.
// Vérifie aussi que la liste blanche refuse un fichier local et https, et
// l'image du moment : une vidéo dont une barre blanche avance d'un pixel par
// image dit, dans l'image rendue, de quel instant elle vient. Règle v2 (lot
// 4a, réglage MOMENT_SHARP_SELECTION) : les deux passes réelles (job.js,
// sharpMomentFrame) sur la vidéo « compteur » et sur une vidéo de deux plans
// collés à 12,0 s, floue de 5,2 à 6,9 s.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { LIMITS } from "../src/contract.js";
import { extractCandidates, extractExactFrame, MOMENT_V2_MAX_FRAMES, scanMoment } from "../src/ffmpeg.js";
import { buildBody, buildSharpBody, sharpMomentFrame } from "../src/job.js";
import { isCut, MOMENT_SHARP_RATIO } from "../src/selection.js";
import { serveInMemory } from "../src/memserve.js";
import { childEnvironment } from "../src/run.js";

const env = childEnvironment(process.env);
const probe = spawnSync("ffmpeg", ["-hide_banner", "-version"], { env, encoding: "utf8" });
const hasFfmpeg = probe.status === 0;
const encoders = hasFfmpeg ? spawnSync("ffmpeg", ["-hide_banner", "-encoders"], { env, encoding: "utf8" }).stdout : "";
const videoCodec = encoders.includes("libx264") ? ["-c:v", "libx264", "-preset", "ultrafast", "-g", "30", "-pix_fmt", "yuv420p"] : ["-c:v", "mpeg4", "-g", "30", "-q:v", "5"];
const skip = hasFfmpeg ? false : "ffmpeg n'est pas installé sur cette machine";

/** Vidéo de synthèse en MP4 fragmenté (lisible depuis un tuyau), en mémoire. */
function syntheticVideo(/** @type {number} */ seconds) {
  const result = spawnSync(
    "ffmpeg",
    ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", `testsrc2=duration=${seconds}:size=720x1280:rate=30`, ...videoCodec, "-movflags", "frag_keyframe+empty_moov", "-f", "mp4", "pipe:1"],
    { env, maxBuffer: 64 * 1024 * 1024 }
  );
  assert.equal(result.status, 0, String(result.stderr));
  return result.stdout;
}

/** MP4 ordinaire (index « moov » à la fin, comme beaucoup de fichiers
 * publiés), passé par un dossier temporaire du test puis lu en mémoire. */
function plainMp4(/** @type {number} */ seconds) {
  const dir = mkdtempSync(join(tmpdir(), "video-worker-mp4-"));
  try {
    const file = join(dir, "v.mp4");
    const result = spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", `testsrc2=duration=${seconds}:size=720x1280:rate=30`, ...videoCodec, file], { env, encoding: "utf8" });
    assert.equal(result.status, 0, String(result.stderr));
    return readFileSync(file);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Vidéo « compteur » (MP4 ordinaire, index à la fin) : une barre blanche
 * verticale à x = 20 + n (n = numéro de l'image, 30 images/s), sur un fond
 * en damier de 8 px (net, stable après réduction à 96 px). */
function counterMp4(/** @type {number} */ seconds) {
  const dir = mkdtempSync(join(tmpdir(), "video-worker-moment-"));
  try {
    const file = join(dir, "v.mp4");
    const lum = "if(lt(abs(X-(N+20)),2),255,40+40*mod(floor(X/8)+floor(Y/8),2))";
    const result = spawnSync(
      "ffmpeg",
      ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", `color=c=black:s=320x576:r=30:d=${seconds},format=gray,geq=lum='${lum}',format=yuv420p`, ...videoCodec, file],
      { env, encoding: "utf8" }
    );
    assert.equal(result.status, 0, String(result.stderr));
    return readFileSync(file);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Deux plans collés à 12,0 s (MP4 ordinaire, 320 × 576, 30 images/s) :
 * plan A (testsrc2, 12 s), flou de 5,2 à 6,9 s (flou de mouvement simulé),
 * puis plan B (mire de barres, 2 s). */
function shotsMp4() {
  const dir = mkdtempSync(join(tmpdir(), "video-worker-plans-"));
  try {
    const file = join(dir, "v.mp4");
    const graph = "testsrc2=size=320x576:rate=30:duration=12,boxblur=luma_radius=12:luma_power=2:chroma_radius=6:enable='between(t,5.2,6.9)'[a];smptebars=size=320x576:rate=30:duration=2[b];[a][b]concat=n=2:v=1:a=0,format=yuv420p";
    const result = spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", graph, ...videoCodec, file], { env, encoding: "utf8" });
    assert.equal(result.status, 0, String(result.stderr));
    return readFileSync(file);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** MP4 ordinaire de synthèse (lavfi `graph`, 320 × 576), lu en mémoire. */
function lavfiMp4(/** @type {string} */ graph) {
  const dir = mkdtempSync(join(tmpdir(), "video-worker-lavfi-"));
  try {
    const file = join(dir, "v.mp4");
    const result = spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", graph, ...videoCodec, file], { env, encoding: "utf8" });
    assert.equal(result.status, 0, String(result.stderr));
    return readFileSync(file);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Règle v2 sur un fichier servi depuis la mémoire, comme le service. */
async function sharpMoment(/** @type {Buffer} */ video, /** @type {number} */ atSeconds) {
  const served = await serveInMemory(video);
  try {
    return await sharpMomentFrame({ input: { url: served.url, protocolWhitelist: "http,tcp" }, atSeconds }, { env, signal: new AbortController().signal, timeoutMs: () => 20_000 });
  } finally {
    await served.close();
  }
}

/** Passe 1 seule (les images jugées de la fenêtre). */
async function scan(/** @type {Buffer} */ video, /** @type {number} */ atSeconds) {
  const served = await serveInMemory(video);
  try {
    return await scanMoment({ input: { url: served.url, protocolWhitelist: "http,tcp" }, atSeconds }, { env, signal: new AbortController().signal, timeoutMs: 20_000 });
  } finally {
    await served.close();
  }
}

/** Valeur au 80e centile. */
function p80(/** @type {number[]} */ values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(0.8 * sorted.length))];
}

/** Numéro de l'image lu dans un JPEG rendu : colonne la plus claire de la ligne du milieu, moins 20. */
function counterOf(/** @type {string} */ jpegBase64, /** @type {number} */ width, /** @type {number} */ height) {
  const gray = spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-f", "image2pipe", "-c:v", "mjpeg", "-i", "pipe:0", "-f", "rawvideo", "-pix_fmt", "gray", "pipe:1"], {
    env,
    input: Buffer.from(jpegBase64, "base64"),
    maxBuffer: 16 * 1024 * 1024,
  });
  assert.equal(gray.status, 0, String(gray.stderr));
  const row = gray.stdout.subarray(Math.floor(height / 2) * width, Math.floor(height / 2) * width + width);
  let brightest = 0;
  for (let x = 1; x < width; x += 1) if (row[x] > row[brightest]) brightest = x;
  return brightest - 20;
}

/** Numéro de l'image, lu au CENTRE de la barre (moyenne des colonnes, pondérée
 * par leur éclat au-dessus du fond) : plus sûr que la première colonne la plus
 * claire, que la compression peut décaler d'une image (253 contre 255). */
function barOf(/** @type {Buffer} */ jpeg, /** @type {number} */ width, /** @type {number} */ height) {
  const gray = spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-f", "image2pipe", "-c:v", "mjpeg", "-i", "pipe:0", "-f", "rawvideo", "-pix_fmt", "gray", "pipe:1"], { env, input: jpeg, maxBuffer: 16 * 1024 * 1024 });
  assert.equal(gray.status, 0, String(gray.stderr));
  const row = gray.stdout.subarray(Math.floor(height / 2) * width, Math.floor(height / 2) * width + width);
  let weighted = 0;
  let total = 0;
  for (let x = 0; x < width; x += 1) {
    const light = Math.max(0, row[x] - 160);
    weighted += light * x;
    total += light;
  }
  return Math.round(weighted / total) - 20;
}

/** @param {Buffer} video */
const stdinInput = (video) => ({ url: "pipe:0", protocolWhitelist: "pipe", stdin: video });

describe("vrai ffmpeg (vidéo de synthèse, sans fichier ni réseau)", { skip }, () => {
  it("décodage complet : images JPEG de 720 × 1280, instants croissants, 6 à 12 images choisies", async () => {
    const video = syntheticVideo(8);
    const extracted = await extractCandidates(
      { input: stdinInput(video), mode: "full", stepSeconds: 0.5 },
      { env, signal: new AbortController().signal, timeoutMs: 20_000 }
    );
    try {
      assert.equal(extracted.candidates.length, 16);
      for (const [index, candidate] of extracted.candidates.entries()) {
        assert.equal(candidate.width, 720);
        assert.equal(candidate.height, 1280);
        assert.equal(candidate.jpeg.subarray(0, 2).toString("hex"), "ffd8");
        assert.equal(candidate.jpeg.subarray(-2).toString("hex"), "ffd9");
        assert.ok(candidate.jpeg.length < LIMITS.maxFrameBytes);
        assert.ok(Math.abs(candidate.timeSeconds - index * 0.5) < 0.05, `${index} : ${candidate.timeSeconds}`);
        assert.ok(candidate.sharpness > 0);
      }
      const stats = /** @type {any} */ ({});
      const body = buildBody(8, extracted, stats);
      assert.ok(body.frames.length >= 6 && body.frames.length <= 12, String(body.frames.length));
      for (let i = 1; i < body.frames.length; i += 1) assert.ok(body.frames[i].timeSeconds > body.frames[i - 1].timeSeconds);
    } finally {
      extracted.release();
    }
  });

  it("images clés seulement (-skip_frame nokey) : une image par seconde (images clés toutes les 30 images)", async () => {
    const video = syntheticVideo(8);
    const extracted = await extractCandidates(
      { input: stdinInput(video), mode: "keyframes", stepSeconds: 0.5 },
      { env, signal: new AbortController().signal, timeoutMs: 20_000 }
    );
    try {
      assert.equal(extracted.candidates.length, 8);
      assert.deepEqual(
        extracted.candidates.map((candidate) => Math.round(candidate.timeSeconds)),
        [0, 1, 2, 3, 4, 5, 6, 7]
      );
    } finally {
      extracted.release();
    }
  });

  it("fichier en mémoire servi sur la boucle locale : un MP4 à index final se lit comme un fichier", async () => {
    const video = plainMp4(8);
    // L'index est bien à la fin (« moov » après « mdat ») : depuis un tuyau, ffmpeg échouerait.
    assert.ok(video.indexOf("moov") > video.indexOf("mdat"));
    const served = await serveInMemory(video);
    let extracted;
    try {
      extracted = await extractCandidates({ input: { url: served.url, protocolWhitelist: "http,tcp" }, mode: "full", stepSeconds: 0.5 }, { env, signal: new AbortController().signal, timeoutMs: 20_000 });
    } finally {
      await served.close();
    }
    try {
      assert.equal(extracted.candidates.length, 16);
      assert.equal(extracted.candidates[0].width, 720);
      assert.ok(Math.abs((extracted.durationSeconds ?? 0) - 8) < 0.1);
    } finally {
      extracted.release();
    }
  });

  it("image du moment (fichier servi sur la boucle locale, -ss avant -i) : l'image de 3,2 s à une image près, et son instant vaut 3,2 s", async () => {
    const video = counterMp4(8);
    const served = await serveInMemory(video);
    let extracted;
    try {
      extracted = await extractCandidates({ input: { url: served.url, protocolWhitelist: "http,tcp" }, mode: "moment", atSeconds: 3.2 }, { env, signal: new AbortController().signal, timeoutMs: 20_000 });
    } finally {
      await served.close();
    }
    try {
      // Toute la seconde autour du moment (de 2,7 à 3,7 s), décodée en entier.
      assert.equal(extracted.candidates.length, 30);
      // Les instants de showinfo repartent de 0 après -ss : le point de départ (2,7 s) leur est ajouté.
      assert.ok(Math.abs(extracted.candidates[0].timeSeconds - 2.7) < 0.02, String(extracted.candidates[0].timeSeconds));
      const stats = /** @type {any} */ ({});
      const body = buildBody(8, extracted, stats, 3.2);
      assert.equal(body.frames.length, 1);
      const [frame] = body.frames;
      assert.ok(Math.abs(frame.timeSeconds - 3.2) <= 1 / 30 + 0.001, String(frame.timeSeconds));
      assert.equal(frame.width, 320);
      assert.equal(frame.height, 576);
      // L'image elle-même : la barre est à la position de l'image n° 96 (3,2 s × 30), à une image près.
      const counter = counterOf(frame.jpegBase64, frame.width, frame.height);
      assert.ok(Math.abs(counter - 96) <= 1, `image n° ${counter}`);
    } finally {
      extracted.release();
    }
  });

  it("image du moment tout au début (0 s) : départ à 0, la toute première image", async () => {
    const video = counterMp4(3);
    const served = await serveInMemory(video);
    let extracted;
    try {
      extracted = await extractCandidates({ input: { url: served.url, protocolWhitelist: "http,tcp" }, mode: "moment", atSeconds: 0 }, { env, signal: new AbortController().signal, timeoutMs: 20_000 });
    } finally {
      await served.close();
    }
    try {
      const body = buildBody(3, extracted, /** @type {any} */ ({}), 0);
      assert.equal(body.frames[0].timeSeconds, 0);
      assert.ok(Math.abs(counterOf(body.frames[0].jpegBase64, body.frames[0].width, body.frames[0].height)) <= 1);
    } finally {
      extracted.release();
    }
  });

  it("liste blanche : un fichier local ou une adresse https sont refusés par ffmpeg lui-même, sans rien ouvrir", async () => {
    for (const url of ["file:///etc/hostname", "https://127.0.0.1:9/v.mp4"]) {
      await assert.rejects(
        extractCandidates({ input: { url, protocolWhitelist: "http,tcp" }, mode: "full", stepSeconds: 0.5 }, { env, signal: new AbortController().signal, timeoutMs: 10_000 }),
        (/** @type {any} */ error) => error.code === "unavailable" && error.detail === "media_protocol_refused",
        url
      );
    }
  });
});

describe("vrai ffmpeg, règle v2 de l'image du moment (deux passes, fichier servi en mémoire)", { skip }, () => {
  /** @type {Buffer | undefined} */
  let shots;
  const shotsVideo = () => (shots ??= shotsMp4());

  it("ancre = image affichée : à 2,36 s (30 images/s), l'image n° 70 (2,333 s) ; refusé : la n° 71, plus proche mais postérieure", async () => {
    const chosen = await sharpMoment(counterMp4(4), 2.36);
    try {
      assert.equal(chosen.quality, "sharp");
      assert.ok(Math.abs(chosen.timeSeconds - 70 / 30) < 0.002, String(chosen.timeSeconds));
      const counter = barOf(chosen.jpeg, chosen.width, chosen.height);
      assert.equal(counter, 70);
      assert.notEqual(counter, 71);
      // Même contrat que la v1 : une image, son instant réel.
      const body = buildSharpBody(4, chosen, /** @type {any} */ ({}), 2.36);
      assert.deepEqual(Object.keys(body).sort(), ["durationSeconds", "frames"]);
      assert.equal(body.frames.length, 1);
      assert.deepEqual(Object.keys(body.frames[0]).sort(), ["height", "jpegBase64", "timeSeconds", "width"]);
      assert.equal(body.frames[0].timeSeconds, 2.333);
    } finally {
      chosen.release();
    }
  });

  it("passe 2 exacte : image choisie n° 70 → l'image rendue en 1 280 px au plus porte le n° 70 ; refusé : la n° 71", async () => {
    const served = await serveInMemory(counterMp4(4));
    try {
      const input = { url: served.url, protocolWhitelist: "http,tcp" };
      const options = { env, signal: new AbortController().signal, timeoutMs: 20_000 };
      for (const n of [70, 71, 0, 1]) {
        const exact = await extractExactFrame({ input, atSeconds: Math.round((n / 30) * 1000) / 1000 }, options);
        try {
          assert.equal(exact.width, 320);
          assert.equal(exact.height, 576);
          assert.equal(barOf(exact.jpeg, exact.width, exact.height), n, `image n° ${n}`);
        } finally {
          exact.release();
        }
      }
    } finally {
      await served.close();
    }
  });

  it("fenêtre entière : à 10,0 s d'une vidéo de 30 s, la passe 1 va jusqu'à 11,0 s (plafond de 80 images) ; refusé : arrêtée avant", async () => {
    const window = await scan(counterMp4(30), 10);
    const times = window.candidates.map((candidate) => candidate.timeSeconds);
    assert.ok(window.candidates.length <= MOMENT_V2_MAX_FRAMES);
    assert.ok(Math.min(...times) <= 8.5 + 0.002, String(Math.min(...times)));
    assert.ok(Math.max(...times) >= 11.0 - 1 / 30 - 0.002, String(Math.max(...times)));
    assert.ok(window.candidates.length >= 74, String(window.candidates.length));
  });

  it("fenêtre entière quelle que soit la cadence : à 40, 60 et 120 images/s, la passe 1 va jusqu'à 1,0 s après le moment, 84 images au plus ; refusé : arrêtée avant", async () => {
    // La cadence n'est plus lue chez yt-dlp (elle peut être fausse : un fichier à 60 images/s annoncé à 30) : seul compte l'instant réel des images.
    for (const rate of [40, 60, 120]) {
      const window = await scan(lavfiMp4(`testsrc2=size=320x576:rate=${rate}:duration=8,format=yuv420p`), 4);
      const times = window.candidates.map((candidate) => candidate.timeSeconds);
      assert.ok(window.candidates.length <= MOMENT_V2_MAX_FRAMES, `${rate} : ${window.candidates.length}`);
      assert.ok(Math.min(...times) <= 2.5 + 0.002, `${rate} : ${Math.min(...times)}`);
      // Jusqu'à 5,0 s moins un écart entre images gardées (50 ms au plus : à 40 images/s, une sur deux).
      assert.ok(Math.max(...times) >= 5.0 - 0.05 - 0.002, `${rate} : ${Math.max(...times)}`);
      // L'image à l'écran à 4,0 s est bien jugée (rien n'est coupé avant le moment).
      assert.ok(times.some((t) => Math.abs(t - 4) < 0.002), `${rate} : 4,0 s absente`);
    }
  });

  it("coupure à 3,0 s d'une vidéo à 50 ou 60 images/s, moment dans la première image du nouveau plan → une image du nouveau plan ; refusé : la dernière image du plan d'avant, dite nette", async () => {
    // Avant : la passe 1 gardait une image sur deux, et selon le point de départ la première image du nouveau plan (3,000 s) manquait.
    for (const rate of [60, 50]) {
      const video = lavfiMp4(`testsrc2=size=320x576:rate=${rate}:duration=3[a];smptebars=size=320x576:rate=${rate}:duration=2[b];[a][b]concat=n=2:v=1:a=0,format=yuv420p`);
      for (const at of [3.0, 3.005, 3.01, 3.015]) {
        const window = await scan(video, at);
        assert.ok(window.candidates.some((candidate) => Math.abs(candidate.timeSeconds - 3) < 0.002), `${rate} / ${at} : image de 3,000 s absente de la passe 1`);
        const chosen = await sharpMoment(video, at);
        try {
          assert.ok(chosen.timeSeconds >= 3 - 0.002, `${rate} / ${at} : ${chosen.timeSeconds} (plan d'avant)`);
          assert.ok(chosen.timeSeconds <= at + 1.0 + 1e-6, `${rate} / ${at} : ${chosen.timeSeconds}`);
        } finally {
          chosen.release();
        }
      }
    }
    // Permis : moment dans la dernière image du plan d'avant (2,99 s) → une image de ce plan.
    const video = lavfiMp4("testsrc2=size=320x576:rate=60:duration=3[a];smptebars=size=320x576:rate=60:duration=2[b];[a][b]concat=n=2:v=1:a=0,format=yuv420p");
    const before = await sharpMoment(video, 2.99);
    try {
      assert.ok(before.timeSeconds < 3 - 0.002, String(before.timeSeconds));
    } finally {
      before.release();
    }
  });

  it("court passage au noir (4 images) entre deux plans, moment dedans → une image texturée d'un plan voisin à 1,0 s au plus ; refusé : 422 blank_moment ou une image noire", async () => {
    const video = lavfiMp4("testsrc2=size=320x576:rate=30:duration=3[a];color=c=black:s=320x576:r=30:d=0.1333[k];smptebars=size=320x576:rate=30:duration=2[b];[a][k][b]concat=n=3:v=1:a=0,format=yuv420p");
    for (const at of [3.05, 3.1]) {
      const chosen = await sharpMoment(video, at);
      try {
        assert.equal(chosen.quality, "best_available");
        assert.ok(chosen.sharpness >= 2, `${at} : ${chosen.sharpness}`);
        assert.ok(chosen.timeSeconds < 3.0 || chosen.timeSeconds > 3.12, `${at} : ${chosen.timeSeconds}`);
        assert.ok(Math.abs(chosen.timeSeconds - at) <= 1.0 + 1 / 30, `${at} : ${chosen.timeSeconds}`);
      } finally {
        chosen.release();
      }
    }
    // Noir au tout début, moment à 0 : une image texturée, pas d'erreur.
    const opening = await sharpMoment(lavfiMp4("color=c=black:s=320x576:r=30:d=0.2[k];testsrc2=size=320x576:rate=30:duration=3[a];[k][a]concat=n=2:v=1:a=0,format=yuv420p"), 0);
    try {
      assert.ok(opening.sharpness >= 2 && opening.timeSeconds >= 0.19 && opening.timeSeconds <= 1.0, `${opening.timeSeconds} / ${opening.sharpness}`);
    } finally {
      opening.release();
    }
    // Refusé : fenêtre toute noire → toujours 422 blank_moment.
    await assert.rejects(sharpMoment(lavfiMp4("color=c=black:s=320x576:r=30:d=4,format=yuv420p"), 2), (/** @type {any} */ error) => error.code === "unsupported" && error.detail === "blank_moment");
  });

  it("panoramique filé (2,0 à 2,6 s, flou de mouvement) : moment dedans, où chaque image est « coupée » de la suivante → une image nette hors du panoramique (« sharp ») ; refusé : l'image floue affichée déclarée nette", async () => {
    // Bande de mire de 4 000 px dont on fait défiler une fenêtre de 320 px de 40 px par image, floue pendant le défilement.
    const video = lavfiMp4("testsrc2=size=4000x576:rate=30:duration=5,crop=w=320:h=576:x='if(between(t,2,2.6),(t-2)*30*40,if(gt(t,2.6),0.6*30*40,0))':y=0,boxblur=luma_radius=20:luma_power=1:chroma_radius=10:enable='between(t,2,2.6)',format=yuv420p");
    for (const at of [2.4, 2.5]) {
      const window = await scan(video, at);
      const index = window.candidates.findIndex((candidate) => Math.abs(candidate.timeSeconds - at) < 0.002);
      assert.ok(index > 0, `${at} : image affichée absente`);
      const shown = window.candidates[index];
      // Condition de l'essai : l'image affichée est floue et isolée par des « coupures » des deux côtés.
      assert.ok(isCut(window.candidates[index - 1], shown) && isCut(shown, window.candidates[index + 1]), `${at} : pas isolée`);
      assert.ok(shown.sharpness < 20, `${at} : ${shown.sharpness}`);
      // Le panoramique réel ne se découpe qu'en images SEULES entre deux vrais plans (aucun morceau de 2 ou 3 images) : c'est ce qui permet d'en sortir.
      const sizes = [1];
      for (let n = 1; n < window.candidates.length; n += 1) {
        if (isCut(window.candidates[n - 1], window.candidates[n])) sizes.push(1);
        else sizes[sizes.length - 1] += 1;
      }
      assert.ok(sizes.length > 3 && sizes.slice(1, -1).every((size) => size === 1) && sizes[0] >= 4 && sizes.at(-1) >= 4, `${at} : ${sizes.join(",")}`);
      const chosen = await sharpMoment(video, at);
      try {
        assert.equal(chosen.quality, "sharp", String(at));
        assert.ok(chosen.timeSeconds < 2.0 || chosen.timeSeconds > 2.6, `${at} : ${chosen.timeSeconds}`);
        assert.ok(Math.abs(chosen.timeSeconds - at) <= 1.0 + 1e-6, `${at} : ${chosen.timeSeconds}`);
        assert.ok(chosen.sharpness > shown.sharpness, `${at} : ${chosen.sharpness}`);
      } finally {
        chosen.release();
      }
    }
    // Un moment au début du panoramique (plan non coupé) : toujours la dernière image nette avant le flou.
    const early = await sharpMoment(video, 2.2);
    try {
      assert.equal(early.quality, "sharp");
      assert.ok(early.timeSeconds < 2.0 && early.timeSeconds > 1.9, String(early.timeSeconds));
    } finally {
      early.release();
    }
  });

  it("montage rapide : trois vrais plans de 3 images entre deux plans longs, moment dans chacun → une image de CE plan (« best_available ») ; refusé : une image nette d'un autre plan", async () => {
    // testsrc2 1,5 s | mire de barres 3 images | motif sinusoïdal peu net 3 images | rgbtestsrc 3 images | testsrc2 retourné.
    const s = "s=320x576:r=30";
    const video = lavfiMp4(`testsrc2=${s}:d=1.5[a];smptebars=${s}:d=0.1[x];color=c=0x8090a0:${s}:d=0.1,geq=lum=128+30*sin(X/6)*sin(Y/6):cb=128:cr=140[y];rgbtestsrc=${s}:d=0.1[z];testsrc2=${s}:d=1.5,hflip,hue=h=120[b];[a][x][y][z][b]concat=n=5:v=1:a=0,format=yuv420p`);
    // Condition de l'essai : chaque plan court fait bien 3 images, coupé de ses voisins.
    const window = await scan(video, 1.633);
    const cuts = window.candidates.flatMap((candidate, n) => (n > 0 && isCut(window.candidates[n - 1], candidate) ? [Math.round(candidate.timeSeconds * 30)] : []));
    assert.deepEqual(cuts, [45, 48, 51, 54]);
    for (const [at, first] of [[1.5, 45], [1.533, 45], [1.6, 48], [1.633, 48], [1.667, 48], [1.7, 51], [1.767, 51]]) {
      const chosen = await sharpMoment(video, at);
      try {
        assert.equal(chosen.quality, "best_available", String(at));
        const n = Math.round(chosen.timeSeconds * 30);
        assert.ok(n >= first && n < first + 3, `${at} : image n° ${n}, hors du plan ${first}-${first + 2}`);
      } finally {
        chosen.release();
      }
    }
    // Permis : moment dans un plan long, juste avant le montage → une image nette de ce plan.
    const before = await sharpMoment(video, 1.4);
    try {
      assert.equal(before.quality, "sharp");
      assert.ok(Math.round(before.timeSeconds * 30) < 45, String(before.timeSeconds));
    } finally {
      before.release();
    }
  });

  it("coupure : deux plans collés à 12,0 s, à 11,99 s → une image du premier plan ; refusé : une image à 12,0 s ou après", async () => {
    const chosen = await sharpMoment(shotsVideo(), 11.99);
    try {
      assert.ok(chosen.timeSeconds < 12, String(chosen.timeSeconds));
      assert.ok(chosen.timeSeconds >= 10.99, String(chosen.timeSeconds));
    } finally {
      chosen.release();
    }
  });

  it("flou sur toute la seconde (5,2 à 6,9 s), à 6,0 s → une image à 60 % au moins de la netteté du plan, à 1,0 s au plus ; refusé : l'image floue de 6,0 s", async () => {
    const window = await scan(shotsVideo(), 6);
    const reference = p80(window.candidates.map((candidate) => candidate.sharpness));
    const blurred = window.candidates.find((candidate) => Math.abs(candidate.timeSeconds - 6) < 0.002);
    assert.ok(blurred && blurred.sharpness < MOMENT_SHARP_RATIO * reference, "l'image de 6,0 s est bien floue");
    const chosen = await sharpMoment(shotsVideo(), 6);
    try {
      assert.equal(chosen.quality, "sharp");
      assert.ok(Math.abs(chosen.timeSeconds - 6) <= 1.0 + 1e-6, String(chosen.timeSeconds));
      assert.ok(chosen.sharpness >= MOMENT_SHARP_RATIO * reference, `${chosen.sharpness} / ${reference}`);
      assert.ok(Math.abs(chosen.timeSeconds - 6) > 0.002);
    } finally {
      chosen.release();
    }
  });
});

// Règle v3 (lot « netteté » des retours du build 5) : un décor fixe et net
// (damier), un carré texturé qui va et vient très vite (demi-tours à 0,25 s,
// 0,75 s, 1,25 s… ; vitesse la plus grande à 0, 0,5, 1,0 s…). Toutes les
// images passent pour nettes (le décor domine la mesure) : la v2 garde
// l'image de la pause, la v3 une image proche d'un demi-tour.
describe("vrai ffmpeg, règle v3 de l'image du moment (le moins de mouvement)", { skip }, () => {
  /** @type {Buffer | undefined} */
  let moving;
  const movingVideo = () =>
    (moving ??= lavfiMp4(
      "testsrc2=size=96x96:rate=30:duration=4[fg];color=c=black:s=320x576:r=30:d=4,format=gray,geq=lum='40+40*mod(floor(X/8)+floor(Y/8),2)',format=yuv420p[bg];[bg][fg]overlay=x='112+80*sin(2*PI*t)':y=240,format=yuv420p"
    ));

  async function calmMoment(/** @type {Buffer} */ video, /** @type {number} */ atSeconds, /** @type {boolean} */ calm) {
    const served = await serveInMemory(video);
    try {
      return await sharpMomentFrame({ input: { url: served.url, protocolWhitelist: "http,tcp" }, atSeconds, calm }, { env, signal: new AbortController().signal, timeoutMs: () => 20_000 });
    } finally {
      await served.close();
    }
  }

  it("passe 1 : chaque image (sauf la première) porte son mouvement depuis la précédente", async () => {
    const window = await scan(movingVideo(), 2);
    assert.equal(window.candidates[0].motionBefore, undefined);
    assert.ok(window.candidates.slice(1).every((candidate) => typeof candidate.motionBefore === "number" && candidate.motionBefore >= 0));
  });

  it("pause en pleine vitesse (2,0 s) : la v2 rend l'image de la pause ; la v3 une image à moins de 0,1 s d'un demi-tour (1,75 ou 2,25 s) ; refusé : l'image de la pause", async () => {
    const v2 = await calmMoment(movingVideo(), 2, false);
    try {
      assert.equal(v2.quality, "sharp");
      assert.ok(Math.abs(v2.timeSeconds - 2) < 0.002, String(v2.timeSeconds));
    } finally {
      v2.release();
    }
    const v3 = await calmMoment(movingVideo(), 2, true);
    try {
      assert.equal(v3.calm, true);
      assert.equal(v3.quality, "sharp");
      assert.ok(Math.min(Math.abs(v3.timeSeconds - 1.75), Math.abs(v3.timeSeconds - 2.25)) < 0.1, String(v3.timeSeconds));
      assert.ok(Math.abs(v3.timeSeconds - 2) > 0.1);
    } finally {
      v3.release();
    }
  });

  it("sujet qui entre dans le cadre à 1,0 s puis le traverse (décor fixe à gros carreaux) : pause à 2,0 s → la v3 garde l'image de la v2 ; refusé : une image où le sujet est absent ou coupé", async () => {
    // Avant le correctif, la v3 rendait 1,0 s (sujet pas encore entré) : peu de mouvement, mais moins de détail.
    const crossing = lavfiMp4(
      "testsrc2=size=96x96:rate=30:duration=4[fg];color=c=black:s=320x576:r=30:d=4,format=gray,geq=lum='60+30*mod(floor(X/16)+floor(Y/16),2)',format=yuv420p[bg];[bg][fg]overlay=x='-96+200*(t-1)':y=240,format=yuv420p"
    );
    for (const at of [2, 2.4]) {
      const v2 = await calmMoment(crossing, at, false);
      const v3 = await calmMoment(crossing, at, true);
      try {
        assert.equal(v3.timeSeconds, v2.timeSeconds, `pause à ${at} s : ${v3.timeSeconds}`);
        assert.equal(v3.calm, false);
      } finally {
        v2.release();
        v3.release();
      }
    }
  });

  it("vidéo immobile (damier seul) : la v3 rend exactement l'image de la v2", async () => {
    const still = lavfiMp4("color=c=black:s=320x576:r=30:d=3,format=gray,geq=lum='40+40*mod(floor(X/8)+floor(Y/8),2)',format=yuv420p");
    const v2 = await calmMoment(still, 1.5, false);
    const v3 = await calmMoment(still, 1.5, true);
    try {
      assert.equal(v3.timeSeconds, v2.timeSeconds);
      assert.equal(v3.calm, false);
    } finally {
      v2.release();
      v3.release();
    }
  });
});
