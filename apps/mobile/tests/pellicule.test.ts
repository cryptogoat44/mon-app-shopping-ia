import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FILMSTRIP_MAX_FRAMES, adjacentStop, afterUnplayable, nearestStopIndex, parseFilmstrip, snapToStop } from "../src/lib/filmstrip";
import { linkAnalysisStatus } from "../src/lib/video-link-analysis";
import { sanitizeProps } from "../src/lib/analytics-events";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";

// Retours du build 5, lot « lecteur Instagram » (étape 2) : la pellicule,
// construite ÉTEINTE (interrupteur du serveur VIDEO_LINK_FILMSTRIP_ENABLED).
// Logique pure, puis tests qui lisent le source (style du projet) : un cas
// permis et un cas refusé par règle.
const MOBILE = join(__dirname, "..");
const code = (path: string) =>
  readFileSync(join(MOBILE, path), "utf8")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
const screen = code("src/app/(app)/spot/lecteur.tsx");
const controls = code("src/components/player-controls.tsx");
const api = code("src/lib/api.ts");
const between = (text: string, start: string, end: string) => {
  const from = text.indexOf(start);
  expect(from, start).toBeGreaterThanOrEqual(0);
  return text.slice(from, text.indexOf(end, from + start.length));
};

const IMAGE = "data:image/jpeg;base64,/9j/AAAA";
const frame = (timeSeconds: number) => ({ timeSeconds, image: IMAGE, width: 720, height: 1280 });

describe("réponse du serveur relue (parseFilmstrip)", () => {
  it("permis : durée, 1 à 16 images JPEG « data: » dans l'ordre du temps", () => {
    expect(parseFilmstrip({ durationSeconds: 11, frames: [frame(0.5), frame(3.2), frame(6.5)] })).toEqual({ durationSeconds: 11, frames: [frame(0.5), frame(3.2), frame(6.5)] });
    expect(parseFilmstrip({ durationSeconds: 11, frames: [frame(11.4)] })).not.toBeNull();
    expect(parseFilmstrip({ durationSeconds: 40, frames: Array.from({ length: FILMSTRIP_MAX_FRAMES }, (_, index) => frame(index * 2)) })).not.toBeNull();
  });

  it("refusé : rien, durée nulle, aucune ou 17 images, désordre, instant hors vidéo, image qui n'est pas un JPEG « data: », taille fausse", () => {
    for (const body of [
      null,
      "x",
      { durationSeconds: 0, frames: [frame(0)] },
      { durationSeconds: 11, frames: [] },
      { durationSeconds: 40, frames: Array.from({ length: FILMSTRIP_MAX_FRAMES + 1 }, (_, index) => frame(index)) },
      { durationSeconds: 11, frames: [frame(5), frame(2)] },
      { durationSeconds: 11, frames: [frame(12)] },
      { durationSeconds: 11, frames: [{ ...frame(1), image: "https://exemple.com/a.jpg" }] },
      { durationSeconds: 11, frames: [{ ...frame(1), image: "data:image/jpeg;base64," }] },
      { durationSeconds: 11, frames: [{ ...frame(1), width: 0 }] },
      { durationSeconds: 11, frames: [{ ...frame(1), height: 720.5 }] },
      { durationSeconds: 11, frames: [{ ...frame(Number.NaN) }] },
    ]) {
      expect(parseFilmstrip(body), JSON.stringify(body)?.slice(0, 80)).toBeNull();
    }
  });
});

describe("les crans de la barre", () => {
  const stops = [0.5, 3.2, 6.5];
  it("l'image la plus proche ; « ‹ » « › » d'image en image, rien au bout", () => {
    expect(nearestStopIndex(stops, 0)).toBe(0);
    expect(nearestStopIndex(stops, 4.5)).toBe(1);
    expect(nearestStopIndex(stops, 5)).toBe(2);
    expect(snapToStop(stops, 9)).toBe(6.5);
    expect(adjacentStop(stops, 3.2, 1)).toBe(6.5);
    expect(adjacentStop(stops, 3.3, -1)).toBe(0.5);
    expect(adjacentStop(stops, 6.5, 1)).toBeNull();
    expect(adjacentStop(stops, 0.5, -1)).toBeNull();
    expect(adjacentStop([], 1, 1)).toBeNull();
    expect(snapToStop([], 2)).toBe(2);
  });
});

