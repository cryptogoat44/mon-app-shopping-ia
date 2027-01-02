import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { IG_LATE_VIDEO_MS, IG_PRIME_TIMEOUT_MS, IG_STILL_TIMEOUT_MS, igArriving, igCanTrace, igInitialState, igStep, type IgEvent, type IgOutput, type IgState } from "../src/lib/instagram-official";
import { igCommand, type IgFrameFlags } from "../src/lib/instagram-frame-script";
import { PLAYER_TIMINGS, type HostMessage } from "../src/lib/player-state";

// Build 9, lot « ig-pilotage » : la machine du lecteur Instagram piloté (même
// forme que celle de TikTok). Logique pure : un cas permis et un cas refusé
// par règle.
const message = (m: HostMessage): IgEvent => ({ type: "message", message: m });
const VIDEO_FLAGS: IgFrameFlags = { playable: true, kind: "video", items: 1, itemKinds: ["video"], aspect: 0.5625, durationSeconds: 14, lockedItems: [], muted: false };
const MIXED_FLAGS: IgFrameFlags = { playable: true, kind: "mixed", items: 3, itemKinds: ["photo", "video", "photo"], aspect: 0.8, durationSeconds: null, lockedItems: [], muted: false };

/** Joue une suite d'événements ; rend le dernier résultat et toutes les commandes envoyées. */
function run(events: IgEvent[], start: IgState = igInitialState({ scripted: true, startAt: 3.2 })) {
  let state = start;
  const commands: string[] = [];
  let last: IgOutput = { state, commands: [], timers: [], clearTimers: [], reload: false };
  for (const event of events) {
    last = igStep(state, event);
    state = last.state;
    commands.push(...last.commands);
  }
  return { state, commands, last };
}

const OPENING: IgEvent[] = [
  message({ kind: "embedReady" }),
  message({ kind: "igFound", duration: 14, width: 720, height: 1280 }),
  message({ kind: "igAdopted", currentTime: 0 }),
  message({ kind: "igRect", header: 52, rect: { x: 14.28, y: 52, width: 287.44, height: 511 }, view: { width: 316, height: 563 } }),
];
const READY: IgEvent[] = [...OPENING, message({ kind: "igPrimed", time: 3.2 })];

