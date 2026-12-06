import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Voie B, lot 4 : UN GET de la page d'intégration par le téléphone. `fetch` est
// simulé (le bac à sable ne joint pas Instagram) ; les pages sont fabriquées.

const platform = vi.hoisted(() => ({ OS: "ios" }));
vi.mock("react-native", () => ({ Platform: platform }));

import { INSTAGRAM_EMBED_MAX_BYTES, INSTAGRAM_EMBED_TIMEOUT_MS, INSTAGRAM_EMBED_USER_AGENT, fetchInstagramMedia, instagramEmbedUrl } from "../src/lib/instagram-fetch";
import type { SpotMediaContext } from "../src/lib/spot-media";

const VIDEO = "https://scontent.cdninstagram.com/v/reel.mp4?oh=00_A&oe=6750ABCD";
const contextJson = JSON.stringify({
  context: { type: "media", shortcode: "CodeExemple1", copyright_blocked: false },
  gql_data: { shortcode_media: { __typename: "GraphVideo", is_video: true, dimensions: { width: 1080, height: 1920 }, video_duration: 12.7, video_url: VIDEO, owner: { username: "compte.exemple" } } },
});
const PAGE = `<html><script>s.handle({"require":[["PolarisEmbedSimple","init",[],[{"contextJSON":${JSON.stringify(contextJson)}}]]]});</script></html>`;

const CONTEXT: SpotMediaContext = { url: "https://www.instagram.com/reel/CodeExemple1/?igsh=abc", platform: "instagram", creatorHandle: null };

function respond(body: string, init: { status?: number; url?: string; headers?: Record<string, string> } = {}) {
  const response = new Response(body, { status: init.status ?? 200, headers: init.headers });
  Object.defineProperty(response, "url", { value: init.url ?? "https://www.instagram.com/reel/CodeExemple1/embed/" });
  return response;
}

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  platform.OS = "ios";
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("instagramEmbedUrl : l'adresse de la page d'intégration, depuis le lien normalisé", () => {
  it("permis : /reel/ et /tv/ → …/embed/ ; /p/ → …/embed/captioned/ (paramètres de suivi jetés, pseudo devant admis)", () => {
    expect(instagramEmbedUrl("https://www.instagram.com/reel/CodeExemple1/?igsh=abc")).toBe("https://www.instagram.com/reel/CodeExemple1/embed/");
    expect(instagramEmbedUrl("https://instagram.com/reels/CodeExemple1")).toBe("https://www.instagram.com/reel/CodeExemple1/embed/");
    expect(instagramEmbedUrl("https://www.instagram.com/tv/CodeExemple1/")).toBe("https://www.instagram.com/tv/CodeExemple1/embed/");
    expect(instagramEmbedUrl("https://www.instagram.com/p/CodeExemple1/?img_index=3")).toBe("https://www.instagram.com/p/CodeExemple1/embed/captioned/");
    expect(instagramEmbedUrl("https://www.instagram.com/compte.exemple/p/CodeExemple1/")).toBe("https://www.instagram.com/p/CodeExemple1/embed/captioned/");
  });

  it("refusé : profil, TikTok, autre site, texte vide", () => {
    expect(instagramEmbedUrl("https://www.instagram.com/compte.exemple/")).toBeNull();
    expect(instagramEmbedUrl("https://www.tiktok.com/@exemple/video/7554393000504266014")).toBeNull();
    expect(instagramEmbedUrl("https://exemple.example/p/CodeExemple1/")).toBeNull();
    expect(instagramEmbedUrl("")).toBeNull();
  });
});

