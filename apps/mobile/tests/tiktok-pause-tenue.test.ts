import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  HOLD_END_GAP_S,
  HOLD_PRIME_FIRST_MS,
  HOLD_RELEASE_AFTER_MS,
  HOLD_RELEASE_BACKSTOP_MS,
  HOLD_RELEASE_FADE_MS,
  HOLD_RESUME_LEAD_S,
  HOLD_STEP_BACKSTOP_MS,
  HOLD_STEP_SETTLE_MS,
  TIKTOK_PRIME_SEEK_WAIT_MS,
  TIKTOK_STILL_AFTER_PAUSE_MS,
  shownTime,
  tiktokRevealed,
  tiktokStart,
  tiktokStep,
  type TikTokCommand,
  type TikTokEvent,
  type TikTokState,
  type TikTokTimer,
} from "../src/lib/tiktok-official";
import type { HostMessage } from "../src/lib/player-state";

// Build 10, « pause tenue » : depuis sa mise à jour du 7 décembre 2026, le lecteur de TikTok dessine ses vidéos
// suggérées moins de 4 ms après tout arrêt (mesures sur iPhone du 12 décembre). La machine n'arrête donc plus jamais la
// vidéo par le message « pause » : elle demande au téléphone de figer (arrêt, image nette, vue figée, d'un seul geste).

const MOBILE = join(__dirname, "..");
const read = (...parts: string[]) => readFileSync(join(MOBILE, ...parts), "utf8");

const message = (value: HostMessage, now = 0): TikTokEvent => ({ type: "message", message: value, now });
const timerEvent = (name: TikTokTimer, now = 0): TikTokEvent => ({ type: "timer", name, now });
const frozen = (ok = true, held = true, now = 0): TikTokEvent => ({ type: "frozen", ok, held, now });

function run(start: TikTokState, events: readonly TikTokEvent[]): { state: TikTokState; commands: TikTokCommand[] } {
  let state = start;
  let commands: TikTokCommand[] = [];
  for (const event of events) {
    const step = tiktokStep(state, event);
    state = step.state;
    commands = step.commands;
  }
  return { state, commands };
}

/** Les commandes hors minuteries annulées (elles ne changent rien à ce que le lecteur reçoit). */
const sent = (commands: readonly TikTokCommand[]) => commands.filter((command) => command.kind !== "cancel");
const kinds = (commands: readonly TikTokCommand[]) => sent(commands).map((command) => (command.kind === "send" ? command.command : command.kind === "timer" ? `timer:${command.name}` : command.kind));
const sendsPause = (commands: readonly TikTokCommand[]) => commands.some((command) => command.kind === "send" && command.command === "pause");

/** Une vidéo tenue, prête : ouverte à `startAt`, figée, vue figée posée. */
function ready(startAt = 0): TikTokState {
  const start = tiktokStart({ kind: "video", startAt, hold: true }).state;
  return run(start, [
    message({ kind: "ready" }),
    message({ kind: "state", state: "playing" }, 1_000),
    message({ kind: "time", currentTime: startAt, duration: 20 }, 1_300),
    timerEvent("primeSeek", 1_400),
    frozen(true, true, 1_500),
  ]).state;
}

/** La même, en lecture depuis `at` (un temps reçu à `now`). */
function playingAt(at: number, now: number): TikTokState {
  return run(ready(at), [
    { type: "play", now: now - 2_000 },
    message({ kind: "state", state: "playing" }, now - 1_900),
    message({ kind: "time", currentTime: at, duration: 20 }, now),
  ]).state;
}