describe("ouverture : trouver, adopter, amorcer sous le voile", () => {
  it("permis : found → adopt à l'instant d'ouverture (1,5 s pour « adopted ») → amorçage (6 s au plus) → prête, en pause, image confirmée", () => {
    const found = run(OPENING.slice(0, 2));
    expect(found.state.phase).toBe("adopting");
    expect(found.commands).toEqual([igCommand("adopt", 3.2)]);
    expect(found.last.timers).toEqual([{ id: "adopt", ms: PLAYER_TIMINGS.igAdoptMs }]);
    const priming = run(OPENING);
    expect(priming.state.phase).toBe("priming");
    expect(priming.state.layout).toEqual({ header: 52, rect: { x: 14.28, y: 52, width: 287.44, height: 511 } });
    expect(run(OPENING.slice(0, 3)).last.timers).toEqual([{ id: "prime", ms: IG_PRIME_TIMEOUT_MS }]);
    const ready = run(READY);
    expect(ready.state).toMatchObject({ phase: "ready", media: "video", shownTime: 3.2, playing: false, muted: true, frameReady: true, duration: 14, size: { width: 720, height: 1280 } });
    expect(ready.last.clearTimers).toEqual(["prime"]);
    expect(igCanTrace(ready.state)).toBe(true);
  });

  it("refusé : entourer avant la fin de l'amorçage ; « primed » sans adoption ; commandes de lecture avant d'être prête", () => {
    expect(igCanTrace(run(OPENING).state)).toBe(false);
    expect(run([message({ kind: "igPrimed", time: 1 })]).state.phase).toBe("loading");
    const early = run([...OPENING, { type: "play" }, { type: "seek", seconds: 4 }, { type: "step", direction: 1 }, { type: "mute", muted: false }]);
    expect(early.commands).toEqual([igCommand("adopt", 3.2)]);
  });

  it("une publication qui commence par une photo (oui/non) : la photo est adoptée, prête tout de suite, sans amorçage", () => {
    const photo = run([message({ kind: "embedReady" }), message({ kind: "igFlags", flags: MIXED_FLAGS }), message({ kind: "igAdopted", currentTime: 0 })]);
    expect(photo.commands).toEqual([igCommand("adopt", 0)]);
    expect(photo.state).toMatchObject({ phase: "ready", media: "photo", frameReady: true, item: { index: 0, count: 3 } });
    expect(igCanTrace(photo.state)).toBe(true);
    // La photo est adoptée dès les oui/non, souvent avant d'être chargée (autre hôte) : 6 s pour « adopted », pas 1,5 s.
    const asked = run([message({ kind: "embedReady" }), message({ kind: "igFlags", flags: MIXED_FLAGS })]);
    expect(asked.last.timers).toEqual([{ id: "adopt", ms: PLAYER_TIMINGS.igFoundMs }]);
    expect(run([message({ kind: "embedReady" }), message({ kind: "igFlags", flags: MIXED_FLAGS }), { type: "timer", id: "adopt" }]).state).toMatchObject({ phase: "card", cardReason: "not_adopted" });
    // Une vidéo garde 1,5 s (rien à charger : elle est déjà « trouvée »).
    expect(run(OPENING.slice(0, 2)).last.timers).toEqual([{ id: "adopt", ms: PLAYER_TIMINGS.igAdoptMs }]);
    // Une vidéo d'abord : les oui/non n'adoptent rien (on attend la vidéo).
    expect(run([message({ kind: "igFlags", flags: VIDEO_FLAGS })]).commands).toEqual([]);
  });

  it("minuteries : pas de vidéo en 6 s, pas d'« adopted » en 1,5 s, pas d'amorçage en 6 s → la carte telle quelle ; rechargée sans script seulement si le script a touché la page", () => {
    const notFound = run([message({ kind: "embedReady" }), { type: "timer", id: "found" }]);
    // Le script n'a jamais parlé (page de connexion, limite) : passager ; il a parlé : la carte d'Instagram telle quelle.
    expect(notFound.state).toMatchObject({ phase: "card", cardReason: "no_answer", scripted: true });
    const spoke = run([message({ kind: "igFlags", flags: { playable: "unknown", reason: "page_changed" } }), { type: "timer", id: "found" }]);
    expect(spoke.state).toMatchObject({ phase: "card", cardReason: "not_found", scripted: true });
    expect(notFound.last.reload).toBe(false);
    const notAdopted = run([...OPENING.slice(0, 2), { type: "timer", id: "adopt" }]);
    expect(notAdopted.state).toMatchObject({ phase: "card", cardReason: "not_adopted", scripted: false });
    expect(notAdopted.last.reload).toBe(true);
    const notPrimed = run([...OPENING, { type: "timer", id: "prime" }]);
    expect(notPrimed.state).toMatchObject({ phase: "card", cardReason: "not_primed", scripted: false });
    expect(notPrimed.last.reload).toBe(true);
    // Refusé : une minuterie d'une autre étape ne fait rien.
    expect(run([...READY, { type: "timer", id: "found" }, { type: "timer", id: "prime" }]).state.phase).toBe("ready");
  });

  it("filets du script : aucune vidéo, ou oui/non « non lisible » → la carte, sans recharger (l'écran montrera « À voir dans Instagram ») ; « inconnu » → on attend", () => {
    expect(run([message({ kind: "igError", code: "no_video" })]).state).toMatchObject({ phase: "card", cardReason: "no_video" });
    expect(run([message({ kind: "igFlags", flags: { playable: false, reason: "music_locked" } })]).state).toMatchObject({ phase: "card", cardReason: "not_playable" });
    const unknown = run([message({ kind: "igFlags", flags: { playable: "unknown", reason: "page_changed" } })]);
    expect(unknown.state.phase).toBe("loading");
    expect(unknown.last.reload).toBe(false);
    // Après l'adoption, « no_video » ne compte plus.
    expect(run([...READY, message({ kind: "igError", code: "no_video" })]).state.phase).toBe("ready");
  });

  // 1er janvier 2027 (vraies pages) : le lecteur d'Instagram est parfois demandé à part ; refusée trop tôt, la vidéo
  // n'arrivait jamais, chaque page rouverte recommençant de zéro.
  it("la page dit que la vidéo se lit, sans l'avoir posée une seconde après : on l'attend encore, une fois ; elle arrive → adoptée ; sinon « no_video »", () => {
    const readable = { playable: true as const, kind: "video" as const, items: 1, itemKinds: ["video" as const], aspect: 0.5625, durationSeconds: 12, lockedItems: [], muted: false };
    const LATE = [message({ kind: "embedReady" }), message({ kind: "igFlags", flags: readable }), message({ kind: "igError", code: "no_video" })];
    const waiting = run(LATE);
    expect(waiting.state.phase).toBe("loading");
    expect(waiting.last.timers).toEqual([{ id: "found", ms: IG_LATE_VIDEO_MS }]);
    expect(run([...LATE, message({ kind: "igFound", duration: 12, width: 720, height: 1280 })]).state).toMatchObject({ phase: "adopting", media: "video" });
    expect(run([...LATE, { type: "timer", id: "found" }]).state).toMatchObject({ phase: "card", cardReason: "no_video" });
    expect(run([...LATE, message({ kind: "igError", code: "no_video" })]).state).toMatchObject({ phase: "card", cardReason: "no_video" });
  });

  it("à l'adresse d'une vidéo (« /reel/ »), la couverture seule n'est jamais prise pour une photo : page vide, à rouvrir ; une publication « /p/ » garde sa photo", () => {
    const cover: HostMessage = { kind: "igFlags", flags: { playable: true, kind: "photos", items: 1, itemKinds: ["photo"], aspect: 0.5625, durationSeconds: null, lockedItems: [], muted: true } };
    const reel = igStep(igInitialState({ scripted: true, reel: true }), message(cover));
    expect(reel.state).toMatchObject({ phase: "card", cardReason: "no_video", flags: null });
    expect(igStep(igInitialState({ scripted: true }), message(cover)).state).toMatchObject({ phase: "adopting", media: "photo" });
  });

  it("une seule photo (vraies pages, 9 décembre) : « inconnu », puis les oui/non « photos, 1 élément » du filet → la photo adoptée, prête", () => {
    const single = { playable: true as const, kind: "photos" as const, items: 1, itemKinds: ["photo" as const], aspect: 0.8, durationSeconds: null, lockedItems: [], muted: true };
    const asked = run([message({ kind: "embedReady" }), message({ kind: "igFlags", flags: { playable: "unknown", reason: "page_changed" } }), message({ kind: "igFlags", flags: single })]);
    expect(asked.state).toMatchObject({ phase: "adopting", media: "photo" });
    expect(asked.commands.some((command) => command.includes('"adopt"'))).toBe(true);
    const ready = run([message({ kind: "embedReady" }), message({ kind: "igFlags", flags: { playable: "unknown", reason: "page_changed" } }), message({ kind: "igFlags", flags: single }), message({ kind: "igAdopted", currentTime: 0 })]);
    expect(ready.state).toMatchObject({ phase: "ready", media: "photo", frameReady: true });
  });

  it("script coupé (interrupteur, origine illisible) : la carte telle quelle dès le départ, aucune commande", () => {
    const off = run([...READY, { type: "play" }], igInitialState({ scripted: false }));
    expect(off.state).toMatchObject({ phase: "card", cardReason: "script_off" });
    expect(off.commands).toEqual([]);
  });
});

