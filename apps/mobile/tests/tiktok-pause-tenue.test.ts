import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  HOLD_CLEAR_AFTER_PLAYING_MS,
  HOLD_CLEAR_AFTER_PLAY_MS,
  HOLD_END_GAP_S,
  HOLD_PRIME_FIRST_MS,
  HOLD_QUIET_AFTER_MS,
  HOLD_RELEASE_AFTER_MS,
  HOLD_RELEASE_BACKSTOP_MS,
  HOLD_RELEASE_FADE_MS,
  HOLD_SOUND_AFTER_MS,
  HOLD_SOUND_AWAKE_MS,
  HOLD_STEP_BACKSTOP_MS,
  HOLD_STEP_SETTLE_MS,
  TIKTOK_PAUSED_PICTURE_SCALE,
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
import { OVERLAY_LIMITS, frameLuma, redrawCarriesOverlay, type HostMessage } from "../src/lib/player-state";
import { zoneAboutCentre } from "../src/lib/zoom-view";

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
    // La vue figée est partie : le son, coupé le temps de la reprise, est revenu avec l'image.
    timerEvent("resumeSound", now - 1_750),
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
    // Retour du build 14 (grésillement à la reprise) : le son se coupera un instant après l'arrêt, sous la vue figée.
    expect(sent(done.commands)).toEqual([{ kind: "timer", name: "quietPause", ms: HOLD_QUIET_AFTER_MS }]);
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
    expect(kinds(resumed.commands)).toEqual(["mute", "play", "timer:holdRelease"]);
    expect(sent(tiktokStep(resumed.state, message({ kind: "state", state: "playing" }, 12_080)).commands)).toEqual([{ kind: "release", afterMs: HOLD_RELEASE_AFTER_MS, fadeMs: HOLD_RELEASE_FADE_MS }, { kind: "timer", name: "resumeSound", ms: HOLD_SOUND_AFTER_MS }]);
  });

  it("le temps du lecteur n'est plus suivi une fois figé (l'instant montré reste celui de l'image)", () => {
    const step = run(playingAt(3, 10_000), [{ type: "pause", now: 10_300 }, frozen(true, true, 10_400), message({ kind: "time", currentTime: 3.6, duration: 20 }, 10_500)]);
    expect(step.state.currentTime).toBeCloseTo(3.3, 5);
  });
});