describe("pause tenue : seulement avec le module natif du build 10, seulement pour une vidéo", () => {
  it("sans `hold`, l'état de départ ne tient rien et la pause part par le message officiel (build 9)", () => {
    const start = tiktokStart({ kind: "video" }).state;
    expect(start.hold).toBe(false);
    const playing: TikTokState = { ...start, phase: "ready", playing: true };
    const step = tiktokStep(playing, { type: "pause", now: 0 });
    expect(step.commands).toEqual([
      { kind: "send", command: "pause" },
      { kind: "timer", name: "still", ms: TIKTOK_STILL_AFTER_PAUSE_MS },
    ]);
  });

  it("des photos ne sont jamais tenues, même avec le module", () => {
    expect(tiktokStart({ kind: "photos", hold: true }).state.hold).toBe(false);
    expect(tiktokStart({ kind: "video", hold: true }).state.hold).toBe(true);
  });
});

describe("pause tenue : l'ouverture", () => {
  it("à 0 : son coupé, la vidéo joue sous le voile, puis l'image est figée ; jamais de message « pause »", () => {
    const start = tiktokStart({ kind: "video", hold: true }).state;
    const first = run(start, [message({ kind: "ready" })]);
    expect(kinds(first.commands)).toEqual(["mute"]);
    const playing = tiktokStep(first.state, message({ kind: "state", state: "playing" }, 1_000));
    expect(sent(playing.commands)).toEqual([{ kind: "timer", name: "primeSeek", ms: HOLD_PRIME_FIRST_MS }]);
    expect(sendsPause(playing.commands)).toBe(false);
    const freezing = tiktokStep(playing.state, timerEvent("primeSeek", 1_350));
    expect(sent(freezing.commands)).toEqual([{ kind: "freeze" }]);
    expect(freezing.state.freezing).toBe("prime");
    expect(tiktokRevealed(freezing.state)).toBe(false);
    const done = tiktokStep(freezing.state, frozen(true, true, 1_450));
    expect(tiktokRevealed(done.state)).toBe(true);
    expect(done.state).toMatchObject({ phase: "ready", playing: false, held: true, freezing: null, still: 0 });
    expect(sendsPause(done.commands)).toBe(false);
  });

  it("à un instant voulu : un saut immédiat, la lecture continue, puis l'image est figée dès qu'un temps proche arrive", () => {
    const start = tiktokStart({ kind: "video", startAt: 5, hold: true }).state;
    const playing = run(start, [message({ kind: "ready" }), message({ kind: "state", state: "playing" }, 1_000)]);
    expect(sent(playing.commands)).toEqual([
      { kind: "seekNow", seconds: 5 },
      { kind: "timer", name: "primeSeek", ms: TIKTOK_PRIME_SEEK_WAIT_MS },
    ]);
    // Une lecture annoncée pendant le saut n'est pas remise en pause.
    expect(tiktokStep(playing.state, message({ kind: "state", state: "playing" }, 1_100)).commands).toEqual([]);
    const near = tiktokStep(playing.state, message({ kind: "time", currentTime: 5.1, duration: 20 }, 1_300));
    expect(sent(near.commands)).toEqual([{ kind: "freeze" }]);
    const done = tiktokStep(near.state, frozen(true, true, 1_400));
    expect(done.state.phase).toBe("ready");
    expect(done.state.currentTime).toBeGreaterThanOrEqual(5);
    expect(done.state.currentTime).toBeLessThanOrEqual(5.6);
  });

  it("le téléphone n'a pas pu figer : la fin d'amorçage du build 9 (pause, prête, un arrêt confirmé)", () => {
    const start = tiktokStart({ kind: "video", hold: true }).state;
    const freezing = run(start, [message({ kind: "ready" }), message({ kind: "state", state: "playing" }, 1_000), timerEvent("primeSeek", 1_350)]);
    const done = tiktokStep(freezing.state, frozen(false, false, 1_400));
    expect(done.state).toMatchObject({ phase: "ready", playing: false, held: false, still: 1 });
    expect(sendsPause(done.commands)).toBe(true);
  });
});

