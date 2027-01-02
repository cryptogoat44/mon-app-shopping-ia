import { describe, expect, it } from "vitest";
import { CAMERA_WAIT_MS, FILE_WAIT_MS, NOT_FILMING, cameraOn, canStop, film, needsClock, onAir, spokenCount, waitShare, type FilmEvent, type Filming } from "../src/lib/tryon-video";

// Se filmer (croquis « vcompte », « vfilme », « vprise ») : les étapes, l'heure donnée.

/** Joue des événements, chacun à son heure. */
function play(from: Filming, ...events: [number, FilmEvent][]): Filming {
  return events.reduce((state, [at, event]) => film(state, event, at), from);
}
const tick: FilmEvent = { kind: "tick" };
const ready = play(NOT_FILMING, [0, { kind: "open" }], [500, { kind: "live" }]);
const counting = film(ready, { kind: "start", room: true }, 1_000);
const recording = film(counting, tick, 6_000);

describe("le parcours", () => {
  it("caméra avant d'abord, éteinte tant que le mode n'est pas ouvert", () => {
    expect([NOT_FILMING.step, NOT_FILMING.facing, cameraOn(NOT_FILMING.step)]).toEqual(["intro", "front", false]);
    expect([ready.step, ready.live, onAir(ready.step)]).toEqual(["ready", true, false]);
    expect(film(ready, { kind: "flip" }, 0).facing).toBe("back");
    expect(film(film(ready, { kind: "flip" }, 0), { kind: "flip" }, 0).facing).toBe("front");
  });

  it("cinq secondes, comptées de 5 à 1, puis la prise de 0:10 à 0:00", () => {
    expect([counting.step, counting.seconds]).toEqual(["countdown", 5]);
    const shown = [1_000, 1_999, 2_000, 3_000, 4_000, 5_000, 5_999].map((at) => film(counting, tick, at).seconds);
    expect(shown).toEqual([5, 5, 4, 3, 2, 1, 1]);
    expect([recording.step, recording.seconds, recording.since]).toEqual(["recording", 10, 6_000]);
    expect([6_100, 7_000, 11_000, 15_999, 16_000, 18_000].map((at) => film(recording, tick, at).seconds)).toEqual([10, 9, 5, 1, 0, 0]);
  });

  it("le fichier donne la prise ; « Refaire » recompte cinq secondes avec une caméra neuve, qui doit d'abord s'allumer", () => {
    const take = film(recording, { kind: "recorded", clip: "file:///a.mov" }, 16_100);
    expect([take.step, take.clip, cameraOn(take.step)]).toEqual(["take", "file:///a.mov", false]);
    const again = film(take, { kind: "retake", room: true }, 30_000);
    expect([again.step, again.clip, again.live, again.session]).toEqual(["countdown", null, false, take.session + 1]);
    expect(film(again, tick, 32_000).seconds).toBe(5);
    const lit = film(again, { kind: "live" }, 30_600);
    expect([film(lit, tick, 35_500).step, film(lit, tick, 35_600).step]).toEqual(["countdown", "recording"]);
  });

  it("s'arrête plus tôt à partir de 3 secondes, pas avant", () => {
    const early = film(recording, tick, 8_900);
    expect([canStop(early), film(early, { kind: "stop" }, 8_900).step]).toEqual([false, "recording"]);
    const later = film(recording, tick, 9_000);
    expect(canStop(later)).toBe(true);
    const saving = film(later, { kind: "stop" }, 9_100);
    expect(saving.step).toBe("saving");
    expect(film(saving, { kind: "recorded", clip: "file:///b.mov" }, 9_300).step).toBe("take");
  });

  it("le minuteur et la prise s'annulent : retour à la caméra, refaite, sans rien garder", () => {
    for (const state of [counting, recording, film(film(recording, tick, 9_500), { kind: "stop" }, 9_500)]) {
      const back = film(state, { kind: "cancel" }, 10_000);
      expect([back.step, back.clip, back.notice, back.session]).toEqual(["ready", null, null, state.session + 1]);
    }
  });

  it("le même état tant que rien ne change à l'écran", () => {
    expect(film(counting, tick, 1_400)).toBe(counting);
    expect(film(recording, tick, 6_700)).toBe(recording);
    expect(film(ready, tick, 60_000)).toBe(ready);
    expect([needsClock(ready), needsClock(counting), needsClock(recording), needsClock(NOT_FILMING)]).toEqual([false, true, true, false]);
  });
});

