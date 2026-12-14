import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  CAPTURE_TIMINGS,
  canvasCaptureWith,
  captureOrder,
  cleanRect,
  createFrameCapturer,
  createPosedImageKeeper,
  failureOf,
  type AttemptResult,
  type CaptureInput,
  type CaptureMethod,
  type FrameCapturerDeps,
  type PlayerCapture,
} from "../src/lib/player-capture-rules";
import {
  CANVAS_FAILURES,
  CANVAS_HOLD_MS,
  CANVAS_MARK,
  CANVAS_SOURCE,
  canvasCommand,
  canvasFrameScript,
  createCanvasChannel,
  joinFrameScripts,
  parseCanvasReply,
} from "../src/lib/player-canvas";
import { ANALYTICS_EVENTS, sanitizeProps } from "../src/lib/analytics-events";

// Build 9, lot 2 (« l'image cherchée ») : quand la personne met en pause une vidéo du lecteur officiel, l'app prend
// une image de ce qui est à l'écran, sur le téléphone, sans rien télécharger. Décision du fondateur du 8 décembre
// 2026 : « redessin puis script » — le redessin de la vue web par l'iPhone, puis le script du canevas, puis la
// capture d'écran faite par la personne. Ce fichier vérifie la logique (ordre, contrôles, une seule image posée,
// premier plan), le script du canevas (exécuté dans un faux `window` : aucun navigateur ici), et le source du Swift
// (qui ne peut pas être compilé ici). Le pont et le module natif doublés : tests/player-capture-pont.test.ts.

const MOBILE = join(__dirname, "..");
const read = (path: string) => readFileSync(join(MOBILE, path), "utf8");
/** Code sans ses commentaires « // … » (Swift et TypeScript). */
const code = (path: string) => read(path).replace(/^\s*\/\/.*$/gm, "");
const HOST = "https://spotto.example";

// ---- Doubles : un disque, et des méthodes qui écrivent un fichier comme le module natif ----

function fakeDisk() {
  const files = new Set<string>();
  let next = 1;
  return {
    files,
    write(): string {
      const uri = `file:///cache/lecteur-instantane/lecteur-instantane-${next}.jpg`;
      next += 1;
      files.add(uri);
      return uri;
    },
    discard: vi.fn((uri: string) => {
      files.delete(uri);
    }),
  };
}

type Disk = ReturnType<typeof fakeDisk>;

type Verdict = "ok" | "blank" | "blurry" | "failed" | "unavailable" | "inactive";

/** Une méthode qui écrit une image puis efface `replaces` (comme le Swift), et rend `verdict`. */
function method(name: CaptureMethod, disk: Disk, verdicts: Verdict[]) {
  const calls: CaptureInput[] = [];
  const capture: PlayerCapture = {
    method: name,
    async capture(input) {
      calls.push(input);
      const verdict = verdicts.shift() ?? "ok";
      if (verdict === "unavailable" || verdict === "inactive") return { ok: false, reason: verdict };
      if (verdict === "failed") return { ok: false, reason: "failed" };
      const uri = disk.write();
      if (input.replaces) disk.files.delete(input.replaces);
      if (verdict === "ok") return { ok: true, uri, width: 948, height: 1686 };
      // Image refusée par les contrôles : le pont l'efface avant l'erreur.
      disk.files.delete(uri);
      return { ok: false, reason: verdict };
    },
  };
  return { capture, calls };
}

function deps(disk: Disk, over: Partial<FrameCapturerDeps> = {}) {
  const reports: { link_platform: string; method: string; outcome: string; ms: number }[] = [];
  let clock = 0;
  const value: FrameCapturerDeps = {
    appActive: () => true,
    now: () => (clock += 100),
    discard: disk.discard,
    report: (attempt) => reports.push(attempt),
    ...over,
  };
  return { value, reports };
}

const request = (captures: PlayerCapture[], over: Partial<Parameters<ReturnType<typeof createFrameCapturer>["capture"]>[0]> = {}) => ({
  viewTag: 12,
  platform: "tiktok" as const,
  kind: "video" as const,
  rect: null,
  captures,
  ...over,
});

describe("l'ordre des méthodes (décision du fondateur du 8 décembre 2026 : « redessin puis script »)", () => {
  it("vidéo : le redessin, puis le canevas si la page porte son script ; sinon le redessin seul", () => {
    expect(captureOrder("video", true)).toEqual(["redraw", "canvas"]);
    expect(captureOrder("video", false)).toEqual(["redraw"]);
  });

  it("photo : l'instantané d'abord (une photo est une image ordinaire de la page), puis le redessin", () => {
    expect(captureOrder("photo", true)).toEqual(["snapshot", "redraw"]);
    expect(captureOrder("photo", false)).toEqual(["snapshot", "redraw"]);
  });

  it("délais : 4 s par méthode native, 0,8 s pour poser le canevas", () => {
    expect(CAPTURE_TIMINGS).toEqual({ nativeMs: 4_000, canvasReadyMs: 800 });
  });
});

describe("la zone demandée", () => {
  it("permis : nombres finis, largeur et hauteur positives (arrondis au dixième, jamais en dehors à gauche ou en haut)", () => {
    expect(cleanRect({ x: 0, y: 51.04, width: 316, height: 512.96 })).toEqual({ x: 0, y: 51, width: 316, height: 513 });
    expect(cleanRect({ x: -3, y: -1, width: 10, height: 10 })).toEqual({ x: 0, y: 0, width: 10, height: 10 });
  });

  it("refusé (→ tout le lecteur) : absente, nulle, négative, non finie", () => {
    expect(cleanRect(null)).toBeNull();
    expect(cleanRect(undefined)).toBeNull();
    expect(cleanRect({ x: 0, y: 0, width: 0, height: 100 })).toBeNull();
    expect(cleanRect({ x: 0, y: 0, width: 100, height: -1 })).toBeNull();
    expect(cleanRect({ x: Number.NaN, y: 0, width: 100, height: 100 })).toBeNull();
  });
});

describe("raison d'un refus, d'après l'erreur du pont", () => {
  it("contrôles : noire ou blanche → blank ; fond flou → blurry ; app en arrière-plan → inactive ; le reste → failed", () => {
    expect(failureOf(new Error("blank_frame"))).toBe("blank");
    expect(failureOf(new Error("blurry_frame"))).toBe("blurry");
    expect(failureOf(Object.assign(new Error("The app is not in the foreground"), { code: "ERR_APP_NOT_ACTIVE" }))).toBe("inactive");
    expect(failureOf(Object.assign(new Error("x"), { code: "ERR_CAPTURE_FAILED" }))).toBe("failed");
    expect(failureOf("texte")).toBe("failed");
  });
});

