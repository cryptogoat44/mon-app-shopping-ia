import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../src/lib/api-error";
import { VIDEO_POLL_MS } from "../src/lib/tryon-live-flow";
import { canBringAgain, createVideoJobs, runningVideo, type VideoJobs, type VideoJobsDeps } from "../src/lib/tryon-video-jobs";
import { createWaitingVideos, type WaitingVideos } from "../src/lib/tryon-waiting";

// La vidéo envoyée, attendue, montrée : ce qui part, ce qui est redemandé, ce qui s'efface. Réseau, fichiers et heure simulés.
vi.mock("../src/lib/api", () => ({ authorizedFetch: vi.fn() }));

const CLIP = "file:///cache/filme.mov";
const take = (itemId = "robe") => ({ itemId, name: itemId, clip: CLIP });
const offline = () => new TypeError("Network request failed");
const refused = (status: number, code: string) => new ApiError(status, { error: code, message: "Non." });

let clock = 0;
let timers: { at: number; run: () => void }[] = [];
let files: Set<string>;
type Simulated = "send" | "look" | "bring" | "keepFilm" | "there" | "erase" | "counted" | "tell";
let deps: Record<Simulated, ReturnType<typeof vi.fn>> & Pick<VideoJobsDeps, "waiting" | "now" | "after">;
let waiting: WaitingVideos;
let jobs: VideoJobs;

const settled = async () => {
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
};
/** L'heure avance ; les minuteries échues partent dans l'ordre. */
async function pass(ms: number): Promise<void> {
  const end = clock + ms;
  for (;;) {
    timers.sort((a, b) => a.at - b.at);
    const next = timers[0];
    if (!next || next.at > end) break;
    timers.shift();
    clock = next.at;
    next.run();
    await settled();
  }
  clock = end;
}
const step = (itemId = "robe") => jobs.all().get(itemId)?.state.step ?? null;

beforeEach(async () => {
  clock = 1_000;
  timers = [];
  files = new Set([CLIP]);
  const kept = new Map<string, string>();
  waiting = createWaitingVideos(
    { getItem: async (key) => kept.get(key) ?? null, setItem: async (key, value) => void kept.set(key, value), removeItem: async (key) => void kept.delete(key) },
    () => clock
  );
  await waiting.keepOnly("alba");
  deps = {
    send: vi.fn(async () => "essai-1"),
    look: vi.fn(async () => ({ status: "pending" })),
    bring: vi.fn(async () => new Uint8Array([1])),
    keepFilm: vi.fn(() => {
      const uri = `file:///cache/video-${files.size}.mp4`;
      files.add(uri);
      return uri;
    }),
    there: vi.fn((uri: string) => files.has(uri)),
    erase: vi.fn((uri: string) => void files.delete(uri)),
    waiting,
    now: () => clock,
    after: (ms: number, run: () => void) => {
      const timer = { at: clock + ms, run };
      timers.push(timer);
      return () => {
        timers = timers.filter((one) => one !== timer);
      };
    },
    counted: vi.fn(),
    tell: vi.fn(),
  };
  jobs = createVideoJobs(deps as unknown as VideoJobsDeps);
  jobs.enter("alba");
});

