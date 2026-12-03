// Image du moment, règle « v3 » (lot « netteté » des retours du build 5) :
// l'image où ça bouge le moins, dans le même plan, au plus près (logique
// pure), réglages MOMENT_CALM_SELECTION et MOMENT_HIGH_RES, champ "maxEdge",
// choix du fichier en haute résolution, journal du service (faux yt-dlp et
// ffmpeg, boucle locale seulement). Les essais avec le vrai ffmpeg sont dans
// real-ffmpeg.test.js.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { maxEdgeField } from "../src/app.js";
import { momentSelectionName, readConfig } from "../src/config.js";
import { LIMITS } from "../src/contract.js";
import { exactFrameArgs, momentEdge } from "../src/ffmpeg.js";
import { grayDifference, MOMENT_CALM_MAX_SHARPNESS_LOSS, MOMENT_CALM_MIN_MOTION, MOMENT_CALM_RATIO, motionPerFrame, pickCalmMoment, pickSharpMoment } from "../src/selection.js";
import { chooseFormat } from "../src/ytdlp.js";
import { startWorker, tiktok } from "./helpers.js";

const HASH = { A: "0".repeat(64), B: "1".repeat(64), C: "01".repeat(32) };
const COLORS = { A: Array.from({ length: 27 }, () => 100), B: Array.from({ length: 27 }, () => 200), C: Array.from({ length: 27 }, () => 30) };

/** Image jugée de synthèse : instant, mouvement depuis la précédente, plan. */
const frame = (/** @type {number} */ timeSeconds, /** @type {number | undefined} */ motionBefore, /** @type {"A" | "B" | "C"} */ shot = "A", sharpness = 1000) => ({
  timeSeconds: Math.round(timeSeconds * 1000) / 1000,
  sharpness,
  hash: HASH[shot],
  colors: COLORS[shot],
  ...(motionBefore === undefined ? {} : { motionBefore }),
});

/** Images de 8,5 s à 11,0 s (fenêtre de la passe 1 pour une pause à 10,0 s), tous les `step`. */
function window(/** @type {(t: number) => number} */ motion, /** @type {(t: number) => "A" | "B" | "C"} */ shot = () => "A", step = 1 / 30) {
  const list = [];
  for (let index = 0; 8.5 + index * step <= 11 + 1e-9; index += 1) {
    const t = 8.5 + index * step;
    list.push(frame(t, index === 0 ? undefined : motion(t), shot(t)));
  }
  return list;
}

describe("règle v3 : mesure du mouvement", () => {
  it("écart moyen de gris : identiques → 0 ; noir contre blanc → 255", () => {
    const black = new Uint8Array(96 * 96 * 3);
    const white = new Uint8Array(96 * 96 * 3).fill(255);
    assert.equal(grayDifference(black, black), 0);
    assert.ok(Math.abs(grayDifference(black, white) - 255) < 1e-6);
  });
  it("ramené à 1/30 s : à 60 images/s, un écart compte double ; écart de temps nul : tel quel", () => {
    assert.ok(Math.abs(motionPerFrame(1, 1 / 60) - 2) < 1e-9);
    assert.ok(Math.abs(motionPerFrame(3, 1 / 30) - 3) < 1e-9);
    assert.equal(motionPerFrame(2, 0), 2);
  });
  it("valeurs de départ (à régler sur de vraies vidéos)", () => {
    assert.equal(MOMENT_CALM_RATIO, 0.6);
    assert.equal(MOMENT_CALM_MIN_MOTION, 1);
    assert.equal(MOMENT_CALM_MAX_SHARPNESS_LOSS, 0.05);
  });
});

