import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Build 7 (voie B), lot « branchement » : un lien ouvre le lecteur de Spotto (obtenir, télécharger, afficher), repli
// automatique sur le lecteur officiel du build 6, « Une autre pièce de cette vidéo », NATIVE_VIEWER allumé.
// Logique pure avec de faux modules (le bac à sable ne joint ni Instagram, ni TikTok, ni notre serveur), puis tests qui
// lisent le source. Aucun contenu réel : adresses et pseudos fabriqués.

vi.mock("react-native", () => ({ Platform: { OS: "ios" } }));
const api = vi.hoisted(() => ({
  readVideoLinkStatusBody: vi.fn(),
  requestVideoLinkMedia: vi.fn(),
  videoLinkMediaFile: vi.fn(),
}));
vi.mock("../src/lib/api", () => api);
// Les vrais modules natifs ne sont jamais chargés ici : l'enchaînement reçoit de faux modules (runAcquire).
vi.mock("../src/lib/media-library", () => ({ findKept: vi.fn(), importMedia: vi.fn() }));
vi.mock("../src/lib/instagram-fetch", () => ({ fetchInstagramMedia: vi.fn() }));

import { ApiError } from "../src/lib/api-error";
import { RELAY_OFF, fetchRelaySwitches, fetchServerMedia, readRelayAnswer, relayAccepts, relayFailure, relaySwitches } from "../src/lib/server-media";
import {
  MEDIA_HARD_TIMEOUT_MS,
  MEDIA_TOTAL_TIMEOUT_MS,
  RELAY_ANSWER_TIMEOUT_MS,
  RELAY_SECOND_PATH_MS,
  acquireTimeCheck,
  isTiktokShortLink,
  mediaShape,
  nextTimeCheck,
  relaySecondPathAllowed,
  runAcquire,
  shortLinkFullUrl,
  waitingKind,
  type AcquirePorts,
} from "../src/lib/media-acquire";
import { MEDIA_READY_TIMEOUT_MS, type LocalMedia, type RemoteMedia, type SpotMediaContext } from "../src/lib/spot-media";
import { ANALYTICS_EVENTS, sanitizeProps } from "../src/lib/analytics-events";
import { JOURNEY_ENTRIES } from "../src/lib/journey-entries";
import { NATIVE_VIEWER } from "../src/lib/player-flags";
import { frameStillCurrent, momentToKeep } from "../src/lib/viewer-state";
import { libraryKey } from "../src/lib/media-library-rules";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";

const read = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");

const MEDIA_ID = "0123456789abcdef0123456789abcdef";
const OUR_FILE = `https://api.exemple.test/api/video-links/media/${MEDIA_ID}`;
const AUTH = { Authorization: "Bearer jeton-exemple" };
const TIKTOK: SpotMediaContext = { url: "https://www.tiktok.com/@compte.exemple/video/7400000000000000001", platform: "tiktok", creatorHandle: null };
const REEL: SpotMediaContext = { url: "https://www.instagram.com/reel/CodeExemple1/", platform: "instagram", creatorHandle: null };
const POST: SpotMediaContext = { url: "https://www.instagram.com/p/CodeExemple2/", platform: "instagram", creatorHandle: null };

const videoAnswer = (extra: Record<string, unknown> = {}) => ({ kind: "video", mediaId: MEDIA_ID, contentType: "video/mp4", bytes: 4096, durationSeconds: 12.7, width: 1080, height: 1920, ...extra });
const photo = (n: number) => ({ mediaId: n.toString(16).padStart(32, "0"), contentType: "image/jpeg", bytes: 1000, width: 1080, height: 1440 });

beforeEach(() => {
  api.readVideoLinkStatusBody.mockReset();
  api.requestVideoLinkMedia.mockReset();
  api.videoLinkMediaFile.mockReset();
  api.videoLinkMediaFile.mockImplementation(async (id: string) => ({ url: `https://api.exemple.test/api/video-links/media/${id}`, headers: { ...AUTH } }));
});

