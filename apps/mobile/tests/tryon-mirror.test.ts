import { describe, expect, it, vi } from "vitest";

vi.mock("../src/lib/api", () => ({ authorizedFetch: vi.fn() }));
vi.mock("../src/lib/analytics", () => ({ trackEvent: vi.fn() }));

import { ApiError } from "../src/lib/api-error";
import { MirrorCameraDenied, type MirrorCall, type MirrorGarment } from "../src/lib/mirror-link";
import { createMirror, PICTURES_MAX, withPicture, type MirrorDeps, type MirrorNews, type MirrorPicture } from "../src/lib/tryon-mirror";

// Le moteur du miroir (lib/tryon-mirror.ts), sans écran, sans caméra et sans réseau : l'ordre de l'allumage, le temps compté,
// et chaque façon de sortir. Ce qui coûte de l'argent est vérifié à chaque fois : un seul direct à la fois, la caméra et le
// direct coupés, la fin dite au serveur une fois, l'identifiant oublié ensuite.

const ROBE = "11111111-1111-4111-8111-111111111111";
const MANTEAU = "22222222-2222-4222-8222-222222222222";
const HAUT = "33333333-3333-4333-8333-333333333333";
const PIECE = (itemId: string): MirrorGarment => ({ image: `image de ${itemId}`, prompt: `consigne de ${itemId}` });
const refused = (code: string, status: number) => new ApiError(status, { error: code, message: "Refusé." }, null);

/** Une heure qu'on avance à la main. */
function fakeClock() {
  let now = 1_000_000;
  let next = 0;
  const timers = new Map<number, { at: number; run: () => void }>();
  const settle = async () => {
    for (let i = 0; i < 40; i += 1) await Promise.resolve();
  };
  return {
    clock: {
      now: () => now,
      after(run: () => void, ms: number) {
        const id = (next += 1);
        timers.set(id, { at: now + ms, run });
        return () => void timers.delete(id);
      },
    },
    waiting: () => timers.size,
    settle,
    /** Les promesses d'abord, puis chaque minuteur à son heure. */
    async pass(ms: number) {
      const until = now + ms;
      await settle();
      for (;;) {
        const due = [...timers].filter(([, timer]) => timer.at <= until).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
        if (!due) break;
        timers.delete(due[0]);
        now = Math.max(now, due[1].at);
        due[1].run();
        await settle();
      }
      now = until;
      await settle();
    },
  };
}

/** `noPicture` : la caméra se dit allumée, mais n'en montre aucune image. */
function stage(change: { maxSeconds?: number; noShoot?: boolean; stored?: string; noPicture?: boolean } = {}) {
  const time = fakeClock();
  const log: string[] = [];
  const news: MirrorNews[] = [];
  const max = change.maxSeconds ?? 180;
  let stored: string | null = change.stored ?? null;
  let events = 0;
  let startedAt = 0;
  const calls: MirrorCall[] = [];
  const signals: AbortSignal[] = [];
  const link = { show: vi.fn(async (_garment: MirrorGarment) => {}), close: vi.fn(() => void log.push("direct coupé")) };
  const camera = { feed: "camera", stop: vi.fn(() => void log.push("caméra coupée")) };
  const provider = {
    openCamera: vi.fn(async () => (log.push("caméra"), camera)),
    connect: vi.fn(async (_camera: unknown, call: MirrorCall, signal: AbortSignal) => {
      log.push("connexion");
      calls.push(call);
      signals.push(signal);
      return link;
    }),
    leave: vi.fn(),
  };
  const api = {
    start: vi.fn(async (itemId: string) => {
      log.push("demande");
      events += 1;
      const piece = PIECE(itemId);
      return { eventId: `direct-${events}`, token: "jeton", expiresAt: "2026-12-30T10:01:00Z", maxSeconds: max, garmentImage: piece.image, prompt: piece.prompt };
    }),
    beat: vi.fn(async (_eventId: string) => {
      log.push("signe de vie");
      if (startedAt === 0) startedAt = time.clock.now();
      return { elapsedSeconds: Math.ceil((time.clock.now() - startedAt) / 1000), maxSeconds: max };
    }),
    end: vi.fn(async (eventId: string) => {
      log.push(`fin ${eventId}`);
      return { seconds: startedAt ? Math.min(max, Math.ceil((time.clock.now() - startedAt) / 1000)) : 0, remainingSeconds: 900 };
    }),
    change: vi.fn(async (_eventId: string, itemId: string) => {
      const piece = PIECE(itemId);
      return { garmentImage: piece.image, prompt: piece.prompt };
    }),
  };
  const shoot = vi.fn(async (feed: string) => ({ base64: `photo de ${feed}`, width: 720, height: 1280 }));
  const memo = {
    read: vi.fn(async () => stored),
    write: vi.fn(async (eventId: string) => void (stored = eventId)),
    clear: vi.fn(async (eventId: string) => void (stored = stored === eventId ? null : stored)),
  };
  const mirror = createMirror({ provider, api, shoot: change.noShoot ? null : shoot, memo, clock: time.clock, tell: (item) => void news.push(item) } satisfies MirrorDeps);
  // La vue de la caméra dit sa première image dès qu'elle est posée.
  if (!change.noPicture) mirror.subscribe(() => mirror.state().local && mirror.cameraShown());
  return {
    ...time,
    mirror,
    provider,
    api,
    link,
    camera,
    shoot,
    memo,
    log,
    news,
    calls,
    signals,
    stored: () => stored,
    /** De l'appui à la première image modifiée. */
    async live(itemId = ROBE) {
      void mirror.turnOn(itemId);
      await time.pass(5_000);
      calls.at(-1)!.onFeed("modifiée");
      mirror.pictureShown();
      await time.settle();
    },
  };
}