describe("quand la pellicule prend le relais (afterUnplayable)", () => {
  const base = { reason: "embed_not_playable" as const, platform: "instagram", os: "ios", announced: true, linkKnown: true, tried: false };

  it("permis : Instagram que le lecteur ne peut pas lire (vidéo absente, refus, silence, lecteur muet ou arrêté, deux images ratées)", () => {
    for (const reason of ["embed_not_playable", "embed_refused", "embed_busy", "no_answer", "webview_error", "snapshot_failed"] as const) {
      expect(afterUnplayable({ ...base, reason }), reason).toBe("filmstrip");
    }
  });

  it("refusé : interrupteur éteint (= l'étape 1 exactement), déjà essayée, vidéo inconnue, TikTok, site, accord refusé, lecteur coupé", () => {
    expect(afterUnplayable({ ...base, announced: false })).toBe("guide");
    expect(afterUnplayable({ ...base, tried: true })).toBe("guide");
    expect(afterUnplayable({ ...base, linkKnown: false })).toBe("guide");
    expect(afterUnplayable({ ...base, platform: "tiktok" })).toBe("guide");
    expect(afterUnplayable({ ...base, os: "web" })).toBe("guide");
    for (const reason of ["consent_refused", "build_off", "server_off", "server_unknown", "not_ios", "no_snapshot", "embed_unavailable", "player_error", "snapshot_blurry"] as const) {
      expect(afterUnplayable({ ...base, reason }), reason).toBe("guide");
    }
  });

  it("statut du serveur : la pellicule seulement avec filmstrip ET l'image du moment pour Instagram, valeurs exactes true", () => {
    expect(linkAnalysisStatus({ enabled: false, frame: true, frameInstagram: true, filmstrip: true }).filmstrip).toBe(true);
    expect(linkAnalysisStatus({ enabled: false, frame: true, frameInstagram: true })).toEqual({ enabled: false, pieces: false, frame: true, frameInstagram: true });
    expect(linkAnalysisStatus({ enabled: false, frame: true, filmstrip: true }).filmstrip).toBeUndefined();
    expect(linkAnalysisStatus({ enabled: false, frame: true, frameInstagram: true, filmstrip: "true" }).filmstrip).toBeUndefined();
    expect(linkAnalysisStatus(null).filmstrip).toBeUndefined();
  });
});

