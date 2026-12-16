import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ANALYTICS_EVENTS } from "../src/lib/analytics-events";

// Lot « mesure du parcours » : temps d'attente des analyses par l'IA — celle d'une vidéo du téléphone
// (video_ai_result) et celle d'un lien TikTok ou Instagram (video_link_ai_result). Build 9 : l'analyse d'un lien est
// retirée de l'app. Décision du fondateur du 16 décembre 2026 (au soir) : l'analyse d'une vidéo du téléphone aussi
// (« entourer va beaucoup plus vite ») : plus aucune attente de l'IA à mesurer ici. Les événements restent dans le
// catalogue (il est fermé : les apps déjà installées les envoient encore).
const src = (path: string) => join(__dirname, "../src", path);

describe("analyse d'un lien : build 9, retirée de l'app (plus aucune attente à mesurer)", () => {
  it("refusé : le module de l'analyse d'un lien n'existe plus ; le catalogue garde video_link_ai_result pour les apps installées", () => {
    expect(existsSync(src("lib/video-link-run.ts"))).toBe(false);
    expect("video_link_ai_result" in ANALYTICS_EVENTS).toBe(true);
  });
});

describe("analyse d'une vidéo du téléphone : retirée de l'app (décision du fondateur du 16 décembre 2026, au soir)", () => {
  it("refusé : le module de l'analyse et son tri des images sur l'appareil n'existent plus ; le catalogue garde video_ai_result pour les apps installées", () => {
    expect(existsSync(src("lib/video-auto.ts"))).toBe(false);
    expect(existsSync(src("lib/video-stage1.ts"))).toBe(false);
    for (const event of ["video_ai_frames_sent", "video_ai_result", "video_ai_moment_tried", "video_ai_consent"]) expect(event in ANALYTICS_EVENTS, event).toBe(true);
  });

  it("refusé : aucun écran n'envoie plus ces événements (aucune image d'une vidéo ne part plus vers l'IA)", () => {
    for (const file of ["lib/spot-launch.ts", "lib/use-spot-launch.ts", "lib/use-spot-question.ts", "components/spot-corrections.tsx", "app/(app)/settings.tsx"]) {
      expect(readFileSync(src(file), "utf8"), file).not.toMatch(/video_ai_(frames_sent|result|moment_tried|consent)/);
    }
  });
});