describe("l'envoi", () => {
  it("un seul par appui, une vidéo à la fois, toutes pièces confondues", async () => {
    expect([jobs.send(take()), jobs.send(take()), jobs.send(take("manteau"))]).toEqual([true, false, false]);
    expect(step()).toBe("sending");
    await settled();
    expect([step(), jobs.send(take("manteau")), runningVideo(jobs.all())?.itemId]).toEqual(["waiting", false, "robe"]);
    expect(deps.send).toHaveBeenCalledTimes(1);
    expect(waiting.of("alba")).toEqual([{ eventId: "essai-1", itemId: "robe", name: "robe", at: 1_000 }]);
  });

  it("une prise que l'iPhone a effacée ne part pas", () => {
    files.clear();
    expect([jobs.send(take()), step()]).toEqual([false, null]);
  });

  it("réponse perdue : jamais renvoyée toute seule, et signalée comme peut-être comptée", async () => {
    deps.send.mockImplementationOnce(() => new Promise((_, reject) => timers.push({ at: clock + 9_000, run: () => reject(offline()) })));
    jobs.send(take());
    await pass(60_000);
    expect(jobs.all().get("robe")?.state).toMatchObject({ step: "failed", why: { kind: "server", lost: true } });
    expect(deps.send).toHaveBeenCalledTimes(1);
    // Personne ne l'a vu : c'est encore à dire au prochain lancement.
    expect([files.has(CLIP), waiting.of("alba")]).toEqual([true, [{ eventId: null, itemId: "robe", name: "robe", at: 1_000 }]]);
    jobs.watch("robe");
    expect(waiting.of("alba")).toEqual([]);
  });

  it("app arrêtée pendant l'envoi : au retour, c'est dit, sans rien renvoyer ; quitté, c'est oublié", () => {
    waiting.add("alba", { eventId: null, itemId: "manteau", name: "Manteau", at: 5 });
    jobs.enter("alba");
    expect(jobs.all().get("manteau")).toMatchObject({ clip: null, eventId: null, state: { step: "failed", why: { kind: "server", lost: true } } });
    expect([jobs.retry("manteau"), deps.send.mock.calls.length, runningVideo(jobs.all())]).toEqual([false, 0, null]);
    const stop = jobs.watch("manteau");
    expect(waiting.of("alba")).toEqual([]);
    stop();
    expect(step("manteau")).toBe(null);
  });

  it("notée avant de partir ; un refus certain ne laisse pas de note", async () => {
    deps.send.mockRejectedValueOnce(refused(409, "tryon_in_progress"));
    jobs.send(take());
    expect(waiting.of("alba")).toEqual([{ eventId: null, itemId: "robe", name: "robe", at: 1_000 }]);
    await settled();
    expect([step(), waiting.of("alba")]).toEqual(["failed", []]);
  });

  it("sans réseau du tout, ou refusée par le serveur : rien n'est parti, rien n'est perdu", async () => {
    for (const error of [offline(), refused(409, "tryon_in_progress"), refused(503, "tryon_provider_unavailable")]) {
      deps.send.mockRejectedValueOnce(error);
      expect(jobs.all().has("robe") ? jobs.retry("robe") : jobs.send(take())).toBe(true);
      await settled();
      expect(jobs.all().get("robe")?.state).toMatchObject({ step: "failed", why: { lost: false } });
    }
    deps.send.mockRejectedValueOnce(refused(502, "unknown"));
    jobs.retry("robe");
    await settled();
    expect(jobs.all().get("robe")?.state).toMatchObject({ why: { lost: true } });
  });

  it("« Réessayer » renvoie la même prise, tant qu'elle est là", async () => {
    deps.send.mockRejectedValueOnce(refused(503, "tryon_provider_unavailable"));
    jobs.send(take());
    await settled();
    expect(jobs.retry("robe")).toBe(true);
    expect(deps.send.mock.calls.map((call) => call[1])).toEqual([CLIP, CLIP]);
    await settled();
    expect(step()).toBe("waiting");
    deps.look.mockResolvedValueOnce({ status: "failed", error: "tryon_video_failed", message: null });
    await pass(VIDEO_POLL_MS);
    files.clear();
    expect([step(), jobs.retry("robe")]).toEqual(["failed", false]);
  });
});