describe("mode Économie d'énergie : lecture refusée", () => {
  it("à l'amorçage → « Touchez la vidéo pour la préparer » (needsTap prepare), sans minuterie ; le toucher dans la page amorce → prête", () => {
    const refused = run([...OPENING, message({ kind: "igTrouble", code: "prime_rejected" })]);
    expect(refused.state).toMatchObject({ phase: "needsTap", needsTap: "prepare" });
    expect(refused.last.clearTimers).toEqual(["prime"]);
    expect(igCanTrace(refused.state)).toBe(false);
    const tapped = run([...OPENING, message({ kind: "igTrouble", code: "prime_rejected" }), message({ kind: "igPrimed", time: 3.2 })]);
    expect(tapped.state).toMatchObject({ phase: "ready", needsTap: null, frameReady: true });
  });

  it("jamais d'impasse : après le toucher, l'amorçage relancé bute sur un saut bloqué (seek_stuck) → la carte telle quelle, rechargée sans script", () => {
    const stuck = run([...OPENING, message({ kind: "igTrouble", code: "prime_rejected" }), message({ kind: "igTrouble", code: "seek_stuck" })]);
    expect(stuck.state).toMatchObject({ phase: "card", cardReason: "not_primed", scripted: false, needsTap: null });
    expect(stuck.last.reload).toBe(true);
    // Refusé : prête (en pause), un saut bloqué ne fait pas quitter le lecteur (« Image en chargement… »).
    expect(run([...READY, { type: "seek", seconds: 7 }, message({ kind: "igTrouble", code: "seek_stuck" })]).state.phase).toBe("ready");
  });

  it("à la lecture (son coupé puis second essai, côté script) → needsTap play ; un « playing » venu du toucher efface la consigne", () => {
    const refused = run([...READY, { type: "play" }, message({ kind: "igError", code: "play_rejected" })]);
    expect(refused.state).toMatchObject({ needsTap: "play", playing: false });
    const played = run([...READY, { type: "play" }, message({ kind: "igError", code: "play_rejected" }), message({ kind: "state", state: "playing" })]);
    expect(played.state).toMatchObject({ needsTap: null, playing: true });
  });
});

describe("lecture, pause, son", () => {
  it("permis : le premier Lecture ouvre le son (unMute puis play) ; les suivants, play seul ; pause → l'image de la pause est confirmée", () => {
    const first = run([...READY, { type: "play" }]);
    expect(first.commands.slice(1)).toEqual([igCommand("unMute"), igCommand("play")]);
    expect(first.state).toMatchObject({ playing: true, muted: false, unmuteOnPlay: false, frameReady: false });
    const paused = run([...READY, { type: "play" }, message({ kind: "state", state: "playing" }), { type: "pause" }, message({ kind: "state", state: "paused" })]);
    expect(paused.commands.slice(-1)).toEqual([igCommand("pause")]);
    expect(igCanTrace(paused.state)).toBe(false);
    const confirmed = igStep(paused.state, message({ kind: "igFrame", time: 5.48, target: null, exact: false, queued: false })).state;
    expect(confirmed).toMatchObject({ shownTime: 5.48, requested: 5.48, frameReady: true });
    const again = run([...READY, { type: "play" }, { type: "pause" }, { type: "play" }]);
    expect(again.commands.slice(1)).toEqual([igCommand("unMute"), igCommand("play"), igCommand("pause"), igCommand("play")]);
  });

  it("le temps de la barre suit l'image montrée pendant la lecture ; refusé : un temps reçu en pause ne la déplace pas", () => {
    const playing = run([...READY, { type: "play" }, message({ kind: "time", currentTime: 4.1, duration: 14 })]);
    expect(playing.state.shownTime).toBe(4.1);
    expect(run([...READY, message({ kind: "time", currentTime: 9, duration: 14 })]).state.shownTime).toBe(3.2);
  });

  it("toggle et toucher du bouclier : lecture puis pause ; refusé pendant une consigne de toucher", () => {
    expect(run([...READY, { type: "toggle" }]).commands.slice(-1)).toEqual([igCommand("play")]);
    expect(run([...READY, message({ kind: "igTap" })]).commands.slice(-1)).toEqual([igCommand("play")]);
    expect(run([...READY, { type: "play" }, message({ kind: "igTap" })]).commands.slice(-1)).toEqual([igCommand("pause")]);
    // Refusé : pendant « Touchez la vidéo pour la lancer », le toucher appartient au script (aucune commande de plus).
    expect(run([...READY, { type: "play" }, message({ kind: "igError", code: "play_rejected" }), message({ kind: "igTap" })]).commands).toEqual([
      igCommand("adopt", 3.2),
      igCommand("unMute"),
      igCommand("play"),
    ]);
  });

  it("son : couper et rendre ; le premier Lecture ne rouvre plus le son si la personne l'a réglé", () => {
    const muted = run([...READY, { type: "mute", muted: true }, { type: "play" }]);
    expect(muted.commands.slice(1)).toEqual([igCommand("mute"), igCommand("play")]);
    expect(muted.state.muted).toBe(true);
  });
});