describe("une seule image posée non cherchée (plan du build 9, 3.1)", () => {
  it("une nouvelle image posée efface la précédente ; la même deux fois n'est pas effacée", () => {
    const discard = vi.fn();
    const keeper = createPosedImageKeeper(discard);
    keeper.pose("a");
    keeper.pose("a");
    expect(discard).not.toHaveBeenCalled();
    keeper.pose("b");
    expect(discard.mock.calls).toEqual([["a"]]);
    expect(keeper.current()).toBe("b");
  });

  it("l'image cherchée n'est effacée ni par une nouvelle image, ni par clear (lecture, sortie de l'écran) : seulement par close (« Fermer »)", () => {
    const discard = vi.fn();
    const keeper = createPosedImageKeeper(discard);
    keeper.pose("cherchee");
    keeper.searched("cherchee");
    expect(keeper.current()).toBeNull();
    keeper.pose("suivante");
    keeper.clear();
    expect(discard.mock.calls).toEqual([["suivante"]]);
    keeper.close();
    expect(discard.mock.calls).toEqual([["suivante"], ["cherchee"]]);
    keeper.close();
    expect(discard).toHaveBeenCalledTimes(2);
  });
});

describe("l'enchaînement des méthodes", () => {
  it("le redessin réussit : son image, posée ; une statistique (plateforme, méthode, issue, durée)", async () => {
    const disk = fakeDisk();
    const { value, reports } = deps(disk);
    const redraw = method("redraw", disk, ["ok"]);
    const canvas = method("canvas", disk, ["ok"]);
    const capturer = createFrameCapturer(value);
    const result = await capturer.capture(request([redraw.capture, canvas.capture]));
    expect(result).toEqual({ uri: "file:///cache/lecteur-instantane/lecteur-instantane-1.jpg", width: 948, height: 1686, method: "redraw" });
    expect(canvas.calls).toEqual([]);
    expect(reports).toEqual([{ link_platform: "tiktok", method: "redraw", outcome: "ok", ms: 100 }]);
    expect(capturer.current()).toBe("file:///cache/lecteur-instantane/lecteur-instantane-1.jpg");
  });

  it("le redessin rend une image noire (vidéo absente) : le canevas prend le relais ; une statistique par méthode", async () => {
    const disk = fakeDisk();
    const { value, reports } = deps(disk);
    const capturer = createFrameCapturer(value);
    const result = await capturer.capture(request([method("redraw", disk, ["blank"]).capture, method("canvas", disk, ["ok"]).capture]));
    expect(result).toMatchObject({ method: "canvas" });
    expect(reports.map((one) => `${one.method}:${one.outcome}`)).toEqual(["redraw:blank", "canvas:ok"]);
    expect([...disk.files]).toEqual([(result as { uri: string }).uri]);
  });

  it("tout échoue : { error: \"needs_screenshot\" } (le guide de capture) ; l'image posée précédente est effacée (elle ne montre plus l'instant affiché)", async () => {
    const disk = fakeDisk();
    const { value, reports } = deps(disk);
    const capturer = createFrameCapturer(value);
    const first = await capturer.capture(request([method("redraw", disk, ["ok"]).capture]));
    expect(first).toMatchObject({ method: "redraw" });
    const second = await capturer.capture(request([method("redraw", disk, ["failed"]).capture, method("canvas", disk, ["blurry"]).capture]));
    expect(second).toEqual({ error: "needs_screenshot" });
    expect(disk.files.size).toBe(0);
    expect(capturer.current()).toBeNull();
    expect(reports.map((one) => `${one.method}:${one.outcome}`)).toEqual(["redraw:ok", "redraw:failed", "canvas:blurry"]);
  });

  it("le module absent (app d'avant le build 9, Expo Go) : aucune statistique, puis le guide", async () => {
    const disk = fakeDisk();
    const { value, reports } = deps(disk);
    const result = await createFrameCapturer(value).capture(request([method("redraw", disk, ["unavailable"]).capture]));
    expect(result).toEqual({ error: "needs_screenshot" });
    expect(reports).toEqual([]);
  });

  it("aucune prise si l'app n'est pas au premier plan : aucune méthode appelée ; et si elle passe en arrière-plan pendant la prise, on s'arrête", async () => {
    const disk = fakeDisk();
    const redraw = method("redraw", disk, ["ok"]);
    const background = deps(disk, { appActive: () => false });
    expect(await createFrameCapturer(background.value).capture(request([redraw.capture]))).toEqual({ error: "inactive" });
    expect(redraw.calls).toEqual([]);
    const midway = deps(disk);
    const canvas = method("canvas", disk, ["ok"]);
    expect(await createFrameCapturer(midway.value).capture(request([method("redraw", disk, ["inactive"]).capture, canvas.capture]))).toEqual({ error: "inactive" });
    expect(canvas.calls).toEqual([]);
    expect(midway.reports).toEqual([]);
  });

  it("pas de lecteur à l'écran (numéro de vue inconnu) : le guide, sans rien appeler", async () => {
    const disk = fakeDisk();
    const redraw = method("redraw", disk, ["ok"]);
    expect(await createFrameCapturer(deps(disk).value).capture(request([redraw.capture], { viewTag: null }))).toEqual({ error: "needs_screenshot" });
    expect(redraw.calls).toEqual([]);
  });

  it("chaque méthode reçoit la zone, la plateforme, la nature et l'image posée précédente (`replaces`, effacée par le module natif)", async () => {
    const disk = fakeDisk();
    const capturer = createFrameCapturer(deps(disk).value);
    const first = method("redraw", disk, ["ok"]);
    await capturer.capture(request([first.capture], { rect: { x: 0, y: 51, width: 316, height: 512 }, platform: "instagram" }));
    // Build 10 : avec en plus `stale` (« cette prise ne sert plus »), pour les méthodes qui reprennent leur image.
    expect(first.calls).toEqual([{ viewTag: 12, platform: "instagram", kind: "video", rect: { x: 0, y: 51, width: 316, height: 512 }, replaces: null, stale: expect.any(Function) }]);
    expect(first.calls[0]!.stale?.()).toBe(false);
    const second = method("redraw", disk, ["ok"]);
    await capturer.capture(request([second.capture]));
    expect(second.calls[0]!.replaces).toBe("file:///cache/lecteur-instantane/lecteur-instantane-1.jpg");
    // Une prise plus récente est partie : la première ne sert plus.
    expect(first.calls[0]!.stale?.()).toBe(true);
    expect(second.calls[0]!.stale?.()).toBe(false);
    expect([...disk.files]).toEqual(["file:///cache/lecteur-instantane/lecteur-instantane-2.jpg"]);
    // L'image est jetée (autre photo demandée) : la prise ne sert plus non plus.
    capturer.clear();
    expect(second.calls[0]!.stale?.()).toBe(true);
  });

  it("une méthode sans réponse en 4 s : « timeout », la suivante est essayée ; son image arrivée trop tard est effacée", async () => {
    const disk = fakeDisk();
    const timers: (() => void)[] = [];
    let late: (value: AttemptResult) => void = () => {};
    const slow: PlayerCapture = { method: "redraw", capture: () => new Promise((resolve) => (late = resolve)) };
    const { value, reports } = deps(disk, { setTimer: (fn) => timers.push(fn), clearTimer: () => {} });
    const pending = createFrameCapturer(value).capture(request([slow, method("canvas", disk, ["ok"]).capture]));
    await Promise.resolve();
    timers[0]!();
    const result = await pending;
    expect(result).toMatchObject({ method: "canvas" });
    const tooLate = disk.write();
    late({ ok: true, uri: tooLate, width: 1, height: 1 });
    await Promise.resolve();
    expect(disk.discard).toHaveBeenCalledWith(tooLate);
    expect(reports.map((one) => `${one.method}:${one.outcome}`)).toEqual(["redraw:timeout", "canvas:ok"]);
  });

  it("une prise dépassée (une autre a commencé, ou clear) : { error: \"cancelled\" } et son image est effacée dès qu'elle arrive", async () => {
    const disk = fakeDisk();
    const capturer = createFrameCapturer(deps(disk).value);
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const waiting: PlayerCapture = {
      method: "redraw",
      async capture() {
        await gate;
        return { ok: true, uri: disk.write(), width: 1, height: 1 };
      },
    };
    const first = capturer.capture(request([waiting]));
    const second = await capturer.capture(request([method("redraw", disk, ["ok"]).capture]));
    release();
    expect(await first).toEqual({ error: "cancelled" });
    expect([...disk.files]).toEqual([(second as { uri: string }).uri]);
    const third = capturer.capture(request([waiting]));
    capturer.clear();
    expect(await third).toEqual({ error: "cancelled" });
    expect(disk.files.size).toBe(0);
  });

  // Contrat de l'écran : ne marquer comme cherchée que l'image rendue par la DERNIÈRE prise (une prise plus récente a
  // donné cette image au module natif comme `replaces`, qu'il efface dès que la nouvelle est écrite).
  it("l'image posée part à la recherche pendant qu'une prise est en cours : la prise est annulée, son image effacée, le JS n'efface jamais l'image cherchée", async () => {
    const disk = fakeDisk();
    const capturer = createFrameCapturer(deps(disk).value);
    const posed = await capturer.capture(request([method("redraw", disk, ["ok"]).capture]));
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const waiting: PlayerCapture = {
      method: "redraw",
      async capture() {
        await gate;
        return { ok: true, uri: disk.write(), width: 1, height: 1 };
      },
    };
    const late = capturer.capture(request([waiting]));
    capturer.searched((posed as { uri: string }).uri);
    release();
    expect(await late).toEqual({ error: "cancelled" });
    expect(disk.discard).toHaveBeenCalledWith("file:///cache/lecteur-instantane/lecteur-instantane-2.jpg");
    expect(disk.discard).not.toHaveBeenCalledWith((posed as { uri: string }).uri);
    capturer.clear();
    expect(disk.discard).not.toHaveBeenCalledWith((posed as { uri: string }).uri);
  });

  it("au plus UNE image posée non cherchée sur le disque, à chaque instant d'une séance de glissés ; l'image cherchée reste jusqu'à « Fermer »", async () => {
    const disk = fakeDisk();
    const capturer = createFrameCapturer(deps(disk).value);
    let searched: string | null = null;
    const unsearched = () => [...disk.files].filter((uri) => uri !== searched);
    for (let pause = 0; pause < 12; pause += 1) {
      const verdicts: Verdict[] = pause % 3 === 1 ? ["blank", "ok"] : ["ok"];
      const result = await capturer.capture(request([method("redraw", disk, verdicts.slice(0, 1)).capture, method("canvas", disk, verdicts.slice(1)).capture]));
      expect(unsearched().length, `pause ${pause}`).toBeLessThanOrEqual(1);
      if (pause === 5 && "uri" in result) {
        searched = result.uri;
        capturer.searched(result.uri);
      }
      if (pause === 8) capturer.clear();
      expect(unsearched().length, `pause ${pause}`).toBeLessThanOrEqual(1);
    }
    expect(searched).not.toBeNull();
    expect(disk.files.has(searched!)).toBe(true);
    capturer.close();
    expect(disk.files.size).toBe(0);
  });
});