describe("le client du relais (lib/server-media.ts)", () => {
  it("les interrupteurs : seule la valeur exacte `true` allume ; illisible ou serveur plus ancien : éteint", () => {
    expect(relaySwitches({ enabled: false, media: true, mediaInstagram: true })).toEqual({ tiktok: true, instagram: true });
    expect(relaySwitches({ media: "true", mediaInstagram: 1 })).toEqual(RELAY_OFF);
    expect(relaySwitches({ enabled: true, frame: true })).toEqual(RELAY_OFF);
    expect(relaySwitches(null)).toEqual(RELAY_OFF);
  });

  it("le statut en erreur (réseau, 404 d'un ancien serveur) : relais éteint, sans exception", async () => {
    api.readVideoLinkStatusBody.mockRejectedValueOnce(new ApiError(404, { error: "not_found", message: "x" }));
    await expect(fetchRelaySwitches()).resolves.toEqual(RELAY_OFF);
    api.readVideoLinkStatusBody.mockResolvedValueOnce({ media: true });
    await expect(fetchRelaySwitches()).resolves.toEqual({ tiktok: true, instagram: false });
  });

  it("le relais n'est demandé que s'il est allumé pour la plateforme ; Instagram : un reel seulement, jamais /p/", () => {
    expect(relayAccepts(TIKTOK, { tiktok: true, instagram: false })).toBe(true);
    expect(relayAccepts(TIKTOK, { tiktok: false, instagram: true })).toBe(false);
    expect(relayAccepts(REEL, { tiktok: false, instagram: true })).toBe(true);
    expect(relayAccepts({ ...REEL, url: "https://www.instagram.com/tv/CodeExemple3/" }, { tiktok: false, instagram: true })).toBe(true);
    expect(relayAccepts(POST, { tiktok: true, instagram: true })).toBe(false);
    expect(relayAccepts(REEL, { tiktok: true, instagram: false })).toBe(false);
  });

  it("permis : une vidéo → l'adresse de NOTRE serveur, avec l'autorisation du membre, origine « server »", async () => {
    api.requestVideoLinkMedia.mockResolvedValueOnce(videoAnswer({ creatorHandle: "compte.exemple" }));
    const result = await fetchServerMedia(TIKTOK);
    expect(api.requestVideoLinkMedia).toHaveBeenCalledWith(TIKTOK.url, undefined);
    expect(result).toEqual({
      ok: true,
      media: {
        context: { ...TIKTOK, creatorHandle: "compte.exemple" },
        origin: "server",
        items: [{ kind: "video", url: OUR_FILE, width: 1080, height: 1920, durationSeconds: 12.7, headers: AUTH }],
      },
    });
  });

  it("permis : des photos, dans l'ordre ; le nom déjà connu l'emporte ; un nom de forme douteuse est ignoré", async () => {
    api.requestVideoLinkMedia.mockResolvedValueOnce({ kind: "photos", photos: [photo(1), photo(2)], creatorHandle: "Pas Un Pseudo!" });
    const result = await fetchServerMedia(TIKTOK);
    expect(result.ok && result.media.items.map((item) => [item.kind, item.url])).toEqual([
      ["photo", `https://api.exemple.test/api/video-links/media/${photo(1).mediaId}`],
      ["photo", `https://api.exemple.test/api/video-links/media/${photo(2).mediaId}`],
    ]);
    expect(result.ok && result.media.context.creatorHandle).toBe(null);
    api.requestVideoLinkMedia.mockResolvedValueOnce(videoAnswer({ creatorHandle: "autre" }));
    const known = await fetchServerMedia({ ...TIKTOK, creatorHandle: "connu" });
    expect(known.ok && known.media.context.creatorHandle).toBe("connu");
  });

  it("relecture finale : un lien court TikTok → la publication prend l'adresse canonique du relais (permis)", async () => {
    const short: SpotMediaContext = { url: "https://vm.tiktok.com/ZMexemple1/", platform: "tiktok", creatorHandle: null };
    api.requestVideoLinkMedia.mockResolvedValueOnce({ kind: "photos", photos: [photo(1)], canonicalUrl: "https://www.tiktok.com/@compte.exemple/photo/7400000000000000002" });
    const result = await fetchServerMedia(short);
    expect(api.requestVideoLinkMedia).toHaveBeenCalledWith(short.url, undefined);
    expect(result.ok && result.media.context.url).toBe("https://www.tiktok.com/@compte.exemple/photo/7400000000000000002");
  });

  it("relecture finale : une adresse canonique d'une autre plateforme, d'un profil ou d'un lien court est ignorée (refusé)", async () => {
    for (const canonicalUrl of ["https://www.instagram.com/reel/CodeExemple1/", "https://www.tiktok.com/@compte.exemple", "https://vm.tiktok.com/ZMautre1/", 42]) {
      api.requestVideoLinkMedia.mockResolvedValueOnce(videoAnswer({ canonicalUrl }));
      const result = await fetchServerMedia(TIKTOK);
      expect(result.ok && result.media.context.url, String(canonicalUrl)).toBe(TIKTOK.url);
    }
    expect(readRelayAnswer(videoAnswer({ canonicalUrl: TIKTOK.url }))).toMatchObject({ ok: true, canonicalUrl: null });
  });

  it("refusé : chaque code d'erreur → un échec, jamais d'exception, jamais de message", async () => {
    const cases: [number, string, string][] = [
      [503, "media_disabled", "no_media"],
      [400, "invalid_link", "no_media"],
      [422, "video_private", "no_media"],
      [422, "video_not_found", "no_media"],
      [502, "video_unavailable", "unreachable"],
      [503, "video_busy", "unreachable"],
      [429, "rate_limited", "unreachable"],
      // Un serveur plus ancien, sans la route.
      [404, "not_found", "no_media"],
      [403, "account_inactive", "no_media"],
    ];
    for (const [status, code, reason] of cases) {
      api.requestVideoLinkMedia.mockRejectedValueOnce(new ApiError(status, { error: code, message: "Texte du serveur" }));
      expect(await fetchServerMedia(TIKTOK), code).toEqual({ ok: false, reason });
    }
    api.requestVideoLinkMedia.mockRejectedValueOnce(new TypeError("Network request failed"));
    expect(await fetchServerMedia(TIKTOK)).toEqual({ ok: false, reason: "unreachable" });
    expect(relayFailure(new Error("x"), true)).toBe("cancelled");
  });

  it("refusé : une réponse hors contrat → no_media ; plus de 20 photos → too_large ; sans session → no_media", async () => {
    for (const body of [null, "texte", {}, videoAnswer({ mediaId: "../autre" }), videoAnswer({ contentType: "text/html" }), videoAnswer({ bytes: 0 }), videoAnswer({ width: -3 }), { kind: "photos", photos: [] }, { kind: "photos", photos: [photo(1), { ...photo(2), contentType: "video/mp4" }] }]) {
      expect(readRelayAnswer(body).ok, JSON.stringify(body)).toBe(false);
    }
    expect(readRelayAnswer({ kind: "photos", photos: Array.from({ length: 21 }, (_, n) => photo(n + 1)) })).toEqual({ ok: false, reason: "too_large" });
    expect(readRelayAnswer({ kind: "photos", photos: Array.from({ length: 20 }, (_, n) => photo(n + 1)) }).ok).toBe(true);
    api.requestVideoLinkMedia.mockResolvedValueOnce(videoAnswer());
    api.videoLinkMediaFile.mockResolvedValueOnce(null);
    expect(await fetchServerMedia(TIKTOK)).toEqual({ ok: false, reason: "no_media" });
  });

  it("annulé avant ou pendant : cancelled, et rien ne part après coup", async () => {
    const controller = new AbortController();
    controller.abort();
    expect(await fetchServerMedia(TIKTOK, { signal: controller.signal })).toEqual({ ok: false, reason: "cancelled" });
    expect(api.requestVideoLinkMedia).not.toHaveBeenCalled();
  });

  it("l'adresse et l'autorisation ne vont jamais dans un journal ni une statistique (source)", () => {
    const code = read("src/lib/server-media.ts");
    expect(code).not.toMatch(/console\.|track\(|reportUnexpectedError|captureException|from "\.\/analytics"/);
    // Les messages du serveur ne sont jamais lus : le code seul.
    expect(code).not.toContain(".message");
    const gate = read("src/components/spot-viewer-gate.tsx");
    expect(gate).not.toMatch(/console\.|\.url\b.*track|headers/);
  });
});

// ---- L'enchaînement ----

const LOCAL_VIDEO: LocalMedia = { context: REEL, items: [{ kind: "video", uri: "file:///cache/m_1/element-1.mp4", width: 1080, height: 1920, durationSeconds: 12.7, bytes: 4096 }], origin: "phone", entryId: "m_1" };
const phoneRemote = (context = REEL): RemoteMedia => ({ context, items: [{ kind: "video", url: "https://exemple.cdninstagram.com/v.mp4", width: 1080, height: 1920, durationSeconds: 12.7 }], origin: "phone" });
const serverRemote = (context: SpotMediaContext): RemoteMedia => ({ context, items: [{ kind: "video", url: OUR_FILE, width: 1080, height: 1920, durationSeconds: 12.7, headers: AUTH }], origin: "server" });

function ports(overrides: Record<string, unknown> = {}) {
  const fake = {
    findKept: vi.fn(async () => null),
    fetchInstagramMedia: vi.fn(async () => ({ ok: true as const, media: phoneRemote() })),
    fetchServerMedia: vi.fn(async (context: SpotMediaContext) => ({ ok: true as const, media: serverRemote(context) })),
    importMedia: vi.fn(async (_user: string, remote: RemoteMedia) => ({ ok: true as const, media: { ...LOCAL_VIDEO, context: remote.context, origin: remote.origin } as LocalMedia })),
    ...overrides,
  };
  return fake as unknown as AcquirePorts & Record<keyof AcquirePorts, ReturnType<typeof vi.fn>>;
}
type AcquireResultLike = { ok: boolean };
const ON = { tiktok: true, instagram: true };
const OFF = { tiktok: false, instagram: false };

describe("l'enchaînement (lib/media-acquire.ts)", () => {
  it("déjà gardée : rendue tout de suite, rien d'autre n'est appelé (ni réseau, ni relais)", async () => {
    const kept = { ...LOCAL_VIDEO, origin: "kept" as const };
    const fake = ports({ findKept: vi.fn(async () => kept) });
    expect(await runAcquire(fake, "u1", REEL, { relay: ON })).toEqual({ ok: true, media: kept });
    expect(fake.fetchInstagramMedia).not.toHaveBeenCalled();
    expect(fake.fetchServerMedia).not.toHaveBeenCalled();
    expect(fake.importMedia).not.toHaveBeenCalled();
  });

  it("Instagram : le téléphone d'abord, puis le téléchargement ; le relais n'est pas appelé", async () => {
    const fake = ports();
    const result = await runAcquire(fake, "u1", REEL, { relay: ON });
    expect(result.ok && result.media.origin).toBe("phone");
    expect(fake.importMedia).toHaveBeenCalledTimes(1);
    expect(fake.fetchServerMedia).not.toHaveBeenCalled();
  });

  it("Instagram : téléphone en échec, relais allumé et reel → notre serveur, puis le téléchargement", async () => {
    const fake = ports({ fetchInstagramMedia: vi.fn(async () => ({ ok: false as const, reason: "no_media" as const })) });
    const result = await runAcquire(fake, "u1", REEL, { relay: Promise.resolve(ON) });
    expect(result.ok && result.media.origin).toBe("server");
    expect(fake.fetchServerMedia).toHaveBeenCalledTimes(1);
  });

  it("Instagram : téléchargement du téléphone en échec → relais aussi (second chemin)", async () => {
    let calls = 0;
    const fake = ports({
      importMedia: vi.fn(async (_u: string, remote: RemoteMedia) => (++calls === 1 ? { ok: false as const, reason: "unreachable" as const } : { ok: true as const, media: { ...LOCAL_VIDEO, origin: remote.origin } as LocalMedia })),
    });
    const result = await runAcquire(fake, "u1", REEL, { relay: ON });
    expect(result.ok && result.media.origin).toBe("server");
  });

  it("refusé : relais Instagram éteint, ou lien /p/ → aucun appel au relais, l'échec du téléphone est rendu", async () => {
    const failing = () => ports({ fetchInstagramMedia: vi.fn(async () => ({ ok: false as const, reason: "no_media" as const })) });
    let fake = failing();
    expect(await runAcquire(fake, "u1", REEL, { relay: { tiktok: true, instagram: false } })).toEqual({ ok: false, reason: "no_media" });
    expect(fake.fetchServerMedia).not.toHaveBeenCalled();
    fake = failing();
    expect(await runAcquire(fake, "u1", POST, { relay: ON })).toEqual({ ok: false, reason: "no_media" });
    expect(fake.fetchServerMedia).not.toHaveBeenCalled();
  });

  it("TikTok : relais éteint → no_media tout de suite, sans aucun appel ; allumé → notre serveur", async () => {
    let fake = ports();
    expect(await runAcquire(fake, "u1", TIKTOK, { relay: OFF })).toEqual({ ok: false, reason: "no_media" });
    expect(fake.fetchServerMedia).not.toHaveBeenCalled();
    expect(fake.fetchInstagramMedia).not.toHaveBeenCalled();
    fake = ports();
    const result = await runAcquire(fake, "u1", TIKTOK, { relay: { tiktok: true, instagram: false } });
    expect(result.ok && result.media.origin).toBe("server");
    expect(fake.fetchInstagramMedia).not.toHaveBeenCalled();
  });

  it("annulation : l'écran quitté coupe tout, cancelled, le téléchargement reçoit le signal coupé", async () => {
    let importSignal: AbortSignal | undefined;
    const fake = ports({
      importMedia: vi.fn((_u: string, _r: RemoteMedia, opts: { signal?: AbortSignal }) => {
        importSignal = opts.signal;
        return new Promise(() => {});
      }),
    });
    const controller = new AbortController();
    const pending = runAcquire(fake, "u1", REEL, { relay: ON, signal: controller.signal });
    await vi.waitFor(() => expect(importSignal).toBeDefined());
    controller.abort();
    expect(await pending).toEqual({ ok: false, reason: "cancelled" });
    expect(importSignal!.aborted).toBe(true);
  });

  it("une seule obtention à la fois par lien : un second écran se joint à celle qui court, même résultat, un seul appel", async () => {
    let release: (() => void) | null = null;
    const fake = ports({
      fetchInstagramMedia: vi.fn(() => new Promise((resolve) => (release = () => resolve({ ok: true, media: phoneRemote() })))),
    });
    const firstRemote = vi.fn();
    const secondRemote = vi.fn();
    const first = runAcquire(fake, "u1", REEL, { relay: ON, onRemote: firstRemote });
    await vi.waitFor(() => expect(fake.fetchInstagramMedia).toHaveBeenCalledTimes(1));
    const second = runAcquire(fake, "u1", REEL, { relay: ON, onRemote: secondRemote });
    await new Promise((resolve) => setTimeout(resolve, 0));
    release!();
    const [a, b] = await Promise.all([first, second]);
    // Le premier écran n'est PAS replié (plus de `cancelled`) : les deux reçoivent la même publication.
    expect(a.ok && b.ok).toBe(true);
    expect(a).toEqual(b);
    expect(fake.fetchInstagramMedia).toHaveBeenCalledTimes(1);
    expect(fake.importMedia).toHaveBeenCalledTimes(1);
    expect(firstRemote).toHaveBeenCalledTimes(1);
    expect(secondRemote).toHaveBeenCalledTimes(1);
  });

  it("refusé : un écran qui part ne coupe pas l'obtention d'un autre écran du même lien ; permis : le dernier qui part la coupe", async () => {
    let importSignal: AbortSignal | undefined;
    let finishImport: ((value: unknown) => void) | null = null;
    const fake = ports({
      importMedia: vi.fn((_u: string, remote: RemoteMedia, opts: { signal?: AbortSignal }) => {
        importSignal = opts.signal;
        return new Promise((resolve) => (finishImport = () => resolve({ ok: true, media: { ...LOCAL_VIDEO, origin: remote.origin } })));
      }),
    });
    const leaving = new AbortController();
    const staying = new AbortController();
    const a = runAcquire(fake, "u5", REEL, { relay: ON, signal: leaving.signal });
    await vi.waitFor(() => expect(importSignal).toBeDefined());
    const b = runAcquire(fake, "u5", REEL, { relay: ON, signal: staying.signal });
    await new Promise((resolve) => setTimeout(resolve, 0));
    leaving.abort();
    expect(await a).toEqual({ ok: false, reason: "cancelled" });
    expect(importSignal!.aborted).toBe(false);
    finishImport!(null);
    expect((await b).ok).toBe(true);

    // Les deux partent : tout est coupé.
    importSignal = undefined;
    const c1 = new AbortController();
    const c2 = new AbortController();
    const c = runAcquire(fake, "u6", REEL, { relay: ON, signal: c1.signal });
    await vi.waitFor(() => expect(importSignal).toBeDefined());
    const d = runAcquire(fake, "u6", REEL, { relay: ON, signal: c2.signal });
    await new Promise((resolve) => setTimeout(resolve, 0));
    c1.abort();
    expect(importSignal!.aborted).toBe(false);
    c2.abort();
    expect(await c).toEqual({ ok: false, reason: "cancelled" });
    expect(await d).toEqual({ ok: false, reason: "cancelled" });
    expect(importSignal!.aborted).toBe(true);
  });
});

describe("le temps : 12 s, la moitié, 20 s, 5 s ; la réponse du relais 22 s ; plafond 35 s", () => {
  afterEach(() => vi.useRealTimers());

  it("règle pure aux bornes", () => {
    expect(MEDIA_READY_TIMEOUT_MS).toBe(12_000);
    expect(MEDIA_HARD_TIMEOUT_MS).toBe(20_000);
    expect(nextTimeCheck(0, null)).toEqual({ checkInMs: 12_000 });
    expect(nextTimeCheck(11_999, 0.1)).toEqual({ checkInMs: 1 });
    // 12 s : pas commencé, ou pas au-delà de la moitié → repli.
    expect(nextTimeCheck(12_000, null)).toEqual({ expire: true });
    expect(nextTimeCheck(12_000, 0.5)).toEqual({ expire: true });
    // Au-delà de la moitié : on le laisse finir, jusqu'à 20 s.
    expect(nextTimeCheck(12_000, 0.51)).toEqual({ checkInMs: 8_000 });
    expect(nextTimeCheck(19_999, 0.99)).toEqual({ checkInMs: 1 });
    expect(nextTimeCheck(20_000, 0.99)).toEqual({ expire: true });
    expect(RELAY_SECOND_PATH_MS).toBe(5_000);
    expect(relaySecondPathAllowed(4_999)).toBe(true);
    expect(relaySecondPathAllowed(5_000)).toBe(false);
  });

  it("refusé : 12 s sans téléchargement au-delà de la moitié → timeout, et le téléchargement est annulé", async () => {
    vi.useFakeTimers();
    let importSignal: AbortSignal | undefined;
    const fake = ports({
      importMedia: vi.fn((_u: string, _r: RemoteMedia, opts: { signal?: AbortSignal; onProgress?: (f: number | null) => void }) => {
        importSignal = opts.signal;
        opts.onProgress?.(0.3);
        return new Promise(() => {});
      }),
    });
    const pending = runAcquire(fake, "u1", REEL, { relay: ON });
    await vi.advanceTimersByTimeAsync(11_900);
    await vi.advanceTimersByTimeAsync(200);
    expect(await pending).toEqual({ ok: false, reason: "timeout" });
    expect(importSignal!.aborted).toBe(true);
  });

  it("permis : au-delà de la moitié à 12 s, le téléchargement finit à 15 s ; refusé : pas fini à 20 s → timeout", async () => {
    vi.useFakeTimers();
    let finish: ((value: unknown) => void) | null = null;
    const slow = (finishAt: "15s" | "never") =>
      ports({
        importMedia: vi.fn((_u: string, remote: RemoteMedia, opts: { onProgress?: (f: number | null) => void }) => {
          opts.onProgress?.(0.6);
          return new Promise((resolve) => {
            finish = resolve;
            if (finishAt === "15s") setTimeout(() => resolve({ ok: true, media: { ...LOCAL_VIDEO, origin: remote.origin } }), 15_000);
          });
        }),
      });
    const done = runAcquire(slow("15s"), "u1", REEL, { relay: ON });
    await vi.advanceTimersByTimeAsync(15_100);
    expect((await done).ok).toBe(true);
    const late = runAcquire(slow("never"), "u2", REEL, { relay: ON });
    await vi.advanceTimersByTimeAsync(20_100);
    expect(await late).toEqual({ ok: false, reason: "timeout" });
    expect(finish).not.toBeNull();
  });

  it("second chemin d'Instagram : le relais qui traîne a le même délai de réponse que TikTok (22 s depuis la demande), puis timeout", async () => {
    vi.useFakeTimers();
    const progress = vi.fn();
    const fake = ports({
      importMedia: vi.fn((_u: string, _r: RemoteMedia, opts: { onProgress?: (f: number | null) => void }) => {
        opts.onProgress?.(0.8);
        return new Promise((resolve) => setTimeout(() => resolve({ ok: false, reason: "unreachable" }), 4_000));
      }),
      fetchServerMedia: vi.fn(() => new Promise(() => {})),
    });
    let settled: unknown = null;
    void runAcquire(fake, "u7", REEL, { relay: ON, onProgress: progress }).then((result) => (settled = result));
    await vi.advanceTimersByTimeAsync(4_100);
    expect(fake.fetchServerMedia).toHaveBeenCalledTimes(1);
    // La ligne d'avancement ne reste pas figée à 80 % pendant la demande au relais.
    expect(progress).toHaveBeenLastCalledWith(null);
    // Permis : à 12 s, la réponse du relais est encore attendue (elle a son propre délai).
    await vi.advanceTimersByTimeAsync(8_000);
    expect(settled).toBeNull();
    // Refusé : 22 s après la demande (partie à 4 s), le repli.
    await vi.advanceTimersByTimeAsync(13_800);
    expect(settled).toBeNull();
    await vi.advanceTimersByTimeAsync(200);
    expect(settled).toEqual({ ok: false, reason: "timeout" });
  });

  it("refusé : un téléchargement du téléphone mort à 80 % ne repousse pas le repli du téléchargement par le relais", async () => {
    vi.useFakeTimers();
    let calls = 0;
    const fake = ports({
      importMedia: vi.fn((_u: string, _r: RemoteMedia, opts: { onProgress?: (f: number | null) => void }) => {
        if (++calls === 1) {
          opts.onProgress?.(0.8);
          return new Promise((resolve) => setTimeout(() => resolve({ ok: false, reason: "unreachable" }), 4_000));
        }
        // Le téléchargement par le relais ne dit jamais sa taille : il n'a pas « dépassé la moitié ».
        return new Promise(() => {});
      }),
      fetchServerMedia: vi.fn((context: SpotMediaContext) => new Promise((resolve) => setTimeout(() => resolve({ ok: true, media: serverRemote(context) }), 2_000))),
    });
    let settled: unknown = null;
    void runAcquire(fake, "u9", REEL, { relay: ON }).then((result) => (settled = result));
    // Téléphone en échec à 4 s, réponse du relais à 6 s : la règle des 12 s part de 6 s → repli à 18 s, pas à 26 s.
    await vi.advanceTimersByTimeAsync(17_900);
    expect(fake.importMedia).toHaveBeenCalledTimes(2);
    expect(settled).toBeNull();
    await vi.advanceTimersByTimeAsync(200);
    expect(settled).toEqual({ ok: false, reason: "timeout" });
  });

  it("permis : le téléchargement par le relais au-delà de la moitié, 12 s après son début, est laissé finir", async () => {
    vi.useFakeTimers();
    let calls = 0;
    const fake = ports({
      importMedia: vi.fn((_u: string, remote: RemoteMedia, opts: { onProgress?: (f: number | null) => void }) => {
        opts.onProgress?.(++calls === 1 ? 0.8 : 0.7);
        if (calls === 1) return new Promise((resolve) => setTimeout(() => resolve({ ok: false, reason: "unreachable" }), 2_000));
        return new Promise((resolve) => setTimeout(() => resolve({ ok: true, media: { ...LOCAL_VIDEO, origin: remote.origin } }), 13_000));
      }),
    });
    let settled: AcquireResultLike | null = null;
    void runAcquire(fake, "u8", REEL, { relay: ON }).then((result) => (settled = result));
    await vi.advanceTimersByTimeAsync(15_100);
    expect(settled).not.toBeNull();
    expect(settled!.ok).toBe(true);
  });

  it("règle pure : la réponse du relais (22 s depuis la demande), les fichiers depuis leur début, le plafond de 35 s", () => {
    expect(RELAY_ANSWER_TIMEOUT_MS).toBe(22_000);
    expect(MEDIA_TOTAL_TIMEOUT_MS).toBe(35_000);
    // La réponse : attendue jusqu'à 22 s après la demande (permis à 21 999 ms, refusé à 22 000 ms), quel que soit l'avancement.
    expect(acquireTimeCheck(21_999, 0, { waiting: "answer", since: 0 }, null)).toEqual({ checkInMs: 1 });
    expect(acquireTimeCheck(22_000, 0, { waiting: "answer", since: 0 }, 0.9)).toEqual({ expire: true });
    expect(acquireTimeCheck(26_000, 0, { waiting: "answer", since: 4_000 }, null)).toEqual({ expire: true });
    // Les fichiers : la règle 12 s / moitié / 20 s depuis le début de leur téléchargement (ici 11 s).
    expect(acquireTimeCheck(22_999, 0, { waiting: "media", since: 11_000 }, null)).toEqual({ checkInMs: 1 });
    expect(acquireTimeCheck(23_000, 0, { waiting: "media", since: 11_000 }, 0.5)).toEqual({ expire: true });
    expect(acquireTimeCheck(23_000, 0, { waiting: "media", since: 11_000 }, 0.51)).toEqual({ checkInMs: 8_000 });
    // Le chemin du téléphone (depuis le début de l'attente) : la règle d'avant, inchangée.
    expect(acquireTimeCheck(12_000, 0, { waiting: "media", since: 0 }, null)).toEqual(nextTimeCheck(12_000, null));
    expect(acquireTimeCheck(15_000, 0, { waiting: "media", since: 0 }, 0.6)).toEqual(nextTimeCheck(15_000, 0.6));
    // Le plafond : jamais plus de 35 s depuis le début de l'attente.
    expect(acquireTimeCheck(32_000, 0, { waiting: "media", since: 20_000 }, 0.9)).toEqual({ checkInMs: 3_000 });
    expect(acquireTimeCheck(35_000, 0, { waiting: "media", since: 20_000 }, 0.9)).toEqual({ expire: true });
    expect(acquireTimeCheck(34_999, 0, { waiting: "answer", since: 14_000 }, null)).toEqual({ checkInMs: 1 });
  });

  /** TikTok : la réponse du relais arrive à `answerAt` ; son téléchargement dit `progress`, puis finit après `downloadMs` (ou jamais). */
  const tiktokRun = (user: string, answerAt: number, progress: number | null, downloadMs: number | null) => {
    const fake = ports({
      fetchServerMedia: vi.fn((context: SpotMediaContext) => new Promise((resolve) => setTimeout(() => resolve({ ok: true, media: serverRemote(context) }), answerAt))),
      importMedia: vi.fn((_u: string, remote: RemoteMedia, opts: { onProgress?: (f: number | null) => void }) => {
        opts.onProgress?.(progress);
        return new Promise((resolve) => {
          if (downloadMs !== null) setTimeout(() => resolve({ ok: true, media: { ...LOCAL_VIDEO, context: remote.context, origin: remote.origin } }), downloadMs);
        });
      }),
    });
    const state: { settled: AcquireResultLike | null } = { settled: null };
    void runAcquire(fake, user, TIKTOK, { relay: ON }).then((result) => (state.settled = result));
    return { fake, state };
  };

  it("permis : TikTok, réponse du relais à 11 s puis téléchargement de 2 s → ouvert (les 12 s partent du téléchargement)", async () => {
    vi.useFakeTimers();
    const { state } = tiktokRun("t1", 11_000, 0.3, 2_000);
    await vi.advanceTimersByTimeAsync(12_500);
    expect(state.settled).toBeNull();
    await vi.advanceTimersByTimeAsync(600);
    expect(state.settled).toMatchObject({ ok: true, media: { origin: "server" } });
  });

  it("refusé : TikTok, réponse du relais à 23 s → timeout à 22 s, la demande est coupée, rien n'est téléchargé", async () => {
    vi.useFakeTimers();
    const { fake, state } = tiktokRun("t2", 23_000, 0.3, 1_000);
    await vi.advanceTimersByTimeAsync(21_900);
    expect(state.settled).toBeNull();
    await vi.advanceTimersByTimeAsync(200);
    expect(state.settled).toEqual({ ok: false, reason: "timeout" });
    const relaySignal = (fake.fetchServerMedia.mock.calls[0]![1] as { signal: AbortSignal }).signal;
    expect(relaySignal.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(fake.importMedia).not.toHaveBeenCalled();
  });

  it("TikTok, téléchargement commencé puis lent : la règle 12 s / moitié / 20 s compte depuis le début du téléchargement", async () => {
    vi.useFakeTimers();
    // Refusé : réponse à 5 s, téléchargement à 30 % → repli à 17 s (pas à 12 s).
    const slow = tiktokRun("t3", 5_000, 0.3, null);
    await vi.advanceTimersByTimeAsync(16_900);
    expect(slow.state.settled).toBeNull();
    await vi.advanceTimersByTimeAsync(200);
    expect(slow.state.settled).toEqual({ ok: false, reason: "timeout" });
    // Permis : au-delà de la moitié à 17 s, il finit à 24 s (19 s après son début).
    const halfway = tiktokRun("t4", 5_000, 0.6, 19_000);
    await vi.advanceTimersByTimeAsync(24_100);
    expect(halfway.state.settled).toMatchObject({ ok: true });
    // Refusé : au-delà de la moitié mais pas fini 20 s après son début → repli à 25 s.
    const stuck = tiktokRun("t5", 5_000, 0.6, null);
    await vi.advanceTimersByTimeAsync(24_900);
    expect(stuck.state.settled).toBeNull();
    await vi.advanceTimersByTimeAsync(200);
    expect(stuck.state.settled).toEqual({ ok: false, reason: "timeout" });
  });

  it("refusé : le plafond — réponse à 20 s, téléchargement au-delà de la moitié qui ne finit pas → timeout à 35 s, pas à 40 s", async () => {
    vi.useFakeTimers();
    const { state } = tiktokRun("t6", 20_000, 0.9, null);
    await vi.advanceTimersByTimeAsync(34_900);
    expect(state.settled).toBeNull();
    await vi.advanceTimersByTimeAsync(200);
    expect(state.settled).toEqual({ ok: false, reason: "timeout" });
  });

  it("le second chemin d'Instagram : tenté sous 5 s, jamais après", async () => {
    vi.useFakeTimers();
    const lateFailure = (ms: number) =>
      ports({ fetchInstagramMedia: vi.fn(() => new Promise((resolve) => setTimeout(() => resolve({ ok: false, reason: "unreachable" }), ms))) });
    const early = lateFailure(4_000);
    const a = runAcquire(early, "u1", REEL, { relay: ON });
    await vi.advanceTimersByTimeAsync(4_100);
    expect((await a).ok).toBe(true);
    expect(early.fetchServerMedia).toHaveBeenCalledTimes(1);
    const tooLate = lateFailure(5_000);
    const b = runAcquire(tooLate, "u3", REEL, { relay: ON });
    await vi.advanceTimersByTimeAsync(5_100);
    expect(await b).toEqual({ ok: false, reason: "unreachable" });
    expect(tooLate.fetchServerMedia).not.toHaveBeenCalled();
  });
});

describe("petites règles de l'écran", () => {
  it("la sorte de média : vidéo, photos, mélange ; l'attente « vidéo » ou « photos »", () => {
    expect(mediaShape([{ kind: "video" }])).toBe("video");
    expect(mediaShape([{ kind: "photo" }, { kind: "photo" }])).toBe("photos");
    expect(mediaShape([{ kind: "photo" }, { kind: "video" }])).toBe("mixed");
    expect(waitingKind(null, TIKTOK.url)).toBe("video");
    expect(waitingKind(null, REEL.url)).toBe("video");
    expect(waitingKind(null, POST.url)).toBe("photos");
    expect(waitingKind({ items: phoneRemote().items }, POST.url)).toBe("video");
    // Intégration : un lien de photos TikTok attend « des photos » (permis) ; une vidéo TikTok, « la vidéo » (refusé).
    expect(waitingKind(null, "https://www.tiktok.com/@exemple/photo/7300000000000000001")).toBe("photos");
    expect(waitingKind(null, "https://www.tiktok.com/@exemple/video/7300000000000000001")).toBe("video");
    // Éléments connus : la sorte de l'élément qui s'ouvre (le premier), que le lecteur continue.
    const photo = { kind: "photo" as const, url: "https://scontent.cdninstagram.com/a.jpg", width: 1080, height: 1350 };
    const clip = { kind: "video" as const, url: "https://scontent.cdninstagram.com/b.mp4", width: 640, height: 800, durationSeconds: 5 };
    expect(waitingKind({ items: [photo, clip] }, POST.url)).toBe("photos");
    expect(waitingKind({ items: [clip, photo] }, POST.url)).toBe("video");
  });
});

describe("l'écran (tests qui lisent le source)", () => {
  const screen = read("src/app/(app)/spot/lecteur.tsx");
  const gate = read("src/components/spot-viewer-gate.tsx");
  const result = read("src/app/(app)/spot/result.tsx");

  it("NATIVE_VIEWER est allumé ; lecteur.tsx ne pose que l'aiguillage, iPhone seulement", () => {
    expect(NATIVE_VIEWER).toBe(true);
    const entry = screen.slice(screen.indexOf("export default function VideoScreen() {"), screen.indexOf("function SharedVideo("));
    expect(entry).toContain('if (NATIVE_VIEWER && Platform.OS === "ios" && platform !== null) {');
    // Ailleurs (site, Android, constante éteinte) : le corps du build 6, seul.
    expect(entry).toContain("  }\n  // Un lien par ouverture de l'écran : un autre lien ouvre un nouvel écran.\n  return <SharedVideo key={url} url={url} platform={platform} />;\n}");
    // Le lecteur de Spotto n'est monté que par l'aiguillage, jamais directement par lecteur.tsx.
    expect(screen).not.toMatch(/NativeSpot|native-spot|media-acquire|instagram-fetch|server-media|media-library/);
  });

  it("le repli garde SharedVideo, le corps du build 6 ; aucune autre porte que le « Lecture » de l'accord", () => {
    expect(screen).toContain("renderBuild6={({ onConsentPlay, consentJustGiven, downloaded }) => <SharedVideo key={url} url={url} platform={platform} onConsentPlay={onConsentPlay} consentJustGiven={consentJustGiven} downloaded={downloaded} />}");
    expect(gate).toContain('if (state.kind === "fallback") return renderBuild6({ ...(consentJustGiven.current ? { consentJustGiven: true } : {}), ...(downloaded.current ? { downloaded: true } : {}) });');
    // onConsentPlay n'est lu qu'après l'accord retenu (grantPlayerConsent), dans les deux gestes d'accord.
    const uses = screen.split("onConsentPlay").length - 1;
    expect(uses).toBe(10);
    expect(screen.match(/await grantPlayerConsent\(platform\);\n {4}if \(alive\.current && onConsentPlay\) return onConsentPlay\(\);\n {4}if \(alive\.current\) void decide\(lookup, true\);/g)).toHaveLength(2);
  });

  it("l'accord avant tout contact du téléphone avec Instagram : lu avant l'obtention ; sans lui, l'écran d'accord", () => {
    const from = gate.indexOf("// L'ouverture : le moment");
    const opening = gate.slice(from, gate.indexOf("// La trace du moment", from));
    const consentAt = opening.indexOf('if (platform === "instagram" && PLAYER_CONSENT_GATE) {');
    expect(consentAt).toBeGreaterThan(-1);
    expect(opening.indexOf("if (!consent.instagram) return setState({ kind: \"consent\" });")).toBeGreaterThan(consentAt);
    expect(opening.indexOf("void acquire();")).toBeGreaterThan(opening.indexOf('if (!consent.instagram)'));
    // Gardée : ouverte AVANT la question de l'accord (aucun contact avec la plateforme).
    expect(opening.indexOf("findKept(userId, context.url)")).toBeLessThan(consentAt);
    expect(gate).toContain("onConsentPlay: () => {\n        consentJustGiven.current = true;\n        openedAt.current = Date.now();\n        void acquire();\n      },");
    // Le téléphone ne contacte Instagram que par l'enchaînement (jamais directement depuis l'écran).
    expect(gate).not.toMatch(/fetchInstagramMedia|instagram-fetch/);
  });

  it("rien n'est monté sur le site ni sur Android : les modules de l'obtention ne contactent rien hors iPhone", () => {
    expect(read("src/lib/instagram-fetch.ts")).toContain('if (Platform.OS !== "ios" || context.platform !== "instagram") return { ok: false, reason: "no_media" };');
    expect(read("src/lib/media-library.ts")).toContain('const enabled = Platform.OS === "ios";');
    expect(result).toContain('useAnotherPieceLookup(result?.searchId ?? null, NATIVE_VIEWER && Platform.OS === "ios")');
  });

  it("le repli : tout échec, sans message ; une fois replié, on y reste ; la statistique sans annulation", () => {
    expect(gate).toContain("onFailure={fallBack}");
    expect(gate).toContain('if (!alive.current || stateRef.current.kind === "fallback") return;');
    expect(gate).toContain('if (reason && FALLBACK_REASONS.includes(reason)) track("viewer_fallback", { link_platform: platform, reason });');
    expect(gate).not.toMatch(/ErrorMessage|showToast|Alert\./);
  });

  it("relecture finale : repli après un téléchargement — la publication n'est plus gardée, et rien ne dit « sans téléchargement »", () => {
    // Permis : NativeSpot avait des fichiers du téléphone (état « ready ») → l'entrée de « Mes vidéos » est retirée.
    expect(gate).toContain('const shown = stateRef.current.kind === "ready" ? stateRef.current.media : null;\n      if (shown) {\n        downloaded.current = true;\n        if (shown.entryId && userId) void remove(userId, shown.entryId).catch(() => {});\n      }');
    // La phrase « …sans téléchargement » (vidéo ou publication) n'est pas affichée dans ce repli ; celle qui dit que notre
    // serveur demande la vidéo reste vraie et reste affichée.
    expect(screen).toContain("{downloaded && !privacyAsksServer ? null : <Text style={styles.privacy}>{privacyAsksServer ? t.player.privacyFrame(name) : post ? t.player.postPrivacy(name) : t.player.privacy(name)}</Text>}");
    // Refusé : sans téléchargement (repli pendant l'obtention, ou le build 6 seul), rien ne change — la phrase reste.
    expect(screen).toContain("return <SharedVideo key={url} url={url} platform={platform} />;");
    const before = gate.slice(gate.indexOf("const acquire = useCallback("), gate.indexOf("// L'ouverture : le moment"));
    expect(before).not.toContain("downloaded.current = true");
  });

  it("une seule ligne sous « Votre pièce » : « Une autre pièce » si gardée, sinon « Entourer à nouveau », jamais les deux", () => {
    expect(result).toContain("const yourPieceAction = anotherTarget\n    ? { label: t.retrouverPieces.library.another(anotherTarget.kind), accessibilityLabel: t.retrouverPieces.library.anotherLabel(anotherTarget.kind), onPress: () => openAnotherPiece(router, anotherTarget) }");
    expect(result.split("<YourPiece ").length - 1).toBe(1);
    expect(result).not.toContain("<AnotherPieceLink");
    // Place gardée tant que « Mes vidéos » n'a pas répondu.
    expect(result).toContain("actionPlace={anotherPiece.pending}");
  });

  it("la trace du moment : seulement une recherche montrée depuis ce lecteur, sur une publication gardée", () => {
    expect(gate).toContain("if (!userId || !entryId || !mediaUrl) return;");
    expect(gate).toContain("if (!video || video.url !== mediaUrl || !shown.id) return;");
    expect(gate).toContain("void recordMoment(userId, entryId, { searchId: shown.id, ...momentToKeep(lastShot.current, video.momentSeconds) });");
  });

  it("la trace du moment : l'élément et l'instant exact de l'image cherchée (onShot), la seconde arrondie seulement à défaut", () => {
    expect(gate).toContain("onShot={onShot}");
    const native = read("src/components/native-spot.tsx");
    // NativeSpot dit l'élément de l'image prise et, pour un élément vidéo (même dans une publication), l'instant exact.
    expect(native).toContain("    onShot?.({ itemIndex: shotIndex, seconds: shot.actualTime });\n    setFrame({ status: \"ready\", draft,");
    expect(native).toContain("const shotIndex = indexRef.current;");
    expect(native).toContain("momentSeconds: multi ? null : momentOfFrame(result.frame.actualTime), actualTime: result.frame.actualTime, retried: result.retried }");
    expect(native).toContain("momentSeconds: null, actualTime: null, retried: false }");
  });

  it("momentToKeep : vidéo seule — l'instant exact s'il est celui de la pastille (permis), sinon la seconde arrondie (refusé)", () => {
    expect(momentToKeep({ itemIndex: 0, seconds: 3.967 }, 3)).toEqual({ itemIndex: 0, seconds: 3.967 });
    expect(momentToKeep({ itemIndex: 0, seconds: 7.2 }, 3)).toEqual({ itemIndex: 0, seconds: 3 });
    expect(momentToKeep(null, 3)).toEqual({ itemIndex: 0, seconds: 3 });
  });

  it("momentToKeep : photo ou élément d'une publication — l'élément pris est gardé (plus toujours 0), avec l'instant d'une vidéo", () => {
    // Permis : la 4e photo ; la vidéo 2e élément d'une publication mêlée, à son instant exact.
    expect(momentToKeep({ itemIndex: 3, seconds: null }, null)).toEqual({ itemIndex: 3, seconds: null });
    expect(momentToKeep({ itemIndex: 1, seconds: 2.533 }, null)).toEqual({ itemIndex: 1, seconds: 2.533 });
    // Refusé : sans image prise dans ce lecteur, rien n'est inventé (élément 0, sans instant).
    expect(momentToKeep(null, null)).toEqual({ itemIndex: 0, seconds: null });
  });

  it("relecture finale : l'image prise n'est cherchée que si elle est encore celle du brouillon en cours", () => {
    // Permis : le brouillon porte toujours l'image de cet écran.
    expect(frameStillCurrent("file:///cache/snap/a.jpg", "file:///cache/snap/a.jpg")).toBe(true);
    // Refusé : un autre lecteur l'a remplacée (puis effacée), ou il n'y a plus de brouillon.
    expect(frameStillCurrent("file:///cache/snap/a.jpg", "file:///cache/snap/b.jpg")).toBe(false);
    expect(frameStillCurrent("file:///cache/snap/a.jpg", null)).toBe(false);
    expect(frameStillCurrent(null, null)).toBe(false);
    const native = read("src/components/native-spot.tsx");
    // Au retour sur l'écran : la zone s'efface ; en entourant à nouveau : une image neuve.
    expect(native).toContain("if (kept.status !== \"ready\" || frameStillCurrent(kept.draft.localImageUri, getDraft()?.localImageUri)) return;\n      invalidateFrame();\n      dispatch({ type: \"clear\" });");
    expect(native).toContain("if (kept.status === \"ready\" && frameStillCurrent(kept.draft.localImageUri, getDraft()?.localImageUri)) return;");
    expect(native).not.toContain('if (current === "ready" || current === "capturing") return;');
  });

  it("« Une autre pièce » rouvre NativeSpot sur l'élément et l'instant notés", () => {
    expect(gate).toContain("startAt: { itemIndex: found.itemIndex, ...(found.seconds !== null ? { seconds: found.seconds } : {}) }");
  });

  it("repli après le « Lecture » de l'accord : la vidéo joue comme au build 6 ; sans ce toucher, rien ne change", () => {
    // Permis : la première décision vaut le toucher (consentOverride true → pas d'ouverture en pause).
    expect(screen).toContain("const freshConsent = useRef(consentJustGiven === true);");
    expect(screen).toContain("    if (consentOverride === undefined && freshConsent.current) consentOverride = true;\n    freshConsent.current = false;");
    // Refusé : le corps du build 6 seul (site, Android, constante éteinte) ne reçoit jamais ce drapeau.
    expect(screen).toContain("return <SharedVideo key={url} url={url} platform={platform} />;");
  });

  it("TikTok, relais éteint : le lecteur officiel tout de suite, sans page d'attente ni statistique de repli", () => {
    const from = gate.indexOf("// L'ouverture : le moment");
    const opening = gate.slice(from, gate.indexOf("// La trace du moment", from));
    const tiktok = opening.slice(opening.indexOf('if (platform === "tiktok") {'));
    // Refusé : relais éteint → repli direct (pas d'acquire(), pas de track).
    expect(tiktok).toContain('if (!relay.tiktok) return setState({ kind: "fallback" });');
    expect(tiktok.indexOf("if (!relay.tiktok)")).toBeLessThan(tiktok.indexOf("return void acquire(relay);"));
    expect(opening).not.toContain("track(");
    // Permis : relais allumé → l'obtention, avec les interrupteurs déjà lus (le statut n'est pas relu).
    expect(gate).toContain("relay: relay ?? fetchRelaySwitches(run.signal),");
  });

  it("relecture finale : TikTok, pendant la lecture du statut du relais, l'ouverture du build 6 (jamais une page vide)", () => {
    const from = gate.indexOf("// L'ouverture : le moment");
    const opening = gate.slice(from, gate.indexOf("// La trace du moment", from));
    const tiktok = opening.slice(opening.indexOf('if (platform === "tiktok") {'));
    // Permis : l'état « relais » est posé AVANT l'aller-retour, et rend le rond et « Ouverture de la vidéo… ».
    expect(tiktok.indexOf('setState({ kind: "checking", relay: true });')).toBeGreaterThan(-1);
    expect(tiktok.indexOf('setState({ kind: "checking", relay: true });')).toBeLessThan(tiktok.indexOf("await Promise.all([fetchRelaySwitches(read.signal)"));
    // Relecture finale du build 8 : un lien complet de photos (/photo/) aussi (refusé : `post={shortLink}` seul).
    expect(gate).toContain('if (state.kind === "checking" && state.relay) return <ViewerOpening post={shortLink || waitingKind(null, context.url) === "photos"} />;');
    expect(gate).not.toContain("<ViewerOpening post={shortLink} />");
    const body = gate.slice(gate.indexOf("function ViewerOpening("), gate.indexOf("function ViewerWaiting("));
    expect(body).toContain("<ActivityIndicator color={color.encre} />");
    // Build 8 : un lien court TikTok dit « Ouverture de la publication… » (neutre), comme le build 6 pour une publication.
    expect(body).toContain("{post ? t.player.postOpening : t.player.opening}");
    // Le même corps que le build 6, dont la phrase d'ouverture est neutre pour le même lien court (retours du build 7).
    expect(screen).toContain("<ActivityIndicator color={color.encre} />\n        <Text style={[styles.body, styles.center]}>{neutralOpening ? t.player.postOpening : t.player.opening}</Text>");
    // Refusé : les lectures locales (quelques millisecondes) restent la page seule, sans rond.
    expect(opening.slice(0, opening.indexOf('if (platform === "tiktok") {'))).not.toContain("relay: true");
  });

  it("la légende de l'attente : avant les éléments, « Publication » pour un /p/ ou des photos, « Vidéo » sinon (comme au build 6)", () => {
    expect(gate).toContain('const post = wait?.kind === "photos" || wait?.kind === "post" || (context.platform === "instagram" && isInstagramPost(context.url));');
    expect(gate).toContain(': layout === "mixed" || (layout === null && post)');
    expect(gate).toContain("t.player.postBy(platformName, handle)");
    expect(gate).toContain("t.player.videoBy(platformName, handle)");
    expect(gate).not.toContain("{context.creatorHandle ? t.player.videoBy(");
  });

  it("intégration, photos : les éléments connus, l'attente prend la ligne, la place et le cadre du lecteur (rien ne saute)", () => {
    // Permis : la ligne du lecteur pour des photos, une photo ; la place de la bande (aucune pour une photo seule).
    expect(gate).toContain("t.player.photos.photosBy(platformName, handle)");
    expect(gate).toContain("t.player.photos.photoBy(platformName, handle)");
    expect(gate).toContain('const reserved = layout && layout !== "video" ? controlsHeight(layout) : null;');
    expect(gate).toContain("openFrame(windowWidth - insets.left - insets.right, available, wait?.aspect ?? null, controlsHeight(layout ?? \"video\"))");
    expect(gate).toContain("const aspect = remote.items.length > 1 ? galleryAspect(remote.items) : first && first.width && first.height ? first.width / first.height : null;");
    // Refusé : la barre de lecture au repos sous des photos connues.
    expect(gate).toContain("{reserved === null ? (");
  });

  it("relecture finale : « Pièces déjà repérées dans cette vidéo » revient sous le lecteur de Spotto (comme au build 6)", () => {
    // Permis : la lecture du serveur, en parallèle, échec → rien ; la liste du build 6, sous le pli de NativeSpot.
    // Une seule lecture par visite (build 8 : partagée avec l'adresse complète d'un lien court TikTok).
    expect(gate).toContain("const readLookup = () => (lookupRead.current ??= lookupVideoLink(url).catch(() => null));");
    expect(gate.split("lookupVideoLink(").length - 1).toBe(1);
    expect(gate).toContain("void readLookup().then((response) => {\n      if (current) setLookup(response);");
    expect(gate).toContain("belowFold={lookup ? <VideoProducts products={lookup.products} videoUrl={lookup.link?.canonicalUrl ?? context.url} showEmpty={Boolean(lookup.memoryAvailable && lookup.link)} /> : null}");
    const native = read("src/components/native-spot.tsx");
    expect(native.indexOf("{belowFold}")).toBeGreaterThan(native.indexOf("<Text style={styles.link}>{t.player.openIn(platformName)}</Text>"));
    // Refusé : jamais dans l'attente (rien ne saute quand le lecteur arrive), jamais une fois la zone entourée.
    const waiting = gate.slice(gate.indexOf("function ViewerWaiting("));
    expect(waiting).not.toContain("VideoProducts");
    const circledBranch = native.slice(native.indexOf("{circled ? (\n          <Animated.View"), native.indexOf(") : (\n          <>\n            {multi ? ("));
    expect(circledBranch.length).toBeGreaterThan(0);
    expect(circledBranch).not.toContain("belowFold");
  });

  it("relecture finale : carrousel en largeur — l'attente prend le cadre fixe du lecteur, le voile centré comme MediaStage", () => {
    // Permis : plusieurs éléments → hauteur fixe open.height, le premier élément centré (comme boxHeight/offsetTop).
    expect(gate).toContain('const fixedBox = layout === "photos" || layout === "mixed";');
    expect(gate).toContain("const stageHeight = fixedBox ? open.height : frameHeight;");
    expect(gate).toContain("const offsetTop = fixedBox ? Math.max(0, (open.height - frameHeight) / 2) : 0;");
    expect(gate).toContain("top: box.top + offsetTop");
    expect(read("src/components/media-stage.tsx")).toContain("const offsetTop = p.boxHeight !== undefined ? Math.max(0, (p.boxHeight - frameHeight) / 2) : 0;");
    // Refusé : une vidéo ou une photo seule garde le cadre au format du média (aucune place vide).
    expect(gate).toContain("const shownAspect = fixedBox ? (wait?.itemAspect ?? null) : (wait?.aspect ?? null);");
    expect(gate).not.toContain("[styles.stage, { height: frameHeight }]");
  });
});

describe("le lien court TikTok (build 8, lot « relais »)", () => {
  afterEach(() => vi.useRealTimers());
  const SHORT = "https://vm.tiktok.com/ZMexemple1/";
  const SHORT_CONTEXT: SpotMediaContext = { url: SHORT, platform: "tiktok", creatorHandle: null };
  const FULL_PHOTO = "https://www.tiktok.com/@compte.exemple/photo/7400000000000000002";
  const FULL = "https://www.tiktok.com/@compte.exemple/video/7400000000000000003";
  const gate = read("src/components/spot-viewer-gate.tsx");
  const from = gate.indexOf("// L'ouverture : le moment");
  const opening = gate.slice(from, gate.indexOf("// La trace du moment", from));
  const tiktok = opening.slice(opening.indexOf('if (platform === "tiktok") {'));

  it("reconnu : vm., vt. et tiktok.com/t/ (permis) ; un lien complet ou Instagram ne l'est pas (refusé)", () => {
    expect(isTiktokShortLink(SHORT)).toBe(true);
    expect(isTiktokShortLink("https://vt.tiktok.com/ZSexemple2/")).toBe(true);
    expect(isTiktokShortLink("https://www.tiktok.com/t/ZTexemple3/")).toBe(true);
    expect(isTiktokShortLink(TIKTOK.url)).toBe(false);
    expect(isTiktokShortLink(FULL_PHOTO)).toBe(false);
    expect(isTiktokShortLink(REEL.url)).toBe(false);
    expect(gate).toContain('const shortLink = platform === "tiktok" && isTiktokShortLink(url);');
  });

  it("l'attente reste neutre tant que le relais n'a pas répondu, puis prend la forme réelle (photos ou vidéo)", () => {
    // Avant la réponse : « Ouverture de la publication… » (ni « vidéo », ni « photos »).
    expect(waitingKind(null, SHORT)).toBe("post");
    expect(waitingKind(null, "https://www.tiktok.com/t/ZTexemple3/")).toBe("post");
    // Refusé : un lien complet garde sa sorte (une vidéo, des photos), comme avant.
    expect(waitingKind(null, TIKTOK.url)).toBe("video");
    expect(waitingKind(null, FULL_PHOTO)).toBe("photos");
    // Dès la réponse : la forme réelle.
    const photoItem = { kind: "photo" as const, url: OUR_FILE, width: 1440, height: 1920, headers: AUTH };
    expect(waitingKind({ items: [photoItem, photoItem] }, SHORT)).toBe("photos");
    expect(waitingKind({ items: serverRemote(SHORT_CONTEXT).items }, SHORT)).toBe("video");
    // L'écran : la sorte d'abord d'après le lien, puis celle de la réponse (et le compte qu'elle nomme).
    expect(gate).toContain("kind: waitingKind(null, context.url), aspect: null, itemAspect: null, layout: null, handle: context.creatorHandle };");
    expect(gate).toContain("update({ kind: waitingKind(remote, context.url), aspect, itemAspect, layout, handle: remote.context.creatorHandle });");
    expect(gate).toContain("const handle = wait?.handle ?? context.creatorHandle;");
    expect(gate).toContain("<MediaPreparing kind={wait.kind} ");
  });

  it("les textes neutres existent déjà, FR et EN : « Ouverture de la publication… », « Publication TikTok »", () => {
    expect(fr.player.postOpening).toBe("Ouverture de la publication…");
    expect(en.player.postOpening).toBe("Opening the post…");
    expect(fr.player.postTitle("TikTok")).toBe("Publication TikTok");
    expect(en.player.postTitle("TikTok")).toBe("TikTok post");
    // La légende « Publication TikTok » tant que la forme n'est pas connue ; ensuite la ligne du lecteur.
    expect(gate).toContain(': layout === "mixed" || (layout === null && post)');
  });

  it("l'adresse complète, par la lecture gratuite déjà lancée : une publication TikTok seulement (permis), sinon null (refusé)", async () => {
    expect(await shortLinkFullUrl(Promise.resolve({ link: { canonicalUrl: FULL } }))).toBe(FULL);
    expect(await shortLinkFullUrl(Promise.resolve({ link: null }))).toBeNull();
    expect(await shortLinkFullUrl(Promise.resolve(null))).toBeNull();
    expect(await shortLinkFullUrl(Promise.resolve({ link: { canonicalUrl: REEL.url } }))).toBeNull();
    expect(await shortLinkFullUrl(Promise.resolve({ link: { canonicalUrl: "https://vm.tiktok.com/ZMautre1/" } }))).toBeNull();
    expect(await shortLinkFullUrl(Promise.reject(new Error("hors ligne")))).toBeNull();
  });

  it("l'adresse complète est attendue au plus 4 s (le délai du statut, lu en même temps) : plus tard, null — le relais prend la suite", async () => {
    vi.useFakeTimers();
    const answer = (ms: number) => new Promise<{ link: { canonicalUrl: string } }>((resolve) => setTimeout(() => resolve({ link: { canonicalUrl: FULL } }), ms));
    const onTime = shortLinkFullUrl(answer(3_900));
    const late = shortLinkFullUrl(answer(4_100));
    await vi.advanceTimersByTimeAsync(4_200);
    expect(await onTime).toBe(FULL);
    expect(await late).toBeNull();
  });

  it("« Mes vidéos » trouvé sous l'adresse complète → la publication s'ouvre sans aucun appel au relais, même relais éteint", () => {
    // Lue en même temps que le statut du relais ; un lien complet n'attend rien de plus (null).
    expect(tiktok).toContain("const [relay, fullUrl] = await Promise.all([fetchRelaySwitches(read.signal), shortLink ? shortLinkFullUrl(readLookup()) : null]);");
    expect(tiktok).toContain("const keptFull = fullUrl ? await findKept(userId, fullUrl) : null;");
    expect(tiktok).toContain('if (keptFull) {\n          shownAt.current = Date.now();\n          return setState({ kind: "ready", media: keptFull, wait: null });\n        }');
    // Permis : ouverte AVANT la décision du relais (éteint → build 6) et avant l'obtention (le seul chemin vers le relais).
    const keptAt = tiktok.indexOf("if (keptFull) {");
    expect(keptAt).toBeGreaterThan(-1);
    expect(keptAt).toBeLessThan(tiktok.indexOf("if (!relay.tiktok)"));
    expect(keptAt).toBeLessThan(tiktok.indexOf("return void acquire(relay);"));
    expect(gate).not.toMatch(/fetchServerMedia|requestVideoLinkMedia/);
    // La clé de « Mes vidéos » est l'identifiant de la publication : gardée sous l'adresse du relais (/photo/), elle est
    // retrouvée sous une autre forme de la même publication (m.tiktok.com/v/…, /video/). Refusé : le lien court n'a pas de clé.
    expect(libraryKey("https://m.tiktok.com/v/7400000000000000002.html")!.key).toBe(libraryKey(FULL_PHOTO)!.key);
    expect(libraryKey(SHORT)).toBeNull();
  });

  it("sous l'adresse complète rendue par le relais aussi : importMedia cherche « Mes vidéos » avant tout téléchargement", async () => {
    const fake = ports({ fetchServerMedia: vi.fn(async () => ({ ok: true as const, media: serverRemote({ ...SHORT_CONTEXT, url: FULL_PHOTO }) })) });
    const result = await runAcquire(fake, "u10", SHORT_CONTEXT, { relay: ON });
    expect(result.ok).toBe(true);
    expect((fake.importMedia.mock.calls[0]![1] as RemoteMedia).context.url).toBe(FULL_PHOTO);
    const library = read("src/lib/media-library.ts");
    const importBody = library.slice(library.indexOf("export async function importMedia("));
    const keptAt = importBody.indexOf("const kept = await findKept(userId, remote.context.url);");
    expect(keptAt).toBeGreaterThan(-1);
    expect(keptAt).toBeLessThan(importBody.indexOf("runImport("));
  });
});

describe("statistiques", () => {
  it("catalogue fermé : les trois événements du lecteur, jamais d'adresse ni de pseudo", () => {
    expect(Object.keys(ANALYTICS_EVENTS.viewer_opened)).toEqual(["link_platform", "media", "from", "ready_ms"]);
    expect(sanitizeProps("viewer_opened", { link_platform: "instagram", media: "video", from: "phone", url: REEL.url, handle: "compte.exemple" })).toEqual({ link_platform: "instagram", media: "video", from: "phone" });
    expect(sanitizeProps("viewer_fallback", { link_platform: "tiktok", reason: "timeout" })).toEqual({ link_platform: "tiktok", reason: "timeout" });
    expect(sanitizeProps("viewer_fallback", { link_platform: "tiktok", reason: "cancelled" })).toEqual({ link_platform: "tiktok" });
    expect(sanitizeProps("viewer_frame", { result: "retried" })).toEqual({ result: "retried" });
    expect(JOURNEY_ENTRIES).toContain("link_kept");
    const doc = read("STATISTIQUES.md");
    for (const name of ["viewer_opened", "viewer_fallback", "viewer_frame", "link_kept"]) expect(doc).toContain(`\`${name}\``);
  });

  it("viewer_opened.ready_ms : le temps d'ouverture, arrondi comme les autres durées (permis) ; jamais un texte (refusé)", () => {
    expect(ANALYTICS_EVENTS.viewer_opened.ready_ms).toEqual({ kind: "duration" });
    expect(sanitizeProps("viewer_opened", { link_platform: "tiktok", media: "photos", from: "server", ready_ms: 4321 })).toEqual({ link_platform: "tiktok", media: "photos", from: "server", ready_ms: 4300 });
    expect(sanitizeProps("viewer_opened", { link_platform: "tiktok", media: "photos", from: "server", ready_ms: "4321" })).toEqual({ link_platform: "tiktok", media: "photos", from: "server" });
    // Mesuré depuis l'ouverture du lien (ou le « Lecture » de l'accord), obtention et téléchargement compris, plus le
    // onReady de NativeSpot (compté depuis qu'il prend la place).
    const gate = read("src/components/spot-viewer-gate.tsx");
    expect(gate).toContain("const openedAt = useRef(Date.now());");
    expect(gate).toContain("const before = shownAt.current !== null ? Math.max(0, shownAt.current - openedAt.current) : 0;");
    expect(gate).toContain("from: readyMedia.origin, ready_ms: before + ms });");
    expect(read("STATISTIQUES.md")).toContain("`ready_ms` (nouveau)");
  });
});

describe("retours du build 7 : « Une autre pièce de cette vidéo › » aussi sur un résultat rouvert depuis l'historique", () => {
  const screen = readFileSync(join(__dirname, "../src/app/(app)/spot/result.tsx"), "utf8");
  const row = screen.slice(screen.indexOf("{yourPiece || anotherTarget || sheetActions.length > 0 ? ("), screen.indexOf("<WordsOutcome"));
  const link = readFileSync(join(__dirname, "../src/components/another-piece-link.tsx"), "utf8");

  it("permis : sans vignette « Votre pièce » (image effacée après la recherche), le lien est posé seul dans la rangée", () => {
    expect(row).toContain("{!yourPiece && anotherTarget ? <AnotherPieceButton target={anotherTarget} onPress={() => openAnotherPiece(router, anotherTarget)} /> : null}");
    expect(row).toContain("<CorrectionsLink trailing={Boolean(yourPiece || anotherTarget)}");
  });

  it("refusé : la rangée qui n'existe que s'il y a la vignette ou « Ce n'est pas la bonne pièce ? » (le lien disparaissait)", () => {
    expect(screen).not.toContain("{yourPiece || sheetActions.length > 0 ? (");
    // Jamais deux lignes : avec la vignette, le lien reste la ligne d'action de « Votre pièce » (lot « branchement »).
    expect(row.match(/AnotherPieceButton/g)?.length).toBe(1);
    expect(row).toContain("{!yourPiece && anotherTarget ?");
  });

  it("le bouton seul : même texte, même nom VoiceOver et même toucher que la ligne d'action ; un trait par ligne sur deux lignes", () => {
    expect(link).toContain("export function AnotherPieceButton(");
    expect(link).toContain("accessibilityLabel={t.retrouverPieces.library.anotherLabel(target.kind)}");
    expect(link).toContain("{t.retrouverPieces.library.another(target.kind)}");
    expect(link).toContain("style={twoLines ? styles.labelWrapped : styles.label}");
    expect(link).toContain("return <AnotherPieceButton target={target} onPress={() => open(target)} style={style} />;");
  });
});

describe("retours du build 7 : l'ouverture du lecteur du build 6 ne dit pas « vidéo » pour un lien court TikTok ni une publication de photos", () => {
  const screen = readFileSync(join(__dirname, "../src/app/(app)/spot/lecteur.tsx"), "utf8");

  it("permis : lien court TikTok et /photo/ → « Ouverture de la publication… », comme l'attente du lecteur de Spotto juste avant", () => {
    expect(screen).toContain('const neutralOpening = post || (platform === "tiktok" && (parseVideoLink(url)?.kind === "tiktok_short" || /\\/photo\\/\\d/.test(url)));');
    expect(screen).toContain("{neutralOpening ? t.player.postOpening : t.player.opening}");
  });

  it("refusé : la phrase d'ouverture qui ne regarde que les /p/ d'Instagram ; le reste de l'écran garde `post` (Instagram /p/ seulement)", () => {
    expect(screen).not.toContain("{post ? t.player.postOpening : t.player.opening}");
    expect(screen).toContain('const post = platform === "instagram" && isInstagramPost(link?.canonicalUrl ?? url);');
    expect(screen).toContain("accessibilityHint={post ? t.player.postHint : t.player.firstPlay.hint}");
  });
});

describe("relecture finale du build 8 : l'ouverture du lecteur de Spotto pour un lien complet de photos TikTok", () => {
  it("permis : /photo/ → l'attente est « photos », donc le rond dit « Ouverture de la publication… » ; refusé : /video/ reste « vidéo »", async () => {
    const { waitingKind } = await import("../src/lib/media-acquire");
    expect(waitingKind(null, "https://www.tiktok.com/@exemple/photo/7400000000000000000")).toBe("photos");
    expect(waitingKind(null, "https://www.tiktok.com/@exemple/video/7400000000000000000")).not.toBe("photos");
  });
});