describe("sauts : la barre et ‹ › affichent l'image MONTRÉE, jamais l'instant demandé", () => {
  it("permis : seek → couche inactive jusqu'à l'image du dernier saut ; une image d'un saut dépassé ne réactive rien", () => {
    const asked = run([...READY, { type: "seek", seconds: 5 }, { type: "seek", seconds: 6 }]);
    expect(asked.commands.slice(1)).toEqual([igCommand("seekTo", 5), igCommand("seekTo", 6)]);
    expect(asked.state).toMatchObject({ requested: 6, frameReady: false, shownTime: 3.2 });
    const stale = igStep(asked.state, message({ kind: "igFrame", time: 5, target: 5, exact: true, queued: true })).state;
    expect(stale).toMatchObject({ shownTime: 5, frameReady: false });
    const done = igStep(stale, message({ kind: "igFrame", time: 5.96, target: 6, exact: true, queued: false })).state;
    expect(done).toMatchObject({ shownTime: 5.96, frameReady: true });
    expect(igCanTrace(done)).toBe(true);
  });

  it("refusé : l'image d'une pause (target nul) arrivée pendant un saut ne le confirme pas", () => {
    const seeking = run([...READY, { type: "seek", seconds: 8 }]);
    expect(igStep(seeking.state, message({ kind: "igFrame", time: 3.2, target: null, exact: false, queued: false })).state.frameReady).toBe(false);
  });

  it("pas ‹ › d'un dixième, à partir du dernier saut demandé ; borné à [0, durée]", () => {
    const steps = run([...READY, { type: "step", direction: 1 }, { type: "step", direction: 1 }, { type: "step", direction: -1 }]);
    expect(steps.commands.slice(1)).toEqual([igCommand("seekTo", 3.3), igCommand("seekTo", 3.4), igCommand("seekTo", 3.3)]);
    const bounded = run([...READY, { type: "seek", seconds: 99 }, { type: "seek", seconds: -2 }, { type: "seek", seconds: Number.NaN }]);
    expect(bounded.commands.slice(1)).toEqual([igCommand("seekTo", 14), igCommand("seekTo", 0)]);
  });

  it("‹ › pendant la lecture : le pas part de l'image montrée (« time »), jamais du dernier instant de pause", () => {
    const playing: IgEvent[] = [...READY, { type: "play" }, message({ kind: "state", state: "playing" }), message({ kind: "time", currentTime: 5, duration: 14 })];
    const next = run([...playing, { type: "step", direction: 1 }]);
    expect(next.commands.slice(-1)).toEqual([igCommand("seekTo", 5.1)]);
    // Deux touchers rapides s'additionnent ; une fois le saut confirmé (la vidéo joue toujours), le pas repart de l'image montrée.
    expect(run([...playing, { type: "step", direction: 1 }, { type: "step", direction: 1 }]).commands.slice(-1)).toEqual([igCommand("seekTo", 5.2)]);
    const confirmed = run([...playing, { type: "step", direction: 1 }, message({ kind: "igFrame", time: 5.1, target: 5.1, exact: true, queued: false }), message({ kind: "time", currentTime: 6.4, duration: 14 }), { type: "step", direction: -1 }]);
    expect(confirmed.commands.slice(-1)).toEqual([igCommand("seekTo", 6.3)]);
    // Lecture lancée par le toucher du membre après un refus (« playing » sans notre « play »), un saut fait entre-temps
    // en pause : le pas part aussi de l'image montrée.
    const tapped = run([
      ...READY,
      { type: "play" },
      message({ kind: "igError", code: "play_rejected" }),
      { type: "seek", seconds: 8 },
      message({ kind: "igFrame", time: 8, target: 8, exact: true, queued: false }),
      message({ kind: "state", state: "playing" }),
      message({ kind: "time", currentTime: 10, duration: 14 }),
      { type: "step", direction: 1 },
    ]);
    expect(tapped.commands.slice(-1)).toEqual([igCommand("seekTo", 10.1)]);
    // Refusé : un saut qui attend encore son image au « playing » reste la base du pas suivant.
    expect(run([...READY, { type: "play" }, { type: "seek", seconds: 9 }, message({ kind: "state", state: "playing" }), { type: "step", direction: 1 }]).commands.slice(-1)).toEqual([igCommand("seekTo", 9.1)]);
    // Refusé : en pause, le pas part toujours du dernier saut demandé.
    expect(run([...READY, { type: "seek", seconds: 8 }, { type: "step", direction: 1 }]).commands.slice(-1)).toEqual([igCommand("seekTo", 8.1)]);
  });

  it("un saut fait pendant la lecture puis la pause : l'image de la pause est confirmée, on peut entourer ; refusé : saut pas encore confirmé", () => {
    const playing: IgEvent[] = [...READY, { type: "play" }, message({ kind: "state", state: "playing" }), message({ kind: "time", currentTime: 5, duration: 14 }), { type: "step", direction: 1 }];
    const paused = run([
      ...playing,
      message({ kind: "igFrame", time: 5.1, target: 5.1, exact: true, queued: false }),
      { type: "pause" },
      message({ kind: "state", state: "paused" }),
      message({ kind: "igFrame", time: 5.6, target: null, exact: true, queued: false }),
    ]);
    expect(paused.state).toMatchObject({ seeking: false, frameReady: true, shownTime: 5.6, requested: 5.6 });
    expect(igCanTrace(paused.state)).toBe(true);
    // Pendant la lecture, l'image du saut ne rend pas le tracé possible (la vidéo joue).
    const stillPlaying = run([...playing, message({ kind: "igFrame", time: 5.1, target: 5.1, exact: true, queued: false })]);
    expect(stillPlaying.state).toMatchObject({ playing: true, seeking: false, frameReady: false });
    expect(igCanTrace(stillPlaying.state)).toBe(false);
    // Refusé : le saut n'a pas encore son image à la pause → l'image de la pause n'est pas prise, puis celle du saut l'est.
    const early = run([...playing, { type: "pause" }, message({ kind: "igFrame", time: 5.3, target: null, exact: true, queued: false })]);
    expect(early.state.frameReady).toBe(false);
    expect(igStep(early.state, message({ kind: "igFrame", time: 5.1, target: 5.1, exact: true, queued: false })).state.frameReady).toBe(true);
  });

  it("saut bloqué après la relance (seek_stuck) → « Image en chargement… », couche inactive ; l'image arrivée plus tard la rend", () => {
    const stuck = run([...READY, { type: "seek", seconds: 7 }, message({ kind: "igTrouble", code: "seek_stuck" })]);
    expect(stuck.state).toMatchObject({ loadingFrame: true, frameReady: false });
    expect(igCanTrace(stuck.state)).toBe(false);
    const late = igStep(stuck.state, message({ kind: "igFrame", time: 7, target: 7, exact: true, queued: false })).state;
    expect(late).toMatchObject({ loadingFrame: false, frameReady: true });
    // Pendant l'amorçage, un saut bloqué = la panne du build 6 : la carte telle quelle.
    expect(run([...OPENING, message({ kind: "igTrouble", code: "seek_stuck" })]).state).toMatchObject({ phase: "card", cardReason: "not_primed" });
  });
});