describe("pause tenue : la pause", () => {
  it("le temps montré est estimé entre deux annonces (toutes les 0,5 s), borné par la durée", () => {
    const state = playingAt(3, 10_000);
    expect(shownTime(state, 10_000)).toBe(3);
    expect(shownTime(state, 10_300)).toBeCloseTo(3.3, 5);
    expect(shownTime(state, 99_000)).toBeCloseTo(4, 5);
    expect(shownTime({ ...state, currentTime: 19.8 }, 10_900)).toBe(20);
    expect(shownTime({ ...state, playing: false }, 10_300)).toBe(3);
  });

  it("jamais le message « pause » : le téléphone fige ; l'instant figé est l'instant estimé ; aucun arrêt confirmé de plus", () => {
    const state = playingAt(3, 10_000);
    const step = tiktokStep(state, { type: "pause", now: 10_300 });
    expect(sent(step.commands)).toEqual([{ kind: "freeze" }]);
    expect(sendsPause(step.commands)).toBe(false);
    expect(step.state).toMatchObject({ playing: false, freezing: "pause" });
    expect(step.state.currentTime).toBeCloseTo(3.3, 5);
    const done = tiktokStep(step.state, frozen(true, true, 10_400));
    expect(done.state).toMatchObject({ held: true, freezing: null, playing: false, still: state.still });
    expect(sent(done.commands)).toEqual([]);
    // Le lecteur annonce ensuite son arrêt : rien à faire, aucun arrêt confirmé par minuterie.
    expect(tiktokStep(done.state, message({ kind: "state", state: "paused" }, 10_410)).commands).toEqual([]);
  });

  it("le téléphone n'a pas pu figer (app en retrait) : la pause du build 9 et son arrêt confirmé", () => {
    const step = tiktokStep(playingAt(3, 10_000), { type: "pause", now: 10_300 });
    const done = tiktokStep(step.state, frozen(false, false, 10_310));
    expect(done.state).toMatchObject({ held: false, freezing: null, playing: false });
    expect(sent(done.commands)).toEqual([
      { kind: "send", command: "pause" },
      { kind: "timer", name: "still", ms: TIKTOK_STILL_AFTER_PAUSE_MS },
    ]);
  });

  it("app en retrait (capture d'écran d'iOS) : la vue figée est posée sans arrêt du téléphone ; la pause du build 9 part dessous, et la reprise la relâche", () => {
    const step = tiktokStep(playingAt(3, 10_000), { type: "pause", now: 10_300 });
    const done = tiktokStep(step.state, frozen(false, true, 10_310));
    expect(done.state).toMatchObject({ held: true, freezing: null, playing: false });
    expect(sendsPause(done.commands)).toBe(true);
    const resumed = tiktokStep(done.state, { type: "play", now: 12_000 });
    expect(kinds(resumed.commands)).toEqual(["seekNow", "play", "timer:holdRelease"]);
    expect(sent(tiktokStep(resumed.state, message({ kind: "state", state: "playing" }, 12_080)).commands)).toEqual([{ kind: "release", afterMs: HOLD_RELEASE_AFTER_MS, fadeMs: HOLD_RELEASE_FADE_MS }]);
  });

  it("le temps du lecteur n'est plus suivi une fois figé (l'instant montré reste celui de l'image)", () => {
    const step = run(playingAt(3, 10_000), [{ type: "pause", now: 10_300 }, frozen(true, true, 10_400), message({ kind: "time", currentTime: 3.6, duration: 20 }, 10_500)]);
    expect(step.state.currentTime).toBeCloseTo(3.3, 5);
  });
});

