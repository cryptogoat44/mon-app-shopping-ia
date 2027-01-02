import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { wasTimedOut } from "../src/lib/app-timeout";
import { isMp4, readLiveBeat, readLiveConsent, readLiveEnd, readLivePiece, readLiveStart, readVideoJob, readVideoStart } from "../src/lib/tryon-live-read";

// Vidéo et miroir de l'essayage : les appels au serveur (chemins, méthodes, corps, délais, abandon) et la lecture stricte de
// ses réponses. Le réseau est remplacé par un double d'authorizedFetch : aucun appel ne part.
const { authorizedFetch } = vi.hoisted(() => ({ authorizedFetch: vi.fn() }));
vi.mock("../src/lib/api", () => ({ authorizedFetch }));

const ITEM = "3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e";
const EVENT = "7a1c9e40-1f2b-4c3d-9e8f-0a1b2c3d4e5f";
const GARMENT = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/";
const START = { eventId: EVENT, token: "jeton-invente", expiresAt: "2026-12-30T12:01:00.000Z", maxSeconds: 180, garmentImage: GARMENT, prompt: "Une robe" };
const MP4 = new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32, 0, 0, 0, 0]);

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const last = () => authorizedFetch.mock.calls.at(-1) as [string, RequestInit];
const api = () => import("../src/lib/tryon-live-api");
/** Un appel qui ne répond jamais, abandonné comme le ferait fetch. */
const never = (_path: string, init: RequestInit) => new Promise((_resolve, reject) => init.signal!.addEventListener("abort", () => reject(new Error("fetch failed: cancelled"))));

beforeEach(() => authorizedFetch.mockReset());
afterEach(() => vi.useRealTimers());

describe("lecture stricte", () => {
  it("début d'une vidéo, et où elle en est", () => {
    expect(readVideoStart({ eventId: EVENT })).toBe(EVENT);
    for (const bad of [null, {}, { eventId: "12" }, { eventId: 3 }]) expect(readVideoStart(bad)).toBeNull();
    expect(readVideoJob({ status: "pending" })).toEqual({ status: "pending" });
    expect(readVideoJob({ status: "done", autre: 1 })).toEqual({ status: "done" });
    expect(readVideoJob({ status: "failed", error: "tryon_video_failed", message: "Raté." })).toEqual({ status: "failed", error: "tryon_video_failed", message: "Raté." });
    expect(readVideoJob({ status: "failed" })).toEqual({ status: "failed", error: "tryon_video_failed", message: null });
    expect(readVideoJob({ status: "autre" })).toBeNull();
    expect(readVideoJob("done")).toBeNull();
  });

  it("début d'un direct : tout, ou rien", () => {
    expect(readLiveStart(START)).toEqual(START);
    expect(readLiveStart({ ...START, garmentImage: "https://images.exemple.test/robe.jpg" })).not.toBeNull();
    for (const change of [{ eventId: "x" }, { token: "" }, { expiresAt: "demain" }, { maxSeconds: 0 }, { maxSeconds: "180" }, { garmentImage: "http://images.exemple.test/robe.jpg" }, { garmentImage: null }, { prompt: " " }])
      expect(readLiveStart({ ...START, ...change }), JSON.stringify(change)).toBeNull();
    expect(readLivePiece({ garmentImage: GARMENT, prompt: "Un manteau", eventId: EVENT })).toEqual({ garmentImage: GARMENT, prompt: "Un manteau" });
  });

  it("signe de vie, fin, accord", () => {
    expect(readLiveBeat({ elapsedSeconds: 5, maxSeconds: 180 })).toEqual({ elapsedSeconds: 5, maxSeconds: 180 });
    expect(readLiveBeat({ elapsedSeconds: -1, maxSeconds: 180 })).toBeNull();
    expect(readLiveEnd({ seconds: 42, remainingSeconds: 1258 })).toEqual({ seconds: 42, remainingSeconds: 1258 });
    // Illisible côté serveur : null, le statut est à relire.
    expect(readLiveEnd({ seconds: 42, remainingSeconds: null })).toEqual({ seconds: 42, remainingSeconds: null });
    expect(readLiveEnd({ remainingSeconds: 3 })).toBeNull();
    const both = { consent: { given: true, version: "a" }, video: { given: false, version: "b" }, live: { given: true, version: "2026-12-v2" } };
    expect(readLiveConsent(both, "live")).toEqual({ given: true, version: "2026-12-v2" });
    expect(readLiveConsent(both, "video")).toEqual({ given: false, version: "b" });
    expect(readLiveConsent({ consent: { given: true, version: "a" } }, "live")).toBeNull();
  });

  it("une vidéo mp4, jamais une page d'erreur", () => {
    expect(isMp4(MP4)).toBe(true);
    expect(isMp4(new TextEncoder().encode("<!doctype html><html>"))).toBe(false);
    expect(isMp4(new Uint8Array())).toBe(false);
  });
});

