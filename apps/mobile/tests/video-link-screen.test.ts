import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { convertFormDataAsync } from "expo/src/winter/fetch/convertFormData";

// Lot « vidéo auto » : l'écran « vidéo partagée » avec l'analyse d'un lien par l'IA (masquée depuis le build 4).
// Build 9 (lot « branchement ») : l'analyse d'un lien est RETIRÉE de l'app, avec son client (notre service vidéo
// téléchargeait la vidéo pour l'IA : règle Apple 5.2.3) ; ses tests sont remplacés par des tests d'absence. Restent :
// l'image d'un moment envoyée depuis la mémoire (photo « data: », module commun aux recherches par image) et le
// catalogue des statistiques que les apps installées envoient encore.
const { ExpoFile } = vi.hoisted(() => {
  process.env.EXPO_PUBLIC_API_URL = "https://api.exemple.test";
  class ExpoFile {
    constructor(public uri: string) {}
  }
  return { ExpoFile };
});
vi.mock("../src/lib/supabase", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { access_token: "jeton-factice" } } }) } } }));
vi.mock("../src/lib/analytics", () => ({ track: vi.fn(), setAnalyticsConsent: vi.fn() }));
vi.mock("expo-file-system", () => ({ File: ExpoFile }));

import * as api from "../src/lib/api";
import { imageFileFromUri as nativeImageFile } from "../src/lib/image-file";
import { imageFileFromUri as webImageFile } from "../src/lib/image-file.web";
import { ANALYTICS_EVENTS, sanitizeProps } from "../src/lib/analytics-events";
import { LINK_AI_FAILURES } from "../src/lib/video-link-failures";
import { jpegBytes, jpegDataUri } from "./fake-jpeg";

const MOBILE = join(__dirname, "..");
const read = (path: string) => readFileSync(join(MOBILE, path), "utf8");
/** Code sans ses commentaires. */
const code = (path: string) =>
  read(path)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

const TIKTOK = "https://www.tiktok.com/@lea.style/video/7312345678901234567";
const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe("build 9 : l'analyse d'un lien par l'IA est retirée de l'app", () => {
  it("refusé : le client (analyse, statut, propositions) n'existe plus dans l'API de l'app", () => {
    for (const name of ["analyzeVideoLink", "fetchVideoLinkAnalysisStatus", "readVideoLinkStatusBody"]) expect(name in api, name).toBe(false);
    expect(code("src/lib/api.ts")).not.toMatch(/video-links\/analyze/);
  });

  it("refusé : ses fichiers et son écran n'existent plus ; l'écran « vidéo partagée » n'a plus d'étape « auto »", () => {
    for (const path of ["src/lib/video-link-analysis.ts", "src/lib/use-video-link-analysis.ts", "src/components/video-link-analysis.tsx", "src/lib/video-link-run.ts"]) expect(existsSync(join(MOBILE, path)), path).toBe(false);
    const screen = code("src/app/(app)/spot/lecteur.tsx");
    expect(screen).not.toMatch(/useVideoLinkAnalysis|LinkAskView|LinkMomentsView|LinkWaitingView|LinkFailureView|analysisEnabled|keepDescriptionInDraft/);
    expect(screen).not.toContain('{ kind: "auto" }');
  });

  it("permis : la capture d'écran reste le chemin (guide « Spottez cette vidéo ») sur l'app, la consigne du site sur le site", () => {
    const screen = code("src/app/(app)/spot/lecteur.tsx");
    expect(screen).toContain('setStage({ kind: Platform.OS === "web" ? "web" : "capture" });');
    expect(screen).toContain("<VideoFallback");
  });
});

describe("l'image du moment part de la mémoire, sans fichier", () => {
  it("site : un vrai Blob du bon type, sans requête (aucune adresse « blob: » à oublier)", async () => {
    const blob = await webImageFile(jpegDataUri(720, 1280));
    expect(blob.type).toBe("image/jpeg");
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(jpegBytes(720, 1280));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("iPhone : jamais de fichier pour une image « data: » ; l'encodeur multipart du fetch d'Expo l'accepte telle quelle", async () => {
    const part = await nativeImageFile(jpegDataUri(720, 1280));
    expect(part).not.toBeInstanceOf(ExpoFile);
    const formData = { entries: () => [["file", part]] } as unknown as FormData;
    const { body } = await convertFormDataAsync(formData, "LIMITE");
    const text = Buffer.from(body).toString("latin1");
    expect(text).toContain('content-disposition: form-data; name="file"; filename="moment.jpg"');
    expect(text).toContain("content-type: image/jpeg");
    expect(Buffer.from(body).includes(Buffer.from(jpegBytes(720, 1280)))).toBe(true);
    // Une photo ordinaire reste lue depuis son fichier, comme avant.
    expect(await nativeImageFile("file:///cache/photo.jpg")).toBeInstanceOf(ExpoFile);
    await expect(nativeImageFile("data:image/jpeg;base64,***")).rejects.toThrow();
  });
});

describe("statistiques : jamais le lien, les mots ni les images", () => {
  it("seuls des choix et des nombres ; tout le reste est retiré", () => {
    for (const event of ["video_link_ai_started", "video_link_ai_result", "video_link_ai_moment_chosen"] as const) {
      for (const rule of Object.values(ANALYTICS_EVENTS[event]) as { kind: string }[]) expect(["enum", "count", "duration"]).toContain(rule.kind);
    }
    expect(sanitizeProps("video_link_ai_result", { platform: "tiktok", outcome: "failed", reason: "private", moments_count: 0, url: TIKTOK, query: "veste" })).toEqual({
      platform: "tiktok",
      outcome: "failed",
      reason: "private",
      moments_count: 0,
    });
    expect(sanitizeProps("video_link_ai_result", { platform: "tiktok", outcome: "found", reason: TIKTOK })).toEqual({ platform: "tiktok", outcome: "found" });
    expect(sanitizeProps("video_link_ai_moment_chosen", { platform: "instagram", rank: 2, moments_count: 3, image: "data:image/jpeg;base64,AAAA" })).toEqual({
      platform: "instagram",
      rank: 2,
      moments_count: 3,
    });
    expect(sanitizeProps("video_link_ai_started", { platform: "youtube" })).toEqual({});
    expect(LINK_AI_FAILURES).toContain("search_limit");
  });
});