describe("le canevas : posé, l'instantané, puis retiré (toujours)", () => {
  const snapshotOk = (calls: CaptureInput[]): PlayerCapture => ({
    method: "snapshot",
    async capture(input) {
      calls.push(input);
      return { ok: true, uri: "file:///cache/lecteur-instantane/lecteur-instantane-9.jpg", width: 948, height: 1686 };
    },
  });

  it("posé : l'instantané de la zone (contrôles d'une vidéo), puis retiré", async () => {
    const calls: CaptureInput[] = [];
    const channel = { freeze: vi.fn(async () => ({ ok: true as const })), release: vi.fn() };
    const capture = canvasCaptureWith(channel, snapshotOk(calls));
    expect(capture.method).toBe("canvas");
    const result = await capture.capture({ viewTag: 3, platform: "tiktok", kind: "photo", rect: null, replaces: "file:///x" });
    expect(result.ok).toBe(true);
    expect(channel.freeze).toHaveBeenCalledWith(800);
    expect(calls).toEqual([{ viewTag: 3, platform: "tiktok", kind: "video", rect: null, replaces: "file:///x" }]);
    expect(channel.release).toHaveBeenCalledTimes(1);
  });

  it("non posé à temps → timeout ; refusé par le script → failed ; l'instantané n'est pas pris, le canevas est retiré", async () => {
    for (const [reason, expected] of [
      ["timeout", "timeout"],
      ["not_ready", "failed"],
    ] as const) {
      const calls: CaptureInput[] = [];
      const channel = { freeze: vi.fn(async () => ({ ok: false as const, reason })), release: vi.fn() };
      expect(await canvasCaptureWith(channel, snapshotOk(calls)).capture({ viewTag: 3, platform: "tiktok" })).toEqual({ ok: false, reason: expected });
      expect(calls).toEqual([]);
      expect(channel.release).toHaveBeenCalledTimes(1);
    }
  });

  it("l'instantané lève une erreur : le canevas est retiré quand même", async () => {
    const channel = { freeze: vi.fn(async () => ({ ok: true as const })), release: vi.fn() };
    const broken: PlayerCapture = { method: "snapshot", capture: async () => Promise.reject(new Error("x")) };
    await expect(canvasCaptureWith(channel, broken).capture({ viewTag: 3, platform: "tiktok" })).rejects.toThrow("x");
    expect(channel.release).toHaveBeenCalledTimes(1);
  });
});

