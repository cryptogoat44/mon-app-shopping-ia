import { beforeEach, describe, expect, it, vi } from "vitest";

// Build 9, lot 2 : la façade de la prise d'image (lib/player-capture.ts) et le pont vers le module natif
// (lib/player-snapshot.ts, capturePlayer). Doubles : le module natif, la taille de l'image, la petite copie de
// 96 px des contrôles (de vraies images PNG, comme tests/revue-securite-liens-video.test.ts), l'effacement des
// fichiers, l'état de l'app et la statistique.
const { state, native, getSize, discardLocalFile, copies, track } = vi.hoisted(() => {
  const CACHE = "file:///var/mobile/Containers/Data/Application/ABC/Library/Caches/";
  const state = { withCapture: true, appState: "active" as string, CACHE, next: 0 };
  return {
    state,
    native: {
      snapshot: vi.fn(async (_tag: number) => `${CACHE}lecteur-instantane/lecteur-instantane-ancien.jpg`),
      capture: vi.fn(async (_tag: number, _rect: unknown, _method: string, _replaces: string | null) => {
        state.next += 1;
        return `${CACHE}lecteur-instantane/lecteur-instantane-${state.next}.jpg`;
      }),
    },
    getSize: vi.fn((_uri: string, ok: (width: number, height: number) => void, _fail: (error: Error) => void) => ok(948, 1686)),
    discardLocalFile: vi.fn(),
    copies: [] as string[],
    track: vi.fn(),
  };
});

vi.mock("react-native", () => ({
  Platform: { OS: "ios" },
  Image: { getSize },
  AppState: {
    get currentState() {
      return state.appState;
    },
  },
  findNodeHandle: (view: unknown) => (view ? 42 : null),
}));
vi.mock("expo", () => ({ requireOptionalNativeModule: () => (state.withCapture ? native : { snapshot: native.snapshot }) }));
vi.mock("../src/lib/video-frames", () => ({ discardLocalFile }));
vi.mock("../src/lib/analytics", () => ({ track }));
vi.mock("expo-image-manipulator", () => ({
  SaveFormat: { PNG: "png" },
  ImageManipulator: {
    manipulate: () => ({ resize: () => {}, renderAsync: async () => ({ saveAsync: async () => ({ uri: `${state.CACHE}ImageManipulator/controle.png`, base64: copies.shift() ?? SHARP }) }) }),
  },
}));

import { grayPngBase64 } from "./fake-png";
import type { CanvasChannel } from "../src/lib/player-canvas";

// Une vraie image (damier) ; une noire ; un fond flou (larges ondulations, ni noir ni blanc).
const SHARP = grayPngBase64(96, 171, (x, y) => (((x >> 2) + (y >> 2)) % 2 ? 200 : 60));
const BLACK = grayPngBase64(96, 171, (x, y) => (x + y) % 20);
const BLURRY = grayPngBase64(96, 171, (x, y) => Math.round(120 + 70 * Math.sin(x / 8) * Math.cos(y / 11)));
const uri = (n: number | string) => `${state.CACHE}lecteur-instantane/lecteur-instantane-${n}.jpg`;
const viewRef = { current: {} as never };

async function load() {
  return import("../src/lib/player-capture");
}

beforeEach(() => {
  vi.clearAllMocks();
  copies.length = 0;
  state.withCapture = true;
  state.appState = "active";
  state.next = 0;
});

