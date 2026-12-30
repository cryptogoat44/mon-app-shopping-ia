import { describe, expect, it } from "vitest";
import {
  PHOTO_COUNT_LATE_MS,
  PHOTO_PROBE_INDEX,
  PHOTO_PROBE_MS,
  TIKTOK_BUSY_RETRY_MS,
  TIKTOK_PRIME_SEEK_WAIT_MS,
  TIKTOK_SEEK_SPACING_MS,
  canGoForward,
  createSeekScheduler,
  officialTikTokTarget,
  tiktokLayersShown,
  tiktokRevealed,
  tiktokStart,
  tiktokStep,
  type TikTokCommand,
  type TikTokEvent,
  type TikTokState,
  type TikTokTimer,
} from "../src/lib/tiktok-official";
import {
  OFFICIAL_BELOW_VIDEO,
  OFFICIAL_NAV_HEIGHT,
  TIKTOK_PLAYER_SCALE,
  officialFrame,
  photoPositionText,
  tiktokWholeCrop,
  tiktokWholeZone,
} from "../src/lib/official-layout";
import {
  DOUBLE_TAP_MS,
  DOUBLE_TAP_SLOP_PT,
  ZOOM_IDENTITY,
  ZOOM_MAX,
  clampTransform,
  fromImage,
  isZoomed,
  pinchEnd,
  pinchUpdate,
  registerTap,
  singleTapRelaunches,
  toImage,
  toggleZoom,
  viewTransform,
  zoneToImage,
  zoomAround,
} from "../src/lib/zoom-view";
import { captureAllowed, createPosedImageKeeper, createSnapshotCapture, snapshotFailure, stillWantsImage } from "../src/lib/player-capture-rules";
import { BLANK_ZONE, PLAYER_TIMINGS, navigateCommand, parseHostMessage, isPlayerAnswer, type HostMessage } from "../src/lib/player-state";
import { HOST_MESSAGE_SOURCE } from "../src/lib/player-host-page";
import { MIN_CROP } from "../src/lib/crop-geometry";
import { circledHeight, LAUNCH_TITLE_BLOCK } from "../src/lib/viewer-state";
import { photoFrameHeight, searchButtonVisible } from "../src/lib/words-outcome";
import type { PieceZone } from "../src/lib/piece-trace";

// Build 9, lot « TikTok officiel » : le lecteur officiel de TikTok piloté par notre écran. Logique pure : la machine du
// lecteur (amorçage, photos, gardes, fin, erreurs, sauts), la géométrie des croquis v3, le zoom ×2, l'image posée.

// ---- Outils : jouer une suite d'événements ----
const message = (value: HostMessage, now = 0): TikTokEvent => ({ type: "message", message: value, now });
const timerEvent = (name: TikTokTimer, now = 0): TikTokEvent => ({ type: "timer", name, now });
function play(start: TikTokState, events: readonly TikTokEvent[]): { state: TikTokState; commands: TikTokCommand[] } {
  let state = start;
  const commands: TikTokCommand[] = [];
  for (const event of events) {
    const step = tiktokStep(state, event);
    state = step.state;
    commands.push(...step.commands);
  }
  return { state, commands };
}
/** Les commandes qui partent vers le lecteur (sans les minuteries). */
const outgoing = (commands: readonly TikTokCommand[]) => commands.filter((command) => command.kind !== "timer" && command.kind !== "cancel");
const READY: HostMessage = { kind: "ready" };
const PLAYING: HostMessage = { kind: "state", state: "playing" };
const PAUSED: HostMessage = { kind: "state", state: "paused" };
const ENDED: HostMessage = { kind: "state", state: "ended" };
const time = (currentTime: number, duration = 10): HostMessage => ({ kind: "time", currentTime, duration });
const image = (index: number): HostMessage => ({ kind: "image", index });
const error = (code: number): HostMessage => ({ kind: "error", code, errorType: null });

/** Une vidéo amorcée à `at` (prête, en pause), durée 10 s. */
function primedVideo(at = 0) {
  return play(tiktokStart({ kind: "video", startAt: at }).state, [message(READY), message(PLAYING), message(time(0.1)), message(PAUSED), timerEvent("primeSeek")]).state;
}
/** Des photos prêtes : 6 photos, la photo 0. */
function readyPhotos(photoIndex = 0) {
  return play(tiktokStart({ kind: "photos", photoIndex }).state, [message(READY), message(image(5)), message(image(photoIndex))]).state;
}