describe("carrousel : élément par élément, le script presse les flèches", () => {
  const PHOTO_READY: IgEvent[] = [message({ kind: "embedReady" }), message({ kind: "igFlags", flags: MIXED_FLAGS }), message({ kind: "igAdopted", currentTime: 0 })];

  it("permis : goToItem(1) → commande item ; l'élément vidéo arrive → amorçage, puis prête ; l'élément photo → prête tout de suite", () => {
    const asked = run([...PHOTO_READY, { type: "goToItem", index: 1 }]);
    expect(asked.commands.slice(-1)).toEqual([igCommand("item", 1)]);
    expect(asked.state.frameReady).toBe(false);
    const video = run([...PHOTO_READY, { type: "goToItem", index: 1 }, message({ kind: "igItem", index: 1, media: "video" }), message({ kind: "igFound", duration: 9, width: 720, height: 1280 })]);
    expect(video.state).toMatchObject({ phase: "priming", media: "video", item: { index: 1, count: 3 }, duration: 9 });
    expect(igStep(video.state, message({ kind: "igPrimed", time: 0 })).state).toMatchObject({ phase: "ready", frameReady: true });
    const photo = run([...PHOTO_READY, { type: "goToItem", index: 2 }, message({ kind: "igItem", index: 2, media: "photo" })]);
    expect(photo.state).toMatchObject({ phase: "ready", media: "photo", frameReady: true, item: { index: 2, count: 3 } });
  });

  // Retour du fondateur sur le build 14 (26 décembre 2026) : « lorsque je reviens à la première photo qui n'est pas une
  // vidéo dans la publication, j'ai un bug et ce n'est pas la première photo ». La photo rejointe est annoncée deux fois :
  // par sa copie (la vidéo d'avant se voit encore autour), puis une fois calée ; l'image n'est prise qu'à la seconde.
  it("publication mêlée, retour à une photo : « en arrivée » jusqu'à la seconde annonce ; jamais pour des photos seules, une vidéo, l'ouverture", () => {
    const VIDEO_ITEM: IgEvent[] = [...PHOTO_READY, { type: "goToItem", index: 1 }, message({ kind: "igItem", index: 1, media: "video" }), message({ kind: "igPrimed", time: 0 })];
    expect(igArriving(run(PHOTO_READY).state, true)).toBe(false);
    // Le vrai script annonce aussi la photo adoptée, une seule fois : ce n'est pas une arrivée (l'image de l'ouverture
    // attendait deux secondes au lieu d'un cinquième).
    const opened = run([...PHOTO_READY, message({ kind: "igItem", index: 0, media: "photo" })]).state;
    expect(opened).toMatchObject({ phase: "ready", announced: 0 });
    expect(igArriving(opened, true)).toBe(false);
    expect(run([...PHOTO_READY, message({ kind: "igItem", index: 0, media: "photo" }), { type: "goToItem", index: 2 }, message({ kind: "igItem", index: 2, media: "photo" })]).state.announced).toBe(1);
    expect(igArriving(run(VIDEO_ITEM).state, true)).toBe(false);
    const back = run([...VIDEO_ITEM, { type: "goToItem", index: 0 }]).state;
    expect(back.announced).toBe(0);
    const preview = igStep(back, message({ kind: "igItem", index: 0, media: "photo" })).state;
    expect(igCanTrace(preview)).toBe(true);
    expect(igArriving(preview, true)).toBe(true);
    expect(igArriving(preview, false)).toBe(false);
    const settled = igStep(preview, message({ kind: "igItem", index: 0, media: "photo" })).state;
    expect(settled.announced).toBe(2);
    expect(igArriving(settled, true)).toBe(false);
    // La photo suivante repart de zéro.
    expect(igArriving(run([...VIDEO_ITEM, { type: "goToItem", index: 0 }, message({ kind: "igItem", index: 0, media: "photo" }), message({ kind: "igItem", index: 0, media: "photo" }), { type: "goToItem", index: 2 }, message({ kind: "igItem", index: 2, media: "photo" })]).state, true)).toBe(true);
  });

  // Relecture des retours du build 14 : chaque vidéo d'une publication se lit désormais toute seule.
  it("le son coupé par le membre le reste d'une vidéo à l'autre ; sans son choix, la vidéo rejointe s'ouvre avec le son", () => {
    const toVideo: IgEvent[] = [{ type: "goToItem", index: 1 }, message({ kind: "igItem", index: 1, media: "video" }), message({ kind: "igPrimed", time: 0 })];
    const toPhoto: IgEvent[] = [{ type: "goToItem", index: 0 }, message({ kind: "igItem", index: 0, media: "photo" })];
    const heard = run([...PHOTO_READY, ...toVideo, { type: "play" }, ...toPhoto, ...toVideo, { type: "play" }]);
    expect(heard.last.commands).toEqual([igCommand("unMute"), igCommand("play")]);
    const cut = run([...PHOTO_READY, ...toVideo, { type: "play" }, { type: "mute", muted: true }, ...toPhoto, ...toVideo, { type: "play" }]);
    expect(cut.last.commands).toEqual([igCommand("play")]);
    expect(cut.state).toMatchObject({ playing: true, muted: true });
    // Il le rouvre : les suivantes repartent avec le son.
    const back = run([{ type: "mute", muted: false }, ...toPhoto, ...toVideo, { type: "play" }], cut.state);
    expect(back.last.commands).toEqual([igCommand("unMute"), igCommand("play")]);
  });

  it("réseau lent : la lecture lancée pendant un saut puis arrêtée → l'image du saut, arrivée après, est entourable (elle ne l'était plus jamais)", () => {
    const landed = message({ kind: "igFrame", time: 7, target: 7, exact: true, queued: false });
    const stopped = run([...READY, { type: "seek", seconds: 7 }, { type: "play" }, message({ kind: "state", state: "paused" })]);
    expect(igCanTrace(stopped.state)).toBe(false);
    expect(igCanTrace(igStep(stopped.state, landed).state)).toBe(true);
    expect(igStep(stopped.state, landed).state).toMatchObject({ shownTime: 7, requested: 7 });
    // Refusé : l'image d'un ancien saut quand un autre attend, ou une image encore en file.
    const asked = run([...READY, { type: "seek", seconds: 3 }, { type: "seek", seconds: 7 }]);
    expect(igCanTrace(igStep(asked.state, message({ kind: "igFrame", time: 3, target: 3, exact: true, queued: false })).state)).toBe(false);
    expect(igCanTrace(igStep(stopped.state, message({ kind: "igFrame", time: 3, target: 3, exact: true, queued: true })).state)).toBe(false);
  });

  it("l'app en retrait pendant une pause : l'image montrée reste entourable au retour ; une vraie pause attend la sienne", () => {
    expect(igCanTrace(run([...READY, { type: "pause" }]).state)).toBe(true);
    expect(igCanTrace(run([...READY, { type: "play" }, { type: "pause" }]).state)).toBe(false);
  });

  it("refusé : « en lecture » annoncé par la vidéo quittée, après la demande de la suivante (elle ne se serait plus lue toute seule)", () => {
    const VIDEO_ITEM: IgEvent[] = [...PHOTO_READY, { type: "goToItem", index: 1 }, message({ kind: "igItem", index: 1, media: "video" }), message({ kind: "igPrimed", time: 0 }), { type: "play" }];
    const leaving = run([...VIDEO_ITEM, { type: "goToItem", index: 2 }, message({ kind: "state", state: "playing" })]);
    expect(leaving.state).toMatchObject({ navigating: true, playing: false });
    // Sans demande en cours, l'annonce compte toujours.
    expect(run([...VIDEO_ITEM, { type: "pause" }, message({ kind: "state", state: "playing" })]).state.playing).toBe(true);
  });

  it("refusé : pendant une flèche, l'image de la pause de la vidéo quittée ne réactive pas la couche", () => {
    const VIDEO_ITEM: IgEvent[] = [...PHOTO_READY, { type: "goToItem", index: 1 }, message({ kind: "igItem", index: 1, media: "video" }), message({ kind: "igPrimed", time: 0 })];
    const leaving = run([...VIDEO_ITEM, { type: "goToItem", index: 2 }, message({ kind: "igFrame", time: 0, target: null, exact: false, queued: false })]);
    expect(leaving.state).toMatchObject({ navigating: true, frameReady: false });
    expect(igStep(leaving.state, message({ kind: "igItem", index: 2, media: "photo" })).state).toMatchObject({ navigating: false, frameReady: true, media: "photo" });
  });

  it("refusé : un numéro hors de la publication, négatif, à virgule, ou l'élément déjà montré → aucune commande", () => {
    const none = run([...PHOTO_READY, { type: "goToItem", index: 3 }, { type: "goToItem", index: -1 }, { type: "goToItem", index: 1.5 }, { type: "goToItem", index: 0 }]);
    expect(none.commands).toEqual([igCommand("adopt", 0)]);
  });

  it("élément introuvable après une flèche, ou vidéo retirée → la carte telle quelle, rechargée sans script", () => {
    const lost = run([...PHOTO_READY, { type: "goToItem", index: 1 }, message({ kind: "igTrouble", code: "item_lost" })]);
    expect(lost.state).toMatchObject({ phase: "card", cardReason: "lost" });
    expect(lost.last.reload).toBe(true);
    expect(run([...READY, message({ kind: "igError", code: "video_lost" })]).last.reload).toBe(true);
  });
});