describe("pause tenue : la reprise", () => {
  it("un saut un rien avant l'image, la lecture, et la vue figée part quand le lecteur annonce qu'il joue", () => {
    const paused = run(playingAt(3, 10_000), [{ type: "pause", now: 10_300 }, frozen(true, true, 10_400)]).state;
    const resumed = tiktokStep(paused, { type: "play", now: 12_000 });
    expect(sent(resumed.commands)).toEqual([
      { kind: "seekNow", seconds: Math.max(0, paused.currentTime - HOLD_RESUME_LEAD_S) },
      { kind: "send", command: "play" },
      { kind: "timer", name: "holdRelease", ms: HOLD_RELEASE_BACKSTOP_MS },
    ]);
    expect(resumed.state).toMatchObject({ playing: true, held: true });
    const announced = tiktokStep(resumed.state, message({ kind: "state", state: "playing" }, 12_080));
    expect(sent(announced.commands)).toEqual([{ kind: "release", afterMs: HOLD_RELEASE_AFTER_MS, fadeMs: HOLD_RELEASE_FADE_MS }]);
    expect(announced.state.held).toBe(false);
    // Une seconde annonce ne relâche pas deux fois.
    expect(tiktokStep(announced.state, message({ kind: "state", state: "playing" }, 12_200)).commands).toEqual([]);
  });

  it("sans annonce du lecteur, la vue figée part quand même après le délai", () => {
    const paused = run(playingAt(3, 10_000), [{ type: "pause", now: 10_300 }, frozen(true, true, 10_400)]).state;
    const resumed = tiktokStep(paused, { type: "play", now: 12_000 });
    const late = tiktokStep(resumed.state, timerEvent("holdRelease", 13_200));
    expect(sent(late.commands)).toEqual([{ kind: "release", afterMs: HOLD_RELEASE_AFTER_MS, fadeMs: HOLD_RELEASE_FADE_MS }]);
    expect(late.state.held).toBe(false);
  });

  it("la première lecture rouvre le son coupé par l'ouverture ; l'état de passage « en pause » juste après est ignoré", () => {
    const state = ready(0);
    const resumed = tiktokStep(state, { type: "play", now: 5_000 });
    expect(kinds(resumed.commands)).toEqual(["seekNow", "unMute", "play", "timer:holdRelease"]);
    expect(tiktokStep(resumed.state, message({ kind: "state", state: "paused" }, 5_050)).commands).toEqual([]);
  });

  it("lecture redemandée pendant que l'image se fige : la vue figée repart dès la réponse du téléphone", () => {
    const freezing = tiktokStep(playingAt(3, 10_000), { type: "pause", now: 10_300 }).state;
    const resumed = tiktokStep(freezing, { type: "play", now: 10_350 });
    expect(resumed.state).toMatchObject({ playing: true, freezing: "pause" });
    expect(kinds(resumed.commands)).toEqual(["seekNow", "play"]);
    const done = tiktokStep(resumed.state, frozen(true, true, 10_420));
    expect(sent(done.commands)).toEqual([{ kind: "release", afterMs: HOLD_RELEASE_AFTER_MS, fadeMs: HOLD_RELEASE_FADE_MS }]);
    expect(done.state).toMatchObject({ playing: true, held: false, freezing: null });
  });

  it("pause, lecture, pause coup sur coup : une nouvelle image est prise dès la réponse de la première", () => {
    const freezing = tiktokStep(playingAt(3, 10_000), { type: "pause", now: 10_300 }).state;
    const again = run(freezing, [{ type: "play", now: 10_340 }, { type: "pause", now: 10_380 }]);
    expect(again.state).toMatchObject({ playing: false, freezing: "pause" });
    expect(again.state.stepAgain).not.toBeNull();
    expect(sent(again.commands)).toEqual([]);
    const done = tiktokStep(again.state, frozen(true, true, 10_420));
    expect(kinds(done.commands)).toEqual(["mute", "seekNow", "play", "timer:stepBackstop"]);
    expect(done.state).toMatchObject({ stepping: true, stepAgain: null });
  });
});