/** Plus rien n'est ouvert, et le serveur l'a su une fois. */
function expectClosed(scene: ReturnType<typeof stage>, eventId = "direct-1") {
  expect(scene.camera.stop).toHaveBeenCalled();
  expect(scene.api.end.mock.calls.filter(([id]) => id === eventId)).toHaveLength(1);
  expect(scene.stored()).toBeNull();
  expect(scene.mirror.state()).toMatchObject({ local: null, remote: null, shown: false, left: null, changing: null });
}

describe("allumer", () => {
  it("la caméra, 5 secondes sur sa propre image, puis seulement le direct : rien n'est demandé avant zéro", async () => {
    const scene = stage();
    void scene.mirror.turnOn(ROBE);
    expect(scene.mirror.state().phase).toBe("opening");
    await scene.pass(0);
    expect(scene.mirror.state()).toMatchObject({ phase: "countdown", count: 5, local: "camera", itemId: ROBE });
    const seen = [];
    for (let i = 0; i < 4; i += 1) {
      await scene.pass(1_000);
      seen.push(scene.mirror.state().count);
    }
    expect(seen).toEqual([4, 3, 2, 1]);
    expect(scene.log).toEqual(["caméra"]);
    await scene.pass(1_000);
    expect(scene.log).toEqual(["caméra", "demande", "connexion"]);
    expect(scene.calls[0]).toMatchObject({ token: "jeton", first: PIECE(ROBE) });
    expect(scene.mirror.state()).toMatchObject({ phase: "connecting", local: "camera", remote: null });
  });

  it("le temps commence avec la première image modifiée", async () => {
    const scene = stage();
    void scene.mirror.turnOn(ROBE);
    await scene.pass(5_000);
    await scene.pass(1_500);
    expect(scene.api.beat).not.toHaveBeenCalled();
    scene.calls[0]!.onFeed("modifiée");
    expect(scene.mirror.state()).toMatchObject({ phase: "connecting", remote: "modifiée", shown: false });
    scene.mirror.pictureShown();
    await scene.settle();
    expect(scene.api.beat).toHaveBeenCalledTimes(1);
    expect(scene.mirror.state()).toMatchObject({ phase: "live", shown: true, left: 180 });
  });

  it("… ou 3 secondes après la connexion ; sans image du tout, il s'éteint", async () => {
    const scene = stage();
    void scene.mirror.turnOn(ROBE);
    await scene.pass(5_000);
    await scene.pass(2_900);
    expect(scene.api.beat).not.toHaveBeenCalled();
    await scene.pass(100);
    expect(scene.api.beat).toHaveBeenCalledTimes(1);
    expect(scene.mirror.state()).toMatchObject({ phase: "live", shown: false });
    await scene.pass(9_000);
    expect(scene.mirror.state()).toMatchObject({ phase: "off", trouble: { kind: "link" } });
    expectClosed(scene);
  });

  it("une caméra sans image (une autre app la tient) : aucun direct n'est demandé, rien n'est compté", async () => {
    const scene = stage({ noPicture: true });
    void scene.mirror.turnOn(ROBE);
    await scene.pass(6_900);
    expect(scene.mirror.state()).toMatchObject({ phase: "connecting", local: "camera" });
    await scene.pass(100);
    expect(scene.mirror.state()).toMatchObject({ phase: "off", local: null, trouble: { kind: "camera" } });
    expect(scene.camera.stop).toHaveBeenCalled();
    await scene.pass(60_000);
    expect(scene.api.start).not.toHaveBeenCalled();
    expect(scene.waiting()).toBe(0);
  });

  it("… son image arrive un peu après zéro : le direct part à ce moment, une fois", async () => {
    const scene = stage({ noPicture: true });
    void scene.mirror.turnOn(ROBE);
    await scene.pass(5_800);
    expect(scene.api.start).not.toHaveBeenCalled();
    scene.mirror.cameraShown();
    scene.mirror.cameraShown();
    await scene.pass(2_000);
    expect(scene.api.start.mock.calls).toEqual([[ROBE]]);
    expect(scene.provider.connect).toHaveBeenCalledTimes(1);
  });

  it("ce que le serveur accorde se sait pendant l'allumage", async () => {
    const scene = stage({ maxSeconds: 120 });
    void scene.mirror.turnOn(ROBE);
    await scene.pass(4_000);
    expect(scene.mirror.state().maxSeconds).toBeNull();
    await scene.pass(1_000);
    expect(scene.mirror.state()).toMatchObject({ phase: "connecting", maxSeconds: 120 });
    await scene.mirror.turnOff();
    expect(scene.mirror.state().maxSeconds).toBeNull();
  });

  it("un second appui ne rallume rien", async () => {
    const scene = stage();
    void scene.mirror.turnOn(ROBE);
    void scene.mirror.turnOn(MANTEAU);
    await scene.pass(5_000);
    void scene.mirror.turnOn(MANTEAU);
    await scene.pass(1_000);
    expect(scene.provider.openCamera).toHaveBeenCalledTimes(1);
    expect(scene.api.start.mock.calls).toEqual([[ROBE]]);
  });

  it("une fin restée en suspens part avant la nouvelle demande", async () => {
    const scene = stage({ stored: "direct-d-hier" });
    await scene.live();
    expect(scene.log.indexOf("fin direct-d-hier")).toBeGreaterThan(-1);
    expect(scene.log.indexOf("fin direct-d-hier")).toBeLessThan(scene.log.indexOf("demande"));
    expect(scene.stored()).toBe("direct-1");
  });
});

