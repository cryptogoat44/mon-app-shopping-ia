import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Build 9, lot « Instagram prévisible » : UN GET de la page d'intégration par le téléphone, avec les garde-fous de
// lib/instagram-fetch.ts. `fetch` est simulé (le bac à sable ne joint pas Instagram) ; les pages sont fabriquées.

const platform = vi.hoisted(() => ({ OS: "ios" }));
vi.mock("react-native", () => ({ Platform: platform }));

import { INSTAGRAM_EMBED_MAX_BYTES, INSTAGRAM_EMBED_TIMEOUT_MS, INSTAGRAM_EMBED_USER_AGENT } from "../src/lib/instagram-fetch";
import { precheckInstagram } from "../src/lib/instagram-precheck";

const REEL = "https://www.instagram.com/reel/CodeExemple1/?igsh=abc";
const EMBED = "https://www.instagram.com/reel/CodeExemple1/embed/";
const contextJson = JSON.stringify({
  context: { type: "media", copyright_blocked: false },
  gql_data: { shortcode_media: { __typename: "GraphVideo", is_video: true, dimensions: { width: 1080, height: 1920 }, video_duration: 9, video_url: null, clips_music_attribution_info: { uses_original_audio: false } } },
});
const PAGE = `<html><script>s.handle({"require":[["PolarisEmbedSimple","init",[],[{"contextJSON":${JSON.stringify(contextJson)}}]]]});</script></html>`;

function respond(body: string, init: { status?: number; url?: string; headers?: Record<string, string> } = {}) {
  const response = new Response(body, { status: init.status ?? 200, headers: init.headers });
  Object.defineProperty(response, "url", { value: init.url ?? EMBED });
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

describe("precheckInstagram", () => {
  it("permis : UN GET de la page d'intégration, sans cookie, Accept text/html, l'agent de Safari sur iPhone ; seulement des oui/non", async () => {
    fetchMock.mockResolvedValue(respond(PAGE));
    expect(await precheckInstagram(REEL)).toEqual({ playable: false, reason: "music_locked" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(EMBED);
    expect(init).toMatchObject({ method: "GET", credentials: "omit", headers: { Accept: "text/html", "User-Agent": INSTAGRAM_EMBED_USER_AGENT } });
  });

  it("refusé : hors de l'app iPhone (site, Android), aucune requête", async () => {
    for (const os of ["web", "android"]) {
      platform.OS = os;
      expect(await precheckInstagram(REEL)).toEqual({ playable: "unknown", reason: "unreachable" });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refusé : un lien qui n'est pas une publication Instagram, ou déjà annulé : aucune requête", async () => {
    expect(await precheckInstagram("https://www.tiktok.com/@exemple/video/7554393000504266014")).toEqual({ playable: "unknown", reason: "unreachable" });
    const aborted = new AbortController();
    aborted.abort();
    expect(await precheckInstagram(REEL, { signal: aborted.signal })).toEqual({ playable: "unknown", reason: "unreachable" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("redirection vers la page de connexion → login_wall (passager) ; vers un autre site → rien n'est lu", async () => {
    fetchMock.mockResolvedValueOnce(respond("<html><title>Login • Instagram</title></html>", { url: "https://www.instagram.com/accounts/login/?next=%2Freel%2F" }));
    expect(await precheckInstagram(REEL)).toEqual({ playable: "unknown", reason: "login_wall" });
    const other = respond(PAGE, { url: "https://autre-site.example/reel/" });
    const text = vi.spyOn(other, "text");
    fetchMock.mockResolvedValueOnce(other);
    expect(await precheckInstagram(REEL)).toEqual({ playable: "unknown", reason: "unreachable" });
    expect(text).not.toHaveBeenCalled();
  });

  it("404 → not_embeddable, sans lire le corps ; 500 → unreachable", async () => {
    const missing = respond("introuvable", { status: 404 });
    const text = vi.spyOn(missing, "text");
    fetchMock.mockResolvedValueOnce(missing);
    expect(await precheckInstagram(REEL)).toEqual({ playable: false, reason: "not_embeddable" });
    expect(text).not.toHaveBeenCalled();
    fetchMock.mockResolvedValueOnce(respond("panne", { status: 500 }));
    expect(await precheckInstagram(REEL)).toEqual({ playable: "unknown", reason: "unreachable" });
  });

  it("page de plus de 2 Mo annoncée → unreachable, rien n'est lu", async () => {
    fetchMock.mockResolvedValueOnce(respond(PAGE, { headers: { "content-length": String(INSTAGRAM_EMBED_MAX_BYTES + 1) } }));
    expect(await precheckInstagram(REEL)).toEqual({ playable: "unknown", reason: "unreachable" });
  });

  it("8 s sans réponse → timeout ; réseau coupé → unreachable ; jamais d'exception", async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementationOnce((_url: string, init: RequestInit) => new Promise((_resolve, reject) => init.signal!.addEventListener("abort", () => reject(new DOMException("annulé", "AbortError")))));
    const pending = precheckInstagram(REEL);
    await vi.advanceTimersByTimeAsync(INSTAGRAM_EMBED_TIMEOUT_MS);
    expect(await pending).toEqual({ playable: "unknown", reason: "timeout" });
    vi.useRealTimers();
    fetchMock.mockRejectedValueOnce(new TypeError("Network request failed"));
    expect(await precheckInstagram(REEL)).toEqual({ playable: "unknown", reason: "unreachable" });
  });

  it("lecture du source : un seul fetch, les garde-fous d'instagram-fetch.ts (un seul hôte, 8 s, 2 Mo), aucun hôte de fichiers, rien d'écrit", () => {
    const source = readFileSync(join(__dirname, "../src/lib/instagram-precheck.ts"), "utf8");
    expect(source.match(/fetch\(/g)).toHaveLength(1);
    expect(source).toContain('credentials: "omit"');
    expect(source).toContain("if (!sameHost(response.url)) return IG_UNREACHABLE;");
    expect(source).toContain("INSTAGRAM_EMBED_TIMEOUT_MS");
    expect(source).toContain("await boundedText(response)");
    expect(source).toContain('if (Platform.OS !== "ios") return IG_UNREACHABLE;');
    expect(source).not.toMatch(/cdninstagram|fbcdn|console\.|track\(|AsyncStorage|importMedia/);
    // instagram-fetch.ts garde son comportement : ses deux aides sont seulement exportées.
    const fetchSource = readFileSync(join(__dirname, "../src/lib/instagram-fetch.ts"), "utf8");
    expect(fetchSource).toContain("export function sameHost(finalUrl: string | undefined | null): boolean {");
    expect(fetchSource).toContain("export async function boundedText(response: Response): Promise<string | null> {");
  });
});