describe("ce que l'iPhone interrompt", () => {
  it("app quittée (appel pris, écran éteint) pendant le minuteur ou la prise : rien n'est gardé, et on le dit", () => {
    for (const state of [counting, recording]) {
      const away = film(state, { kind: "away" }, 9_000);
      expect([away.step, away.live, away.notice]).toEqual(["ready", false, "interrupted"]);
      const back = play(away, [20_000, { kind: "back" }], [20_500, { kind: "live" }]);
      expect([back.live, back.notice, back.session]).toEqual([true, "interrupted", away.session + 1]);
      expect(film(back, { kind: "start", room: true }, 21_000).notice).toBe(null);
    }
  });

  it("app quittée devant la caméra : éteinte, puis rallumée au retour, sans un mot", () => {
    const away = film(ready, { kind: "away" }, 9_000);
    expect([away.step, away.live, away.notice]).toEqual(["ready", false, null]);
    expect(film(away, { kind: "back" }, 20_000).session).toBe(ready.session + 1);
  });

  it("caméra qui ne s'allume pas : « Réessayer » la refait à neuf, et l'attend de nouveau", () => {
    const dark = play(film(NOT_FILMING, { kind: "open" }, 0), [CAMERA_WAIT_MS, { kind: "tick" }]);
    expect(dark.notice).toBe("camera");
    const again = film(dark, { kind: "back" }, 10_000);
    expect([again.step, again.notice, again.session]).toEqual(["ready", null, dark.session + 1]);
    expect(film(again, { kind: "tick" }, 10_000 + CAMERA_WAIT_MS).notice).toBe("camera");
  });

  it("app quittée devant la prise : elle reste", () => {
    const take = film(recording, { kind: "recorded", clip: "file:///a.mov" }, 16_100);
    expect(play(take, [17_000, { kind: "away" }], [18_000, { kind: "back" }])).toBe(take);
  });

  it("un fichier qui arrive après un abandon n'est jamais la prise de la fois suivante", () => {
    const back = film(recording, { kind: "cancel" }, 9_000);
    expect(film(back, { kind: "recorded", clip: "file:///tard.mov" }, 9_200)).toBe(back);
    expect(film(back, { kind: "missed", why: "failed" }, 9_200)).toBe(back);
  });

  it("caméra prise ailleurs : dite après un délai, et tue si l'image finit par venir", () => {
    const waiting = film(NOT_FILMING, { kind: "open" }, 0);
    expect(film(waiting, { kind: "start", room: true }, 100)).toBe(waiting);
    expect(needsClock(waiting)).toBe(true);
    const dark = film(waiting, tick, CAMERA_WAIT_MS);
    expect([dark.step, dark.notice, needsClock(dark)]).toEqual(["ready", "camera", false]);
    expect(film(dark, { kind: "live" }, 9_000).notice).toBe(null);
  });

  it("l'iPhone dit que la caméra ne s'ouvre pas : dit tout de suite, sans attendre le délai ; « Réessayer » la refait", () => {
    const waiting = film(NOT_FILMING, { kind: "open" }, 0);
    const dead = film(waiting, { kind: "dead" }, 200);
    expect([dead.step, dead.live, dead.notice, dead.session, needsClock(dead)]).toEqual(["ready", false, "camera", waiting.session, false]);
    expect([film(dead, { kind: "back" }, 900).session, film(dead, { kind: "back" }, 900).notice]).toEqual([dead.session + 1, null]);
    // Coupée pendant le minuteur ou la prise : rien n'est gardé, et la caméra est refaite à neuf.
    expect([film(counting, { kind: "dead" }, 2_000).notice, film(recording, { kind: "dead" }, 8_000).notice]).toEqual(["camera", "failed"]);
    expect(film(recording, { kind: "dead" }, 8_000)).toMatchObject({ step: "ready", live: false, clip: null, session: recording.session + 1 });
    const take = film(recording, { kind: "recorded", clip: "file:///a.mov" }, 16_100);
    expect(film(take, { kind: "dead" }, 17_000)).toBe(take);
  });

  it("une raison déjà dite n'empêche pas de guetter la caméra qui se rallume", () => {
    const back = film(film(recording, { kind: "away" }, 9_000), { kind: "back" }, 20_000);
    expect([back.notice, needsClock(back)]).toEqual(["interrupted", true]);
    expect(film(back, tick, 20_000 + CAMERA_WAIT_MS).notice).toBe("camera");
  });

  it("la caméra qui ne répond plus ne bloque jamais l'écran", () => {
    const end = 6_000 + 10_000 + FILE_WAIT_MS;
    expect(film(recording, tick, end - 1).step).toBe("recording");
    // La caméra marche, c'est la prise qui a manqué : on le dit ainsi, sous l'image (avant : « ne répond pas »).
    expect([film(recording, tick, end).step, film(recording, tick, end).notice]).toEqual(["ready", "failed"]);
    const saving = film(film(recording, tick, 10_000), { kind: "stop" }, 10_000);
    expect(film(saving, tick, 10_000 + FILE_WAIT_MS).notice).toBe("failed");
  });

  it("plus de place : rien ne se filme, et on le dit ; une prise effacée par l'iPhone ramène à la caméra", () => {
    const full = film(ready, { kind: "start", room: false }, 1_000);
    expect([full.step, full.notice]).toEqual(["ready", "storage"]);
    expect(film(recording, { kind: "missed", why: "storage" }, 12_000).notice).toBe("storage");
    const take = film(recording, { kind: "recorded", clip: "file:///a.mov" }, 16_100);
    expect([film(take, { kind: "gone" }, 17_000).step, film(take, { kind: "gone" }, 17_000).notice]).toEqual(["ready", "gone"]);
    expect(film(take, { kind: "retake", room: false }, 17_000).notice).toBe("storage");
  });

  it("une seconde pression ne relance rien", () => {
    expect(film(counting, { kind: "start", room: true }, 2_000)).toBe(counting);
    expect(film(recording, { kind: "start", room: true }, 7_000)).toBe(recording);
    expect(film(recording, { kind: "flip" }, 7_000)).toBe(recording);
  });
});

describe("ce qui se dit et se dessine", () => {
  it("VoiceOver : 3, 2, 1, puis la moitié de la prise", () => {
    expect([1_000, 2_000, 3_000, 4_000, 5_000].map((at) => spokenCount(film(counting, tick, at)))).toEqual([null, null, "countdown", "countdown", "countdown"]);
    expect([6_500, 11_000, 12_000].map((at) => spokenCount(film(recording, tick, at)))).toEqual([null, "half", null]);
  });

  it("le trait de l'attente avance toujours, n'arrive jamais", () => {
    const shares = [0, 10_000, 60_000, 180_000, 900_000].map(waitShare);
    expect(shares[0]).toBe(0);
    expect([...shares].sort((a, b) => a - b)).toEqual(shares);
    expect(shares.at(-1)!).toBeLessThan(0.97);
  });
});