describe("fetchInstagramMedia", () => {
  it("200 : UN GET, sans cookie, Accept text/html et l'agent de Safari sur iPhone ; les éléments rendus, origine « phone »", async () => {
    fetchMock.mockResolvedValue(respond(PAGE));
    const result = await fetchInstagramMedia(CONTEXT);
    expect(result).toEqual({
      ok: true,
      media: {
        context: { url: CONTEXT.url, platform: "instagram", creatorHandle: "compte.exemple" },
        items: [{ kind: "video", url: VIDEO, width: 1080, height: 1920, durationSeconds: 12.7 }],
        origin: "phone",
      },
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://www.instagram.com/reel/CodeExemple1/embed/");
    expect(init).toMatchObject({ method: "GET", credentials: "omit", headers: { Accept: "text/html", "User-Agent": INSTAGRAM_EMBED_USER_AGENT } });
    expect(INSTAGRAM_EMBED_USER_AGENT).toMatch(/^Mozilla\/5\.0 \(iPhone; CPU iPhone OS [\d_]+ like Mac OS X\).*Mobile\/\w+ Safari\/[\d.]+$/);
  });

  it("le nom du compte déjà connu (lien ou serveur) passe avant celui de la page", async () => {
    fetchMock.mockResolvedValue(respond(PAGE));
    const result = await fetchInstagramMedia({ ...CONTEXT, creatorHandle: "connu" });
    expect(result.ok && result.media.context.creatorHandle).toBe("connu");
  });

  it("refusé : 404, 429, 302 non suivi → no_media", async () => {
    for (const status of [404, 429, 302, 500]) {
      fetchMock.mockResolvedValueOnce(respond("", { status }));
      expect(await fetchInstagramMedia(CONTEXT)).toEqual({ ok: false, reason: "no_media" });
    }
  });

  it("refusé : redirection hors de www.instagram.com (connexion sur un autre hôte, autre site) → no_media, même avec une page lisible", async () => {
    fetchMock.mockResolvedValueOnce(respond(PAGE, { url: "https://ailleurs.example/reel/CodeExemple1/embed/" }));
    expect(await fetchInstagramMedia(CONTEXT)).toEqual({ ok: false, reason: "no_media" });
    fetchMock.mockResolvedValueOnce(respond(PAGE, { url: "http://www.instagram.com/reel/CodeExemple1/embed/" }));
    expect(await fetchInstagramMedia(CONTEXT)).toEqual({ ok: false, reason: "no_media" });
    // Permis : une redirection qui reste sur www.instagram.com.
    fetchMock.mockResolvedValueOnce(respond(PAGE, { url: "https://www.instagram.com/reel/CodeExemple1/embed/?x=1" }));
    expect((await fetchInstagramMedia(CONTEXT)).ok).toBe(true);
  });

  it("refusé : corps trop gros (annoncé, ou reçu) → no_media ; permis : la page sous la borne", async () => {
    fetchMock.mockResolvedValueOnce(respond(PAGE, { headers: { "content-length": String(INSTAGRAM_EMBED_MAX_BYTES + 1) } }));
    expect(await fetchInstagramMedia(CONTEXT)).toEqual({ ok: false, reason: "no_media" });
    fetchMock.mockResolvedValueOnce(respond(PAGE + " ".repeat(INSTAGRAM_EMBED_MAX_BYTES)));
    expect(await fetchInstagramMedia(CONTEXT)).toEqual({ ok: false, reason: "no_media" });
    fetchMock.mockResolvedValueOnce(respond(PAGE));
    expect((await fetchInstagramMedia(CONTEXT)).ok).toBe(true);
  });

  it("page sans bloc → no_media", async () => {
    fetchMock.mockResolvedValue(respond("<html><body>Watch on Instagram</body></html>"));
    expect(await fetchInstagramMedia(CONTEXT)).toEqual({ ok: false, reason: "no_media" });
  });

  it("erreur de réseau → unreachable (aucun détail remonté)", async () => {
    fetchMock.mockRejectedValue(new TypeError("Network request failed"));
    expect(await fetchInstagramMedia(CONTEXT)).toEqual({ ok: false, reason: "unreachable" });
  });

  it("délai de 8 s → timeout (la demande est abandonnée)", async () => {
    vi.useFakeTimers();
    let seen: AbortSignal | undefined;
    fetchMock.mockImplementation((_url: string, init: RequestInit) => {
      seen = init.signal ?? undefined;
      return new Promise((_resolve, reject) => init.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError"))));
    });
    const pending = fetchInstagramMedia(CONTEXT);
    await vi.advanceTimersByTimeAsync(INSTAGRAM_EMBED_TIMEOUT_MS - 1);
    expect(seen?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await pending).toEqual({ ok: false, reason: "timeout" });
    expect(INSTAGRAM_EMBED_TIMEOUT_MS).toBe(8_000);
  });

  it("annulé par l'appelant → cancelled (avant ou pendant la demande)", async () => {
    const before = new AbortController();
    before.abort();
    expect(await fetchInstagramMedia(CONTEXT, { signal: before.signal })).toEqual({ ok: false, reason: "cancelled" });
    expect(fetchMock).not.toHaveBeenCalled();
    const during = new AbortController();
    fetchMock.mockImplementation((_url: string, init: RequestInit) => new Promise((_resolve, reject) => init.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")))));
    const pending = fetchInstagramMedia(CONTEXT, { signal: during.signal });
    during.abort();
    expect(await pending).toEqual({ ok: false, reason: "cancelled" });
  });

  it("sur le site et Android : no_media tout de suite, sans requête ; lien TikTok ou profil : pas de requête non plus", async () => {
    for (const os of ["web", "android"]) {
      platform.OS = os;
      expect(await fetchInstagramMedia(CONTEXT)).toEqual({ ok: false, reason: "no_media" });
    }
    platform.OS = "ios";
    expect(await fetchInstagramMedia({ url: "https://www.tiktok.com/@exemple/video/7554393000504266014", platform: "tiktok", creatorHandle: null })).toEqual({ ok: false, reason: "no_media" });
    expect(await fetchInstagramMedia({ ...CONTEXT, url: "https://www.instagram.com/compte.exemple/" })).toEqual({ ok: false, reason: "no_media" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("rien n'est écrit nulle part (lecture du source)", () => {
  const source = readFileSync(join(__dirname, "../src/lib/instagram-fetch.ts"), "utf8");
  const code = source.replace(/\/\/.*$/gm, "");

  it("ni journal, ni statistique, ni erreur remontée, ni stockage ; aucune vue web", () => {
    for (const forbidden of ["console.", "track(", "captureException", "Sentry", "AsyncStorage", "SecureStore", "WebView", "throw "]) {
      expect(code, forbidden).not.toContain(forbidden);
    }
  });

  it("un seul fetch, sans cookie", () => {
    expect(code.match(/fetch\(/g)).toHaveLength(1);
    expect(code).toContain('credentials: "omit"');
  });
});