describe("pause tenue : la reprise", () => {
  it("la vidéo repart de l'image figée, sans aucun saut ; le son revient quand la vue figée a fini de partir", () => {
    const paused = run(playingAt(3, 10_000), [{ type: "pause", now: 10_300 }, frozen(true, true, 10_400)]).state;
    const resumed = tiktokStep(paused, { type: "play", now: 12_000 });
    // Retour du fondateur (enregistrement du 13 décembre 2026, 23:28, « pas assez fluide ») : le recul de 0,15 s
    // ramenait la vidéo de 0,15 à 0,45 s en arrière à chaque reprise, puis la rejouait. Arrêtée par le téléphone, elle
    // est déjà à l'image figée : aucun saut.
    // Enregistrement de 23:42 (« un sursaut, une coupure et le son revient ») : sans son coupé, l'iPhone fait entendre
    // 0,1 s, coupe 0,25 s, puis reprend. Le son reste coupé sous la vue figée et revient quand elle est partie.
    expect(sent(resumed.commands)).toEqual([
      { kind: "send", command: "mute" },
      { kind: "send", command: "play" },
      { kind: "timer", name: "holdRelease", ms: HOLD_RELEASE_BACKSTOP_MS },
    ]);
    expect(resumed.commands.some((command) => command.kind === "seekNow" || command.kind === "seek")).toBe(false);
    expect(resumed.state).toMatchObject({ playing: true, held: true, stepMuted: true, muted: false });
    const announced = tiktokStep(resumed.state, message({ kind: "state", state: "playing" }, 12_080));
    expect(sent(announced.commands)).toEqual([{ kind: "release", afterMs: HOLD_RELEASE_AFTER_MS, fadeMs: HOLD_RELEASE_FADE_MS }, { kind: "timer", name: "resumeSound", ms: HOLD_SOUND_AFTER_MS }]);
    // Enregistrement du 14 décembre, 00:06 : la vue figée part dès l'annonce (la vidéo ne doit pas avancer dessous) ;
    // le son revient juste après, la vidéo ayant démarré sans lui.
    expect([HOLD_RELEASE_AFTER_MS, HOLD_RELEASE_FADE_MS, HOLD_SOUND_AFTER_MS]).toEqual([30, 70, 150]);
    expect(announced.state.held).toBe(false);
    const heard = tiktokStep(announced.state, timerEvent("resumeSound", 12_370));
    expect(sent(heard.commands)).toEqual([{ kind: "send", command: "unMute" }]);
    expect(heard.state.stepMuted).toBe(false);
    // Une seconde annonce ne relâche pas deux fois ; le son ne revient qu'une fois.
    expect(tiktokStep(heard.state, message({ kind: "state", state: "playing" }, 12_400)).commands).toEqual([]);
    expect(tiktokStep(heard.state, timerEvent("resumeSound", 12_500)).commands).toEqual([]);
  });

  it("le son coupé par le membre reste coupé à la reprise ; son choix pendant la reprise l'emporte", () => {
    const paused = run(playingAt(3, 10_000), [{ type: "sound" }, { type: "pause", now: 10_300 }, frozen(true, true, 10_400)]).state;
    expect(paused.muted).toBe(true);
    const resumed = tiktokStep(paused, { type: "play", now: 12_000 });
    expect(kinds(resumed.commands)).toEqual(["play", "timer:holdRelease"]);
    expect(sent(tiktokStep(resumed.state, message({ kind: "state", state: "playing" }, 12_080)).commands)).toEqual([{ kind: "release", afterMs: HOLD_RELEASE_AFTER_MS, fadeMs: HOLD_RELEASE_FADE_MS }]);
    // Avec le son : il le coupe pendant la reprise ; la minuterie ne le rouvre pas.
    const withSound = run(playingAt(3, 10_000), [{ type: "pause", now: 10_300 }, frozen(true, true, 10_400), { type: "play", now: 12_000 }, { type: "sound" }]);
    expect(withSound.state).toMatchObject({ muted: true, stepMuted: false });
    expect(sent(tiktokStep(withSound.state, timerEvent("resumeSound", 12_230)).commands)).toEqual([]);
  });

  it("une pause pendant la reprise : la minuterie du son ne le rouvre pas sur une vidéo arrêtée ; il revient avec l'image figée", () => {
    const paused = run(playingAt(3, 10_000), [{ type: "pause", now: 10_300 }, frozen(true, true, 10_400)]).state;
    const again = run(paused, [{ type: "play", now: 12_000 }, message({ kind: "state", state: "playing" }, 12_080), { type: "pause", now: 12_120 }]);
    expect(again.state).toMatchObject({ playing: false, freezing: "pause", stepMuted: true });
    expect(tiktokStep(again.state, timerEvent("resumeSound", 12_370)).commands).toEqual([]);
    expect(sent(tiktokStep(again.state, frozen(true, true, 12_800)).commands)).toEqual([{ kind: "send", command: "unMute" }, { kind: "timer", name: "quietPause", ms: HOLD_QUIET_AFTER_MS }]);
  });

  it("retour du build 14 (grésillement) : le son se coupe 200 ms après l'arrêt ; la reprise n'envoie plus que « lecture », et le son revient 150 ms après", () => {
    expect(HOLD_QUIET_AFTER_MS).toBe(200);
    const paused = run(playingAt(3, 10_000), [{ type: "pause", now: 10_300 }, frozen(true, true, 10_400)]).state;
    const quiet = tiktokStep(paused, timerEvent("quietPause", 10_600));
    expect(sent(quiet.commands)).toEqual([{ kind: "send", command: "mute" }]);
    // Le bouton du son ne bouge pas : le son du membre est toujours voulu, même quand le lecteur annonce « coupé ».
    expect(tiktokStep(quiet.state, message({ kind: "muted", muted: true }, 10_610)).state.muted).toBe(false);
    const resumed = tiktokStep(quiet.state, { type: "play", now: 12_000 });
    expect(sent(resumed.commands)).toEqual([
      { kind: "send", command: "play" },
      { kind: "timer", name: "holdRelease", ms: HOLD_RELEASE_BACKSTOP_MS },
    ]);
    const announced = tiktokStep(resumed.state, message({ kind: "state", state: "playing" }, 12_080));
    // Le moteur du son tourne déjà : le son revient avec l'image, pas 0,15 s après elle.
    expect(sent(announced.commands)).toEqual([{ kind: "release", afterMs: HOLD_RELEASE_AFTER_MS, fadeMs: HOLD_RELEASE_FADE_MS }, { kind: "timer", name: "resumeSound", ms: HOLD_SOUND_AWAKE_MS }]);
    expect(HOLD_SOUND_AWAKE_MS).toBe(HOLD_RELEASE_AFTER_MS);
    expect(sent(tiktokStep(announced.state, timerEvent("resumeSound", 12_230)).commands)).toEqual([{ kind: "send", command: "unMute" }]);
  });

  it("le son n'est jamais coupé en retard : vidéo déjà relancée, pas en cours, son coupé par le membre, son rouvert en pause", () => {
    const paused = run(playingAt(3, 10_000), [{ type: "pause", now: 10_300 }, frozen(true, true, 10_400)]).state;
    const late = timerEvent("quietPause", 10_600);
    // Relancée avant : la reprise a coupé le son elle-même, comme avant ; la minuterie n'ajoute rien.
    const resumed = tiktokStep(paused, { type: "play", now: 10_500 });
    expect(kinds(resumed.commands)).toEqual(["mute", "play", "timer:holdRelease"]);
    expect(tiktokStep(resumed.state, late).commands).toEqual([]);
    // Et le son revient alors au délai d'avant.
    expect(sent(tiktokStep(resumed.state, message({ kind: "state", state: "playing" }, 10_560)).commands)).toContainEqual({ kind: "timer", name: "resumeSound", ms: HOLD_SOUND_AFTER_MS });
    const playing = run(resumed.state, [message({ kind: "state", state: "playing" }, 10_560), timerEvent("resumeSound", 10_710)]).state;
    expect(tiktokStep(playing, late).commands).toEqual([]);
    // Un pas en cours : rien ; son image figée, la minuterie repart.
    const stepping = tiktokStep(paused, { type: "seek", seconds: 3.4, now: 10_500 });
    expect(tiktokStep(stepping.state, late).commands).toEqual([]);
    // Coupé par le membre : jamais de minuterie ; coupé puis rouvert pendant la pause : la reprise fait comme avant.
    const silent = run(playingAt(3, 10_000), [{ type: "sound" }, { type: "pause", now: 10_300 }]).state;
    expect(sent(tiktokStep(silent, frozen(true, true, 10_400)).commands)).toEqual([]);
    const quiet = tiktokStep(paused, late).state;
    const cut = tiktokStep(quiet, { type: "sound" });
    expect(cut.state).toMatchObject({ muted: true, stepMuted: false });
    const back = tiktokStep(cut.state, { type: "sound" });
    expect(sent(back.commands)).toEqual([{ kind: "send", command: "unMute" }]);
    expect(kinds(tiktokStep(back.state, { type: "play", now: 12_000 }).commands)).toEqual(["mute", "play", "timer:holdRelease"]);
  });

  it("sans annonce du lecteur, la vue figée part quand même après le délai", () => {
    const paused = run(playingAt(3, 10_000), [{ type: "pause", now: 10_300 }, frozen(true, true, 10_400)]).state;
    const resumed = tiktokStep(paused, { type: "play", now: 12_000 });
    const late = tiktokStep(resumed.state, timerEvent("holdRelease", 13_200));
    expect(sent(late.commands)).toEqual([{ kind: "release", afterMs: HOLD_RELEASE_AFTER_MS, fadeMs: HOLD_RELEASE_FADE_MS }, { kind: "send", command: "unMute" }]);
    expect(late.state).toMatchObject({ held: false, stepMuted: false });
  });

  it("la première lecture rouvre le son coupé par l'ouverture, avec la lecture ; l'état de passage « en pause » juste après est ignoré", () => {
    const state = ready(0);
    const resumed = tiktokStep(state, { type: "play", now: 5_000 });
    expect(kinds(resumed.commands)).toEqual(["unMute", "play", "timer:holdRelease"]);
    expect(resumed.state).toMatchObject({ muted: false, mutedByUs: false, soundTouched: true, stepMuted: false });
    expect(kinds(tiktokStep(resumed.state, message({ kind: "state", state: "playing" }, 5_300)).commands)).toEqual(["release"]);
    expect(tiktokStep(resumed.state, message({ kind: "state", state: "paused" }, 5_050)).commands).toEqual([]);
  });

  it("lecture redemandée pendant que l'image se fige : la vue figée repart dès la réponse du téléphone", () => {
    const freezing = tiktokStep(playingAt(3, 10_000), { type: "pause", now: 10_300 }).state;
    const resumed = tiktokStep(freezing, { type: "play", now: 10_350 });
    expect(resumed.state).toMatchObject({ playing: true, freezing: "pause" });
    expect(kinds(resumed.commands)).toEqual(["play"]);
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
    expect(sent(done.commands)).toEqual([{ kind: "send", command: "unMute" }, { kind: "timer", name: "quietPause", ms: HOLD_QUIET_AFTER_MS }]);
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
  it("demande du fondateur du 13 décembre 2026 : la vidéo tourne en boucle ; juste avant sa fin, un saut à 0 sans aucun arrêt (l'écran de fin de TikTok n'apparaît pas)", () => {
    const state = playingAt(3, 10_000);
    const timed = tiktokStep(state, message({ kind: "time", currentTime: 19, duration: 20 }, 26_000));
    expect(sent(timed.commands)).toEqual([{ kind: "timer", name: "end", ms: Math.round((20 - HOLD_END_GAP_S - 19) * 1000) }]);
    const end = tiktokStep(timed.state, timerEvent("end", 26_700));
    // Ni pause, ni image figée, ni son coupé : la vidéo continue, de 0.
    expect(sent(end.commands)).toEqual([{ kind: "seekNow", seconds: 0 }]);
    expect(end.commands).toContainEqual({ kind: "cancel", name: "end" });
    expect(sendsPause(end.commands)).toBe(false);
    expect(end.state).toMatchObject({ playing: true, ended: false, freezing: null, held: false, currentTime: 0, seekTarget: 0 });
    // Le temps d'avant le saut est ignoré ; au tour suivant, la minuterie de fin est réglée de nouveau.
    expect(tiktokStep(end.state, message({ kind: "time", currentTime: 19.7, duration: 20 }, 26_800)).commands).toEqual([]);
    const round = tiktokStep(end.state, message({ kind: "time", currentTime: 0.2, duration: 20 }, 26_900));
    expect(round.state.currentTime).toBe(0.2);
    expect(sent(round.commands)).toEqual([{ kind: "timer", name: "end", ms: Math.round((20 - HOLD_END_GAP_S - 0.2) * 1000) }]);
    // L'annonce « lecture » qui suit le saut ne change rien.
    expect(tiktokStep(end.state, message({ kind: "state", state: "playing" }, 26_720)).commands).toEqual([]);
  });

  it("un temps déjà dans la marge de fin : le saut à 0 tout de suite ; une pause annule la minuterie de fin", () => {
    const state = playingAt(3, 10_000);
    expect(sent(tiktokStep(state, message({ kind: "time", currentTime: 19.8, duration: 20 }, 26_800)).commands)).toEqual([{ kind: "seekNow", seconds: 0 }]);
    const timed = tiktokStep(state, message({ kind: "time", currentTime: 19, duration: 20 }, 26_000));
    const paused = tiktokStep(timed.state, { type: "pause", now: 26_100 });
    expect(paused.commands).toContainEqual({ kind: "cancel", name: "end" });
    expect(tiktokStep(paused.state, timerEvent("end", 26_700)).commands).toEqual([]);
  });

  it("la fin atteinte quand même pendant la lecture (le saut a manqué) : la vidéo repart de 0, avec le son", () => {
    const state = playingAt(3, 10_000);
    const ended = tiktokStep(state, message({ kind: "state", state: "ended" }, 27_000));
    expect(kinds(ended.commands)).toEqual(["seekNow", "play"]);
    expect(ended.commands).toContainEqual({ kind: "seekNow", seconds: 0 });
    expect(ended.state).toMatchObject({ playing: true, ended: false, currentTime: 0 });
    expect(sendsPause(ended.commands)).toBe(false);
  });

  it("un arrêt que nous n'avons pas demandé : une image propre est reprise par une courte lecture", () => {
    const state = playingAt(3, 10_000);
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
    expect(captureNow).toMatch(/if \(tenu\) \{[\s\S]{0,700}refresh\(\);\s*return waitForPosed\(\);/);
    // … un nombre borné de fois par arrêt : un téléphone qui ne peut pas figer ne relance pas la vidéo sans fin.
    expect(screen).toContain("const HOLD_REFRESH_TRIES = 2;");
    expect(captureNow).toMatch(/if \(refreshTries\.current >= HOLD_REFRESH_TRIES\) \{\s*setCaptureFailed\(true\);\s*return Promise\.resolve\(null\);\s*\}\s*refreshTries\.current \+= 1;\s*refresh\(\);/);
    const drop = screen.slice(screen.indexOf("const dropPosed = useCallback("), screen.indexOf("// ---- Build 10 : la pause tenue"));
    expect(drop).toContain("refreshTries.current = 0;");
    const held = screen.slice(screen.indexOf("const freezeHeld = useCallback("), screen.indexOf("/** Pause tenue : l'image propre redemandée"));
    expect(held).toMatch(/setCaptureFailed\(false\);\s*refreshTries\.current = 0;\s*return \{ ok: true, held: result\.held \};/);
  });

  it("aucun chemin ne laisse la page de TikTok en pause à l'écran : sans image ni vue figée, la vue figée est posée seule", () => {
    const held = screen.slice(screen.indexOf("const freezeHeld = useCallback("), screen.indexOf("/** Pause tenue : l'image propre redemandée"));
    expect(held).toContain("if (!result.held) return { ok: false, held: await holdFrame(playerRef) };");
    expect(held).not.toContain("return { ok: false, held: false };\n      //");
    // Seul le lecteur absent de l'écran rend « rien de posé ».
    expect(held.match(/return \{ ok: false, held: false \};/g)).toHaveLength(2);
    expect(held).toContain("if (!playerRef.current) return { ok: false, held: false };");
    expect(held).toContain("if (!alive.current) return { ok: false, held: false };");
  });

  it("relecture du build 10 : si le redessin de secours échoue, le téléphone dit quand même que la vue figée est posée (aucune seconde vue figée copiée de la page en pause)", () => {
    const swift = read("modules", "spotto-player-snapshot", "ios", "SpottoPlayerSnapshotModule.swift");
    const redraw = swift.slice(swift.indexOf("private func redraw("), swift.indexOf("/// Instantané de la zone"));
    expect(redraw).not.toContain("promise.reject(");
    expect(redraw.match(/failCapture\(/g)).toHaveLength(4);
    const write = swift.slice(swift.indexOf("private func writeJPEG("), swift.indexOf("private func firstWebView("));
    expect(write).not.toContain("promise.reject(");
    const fail = swift.slice(swift.indexOf("private func failCapture("), swift.indexOf("/// Réduit l'image"));
    expect(fail).toContain('var answer: [String: Any] = ["held": outcome.held]');
    expect(fail).toContain('answer["screen"] = screen');
    expect(fail).not.toContain('"uri"');
    // Le JS sait s'en servir : l'image de l'écran si elle est bonne, sinon FreezeError avec le bon `held`.
    expect(read("src", "lib", "player-snapshot.ts")).toContain('if (typeof uri !== "string" || !uri.startsWith("file://")) throw new FreezeError("player freeze: unexpected answer", held);');
  });
});

describe("pause tenue : la vue figée EST l'image de la pause (le cadre ne change plus)", () => {
  const stage = read("src", "components", "official-stage.tsx");
  const zoom = read("src", "components", "zoom-trace.tsx");
  const screen = read("src", "components", "official-spot.tsx");

  it("la mesure : dans sa page en pause, TikTok grossit l'image de la vidéo de 5 % autour du centre", () => {
    expect(TIKTOK_PAUSED_PICTURE_SCALE).toBe(1.05);
  });

  it("une zone tracée sur la vue figée est rapportée à l'image posée : chaque point s'écarte du centre", () => {
    const zone = { crop: { x: 0.4, y: 0.3, width: 0.2, height: 0.2 }, trace: [{ x: 0.5, y: 0.5 }, { x: 0.4, y: 0.3 }, { x: 0.6, y: 0.5 }] };
    const moved = zoneAboutCentre(zone, 1.05);
    expect(moved.crop.x).toBeCloseTo(0.395, 6);
    expect(moved.crop.y).toBeCloseTo(0.29, 6);
    expect(moved.crop.width).toBeCloseTo(0.21, 6);
    expect(moved.crop.height).toBeCloseTo(0.21, 6);
    // Le centre ne bouge pas ; les autres points s'en écartent de 5 %.
    expect(moved.trace?.[0]).toEqual({ x: 0.5, y: 0.5 });
    expect(moved.trace?.[1]?.x).toBeCloseTo(0.395, 6);
    expect(moved.trace?.[1]?.y).toBeCloseTo(0.29, 6);
    expect(moved.trace?.[2]?.x).toBeCloseTo(0.605, 6);
  });

  it("la zone reste dans l'image (bords bornés), jamais plus petite que le minimum ; facteur 1 ou invalide : inchangée", () => {
    const edge = zoneAboutCentre({ crop: { x: 0, y: 0.8, width: 1, height: 0.2 }, trace: [{ x: 0, y: 1 }, { x: 1, y: 0.8 }] }, 1.05);
    expect(edge.crop.x).toBe(0);
    expect(edge.crop.width).toBe(1);
    expect(edge.crop.y).toBeCloseTo(0.815, 6);
    expect(edge.crop.y + edge.crop.height).toBeCloseTo(1, 6);
    expect(edge.trace?.[0]).toEqual({ x: 0, y: 1 });
    expect(edge.trace?.[1]?.x).toBe(1);
    expect(edge.trace?.[1]?.y).toBeCloseTo(0.815, 6);
    const tiny = zoneAboutCentre({ crop: { x: 0.49, y: 0.49, width: 0.02, height: 0.02 }, trace: null }, 1.05);
    expect(tiny.crop.width).toBeGreaterThanOrEqual(0.12);
    expect(tiny.crop.height).toBeGreaterThanOrEqual(0.12);
    expect(tiny.trace).toBeNull();
    const same = { crop: { x: 0.1, y: 0.2, width: 0.3, height: 0.4 }, trace: null };
    expect(zoneAboutCentre(same, 1)).toBe(same);
    expect(zoneAboutCentre(same, 0)).toBe(same);
    expect(zoneAboutCentre(same, Number.NaN)).toBe(same);
  });

  it("l'écran : la vue figée est l'image de la pause, sauf pour la copie du moment spotté ; la zone tracée dessus est rapportée ×1,05", () => {
    expect(screen).toContain("const heldZone = (zone: PieceZone): PieceZone => zoneAboutCentre(zone, TIKTOK_PAUSED_PICTURE_SCALE);");
    // L'image venue avec la vue figée le dit elle-même (aucun rendu où elle serait montrée avant d'être cachée) ; la
    // copie du moment spotté et une image sans vue figée restent montrées, comme au build 9.
    expect(screen).toContain("...(result.held ? { held: true as const } : {}), ...(result.screen ? { screen: true as const } : {}) };");
    expect(screen).toContain("heldVisual={tenu && posed?.held === true}");
    // L'image de l'écran (13 décembre 2026) est le lecteur tel qu'il jouait, comme la vue figée : la zone s'y rapporte
    // telle quelle ; seul le redessin de la page en pause (le secours) demande le facteur ×1,05.
    expect(screen).toContain("restZone={tenu && posed?.screen !== true ? heldZone : undefined}");
    const capture = read("src", "lib", "player-capture.ts");
    expect(capture).toContain("screen = image.screen;");
    expect(capture).toContain("return { ...result, held, screen };");
  });

  it("le cadre : l'image posée reste cachée à ×1 tant qu'elle ne couvre pas le lecteur ; Instagram et les photos ne changent pas", () => {
    expect(stage).toContain("const heldVisual = p.heldVisual === true;");
    expect(stage).toContain("restHidden={heldVisual && !covering}");
    expect(stage).toContain("restZone={p.restZone}");
    // Sans pause tenue : heldVisual est faux, donc « covering » vaut « circled && posed », comme au build 9.
    expect(stage).toContain("(circled || (heldVisual && shownHeight < p.frame.height - 1))");
  });

  it("la couche de zoom : cachée à ×1, montrée dès qu'on agrandit et jusqu'à la FIN du retour à ×1", () => {
    expect(zoom).toContain("const [zoomShown, setZoomShown] = useState(false);");
    const show = zoom.slice(zoom.indexOf("const show = useCallback("), zoom.indexOf("const backToOne = useCallback("));
    expect(show).toContain("if (zoomed) setZoomShown(true);");
    // Sans mouvement (pincement, « Réduire les animations ») : cachée aussitôt revenue à ×1.
    expect(show).toMatch(/for \(const \[value, to\] of pairs\) value\.setValue\(to\);\s*if \(!zoomed\) setZoomShown\(false\);\s*return;/);
    // Avec le mouvement de 240 ms : seulement à sa fin, et si aucun agrandissement n'est reparti.
    expect(show).toMatch(/\.start\(\(\{ finished \}\) => \{[\s\S]{0,200}if \(finished && !isZoomed\(transform\.current\)\) setZoomShown\(false\);/);
    expect(zoom).toContain("p.restHidden === true && !zoomShown ? styles.rest : null");
    expect(zoom).toContain("rest: { opacity: 0 },");
    // L'état de la pastille « ×2 » et des touchers garde son rythme d'avant.
    expect(show).toContain("setZoomedNow(zoomed);");
  });
});

describe("pause tenue : le preneur d'images", () => {
  const capture = read("src", "lib", "player-capture.ts");

  it("le preneur d'images : la pause en un seul geste compte comme le redessin, en pleine résolution", () => {
    const freeze = capture.slice(capture.indexOf("export async function freezeFrame("), capture.indexOf("export function releaseHeldFrame("));
    expect(freeze).toContain('method: "redraw",');
    expect(freeze).toContain("full: true");
    expect(freeze).toContain("if (error instanceof FreezeError) held = error.held;");
    expect(freeze).toContain('captures: [frozen] });');
  });
});

// Build 10, décision du fondateur du 12 décembre 2026 : « j'aimerais que la vidéo se joue toute seule et que les gens
// mettent en pause d'eux-mêmes ». Un lien partagé se lit tout seul à l'arrivée ; avec la pause tenue, le voile se lève
// sur la vidéo qui joue déjà (aucune image figée, aucun saut). L'accord de la toute première fois n'est pas touché.
describe("lecture d'arrivée : le voile se lève sur la vidéo qui joue", () => {
  const opening = () => tiktokStart({ kind: "video", hold: true, autoplay: true }).state;

  it("seulement avec la pause tenue, pour une vidéo ouverte à son début", () => {
    expect(opening().autoplay).toBe(true);
    expect(tiktokStart({ kind: "video", hold: true }).state.autoplay).toBe(false);
    expect(tiktokStart({ kind: "video", autoplay: true }).state.autoplay).toBe(false);
    expect(tiktokStart({ kind: "video", hold: true, autoplay: true, startAt: 5 }).state.autoplay).toBe(false);
    expect(tiktokStart({ kind: "photos", hold: true, autoplay: true }).state.autoplay).toBe(false);
  });

  it("la vidéo a avancé sous le voile : prête ET en lecture, le son ouvert, sans image figée ni message « pause »", () => {
    const playing = run(opening(), [message({ kind: "ready" }), message({ kind: "state", state: "playing" }, 1_000)]);
    expect(playing.state).toMatchObject({ phase: "priming", primeStep: "seeking" });
    // Un temps à 0 ne prouve pas qu'une image est à l'écran : le voile reste.
    const still = tiktokStep(playing.state, message({ kind: "time", currentTime: 0, duration: 20 }, 1_100));
    expect(still.state.phase).toBe("priming");
    expect(sent(still.commands)).toEqual([]);
    const open = tiktokStep(still.state, message({ kind: "time", currentTime: 0.2, duration: 20 }, 1_250));
    expect(open.state).toMatchObject({ phase: "ready", playing: true, autoplay: false, freezing: null, held: false, muted: false, mutedByUs: false, soundTouched: true, timeAt: 1_250 });
    expect(open.state.currentTime).toBeCloseTo(0.25, 2);
    expect(tiktokRevealed(open.state)).toBe(true);
    expect(kinds(open.commands)).toEqual(["unMute"]);
    expect(sendsPause(open.commands)).toBe(false);
    expect(open.commands.some((command) => command.kind === "freeze")).toBe(false);
  });

  it("sans temps reçu, le voile se lève quand même après le délai de la première image", () => {
    const open = run(opening(), [message({ kind: "ready" }), message({ kind: "state", state: "playing" }, 1_000), timerEvent("primeSeek", 1_000 + HOLD_PRIME_FIRST_MS)]);
    expect(open.state).toMatchObject({ phase: "ready", playing: true, autoplay: false });
    expect(kinds(open.commands)).toEqual(["unMute"]);
  });

  it("ensuite tout se passe comme après un Lecture : la pause fige, la fin est figée juste avant", () => {
    const open = run(opening(), [message({ kind: "ready" }), message({ kind: "state", state: "playing" }, 1_000), message({ kind: "time", currentTime: 0.2, duration: 20 }, 1_250)]).state;
    const timed = tiktokStep(open, message({ kind: "time", currentTime: 3, duration: 20 }, 4_000));
    expect(sent(timed.commands)).toEqual([{ kind: "timer", name: "end", ms: Math.round((20 - HOLD_END_GAP_S - 3) * 1000) }]);
    const paused = tiktokStep(timed.state, { type: "pause", now: 4_200 });
    expect(paused.state).toMatchObject({ playing: false, freezing: "pause" });
    expect(paused.state.currentTime).toBeCloseTo(3.2, 2);
    expect(sent(paused.commands)).toEqual([{ kind: "freeze" }]);
    expect(sendsPause(paused.commands)).toBe(false);
  });

  it("le son déjà choisi par le membre n'est pas rouvert ; un rechargement oublie la lecture d'arrivée", () => {
    const chosen = { ...run(opening(), [message({ kind: "ready" }), message({ kind: "state", state: "playing" }, 1_000)]).state, soundTouched: true };
    const open = tiktokStep(chosen, timerEvent("primeSeek", 1_400));
    expect(open.state).toMatchObject({ phase: "ready", playing: true, muted: true });
    expect(kinds(open.commands)).toEqual([]);
    const reloaded = tiktokStep(run(opening(), [message({ kind: "ready" })]).state, { type: "crash" });
    expect(reloaded.state.autoplay).toBe(false);
  });

  // Retour du fondateur sur le build 14 (26 décembre 2026) : « pour toutes les vidéos (Instagram et TikTok compris), je
  // veux qu'elle se lise par défaut dès qu'elle est chargée, ensuite la personne met pause ». Avant : une recherche
  // rouverte s'ouvrait en pause (`start.trace === null`), et seule la première vidéo d'une publication mêlée partait.
  it("le branchement : l'aiguillage lance la lecture pour un lien partagé comme pour une recherche rouverte ; l'accord reste", () => {
    const gate = read("src", "components", "official-gate.tsx");
    const screen = read("src", "components", "official-spot.tsx");
    const driver = read("src", "lib", "use-official-driver.ts");
    const hook = read("src", "lib", "use-tiktok-official.ts");
    expect(gate).toContain("decide(lookup, consent, true);");
    // L'accord de la toute première fois : rien n'est chargé chez la plateforme avant le toucher du membre.
    expect(gate).toContain('if (decision.kind === "consent") return setStage({ kind: "consent" });');
    expect(gate).toContain("decide(lookup ?? null, true, true);");
    expect(gate).toContain("playWhenReady={stage.playNow}");
    expect(gate).toContain("playWhenReady={stage.playNow && stage.mount === 0}");
    // Une vidéo rouverte avec la copie de son moment : l'écran la lance une fois prête (jamais sous une pièce entourée).
    expect(screen).toContain('const autoplay = useRef(rest.playWhenReady === true && (kind === "photos" || !rest.momentImage)).current;');
    expect(driver).toContain("autoplay: input.autoplay === true });");
    expect(hook).toContain("autoplay: input.autoplay === true });");
    // L'écran : le voile levé sur une vidéo qui joue → droit à « lecture », et jamais de relance à la première pause.
    const ready = screen.slice(screen.indexOf("// ---- L'état de l'écran suit le lecteur ----"), screen.indexOf("// Arrière-plan, appel, Centre de contrôle"));
    expect(ready).toMatch(/dispatch\(\{ type: "ready" \}\);[\s\S]{0,600}if \(tkRef\.current\.playing\) \{\s*if \(focusedRef\.current && appActive\) playedItem\.current = tkRef\.current\.photoIndex;\s*dispatch\(\{ type: "play" \}\);/);
  });
});

// Retour du fondateur du 13 décembre 2026 : « quand je veux zoomer ou entourer les suggestions reviennent et donc je
// ne peux rien faire ». Trois protections : aucune image n'est figée tant que les vidéos suggérées de TikTok peuvent
// encore être à l'écran après une reprise ; l'image figée n'est plus refusée pour flou ; un toucher sur le lecteur ne
// relance pas la vidéo pendant qu'une image se fige.
describe("pause tenue : jamais d'image figée sur les vidéos suggérées", () => {
  const hook = read("src", "lib", "use-tiktok-official.ts");
  const screen = read("src", "components", "official-spot.tsx");
  const snapshot = read("src", "lib", "player-snapshot.ts");
  const driver = read("src", "lib", "use-official-driver.ts");

  it("après une reprise, une image attend que les vidéos suggérées soient parties", () => {
    // 0,2 s : à chaque reprise la vue figée commence à partir 150 ms après l'annonce, et le fondateur n'y a jamais vu
    // les suggestions ; 0,6 s puis 0,3 s rendaient chaque pas de 0,1 s trop lent (ses retours des 13 et 14 décembre 2026).
    expect(HOLD_CLEAR_AFTER_PLAYING_MS).toBe(200);
    expect(HOLD_CLEAR_AFTER_PLAYING_MS).toBeGreaterThanOrEqual(HOLD_RELEASE_AFTER_MS);
    expect(HOLD_CLEAR_AFTER_PLAY_MS).toBeGreaterThan(HOLD_CLEAR_AFTER_PLAYING_MS);
    // La page n'a jamais été arrêtée (première pause) : aucune attente.
    expect(hook).toContain("const wait = overlay.current.stopped ? overlay.current.clearAt - Date.now() : 0;");
    expect(hook).toMatch(/if \(wait <= 0\) \{\s*start\(\);\s*break;\s*\}\s*const waiting = setTimeout\(start, wait\);/);
    // L'heure : la commande de lecture, ramenée à l'annonce du lecteur dès qu'elle arrive.
    expect(hook).toContain("if (overlay.current.stopped) overlay.current.clearAt = Date.now() + HOLD_CLEAR_AFTER_PLAY_MS;");
    expect(hook).toContain("overlay.current.clearAt = Math.min(overlay.current.clearAt, Date.now() + HOLD_CLEAR_AFTER_PLAYING_MS);");
    // La page est « arrêtée » dès qu'une image est figée, ou que la pause du build 9 part ; plus après un rechargement.
    expect(hook).toContain("if (result.ok || result.held) overlay.current.stopped = true;");
    expect(hook).toMatch(/\} else if \(command\.command === "pause"\) \{\s*overlay\.current\.stopped = true;/);
    expect(hook).toContain("overlay.current = { stopped: false, clearAt: 0 };");
  });

  it("la lecture redemandée pendant l'attente : l'image n'est plus figée, et la machine le sait", () => {
    expect(hook).toMatch(/if \(command\.command === "play"\) \{[\s\S]{0,330}pendingFreeze\.current\?\.cancel\(\);/);
    expect(hook).toMatch(/cancel: \(\) => \{\s*clearTimeout\(waiting\);\s*pendingFreeze\.current = null;[\s\S]{0,200}dispatchRef\.current\(\{ type: "unfreeze" \}\);/);
    // La machine : l'image attendue n'est pas venue, la vidéo joue ; rien n'est envoyé au lecteur, rien n'est retiré.
    const waiting = tiktokStep(playingAt(3, 10_000), { type: "pause", now: 10_300 }).state;
    const resumed = tiktokStep(waiting, { type: "play", now: 10_500 }).state;
    const cancelled = tiktokStep(resumed, { type: "unfreeze" });
    expect(cancelled.state).toMatchObject({ playing: true, freezing: null, held: false });
    expect(cancelled.commands).toEqual([]);
    // La vue figée d'une pause d'avant, encore là : elle reste, et part avec l'annonce de la lecture.
    const held = run(playingAt(3, 10_000), [{ type: "pause", now: 10_300 }, frozen(true, true, 10_400), { type: "play", now: 12_000 }, { type: "pause", now: 12_050 }, { type: "play", now: 12_200 }, { type: "unfreeze" }]);
    expect(held.state).toMatchObject({ playing: true, freezing: null, held: true });
    expect(kinds(tiktokStep(held.state, message({ kind: "state", state: "playing" }, 12_400)).commands)).toEqual(["release", "timer:resumeSound"]);
    // Sans image en attente : rien.
    expect(tiktokStep(playingAt(3, 10_000), { type: "unfreeze" }).commands).toEqual([]);
  });

  it("l'image figée n'est plus refusée pour flou (la vidéo est arrêtée avant la prise) ; noire ou blanche : toujours refusée", () => {
    const freeze = snapshot.slice(snapshot.indexOf("export async function freezePlayer("));
    expect(freeze).toContain("const unusable = await looksUnusable(uri, false);");
    expect(freeze).not.toContain("blurCheckApplies");
    expect(snapshot).toContain("if (isBlankFrame(sample)) return \"blank_frame\";");
  });

  it("un toucher sur le lecteur pendant qu'une image se fige : la vidéo repart dès que l'image est là ; un second toucher l'annule (double toucher)", () => {
    expect(hook).toContain("busy: state.freezing !== null || state.stepping,");
    expect(driver).toContain("busy: hook.busy,");
    expect(driver).toContain("busy: false,");
    expect(screen).toContain("const onTapPaused = hook.card ? unfreeze : canPlay || (!hook.revealed && !isPhotos) ? tapPaused : noop;");
    // Retours du build 14 : le moment gardé d'une vidéo Instagram encore en route passe avant (jamais le cas de TikTok).
    expect(screen).toMatch(/const tapPaused = useCallback\(\(\) => \{[\s\S]{0,400}if \(!hook\.revealed \|\| landing\) return playOnceLanded\(\);\s*if \(!busy\) return play\(\);\s*resumeWanted\.current = resumeWanted\.current === null \? phaseRef\.current : null;/);
    expect(screen).toMatch(/if \(busy \|\| wanted === null\) return;\s*resumeWanted\.current = null;\s*if \(\(wanted === "paused" \|\| wanted === "circled"\) && phaseRef\.current === wanted\) play\(\);/);
    // Une pause demandée entre-temps oublie la relance en attente.
    expect(screen).toMatch(/const pause = useCallback\(\(\) => \{\s*resumeWanted\.current = null;\s*hook\.pause\(\);/);
    // Relecture du build 10 : le bouton Lecture de la barre et « Reprendre la vidéo » attendent aussi la fin de l'image en
    // cours ; un appui demande la reprise, il ne l'annule jamais (pas de double toucher sur un bouton).
    expect(screen).toMatch(/const playWhenFree = useCallback\(\(\) => \{\s*if \(!hook\.revealed \|\| landing\) return playOnceLanded\(\);\s*if \(!busy\) return play\(\);\s*resumeWanted\.current = phaseRef\.current;/);
    // Le rechargement n'efface que l'image tenue d'une pause non entourée (la copie du moment et une pièce entourée restent).
    expect(screen).toContain('if (posedRef.current?.held === true && phaseRef.current !== "circled") dropPosed();');
    expect(screen).toContain("onPlay={playWhenFree}");
    expect(screen).toContain("<Pressable onPress={playWhenFree} style={styles.resume}");
  });
});

// Retour du fondateur du 13 décembre 2026, après le build de l'image de l'écran : « ça fonctionne désormais, mais […]
// la netteté a largement baissé ». La copie de l'écran est plus douce que le redessin : le redessin, pris au même
// instant, est préféré chaque fois qu'il est propre (pas assombri par les vidéos suggérées de TikTok).
describe("pause tenue : la plus nette des deux images, si elle est propre", () => {
  const gray = (value: number, width = 20, height = 30) => ({ gray: new Uint8Array(width * height).fill(value), width, height, colors: [] as number[] });

  it("la luminance de la zone jugée ; le redessin assombri porte les vidéos suggérées (mesures : × 0,29 à 0,40 ; propre : × 1)", () => {
    expect(frameLuma(gray(120))).toBeCloseTo(120, 5);
    expect(OVERLAY_LIMITS).toEqual({ minLumaRatio: 0.8, minWitnessLuma: 16 });
    expect(redrawCarriesOverlay(gray(133), gray(39))).toBe(true);
    expect(redrawCarriesOverlay(gray(71), gray(25))).toBe(true);
    expect(redrawCarriesOverlay(gray(115), gray(114))).toBe(false);
    expect(redrawCarriesOverlay(gray(94), gray(90))).toBe(false);
    // À la limite : × 0,8.
    expect(redrawCarriesOverlay(gray(100), gray(79))).toBe(true);
    expect(redrawCarriesOverlay(gray(100), gray(81))).toBe(false);
  });

  it("le doute écarte le redessin : image de l'écran très sombre, ou rien à juger", () => {
    expect(redrawCarriesOverlay(gray(10), gray(10))).toBe(true);
    expect(redrawCarriesOverlay(gray(120, 0, 0), gray(120))).toBe(true);
    expect(frameLuma(gray(120, 0, 0))).toBeNull();
  });

  it("le pont : l'image de l'écran d'abord jugée (elle sert de témoin), puis le redessin s'il est propre, sinon elle", () => {
    const bridge = read("src", "lib", "player-snapshot.ts");
    const freeze = bridge.slice(bridge.indexOf("export async function freezePlayer("));
    expect(freeze).toContain("const witness = await sampleOf(screen);");
    expect(freeze).toContain("const refused = judgeSample(witness, true);");
    expect(freeze).toContain("const clean = redraw !== null && !isBlankFrame(redraw) && !redrawCarriesOverlay(witness, redraw);");
    expect(freeze).toMatch(/if \(clean\) \{\s*discardLocalFile\(screen\);[\s\S]{0,120}return \{ uri, width: size\.width, height: size\.height, held, screen: false \};\s*\}\s*discardLocalFile\(uri\);/);
    expect(freeze).toMatch(/note\("screen"\);\s*return \{ uri: screen, width, height, held, screen: true \};/);
  });
});

// Retour du fondateur du 14 décembre 2026 sur les photos TikTok : « on ne peut pas activer la musique donc je veux
// avoir un petit bouton pour activer la musique ».
describe("photos TikTok : la musique du diaporama, à la demande du membre", () => {
  const photos = (): TikTokState => {
    const start = tiktokStart({ kind: "photos" }).state;
    return run(start, [message({ kind: "ready" }), message({ kind: "image", index: 99 }), message({ kind: "image", index: 3 }), message({ kind: "image", index: 0 }), timerEvent("still", 2_000)]).state;
  };

  it("coupée à l'ouverture ; le bouton la lance (le son, puis la lecture) et l'arrête (la pause, puis le son coupé)", () => {
    const ready = { ...photos(), phase: "ready" as const, kind: "photos" as const, music: false, pendingPhoto: null };
    expect(sendsPause(tiktokStep(ready, message({ kind: "state", state: "playing" })).commands)).toBe(true);
    const on = tiktokStep(ready, { type: "music" });
    expect(on.state).toMatchObject({ music: true, muted: false, soundTouched: true });
    expect(kinds(on.commands)).toEqual(["unMute", "play"]);
    // Elle joue : le lecteur n'est plus remis en pause.
    expect(tiktokStep(on.state, message({ kind: "state", state: "playing" })).commands).toEqual([]);
    const off = tiktokStep(on.state, { type: "music" });
    expect(off.state).toMatchObject({ music: false, muted: true });
    expect(kinds(off.commands)).toEqual(["pause", "mute"]);
  });

  it("tant qu'elle joue, l'écran suit le diaporama de TikTok ; sans elle, un changement non demandé est défait", () => {
    const ready = { ...photos(), phase: "ready" as const, kind: "photos" as const, music: false, pendingPhoto: null, photoIndex: 0, photoCount: 4 };
    const undone = tiktokStep(ready, message({ kind: "image", index: 1 }));
    expect(undone.state.photoIndex).toBe(0);
    expect(sent(undone.commands)).toEqual([{ kind: "navigate", index: 0 }]);
    const playing = tiktokStep(ready, { type: "music" }).state;
    const followed = tiktokStep(playing, message({ kind: "image", index: 1 }));
    expect(followed.state).toMatchObject({ photoIndex: 1, previousPhoto: 1 });
    expect(kinds(followed.commands)).toEqual(["timer:still"]);
  });

  // Retours du fondateur sur le build 11 (16 décembre 2026, point 26) : « les photos défilent toutes seules ; voulu : quand
  // on choisit une photo, elle reste figée pour avoir le temps d'entourer ». Le lecteur de TikTok n'a que lecture et pause :
  // la musique (qui fait défiler) s'arrêtait quand le membre choisissait une photo. Retour du build 14 (26 décembre 2026) :
  // « dès que je change de photo, le son se coupe, je ne comprends pas pourquoi » : la musique continue, et la photo
  // choisie est gardée (chaque avance de TikTok est défaite) ; le bouton du son, éteint puis rallumé, rend le défilement.
  it("une photo choisie pendant la musique : la musique continue (ni pause, ni son coupé), la photo est demandée puis gardée ; elle ne défile plus", () => {
    const ready = { ...photos(), phase: "ready" as const, kind: "photos" as const, music: false, pendingPhoto: null, photoIndex: 0, photoCount: 4 };
    const playing = tiktokStep(ready, { type: "music" }).state;
    expect(playing.music).toBe(true);
    const chosen = tiktokStep(playing, { type: "photo", index: 2, now: 10_000 });
    expect(kinds(chosen.commands)).toEqual(["navigate", "timer:navigate"]);
    expect(sent(chosen.commands)).toContainEqual({ kind: "navigate", index: 2 });
    expect(chosen.state).toMatchObject({ music: true, muted: false, photoIndex: 2, pendingPhoto: 2, pinned: true });
    // La photo demandée arrive : arrêt confirmé ; un défilement de TikTok arrivé ensuite est défait, musique en route.
    const shown = tiktokStep(chosen.state, message({ kind: "image", index: 2 }, 10_300));
    expect(shown.state).toMatchObject({ photoIndex: 2, pendingPhoto: null, music: true });
    const drifted = tiktokStep(shown.state, message({ kind: "image", index: 3 }, 14_000));
    expect(drifted.state).toMatchObject({ photoIndex: 2, music: true, pinned: true });
    expect(drifted.commands).toEqual([{ kind: "navigate", index: 2 }]);
    // Revenue à la photo gardée : rien à refaire (son image est déjà posée).
    expect(tiktokStep(drifted.state, message({ kind: "image", index: 2 }, 14_020)).commands).toEqual([]);
    // La musique arrivée à sa fin repart, la photo toujours gardée.
    expect(tiktokStep(drifted.state, message({ kind: "state", state: "ended" }, 20_000)).state).toMatchObject({ music: true, pinned: true });
    // Refusé : sans photo choisie, le diaporama défile (l'écran le suit) ; la photo montrée, gardée par son point, non.
    expect(tiktokStep(playing, message({ kind: "image", index: 1 })).state.photoIndex).toBe(1);
    const kept = tiktokStep(playing, { type: "pin" });
    expect(kept.commands).toEqual([]);
    expect(tiktokStep(kept.state, message({ kind: "image", index: 1 })).commands).toEqual([{ kind: "navigate", index: 0 }]);
    // Sans musique, garder ne change rien.
    expect(tiktokStep(ready, { type: "pin" }).state.pinned).toBe(false);
    // Sans musique, rien ne change : la photo demandée seule, ni pause ni son coupé.
    expect(kinds(tiktokStep(ready, { type: "photo", index: 2, now: 10_000 }).commands)).toEqual(["navigate", "timer:navigate"]);
    // Le bouton coupe la musique, puis la relance (et le défilement avec elle).
    const cut = tiktokStep(shown.state, { type: "music" });
    expect(kinds(cut.commands)).toEqual(["pause", "mute"]);
    const again = tiktokStep(cut.state, { type: "music" });
    expect(kinds(again.commands)).toEqual(["unMute", "play"]);
    expect(again.state).toMatchObject({ music: true, pinned: false });
    // Relecture : arrêtée par l'app (écran recouvert, recherche lancée) et non par le bouton, elle revient avec la photo
    // toujours gardée ; avant, le premier appui sur le son la faisait défiler.
    const covered = tiktokStep(shown.state, { type: "pause", now: 15_000 });
    expect(covered.state).toMatchObject({ music: false, pinned: true });
    expect(tiktokStep(covered.state, { type: "music" }).state).toMatchObject({ music: true, pinned: true, photoIndex: 2 });
    // Et une photo choisie pendant qu'elle est arrêtée est gardée elle aussi quand le son revient.
    const other = run(covered.state, [{ type: "photo", index: 1, now: 16_000 }, message({ kind: "image", index: 1 }, 16_300), { type: "music" }]).state;
    expect(other).toMatchObject({ music: true, pinned: true, photoIndex: 1 });
    expect(tiktokStep(other, message({ kind: "image", index: 2 }, 20_000)).commands).toEqual([{ kind: "navigate", index: 1 }]);
    // Une recherche rouverte sur sa photo : gardée dès l'ouverture ; un lien partagé, non.
    expect(tiktokStart({ kind: "photos", photoIndex: 2, autoplay: true }).state).toMatchObject({ pinned: true, musicAtStart: true });
    expect(tiktokStart({ kind: "photos", autoplay: true }).state.pinned).toBe(false);
    // L'écran : le point de la photo montrée, touché pendant la musique, la garde aussi (la musique continue).
    const screen = read("src", "components", "official-spot.tsx");
    expect(screen).toMatch(/if \(next === current\.photoIndex\) \{\s*if \(current\.music === true\) hook\.keepPhoto\(\);\s*return;\s*\}/);
  });

  it("la musique tourne en boucle (demande du fondateur du 13 décembre 2026) : arrivée à sa fin, elle est relancée ; arrêtée par l'écran (app en retrait, écran recouvert) : le bouton le montre ; rien pour une vidéo", () => {
    const ready = { ...photos(), phase: "ready" as const, kind: "photos" as const, music: false, pendingPhoto: null };
    const playing = tiktokStep(ready, { type: "music" }).state;
    const round = tiktokStep(playing, message({ kind: "state", state: "ended" }));
    expect(round.state.music).toBe(true);
    expect(kinds(round.commands)).toEqual(["play"]);
    // Sans musique voulue, une fin annoncée ne relance rien.
    expect(tiktokStep(ready, message({ kind: "state", state: "ended" })).commands).toEqual([]);
    const covered = tiktokStep(playing, { type: "pause", now: 5_000 });
    expect(covered.state.music).toBe(false);
    expect(kinds(covered.commands)).toEqual(["pause", "mute"]);
    expect(tiktokStep(playingAt(3, 10_000), { type: "music" }).commands).toEqual([]);
  });

  it("le branchement : un petit bouton dans la rangée des points, à gauche (aucune rangée de plus : les photos gardent leur taille), la photo prise sans arrêter la musique", () => {
    const screen = read("src", "components", "official-spot.tsx");
    const driver = read("src", "lib", "use-official-driver.ts");
    const capture = read("src", "lib", "player-capture.ts");
    const bridge = read("src", "lib", "player-snapshot.ts");
    expect(driver).toContain('music: tk.kind === "photos" && tk.phase === "ready" ? tk.music : null,');
    expect(driver).toContain("toggleMusic: hook.toggleMusic,");
    expect(screen).toContain("onPress={hook.toggleMusic}");
    expect(screen).toContain("accessibilityLabel={tk.music ? t.player.controls.mute : t.player.controls.unmute}");
    expect(screen).toContain("const controlsHeight = isPhotos ? STEPPER_HEIGHT + (tk.mixed ? CONTROLS_HEIGHT : 0) : CONTROLS_HEIGHT;");
    expect(screen).toContain('musicButton: { position: "absolute", left: 0, top: (STEPPER_HEIGHT - 44) / 2, width: 44, height: 44, alignItems: "center", justifyContent: "center" },');
    expect(screen).not.toContain("musicRow");
    expect(capture).toContain("if ((live || settle) && method !== \"canvas\") return nativeCapture(method, live, settle);");
    expect(bridge).toContain("const method: RawCaptureMethod = input.live ? `${input.method}-live` : input.method;");
  });
});

// Le fondateur, 14 décembre 2026, capture à l'appui (la photo décalée d'une demi-largeur) : « Toujours le même défaut,
// et je veux que la musique soit mise par défaut ».
describe("photos TikTok : la musique par défaut, la photo sous le doigt", () => {
  const opened = (autoplay: boolean): TikTokState => run(tiktokStart({ kind: "photos", autoplay }).state, [message({ kind: "ready" })]).state;

  it("un lien partagé : la musique part dès que les photos sont prêtes (le son, puis la lecture), une seule fois", () => {
    const probing = opened(true);
    expect(probing).toMatchObject({ phase: "probing", music: false, musicAtStart: true });
    const ready = tiktokStep(probing, timerEvent("probe", 3_000));
    expect(ready.state).toMatchObject({ phase: "ready", music: true, musicAtStart: false, muted: false });
    expect(kinds(ready.commands)).toEqual(["unMute", "play", "timer:still"]);
    // Elle joue : le lecteur n'est pas remis en pause, et le bouton l'arrête.
    expect(tiktokStep(ready.state, message({ kind: "state", state: "playing" })).commands).toEqual([]);
    expect(kinds(tiktokStep(ready.state, { type: "music" }).commands)).toEqual(["pause", "mute"]);
  });

  it("une recherche rouverte : pas de musique à l'ouverture ; la lecture refusée par l'iPhone (3002) : les photos restent", () => {
    const quiet = tiktokStep(opened(false), timerEvent("probe", 3_000));
    expect(quiet.state).toMatchObject({ phase: "ready", music: false });
    expect(kinds(quiet.commands)).toEqual(["timer:still"]);
    const playing = tiktokStep(opened(true), timerEvent("probe", 3_000)).state;
    const refused = tiktokStep(playing, message({ kind: "error", code: 3002, errorType: null }));
    expect(refused.state).toMatchObject({ phase: "ready", music: false, muted: true, params: "official" });
    // Le lecteur est remis en pause : sinon TikTok ferait défiler les photos sans le son.
    expect(kinds(refused.commands)).toEqual(["pause"]);
    // Capture du fondateur (le guide de capture à la place des photos) : des photos déjà prêtes restent à l'écran quelle
    // que soit l'erreur annoncée ensuite (lecture en échec deux fois de suite, code inconnu) : ni rechargement, ni repli.
    for (const code of [3001, 3002, 2001, 4242]) {
      const first = tiktokStep(playing, message({ kind: "error", code, errorType: null }));
      const second = tiktokStep(first.state, message({ kind: "error", code, errorType: null }));
      expect(second.state, String(code)).toMatchObject({ phase: "ready", music: false, reloads: 0 });
      expect(second.commands.some((command) => command.kind === "reload"), String(code)).toBe(false);
    }
    // Publication retirée (1001) : toujours « plus disponible ».
    expect(tiktokStep(playing, message({ kind: "error", code: 1001, errorType: null })).state.phase).toBe("gone");
    // Un « en pause » de passage juste après la lecture n'arrête pas la musique voulue ; « lecture » sans elle : pause.
    expect(tiktokStep(playing, message({ kind: "state", state: "paused" })).state.music).toBe(true);
    expect(kinds(tiktokStep(refused.state, message({ kind: "state", state: "playing" })).commands)).toEqual(["pause"]);
  });

  it("le doigt posé pour entourer ou agrandir garde la photo (le diaporama ne la change plus sous le doigt), la musique continue", () => {
    const screen = read("src", "components", "official-spot.tsx");
    expect(screen).toMatch(/onDragChange=\{\(dragging\) => \{\s*setTracing\(dragging\);[\s\S]{0,330}if \(dragging && tkRef\.current\.music === true\) hook\.keepPhoto\(\);/);
  });
});

// Recette du build 12 dans le simulateur (17 décembre 2026, point 54 : « TikTok : après « Une autre pièce », l'icône du
// son est passée à « coupé » sans que je la touche ») : le son montré est celui que le membre a choisi ; une annonce du
// lecteur (en retard, ou un son coupé par TikTok lui-même écran recouvert) ne le change jamais, et la lecture suivante
// rend le son voulu. Aucune commande des chemins validés ne change (tests/reglages-valides.test.ts).
describe("le son montré ne change jamais tout seul (point 54)", () => {
  const paused = () => run(playingAt(3, 10_000), [{ type: "pause", now: 10_300 }, frozen(true, true, 10_400)]).state;

  it("« Une autre pièce » : la reprise sous la vue figée, puis l'annonce EN RETARD du son coupé par elle : l'icône reste sur le son", () => {
    const resumed = run(paused(), [
      { type: "play", now: 20_000 },
      message({ kind: "state", state: "playing" }, 20_080),
      timerEvent("resumeSound", 20_230),
    ]).state;
    expect(resumed).toMatchObject({ muted: false, stepMuted: false });
    // L'annonce du son coupé de la reprise arrive après que le son a été rouvert : elle n'est pas montrée.
    const late = tiktokStep(resumed, message({ kind: "muted", muted: true }, 20_400));
    expect(late.state.muted).toBe(false);
    expect(late.state.playerMuted).toBe(true);
    expect(late.commands).toEqual([]);
  });

  it("un son coupé par TikTok pendant que l'écran était recouvert : l'icône ne change pas, la reprise rend le son", () => {
    const covered = tiktokStep(paused(), message({ kind: "muted", muted: true }, 15_000)).state;
    expect(covered).toMatchObject({ muted: false, playerMuted: true });
    // Sous la vue figée : la reprise validée (son coupé, lecture), puis le son rouvert après elle.
    const resumed = tiktokStep(covered, { type: "play", now: 20_000 });
    expect(kinds(resumed.commands)).toEqual(["mute", "play", "timer:holdRelease"]);
    const heard = run(resumed.state, [message({ kind: "state", state: "playing" }, 20_080), timerEvent("resumeSound", 20_230)]);
    expect(sent(heard.commands)).toEqual([{ kind: "send", command: "unMute" }]);
    expect(heard.state.muted).toBe(false);
    // Sans vue figée (le téléphone n'a pas pu figer : la pause du build 9) : le son est rouvert avec la lecture.
    const unheld = tiktokStep({ ...covered, held: false }, { type: "play", now: 20_000 });
    expect(kinds(unheld.commands)).toEqual(["unMute", "play"]);
  });

  it("sans annonce de son coupé, rien de plus n'est envoyé (les chemins validés sont inchangés)", () => {
    const unheld = tiktokStep({ ...paused(), held: false }, { type: "play", now: 20_000 });
    expect(kinds(unheld.commands)).toEqual(["play"]);
    const heardOn = tiktokStep({ ...paused(), held: false, playerMuted: false }, { type: "play", now: 20_000 });
    expect(kinds(heardOn.commands)).toEqual(["play"]);
  });

  it("le son coupé par le membre reste coupé : une annonce « son ouvert » ne le change pas, la lecture ne le rouvre pas", () => {
    const muted = run(playingAt(3, 10_000), [{ type: "sound" }, { type: "pause", now: 10_300 }, frozen(true, true, 10_400)]).state;
    const heard = tiktokStep(muted, message({ kind: "muted", muted: false }, 11_000)).state;
    expect(heard.muted).toBe(true);
    const resumed = tiktokStep({ ...heard, held: false }, { type: "play", now: 20_000 });
    expect(kinds(resumed.commands)).toEqual(["play"]);
  });

  it("avant que la vidéo soit prête, et pendant « tapPlay » (le bouton du son de TikTok à portée du doigt), l'annonce reste montrée", () => {
    const priming = run(tiktokStart({ kind: "video", startAt: 3, hold: true }).state, [message({ kind: "ready" })]).state;
    expect(tiktokStep(priming, message({ kind: "muted", muted: false })).state.muted).toBe(false);
    const tapPlay = tiktokStep(priming, message({ kind: "error", code: 3002, errorType: null })).state;
    expect(tapPlay.phase).toBe("tapPlay");
    expect(tiktokStep(tapPlay, message({ kind: "muted", muted: true })).state.muted).toBe(true);
  });

  it("un rechargement (vue web arrêtée par iOS) : le son ouvert avant lui est rouvert au premier Lecture ; coupé par le membre, il reste coupé", () => {
    const reprime = (state: TikTokState) =>
      run(tiktokStep(state, { type: "crash" }).state, [
        message({ kind: "ready" }, 30_000),
        message({ kind: "state", state: "playing" }, 30_500),
        message({ kind: "time", currentTime: 3.3, duration: 20 }, 30_700),
        frozen(true, true, 31_000),
      ]).state;
    const withSound = reprime(paused());
    expect(withSound).toMatchObject({ phase: "ready", playing: false, mutedByUs: true, soundTouched: false });
    expect(kinds(tiktokStep(withSound, { type: "play", now: 32_000 }).commands)).toEqual(["unMute", "play", "timer:holdRelease"]);
    const memberMuted = reprime(run(playingAt(3, 10_000), [{ type: "sound" }, { type: "pause", now: 10_300 }, frozen(true, true, 10_400)]).state);
    expect(memberMuted).toMatchObject({ phase: "ready", muted: true, soundTouched: true });
    expect(kinds(tiktokStep(memberMuted, { type: "play", now: 32_000 }).commands)).toEqual(["play", "timer:holdRelease"]);
  });
});