describe("ce qui empêche d'allumer", () => {
  it("accès à la caméra refusé : rien n'est demandé au serveur", async () => {
    const scene = stage();
    scene.provider.openCamera.mockRejectedValueOnce(new MirrorCameraDenied());
    void scene.mirror.turnOn(ROBE);
    await scene.pass(10_000);
    expect(scene.mirror.state()).toMatchObject({ phase: "off", trouble: { kind: "denied" }, end: null });
    expect(scene.api.start).not.toHaveBeenCalled();
  });

  it("caméra en panne : dit autrement, et l'on peut recommencer", async () => {
    const scene = stage();
    scene.provider.openCamera.mockRejectedValueOnce(new Error("moteur"));
    void scene.mirror.turnOn(ROBE);
    await scene.pass(0);
    expect(scene.mirror.state().trouble).toEqual({ kind: "camera" });
    await scene.live();
    expect(scene.mirror.state()).toMatchObject({ phase: "live", trouble: null });
  });

  it("le serveur refuse : son refus est gardé, la caméra s'éteint, aucune fin à dire", async () => {
    const scene = stage();
    scene.api.start.mockRejectedValueOnce(refused("tryon_quota_exhausted", 429));
    void scene.mirror.turnOn(ROBE);
    await scene.pass(6_000);
    expect(scene.mirror.state()).toMatchObject({ phase: "off", trouble: { kind: "server", failure: { code: "tryon_quota_exhausted" } } });
    expect(scene.camera.stop).toHaveBeenCalled();
    expect(scene.api.end).not.toHaveBeenCalled();
    expect(scene.provider.connect).not.toHaveBeenCalled();
  });

  it("la connexion échoue : une seule tentative, et la fin est dite", async () => {
    const scene = stage();
    scene.provider.connect.mockRejectedValueOnce(new Error("refusé"));
    void scene.mirror.turnOn(ROBE);
    await scene.pass(40_000);
    expect(scene.provider.connect).toHaveBeenCalledTimes(1);
    expect(scene.api.start).toHaveBeenCalledTimes(1);
    expect(scene.api.beat).not.toHaveBeenCalled();
    expect(scene.mirror.state()).toMatchObject({ phase: "off", trouble: { kind: "link" }, end: null });
    expectClosed(scene);
  });

  it("la connexion traîne : abandonnée au bout de 25 secondes, coupée si elle s'ouvre quand même", async () => {
    const scene = stage();
    let open = (_link: typeof scene.link) => {};
    scene.provider.connect.mockImplementationOnce((_camera, _call, signal) => {
      scene.signals.push(signal);
      return new Promise((resolve) => (open = resolve));
    });
    void scene.mirror.turnOn(ROBE);
    await scene.pass(29_900);
    expect(scene.mirror.state().phase).toBe("connecting");
    await scene.pass(200);
    expect(scene.mirror.state()).toMatchObject({ phase: "off", trouble: { kind: "link" } });
    expect(scene.signals[0]!.aborted).toBe(true);
    open(scene.link);
    await scene.settle();
    expect(scene.link.close).toHaveBeenCalledTimes(1);
    expectClosed(scene);
  });
});