describe("la machine : ouverture en pause d'une vidéo (amorçage sous le voile)", () => {
  it("vers T = 3,2 : son coupé au premier signe, pause à la première lecture, seekTo(3.2), puis prête (attente de 600 ms)", () => {
    const start = tiktokStart({ kind: "video", startAt: 3.2 });
    // Les minuteries de l'ouverture : 12 s sans aucune nouvelle (repli), 10 s pour le voile.
    expect(start.commands).toEqual([
      { kind: "timer", name: "noAnswer", ms: PLAYER_TIMINGS.noAnswerMs },
      { kind: "timer", name: "primeBackstop", ms: PLAYER_TIMINGS.primeBackstopMs },
    ]);
    const steps = play(start.state, [message(READY), message(PLAYING), message(time(0.1)), message(PAUSED)]);
    expect(outgoing(steps.commands)).toEqual([
      { kind: "send", command: "mute" },
      { kind: "send", command: "pause" },
      { kind: "seek", seconds: 3.2 },
    ]);
    expect(steps.commands).toContainEqual({ kind: "timer", name: "primeSeek", ms: TIKTOK_PRIME_SEEK_WAIT_MS });
    expect(tiktokRevealed(steps.state)).toBe(false);
    const done = play(steps.state, [timerEvent("primeSeek")]);
    expect(done.state.phase).toBe("ready");
    expect(done.state.currentTime).toBe(3.2);
    expect(done.state.playing).toBe(false);
    expect(done.state.muted).toBe(true);
    // Prête : un arrêt confirmé (l'image posée peut être prise).
    expect(done.state.still).toBe(1);
    expect(tiktokRevealed(done.state)).toBe(true);
  });

  it("un temps proche de T conclut sans attendre ; un temps loin de T ne conclut pas", () => {
    const seeking = play(tiktokStart({ kind: "video", startAt: 3.2 }).state, [message(READY), message(PLAYING), message(time(0.1)), message(PAUSED)]).state;
    expect(play(seeking, [message(time(1.0))]).state.phase).toBe("priming");
    expect(play(seeking, [message(time(3.3))]).state.phase).toBe("ready");
  });

  it("T au-delà de la durée : le saut est borné à durée − 0,1 (startSeconds)", () => {
    const steps = play(tiktokStart({ kind: "video", startAt: 30 }).state, [message(READY), message(time(0.1, 10)), message(PAUSED)]);
    expect(outgoing(steps.commands)).toContainEqual({ kind: "seek", seconds: 9.9 });
  });

  it("la pause n'arrive jamais : après 400 ms, le saut part quand même", () => {
    const pausing = play(tiktokStart({ kind: "video", startAt: 2 }).state, [message(READY), message(PLAYING)]).state;
    const steps = play(pausing, [timerEvent("primePause")]);
    expect(outgoing(steps.commands)).toEqual([{ kind: "seek", seconds: 2 }]);
  });

  it("une lecture non demandée pendant l'amorçage est remise en pause", () => {
    const pausing = play(tiktokStart({ kind: "video" }).state, [message(READY), message(PLAYING)]).state;
    expect(outgoing(tiktokStep(pausing, message(PLAYING)).commands)).toEqual([{ kind: "send", command: "pause" }]);
  });

  it("12 s sans aucune nouvelle : le repli ; un lecteur qui a parlé n'est pas remplacé", () => {
    const silent = tiktokStart({ kind: "video" }).state;
    expect(tiktokStep(silent, timerEvent("noAnswer")).state.phase).toBe("fallback");
    const heard = tiktokStep(silent, message(READY)).state;
    expect(tiktokStep(heard, timerEvent("noAnswer")).state.phase).toBe("priming");
  });

  it("10 s d'amorçage sans fin : le voile se lève quand même, en pause demandée et son coupé", () => {
    const heard = tiktokStep(tiktokStart({ kind: "video", startAt: 1 }).state, message(READY)).state;
    const steps = tiktokStep(heard, timerEvent("primeBackstop"));
    expect(steps.state.phase).toBe("ready");
    expect(outgoing(steps.commands)).toEqual([{ kind: "send", command: "mute" }, { kind: "send", command: "pause" }, { kind: "seek", seconds: 1 }]);
  });
});