describe("après le repli : plus rien ne bouge", () => {
  it("refusé : en carte, ni message ni commande ne changent l'état", () => {
    const card = run([...READY, message({ kind: "igError", code: "video_lost" })]);
    const after = run([message({ kind: "igPrimed", time: 1 }), { type: "play" }, { type: "seek", seconds: 2 }, message({ kind: "igFound", duration: 3, width: 1, height: 1 })], card.state);
    expect(after.state).toEqual(card.state);
    expect(after.commands).toEqual([]);
  });
});

describe("textes du lot (FR et EN), lus par l'écran au branchement", () => {
  it("« Touchez la vidéo pour la préparer. » et « Image en chargement… », dans les deux langues", async () => {
    const { fr } = await import("../src/i18n/fr");
    const { en } = await import("../src/i18n/en");
    expect(fr.player.igPilot).toEqual({ tapToPrepare: "Touchez la vidéo pour la préparer.", frameLoading: "Image en chargement…" });
    expect(en.player.igPilot).toEqual({ tapToPrepare: "Tap the video to get it ready.", frameLoading: "Loading the frame…" });
    // Réutilisés tels quels : « Touchez la vidéo pour la lancer. » (lecture refusée), « Vidéo Instagram de @… », « Ouvrir dans Instagram ».
    expect(fr.player.tapToPlay).toBe("Touchez la vidéo pour la lancer.");
    expect(fr.player.videoBy("Instagram", "compte")).toBe("Vidéo Instagram de @compte");
    expect(fr.player.openIn("Instagram")).toBe("Ouvrir dans Instagram");
  });
});