describe("chaque façon de sortir", () => {
  it("la croix pendant le minuteur : rien n'a été demandé", async () => {
    const scene = stage();
    void scene.mirror.turnOn(ROBE);
    await scene.pass(3_000);
    await scene.mirror.turnOff();
    await scene.pass(20_000);
    expect(scene.mirror.state()).toMatchObject({ phase: "off", trouble: null, end: null });
    expect(scene.camera.stop).toHaveBeenCalledTimes(1);
    expect(scene.api.start).not.toHaveBeenCalled();
    expect(scene.api.end).not.toHaveBeenCalled();
    expect(scene.waiting()).toBe(0);
  });

  it("la croix pendant que la caméra s'allume : elle s'éteint dès qu'elle est là", async () => {
    const scene = stage();
    let open = (_camera: typeof scene.camera) => {};
    scene.provider.openCamera.mockImplementationOnce(() => new Promise((resolve) => (open = resolve)));
    void scene.mirror.turnOn(ROBE);
    await scene.settle();
    await scene.mirror.turnOff();
    expect(scene.mirror.state().phase).toBe("off");
    open(scene.camera);
    await scene.pass(20_000);
    expect(scene.camera.stop).toHaveBeenCalledTimes(1);
    expect(scene.mirror.state().phase).toBe("off");
    expect(scene.api.start).not.toHaveBeenCalled();
  });

  it("la croix pendant la demande : le direct accordé est rendu, jamais ouvert, et l'allumage suivant l'attend", async () => {
    const scene = stage();
    let grant = () => {};
    const start = scene.api.start.getMockImplementation()!;
    scene.api.start.mockImplementationOnce((itemId) => new Promise((resolve) => (grant = () => void start(itemId).then(resolve))));
    void scene.mirror.turnOn(ROBE);
    await scene.pass(5_500);
    await scene.mirror.turnOff();
    expect(scene.mirror.state().phase).toBe("off");
    void scene.mirror.turnOn(MANTEAU);
    await scene.pass(5_000);
    expect(scene.api.start).toHaveBeenCalledTimes(1);
    grant();
    await scene.pass(100);
    expect(scene.api.end.mock.calls[0]).toEqual(["direct-1"]);
    expect(scene.api.start.mock.calls).toEqual([[ROBE], [MANTEAU]]);
    expect(scene.provider.connect).toHaveBeenCalledTimes(1);
    expect(scene.log.indexOf("fin direct-1")).toBeLessThan(scene.log.lastIndexOf("demande"));
  });

  it("accordé mais jamais allumé, et compté par le serveur : ses secondes se disent ; à zéro, rien à dire ; un nouvel allumage les oublie", async () => {
    // La connexion échoue.
    const failed = stage();
    failed.provider.connect.mockRejectedValueOnce(new Error("refusé"));
    failed.api.end.mockResolvedValueOnce({ seconds: 180, remainingSeconds: 1_100 });
    void failed.mirror.turnOn(ROBE);
    await failed.pass(6_000);
    expect(failed.mirror.state()).toMatchObject({ phase: "off", trouble: { kind: "link" }, end: null, counted: 180 });
    expect(failed.news).toContainEqual({ kind: "counted", remaining: 1_100 });
    void failed.mirror.turnOn(ROBE);
    expect(failed.mirror.state().counted).toBeNull();
    await failed.mirror.turnOff();

    // La croix pendant la demande : le direct accordé arrive après elle.
    const crossed = stage();
    let grant = () => {};
    const start = crossed.api.start.getMockImplementation()!;
    crossed.api.start.mockImplementationOnce((itemId) => new Promise((resolve) => (grant = () => void start(itemId).then(resolve))));
    crossed.api.end.mockResolvedValueOnce({ seconds: 180, remainingSeconds: 1_100 });
    void crossed.mirror.turnOn(ROBE);
    await crossed.pass(5_500);
    await crossed.mirror.turnOff();
    grant();
    await crossed.settle();
    expect(crossed.mirror.state()).toMatchObject({ phase: "off", trouble: null, counted: 180 });

    // La première fois, le serveur ne compte rien.
    const free = stage();
    free.provider.connect.mockRejectedValueOnce(new Error("refusé"));
    void free.mirror.turnOn(ROBE);
    await free.pass(6_000);
    expect(free.mirror.state()).toMatchObject({ trouble: { kind: "link" }, counted: null });
  });

  it("la croix pendant le direct : une photo de la pièce portée, tout est coupé, les secondes sont celles du serveur", async () => {
    const scene = stage();
    await scene.live();
    await scene.pass(42_300);
    await scene.mirror.turnOff();
    await scene.settle();
    expect(scene.link.close).toHaveBeenCalledTimes(1);
    expect(scene.mirror.state()).toMatchObject({ phase: "done", end: { why: "member", seconds: 43 }, trouble: null });
    expect(scene.mirror.state().pictures).toMatchObject([{ itemId: ROBE, auto: true, base64: "photo de modifiée" }]);
    expect(scene.news).toContainEqual({ kind: "counted", remaining: 900 });
    expectClosed(scene);
    const beats = scene.api.beat.mock.calls.length;
    await scene.pass(60_000);
    expect(scene.api.beat).toHaveBeenCalledTimes(beats);
    expect(scene.waiting()).toBe(0);
  });

  it("une photo qui ne vient pas n'empêche pas d'éteindre", async () => {
    const scene = stage();
    await scene.live();
    scene.shoot.mockImplementationOnce(() => new Promise(() => {}));
    void scene.mirror.turnOff();
    await scene.pass(400);
    expect(scene.mirror.state()).toMatchObject({ phase: "off", end: { why: "member" } });
    expectClosed(scene);
  });

  it("l'app quittée, l'iPhone verrouillé, un appel, l'écran fermé, la déconnexion : coupé dans l'instant, sans photo", async () => {
    const scene = stage();
    await scene.live();
    scene.mirror.cut("away");
    expect(scene.link.close).toHaveBeenCalledTimes(1);
    expect(scene.camera.stop).toHaveBeenCalledTimes(1);
    expect(scene.shoot).not.toHaveBeenCalled();
    await scene.settle();
    expect(scene.mirror.state()).toMatchObject({ phase: "off", end: { why: "away", seconds: 0 } });
    expectClosed(scene);
  });

  it("l'app quittée pendant la connexion : le direct est coupé dès qu'il s'ouvre", async () => {
    const scene = stage();
    let open = (_link: typeof scene.link) => {};
    scene.provider.connect.mockImplementationOnce(() => new Promise((resolve) => (open = resolve)));
    void scene.mirror.turnOn(ROBE);
    await scene.pass(5_200);
    scene.mirror.cut("away");
    await scene.settle();
    expectClosed(scene);
    open(scene.link);
    await scene.settle();
    expect(scene.link.close).toHaveBeenCalledTimes(1);
    expect(scene.mirror.state().phase).toBe("off");
  });

  it("le temps écoulé : prévenu à 60 s puis à 10 s, une dernière photo, et il s'éteint seul", async () => {
    const scene = stage({ maxSeconds: 75 });
    await scene.live();
    await scene.pass(14_900);
    expect(scene.news).toEqual([]);
    await scene.pass(200);
    expect(scene.news).toEqual([{ kind: "left", seconds: 60 }]);
    await scene.pass(50_000);
    expect(scene.news).toEqual([
      { kind: "left", seconds: 60 },
      { kind: "left", seconds: 10 },
    ]);
    await scene.pass(10_000);
    expect(scene.mirror.state()).toMatchObject({ phase: "done", end: { why: "time", seconds: 75, maxSeconds: 75 } });
    expect(scene.mirror.state().pictures).toHaveLength(1);
    expectClosed(scene);
  });

  it("moins d'une minute dès le départ : on ne dit pas « 60 secondes »", async () => {
    const scene = stage({ maxSeconds: 45 });
    await scene.live();
    await scene.pass(36_000);
    expect(scene.news).toEqual([{ kind: "left", seconds: 10 }]);
  });

  it("la connexion tombe : coupé, jamais rouvert", async () => {
    const scene = stage();
    await scene.live();
    await scene.pass(20_000);
    scene.calls[0]!.onLoss("lost");
    await scene.pass(60_000);
    expect(scene.mirror.state()).toMatchObject({ phase: "off", end: { why: "lost" }, trouble: null });
    expect(scene.provider.connect).toHaveBeenCalledTimes(1);
    expect(scene.api.start).toHaveBeenCalledTimes(1);
    expectClosed(scene);
  });

  it("le service coupe à la fin du temps, un peu avant nous : c'est le temps, pas une panne", async () => {
    const scene = stage({ maxSeconds: 30 });
    await scene.live();
    await scene.pass(27_000);
    scene.calls[0]!.onLoss("ended");
    expect(scene.mirror.state().end?.why).toBe("time");
  });

  it("le serveur ne répond plus : un accroc passe, trois de suite éteignent", async () => {
    const scene = stage();
    await scene.live();
    scene.api.beat.mockRejectedValueOnce(new TypeError("Network request failed"));
    await scene.pass(10_000);
    expect(scene.mirror.state().phase).toBe("live");
    scene.api.beat.mockRejectedValue(new TypeError("Network request failed"));
    await scene.pass(15_000);
    expect(scene.mirror.state()).toMatchObject({ phase: "off", end: { why: "lost" } });
    expectClosed(scene);
  });

  it("le serveur dit le direct terminé : éteint tout de suite", async () => {
    const scene = stage();
    await scene.live();
    scene.api.beat.mockRejectedValueOnce(refused("tryon_live_ended", 409));
    await scene.pass(5_000);
    expect(scene.mirror.state()).toMatchObject({ phase: "off", end: { why: "lost" } });
    expectClosed(scene);
  });
});