describe("le canal du canevas, côté app", () => {
  function setup() {
    const posted: string[] = [];
    const timers: { fn: () => void; ms: number }[] = [];
    const channel = createCanvasChannel((message) => posted.push(message), { setTimeout: (fn, ms) => timers.push({ fn, ms }), clearTimeout: () => {} });
    return { posted, timers, channel };
  }
  const reply = (body: Record<string, unknown>) => JSON.stringify({ source: CANVAS_SOURCE, kind: "canvas", ...body });

  it("commande : marque, type, numéro ; rien d'autre", () => {
    expect(JSON.parse(canvasCommand("freeze", 4))).toEqual({ [CANVAS_MARK]: 1, type: "freeze", id: 4 });
    expect(CANVAS_MARK).toBe("x-player-canvas");
  });

  it("posé : la réponse de SA demande la règle ; une réponse d'une autre demande est ignorée (mais gardée pour le canal)", async () => {
    const { posted, channel } = setup();
    const pending = channel.freeze(800);
    expect(JSON.parse(posted[0]!)).toEqual({ [CANVAS_MARK]: 1, type: "freeze", id: 1 });
    expect(channel.receive(reply({ type: "frozen", id: 99 }))).toBe(true);
    expect(channel.receive(reply({ type: "frozen", id: 1 }))).toBe(true);
    expect(await pending).toEqual({ ok: true });
    channel.release();
    expect(JSON.parse(posted[1]!)).toEqual({ [CANVAS_MARK]: 1, type: "release", id: 1 });
  });

  it("refusé par le script : sa raison (liste fermée ; une raison inconnue devient « unknown »)", async () => {
    const { channel } = setup();
    const pending = channel.freeze(800);
    channel.receive(reply({ type: "failed", id: 1, reason: "<img src=x>" }));
    expect(await pending).toEqual({ ok: false, reason: "unknown" });
    const again = channel.freeze(800);
    channel.receive(reply({ type: "failed", id: 2, reason: "not_ready" }));
    expect(await again).toEqual({ ok: false, reason: "not_ready" });
  });

  it("sans réponse : « timeout », et le canevas est retiré quand même ; une nouvelle demande remplace l'ancienne (« superseded »)", async () => {
    const { posted, timers, channel } = setup();
    const first = channel.freeze(800);
    const second = channel.freeze(800);
    expect(await first).toEqual({ ok: false, reason: "superseded" });
    timers[1]!.fn();
    expect(timers[1]!.ms).toBe(800);
    expect(await second).toEqual({ ok: false, reason: "timeout" });
    expect(JSON.parse(posted.at(-1)!)).toEqual({ [CANVAS_MARK]: 1, type: "release", id: 2 });
  });

  it("les messages du lecteur (et tout le reste) ne sont pas pour le canal", () => {
    const { channel } = setup();
    expect(channel.receive(JSON.stringify({ source: "spotto-player", kind: "tiktok", type: "onStateChange", value: 2 }))).toBe(false);
    expect(channel.receive("pas du JSON")).toBe(false);
    expect(parseCanvasReply(reply({ type: "frozen", id: -1 }))).toBeNull();
    expect(parseCanvasReply(reply({ type: "frozen", id: 1.5 }))).toBeNull();
    expect(parseCanvasReply(reply({ type: "autre", id: 1 }))).toBeNull();
    expect(parseCanvasReply(JSON.stringify({ source: "autre", kind: "canvas", type: "frozen", id: 1 }))).toBeNull();
  });

  it("plusieurs scripts de cadre : réunis, chacun à part ; aucun : rien", () => {
    expect(joinFrameScripts("a", null, undefined, "b")).toBe("a\nb");
    expect(joinFrameScripts(null, undefined)).toBeUndefined();
  });
});

// ---- Le script du canevas, dans un faux `window` ----

interface FakeElement {
  tag: string;
  width: number;
  height: number;
  style: { props: Record<string, string>; setProperty: (name: string, value: string, priority: string) => void; readonly left: string; readonly top: string };
  attributes: Record<string, string>;
  parentNode: FakeParent | null;
  draws: unknown[][];
  transforms: number[][];
  setAttribute: (name: string, value: string) => void;
  getContext: (kind: string) => unknown;
  getBoundingClientRect: () => { left: number; top: number; width: number; height: number };
}

interface FakeParent {
  children: unknown[];
  insertBefore: (child: FakeElement, before: unknown) => void;
  removeChild: (child: FakeElement) => void;
}

interface ScriptOptions {
  top?: boolean;
  origin?: string;
  ancestors?: string[] | null;
  video?: Partial<{ readyState: number; videoWidth: number; videoHeight: number; offsetWidth: number; offsetHeight: number; offsetLeft: number; offsetTop: number; box: { left: number; top: number; width: number; height: number } }> | null;
  objectFit?: string;
  /** Le canevas posé ne tombe pas au même endroit que la vidéo (repère inattendu). */
  misplaced?: boolean;
  iframes?: { src: string }[];
  noContext?: boolean;
  /** Carrousel : une vidéo voisine de même taille, posée hors du cadre (écran 390 × 844), listée AVANT la vidéo montrée. */
  neighbour?: { readyState: number; box: { left: number; top: number; width: number; height: number } };
}