describe("l'écran", () => {
  it("fallback() essaie la pellicule d'abord (une fois par lien), avant tout écran de secours ; l'état « annoncée » vient du serveur", () => {
    const fn = between(screen, "function fallback(reason: FallbackReason) {", "async function startFilmstrip(");
    expect(fn.indexOf("afterUnplayable(")).toBeGreaterThan(0);
    expect(fn.indexOf("afterUnplayable(")).toBeLessThan(fn.indexOf('setStage({ kind: "fallback", reason })'));
    expect(fn).toContain("return void startFilmstrip(reason);");
    expect(screen).toContain("filmstripAnnounced.current = status.filmstrip === true;");
  });

  it("échec de la pellicule → l'écran de secours avec la même raison (jamais un écran vide) ; abandonnée en quittant ou par la capture", () => {
    const fn = between(screen, "async function startFilmstrip(", "function filmSeek(");
    expect(fn).toContain("filmstripTried.current = true;");
    expect(fn).toContain("fetchVideoLinkFilmstrip(video.canonicalUrl, controller.signal)");
    expect(between(fn, "} catch {", "} finally {")).toContain("fallback(reason);");
    expect(screen).toContain("filmstripAbort.current?.abort();");
    expect(between(screen, "function showCapture() {", "function backToAuto()")).toContain("filmstripAbort.current?.abort();");
  });

  it("« Spotter ce moment » sur la pellicule est immédiat : aucune demande au serveur, l'image part comme une photo avec son instant", () => {
    const fn = between(screen, "function spotFilmstrip() {", "async function startPlayer(");
    expect(fn).toContain("beginFromPhoto(frame.image, { width: frame.width, height: frame.height }, { video: videoContext });");
    expect(fn).toContain("momentSeconds: momentSeconds(frame.timeSeconds)");
    expect(fn).toContain('track("player_spot", { platform, image_source: "filmstrip", adjusted, link_platform: platform });');
    for (const forbidden of ["fetchVideoLinkFrame", "fetchVideoLinkFilmstrip", "snapshotPlayer", "await "]) expect(fn, forbidden).not.toContain(forbidden);
  });

  it("même écran que le lecteur : image au format de la vidéo, barre à crans sans Lecture ni son, « Spotter ce moment », capture, phrase de confidentialité", () => {
    const branch = between(screen, '} else if (stage.kind === "filmstrip") {', '} else if (stage.kind === "firstPlay") {');
    expect(branch).toContain("stops={strip ? strip.frames.map((frame) => frame.timeSeconds) : []}");
    expect(branch).toContain("onPress={spotFilmstrip}");
    expect(branch).toContain("{captureLink}");
    expect(branch).toContain("t.player.filmstripPrivacy");
    expect(branch).toContain("t.player.filmstripPreparing");
    // Refusé : aucun lecteur intégré (EmbeddedPlayer) ni lecture du fichier vidéo.
    expect(branch).not.toContain("EmbeddedPlayer");
    expect(branch).not.toMatch(/<Video\b/);
  });

  it("la barre : sans `stops`, Lecture et son comme avant ; avec, ni l'un ni l'autre, et un cran par image", () => {
    expect(controls).toContain("const stills = p.stops !== undefined;");
    expect(controls).toContain("{stills ? null : (");
    expect(controls).toContain("{stills ? (");
    expect(controls).toContain("const next = stops ? adjacentStop(stops, shown.current, direction) : stepSeconds(shown.current, direction * live.current.step, live.current.duration);");
  });

  it("l'appel : POST /api/video-links/filmstrip, le lien seul, réponse vérifiée, délai de l'app", () => {
    const fn = between(api, "export async function fetchVideoLinkFilmstrip(", "export async function analyzeVideoLink(");
    expect(fn).toContain('authorizedFetch("/api/video-links/filmstrip", { method: "POST", body: JSON.stringify({ url }), signal: controller.signal })');
    expect(fn).toContain("parseFilmstrip(");
    expect(fn).toContain("VIDEO_LINK_FILMSTRIP_TIMEOUT_MS");
  });
});

describe("textes et statistiques", () => {
  it("textes FR et EN présents", () => {
    for (const dict of [fr, en]) {
      expect(dict.player.filmstripPreparing.length).toBeGreaterThan(5);
      expect(dict.player.filmstripHelp.length).toBeGreaterThan(20);
      expect(dict.player.filmstripPrivacy).toContain("Instagram");
      expect(dict.player.filmstripImage("0:04,3", "0:11")).toContain("0:11");
    }
  });

  it("permis : player_filmstrip shown / failed, player_spot filmstrip, player_unavailable next filmstrip ; refusé : une autre valeur", () => {
    expect(sanitizeProps("player_filmstrip", { result: "shown", link_platform: "instagram" })).toEqual({ result: "shown", link_platform: "instagram" });
    expect(sanitizeProps("player_filmstrip", { result: "failed" })).toEqual({ result: "failed" });
    expect(sanitizeProps("player_filmstrip", { result: "0:04" })).toEqual({});
    expect(sanitizeProps("player_spot", { image_source: "filmstrip" }).image_source).toBe("filmstrip");
    expect(sanitizeProps("player_unavailable", { next: "filmstrip" }).next).toBe("filmstrip");
  });
});