describe("la fin est toujours dite", () => {
  it("redemandée tant que le réseau manque ; elle reste retenue si rien ne passe", async () => {
    const scene = stage();
    await scene.live();
    scene.api.end.mockRejectedValue(new TypeError("Network request failed"));
    await scene.pass(8_000);
    scene.mirror.cut("lost");
    await scene.pass(20_000);
    expect(scene.api.end).toHaveBeenCalledTimes(4);
    expect(scene.stored()).toBe("direct-1");
    expect(scene.mirror.state().end).toMatchObject({ why: "lost", seconds: null });
    // Au retour dans l'app, ou à la prochaine ouverture.
    scene.api.end.mockResolvedValue({ seconds: 8, remainingSeconds: 892 });
    await scene.mirror.recover();
    expect(scene.stored()).toBeNull();
    expect(scene.news).toContainEqual({ kind: "counted", remaining: 892 });
  });

  it("après un arrêt brutal de l'app : le même direct, aucune durée inventée", async () => {
    const scene = stage({ stored: "direct-d-hier" });
    await scene.mirror.recover();
    expect(scene.api.end.mock.calls).toEqual([["direct-d-hier"]]);
    expect(scene.stored()).toBeNull();
  });

  it("introuvable pour le serveur : oubliée ; session de l'app finie : gardée pour le retour du membre", async () => {
    const scene = stage({ stored: "direct-d-hier" });
    scene.api.end.mockRejectedValueOnce(refused("unauthorized", 401));
    await scene.mirror.recover();
    expect(scene.stored()).toBe("direct-d-hier");
    scene.api.end.mockRejectedValueOnce(refused("tryon_not_found", 404));
    await scene.mirror.recover();
    expect(scene.stored()).toBeNull();
  });

  it("rien n'est redit d'un direct en cours", async () => {
    const scene = stage();
    await scene.live();
    await scene.mirror.recover();
    expect(scene.api.end).not.toHaveBeenCalled();
  });

  it("le jeton ne va ni dans l'état, ni dans ce qui est retenu", async () => {
    const scene = stage();
    await scene.live();
    expect(JSON.stringify([scene.mirror.state(), scene.memo.write.mock.calls, scene.news])).not.toContain("jeton");
  });
});

