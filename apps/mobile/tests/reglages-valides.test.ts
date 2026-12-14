import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { IG_PILOT_SETTINGS } from "../src/lib/instagram-frame-script";
import { PHOTO_DOTS, PHOTO_DOTS_EDGE } from "../src/lib/photo-dots";
import { BLANK_LIMITS, SETTLE_LIMITS } from "../src/lib/player-state";
import { SHARE_READING_MAX_MS } from "../src/lib/shared-item";
import {
  HOLD_CLEAR_AFTER_PLAYING_MS,
  HOLD_CLEAR_AFTER_PLAY_MS,
  HOLD_END_GAP_S,
  HOLD_PRIME_FIRST_MS,
  HOLD_RELEASE_AFTER_MS,
  HOLD_RELEASE_BACKSTOP_MS,
  HOLD_RELEASE_FADE_MS,
  HOLD_SOUND_AFTER_MS,
  HOLD_STEP_BACKSTOP_MS,
  HOLD_STEP_SETTLE_MS,
  TIKTOK_PAUSED_PICTURE_SCALE,
  TIKTOK_STILL_AFTER_PHOTO_MS,
  tiktokStart,
  tiktokStep,
  type TikTokCommand,
  type TikTokEvent,
  type TikTokState,
} from "../src/lib/tiktok-official";
import type { HostMessage } from "../src/lib/player-state";
import { LOADING_LINE_MS } from "../src/lib/viewer-state";

// LE REGISTRE DES RÉGLAGES VALIDÉS SUR IPHONE PAR LE FONDATEUR (build 10, 13 et 14 décembre 2026).
// Demande du fondateur (14 décembre 2026) : « lors du build ne reprend que ce qu'on a trouvé comme réglages qui
// fonctionnent ; tout ce travail était pénible et j'ai pas envie de le perdre ».
// Chaque valeur ci-dessous a été essayée sur son iPhone et confirmée. Si l'un de ces tests échoue, un réglage validé a
// changé : ne pas « corriger le test » sans son accord. La fiche lisible est REGLAGES-VALIDES.md.

const MOBILE = join(__dirname, "..");
const read = (...parts: string[]) => readFileSync(join(MOBILE, ...parts), "utf8");

// Relecture du build 10 : la musique à l'ouverture et la boucle sont vérifiées en faisant tourner la machine du lecteur,
// pas seulement en cherchant un mot dans le code.
const message = (value: HostMessage, now = 0): TikTokEvent => ({ type: "message", message: value, now });
function run(start: TikTokState, events: readonly TikTokEvent[]): { state: TikTokState; commands: TikTokCommand[] } {
  let state = start;
  let commands: TikTokCommand[] = [];
  for (const event of events) ({ state, commands } = tiktokStep(state, event));
  return { state, commands };
}
const sent = (commands: readonly TikTokCommand[]) => commands.filter((command) => command.kind !== "cancel");
const pauses = (commands: readonly TikTokCommand[]) => commands.some((command) => command.kind === "send" && (command.command === "pause" || command.command === "mute"));

