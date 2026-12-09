import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Lot « mesure du parcours » : temps d'attente des analyses par l'IA — celle
// d'une vidéo du téléphone (video_ai_result), du départ à l'issue. Build 9 :
// celle d'un lien TikTok ou Instagram (video_link_ai_result) est retirée. Serveur et IA
// SIMULÉS, horloge simulée : des durées exactes.
const { findVideoMoments, track } = vi.hoisted(() => ({ findVideoMoments: vi.fn(), track: vi.fn() }));
vi.mock("../src/lib/api", async () => ({ ApiError: (await import("../src/lib/api-error")).ApiError, findVideoMoments }));
vi.mock("../src/lib/analytics", () => ({ track }));
vi.mock("../src/lib/spot-flow", () => ({ beginFromPhoto: vi.fn() }));
vi.mock("../src/lib/video-frames", () => ({ discardLocalFile: vi.fn() }));
vi.mock("../src/lib/image-import", () => ({ SPOTTER_IMAGE_MAX_EDGE: 1600 }));

import { ApiError } from "../src/lib/api-error";
import { analyzeVideo } from "../src/lib/video-auto";
import { __setWaitClock } from "../src/lib/wait-clock";
import { fakeVideo } from "./fake-video";

const BOX = { x: 0.2, y: 0.3, width: 0.5, height: 0.4 };
const results = (name: string) => track.mock.calls.filter(([event]) => event === name).map(([, props]) => props as Record<string, unknown>);

let now = 0;

beforeEach(() => {
  vi.clearAllMocks();
  now = 50_000;
  __setWaitClock(() => now);
});

afterEach(() => __setWaitClock(null));

describe("analyse d'un lien : build 9, retirée de l'app (plus aucune attente à mesurer)", () => {
  it("refusé : le module de l'analyse d'un lien n'existe plus ; le catalogue garde video_link_ai_result pour les apps installées", async () => {
    const { existsSync } = await import("node:fs");
    const { join } = await import("node:path");
    expect(existsSync(join(__dirname, "../src/lib/video-link-run.ts"))).toBe(false);
    const { ANALYTICS_EVENTS } = await import("../src/lib/analytics-events");
    expect("video_link_ai_result" in ANALYTICS_EVENTS).toBe(true);
  });
});

describe("analyse d'une vidéo du téléphone : video_ai_result dit l'attente depuis le départ", () => {
  // Images tirées sur l'appareil (1,5 s), puis l'IA : l'attente compte les deux.
  const onStep = (step: string) => {
    if (step === "frames") now += 1_500;
  };

  it("moments trouvés", async () => {
    findVideoMoments.mockImplementation(async () => {
      now += 6_000;
      return [{ frame: 1, box: BOX }];
    });
    await analyzeVideo(fakeVideo(), "veste", onStep);
    expect(results("video_ai_result")).toEqual([{ outcome: "found", moments_count: 1, wait_ms: 7_500 }]);
  });

  it("aucun moment, plafond atteint ou panne : l'issue et son attente, une seule fois", async () => {
    findVideoMoments.mockImplementationOnce(async () => {
      now += 2_000;
      return [];
    });
    await analyzeVideo(fakeVideo(), "veste", onStep);
    findVideoMoments.mockImplementationOnce(async () => {
      now += 300;
      throw new ApiError(429, { error: "search_capacity_user", message: "…" });
    });
    await analyzeVideo(fakeVideo(), "veste", onStep);
    findVideoMoments.mockImplementationOnce(async () => {
      now += 40_000;
      throw new TypeError("Network request failed");
    });
    await analyzeVideo(fakeVideo(), "veste", onStep);
    expect(results("video_ai_result")).toEqual([
      { outcome: "not_found", moments_count: 0, wait_ms: 3_500 },
      { outcome: "limit", moments_count: 0, wait_ms: 1_800 },
      { outcome: "unavailable", moments_count: 0, wait_ms: 41_500 },
    ]);
  });
});