describe("la machine : lecture, pause, gardes, fin", () => {
  it("premier Lecture : le son coupé par l'amorçage s'ouvre (unMute), puis play ; Pause : pause", () => {
    const steps = tiktokStep(primedVideo(), { type: "play", now: 1_000 });
    expect(outgoing(steps.commands)).toEqual([{ kind: "send", command: "unMute" }, { kind: "send", command: "play" }]);
    expect(steps.state.playing).toBe(true);
    const paused = tiktokStep(steps.state, { type: "pause", now: 2_000 });
    expect(outgoing(paused.commands)).toEqual([{ kind: "send", command: "pause" }]);
    expect(paused.state.playing).toBe(false);
  });

  it("le son choisi par le membre n'est plus rouvert au Lecture", () => {
    const touched = tiktokStep(tiktokStep(primedVideo(), { type: "sound" }).state, { type: "sound" }).state;
    expect(outgoing(tiktokStep(touched, { type: "play", now: 1 }).commands)).toEqual([{ kind: "send", command: "play" }]);
  });

  it("refusé : une lecture que nous n'avons pas demandée → pause ; permis : une lecture demandée n'est pas coupée", () => {
    expect(outgoing(tiktokStep(primedVideo(), message(PLAYING)).commands)).toEqual([{ kind: "send", command: "pause" }]);
    const playing = tiktokStep(primedVideo(), { type: "play", now: 0 }).state;
    expect(outgoing(tiktokStep(playing, message(PLAYING)).commands)).toEqual([]);
  });

  it("une pause annoncée juste après notre Lecture est un état de passage ; plus tard, la vidéo s'est arrêtée (appel)", () => {
    const playing = tiktokStep(primedVideo(), { type: "play", now: 0 }).state;
    expect(tiktokStep(playing, message(PAUSED, 300)).state.playing).toBe(true);
    expect(tiktokStep(playing, message(PAUSED, 5_000)).state.playing).toBe(false);
  });

  it("fin de la vidéo (demande du fondateur du 13 décembre 2026 : elle tourne en boucle) : elle repart de 0 toute seule, avec le son", () => {
    const playing = play(primedVideo(), [message(time(2, 10)), { type: "play", now: 0 }]).state;
    const ended = tiktokStep(playing, message(ENDED, 9_000));
    expect(outgoing(ended.commands)).toEqual([{ kind: "seek", seconds: 0 }, { kind: "send", command: "play" }]);
    expect(ended.state.ended).toBe(false);
    expect(ended.state.playing).toBe(true);
    expect(ended.state.currentTime).toBe(0);
    // Le temps d'avant le saut (la fin) est ignoré ; celui du nouveau tour est suivi.
    expect(tiktokStep(ended.state, message(time(9.9, 10), 9_100)).state.currentTime).toBe(0);
    expect(tiktokStep(ended.state, message(time(0.2, 10), 9_200)).state.currentTime).toBe(0.2);
  });

  it("une fin annoncée alors que la vidéo est en pause (jamais une relance) : la dernière image, en pause ; Lecture repart de 0", () => {
    const paused = play(primedVideo(), [message(time(2, 10))]).state;
    expect(paused.playing).toBe(false);
    const ended = tiktokStep(paused, message(ENDED, 9_000));
    expect(outgoing(ended.commands)).toEqual([{ kind: "seek", seconds: 9.9 }, { kind: "send", command: "pause" }]);
    expect(ended.state.ended).toBe(true);
    expect(ended.state.playing).toBe(false);
    // (Première lecture : le son coupé par l'amorçage se rouvre aussi.)
    const again = outgoing(tiktokStep(ended.state, { type: "play", now: 10_000 }).commands);
    expect(again[0]).toEqual({ kind: "seek", seconds: 0 });
    expect(again[again.length - 1]).toEqual({ kind: "send", command: "play" });
  });

  it("le temps du lecteur, en lecture ; un temps d'avant un saut demandé est ignoré 400 ms", () => {
    const playing = tiktokStep(primedVideo(), { type: "play", now: 0 }).state;
    expect(tiktokStep(playing, message(time(1.5), 1_000)).state.currentTime).toBe(1.5);
    const sought = tiktokStep(playing, { type: "seek", seconds: 6, now: 2_000 }).state;
    expect(tiktokStep(sought, message(time(1.6), 2_100)).state.currentTime).not.toBe(1.6);
    expect(tiktokStep(sought, message(time(6.05), 2_100)).state.currentTime).toBe(6.05);
    expect(tiktokStep(sought, message(time(1.6), 2_500)).state.currentTime).toBe(1.6);
  });

  it("un saut part par l'ordonnanceur (commande « seek ») ; la fin du geste compte un arrêt après 600 ms", () => {
    const sought = tiktokStep(primedVideo(), { type: "seek", seconds: 4.2, now: 0 });
    expect(outgoing(sought.commands)).toEqual([{ kind: "seek", seconds: 4.2 }]);
    const settled = tiktokStep(sought.state, { type: "settle", seconds: 4.2, now: 10 });
    expect(settled.state.currentTime).toBe(4.2);
    expect(settled.commands).toContainEqual({ kind: "timer", name: "still", ms: TIKTOK_PRIME_SEEK_WAIT_MS });
    expect(tiktokStep(settled.state, timerEvent("still")).state.still).toBe(sought.state.still + 1);
  });

  it("aucun arrêt compté en lecture (jamais de prise pendant que la vidéo joue)", () => {
    const playing = tiktokStep(primedVideo(), { type: "play", now: 0 }).state;
    expect(tiktokStep(playing, timerEvent("still")).state.still).toBe(playing.still);
  });
});