describe("l'attente", () => {
  it("demande toutes les 4 s, puis rapporte la vidéo ; le compteur est relu", async () => {
    const stop = jobs.watch("robe");
    jobs.send(take());
    await settled();
    await pass(3 * VIDEO_POLL_MS);
    expect(deps.look).toHaveBeenCalledTimes(3);
    deps.look.mockResolvedValueOnce({ status: "done" });
    await pass(VIDEO_POLL_MS);
    // Vue, mais pas enregistrée : payée, elle reste à portée (lib/tryon-waiting.ts).
    expect([step(), deps.counted.mock.calls.length, deps.tell.mock.calls.length, waiting.of("alba")]).toEqual(["done", 1, 0, [{ eventId: "essai-1", itemId: "robe", name: "robe", at: 1_000, seen: true }]]);
    // La prise reste le temps de comparer, puis quitte l'iPhone avec l'écran.
    expect(files.has(CLIP)).toBe(true);
    stop();
    expect([files.has(CLIP), step(), jobs.all().get("robe")?.clip]).toEqual([false, "done", null]);
    await pass(60_000);
    expect(deps.look).toHaveBeenCalledTimes(4);
  });

  it("cabine fermée : la vidéo continue, est annoncée, et la prise s'efface aussitôt", async () => {
    const stop = jobs.watch("robe");
    jobs.send(take());
    await settled();
    stop();
    deps.look.mockResolvedValueOnce({ status: "done" });
    await pass(VIDEO_POLL_MS);
    expect(deps.tell).toHaveBeenCalledWith("ready", expect.objectContaining({ itemId: "robe" }));
    expect([files.has(CLIP), waiting.of("alba")[0]?.seen]).toEqual([false, undefined]);
    jobs.watch("robe");
    expect(waiting.of("alba")[0]?.seen).toBe(true);
  });

  it("app en arrière-plan : plus une demande ; au retour, tout de suite", async () => {
    jobs.send(take());
    await settled();
    jobs.pause();
    await pass(300_000);
    expect(deps.look).not.toHaveBeenCalled();
    jobs.resume();
    await settled();
    expect(deps.look).toHaveBeenCalledTimes(1);
    jobs.resume();
    await settled();
    expect(deps.look).toHaveBeenCalledTimes(1);
  });

  it("un accroc du réseau ne se voit pas : on redemande, de moins en moins souvent", async () => {
    jobs.send(take());
    await settled();
    deps.look.mockRejectedValueOnce(offline()).mockRejectedValueOnce(refused(503, "unknown")).mockRejectedValueOnce(offline());
    await pass(VIDEO_POLL_MS + 4_000 + 8_000);
    expect([step(), deps.look.mock.calls.length]).toEqual(["waiting", 3]);
    deps.look.mockResolvedValueOnce({ status: "done" });
    await pass(16_000);
    expect(step()).toBe("done");
  });

  it("refus définitif, ou réponses toujours illisibles : on le dit", async () => {
    jobs.send(take());
    await settled();
    deps.look.mockRejectedValueOnce(refused(404, "tryon_not_found"));
    await pass(VIDEO_POLL_MS);
    expect([step(), deps.tell.mock.calls[0]?.[0]]).toEqual(["failed", "failed"]);
    jobs.remove("robe");
    files.add(CLIP);
    jobs.send(take());
    await settled();
    deps.look.mockRejectedValue(new Error("illisible"));
    await pass(120_000);
    const job = jobs.all().get("robe")!;
    expect([job.state.step, canBringAgain(job), deps.send.mock.calls.length]).toEqual(["failed", true, 2]);
    // La vidéo est toujours là-bas : réessayer ne renvoie rien.
    deps.look.mockReset().mockResolvedValue({ status: "done" });
    jobs.retry("robe");
    await settled();
    expect([step(), deps.send.mock.calls.length]).toEqual(["done", 2]);
  });
});