describe("captureFrame : le redessin d'abord, l'image posée précédente remplacée", () => {
  it("vidéo : capture(numéro de vue, toute la vue, \"redraw\", rien à remplacer) → l'image et sa taille ; statistique sans adresse", async () => {
    const { captureFrame, createPlayerCapturer } = await load();
    const capturer = createPlayerCapturer();
    const first = await captureFrame({ viewRef, platform: "tiktok" }, capturer);
    expect(native.capture).toHaveBeenCalledTimes(1);
    const [tag, rect, method, replaces] = native.capture.mock.calls[0]!;
    expect([tag, rect, method, replaces]).toEqual([42, { x: 0, y: 0, width: 0, height: 0 }, "redraw", null]);
    expect(first).toEqual({ uri: uri(1), width: 948, height: 1686, method: "redraw" });
    expect(track).toHaveBeenCalledTimes(1);
    const [event, props] = track.mock.calls[0]!;
    expect(event).toBe("player_capture");
    expect(props).toMatchObject({ link_platform: "tiktok", method: "redraw", outcome: "ok" });
    expect(JSON.stringify(props)).not.toContain("file://");
    // La pause suivante : l'image posée précédente est donnée au module, qui l'efface dès que la nouvelle est écrite.
    await captureFrame({ viewRef, platform: "tiktok", rect: { x: 0, y: 51.04, width: 316, height: 512 } }, capturer);
    expect(native.capture.mock.calls[1]!.slice(1)).toEqual([{ x: 0, y: 51, width: 316, height: 512 }, "redraw", uri(1)]);
    // Et le JS l'efface aussi (sans effet si le module l'a déjà fait).
    expect(discardLocalFile).toHaveBeenCalledWith(uri(1));
  });

  it("le redessin rend une image noire : effacée, puis le canevas (si la page porte son script) : posé, instantané de la zone, retiré", async () => {
    const { captureFrame, createPlayerCapturer } = await load();
    copies.push(BLACK, SHARP);
    const channel: CanvasChannel = { freeze: vi.fn(async () => ({ ok: true as const })), release: vi.fn(), receive: () => false };
    const result = await captureFrame({ viewRef, platform: "instagram", canvas: channel }, createPlayerCapturer());
    expect(native.capture.mock.calls.map((call) => call[2])).toEqual(["redraw", "snapshot"]);
    expect(discardLocalFile).toHaveBeenCalledWith(uri(1));
    expect(result).toEqual({ uri: uri(2), width: 948, height: 1686, method: "canvas" });
    expect(channel.freeze).toHaveBeenCalledTimes(1);
    expect(channel.release).toHaveBeenCalledTimes(1);
    expect(track.mock.calls.map(([, props]) => `${props.method}:${props.outcome}`)).toEqual(["redraw:blank", "canvas:ok"]);
  });

  it("TikTok : le fond flou (vidéo absente) est refusé ; sans canevas, { error: \"needs_screenshot\" } (le guide de capture)", async () => {
    const { captureFrame, createPlayerCapturer } = await load();
    copies.push(BLURRY);
    expect(await captureFrame({ viewRef, platform: "tiktok" }, createPlayerCapturer())).toEqual({ error: "needs_screenshot" });
    expect(discardLocalFile).toHaveBeenCalledWith(uri(1));
    expect(track.mock.calls.map(([, props]) => `${props.method}:${props.outcome}`)).toEqual(["redraw:blurry"]);
  });

  it("photo : l'instantané d'abord, et une photo n'est jamais refusée pour flou (même chez TikTok)", async () => {
    const { captureFrame, createPlayerCapturer } = await load();
    copies.push(BLURRY);
    const result = await captureFrame({ viewRef, platform: "tiktok", kind: "photo" }, createPlayerCapturer());
    expect(native.capture.mock.calls.map((call) => call[2])).toEqual(["snapshot"]);
    expect(result).toMatchObject({ method: "snapshot" });
  });

  it("aucune prise si l'app n'est pas au premier plan : le module n'est pas appelé ; refus du module (ERR_APP_NOT_ACTIVE) : arrêt, sans essayer la suite", async () => {
    const { captureFrame, createPlayerCapturer } = await load();
    state.appState = "background";
    expect(await captureFrame({ viewRef, platform: "tiktok" }, createPlayerCapturer())).toEqual({ error: "inactive" });
    expect(native.capture).not.toHaveBeenCalled();
    state.appState = "active";
    native.capture.mockRejectedValueOnce(Object.assign(new Error("The app is not in the foreground"), { code: "ERR_APP_NOT_ACTIVE" }));
    const channel: CanvasChannel = { freeze: vi.fn(async () => ({ ok: true as const })), release: vi.fn(), receive: () => false };
    expect(await captureFrame({ viewRef, platform: "tiktok", canvas: channel }, createPlayerCapturer())).toEqual({ error: "inactive" });
    expect(channel.freeze).not.toHaveBeenCalled();
    expect(track).not.toHaveBeenCalled();
  });

  it("lecteur pas encore à l'écran (pas de vue) : le guide, sans appeler le module", async () => {
    const { captureFrame, createPlayerCapturer } = await load();
    expect(await captureFrame({ viewRef: { current: null }, platform: "tiktok" }, createPlayerCapturer())).toEqual({ error: "needs_screenshot" });
    expect(native.capture).not.toHaveBeenCalled();
  });

  it("l'image cherchée : jamais effacée par une prise ni par la lecture ; « Fermer » l'efface", async () => {
    const { captureFrame, createPlayerCapturer, markSearched, clearPosedImage, closeCaptures } = await load();
    const capturer = createPlayerCapturer();
    const searched = await captureFrame({ viewRef, platform: "instagram" }, capturer);
    if (!("uri" in searched)) throw new Error("image attendue");
    markSearched(searched.uri, capturer);
    const next = await captureFrame({ viewRef, platform: "instagram" }, capturer);
    expect(native.capture.mock.calls[1]![3]).toBeNull();
    clearPosedImage(capturer);
    expect(discardLocalFile.mock.calls.map(([one]) => one)).not.toContain(searched.uri);
    expect(discardLocalFile).toHaveBeenCalledWith((next as { uri: string }).uri);
    closeCaptures(capturer);
    expect(discardLocalFile).toHaveBeenCalledWith(searched.uri);
  });
});