describe("règle v3 : choix de l'image (pickCalmMoment, logique pure)", () => {
  it("vidéo immobile (bruit de compression seulement) → exactement l'image de la v2, l'image vue ; refusé : une autre image", () => {
    const list = window(() => 0.3);
    const v2 = pickSharpMoment(list, 10);
    const v3 = pickCalmMoment(list, 10);
    assert.equal(v3.frame, v2.frame);
    assert.equal(v3.calm, false);
    assert.equal(v3.quality, "sharp");
  });

  it("sujet qui bouge devant un décor fixe (toutes les images passent pour nettes) → l'image calme la plus proche (demi-tour à 10,17 s) ; refusé : l'image floue de la pause", () => {
    // Mouvement fort partout, sauf autour d'un demi-tour à 10,15–10,2 s.
    const list = window((t) => (t >= 10.14 && t <= 10.21 ? 0.5 : 4));
    const v2 = pickSharpMoment(list, 10);
    assert.equal(v2.frame.timeSeconds, 10, "la v2 garde l'image de la pause");
    const v3 = pickCalmMoment(list, 10);
    assert.equal(v3.calm, true);
    assert.equal(v3.quality, "sharp");
    assert.ok(v3.frame.timeSeconds > 10.13 && v3.frame.timeSeconds < 10.22, String(v3.frame.timeSeconds));
    assert.notEqual(v3.frame.timeSeconds, 10);
  });

  it("premier palier d'abord : une image calme à ±0,25 s passe avant une plus calme encore à 0,8 s", () => {
    const list = window((t) => (t >= 9.78 && t <= 9.84 ? 1 : t >= 10.78 && t <= 10.84 ? 0.1 : 4));
    const v3 = pickCalmMoment(list, 10);
    assert.equal(v3.calm, true);
    assert.ok(Math.abs(v3.frame.timeSeconds - 10) <= 0.25 + 1e-6, String(v3.frame.timeSeconds));
  });

  it("jamais au-delà d'une coupure : le plan voisin est calme, le plan de la pause non → la v2 ; refusé : une image du plan voisin", () => {
    const list = window((t) => (t >= 10.1 ? 0.2 : 4), (t) => (t < 10.1 ? "A" : "B"));
    const v3 = pickCalmMoment(list, 10);
    assert.equal(v3.frame.hash, HASH.A);
    assert.equal(v3.frame, pickSharpMoment(list, 10).frame);
    assert.equal(v3.calm, false);
  });

  it("jamais au-delà de ±1,0 s : la seule image calme est à 1,2 s avant → la v2", () => {
    const list = window((t) => (t >= 8.76 && t <= 8.84 ? 0.1 : 4));
    const v3 = pickCalmMoment(list, 10);
    assert.equal(v3.calm, false);
    assert.equal(v3.frame.timeSeconds, 10);
  });

  it("« best_available » inchangé : pause dans un morceau de 3 images → exactement la v2, jamais remplacée", () => {
    const list = window((t) => (t >= 9.9 && t <= 10.05 ? 4 : 0.1), (t) => (t < 9.93 ? "B" : t <= 10.01 ? "A" : "C"));
    const v2 = pickSharpMoment(list, 10);
    assert.equal(v2.quality, "best_available");
    const v3 = pickCalmMoment(list, 10);
    assert.equal(v3.frame, v2.frame);
    assert.equal(v3.quality, "best_available");
    assert.equal(v3.calm, false);
  });

  it("image doublée (identique à la précédente) : jamais prise pour une image calme", () => {
    // À 10,1 s, l'image répète la précédente (écart 0) mais la suivante bouge autant que le reste.
    const list = window((t) => (Math.abs(t - 10.1) < 0.01 ? 0 : 4));
    const v3 = pickCalmMoment(list, 10);
    assert.equal(v3.calm, false);
    assert.equal(v3.frame.timeSeconds, 10);
  });

  it("mouvement inconnu (aucune voisine) : jamais préférée ; choix v2 au mouvement inconnu : gardé", () => {
    const list = window(() => 4).map((candidate) => {
      const { motionBefore, ...rest } = candidate;
      return Math.abs(candidate.timeSeconds - 10.1) < 0.02 || Math.abs(candidate.timeSeconds - 10.133) < 0.002 ? rest : candidate;
    });
    assert.equal(pickCalmMoment(list, 10).calm, false);
    const unknown = window(() => 4).map((candidate) => {
      const { motionBefore, ...rest } = candidate;
      return Math.abs(candidate.timeSeconds - 10) < 0.002 || Math.abs(candidate.timeSeconds - 10.033) < 0.002 ? rest : candidate;
    });
    assert.equal(pickCalmMoment(unknown, 10).frame.timeSeconds, 10);
    assert.equal(pickCalmMoment(unknown, 10).calm, false);
  });

  it("seuil : 60 % du mouvement de la v2 → remplacée ; 61 % → gardée ; v2 sous le mouvement minimal → gardée", () => {
    const calmAt = (/** @type {number} */ value, /** @type {number} */ base) => window((t) => (t >= 10.09 && t <= 10.14 ? value : base));
    assert.equal(pickCalmMoment(calmAt(2.4, 4), 10).calm, true);
    assert.equal(pickCalmMoment(calmAt(2.44, 4), 10).calm, false);
    assert.equal(pickCalmMoment(calmAt(0.1, 0.9), 10).calm, false);
  });

  it("60 images/s : même règle, sur les mouvements ramenés à 1/30 s", () => {
    const list = window((t) => (t >= 9.84 && t <= 9.88 ? 0.5 : 4), () => "A", 1 / 60);
    const v3 = pickCalmMoment(list, 10);
    assert.equal(v3.calm, true);
    assert.ok(v3.frame.timeSeconds >= 9.84 && v3.frame.timeSeconds <= 9.88, String(v3.frame.timeSeconds));
  });

  it("sujet sorti du cadre : l'image calme a perdu 10 % de netteté → la v2 ; permis : 3 % de moins → remplacée", () => {
    const calmWith = (/** @type {number} */ sharpness) =>
      window((t) => (t >= 10.09 && t <= 10.14 ? 0.5 : 4)).map((candidate) => (candidate.timeSeconds >= 10.09 && candidate.timeSeconds <= 10.14 ? { ...candidate, sharpness } : candidate));
    const refused = pickCalmMoment(calmWith(900), 10);
    assert.equal(refused.calm, false);
    assert.equal(refused.frame.timeSeconds, 10);
    const allowed = pickCalmMoment(calmWith(970), 10);
    assert.equal(allowed.calm, true);
    assert.ok(allowed.frame.timeSeconds >= 10.09 && allowed.frame.timeSeconds <= 10.14, String(allowed.frame.timeSeconds));
  });
});