describe("retours du build 14 : réseau lent", () => {
  const PLAYING: IgEvent[] = [...READY, { type: "play" }, message({ kind: "state", state: "playing" }), message({ kind: "time", currentTime: 5, duration: 14 })];

  it("l'image d'une pause jamais annoncée est redemandée après 1 s : rien ne reste impossible à entourer", () => {
    const paused = run([...PLAYING, { type: "pause" }]);
    expect(paused.last.timers).toEqual([{ id: "still", ms: IG_STILL_TIMEOUT_MS }]);
    const asked = igStep(paused.state, { type: "timer", id: "still" });
    expect(asked.commands).toEqual([igCommand("seekTo", 5)]);
    expect(igCanTrace(igStep(asked.state, message({ kind: "igFrame", time: 5, target: 5, exact: true, queued: false })).state)).toBe(true);
  });

  it("réseau très lent : un saut encore en route, Lecture puis Pause → c'est l'image de CE saut qui est redemandée, jamais celle d'avant", () => {
    const paused = run([...PLAYING, { type: "pause" }, { type: "seek", seconds: 9 }, { type: "play" }, { type: "pause" }]);
    expect(igStep(paused.state, { type: "timer", id: "still" }).commands).toEqual([igCommand("seekTo", 9)]);
    // Son image arrivée, ou la vidéo repartie de là : l'instant montré fait foi à nouveau.
    expect(igStep(paused.state, message({ kind: "igFrame", time: 9, target: 9, exact: true, queued: false })).state).toMatchObject({ aim: null, frameReady: true, shownTime: 9 });
    const later = run([{ type: "play" }, message({ kind: "time", currentTime: 9.6, duration: 14 }), { type: "pause" }], paused.state);
    expect(igStep(later.state, { type: "timer", id: "still" }).commands).toEqual([igCommand("seekTo", 9.6)]);
    // Un autre élément : rien à retrouver de la vidéo quittée.
    expect(run([{ type: "goToItem", index: 1 }, message({ kind: "igItem", index: 1, media: "video" })], { ...paused.state, item: { index: 0, count: 3 } }).state.aim).toBeNull();
  });

  it("refusé : image déjà là, vidéo repartie, saut en route, saut qui bute, déjà en pause", () => {
    const still: IgEvent = { type: "timer", id: "still" };
    const landed = message({ kind: "igFrame", time: 5.02, target: null, exact: true, queued: false });
    const cases: IgEvent[][] = [
      [...PLAYING, { type: "pause" }, landed],
      [...PLAYING, { type: "pause" }, { type: "play" }],
      [...PLAYING, { type: "pause" }, { type: "seek", seconds: 8 }],
      [...PLAYING, { type: "pause" }, message({ kind: "igTrouble", code: "seek_stuck" })],
    ];
    for (const events of cases) {
      const before = run(events).state;
      const after = igStep(before, still);
      expect(after.commands).toEqual([]);
      expect(after.state).toEqual(before);
    }
    expect(run([...READY, { type: "pause" }]).last.timers).toEqual([]);
  });

  it("la durée est celle de la vidéo montrée : jamais celle de la vidéo d'avant (un moment gardé plus loin y était ramené)", () => {
    // À l'ouverture, l'annonce de la vidéo adoptée (ordre réel du script : « adopted » puis « item ») garde la sienne.
    expect(run([...OPENING, message({ kind: "igItem", index: 0, media: "video" }), message({ kind: "igPrimed", time: 3.2 })]).state).toMatchObject({ duration: 14, shownTime: 3.2 });
    const next = run([...READY, message({ kind: "igItem", index: 1, media: "video" })]).state;
    expect(next.duration).toBeNull();
    const primed = igStep(next, message({ kind: "igPrimed", time: 0 })).state;
    expect(igStep(primed, { type: "seek", seconds: 20 }).commands).toEqual([igCommand("seekTo", 20)]);
    // Elle arrive avec la première annonce de temps, même en pause ; l'instant montré, lui, ne bouge pas.
    expect(igStep(primed, message({ kind: "time", currentTime: 3, duration: 30 })).state).toMatchObject({ duration: 30, shownTime: 0 });
    // Une durée connue n'est pas remplacée en pause.
    expect(run([...READY, message({ kind: "time", currentTime: 9, duration: 99 })]).state.duration).toBe(14);
  });
});