describe("pause tenue : un pas ou un glissé en pause", () => {
  const paused = () => run(playingAt(3, 10_000), [{ type: "pause", now: 10_300 }, frozen(true, true, 10_400)]).state;

  it("son coupé, saut immédiat, courte lecture sous la vue figée ; l'image est figée 120 ms après « lecture » ; le son revient", () => {
    const step = tiktokStep({ ...paused(), muted: false }, { type: "seek", seconds: 3.4, now: 11_000 });
    expect(sent(step.commands)).toEqual([
      { kind: "send", command: "mute" },
      { kind: "seekNow", seconds: 3.4 },
      { kind: "send", command: "play" },
      { kind: "timer", name: "stepBackstop", ms: HOLD_STEP_BACKSTOP_MS },
    ]);
    expect(step.state).toMatchObject({ stepping: true, stepMuted: true, playing: false, currentTime: 3.4 });
    // L'annonce « son coupé » de ce pas n'est pas montrée.
    expect(tiktokStep(step.state, message({ kind: "muted", muted: true }, 11_010)).state.muted).toBe(false);
    const announced = tiktokStep(step.state, message({ kind: "state", state: "playing" }, 11_060));
    expect(sent(announced.commands)).toEqual([{ kind: "timer", name: "stepFreeze", ms: HOLD_STEP_SETTLE_MS }]);
    expect(sendsPause(announced.commands)).toBe(false);
    const freezing = tiktokStep(announced.state, timerEvent("stepFreeze", 11_180));
    expect(sent(freezing.commands)).toEqual([{ kind: "freeze" }]);
    const done = tiktokStep(freezing.state, frozen(true, true, 11_280));
    expect(sent(done.commands)).toEqual([{ kind: "send", command: "unMute" }]);
    expect(done.state).toMatchObject({ stepping: false, stepMuted: false, held: true, playing: false, currentTime: 3.4 });
  });

  it("le son déjà coupé par le membre n'est ni coupé ni rouvert", () => {
    const step = tiktokStep({ ...paused(), muted: true }, { type: "seek", seconds: 3.4, now: 11_000 });
    expect(kinds(step.commands)).toEqual(["seekNow", "play", "timer:stepBackstop"]);
    const done = run(step.state, [message({ kind: "state", state: "playing" }, 11_060), timerEvent("stepFreeze", 11_180), frozen(true, true, 11_280)]);
    expect(sent(done.commands)).toEqual([]);
    expect(done.state.muted).toBe(true);
  });

  it("sans annonce du lecteur, l'image est figée quand même après le délai", () => {
    const step = tiktokStep(paused(), { type: "seek", seconds: 3.4, now: 11_000 });
    expect(sent(tiktokStep(step.state, timerEvent("stepBackstop", 12_000)).commands)).toEqual([{ kind: "freeze" }]);
  });

  it("un glissé : le saut suivant pendant la courte lecture part sans relancer la lecture ; pendant qu'une image se fige, il attend sa réponse", () => {
    const first = run({ ...paused(), muted: true }, [{ type: "seek", seconds: 4, now: 11_000 }, message({ kind: "state", state: "playing" }, 11_060)]).state;
    const second = tiktokStep(first, { type: "seek", seconds: 4.5, now: 11_100 });
    expect(kinds(second.commands)).toEqual(["seekNow", "timer:stepFreeze", "timer:stepBackstop"]);
    const freezing = tiktokStep(second.state, timerEvent("stepFreeze", 11_260));
    const third = tiktokStep(freezing.state, { type: "seek", seconds: 5, now: 11_300 });
    expect(sent(third.commands)).toEqual([]);
    expect(third.state).toMatchObject({ stepAgain: 5, currentTime: 5 });
    const done = tiktokStep(third.state, frozen(true, true, 11_360));
    expect(kinds(done.commands)).toEqual(["seekNow", "play", "timer:stepBackstop"]);
    expect(done.state).toMatchObject({ stepping: true, stepAgain: null, seekTarget: 5 });
  });

  it("la fin d'un glissé ne lance aucune minuterie d'arrêt (l'image vient du pas) ; en lecture, un saut reste un saut", () => {
    expect(tiktokStep(paused(), { type: "settle", seconds: 3.4, now: 11_000 }).commands).toEqual([]);
    const playing = playingAt(3, 10_000);
    const seek = tiktokStep(playing, { type: "seek", seconds: 8, now: 10_100 });
    expect(sent(seek.commands)).toEqual([{ kind: "seek", seconds: 8 }]);
    expect(seek.state.playing).toBe(true);
  });

  it("l'écran n'a pas d'image pour cet arrêt : une courte lecture en reprend une propre, une seule à la fois", () => {
    const state = { ...paused(), held: false };
    const refresh = tiktokStep(state, { type: "refresh", now: 11_000 });
    expect(kinds(refresh.commands)).toContain("seekNow");
    expect(refresh.state.stepping).toBe(true);
    expect(tiktokStep(refresh.state, { type: "refresh", now: 11_050 }).commands).toEqual([]);
    expect(tiktokStep(playingAt(3, 10_000), { type: "refresh", now: 10_100 }).commands).toEqual([]);
  });
});