describe("réglages MOMENT_CALM_SELECTION et MOMENT_HIGH_RES (config.js)", () => {
  const SECRET = "c".repeat(40);
  it("v3 allumée par défaut avec la v2 ; seule la valeur exacte « false » ramène à la v2", () => {
    assert.equal(readConfig({ VIDEO_WORKER_SECRET: SECRET }).momentCalmSelection, true);
    assert.equal(readConfig({ VIDEO_WORKER_SECRET: SECRET, MOMENT_CALM_SELECTION: "false" }).momentCalmSelection, false);
    for (const value of ["true", "FALSE", " false", "0", ""]) assert.equal(readConfig({ VIDEO_WORKER_SECRET: SECRET, MOMENT_CALM_SELECTION: value }).momentCalmSelection, true, JSON.stringify(value));
  });
  it("ligne de démarrage : v1 sans MOMENT_SHARP_SELECTION, v3 avec, v2 avec MOMENT_CALM_SELECTION=false", () => {
    const name = (/** @type {Record<string, string>} */ env) => momentSelectionName(readConfig({ VIDEO_WORKER_SECRET: SECRET, ...env }));
    assert.equal(name({}), "v1");
    assert.equal(name({ MOMENT_CALM_SELECTION: "false" }), "v1");
    assert.equal(name({ MOMENT_SHARP_SELECTION: "true" }), "v3");
    assert.equal(name({ MOMENT_SHARP_SELECTION: "true", MOMENT_CALM_SELECTION: "false" }), "v2");
  });
  it("haute résolution éteinte par défaut ; seule la valeur exacte « true » l'allume", () => {
    assert.equal(readConfig({ VIDEO_WORKER_SECRET: SECRET }).momentHighRes, false);
    assert.equal(readConfig({ VIDEO_WORKER_SECRET: SECRET, MOMENT_HIGH_RES: "true" }).momentHighRes, true);
    for (const value of ["1", "TRUE", " true", "yes", ""]) assert.equal(readConfig({ VIDEO_WORKER_SECRET: SECRET, MOMENT_HIGH_RES: value }).momentHighRes, false, JSON.stringify(value));
  });
});