describe("les fichiers et les comptes", () => {
  const finish = async () => {
    jobs.send(take());
    await settled();
    deps.look.mockResolvedValue({ status: "done" });
    await pass(VIDEO_POLL_MS);
  };

  it("plus de place pour la vidéo : elle est redemandée au même essai, jamais refaite", async () => {
    jobs.watch("robe");
    deps.keepFilm.mockImplementationOnce(() => {
      throw new Error("plein");
    });
    await finish();
    expect(jobs.all().get("robe")?.state).toEqual({ step: "failed", why: { kind: "storage" } });
    expect(waiting.of("alba")).toHaveLength(1);
    expect(jobs.retry("robe")).toBe(true);
    await settled();
    expect([step(), deps.send.mock.calls.length, waiting.of("alba")[0]?.seen]).toEqual(["done", 1, true]);
  });

  it("la vidéo produite effacée par l'iPhone est redemandée une fois, puis l'échec est dit", async () => {
    jobs.watch("robe");
    await finish();
    jobs.filmGone("robe");
    await settled();
    expect([step(), deps.bring.mock.calls.length]).toEqual(["done", 2]);
    jobs.filmGone("robe");
    await settled();
    expect([step(), deps.bring.mock.calls.length]).toEqual(["failed", 2]);
  });

  it("« Supprimer » n'en laisse rien ; un échec vu puis quitté non plus", async () => {
    await finish();
    jobs.remove("robe");
    expect([files.size, step(), waiting.of("alba")]).toEqual([0, null, []]);
    files.add(CLIP);
    const stop = jobs.watch("robe");
    jobs.send(take());
    await settled();
    deps.look.mockResolvedValueOnce({ status: "failed", error: "tryon_video_failed", message: null });
    await pass(VIDEO_POLL_MS);
    expect([step(), files.has(CLIP)]).toEqual(["failed", true]);
    stop();
    expect([step(), files.has(CLIP)]).toEqual([null, false]);
  });

  it("une nouvelle vidéo remplace la précédente de la même pièce, seulement une fois partie", async () => {
    await finish();
    const before = jobs.all().get("robe")!.state;
    expect(jobs.send({ ...take(), clip: "file:///cache/absente.mov" })).toBe(false);
    expect(jobs.all().get("robe")!.state).toBe(before);
    files.add("file:///cache/filme-2.mov");
    expect(jobs.send({ ...take(), clip: "file:///cache/filme-2.mov" })).toBe(true);
    expect([...files]).toEqual(["file:///cache/filme-2.mov"]);
  });

  it("app relancée : ce qui attendait est repris, sans renvoyer ni redemander l'image d'avant", async () => {
    waiting.add("alba", { eventId: "essai-7", itemId: "manteau", name: "Manteau", at: 5 });
    deps.look.mockResolvedValue({ status: "done" });
    jobs.enter("alba");
    jobs.enter("alba");
    expect([step("manteau"), jobs.all().get("manteau")?.clip]).toEqual(["waiting", null]);
    await settled();
    expect([step("manteau"), deps.look.mock.calls.length, deps.send.mock.calls.length]).toEqual(["done", 1, 0]);
  });

  describe("vue avant un arrêt de l'app, pas enregistrée", () => {
    beforeEach(() => {
      waiting.add("alba", { eventId: "essai-7", itemId: "manteau", name: "Manteau", at: 5, seen: true });
      jobs.enter("alba");
    });

    it("redemandée sur sa pièce seulement, sans message, et sans empêcher une autre de partir", async () => {
      expect([jobs.all().size, deps.look.mock.calls.length]).toEqual([0, 0]);
      let answer: (reading: unknown) => void = () => {};
      deps.look.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
      jobs.watch("manteau");
      expect([step("manteau"), runningVideo(jobs.all()), jobs.send(take())]).toEqual(["waiting", null, true]);
      answer({ status: "done" });
      await settled();
      expect([step("manteau"), jobs.all().get("manteau")?.again, deps.counted.mock.calls.length, deps.tell.mock.calls.length]).toEqual(["done", undefined, 0, 0]);
      expect(waiting.of("alba").map((video) => video.eventId)).toEqual(["essai-1", "essai-7"]);
    });

    it("le prestataire ne l'a plus : on n'en parle pas, l'écran revient à la caméra", async () => {
      deps.look.mockRejectedValueOnce(refused(404, "tryon_not_found"));
      jobs.watch("manteau");
      await settled();
      expect([step("manteau"), waiting.of("alba"), deps.tell.mock.calls.length, deps.counted.mock.calls.length]).toEqual([null, [], 0, 0]);
    });

    it("cabine refermée avant son retour : redemandée la fois suivante", async () => {
      const stop = jobs.watch("manteau");
      stop();
      await settled();
      expect([step("manteau"), waiting.of("alba")[0]?.seen]).toEqual([null, true]);
      deps.look.mockResolvedValueOnce({ status: "done" });
      jobs.watch("manteau");
      await settled();
      expect(step("manteau")).toBe("done");
    });
  });

  it("enregistrée dans Photos : plus notée, et montrée comme telle ; remplacée : sa note part avec elle", async () => {
    jobs.watch("robe");
    await finish();
    jobs.saved("robe");
    expect([jobs.all().get("robe")?.saved, step(), waiting.of("alba")]).toEqual([true, "done", []]);
    files.add(CLIP);
    deps.send.mockResolvedValueOnce("essai-2");
    expect([jobs.send(take()), jobs.all().get("robe")?.saved]).toEqual([true, undefined]);
    await settled();
    await pass(VIDEO_POLL_MS);
    expect(waiting.of("alba").map((video) => video.eventId)).toEqual(["essai-2"]);
    files.add(CLIP);
    deps.send.mockResolvedValueOnce("essai-3");
    jobs.send(take());
    await settled();
    expect(waiting.of("alba").map((video) => video.eventId)).toEqual(["essai-3"]);
  });

  it("déconnexion pendant l'envoi ou l'attente : tout s'arrête, tout s'efface, et la réponse tardive ne note rien", async () => {
    let answer: (eventId: string) => void = () => {};
    deps.send.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    jobs.send(take());
    const signal = deps.send.mock.calls[0]![2] as AbortSignal;
    await waiting.clear();
    expect([signal.aborted, jobs.all().size, files.size]).toEqual([true, 0, 0]);
    answer("essai-9");
    await settled();
    expect([waiting.of("alba"), waiting.of(null), jobs.send(take())]).toEqual([[], [], false]);
  });
});