describe("la machine : publications de photos", () => {
  it("au « prêt » : mute, pause (la musique ne part pas), navigateTo(99) ; onImageChange(5) → 6 photos, puis la photo voulue", () => {
    const start = tiktokStart({ kind: "photos", photoIndex: 2 }).state;
    const probing = tiktokStep(start, message(READY));
    expect(outgoing(probing.commands)).toEqual([
      { kind: "send", command: "mute" },
      { kind: "send", command: "pause" },
      { kind: "navigate", index: PHOTO_PROBE_INDEX },
    ]);
    expect(probing.commands).toContainEqual({ kind: "timer", name: "probe", ms: PHOTO_PROBE_MS });
    const counted = tiktokStep(probing.state, message(image(5)));
    expect(counted.state.photoCount).toBe(6);
    expect(outgoing(counted.commands)).toEqual([{ kind: "navigate", index: 2 }]);
    const shown = tiktokStep(counted.state, message(image(2)));
    expect(shown.state.photoIndex).toBe(2);
    expect(shown.state.pendingPhoto).toBeNull();
    expect(tiktokStep(shown.state, timerEvent("still")).state.still).toBe(1);
  });

  it("sans réponse en 500 ms : nombre inconnu (« 3 » sans total) ; un 0 ne dit rien du nombre (une seule photo, ou ignoré)", () => {
    const probing = tiktokStep(tiktokStart({ kind: "photos" }).state, message(READY)).state;
    expect(tiktokStep(probing, timerEvent("probe")).state.photoCount).toBeNull();
    expect(tiktokStep(probing, message(image(0))).state.photoCount).toBeNull();
  });

  it("relecture du build 10 : la réponse tardive au nombre (après les 500 ms) est reconnue, musique par défaut ou pas : nombre appris, retour à la photo montrée", () => {
    for (const autoplay of [true, false]) {
      for (const last of [13, 1]) {
        const label = `${autoplay} ${last + 1} photos`;
        const opened = play(tiktokStart({ kind: "photos", autoplay }).state, [message(READY), timerEvent("probe")]).state;
        expect(opened.countOpenUntil).toBe(PHOTO_COUNT_LATE_MS);
        expect(opened.photoCount).toBeNull();
        // La photo montrée annoncée de nouveau ne ferme pas la question.
        const again = tiktokStep(opened, message(image(0)));
        expect(again.state.countOpenUntil, label).toBe(PHOTO_COUNT_LATE_MS);
        // TikTok répond enfin à navigateTo(99) : il montre la dernière photo (la 14e ; la 2e d'un diaporama de 2 photos).
        const late = tiktokStep(again.state, message(image(last)));
        expect(late.state.photoCount, label).toBe(last + 1);
        expect(late.state.countOpenUntil).toBeNull();
        expect(outgoing(late.commands), label).toEqual([{ kind: "navigate", index: 0 }]);
        expect(late.state.pendingPhoto).toBe(0);
        const back = tiktokStep(late.state, message(image(0)));
        expect(back.state.photoIndex).toBe(0);
        expect(back.state.pendingPhoto).toBeNull();
      }
    }
    // Passé ce temps, le défilement du diaporama (la photo suivante, musique en route) n'est pas pris pour la réponse.
    const music = play(tiktokStart({ kind: "photos", autoplay: true }).state, [message(READY), timerEvent("probe")]).state;
    const next = tiktokStep(music, message(image(1), PHOTO_COUNT_LATE_MS + 1_500));
    expect(next.state.photoIndex).toBe(1);
    expect(next.state.photoCount).toBeNull();
    expect(next.state.countOpenUntil).toBeNull();
    expect(PHOTO_COUNT_LATE_MS).toBe(1_200);
  });

  it("refusé : un changement de photo non demandé (défilement de TikTok) → navigateTo(photo choisie) ; permis : une photo demandée", () => {
    const ready = readyPhotos(2);
    expect(outgoing(tiktokStep(ready, message(image(3))).commands)).toEqual([{ kind: "navigate", index: 2 }]);
    const asked = tiktokStep(ready, { type: "photo", index: 3, now: 0 });
    expect(outgoing(asked.commands)).toEqual([{ kind: "navigate", index: 3 }]);
    const accepted = tiktokStep(asked.state, message(image(3)));
    expect(accepted.state.photoIndex).toBe(3);
    expect(outgoing(accepted.commands)).toEqual([]);
  });

  it("la musique d'un diaporama n'est jamais voulue : une lecture → pause", () => {
    expect(outgoing(tiktokStep(readyPhotos(), message(PLAYING)).commands)).toEqual([{ kind: "send", command: "pause" }]);
  });

  it("nombre inconnu : « › » s'éteint quand navigateTo(i + 1) ne répond pas en 500 ms (on reste sur la photo d'avant)", () => {
    const unknown = play(tiktokStart({ kind: "photos" }).state, [message(READY), timerEvent("probe")]).state;
    expect(canGoForward(unknown)).toBe(true);
    const asked = tiktokStep(unknown, { type: "photo", index: 1, now: 0 }).state;
    const silent = tiktokStep(asked, timerEvent("navigate")).state;
    expect(silent.photoIndex).toBe(0);
    expect(canGoForward(silent)).toBe(false);
    // Nombre connu : « › » s'éteint sur la dernière.
    expect(canGoForward(readyPhotos(5))).toBe(false);
    expect(canGoForward(readyPhotos(4))).toBe(true);
  });

  it("une adresse de vidéo qui était des photos (premier onImageChange) : le chemin des photos, sans rechargement", () => {
    const steps = play(tiktokStart({ kind: "video" }).state, [message(READY), message(image(0))]);
    expect(steps.state.kind).toBe("photos");
    expect(steps.state.phase).toBe("probing");
    // L'essai du 14 décembre 2026 (page rechargée à taille réelle) est retiré : le lecteur ne s'ouvrait plus.
    expect(outgoing(steps.commands)).not.toContainEqual({ kind: "reload", params: "official" });
  });
});