describe("haute résolution : champ maxEdge, passe 2 et choix du fichier", () => {
  it("maxEdge : entier de 1 281 à 1 920 gardé ; absent, texte, décimal, trop petit ou trop grand → ignoré (jamais d'erreur)", () => {
    assert.equal(maxEdgeField(1920), 1920);
    assert.equal(maxEdgeField(1600), 1600);
    for (const value of [undefined, "1920", 1920.5, 1280, 640, 1921, 4000, null, Number.NaN]) assert.equal(maxEdgeField(value), undefined, String(value));
  });
  it("passe 2 : maxEdge 1 920 → image de 1 920 px au plus ; absent ou invalide → 1 280 px, comme aujourd'hui", () => {
    const input = { url: "http://127.0.0.1:43123/0123456789abcdef0123456789abcdef.mp4", protocolWhitelist: "http,tcp" };
    const filter = (/** @type {number | undefined} */ maxEdge) => {
      const args = exactFrameArgs({ input, atSeconds: 2, maxEdge });
      return args[args.indexOf("-filter_complex") + 1];
    };
    assert.ok(filter(1920).includes("min(1920,iw)"));
    assert.ok(filter(undefined).includes("min(1280,iw)"));
    assert.ok(filter(4000).includes("min(1280,iw)"));
    assert.deepEqual(exactFrameArgs({ input, atSeconds: 2 }), exactFrameArgs({ input, atSeconds: 2, maxEdge: undefined }));
    assert.equal(momentEdge(1920), LIMITS.maxMomentHighResEdge);
    assert.equal(momentEdge(undefined), LIMITS.maxFrameEdge);
  });

  const base = { ext: "mp4", protocol: "https", acodec: "none" };
  const info = {
    durationSeconds: 10,
    isLive: false,
    playlistIndex: null,
    formats: [
      { ...base, format_id: "h264_540p", url: "https://c.test/540", vcodec: "h264", width: 576, height: 1024 },
      { ...base, format_id: "h264_720p", url: "https://c.test/720", vcodec: "h264", width: 720, height: 1280 },
      { ...base, format_id: "bytevc1_1080p", url: "https://c.test/h1080", vcodec: "h265", width: 1080, height: 1920 },
      { ...base, format_id: "h264_4k", url: "https://c.test/4k", vcodec: "h264", width: 2160, height: 3840 },
    ],
  };
  it("éteinte : le choix d'aujourd'hui (H.264 720) ; allumée : le plus grand petit côté jusqu'à 1 080, H.265 s'il est seul à le donner ; refusé : la 4K", () => {
    assert.equal(chooseFormat(info)?.formatId, "h264_720p");
    assert.equal(chooseFormat(info, { highRes: false })?.formatId, "h264_720p");
    assert.equal(chooseFormat(info, { highRes: true })?.formatId, "bytevc1_1080p");
  });
  it("allumée : à taille égale, H.264 avant H.265 ; un fichier annoncé au-delà de 40 Mo est écarté", () => {
    const withH264 = { ...info, formats: [...info.formats, { ...base, format_id: "h264_1080p", url: "https://c.test/1080", vcodec: "avc1.640028", width: 1080, height: 1920 }] };
    assert.equal(chooseFormat(withH264, { highRes: true })?.formatId, "h264_1080p");
    const heavy = { ...info, formats: info.formats.map((format) => (format.format_id === "bytevc1_1080p" ? { ...format, filesize: 41 * 1024 * 1024 } : format)) };
    assert.equal(chooseFormat(heavy, { highRes: true })?.formatId, "h264_720p");
  });
});

