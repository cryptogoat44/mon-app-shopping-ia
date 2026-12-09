import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as moment from "../src/lib/spot-moment";
import { FRAME_FAILURES, chooseSpotImage, snapshotErrorCode, timeAtTap } from "../src/lib/spot-moment";
import { sanitizeProps } from "../src/lib/analytics-events";

// Retours du build 3 : « Spotter ce moment » dans l'écran du build 6. Build 9 (lot « branchement ») : l'image du moment
// demandée à notre serveur est RETIRÉE (notre service téléchargeait la vidéo : règle Apple 5.2.3) ; reste l'instantané
// contrôlé, sinon le secours. Les tests du contrat de l'image du serveur sont remplacés par l'absence ci-dessous.
const SHOT = { uri: "file:///cache/lecteur-instantane/1.jpg", width: 1600, height: 900 };
const read = (path: string) =>
  readFileSync(join(__dirname, "..", path), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

describe("chooseSpotImage : l'instantané contrôlé, sinon le secours", () => {
  it("permis : instantané net → l'instantané", () => {
    expect(chooseSpotImage({ snapshot: SHOT, snapshotError: null })).toEqual({ source: "snapshot", ...SHOT });
  });

  it("refusé : instantané flou → aucune image (snapshot_blurry, on reste sur le lecteur) ; noir ou autre → snapshot_failed", () => {
    expect(chooseSpotImage({ snapshot: null, snapshotError: "blurry_frame" })).toEqual({ source: "none", reason: "snapshot_blurry" });
    expect(chooseSpotImage({ snapshot: null, snapshotError: "blank_frame" })).toEqual({ source: "none", reason: "snapshot_failed" });
    expect(chooseSpotImage({ snapshot: null, snapshotError: "other" })).toEqual({ source: "none", reason: "snapshot_failed" });
  });
});

describe("build 9 : plus aucune image demandée à notre serveur", () => {
  it("refusé : la décision, la relecture et les raisons de l'image du serveur n'existent plus", () => {
    for (const name of ["shouldAskServer", "frameSeconds", "momentFromServer", "frameFailureReason", "parseVideoLinkFrame", "SERVER_TIME_TOLERANCE_S"]) expect(name in moment, name).toBe(false);
  });

  it("refusé : aucun appel à POST /api/video-links/frame ; « Spotter ce moment » ne lance que l'instantané", () => {
    expect(read("src/lib/api.ts")).not.toMatch(/video-links\/frame|fetchVideoLinkFrame/);
    const screen = read("src/app/(app)/spot/lecteur.tsx");
    expect(screen).not.toMatch(/fetchVideoLinkFrame|serverTask|askServer|player_frame_failed/);
    expect(screen).toContain("const [snapshotResult] = await Promise.allSettled([snapshotTask]);");
    expect(screen).toContain("const choice = chooseSpotImage({ snapshot: shot, snapshotError });");
  });

  it("permis : le catalogue garde player_frame_failed et ses raisons (les apps installées l'envoient encore)", () => {
    expect(FRAME_FAILURES).toContain("timeout");
    expect(sanitizeProps("player_frame_failed", { reason: "timeout", link_platform: "tiktok" })).toEqual({ reason: "timeout", link_platform: "tiktok" });
  });
});

describe("codes d'erreur", () => {
  it("instantané : blank_frame, blurry_frame, sinon other", () => {
    expect(snapshotErrorCode(new Error("blank_frame"))).toBe("blank_frame");
    expect(snapshotErrorCode(new Error("blurry_frame"))).toBe("blurry_frame");
    expect(snapshotErrorCode(new Error("illisible"))).toBe("other");
    expect(snapshotErrorCode("x")).toBe("other");
  });
});

describe("lot 4b : l'instant du doigt (timeAtTap)", () => {
  const base = { lastTime: 7.2, lastTimeAt: 10_000, duration: 30 };

  it("timeAtTap — permis : en lecture, 7,2 s reçu il y a 0,3 s → 7,5", () => {
    expect(timeAtTap({ ...base, now: 10_300, state: "playing" })).toBe(7.5);
  });

  it("timeAtTap — refusé : en pause, en chargement, ou message de plus de 1,5 s → 7,2 (pas de prolongation)", () => {
    expect(timeAtTap({ ...base, now: 10_300, state: "paused" })).toBe(7.2);
    expect(timeAtTap({ ...base, now: 10_300, state: "buffering" })).toBe(7.2);
    expect(timeAtTap({ ...base, now: 11_600, state: "playing" })).toBe(7.2);
    expect(timeAtTap({ ...base, now: 9_000, state: "playing" })).toBe(7.2);
  });

  it("timeAtTap — borné à la durée (7,9 + 0,5 sur 8 s → 8) ; aucun temps → null", () => {
    expect(timeAtTap({ lastTime: 7.9, lastTimeAt: 10_000, now: 10_500, state: "playing", duration: 8 })).toBe(8);
    expect(timeAtTap({ lastTime: null, lastTimeAt: null, now: 10_500, state: "playing", duration: 8 })).toBeNull();
  });
});