describe("la machine : erreurs officielles (1001, 2001, 3001, 3002)", () => {
  // Demande du fondateur du 30 décembre 2026 (« on réessaye tout seul, sans que l'utilisateur le voit ») : 2001 se
  // recharge tout seul ; avant, un message et un bouton « Réessayer ».
  it("1001 → « plus disponible » ; 2001 → rechargé tout seul sous le voile, puis le repli « passager »", () => {
    expect(tiktokStep(primedVideo(), message(error(1001))).state.phase).toBe("gone");
    const silent = tiktokStep(primedVideo(), message(error(2001)));
    const busy = silent.state;
    expect(busy.phase).toBe("busy");
    expect(silent.commands).toContainEqual({ kind: "timer", name: "busyRetry", ms: TIKTOK_BUSY_RETRY_MS });
    const retried = tiktokStep(busy, { type: "timer", name: "busyRetry", now: 0 });
    expect(outgoing(retried.commands)).toEqual([{ kind: "reload", params: "official" }]);
    expect(retried.state.phase).toBe("loading");
    // Encore muet : la porte rouvre le lecteur (`silent`) ; un refus ou un lecteur en panne : le guide de capture.
    expect(tiktokStep(retried.state, message(error(2001))).state).toMatchObject({ phase: "fallback", silent: true });
    expect(tiktokStep(primedVideo(), { type: "fail" }).state).toMatchObject({ phase: "fallback", silent: false });
    expect(tiktokStep(primedVideo(), { type: "fail", silent: true }).state).toMatchObject({ phase: "fallback", silent: true });
  });

  it("3001 → un rechargement (à l'instant montré), puis le repli", () => {
    const sought = tiktokStep(primedVideo(), { type: "settle", seconds: 4, now: 0 }).state;
    const reloaded = tiktokStep(sought, message(error(3001)));
    expect(outgoing(reloaded.commands)).toEqual([{ kind: "reload", params: "official" }]);
    expect(reloaded.state.startAt).toBe(4);
    expect(tiktokStep(reloaded.state, message(error(3001))).state.phase).toBe("fallback");
  });

  it("3002 → rechargement avec les commandes de TikTok, nos couches retirées ; la première lecture les ramène", () => {
    const refused = tiktokStep(tiktokStart({ kind: "video" }).state, message(error(3002)));
    expect(outgoing(refused.commands)).toEqual([{ kind: "reload", params: "native" }]);
    expect(refused.state.phase).toBe("tapPlay");
    expect(refused.state.params).toBe("native");
    expect(tiktokLayersShown(refused.state)).toBe(false);
    // Le 3002 attendu de la page rechargée ne change rien.
    expect(tiktokStep(refused.state, message(error(3002))).state.phase).toBe("tapPlay");
    const played = play(refused.state, [message(READY), message(PLAYING, 4_000)]).state;
    expect(played.phase).toBe("ready");
    expect(played.playing).toBe(true);
    expect(tiktokLayersShown(played)).toBe(true);
  });

  it("3002 puis rien en 12 s : le repli", () => {
    const refused = tiktokStep(tiktokStart({ kind: "video" }).state, message(error(3002))).state;
    expect(refused).toBeDefined();
    expect(tiktokStep(refused, timerEvent("tapPlay")).state.phase).toBe("fallback");
  });

  it("autre code : le repli ; une fois replié, plus rien ne bouge", () => {
    const fallen = tiktokStep(primedVideo(), message(error(4242))).state;
    expect(fallen.phase).toBe("fallback");
    expect(tiktokStep(fallen, message(READY))).toEqual({ state: fallen, commands: [] });
  });

  it("vue web arrêtée par iOS : un seul rechargement, puis le repli", () => {
    const once = tiktokStep(primedVideo(), { type: "crash" });
    expect(outgoing(once.commands)).toEqual([{ kind: "reload", params: "official" }]);
    expect(tiktokStep(once.state, { type: "crash" }).state.phase).toBe("fallback");
  });
});

describe("les sauts : au plus un en vol, le dernier gagne, 250 ms d'espacement", () => {
  function fakeClock() {
    let now = 0;
    const queue: { at: number; run: () => void }[] = [];
    return {
      clock: { now: () => now, schedule: (run: () => void, ms: number) => queue.push({ at: now + ms, run }), cancel: () => queue.splice(0) },
      advance(ms: number) {
        now += ms;
        for (const job of queue.splice(0).filter((one) => one.at <= now)) job.run();
      },
      queued: () => queue.length,
    };
  }

  it("le premier part tout de suite ; pendant l'espacement, un seul attend et c'est le dernier demandé qui part", () => {
    const sent: number[] = [];
    const time = fakeClock();
    const scheduler = createSeekScheduler(TIKTOK_SEEK_SPACING_MS, (seconds) => sent.push(seconds), time.clock);
    expect(TIKTOK_SEEK_SPACING_MS).toBe(250);
    scheduler.request(1);
    expect(sent).toEqual([1]);
    time.advance(50);
    scheduler.request(2);
    scheduler.request(3);
    scheduler.request(4);
    expect(sent).toEqual([1]);
    expect(scheduler.waiting()).toBe(4);
    expect(time.queued()).toBe(1);
    time.advance(200);
    expect(sent).toEqual([1, 4]);
    // Après l'espacement, le suivant repart tout de suite.
    time.advance(300);
    scheduler.request(5);
    expect(sent).toEqual([1, 4, 5]);
  });

  it("annulé (nouvelle vue web) : le saut en attente ne part pas", () => {
    const sent: number[] = [];
    const time = fakeClock();
    const scheduler = createSeekScheduler(250, (seconds) => sent.push(seconds), time.clock);
    scheduler.request(1);
    scheduler.request(2);
    scheduler.cancel();
    time.advance(1_000);
    expect(sent).toEqual([1]);
  });
});

describe("ce qui s'ouvre dans le lecteur officiel : un lien TikTok complet seulement", () => {
  it("permis : vidéo, photos (avec ou sans compte) ; refusé : lien court, Instagram, texte", () => {
    expect(officialTikTokTarget("https://www.tiktok.com/@compte/video/7300000000000000001?is_from_webapp=1")).toEqual({
      videoId: "7300000000000000001",
      canonicalUrl: "https://www.tiktok.com/@compte/video/7300000000000000001",
      kind: "video",
      creatorHandle: "compte",
    });
    expect(officialTikTokTarget("https://www.tiktok.com/@compte/photo/7300000000000000002")?.kind).toBe("photos");
    expect(officialTikTokTarget("https://vm.tiktok.com/ZMabcdef/")).toBeNull();
    expect(officialTikTokTarget("https://www.instagram.com/reel/ABCDEFG/")).toBeNull();
    expect(officialTikTokTarget("pas un lien")).toBeNull();
  });
});