describe("POST /frames : règle v3 et haute résolution (faux yt-dlp et ffmpeg)", () => {
  /** @type {Awaited<ReturnType<typeof startWorker>>} */
  let v3;
  /** @type {Awaited<ReturnType<typeof startWorker>>} */
  let highRes;
  before(async () => {
    v3 = await startWorker({ momentSharpSelection: true, momentCalmSelection: true });
    highRes = await startWorker({ momentSharpSelection: true, momentCalmSelection: true, momentHighRes: true });
  });
  after(async () => {
    await v3.stop();
    await highRes.stop();
  });

  const downloadFormat = (/** @type {Awaited<ReturnType<typeof startWorker>>} */ worker) => {
    const args = worker.records("yt-dlp").filter((entry) => entry.args.includes("--output")).at(-1)?.args ?? [];
    return String(args[args.indexOf("--format") + 1]).split("/")[0];
  };
  const exactFilter = (/** @type {Awaited<ReturnType<typeof startWorker>>} */ worker) => {
    const args = worker.records("ffmpeg").at(-1)?.args ?? [];
    return String(args[args.indexOf("-filter_complex") + 1]);
  };

  it("journal en v3 : selection « v3 », calm, tailles de l'image et du fichier ; contrat inchangé ; jamais l'adresse ni l'instant", async () => {
    const result = await v3.frames({ ...tiktok("static"), atSeconds: 3.217 });
    assert.equal(result.status, 200);
    assert.deepEqual(Object.keys(result.body).sort(), ["durationSeconds", "frames"]);
    assert.equal(result.body.frames.length, 1);
    const entry = v3.logs.at(-1);
    assert.equal(entry?.selection, "v3");
    assert.equal(entry?.quality, "sharp");
    assert.equal(typeof entry?.calm, "boolean");
    assert.equal(entry?.frameWidth, result.body.frames[0].width);
    assert.equal(entry?.frameHeight, result.body.frames[0].height);
    assert.equal(entry?.srcShortSide, 720);
    const text = JSON.stringify(v3.logs);
    for (const forbidden of ["3.217", "tiktok.com", "7000000000000000001"]) assert.ok(!text.includes(forbidden), forbidden);
  });

  it("réglage haute résolution éteint : maxEdge 1 920 ignoré → fichier H.264 720 et image de 1 280 px, comme aujourd'hui", async () => {
    const result = await v3.frames({ ...tiktok("static"), atSeconds: 3, maxEdge: 1920 });
    assert.equal(result.status, 200);
    assert.equal(downloadFormat(v3), "h264_720p");
    assert.ok(exactFilter(v3).includes("min(1280,iw)"));
  });

  it("réglage allumé SANS maxEdge (ancien serveur) → comme aujourd'hui ; AVEC maxEdge 1 920 → fichier 1 080 et image de 1 920 px au plus", async () => {
    const old = await highRes.frames({ ...tiktok("static"), atSeconds: 3 });
    assert.equal(old.status, 200);
    assert.equal(downloadFormat(highRes), "h264_720p");
    assert.ok(exactFilter(highRes).includes("min(1280,iw)"));
    const bigger = await highRes.frames({ ...tiktok("static"), atSeconds: 3, maxEdge: 1920 });
    assert.equal(bigger.status, 200);
    assert.equal(downloadFormat(highRes), "bytevc1_1080p");
    assert.ok(exactFilter(highRes).includes("min(1920,iw)"));
    assert.equal(highRes.logs.at(-1)?.srcShortSide, 1080);
    // maxEdge invalide : ignoré, jamais une erreur.
    const invalid = await highRes.frames({ ...tiktok("static"), atSeconds: 3, maxEdge: "grand" });
    assert.equal(invalid.status, 200);
    assert.ok(exactFilter(highRes).includes("min(1280,iw)"));
  });

  it("haute résolution : jamais hors du mode « moment » (sans atSeconds, maxEdge ne change rien)", async () => {
    const result = await highRes.frames({ ...tiktok("ok8"), maxEdge: 1920 });
    assert.equal(result.status, 200);
    assert.equal(downloadFormat(highRes), "h264_720p");
  });
});