describe("le temps qui reste", () => {
  it("descend seconde par seconde entre deux signes de vie, un toutes les 5 secondes", async () => {
    const scene = stage();
    await scene.live();
    const seen = [];
    for (let i = 0; i < 12; i += 1) {
      await scene.pass(1_000);
      seen.push(scene.mirror.state().left);
    }
    expect(seen).toEqual([179, 178, 177, 176, 175, 174, 173, 172, 171, 170, 169, 168]);
    expect(scene.api.beat).toHaveBeenCalledTimes(3);
  });

  it("suit le serveur dès qu'il s'en écarte vraiment", async () => {
    const scene = stage();
    await scene.live();
    scene.api.beat.mockResolvedValueOnce({ elapsedSeconds: 60, maxSeconds: 180 });
    await scene.pass(5_000);
    expect(scene.mirror.state().left).toBe(120);
    await scene.pass(1_000);
    expect(scene.mirror.state().left).toBe(119);
  });
});

describe("changer de pièce", () => {
  it("la nouvelle image et sa consigne ensemble, sans nouveau direct ; la pièce quittée est prise en photo", async () => {
    const scene = stage();
    await scene.live();
    void scene.mirror.wear(MANTEAU);
    await scene.settle();
    expect(scene.mirror.state()).toMatchObject({ itemId: ROBE, changing: MANTEAU });
    await scene.pass(500);
    expect(scene.mirror.state()).toMatchObject({ itemId: MANTEAU, changing: null });
    expect(scene.link.show.mock.calls).toEqual([[PIECE(MANTEAU)]]);
    expect(scene.provider.connect).toHaveBeenCalledTimes(1);
    expect(scene.api.start).toHaveBeenCalledTimes(1);
    expect(scene.mirror.state().pictures).toMatchObject([{ itemId: ROBE, auto: true }]);
  });

  it("une à la fois", async () => {
    const scene = stage();
    await scene.live();
    void scene.mirror.wear(MANTEAU);
    void scene.mirror.wear(HAUT);
    await scene.pass(1_000);
    expect(scene.api.change.mock.calls).toEqual([["direct-1", MANTEAU]]);
  });

  it("refusée par le serveur ou par le service : celle d'avant reste, et le direct continue", async () => {
    const scene = stage();
    await scene.live();
    scene.api.change.mockRejectedValueOnce(refused("tryon_item_not_wearable", 422));
    await scene.mirror.wear(MANTEAU);
    expect(scene.link.show).not.toHaveBeenCalled();
    expect(scene.mirror.state()).toMatchObject({ phase: "live", itemId: ROBE, changing: null });
    expect(scene.news).toMatchObject([{ kind: "refused", itemId: MANTEAU, failure: { code: "tryon_item_not_wearable" } }]);
    scene.link.show.mockRejectedValueOnce(new Error("refusé"));
    await scene.mirror.wear(HAUT);
    expect(scene.mirror.state()).toMatchObject({ phase: "live", itemId: ROBE, changing: null });
    expect(scene.news[1]).toMatchObject({ kind: "refused", itemId: HAUT });
  });

  it("déjà essayée pendant ce direct : posée sans attendre le serveur, qui l'apprend quand même", async () => {
    const scene = stage();
    await scene.live();
    void scene.mirror.wear(MANTEAU);
    await scene.pass(500);
    scene.api.change.mockImplementationOnce(() => new Promise(() => {}));
    void scene.mirror.wear(ROBE);
    await scene.pass(500);
    expect(scene.mirror.state().itemId).toBe(ROBE);
    expect(scene.link.show).toHaveBeenLastCalledWith(PIECE(ROBE));
    expect(scene.api.change).toHaveBeenLastCalledWith("direct-1", ROBE);
  });

  it("le direct terminé entre-temps : éteint, pas un refus", async () => {
    const scene = stage();
    await scene.live();
    scene.api.change.mockRejectedValueOnce(refused("tryon_live_ended", 409));
    await scene.mirror.wear(MANTEAU);
    expect(scene.mirror.state().end?.why).toBe("lost");
    expect(scene.news.some((item) => item.kind === "refused")).toBe(false);
  });

  it("la croix pendant le changement : rien ne se pose après", async () => {
    const scene = stage();
    await scene.live();
    let give = () => {};
    scene.api.change.mockImplementationOnce(() => new Promise((resolve) => (give = () => resolve({ garmentImage: "x", prompt: "y" }))));
    void scene.mirror.wear(MANTEAU);
    await scene.settle();
    scene.mirror.cut("away");
    give();
    await scene.pass(1_000);
    expect(scene.link.show).not.toHaveBeenCalled();
    // Prise en quittant la robe, avant la croix.
    expect(scene.mirror.state()).toMatchObject({ phase: "done", changing: null });
  });
});