describe("messages du lecteur : onImageChange et navigateTo", () => {
  const raw = (type: string, value: unknown) => JSON.stringify({ source: HOST_MESSAGE_SOURCE, kind: "tiktok", type, value, origin: "https://www.tiktok.com" });
  it("permis : un entier ≥ 0 (3 → index 3, 0 → index 0) ; refusé : −1, 1,5, « 3 », rien", () => {
    expect(parseHostMessage(raw("onImageChange", 3))).toEqual({ kind: "image", index: 3 });
    expect(parseHostMessage(raw("onImageChange", 0))).toEqual({ kind: "image", index: 0 });
    for (const value of [-1, 1.5, "3", null, Number.NaN]) expect(parseHostMessage(raw("onImageChange", value)), String(value)).toBeNull();
  });

  it("onImageChange ne compte pas comme réponse du lecteur du build 6 (comme avant, quand il n'était qu'un message non prévu)", () => {
    expect(isPlayerAnswer({ kind: "image", index: 2 })).toBe(false);
    expect(isPlayerAnswer({ kind: "ready" })).toBe(true);
  });

  it("navigateCommand rend {\"type\":\"navigateTo\",\"value\":i}", () => {
    expect(navigateCommand(2)).toBe('{"type":"navigateTo","value":2}');
    expect(navigateCommand(99)).toBe('{"type":"navigateTo","value":99}');
  });
});

describe("la géométrie des croquis v3 (gen.js, frameV3)", () => {
  it("vidéo : 316 × 563 sur 390 × 844 (encarts 47 / 34) ; 251 × 447 sur l'iPhone SE (375 × 667, encarts 20 / 0)", () => {
    expect(OFFICIAL_NAV_HEIGHT).toBe(44);
    expect(OFFICIAL_BELOW_VIDEO).toBe(4 + 108 + 44);
    expect(officialFrame(390, 844 - 47 - 34, "video")).toEqual({ width: 316, height: 563 });
    expect(officialFrame(375, 667 - 20, "video")).toEqual({ width: 251, height: 447 });
  });

  it("photos : le cadre prend aussi la place de la barre, 348 × 619", () => {
    expect(officialFrame(390, 844 - 47 - 34, "photos")).toEqual({ width: 348, height: 619 });
  });

  it("320 pt de large : bornée par la largeur (288 au plus), la hauteur suit, rien ne déborde", () => {
    const frame = officialFrame(320, 900, "photos");
    expect(frame.width).toBeLessThanOrEqual(320 - 32);
    expect(frame.height).toBe(Math.floor((320 - 32) * (16 / 9)));
    expect(frame.width).toBe(Math.floor(frame.height * (9 / 16)));
    for (const [width, height] of [
      [320, 568 - 20],
      [390, 763],
      [430, 932 - 59 - 34],
    ] as const) {
      const one = officialFrame(width, height, "video");
      expect(one.width).toBeLessThanOrEqual(width - 32);
      expect(one.height + OFFICIAL_NAV_HEIGHT + OFFICIAL_BELOW_VIDEO).toBeLessThanOrEqual(Math.max(height, 240 + OFFICIAL_NAV_HEIGHT + OFFICIAL_BELOW_VIDEO));
    }
  });

  it("« Chercher cette pièce » visible sans défiler en 390 × 844 et 375 × 667, grand texte compris : c'est l'image qui rétrécit", () => {
    const cases = [
      { available: 763, openHeight: 563, level: "field" as const, context: 58, hint: 0, lines: 64, note: 54, consent: 60 },
      { available: 763, openHeight: 563, level: "noted" as const, context: 76, hint: 0, lines: 90, note: 72, consent: 80 },
      { available: 647, openHeight: 447, level: "field" as const, context: 58, hint: 0, lines: 64, note: 54, consent: 60 },
      { available: 647, openHeight: 447, level: "noted" as const, context: 58, hint: 0, lines: 64, note: 54, consent: 60 },
    ];
    for (const input of cases) {
      const photo = photoFrameHeight(input);
      const shown = circledHeight({ questionPhotoHeight: photo, openHeight: input.openHeight, available: input.available });
      expect(shown).toBeLessThanOrEqual(input.openHeight);
      expect(shown).toBe(Math.min(input.openHeight, photo + LAUNCH_TITLE_BLOCK));
      expect(searchButtonVisible({ ...input, photo, keyboard: 0, after: 0, scrolledToEnd: false }), JSON.stringify(input)).toBe(true);
    }
  });

  it("« Toute l'image » : sans la colonne ni l'en-tête de TikTok ; à 0,5 : 3 %, 7,5 %, 90 %, 92,5 % ; à 1 : BLANK_ZONE", () => {
    expect(TIKTOK_PLAYER_SCALE).toBe(0.5);
    expect(tiktokWholeZone(0.5)).toEqual({ left: 0.03, top: 0.075, right: 0.9, bottom: 0.925 });
    expect(tiktokWholeZone(1)).toEqual(BLANK_ZONE);
    expect(tiktokWholeCrop(0.5)).toEqual({ x: 0.03, y: 0.075, width: 0.87, height: 0.85 });
  });

  it("le compteur : « 3 / 8 » avec le nombre, « 3 » sans", () => {
    expect(photoPositionText(2, 8)).toBe("3 / 8");
    expect(photoPositionText(2, null)).toBe("3");
    expect(photoPositionText(0, null)).toBe("1");
  });
});