describe("les fichiers du lot", () => {
  const read = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");
  const files = ["src/lib/instagram-official.ts", "src/lib/use-instagram-player.ts", "src/lib/instagram-frame-script.ts"];

  it("refusé : téléchargement, réseau, fichiers du téléphone, lecteur vidéo de l'app, statistiques, texte d'interface", () => {
    for (const path of files) {
      const source = read(path);
      expect(source, path).not.toMatch(/from "[^"]*(media-library|server-media|media-acquire|instagram-fetch|instagram-media|expo-video|expo-file-system|\/api)"/);
      expect(source, path).not.toMatch(/\bfetch\(|XMLHttpRequest|downloadFileAsync|\btrack\(/);
      expect(source, path).not.toMatch(/from "@\/i18n|useT\(|i18n/);
    }
  });

  it("le crochet : la vue web reçoit le script au début de la page, une clé qui change au repli, et les commandes passent par postMessage", () => {
    const hook = read("src/lib/use-instagram-player.ts");
    expect(hook).toContain("webRef.current?.postMessage(command)");
    expect(hook).toContain("if (out.reload) setGeneration((value) => value + 1);");
    expect(hook).toContain("frameScript: state.scripted && script ? script : undefined");
    expect(hook).toContain("allowed ? instagramPilotScript(hostOrigin(baseUrl)) : null");
    const player = read("src/components/embedded-player.tsx");
    expect(player).toContain("injectedJavaScriptBeforeContentLoaded: p.frameScript, injectedJavaScriptBeforeContentLoadedForMainFrameOnly: false");
  });

  it("rien n'est branché : aucun écran n'utilise encore le crochet (le lot de branchement le fera)", () => {
    const screen = read("src/app/(app)/spot/lecteur.tsx");
    expect(screen).not.toContain("useInstagramPlayer");
    expect(screen).not.toContain("instagramPilotScript");
  });
});