function runScript(options: ScriptOptions = {}) {
  const listeners: ((event: unknown) => void)[] = [];
  const timeouts: { fn: () => void; ms: number }[] = [];
  const frames: unknown[] = [];
  const toParent: { message: Record<string, unknown>; target: string }[] = [];
  const toApp: Record<string, unknown>[] = [];
  const parentWindow = { postMessage: (message: Record<string, unknown>, target: string) => toParent.push({ message, target }) };
  const parent: FakeParent = {
    children: [],
    insertBefore(child, before) {
      child.parentNode = parent;
      const index = parent.children.indexOf(before);
      parent.children.splice(index < 0 ? parent.children.length : index, 0, child);
    },
    removeChild(child) {
      parent.children = parent.children.filter((one) => one !== child);
      child.parentNode = null;
    },
  };
  const box = options.video?.box ?? { left: 10, top: 20, width: 300, height: 500 };
  const video =
    options.video === null
      ? null
      : {
          readyState: 4,
          videoWidth: 720,
          videoHeight: 1280,
          offsetWidth: 300,
          offsetHeight: 500,
          offsetLeft: 10,
          offsetTop: 20,
          offsetParent: { tag: "div" },
          parentNode: parent,
          nextSibling: null,
          ...options.video,
          getBoundingClientRect: () => box,
        };
  if (video) parent.children.push(video);
  const neighbour = options.neighbour
    ? { readyState: options.neighbour.readyState, videoWidth: 720, videoHeight: 1280, offsetWidth: options.neighbour.box.width, offsetHeight: options.neighbour.box.height, parentNode: parent, nextSibling: null, getBoundingClientRect: () => options.neighbour!.box }
    : null;
  const videos = [...(neighbour ? [neighbour] : []), ...(video ? [video] : [])];
  const canvases: FakeElement[] = [];
  const iframeWindows = (options.iframes ?? []).map((frame) => {
    const posted: { message: Record<string, unknown>; target: string }[] = [];
    const contentWindow = { postMessage: (message: Record<string, unknown>, target: string) => posted.push({ message, target }) };
    frames.push(contentWindow);
    return { frame: { src: frame.src, contentWindow }, posted, contentWindow };
  });
  const document = {
    body: { tag: "body" },
    getElementsByTagName: (name: string) => (name === "video" ? videos : name === "iframe" ? iframeWindows.map((one) => one.frame) : []),
    createElement: (tag: string) => {
      const element: FakeElement = {
        tag,
        width: 0,
        height: 0,
        attributes: {},
        parentNode: null,
        draws: [],
        transforms: [],
        style: {
          props: {},
          setProperty(name, value) {
            element.style.props[name] = value;
          },
          get left() {
            return element.style.props.left ?? "";
          },
          get top() {
            return element.style.props.top ?? "";
          },
        },
        setAttribute(name, value) {
          element.attributes[name] = value;
        },
        getContext: () =>
          options.noContext
            ? null
            : {
                setTransform: (...args: number[]) => element.transforms.push(args),
                drawImage: (...args: unknown[]) => element.draws.push(args),
              },
        getBoundingClientRect: () => {
          const left = parseFloat(element.style.props.left ?? "0");
          const top = parseFloat(element.style.props.top ?? "0");
          // Canevas en « absolute » : le repère du parent est décalé de (0, 0) ici ; posé ailleurs si `misplaced`.
          return options.misplaced
            ? { left: left + 40, top, width: parseFloat(element.style.props.width ?? "0") * 0.5, height: parseFloat(element.style.props.height ?? "0") }
            : { left, top, width: parseFloat(element.style.props.width ?? "0"), height: parseFloat(element.style.props.height ?? "0") };
        },
      };
      canvases.push(element);
      return element;
    },
  };
  const fakeWindow: Record<string, unknown> = {
    parent: parentWindow,
    devicePixelRatio: 3,
    ...(options.neighbour ? { innerWidth: 390, innerHeight: 844 } : {}),
    addEventListener: (type: string, fn: (event: unknown) => void) => {
      if (type === "message") listeners.push(fn);
    },
    getComputedStyle: () => ({ objectFit: options.objectFit ?? "contain", objectPosition: "50% 50%", position: "absolute", zIndex: "auto", borderRadius: "0px" }),
    ReactNativeWebView: { postMessage: (raw: string) => toApp.push(JSON.parse(raw) as Record<string, unknown>) },
  };
  fakeWindow.top = options.top ? fakeWindow : {};
  const origin = options.origin ?? (options.top ? HOST : "https://www.tiktok.com");
  const location = { origin, href: `${origin}/page`, ancestorOrigins: options.ancestors === null ? undefined : (options.ancestors ?? (options.top ? [] : [HOST])) };
  const script = canvasFrameScript(HOST);
  expect(script).not.toBeNull();
  new Function("window", "document", "location", "setTimeout", "clearTimeout", script!)(
    fakeWindow,
    document,
    location,
    (fn: () => void, ms: number) => {
      timeouts.push({ fn, ms });
      return timeouts.length;
    },
    () => {}
  );
  const send = (data: unknown, source: unknown = parentWindow, eventOrigin = HOST) => {
    for (const fn of listeners) fn({ source, origin: eventOrigin, data });
  };
  const command = (type: string, id = 1) => send({ [CANVAS_MARK]: 1, type, id });
  const runTimeouts = (ms?: number) => {
    for (const entry of timeouts.splice(0)) if (ms === undefined || entry.ms === ms) entry.fn();
  };
  return { listeners, timeouts, runTimeouts, send, command, toParent, toApp, parent, canvases, video, iframeWindows };
}