describe("le zoom ×2 : un affichage, la zone toujours rapportée à l'image entière", () => {
  const FRAME = { width: 316, height: 563 };

  it("deux touchers au centre → ×2 centré ; près d'un bord → borné (l'image couvre toujours le cadre)", () => {
    const center = zoomAround({ x: 158, y: 281.5 }, FRAME);
    expect(center.scale).toBe(ZOOM_MAX);
    expect(center.x).toBeCloseTo(-158);
    expect(center.y).toBeCloseTo(-281.5);
    const corner = zoomAround({ x: 2, y: 3 }, FRAME);
    expect(corner).toEqual({ scale: 2, x: 0, y: 0 });
    const far = zoomAround({ x: 315, y: 560 }, FRAME);
    expect(far.x).toBeCloseTo(-316);
    expect(far.y).toBeCloseTo(-563);
    // Deux touchers à ×2 : retour à ×1.
    expect(toggleZoom(center, { x: 10, y: 10 }, FRAME)).toEqual(ZOOM_IDENTITY);
    expect(isZoomed(ZOOM_IDENTITY)).toBe(false);
  });

  it("pincement : l'échelle bornée à [1, 2] ; le point sous les doigts reste sous les doigts ; presque ×1 revient à ×1", () => {
    const start = { transform: ZOOM_IDENTITY, center: { x: 100, y: 200 }, distance: 100 };
    expect(pinchUpdate(start, { center: { x: 100, y: 200 }, distance: 500 }, FRAME).scale).toBe(2);
    expect(pinchUpdate(start, { center: { x: 100, y: 200 }, distance: 40 }, FRAME)).toEqual(ZOOM_IDENTITY);
    const half = pinchUpdate(start, { center: { x: 100, y: 200 }, distance: 150 }, FRAME);
    expect(half.scale).toBe(1.5);
    const anchor = toImage({ x: 100, y: 200 }, half);
    expect(anchor.x).toBeCloseTo(100);
    expect(anchor.y).toBeCloseTo(200);
    expect(pinchEnd({ scale: 1.03, x: -2, y: -2 })).toEqual(ZOOM_IDENTITY);
    expect(pinchEnd(half)).toEqual(half);
    expect(clampTransform({ scale: 3, x: 50, y: -9_999 }, FRAME)).toEqual({ scale: 2, x: 0, y: -563 });
  });

  it("aller-retour exact : un point tracé sous ×2 tombe au bon endroit de l'image entière", () => {
    const zoom = zoomAround({ x: 120, y: 300 }, FRAME);
    for (const point of [
      { x: 0, y: 0 },
      { x: 37.5, y: 400.25 },
      { x: 316, y: 563 },
    ]) {
      const back = toImage(fromImage(point, zoom), zoom);
      expect(back.x).toBeCloseTo(point.x, 9);
      expect(back.y).toBeCloseTo(point.y, 9);
    }
  });

  it("la zone tracée à ×2 (proportions du cadre) → proportions de l'image entière ; jamais sous MIN_CROP ; à ×1 inchangée", () => {
    const zoom = { scale: 2, x: -158, y: -281.5 };
    const traced: PieceZone = { crop: { x: 0.25, y: 0.25, width: 0.5, height: 0.5 }, trace: [{ x: 0.25, y: 0.25 }, { x: 0.75, y: 0.75 }] };
    const whole = zoneToImage(traced, zoom, FRAME);
    expect(whole.crop.x).toBeCloseTo(0.375);
    expect(whole.crop.y).toBeCloseTo(0.375);
    expect(whole.crop.width).toBeCloseTo(0.25);
    expect(whole.crop.height).toBeCloseTo(0.25);
    expect(whole.trace?.[0]?.x).toBeCloseTo(0.375);
    expect(whole.trace?.[1]?.y).toBeCloseTo(0.625);
    const tiny = zoneToImage({ crop: { x: 0.45, y: 0.45, width: 0.12, height: 0.12 }, trace: null }, zoom, FRAME);
    expect(tiny.crop.width).toBe(MIN_CROP);
    expect(tiny.crop.height).toBe(MIN_CROP);
    expect(zoneToImage(traced, ZOOM_IDENTITY, FRAME)).toBe(traced);
  });

  it("deux touchers proches (moins de 250 ms, 24 pt) = deux touchers ; plus loin = deux touchers simples", () => {
    const first = registerTap(null, { at: 0, x: 100, y: 100 });
    expect(first).toEqual({ pending: { at: 0, x: 100, y: 100 }, double: null, single: null });
    const second = registerTap(first.pending, { at: DOUBLE_TAP_MS - 10, x: 110, y: 105 });
    expect(second.double).toEqual({ at: DOUBLE_TAP_MS - 10, x: 110, y: 105 });
    const far = registerTap(first.pending, { at: 100, x: 100 + DOUBLE_TAP_SLOP_PT + 5, y: 100 });
    expect(far.double).toBeNull();
    expect(far.single).toEqual({ at: 0, x: 100, y: 100 });
    const late = registerTap(first.pending, { at: DOUBLE_TAP_MS + 50, x: 100, y: 100 });
    expect(late.double).toBeNull();
  });

  it("un toucher simple à ×2 ne relance pas ; à ×1, il relance (après l'attente de 250 ms)", () => {
    expect(singleTapRelaunches(ZOOM_IDENTITY)).toBe(true);
    expect(singleTapRelaunches(zoomAround({ x: 10, y: 10 }, FRAME))).toBe(false);
    expect(DOUBLE_TAP_MS).toBe(250);
  });

  it("la transformation de React Native (origine au centre) rend bien la transformation (origine au coin)", () => {
    const zoom = { scale: 2, x: -100, y: -50 };
    const values = viewTransform(zoom, FRAME);
    // Un coin de l'image (0, 0) : centre + translation + échelle × (0 − centre).
    const cx = FRAME.width / 2;
    expect(cx + values.translateX + values.scale * (0 - cx)).toBeCloseTo(zoom.x);
    expect(viewTransform(ZOOM_IDENTITY, FRAME)).toEqual({ translateX: 0, translateY: 0, scale: 1 });
  });
});

