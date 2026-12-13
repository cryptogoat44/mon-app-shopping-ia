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
} from "../src/lib/tiktok-official";
import { LOADING_LINE_MS } from "../src/lib/viewer-state";

// LE REGISTRE DES RÉGLAGES VALIDÉS SUR IPHONE PAR LE FONDATEUR (build 10, 13 et 14 décembre 2026).
// Demande du fondateur (14 décembre 2026) : « lors du build ne reprend que ce qu'on a trouvé comme réglages qui
// fonctionnent ; tout ce travail était pénible et j'ai pas envie de le perdre ».
// Chaque valeur ci-dessous a été essayée sur son iPhone et confirmée. Si l'un de ces tests échoue, un réglage validé a
// changé : ne pas « corriger le test » sans son accord. La fiche lisible est REGLAGES-VALIDES.md.

const MOBILE = join(__dirname, "..");
const read = (...parts: string[]) => readFileSync(join(MOBILE, ...parts), "utf8");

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
    const machine = read("src", "lib", "tiktok-official.ts");
    expect(machine).toContain("function loopHeld(");
  });

  it("pause au doigt posé, reprise d'une vidéo au premier toucher (3c8c57e)", () => {
    expect(read("src", "components", "official-stage.tsx")).toContain("tapAtOnce={!p.isPhoto}");
    expect(read("src", "components", "official-stage.tsx")).toContain("onPressIn={tapPlaying.onPressIn}");
    expect(read("src", "components", "player-controls.tsx")).toContain("onPressIn={playPause.onPressIn}");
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
    expect(read("src", "lib", "tiktok-official.ts")).toContain("musicAtStart");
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
    expect(spot).toContain("useNativeDriver: true }).start();");
    expect(spot).toContain("const shrink = circled && posed !== null && panelPlaced;");
  });

  it("l'ouverture : marges dès la première image, Spotter caché pendant un partage, préparation dès l'arrivée", () => {
    expect(read("src", "components", "official-spot.tsx")).toContain("paddingTop: insets.top, paddingBottom: insets.bottom");
    expect(SHARE_READING_MAX_MS).toBe(2_500);
    expect(LOADING_LINE_MS).toBe(0);
  });
});
