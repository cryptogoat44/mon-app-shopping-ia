import { beforeEach, describe, expect, it, vi } from "vitest";

const engine = vi.hoisted(() => ({ current: null as unknown, left: 0 }));
vi.mock("../src/lib/tryon-live-engine", () => ({
  openLiveEngine: async () => engine.current,
  leaveLiveEngine: () => void (engine.left += 1),
}));

import { MirrorCameraDenied, type MirrorCall } from "../src/lib/mirror-link";
import { decartMirror } from "../src/lib/tryon-mirror-decart";

// Le miroir par Decart (lib/tryon-mirror-decart.ts), avec un faux SDK : une session par jeton, jamais rouverte, jamais de son,
// rien de mesuré ni d'écrit. Aucun appel réel.

type Handler = (value?: unknown) => void;

function fakeEngine(change: { connect?: (options: Record<string, unknown>) => Promise<void>; camera?: Error } = {}) {
  const handlers = new Map<string, Handler>();
  const track = { stop: vi.fn() };
  const stream = { toURL: () => "caméra", getTracks: () => [track], release: vi.fn() };
  const client = { on: vi.fn((name: string, handler: Handler) => void handlers.set(name, handler)), set: vi.fn(async () => {}), disconnect: vi.fn() };
  const given: Record<string, unknown>[] = [];
  const options: Record<string, unknown>[] = [];
  const getUserMedia = vi.fn(async (_wanted: unknown) => {
    if (change.camera) throw change.camera;
    return stream;
  });
  const decart = {
    noopLogger: { muet: true },
    models: { realtime: (name: string) => ({ name, width: 1280, height: 720, fps: 30 }) },
    createDecartClient: vi.fn((settings: Record<string, unknown>) => {
      given.push(settings);
      return {
        realtime: {
          connect: vi.fn(async (_stream: unknown, wanted: Record<string, unknown>) => {
            options.push(wanted);
            await change.connect?.(wanted);
            return client;
          }),
        },
      };
    }),
  };
  engine.current = { webrtc: { mediaDevices: { getUserMedia } }, decart };
  return { client, decart, getUserMedia, given, handlers, options, stream, track };
}

const call = (): MirrorCall & { onFeed: ReturnType<typeof vi.fn>; onLoss: ReturnType<typeof vi.fn> } => ({ token: "jeton", first: { image: "image", prompt: "consigne" }, onFeed: vi.fn(), onLoss: vi.fn() });
const opened = async (made: ReturnType<typeof fakeEngine>) => {
  const camera = await decartMirror.openCamera();
  const asked = call();
  const link = await decartMirror.connect(camera, asked, new AbortController().signal);
  return { camera, asked, link, wanted: made.options[0]!, settings: made.given[0]! };
};
const state = (wanted: Record<string, unknown>, now: string) => (wanted.onConnectionChange as (state: string) => void)(now);

beforeEach(() => {
  engine.left = 0;
});

describe("la caméra", () => {
  it("celle de devant, sans le son", async () => {
    const made = fakeEngine();
    const camera = await decartMirror.openCamera();
    expect(made.getUserMedia).toHaveBeenCalledWith({ audio: false, video: { facingMode: "user", width: 1280, height: 720, frameRate: 30 } });
    expect(camera.feed).toBe("caméra");
    camera.stop();
    camera.stop();
    expect(made.track.stop).toHaveBeenCalledTimes(1);
    expect(made.stream.release).toHaveBeenCalledTimes(1);
  });

  it("refusée par le membre, ou prise ailleurs", async () => {
    fakeEngine({ camera: Object.assign(new Error("non"), { name: "SecurityError" }) });
    await expect(decartMirror.openCamera()).rejects.toBeInstanceOf(MirrorCameraDenied);
    fakeEngine({ camera: Object.assign(new Error("prise"), { name: "NotReadableError" }) });
    await expect(decartMirror.openCamera()).rejects.not.toBeInstanceOf(MirrorCameraDenied);
  });
});