describe("app installée avant le build 9 (le JS mis à jour, pas le module) : l'instantané d'avant, ou le guide", () => {
  it("photo : l'instantané de toute la vue (fonction `snapshot`) ; vidéo : le guide (le redessin n'existe pas)", async () => {
    vi.resetModules();
    state.withCapture = false;
    const { captureFrame, createPlayerCapturer } = await load();
    const photo = await captureFrame({ viewRef, platform: "instagram", kind: "photo" }, createPlayerCapturer());
    expect(native.snapshot).toHaveBeenCalledWith(42);
    expect(photo).toEqual({ uri: uri("ancien"), width: 948, height: 1686, method: "snapshot" });
    expect(await captureFrame({ viewRef, platform: "instagram" }, createPlayerCapturer())).toEqual({ error: "needs_screenshot" });
    expect(native.capture).not.toHaveBeenCalled();
    vi.resetModules();
  });
});

describe("le pont (lib/player-snapshot.ts, capturePlayer)", () => {
  it("réponse inattendue du module : erreur, rien n'est gardé ; taille illisible : le fichier est effacé avant l'erreur", async () => {
    const { capturePlayer } = await import("../src/lib/player-snapshot");
    native.capture.mockResolvedValueOnce("https://exemple.test/x.jpg");
    await expect(capturePlayer({ viewTag: 42, rect: null, method: "redraw", replaces: null, platform: "tiktok", kind: "video" })).rejects.toThrow("unexpected answer");
    getSize.mockImplementationOnce((_uri, _ok, fail) => fail(new Error("illisible")));
    await expect(capturePlayer({ viewTag: 42, rect: null, method: "redraw", replaces: null, platform: "tiktok", kind: "video" })).rejects.toThrow("illisible");
    // (La petite copie de 96 px, examinée d'abord, est effacée elle aussi.)
    expect(discardLocalFile.mock.calls.some(([file]) => /lecteur-instantane-\d+\.jpg$/.test(String(file)))).toBe(true);
  });
});