describe("réglages validés — vidéos TikTok (pause, reprise, boucle)", () => {
  it("la reprise : la vue figée part dès « lecture » annoncée, le son 0,15 s après (496a2b6, « la reprise est bonne »)", () => {
    expect([HOLD_RELEASE_AFTER_MS, HOLD_RELEASE_FADE_MS, HOLD_SOUND_AFTER_MS]).toEqual([30, 70, 150]);
  });

  it("la reprise repart de l'image figée, sans recul, son coupé sous la vue figée (a27665e, c7fa0dd)", () => {
    const machine = read("src", "lib", "tiktok-official.ts");
    const play = machine.slice(machine.indexOf('case "play": {'), machine.indexOf('case "pause":'));
    expect(play).not.toContain("HOLD_RESUME_LEAD_S");
    expect(play).not.toMatch(/seekNow\(back\)/);
    expect(play).toContain("const quiet = tenu && state.held && !opening && next.currentTime > 0;");
    expect(machine).not.toContain("export const HOLD_RESUME_LEAD_S");
  });

  it("la pause tenue : délais et facteur de l'image de TikTok en pause (836462f et suivants)", () => {
    expect(HOLD_CLEAR_AFTER_PLAYING_MS).toBe(200);
    expect(HOLD_CLEAR_AFTER_PLAY_MS).toBe(700);
    expect(HOLD_RELEASE_BACKSTOP_MS).toBe(1_200);
    expect(HOLD_STEP_SETTLE_MS).toBe(120);
    expect(HOLD_STEP_BACKSTOP_MS).toBe(1_000);
    expect(HOLD_PRIME_FIRST_MS).toBe(350);
    expect(TIKTOK_PAUSED_PICTURE_SCALE).toBe(1.05);
  });

  it("la boucle : la vidéo repart de 0 juste avant la fin, sans arrêt (710086c)", () => {
    expect(HOLD_END_GAP_S).toBe(0.3);
    // Une vidéo tenue, ouverte, figée puis relancée ; à 0,2 s de la fin : un saut à 0, ni pause ni son coupé.
    const opened = run(tiktokStart({ kind: "video", startAt: 0, hold: true }).state, [
      message({ kind: "ready" }),
      message({ kind: "state", state: "playing" }, 1_000),
      message({ kind: "time", currentTime: 0, duration: 20 }, 1_300),
      { type: "timer", name: "primeSeek", now: 1_400 },
      { type: "frozen", ok: true, held: true, now: 1_500 },
    ]).state;
    const playing = run(opened, [
      { type: "play", now: 8_000 },
      message({ kind: "state", state: "playing" }, 8_100),
      { type: "timer", name: "resumeSound", now: 8_250 },
      message({ kind: "time", currentTime: 3, duration: 20 }, 10_000),
    ]).state;
    const end = tiktokStep(playing, message({ kind: "time", currentTime: 19.8, duration: 20 }, 26_800));
    expect(sent(end.commands)).toEqual([{ kind: "seekNow", seconds: 0 }]);
    expect(pauses(end.commands)).toBe(false);
    expect(end.state).toMatchObject({ playing: true, ended: false });
  });

  it("pause au doigt posé, reprise d'une vidéo au premier toucher (3c8c57e)", () => {
    expect(read("src", "components", "official-stage.tsx")).toContain("tapAtOnce={!p.isPhoto}");
    expect(read("src", "components", "official-stage.tsx")).toContain("onPressIn={tapPlaying.onPressIn}");
    expect(read("src", "components", "player-controls.tsx")).toContain("onPressIn={playPause.onPressIn}");
    // Relecture du build 10 : le lever du doigt du même geste n'agit jamais une seconde fois (même après un appui long).
    expect(read("src", "lib", "use-press-at-once.ts")).not.toContain("STALE");
  });
});

describe("réglages validés — photos TikTok", () => {
  it("l'image n'est gardée qu'au repos, après le glissement de TikTok (cc83d5e, « photos coupées » corrigé)", () => {
    expect(TIKTOK_STILL_AFTER_PHOTO_MS).toBe(700);
    expect(read("src", "lib", "player-snapshot.ts")).toContain("export const SETTLE_TIMINGS = { gapMs: 150, maxRetakes: 6 } as const;");
    expect(SETTLE_LIMITS).toEqual({ lumaStep: 12, maxMovedShare: 0.0025 });
  });

  it("les points : taille décroissante, glissement, doigt tenu au bout (f4d485c, 1fa3e36)", () => {
    expect(PHOTO_DOTS).toMatchObject({ max: 9, pitch: 18, sizes: [10, 7.5, 6.5, 5.5, 4.5], far: 4, slideMs: 260 });
    expect(PHOTO_DOTS_EDGE).toEqual({ holdMs: 350, stepMs: 200 });
  });

  it("la musique par défaut part sans coupure à l'ouverture (3bdd9e2)", () => {
    // Un lien partagé de photos : dès que les photos sont prêtes, le son puis la lecture ; jamais de pause ni de son coupé.
    const probing = run(tiktokStart({ kind: "photos", autoplay: true }).state, [message({ kind: "ready" })]);
    expect(pauses(probing.commands)).toBe(false);
    const ready = tiktokStep(probing.state, { type: "timer", name: "probe", now: 3_000 });
    expect(ready.state).toMatchObject({ phase: "ready", music: true, muted: false });
    expect(sent(ready.commands).filter((command) => command.kind === "send")).toEqual([
      { kind: "send", command: "unMute" },
      { kind: "send", command: "play" },
    ]);
    expect(tiktokStep(ready.state, message({ kind: "state", state: "playing" })).commands).toEqual([]);
  });
});