describe("les photos", () => {
  const photo = (id: string, itemId: string, auto = false): MirrorPicture => ({ id, itemId, auto, base64: "", width: 1, height: 1 });

  it("5 au plus ; la sienne remplace celle prise toute seule", () => {
    expect(withPicture([photo("a", ROBE, true)], photo("b", ROBE))).toMatchObject([{ id: "b" }]);
    expect(withPicture([photo("a", ROBE)], photo("b", ROBE))).toMatchObject([{ id: "a" }, { id: "b" }]);
    expect(withPicture([photo("a", ROBE)], photo("b", ROBE, true))).toBeNull();
    const five = ["a", "b", "c", "d", "e"].map((id) => photo(id, ROBE));
    expect(five).toHaveLength(PICTURES_MAX);
    expect(withPicture(five, photo("f", MANTEAU))).toBeNull();
    expect(withPicture([photo("a", HAUT, true), ...five.slice(1)], photo("f", MANTEAU))?.map(({ id }) => id)).toEqual(["b", "c", "d", "e", "f"]);
  });

  it("le déclencheur : une photo à la fois, dite pleine à 5 sans rien demander de plus", async () => {
    const scene = stage();
    await scene.live();
    const first = scene.mirror.takePicture();
    expect(await scene.mirror.takePicture()).toBeNull();
    expect(await first).toBe("kept");
    for (let i = 0; i < 4; i += 1) expect(await scene.mirror.takePicture()).toBe("kept");
    expect(await scene.mirror.takePicture()).toBe("full");
    expect(scene.shoot).toHaveBeenCalledTimes(5);
    scene.shoot.mockResolvedValueOnce(null as never);
    scene.mirror.removePicture(scene.mirror.state().pictures[0]!.id);
    expect(await scene.mirror.takePicture()).toBe("failed");
  });

  it("une photo demandée juste avant la croix est gardée", async () => {
    const scene = stage();
    await scene.live();
    void scene.mirror.takePicture();
    await scene.mirror.turnOff();
    expect(scene.mirror.state()).toMatchObject({ phase: "done", pictures: [{ auto: false }], shooting: false });
  });

  it("l'app installée ne sait pas prendre d'image : le miroir marche, l'écran « fini » n'a rien à montrer", async () => {
    const scene = stage({ noShoot: true });
    await scene.live();
    expect(await scene.mirror.takePicture()).toBeNull();
    await scene.mirror.turnOff();
    expect(scene.mirror.state()).toMatchObject({ phase: "off", end: { why: "member" }, pictures: [] });
  });

  it("supprimer la dernière ramène au premier écran ; rallumer garde les autres ; quitter les oublie", async () => {
    const scene = stage();
    await scene.live();
    await scene.mirror.turnOff();
    scene.mirror.back("off");
    expect(scene.mirror.state()).toMatchObject({ phase: "off", end: null, pictures: [{ itemId: ROBE }] });
    scene.mirror.back("photos");
    expect(scene.mirror.state().phase).toBe("done");
    await scene.live(MANTEAU);
    await scene.mirror.turnOff();
    expect(scene.mirror.state().pictures.map(({ itemId }) => itemId)).toEqual([ROBE, MANTEAU]);
    for (const { id } of scene.mirror.state().pictures) scene.mirror.removePicture(id);
    expect(scene.mirror.state()).toMatchObject({ phase: "off", pictures: [] });
    await scene.live();
    scene.mirror.forget();
    expect(scene.mirror.state().phase).toBe("live");
    await scene.mirror.turnOff();
    scene.mirror.forget();
    expect(scene.mirror.state()).toMatchObject({ phase: "off", pictures: [], end: null });
  });
});