describe("script du canevas : périmètre (il ne fait rien ailleurs)", () => {
  it("permis : cadre de TikTok ou d'Instagram dont le parent direct est notre page hôte ; notre page hôte elle-même", () => {
    expect(runScript({ origin: "https://www.tiktok.com" }).listeners).toHaveLength(1);
    expect(runScript({ origin: "https://www.instagram.com" }).listeners).toHaveLength(1);
    expect(runScript({ top: true }).listeners).toHaveLength(1);
  });

  it("refusé : autre site, cadre imbriqué plus profond, parent qui n'est pas notre page, origines inconnues, autre page principale", () => {
    expect(runScript({ origin: "https://www.facebook.com" }).listeners).toHaveLength(0);
    expect(runScript({ ancestors: ["https://www.tiktok.com", HOST] }).listeners).toHaveLength(0);
    expect(runScript({ ancestors: ["https://autre.example"] }).listeners).toHaveLength(0);
    expect(runScript({ ancestors: null }).listeners).toHaveLength(0);
    expect(runScript({ top: true, origin: "https://www.tiktok.com" }).listeners).toHaveLength(0);
  });

  it("origine de la page hôte illisible : pas de script", () => {
    expect(canvasFrameScript(null)).toBeNull();
    expect(canvasFrameScript("javascript:alert(1)")).toBeNull();
    expect(canvasFrameScript('https://x.example"+alert(1)+"')).toBeNull();
  });

  it("jamais : relire un pixel, recharger ou lancer la vidéo, appeler le réseau, toucher au lecteur autrement que par son propre canevas", () => {
    const script = canvasFrameScript(HOST)!;
    for (const forbidden of ["getImageData", "toDataURL", "toBlob", "readPixels", "crossOrigin", ".load(", ".play(", ".pause(", "currentTime", ".src =", "fetch(", "XMLHttpRequest", "WebSocket", "sendBeacon", "eval(", "innerHTML", "document.write", "cookie", "localStorage"]) {
      expect(script, forbidden).not.toContain(forbidden);
    }
    // Ses seuls destinataires : notre page hôte (origine exacte) depuis un cadre ; l'app depuis la page hôte ; les cadres du lecteur à leur origine exacte.
    expect(script).toContain("window.parent.postMessage(message, HOST)");
    expect(script).toContain("list[i].frame.contentWindow.postMessage(message, list[i].origin)");
    expect(script.match(/postMessage\(/g)).toHaveLength(3);
  });
});

describe("script du canevas : dans le cadre du lecteur", () => {
  it("« freeze » : canevas posé juste après la vidéo, à sa place et à sa taille, image arrêtée dessinée (contain), à l'échelle de l'écran ; « frozen » après la peinture, à notre seule origine", () => {
    const run = runScript();
    run.command("freeze", 7);
    const canvas = run.canvases[0]!;
    expect(canvas.width).toBe(900);
    expect(canvas.height).toBe(1500);
    expect(canvas.transforms).toEqual([[3, 0, 0, 3, 0, 0]]);
    // 720 × 1280 dans 300 × 500 (contain) : 281,25 × 500, centré.
    expect(canvas.draws[0]![0]).toBe(run.video);
    expect(canvas.draws[0]!.slice(1)).toEqual([9.375, 0, 281.25, 500]);
    expect(canvas.style.props).toMatchObject({ position: "absolute", left: "10px", top: "20px", width: "300px", height: "500px", "pointer-events": "none" });
    expect(canvas.attributes["aria-hidden"]).toBe("true");
    expect(run.parent.children).toEqual([run.video, canvas]);
    expect(run.toParent).toEqual([]);
    run.runTimeouts(120);
    expect(run.toParent).toEqual([{ message: { [CANVAS_MARK]: 1, type: "frozen", id: 7, reason: null }, target: HOST }]);
  });

  it("« release » retire le canevas ; sans « release », il se retire seul après 3 s", () => {
    const run = runScript();
    run.command("freeze");
    run.command("release");
    expect(run.parent.children).toEqual([run.video]);
    const alone = runScript();
    alone.command("freeze");
    expect(alone.parent.children).toHaveLength(2);
    alone.runTimeouts(CANVAS_HOLD_MS);
    expect(alone.parent.children).toEqual([alone.video]);
  });

  it("cover : l'image déborde et est coupée comme à l'écran", () => {
    const run = runScript({ objectFit: "cover" });
    run.command("freeze");
    const [, x, y, w, h] = run.canvases[0]!.draws[0]! as number[];
    expect(w).toBeCloseTo(300);
    expect(h).toBeCloseTo(533.33, 1);
    expect(x).toBeCloseTo(0);
    expect(y).toBeCloseTo(-16.67, 1);
  });

  it("carrousel (vraie page, 9 décembre) : la vidéo montrée est copiée, pas la voisine de même taille hors du cadre", () => {
    const run = runScript({ neighbour: { readyState: 0, box: { left: 400, top: 20, width: 300, height: 500 } } });
    run.command("freeze", 5);
    expect(run.canvases[0]!.draws[0]![0]).toBe(run.video);
    run.runTimeouts(120);
    expect(run.toParent).toEqual([{ message: { [CANVAS_MARK]: 1, type: "frozen", id: 5, reason: null }, target: HOST }]);
  });

  it("refusé, avec sa raison (rien n'est posé) : pas de vidéo, vidéo sans image décodée, pas de contexte, canevas mal placé", () => {
    for (const [options, reason] of [
      [{ video: null }, "no_video"],
      [{ video: { readyState: 1 } }, "not_ready"],
      [{ video: { videoWidth: 0 } }, "not_ready"],
      [{ noContext: true }, "no_context"],
      [{ misplaced: true }, "misplaced"],
    ] as [ScriptOptions, string][]) {
      const run = runScript(options);
      run.command("freeze", 3);
      expect(run.toParent, reason).toEqual([{ message: { [CANVAS_MARK]: 1, type: "failed", id: 3, reason }, target: HOST }]);
      expect(run.parent.children.filter((child) => child !== run.video), reason).toEqual([]);
    }
  });

  it("refusé : commande d'une autre fenêtre, d'une autre origine, sans marque, numéro illisible, type inconnu", () => {
    const run = runScript();
    run.send({ [CANVAS_MARK]: 1, type: "freeze", id: 1 }, {}, HOST);
    run.send({ [CANVAS_MARK]: 1, type: "freeze", id: 1 }, undefined, "https://autre.example");
    run.send({ type: "freeze", id: 1 });
    run.send({ [CANVAS_MARK]: 1, type: "freeze", id: -1 });
    run.send({ [CANVAS_MARK]: 1, type: "freeze", id: 1.5 });
    run.send({ [CANVAS_MARK]: 1, type: "play", id: 1 });
    run.send(JSON.stringify({ [CANVAS_MARK]: 1, type: "freeze", id: 1 }));
    expect(run.canvases).toEqual([]);
    expect(run.toParent).toEqual([]);
  });
});

describe("script du canevas : dans notre page hôte (relais)", () => {
  const PLAYER = "https://www.tiktok.com/player/v1/7312345678901234567?autoplay=1";

  it("commande de l'app (MessageEvent sans source) → transmise au seul cadre du lecteur, à son origine exacte ; sa réponse → l'app", () => {
    const run = runScript({ top: true, video: null, iframes: [{ src: PLAYER }, { src: "https://autre.example/cadre" }] });
    run.send(canvasCommand("freeze", 5), null, "");
    expect(run.iframeWindows[0]!.posted).toEqual([{ message: { [CANVAS_MARK]: 1, type: "freeze", id: 5 }, target: "https://www.tiktok.com" }]);
    expect(run.iframeWindows[1]!.posted).toEqual([]);
    run.send({ [CANVAS_MARK]: 1, type: "frozen", id: 5, reason: null }, run.iframeWindows[0]!.contentWindow, "https://www.tiktok.com");
    expect(run.toApp).toEqual([{ source: CANVAS_SOURCE, kind: "canvas", type: "frozen", id: 5, reason: null }]);
    expect(parseCanvasReply(JSON.stringify(run.toApp[0]))).toEqual({ type: "frozen", id: 5 });
    run.send(canvasCommand("release", 5), null, "");
    expect(run.iframeWindows[0]!.posted.at(-1)).toEqual({ message: { [CANVAS_MARK]: 1, type: "release", id: 5 }, target: "https://www.tiktok.com" });
  });

  it("refusé : une réponse d'un autre cadre, d'une autre origine, d'une autre demande ; une commande venue d'un cadre", () => {
    const run = runScript({ top: true, video: null, iframes: [{ src: PLAYER }] });
    run.send(canvasCommand("freeze", 5), null, "");
    run.send({ [CANVAS_MARK]: 1, type: "frozen", id: 5 }, {}, "https://www.tiktok.com");
    run.send({ [CANVAS_MARK]: 1, type: "frozen", id: 5 }, run.iframeWindows[0]!.contentWindow, "https://autre.example");
    run.send({ [CANVAS_MARK]: 1, type: "frozen", id: 4 }, run.iframeWindows[0]!.contentWindow, "https://www.tiktok.com");
    run.send(canvasCommand("freeze", 6), run.iframeWindows[0]!.contentWindow, "https://www.tiktok.com");
    expect(run.toApp).toEqual([]);
    expect(run.iframeWindows[0]!.posted).toHaveLength(1);
  });

  it("aucun cadre du lecteur : « no_frame » tout de suite ; tous les cadres refusent : la dernière raison", () => {
    const empty = runScript({ top: true, video: null, iframes: [] });
    empty.send(canvasCommand("freeze", 2), null, "");
    expect(empty.toApp).toEqual([{ source: CANVAS_SOURCE, kind: "canvas", type: "failed", id: 2, reason: "no_frame" }]);
    const two = runScript({ top: true, video: null, iframes: [{ src: PLAYER }, { src: "https://www.instagram.com/p/AbCdE12345/embed/" }] });
    two.send(canvasCommand("freeze", 3), null, "");
    two.send({ [CANVAS_MARK]: 1, type: "failed", id: 3, reason: "no_video" }, two.iframeWindows[0]!.contentWindow, "https://www.tiktok.com");
    expect(two.toApp).toEqual([]);
    two.send({ [CANVAS_MARK]: 1, type: "failed", id: 3, reason: "not_ready" }, two.iframeWindows[1]!.contentWindow, "https://www.instagram.com");
    expect(two.toApp).toEqual([{ source: CANVAS_SOURCE, kind: "canvas", type: "failed", id: 3, reason: "not_ready" }]);
  });

  it("développement (mire « même origine ») : une vidéo dans la page hôte elle-même est copiée sur place", () => {
    const run = runScript({ top: true, iframes: [] });
    run.send(canvasCommand("freeze", 8), null, "");
    expect(run.canvases).toHaveLength(1);
    run.runTimeouts(120);
    expect(run.toApp).toEqual([{ source: CANVAS_SOURCE, kind: "canvas", type: "frozen", id: 8, reason: null }]);
  });

  it("les raisons d'échec forment une liste fermée", () => {
    expect([...CANVAS_FAILURES]).toEqual(["no_frame", "no_video", "not_ready", "no_size", "no_context", "draw_failed", "misplaced", "unknown"]);
  });
});

// ---- Le Swift (non compilé ici) : ce que dit son source ----

const SWIFT = "modules/spotto-player-snapshot/ios/SpottoPlayerSnapshotModule.swift";

describe("module natif, fonction `capture` (build 9, lot 2) : source", () => {
  const swift = code(SWIFT);
  const between = (start: string, end: string) => swift.slice(swift.indexOf(start), swift.indexOf(end, swift.indexOf(start)));

  it("arguments : numéro de vue, zone (points), méthode, image posée précédente ; deux méthodes seulement (le canevas est un script de l'app)", () => {
    expect(swift).toContain('AsyncFunction("capture") { (viewTag: Int, rect: CaptureRect, method: String, replaces: String?, promise: Promise) in');
    expect(swift).toMatch(/struct CaptureRect: Record \{\s*@Field var x: Double = 0\s*@Field var y: Double = 0\s*@Field var width: Double = 0\s*@Field var height: Double = 0\s*\}/);
    const fn = between('AsyncFunction("capture")', 'AsyncFunction("freeze")');
    // Deux méthodes seulement : le redessin et l'instantané. Les mots qui suivent (build 10) ne changent que l'ordre
    // de la pause et de la prise ("live", "now", un délai d'essai) ou la taille de l'image ("full").
    expect(fn).toContain('var known = base == "redraw" || base == "snapshot"');
    expect([...fn.matchAll(/word == "([a-z]+)"/g)].map((match) => match[1])).toEqual(["live", "now", "full"]);
    expect(fn).toContain("guard known, !(live && now) else {");
    expect(fn).toContain("promise.reject(UnknownMethodException(method))");
    const take = between("private func takeImage(", "private func redraw(");
    expect(take).toContain('if base == "redraw" {');
    expect(take.match(/redraw\(webView|snapshotArea\(webView/g)).toHaveLength(2);
    // Par défaut, les médias de la vue web sont mis en pause AVANT la prise (une fois, pour les deux méthodes).
    // "now" (constat du 11 décembre : l'iPhone ne peint la vidéo qu'à l'arrêt, et TikTok dessine ses vidéos
    // suggérées juste après) : la pause est demandée et l'image prise sans en attendre la fin.
    expect(fn.match(/webView\.pauseAllMediaPlayback \{/g)).toHaveLength(1);
    expect(fn.match(/webView\.pauseAllMediaPlayback\(completionHandler: nil\)/g)).toHaveLength(1);
    expect(fn.indexOf("webView.pauseAllMediaPlayback(completionHandler: nil)")).toBeLessThan(fn.indexOf("DispatchQueue.main.asyncAfter"));
  });

  it("aucune prise si l'app n'est pas au premier plan (au départ, et quand l'image revient), ni si le lecteur n'est pas à l'écran", () => {
    const fn = between('AsyncFunction("capture")', "private func findWebView");
    expect(fn.indexOf("guard UIApplication.shared.applicationState == .active else {")).toBeLessThan(fn.indexOf("self.findWebView(viewTag: viewTag)"));
    expect(fn).toContain("guard webView.window != nil else {");
    expect(between("private func redraw(", "private func snapshotArea(")).toContain("guard UIApplication.shared.applicationState == .active else {");
    expect(between("private func snapshotArea(", "private func writeJPEG(")).toContain("guard UIApplication.shared.applicationState == .active else {");
    expect(swift).toContain("final class AppNotActiveException: Exception");
    expect(swift).toContain("final class PlayerNotVisibleException: Exception");
  });

  it("le redessin : createPDF sur la zone, première page rendue à l'échelle de l'écran (points × échelle), 1 600 px au plus, sur fond noir", () => {
    const redraw = between("private func redraw(", "private func snapshotArea(");
    expect(redraw).toContain("let configuration = WKPDFConfiguration()");
    expect(redraw).toContain("configuration.rect = area");
    expect(redraw).toContain("webView.createPDF(configuration: configuration) { result in");
    expect(redraw).toContain("guard let page = PDFDocument(data: data)?.page(at: 0) else {");
    expect(redraw).toContain("let box = page.bounds(for: .mediaBox)");
    expect(redraw).toContain("let longSide = min(max(area.width, area.height) * scale, maxSide)");
    // 1 600 px au plus, sauf "full" (image posée sur le lecteur, build 10) : tous les pixels de l'écran.
    expect(swift).toContain("let maxSide = full ? Self.fullSide : Self.maxSide");
    expect(swift).toContain("let quality = full ? Self.fullQuality : Self.quality");
    expect(redraw).toContain("format.scale = longSide / max(box.width, box.height)");
    expect(redraw).toContain("UIColor.black.setFill()");
    expect(swift).toContain("let scale = max(webView.traitCollection.displayScale, 1)");
    // L'instantané de la zone : largeur en points, après la mise à jour de l'écran.
    const snapshot = between("private func snapshotArea(", "private func writeJPEG(");
    expect(snapshot).toContain("configuration.afterScreenUpdates = true");
    expect(snapshot).toContain("configuration.snapshotWidth = NSNumber(value: Double(area.width))");
  });

  it("la zone : celle demandée, gardée dans la vue ; nulle → toute la vue", () => {
    const area = between("private func captureArea(", "private func ownedImage(");
    expect(area).toContain("guard rect.width > 0, rect.height > 0 else {\n    return bounds\n  }");
    expect(area).toContain("let area = asked.intersection(bounds)");
  });

  it("une seule image posée : l'ancienne n'est effacée qu'APRÈS l'écriture de la nouvelle, et seulement si c'est une image de ce module dans « lecteur-instantane/ »", () => {
    const owned = between("private func ownedImage(", "private func redraw(");
    expect(owned).toContain("guard let replaces, let url = URL(string: replaces), url.isFileURL else {");
    expect(owned).toContain("guard file.deletingLastPathComponent().standardizedFileURL.path == directory.standardizedFileURL.path else {");
    expect(owned).toContain("guard file.lastPathComponent.hasPrefix(SpottoPlayerSnapshotModule.filePrefix), file.pathExtension == \"jpg\" else {");
    expect(swift).toContain('static let filePrefix = "lecteur-instantane-"');
    const write = between("private func writeJPEG(", "private func firstWebView(");
    expect(write.indexOf("try data.write(to: file, options: .atomic)")).toBeLessThan(write.indexOf("try? FileManager.default.removeItem(at: previous)"));
    expect(write.indexOf("try? FileManager.default.removeItem(at: previous)")).toBeLessThan(write.indexOf("promise.resolve(file.absoluteString)"));
    expect(swift.match(/removeItem\(/g)).toHaveLength(1);
    expect(write).toContain('directory.appendingPathComponent("\\(SpottoPlayerSnapshotModule.filePrefix)\\(UUID().uuidString).jpg")');
    // `snapshot` (build 1, repli du build 6) ne remplace rien.
    expect(between('AsyncFunction("snapshot")', 'AsyncFunction("capture")')).toContain("replacing: nil");
  });

  it("aucun texte d'écran, aucune adresse, aucun script de page dans le Swift", () => {
    expect(swift).not.toMatch(/https?:\/\//);
    expect(swift).not.toMatch(/WKUserScript|addUserScript|evaluateJavaScript|callAsyncJavaScript/);
  });
});

describe("branchement (build 9) : l'interface est branchée dans l'écran du lecteur officiel, et nulle part ailleurs", () => {
  const SRC = join(MOBILE, "src");
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? files(path) : /\.(ts|tsx)$/.test(name) ? [path] : [];
    });
  const all = files(SRC).map((path) => ({ path: relative(SRC, path).split("\\").join("/"), source: readFileSync(path, "utf8") }));

  it("player-capture et player-canvas ne sont importés que par l'écran du lecteur officiel, son pilote, la route de développement (et entre eux)", () => {
    const users = all.filter(({ source }) => /from "(?:@\/lib|\.)\/player-(?:capture|canvas)"/.test(source)).map(({ path }) => path).sort();
    expect(users).toEqual(["app/(app)/dev/capture-essai.tsx", "components/official-spot.tsx", "lib/player-capture.ts", "lib/use-official-driver.ts"]);
    // L'écran du build 6 (site, Android, lien non reconnu) garde son instantané : il ne les importe pas.
    expect(all.find(({ path }) => path === "app/(app)/spot/lecteur.tsx")!.source).not.toMatch(/player-capture|player-canvas|captureFrame|captureChannel/);
  });

  it("EmbeddedPlayer : le canal du canevas reçoit le message APRÈS le filtre du pont, AVANT le lecteur ; absent, rien ne change", () => {
    const player = code("src/components/embedded-player.tsx");
    expect(player).toContain("captureChannel?: { receive(raw: string): boolean };");
    const filter = player.indexOf("if (!sameDocument(event.nativeEvent.url, p.baseUrl)) return;");
    const channel = player.indexOf("if (p.captureChannel?.receive(event.nativeEvent.data)) return;");
    const parse = player.indexOf("const message = parseHostMessage(event.nativeEvent.data);");
    expect(filter).toBeGreaterThan(-1);
    expect(filter).toBeLessThan(channel);
    expect(channel).toBeLessThan(parse);
  });

  it("route de développement : `__DEV__` faux → l'accueil ; iPhone seulement ; aucun lien n'y mène", () => {
    const route = read("src/app/(app)/dev/capture-essai.tsx");
    const body = route.slice(route.indexOf("export default function CaptureEssai() {"));
    expect(body.split("\n")[1]!.trim()).toBe('if (!__DEV__) return <Redirect href="/" />;');
    expect(body.split("\n")[2]!.trim()).toBe('if (Platform.OS !== "ios") return <Redirect href="/" />;');
    // Aucun lien dans le code (les commentaires peuvent la citer).
    const withoutComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(all.filter(({ path, source }) => withoutComments(source).includes("capture-essai") && !path.startsWith("app/(app)/dev/")).map(({ path }) => path)).toEqual([]);
    expect(existsSync(join(SRC, "app/(app)/dev/capture-essai.tsx"))).toBe(true);
  });

  it("aucun appel réseau dans la logique de capture (la route de développement demande seulement la carte d'Instagram à notre serveur)", () => {
    for (const path of ["src/lib/player-capture.ts", "src/lib/player-capture-rules.ts", "src/lib/player-canvas.ts"]) {
      const source = code(path);
      expect(source, path).not.toMatch(/\bfetch\(|XMLHttpRequest|from "\.\/api"|from "@\/lib\/api"|downloadFileAsync|expo-file-system/);
    }
    expect(code("src/lib/player-capture-rules.ts")).not.toMatch(/from "react-native"|from "expo/);
    expect(code("src/lib/player-canvas.ts")).not.toMatch(/from "react-native"|from "expo/);
  });
});

describe("statistique player_capture (catalogue fermé)", () => {
  it("propriétés de la liste seulement : plateforme du lien, méthode, issue, durée ; jamais l'image, l'adresse, l'instant, ni « platform »", () => {
    expect(ANALYTICS_EVENTS.player_capture).toEqual({
      link_platform: { kind: "enum", values: ["tiktok", "instagram"] },
      method: { kind: "enum", values: ["redraw", "canvas", "snapshot"] },
      outcome: { kind: "enum", values: ["ok", "blank", "blurry", "failed", "timeout"] },
      ms: { kind: "duration" },
    });
    expect(sanitizeProps("player_capture", { link_platform: "instagram", method: "canvas", outcome: "blurry", ms: 1_249, uri: "file:///x.jpg", seconds: 3.2, url: "https://www.instagram.com/reel/x/", platform: "ios" })).toEqual({
      link_platform: "instagram",
      method: "canvas",
      outcome: "blurry",
      ms: 1_200,
    });
    expect(sanitizeProps("player_capture", { method: "pdf", outcome: "needs_screenshot" })).toEqual({});
    const keys = Object.keys(ANALYTICS_EVENTS);
    expect(keys.indexOf("player_capture")).toBe(keys.indexOf("visual_capture_opened") + 1);
    expect(keys.slice(-1)).toEqual(["piece_gallery_swiped"]);
  });

  it("documentée dans STATISTIQUES.md (méthodes et issues)", () => {
    const doc = read("STATISTIQUES.md");
    const part = doc.slice(doc.indexOf("## L'image du lecteur officiel (build 9)"), doc.indexOf("## Les limites"));
    for (const word of ["`player_capture`", "`link_platform`", "`redraw`", "`canvas`", "`snapshot`", "`ok`", "`blank`", "`blurry`", "`failed`", "`timeout`", "`ms`"]) expect(part, word).toContain(word);
  });
});