describe("l'image posée : une seule non cherchée, aucune prise hors du premier plan", () => {
  it("jamais plus d'une image posée non cherchée : la précédente est effacée", () => {
    const erased: string[] = [];
    const keeper = createPosedImageKeeper((uri) => erased.push(uri));
    keeper.pose("file:///a.jpg");
    keeper.pose("file:///b.jpg");
    expect(erased).toEqual(["file:///a.jpg"]);
    expect(keeper.current()).toBe("file:///b.jpg");
    keeper.clear();
    expect(erased).toEqual(["file:///a.jpg", "file:///b.jpg"]);
    expect(keeper.current()).toBeNull();
  });

  it("l'image cherchée n'est jamais effacée par le gardien (le brouillon l'efface à « Fermer »)", () => {
    const erased: string[] = [];
    const keeper = createPosedImageKeeper((uri) => erased.push(uri));
    keeper.pose("file:///cherchee.jpg");
    keeper.searched("file:///cherchee.jpg");
    keeper.pose("file:///suivante.jpg");
    keeper.clear();
    expect(erased).toEqual(["file:///suivante.jpg"]);
  });

  it("aucune prise tant que l'app n'est pas « active » ou que l'écran n'est pas visible", () => {
    expect(captureAllowed({ appState: "active", focused: true })).toBe(true);
    for (const appState of ["background", "inactive"]) expect(captureAllowed({ appState, focused: true })).toBe(false);
    expect(captureAllowed({ appState: "active", focused: false })).toBe(false);
  });

  it("corrections après relecture : l'image posée attend l'arrêt confirmé (jamais au lâcher de la barre, ni à la pause)", () => {
    // Une vidéo prête : l'arrêt d'ouverture a son image.
    const ready = primedVideo(3);
    expect(stillWantsImage({ still: ready.still, posedStill: null, droppedStill: 0 })).toBe(true);
    // Glissé : l'image est jetée au premier saut (arrêt noté) ; au lâcher, le dernier saut n'est peut-être pas encore
    // parti (espacement de 250 ms) ni peint → aucune prise, même si l'écran n'a plus d'image.
    const dropped = ready.still;
    const released = play(ready, [{ type: "seek", seconds: 5, now: 0 }, { type: "seek", seconds: 6, now: 100 }, { type: "settle", seconds: 6, now: 120 }]);
    expect(released.state.still).toBe(dropped);
    expect(stillWantsImage({ still: released.state.still, posedStill: null, droppedStill: dropped })).toBe(false);
    // L'arrêt confirmé (600 ms après le lâcher) : une prise, une seule.
    expect(released.commands).toContainEqual({ kind: "timer", name: "still", ms: TIKTOK_PRIME_SEEK_WAIT_MS });
    const settled = tiktokStep(released.state, timerEvent("still")).state;
    expect(stillWantsImage({ still: settled.still, posedStill: null, droppedStill: dropped })).toBe(true);
    expect(stillWantsImage({ still: settled.still, posedStill: settled.still, droppedStill: dropped })).toBe(false);
    // Pause après une lecture : l'image a été jetée à la lecture ; rien à la pause demandée, la prise à son arrêt.
    const playing = tiktokStep(settled, { type: "play", now: 1_000 }).state;
    const atPlay = playing.still;
    const paused = tiktokStep(playing, { type: "pause", now: 5_000 }).state;
    expect(stillWantsImage({ still: paused.still, posedStill: null, droppedStill: atPlay })).toBe(false);
    expect(stillWantsImage({ still: tiktokStep(paused, timerEvent("still")).state.still, posedStill: null, droppedStill: atPlay })).toBe(true);
    // Photos : la photo demandée n'est prise qu'une fois montrée (onImageChange, puis son fondu).
    const photos = readyPhotos(0);
    const asked = tiktokStep(photos, { type: "photo", index: 2, now: 0 }).state;
    expect(stillWantsImage({ still: asked.still, posedStill: null, droppedStill: photos.still })).toBe(false);
    const shown = play(asked, [message(image(2)), timerEvent("still")]).state;
    expect(stillWantsImage({ still: shown.still, posedStill: null, droppedStill: photos.still })).toBe(true);
  });

  it("la première réalisation : l'instantané d'aujourd'hui, ses refus (noire, floue) traduits ; module absent → « unavailable »", async () => {
    const ok = createSnapshotCapture({ available: true, snapshot: async () => ({ uri: "file:///x.jpg", width: 948, height: 1689 }) });
    expect(ok.method).toBe("snapshot");
    expect(await ok.capture({ viewTag: 7, platform: "tiktok" })).toEqual({ ok: true, uri: "file:///x.jpg", width: 948, height: 1689 });
    const blurry = createSnapshotCapture({
      available: true,
      snapshot: async () => {
        throw new Error("blurry_frame");
      },
    });
    expect(await blurry.capture({ viewTag: 7, platform: "tiktok" })).toEqual({ ok: false, reason: "blurry" });
    expect(snapshotFailure(new Error("blank_frame"))).toBe("blank");
    expect(snapshotFailure(new Error("autre"))).toBe("failed");
    const missing = createSnapshotCapture({ available: false, snapshot: async () => ({ uri: "", width: 0, height: 0 }) });
    expect(await missing.capture({ viewTag: 7, platform: "tiktok" })).toEqual({ ok: false, reason: "unavailable" });
  });
});