describe("la session", () => {
  it("rien de mesuré, rien d'écrit, aucun nouvel essai, et l'image avec sa consigne dès le départ", async () => {
    const made = fakeEngine();
    const { settings, wanted } = await opened(made);
    expect(settings).toMatchObject({ telemetry: false, logger: { muet: true } });
    expect(JSON.stringify(settings)).not.toContain("jeton");
    expect(wanted).toMatchObject({ retries: 0, capacityRetryBudgetMs: 0, preferredVideoCodec: "vp8", initialState: { image: "image", prompt: { text: "consigne", enhance: true } } });
  });

  it("le jeton sert une fois : la deuxième demande est refusée, comme le SDK sait l'entendre", async () => {
    const made = fakeEngine();
    const { settings } = await opened(made);
    const ask = settings.apiKeyProvider as () => Promise<string>;
    await expect(ask()).resolves.toBe("jeton");
    await expect(ask()).rejects.toMatchObject({ code: "TOKEN_EXPIRED" });
  });

  it("montre l'image modifiée, et change de pièce sans autre session", async () => {
    const made = fakeEngine();
    const { asked, link, wanted } = await opened(made);
    (wanted.onRemoteStream as (stream: unknown) => void)({ toURL: () => "modifiée" });
    expect(asked.onFeed).toHaveBeenCalledWith("modifiée");
    await link.show({ image: "autre", prompt: "autre consigne" });
    expect(made.client.set).toHaveBeenCalledWith({ image: "autre", prompt: "autre consigne", enhance: true });
    expect(made.decart.createDecartClient).toHaveBeenCalledTimes(1);
  });

  it("au premier signe de reconnexion, elle est coupée : jamais une deuxième session payée", async () => {
    const made = fakeEngine();
    const { asked, link, wanted } = await opened(made);
    state(wanted, "generating");
    expect(made.client.disconnect).not.toHaveBeenCalled();
    state(wanted, "reconnecting");
    state(wanted, "disconnected");
    expect(made.client.disconnect).toHaveBeenCalledTimes(1);
    expect(asked.onLoss).toHaveBeenCalledTimes(1);
    expect(asked.onLoss).toHaveBeenCalledWith("lost");
    link.close();
    expect(made.client.disconnect).toHaveBeenCalledTimes(1);
  });

  it("terminée par le service, ou la première pièce refusée", async () => {
    const made = fakeEngine();
    const ended = await opened(made);
    made.handlers.get("sessionEnded")!();
    expect(ended.asked.onLoss).toHaveBeenCalledWith("ended");

    const other = fakeEngine();
    const refused = await opened(other);
    other.handlers.get("error")!(new Error("image refusée"));
    expect(refused.asked.onLoss).toHaveBeenCalledWith("lost");
    expect(other.client.disconnect).toHaveBeenCalledTimes(1);
  });

  it("une erreur en route, une fois l'image là, n'éteint pas le miroir", async () => {
    const made = fakeEngine();
    const { asked, wanted } = await opened(made);
    (wanted.onRemoteStream as (stream: unknown) => void)({ toURL: () => "modifiée" });
    made.handlers.get("error")!(new Error("pièce refusée"));
    expect(asked.onLoss).not.toHaveBeenCalled();
    expect(made.client.disconnect).not.toHaveBeenCalled();
  });

  it("coupée par l'écran : plus rien n'est dit ensuite", async () => {
    const made = fakeEngine();
    const { asked, link, wanted } = await opened(made);
    link.close();
    link.close();
    state(wanted, "disconnected");
    expect(made.client.disconnect).toHaveBeenCalledTimes(1);
    expect(asked.onLoss).not.toHaveBeenCalled();
  });

  it("abandonnée pendant la connexion : coupée dès qu'elle s'ouvre", async () => {
    const stop = new AbortController();
    const made = fakeEngine({ connect: async () => stop.abort() });
    const camera = await decartMirror.openCamera();
    await expect(decartMirror.connect(camera, call(), stop.signal)).rejects.toThrow("mirror_closed");
    expect(made.client.disconnect).toHaveBeenCalledTimes(1);
  });

  it("tombée pendant la connexion : pareil", async () => {
    const made = fakeEngine({ connect: async (wanted) => state(wanted, "reconnecting") });
    const camera = await decartMirror.openCamera();
    await expect(decartMirror.connect(camera, call(), new AbortController().signal)).rejects.toThrow("mirror_closed");
    expect(made.client.disconnect).toHaveBeenCalledTimes(1);
  });

  it("déjà abandonnée : elle ne s'ouvre pas", async () => {
    const made = fakeEngine();
    const camera = await decartMirror.openCamera();
    await expect(decartMirror.connect(camera, call(), AbortSignal.abort())).rejects.toThrow("mirror_closed");
    expect(made.decart.createDecartClient).not.toHaveBeenCalled();
  });
});