describe("pause tenue : la fin de la vidéo et les arrêts non demandés", () => {
  it("la vidéo est figée juste avant sa fin (l'écran de fin de TikTok n'apparaît pas) ; Lecture repart de 0", () => {
    const state = playingAt(3, 10_000);
    const timed = tiktokStep(state, message({ kind: "time", currentTime: 19, duration: 20 }, 26_000));
    expect(sent(timed.commands)).toEqual([{ kind: "timer", name: "end", ms: Math.round((20 - HOLD_END_GAP_S - 19) * 1000) }]);
    const end = tiktokStep(timed.state, timerEvent("end", 26_700));
    expect(sent(end.commands)).toEqual([{ kind: "freeze" }]);
    expect(end.state).toMatchObject({ playing: false, ended: true, freezing: "end" });
    expect(end.state.currentTime).toBeCloseTo(20 - HOLD_END_GAP_S, 5);
    const done = tiktokStep(end.state, frozen(true, true, 26_800));
    const again = tiktokStep(done.state, { type: "play", now: 30_000 });
    expect(kinds(again.commands)).toEqual(["seekNow", "play", "timer:holdRelease"]);
    expect(again.commands).toContainEqual({ kind: "seekNow", seconds: 0 });
    expect(again.state).toMatchObject({ currentTime: 0, ended: false });
  });

  it("un temps déjà dans la marge de fin fige tout de suite ; une pause annule la minuterie de fin", () => {
    const state = playingAt(3, 10_000);
    expect(sent(tiktokStep(state, message({ kind: "time", currentTime: 19.8, duration: 20 }, 26_800)).commands)).toEqual([{ kind: "freeze" }]);
    const timed = tiktokStep(state, message({ kind: "time", currentTime: 19, duration: 20 }, 26_000));
    const paused = tiktokStep(timed.state, { type: "pause", now: 26_100 });
    expect(paused.commands).toContainEqual({ kind: "cancel", name: "end" });
    expect(tiktokStep(paused.state, timerEvent("end", 26_700)).commands).toEqual([]);
  });

  it("la fin atteinte quand même, ou un arrêt que nous n'avons pas demandé : une image propre est reprise par une courte lecture", () => {
    const state = playingAt(3, 10_000);
    const ended = tiktokStep(state, message({ kind: "state", state: "ended" }, 27_000));
    expect(kinds(ended.commands)).toEqual(["mute", "seekNow", "play", "timer:stepBackstop"]);
    expect(ended.state).toMatchObject({ playing: false, ended: true, stepping: true });
    expect(sendsPause(ended.commands)).toBe(false);
    const stopped = tiktokStep(state, message({ kind: "state", state: "paused" }, 12_000));
    expect(kinds(stopped.commands)).toEqual(["mute", "seekNow", "play", "timer:stepBackstop"]);
    expect(stopped.state).toMatchObject({ playing: false, stepping: true });
  });

  it("un rechargement de la page oublie tout ce qui était tenu", () => {
    const paused = run(playingAt(3, 10_000), [{ type: "pause", now: 10_300 }, frozen(true, true, 10_400)]).state;
    const reloaded = tiktokStep(paused, { type: "crash" });
    expect(reloaded.state).toMatchObject({ held: false, freezing: null, stepping: false, stepMuted: false, stepAgain: null, hold: true });
  });
});