describe("réglages validés — Instagram", () => {
  it("le pilote de la carte : vitesse des photos, parcours en coulisse, fond, boucle (9b75485, 82d6916)", () => {
    expect(IG_PILOT_SETTINGS).toMatchObject({
      settleMs: 450,
      itemPollMs: 30,
      itemWaitMs: 10_000,
      warmUp: true,
      warmAfterMs: 700,
      warmStepMs: 70,
      warmBackMs: 2_500,
      paintMs: 250,
      lostChecks: 20,
      fullFrame: true,
      background: "#1E1C1A",
      ghostMs: 120,
      loop: true,
    });
    expect(read("src", "lib", "use-official-driver.ts")).toContain("export const IG_STILL_AFTER_MS = 180;");
  });

  it("le fond du lecteur n'est jamais pris pour une image (9b75485 : plus de cadre sombre à la pause)", () => {
    expect(BLANK_LIMITS).toEqual({ blackP99Max: 24, whiteP1Min: 245, backdropP1Min: 16, backdropP99Max: 40 });
    expect(read("src", "lib", "player-host-page.ts")).toContain("background:#1E1C1A");
  });

  it("pas de son sur les photos Instagram (décision du 14 décembre : la carte officielle ne le fournit pas)", () => {
    const script = read("src", "lib", "instagram-frame-script.ts");
    expect(script).not.toMatch(/createElement\(["']audio/);
  });
});

describe("réglages validés — l'écran du lecteur", () => {
  it("le tracé : le cadre rétrécit d'un seul mouvement, sur le fil de l'affichage (faa13f6, « le tracé est fluide »)", () => {
    const spot = read("src", "components", "official-spot.tsx");
    expect(spot).toContain("function useStageGlide(target: number, reduceMotion: boolean)");
    expect(spot).toContain("Animated.timing(shown, { toValue: target, duration: GLIDE_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();");
    expect(spot).toContain("const shrink = circled && posed !== null && panelPlaced;");
  });

  it("l'ouverture : marges dès la première image, Spotter caché pendant un partage, préparation dès l'arrivée", () => {
    expect(read("src", "components", "official-spot.tsx")).toContain("paddingTop: insets.top, paddingBottom: insets.bottom");
    expect(SHARE_READING_MAX_MS).toBe(2_500);
    expect(LOADING_LINE_MS).toBe(0);
    // Le signal « partage en cours de lecture » : posé dès le lancement par l'extension, retiré quand l'élément est rangé.
    const intake = read("src", "lib", "share-intake.ts");
    expect(intake).toContain("if (opening && isShareOpeningUrl(opening)) markShareReading(true);");
    const keep = intake.slice(intake.indexOf("async function keep("), intake.indexOf("\n}\n", intake.indexOf("async function keep(")));
    expect(keep).toContain("markShareReading(false);");
    expect(read("src", "app", "(app)", "(tabs)", "index.tsx")).toContain('const hiddenForShare = shareReading || pendingShared?.kind === "link" || entries.openingShared;');
  });

  it("le zoom : l'agrandissement reste tenu pour entourer, retour à ×1 au ressort (918d939, choix du fondateur du 14 décembre)", () => {
    const zoom = read("src", "components", "zoom-trace.tsx");
    expect(zoom).toContain("export const ZOOM_RETURN_SPRING = { stiffness: 260, damping: 26, mass: 1 } as const;");
    expect(zoom).toContain("const ZOOM_MS = 240;");
    expect(zoom).toContain("const settled = pinchEnd(transform.current);");
    expect(zoom).toContain("Animated.spring(value, { toValue, useNativeDriver: true, ...ZOOM_RETURN_SPRING })");
  });

  it("plus de fond qui déborde du cadre pendant la préparation (4fe5ffc, flash de 6,0 s de l'enregistrement du 14 décembre)", () => {
    expect(read("src", "components", "zoom-trace.tsx")).toContain("placeholder={false}");
  });
});