describe("appels au serveur", () => {
  // Adapté le 30 décembre 2026 : un accord pour la vidéo, un pour le miroir (« live » dans le contrat du serveur).
  it("l'accord de chaque mode : POST { version, mode } ; retrait : DELETE ?mode=", async () => {
    const { acceptLiveConsent, withdrawLiveConsent } = await api();
    for (const [mode, sent] of [["video", "video"], ["miroir", "live"]] as const) {
      authorizedFetch.mockResolvedValueOnce(json({ consent: { required: false, version: "2026-12-v2" } }));
      expect(await acceptLiveConsent(mode, "2026-12-v2")).toEqual({ required: false, version: "2026-12-v2" });
      expect(last()[0]).toBe("/api/tryon/consent");
      expect(last()[1]).toMatchObject({ method: "POST", body: JSON.stringify({ version: "2026-12-v2", mode: sent }) });
      authorizedFetch.mockResolvedValueOnce(json({ consent: { required: true, version: "2026-12-v2" } }));
      expect(await withdrawLiveConsent(mode)).toEqual({ required: true, version: "2026-12-v2" });
      expect(last()[0]).toBe(`/api/tryon/consent?mode=${sent}`);
      expect(last()[1]).toMatchObject({ method: "DELETE" });
      expect(last()[1].body).toBeUndefined();
    }
  });

  it("vidéo : la pièce et l'attestation partent avant le clip ; l'identifiant est relu", async () => {
    const { startVideo } = await api();
    authorizedFetch.mockResolvedValueOnce(json({ eventId: EVENT }, 202));
    expect(await startVideo({ itemId: ITEM, clip: new Blob([MP4]), attestSelf: true })).toBe(EVENT);
    const [path, init] = last();
    expect(path).toBe("/api/tryon/video");
    expect(init.method).toBe("POST");
    const form = init.body as FormData;
    expect([...form.keys()]).toEqual(["itemId", "attestSelf", "video"]);
    expect([form.get("itemId"), form.get("attestSelf")]).toEqual([ITEM, "true"]);
    expect((form.get("video") as File).name).toBe("clip.mov");
    // Une pièce sans identifiant du serveur : rien ne part.
    await expect(startVideo({ itemId: "x", clip: new Blob([]), attestSelf: true })).rejects.toThrow("tryon_response_unreadable");
    expect(authorizedFetch).toHaveBeenCalledTimes(1);
  });

  it("suivi, puis la vidéo en entier ; un identifiant inventé ne part jamais dans une adresse", async () => {
    const { downloadVideo, fetchVideoJob } = await api();
    authorizedFetch.mockResolvedValueOnce(json({ status: "pending" }));
    expect(await fetchVideoJob(EVENT)).toEqual({ status: "pending" });
    expect(last()[0]).toBe(`/api/tryon/video/${EVENT}`);
    authorizedFetch.mockResolvedValueOnce(new Response(MP4, { headers: { "Content-Type": "video/mp4" } }));
    expect(await downloadVideo(EVENT)).toEqual(MP4);
    expect(last()[0]).toBe(`/api/tryon/video/${EVENT}/content`);
    authorizedFetch.mockResolvedValueOnce(new Response("<html>"));
    await expect(downloadVideo(EVENT)).rejects.toThrow("tryon_response_unreadable");
    await expect(fetchVideoJob("../status")).rejects.toThrow("tryon_response_unreadable");
    expect(authorizedFetch).toHaveBeenCalledTimes(3);
  });

  it("miroir : demander, signe de vie, autre pièce, fin", async () => {
    const { beatLive, changeLivePiece, endLive, startLive } = await api();
    authorizedFetch.mockResolvedValueOnce(json(START));
    expect(await startLive(ITEM)).toEqual(START);
    expect(last()).toMatchObject(["/api/tryon/live", { method: "POST", body: JSON.stringify({ itemId: ITEM, attestSelf: true }) }]);
    authorizedFetch.mockResolvedValueOnce(json({ elapsedSeconds: 0, maxSeconds: 180 }));
    expect(await beatLive(EVENT)).toEqual({ elapsedSeconds: 0, maxSeconds: 180 });
    expect(last()[0]).toBe(`/api/tryon/live/${EVENT}/beat`);
    authorizedFetch.mockResolvedValueOnce(json({ garmentImage: GARMENT, prompt: "Un manteau" }));
    expect(await changeLivePiece(EVENT, ITEM)).toEqual({ garmentImage: GARMENT, prompt: "Un manteau" });
    expect(last()).toMatchObject([`/api/tryon/live/${EVENT}/piece`, { body: JSON.stringify({ itemId: ITEM }) }]);
    authorizedFetch.mockResolvedValueOnce(json({ seconds: 42, remainingSeconds: 1258 }));
    expect(await endLive(EVENT)).toEqual({ seconds: 42, remainingSeconds: 1258 });
    expect(last()[0]).toBe(`/api/tryon/live/${EVENT}/end`);
  });

  it("un refus du serveur remonte tel quel ; une réponse sans forme est une erreur", async () => {
    const { ApiError } = await import("../src/lib/api-error");
    const { startLive } = await api();
    const refusal = new ApiError(403, { error: "tryon_not_included", message: "Non." });
    authorizedFetch.mockRejectedValueOnce(refusal);
    await expect(startLive(ITEM)).rejects.toBe(refusal);
    authorizedFetch.mockResolvedValueOnce(json({ ...START, token: undefined }));
    await expect(startLive(ITEM)).rejects.toThrow("tryon_response_unreadable");
    authorizedFetch.mockResolvedValueOnce(new Response("pas du JSON"));
    await expect(startLive(ITEM)).rejects.toThrow("tryon_response_unreadable");
  });
});

describe("délais et abandon", () => {
  it("sans réponse : abandonné, et compté comme un délai de l'app (jamais comme un geste du membre)", async () => {
    vi.useFakeTimers();
    const { LiveTimeoutError, beatLive } = await api();
    authorizedFetch.mockImplementationOnce(never);
    const answer = beatLive(EVENT).catch((error: unknown) => error);
    // Un signe de vie n'attend jamais jusqu'au suivant (5 s).
    await vi.advanceTimersByTimeAsync(4_999);
    expect(await answer).toBeInstanceOf(LiveTimeoutError);
    expect(wasTimedOut(last()[1].signal!)).toBe(true);
  });

  it("abandonné par l'écran : LiveCancelledError ; déjà abandonné : rien ne part", async () => {
    const { LiveCancelledError, startLive } = await api();
    authorizedFetch.mockImplementationOnce(never);
    const controller = new AbortController();
    const answer = startLive(ITEM, controller.signal).catch((error: unknown) => error);
    controller.abort();
    expect(await answer).toBeInstanceOf(LiveCancelledError);
    await expect(startLive(ITEM, controller.signal)).rejects.toBeInstanceOf(LiveCancelledError);
    expect(authorizedFetch).toHaveBeenCalledTimes(1);
  });
});