describe("pause tenue : le crochet et l'écran", () => {
  const hook = read("src", "lib", "use-tiktok-official.ts");
  const screen = read("src", "components", "official-spot.tsx");
  const driver = read("src", "lib", "use-official-driver.ts");
  const capture = read("src", "lib", "player-capture.ts");

  it("le crochet : le saut immédiat sort de la file ; figer annule un retrait en attente ; un échec retire toute vue figée", () => {
    expect(hook).toContain('case "seekNow":');
    expect(hook).toMatch(/case "seekNow":[\s\S]{0,260}scheduler\.cancel\(\);\s*post\(seekCommand\(command\.seconds\)\);/);
    const freeze = hook.slice(hook.indexOf('case "freeze": {'), hook.indexOf('case "release": {'));
    expect(freeze.indexOf("clearTimeout(releaseTimer.current)")).toBeGreaterThan(0);
    expect(freeze.indexOf("clearTimeout(releaseTimer.current)")).toBeLessThan(freeze.indexOf("current.freeze()"));
    expect(freeze).toContain("if (!ok && !held) holder.current?.release(0);");
    expect(freeze).toContain('dispatchRef.current({ type: "frozen", ok, held, now: Date.now() });');
    expect(hook).toContain("hold: input.hold === true");
    expect(hook).toContain('holds: state.hold && state.kind === "video",');
  });

  it("le pilote : la pause tenue seulement si l'app installée porte le module natif ; Instagram ne tient rien", () => {
    expect(driver).toContain("hold: freezeAvailable()");
    expect(driver).toContain("holds: hook.holds,");
    expect(driver).toContain("holds: false,");
    expect(capture).toContain("return playerFreezeAvailable();");
  });

  it("l'écran : il fournit de quoi figer et relâcher ; l'image figée devient l'image posée ; plus aucune prise après l'arrêt", () => {
    expect(screen).toContain("const tenu = hook.holds && canPlay;");
    expect(screen).toContain("const result = await freezeFrame({ viewRef: playerRef, platform }, capturer);");
    expect(screen).toContain("setHolder({ freeze: freezeHeld, release: (fadeMs) => releaseHeldFrame(playerRef, fadeMs) });");
    expect(screen).toContain("return () => setHolder(null);");
    // App en retrait : aucune image, mais la vue figée est posée quand même (elle cache la pause du build 9).
    expect(screen).toContain("if (!captureAllowed({ appState: AppState.currentState, focused: focusedRef.current })) return { ok: false, held: await holdFrame(playerRef) };");
    expect(screen).toContain('if (result.error === "inactive") return { ok: false, held: await holdFrame(playerRef) };');
    expect(read("modules", "spotto-player-snapshot", "ios", "SpottoPlayerSnapshotModule.swift")).toContain("guard UIApplication.shared.applicationState != .background,");
    // Dans la prise : pause tenue → la machine reprend une image (jamais le redessin après l'arrêt).
    const captureNow = screen.slice(screen.indexOf("const captureNow = useCallback("), screen.indexOf("// À chaque arrêt confirmé"));
    expect(captureNow.indexOf("if (tenu) {")).toBeGreaterThan(0);
    expect(captureNow.indexOf("if (tenu) {")).toBeLessThan(captureNow.indexOf("captureFrame("));
    expect(captureNow).toMatch(/if \(tenu\) \{[\s\S]{0,260}refresh\(\);\s*return waitForPosed\(\);/);
  });

  it("le preneur d'images : la pause en un seul geste compte comme le redessin, en pleine résolution", () => {
    const freeze = capture.slice(capture.indexOf("export async function freezeFrame("), capture.indexOf("export function releaseHeldFrame("));
    expect(freeze).toContain('method: "redraw",');
    expect(freeze).toContain("full: true");
    expect(freeze).toContain("if (error instanceof FreezeError) held = error.held;");
    expect(freeze).toContain('captures: [frozen] });');
  });
});
