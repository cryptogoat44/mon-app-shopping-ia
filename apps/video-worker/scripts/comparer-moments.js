#!/usr/bin/env node
// Outil de calibration de l'image du moment (lot 4a des retours du build 4),
// à lancer À LA MAIN sur une machine de travail, jamais sur Render : il ne
// fait pas partie de l'image déployée (le Dockerfile ne copie que
// package.json et src).
//
//   node scripts/comparer-moments.js <video.mp4> <instant> [<instant>…] <dossier-de-sortie>
//
// Pour chaque instant (en secondes, 0 à 90), il écrit dans le dossier de
// sortie l'image de la règle d'aujourd'hui (« <instant>-v1.jpg »), celle de
// la règle v2 (« <instant>-v2.jpg », réglage MOMENT_SHARP_SELECTION) et celle
// de la règle v3 (« <instant>-v3.jpg », réglage MOMENT_CALM_SELECTION), et
// affiche une ligne : instant demandé, instant rendu, netteté (mesurée sur
// la petite image de 96 px, comme le service) et qualité de chacune, et le
// temps de calcul. Il utilise EXACTEMENT le code du service (ffmpeg.js,
// selection.js, job.js), sur le fichier servi depuis la mémoire sur la
// boucle locale, comme en production.
//
// Aucun réseau : ni yt-dlp, ni Internet ; seulement un fichier déjà sur le
// disque et la boucle locale (127.0.0.1). Il n'écrit que dans le dossier de
// sortie donné, et ne modifie ni n'efface jamais la vidéo d'entrée. Après la
// calibration : effacer les vidéos ET les images (README.md).
import { mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { LIMITS } from "../src/contract.js";
import { extractCandidates, parseDurationLine } from "../src/ffmpeg.js";
import { momentTime, sharpMomentFrame } from "../src/job.js";
import { serveInMemory } from "../src/memserve.js";
import { childEnvironment, runProgram } from "../src/run.js";
import { pickMoment } from "../src/selection.js";

const USAGE = "Usage : node scripts/comparer-moments.js <video.mp4> <instant> [<instant>…] <dossier-de-sortie>";

async function main() {
  const args = process.argv.slice(2);
  if (args.length < 3) fail(USAGE);
  const videoPath = resolve(args[0]);
  const outputDir = resolve(args[args.length - 1]);
  const instants = args.slice(1, -1).map((text) => {
    const value = Number(text);
    if (!/^\d+(?:\.\d+)?$/.test(text) || !Number.isFinite(value) || value > LIMITS.maxVideoSeconds) fail(`Instant invalide : « ${text} » (un nombre de secondes, de 0 à ${LIMITS.maxVideoSeconds}, par exemple 6 ou 11.99).`);
    return value;
  });
  let video;
  try {
    if (!statSync(videoPath).isFile()) fail(`Pas un fichier : ${videoPath}`);
    video = readFileSync(videoPath);
  } catch {
    fail(`Vidéo illisible : ${videoPath}`);
  }
  // Le dossier de sortie ne peut pas être la vidéo elle-même.
  if (outputDir === videoPath || outputDir === realpathSync(videoPath)) fail("Le dossier de sortie ne peut pas être la vidéo.");
  mkdirSync(outputDir, { recursive: true });

  const env = childEnvironment(process.env);
  const signal = new AbortController().signal;
  const served = await serveInMemory(video);
  try {
    const input = { url: served.url, protocolWhitelist: "http,tcp" };
    const duration = await videoDuration(input.url, env, signal);
    console.log(`vidéo : ${Math.round(video.length / 1024)} Ko, ${duration === null ? "durée inconnue" : `${duration.toFixed(2)} s`}`);
    console.log("instant | v1 : rendu, netteté, temps | v2 : rendu, netteté, qualité, images jugées, passe 1 + passe 2 | v3 : rendu, netteté, qualité, image plus calme ?, passe 1 + passe 2");
    for (const requested of instants) {
      const at = momentTime(requested, duration);
      const name = String(requested);

      // Règle d'aujourd'hui (v1) : une passe, une seconde, 40 % de la meilleure.
      const v1StartedAt = Date.now();
      let v1Line;
      try {
        const extracted = await extractCandidates({ input, mode: "moment", atSeconds: at }, { env, signal, timeoutMs: 30_000 });
        try {
          const chosen = pickMoment(extracted.candidates, at);
          writeFileSync(join(outputDir, `${name}-v1.jpg`), chosen.jpeg);
          v1Line = `${chosen.timeSeconds.toFixed(3)} s, ${Math.round(chosen.sharpness)}, ${Date.now() - v1StartedAt} ms`;
        } finally {
          extracted.release();
        }
      } catch (error) {
        v1Line = `échec (${describe(error)})`;
      }

      // Règle v2 : passe 1 (96 px), choix, passe 2 (image exacte), exactement
      // comme en production (images espacées d'au moins 32 ms d'après leurs
      // instants réels, quelle que soit la cadence).
      let v2Line;
      try {
        const chosen = await sharpMomentFrame({ input, atSeconds: at }, { env, signal, timeoutMs: () => 30_000 });
        try {
          writeFileSync(join(outputDir, `${name}-v2.jpg`), chosen.jpeg);
          v2Line = `${chosen.timeSeconds.toFixed(3)} s, ${Math.round(chosen.sharpness)}, ${chosen.quality}, ${chosen.scanned} images, ${chosen.scanMs} + ${chosen.exactMs} ms`;
        } finally {
          chosen.release();
        }
      } catch (error) {
        v2Line = `échec (${describe(error)})`;
      }
      // Règle v3 (lot « netteté » des retours du build 5) : le choix v2, ou
      // l'image du même plan où ça bouge le moins (MOMENT_CALM_RATIO).
      let v3Line;
      try {
        const chosen = await sharpMomentFrame({ input, atSeconds: at, calm: true }, { env, signal, timeoutMs: () => 30_000 });
        try {
          writeFileSync(join(outputDir, `${name}-v3.jpg`), chosen.jpeg);
          v3Line = `${chosen.timeSeconds.toFixed(3)} s, ${Math.round(chosen.sharpness)}, ${chosen.quality}, ${chosen.calm ? "plus calme" : "comme v2"}, ${chosen.scanMs} + ${chosen.exactMs} ms`;
        } finally {
          chosen.release();
        }
      } catch (error) {
        v3Line = `échec (${describe(error)})`;
      }
      console.log(`${name} s | v1 : ${v1Line} | v2 : ${v2Line} | v3 : ${v3Line}`);
    }
  } finally {
    await served.close();
    video.fill(0);
  }
  console.log(`images écrites dans : ${outputDir}`);
}

/** Durée annoncée par ffmpeg (ligne « Duration »), ou null. */
async function videoDuration(/** @type {string} */ url, /** @type {Record<string, string>} */ env, /** @type {AbortSignal} */ signal) {
  /** @type {{ seconds: number | null }} */
  const found = { seconds: null };
  await runProgram("ffmpeg", ["-hide_banner", "-nostdin", "-protocol_whitelist", "http,tcp", "-f", "mp4", "-i", url], {
    env,
    signal,
    timeoutMs: 15_000,
    maxStdoutBytes: 1024,
    onStderrLine(line) {
      found.seconds ??= parseDurationLine(line);
    },
  });
  return found.seconds;
}

function describe(/** @type {unknown} */ error) {
  return error && typeof error === "object" && "detail" in error ? String(error.detail) : error instanceof Error ? error.message : "inconnu";
}

/** @returns {never} */
function fail(/** @type {string} */ message) {
  console.error(message);
  process.exit(1);
}

main().catch((error) => {
  console.error(`Échec : ${describe(error)}`);
  process.exit(1);
});
