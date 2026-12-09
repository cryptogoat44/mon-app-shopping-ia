import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { __setAnalyticsTestHooks, setAnalyticsUser, track } from "../src/lib/analytics";
import { ANALYTICS_EVENTS, sanitizeProps } from "../src/lib/analytics-events";

// Lot « mesure du parcours », décision du responsable : la propriété
// « platform » des événements du lecteur et de l'analyse d'un lien est
// remplacée par l'appareil à l'envoi (analytics.ts) ; la plateforme du lien
// part donc AUSSI en « link_platform ». « platform » reste dans le catalogue
// et aux appels, inchangée (séries existantes). Envoi simulé : rien ne part.
const LINK_EVENTS = ["player_opened", "player_unavailable", "player_fallback", "player_consent", "player_spot", "player_to_ai", "video_link_ai_started", "video_link_ai_moment_chosen"] as const;
const PLAYER_PLATFORM = { kind: "enum", values: ["tiktok", "instagram"] };

const read = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");

describe("catalogue fermé : link_platform à côté de l'ancienne platform", () => {
  it("chaque événement du lecteur et de l'analyse d'un lien garde « platform » et ajoute « link_platform » (tiktok ou instagram)", () => {
    for (const event of LINK_EVENTS) {
      const rules: Record<string, unknown> = ANALYTICS_EVENTS[event];
      expect(rules.platform, event).toEqual(PLAYER_PLATFORM);
      expect(rules.link_platform, event).toEqual(PLAYER_PLATFORM);
    }
    // Déjà là avant cette décision.
    expect(ANALYTICS_EVENTS.video_link_ai_result.link_platform).toEqual(PLAYER_PLATFORM);
  });

  it("admis : tiktok ou instagram ; refusé : tout le reste (pas de lien, autre site, l'appareil, un lien)", () => {
    expect(sanitizeProps("player_spot", { platform: "instagram", link_platform: "instagram" })).toEqual({ platform: "instagram", link_platform: "instagram" });
    expect(sanitizeProps("player_unavailable", { platform: "tiktok", reason: "server_off", link_platform: "tiktok" })).toEqual({ platform: "tiktok", reason: "server_off", link_platform: "tiktok" });
    for (const refused of ["none", "youtube", "ios", "https://vm.tiktok.com/ZMabc123/"]) {
      for (const event of LINK_EVENTS) expect(sanitizeProps(event, { link_platform: refused }), `${event} ${refused}`).toEqual({});
    }
  });
});

describe("l'envoi : link_platform arrive, platform reste l'appareil", () => {
  const sent: { event: string; properties: Record<string, unknown> }[] = [];

  beforeEach(() => {
    sent.length = 0;
    __setAnalyticsTestHooks({ apiKey: "phc_test", platform: "ios", sender: (_url, body) => sent.push(JSON.parse(body)) });
  });

  it("avec l'accord : la plateforme du lien en link_platform, l'appareil en platform", () => {
    setAnalyticsUser("u-1", true);
    track("player_consent", { platform: "tiktok", choice: "play", link_platform: "tiktok" });
    track("video_link_ai_moment_chosen", { platform: "instagram", rank: 1, moments_count: 3, link_platform: "instagram" });
    expect(sent.map(({ event, properties }) => [event, properties.link_platform, properties.platform])).toEqual([
      ["player_consent", "tiktok", "ios"],
      ["video_link_ai_moment_chosen", "instagram", "ios"],
    ]);
  });

  it("sans l'accord : rien", () => {
    setAnalyticsUser("u-1", false);
    track("player_spot", { platform: "tiktok", link_platform: "tiktok" });
    expect(sent).toEqual([]);
  });
});

describe("les appels de l'écran « vidéo partagée » et le mode d'emploi", () => {
  it("chaque événement du lecteur envoyé par l'écran porte link_platform, sa « platform » inchangée", () => {
    const screen = read("src/app/(app)/spot/lecteur.tsx");
    const calls = screen.match(/track\("player_[a-z_]+", \{[^}]*\}\)/g) ?? [];
    // Retours du build 2 : + player_to_ai (« Trouver la pièce automatiquement » sous le lecteur).
    // Retours du build 3 : + player_consent au premier appui sur Lecture (firstPlay), + player_frame_failed.
    // Lot 4b : + player_prime (amorçage), + player_moment (« Annuler », « Continuer avec l'image de l'écran », image floue).
    // Lot 4c : + player_ig_video (adoptée, ou la carte figée : not_found, not_adopted, lost).
    // Retours du build 5 (lot « lecteur Instagram ») : + player_ig_video « no_video », + player_moment « frame_failed »,
    // + player_fallback « retry » ; la pellicule : + player_unavailable (next « filmstrip »), + player_filmstrip
    // (« shown », « failed »), + player_spot (image_source « filmstrip »).
    // Build 9 (lot « branchement ») : − player_to_ai (analyse d'un lien retirée), − player_frame_failed (image du serveur
    // retirée), − la pellicule (player_unavailable « filmstrip », player_filmstrip ×2, player_spot « filmstrip »).
    expect(calls).toHaveLength(16);
    for (const call of calls) expect(call).toMatch(/link_platform: platform \}\)$/);
    // Les événements d'avant gardent leur « platform » ; les nouveaux (player_frame_failed, player_prime, player_moment) n'en ont pas (règle du catalogue).
    const NEW_EVENTS = ['track("player_frame_failed"', 'track("player_prime"', 'track("player_moment"', 'track("player_ig_video"', 'track("player_filmstrip"'];
    const isNew = (c: string) => NEW_EVENTS.some((start) => c.startsWith(start));
    for (const call of calls.filter((c) => !isNew(c))) expect(call).toMatch(/^track\("player_[a-z_]+", \{ platform, .*link_platform: platform \}\)$/);
    for (const call of calls.filter(isNew)) expect(call).not.toMatch(/\{ platform[,\s]/);
    expect(calls.filter((c) => c.startsWith('track("player_moment"'))).toHaveLength(4);
    expect(calls.filter((c) => c.startsWith('track("player_ig_video"'))).toEqual([
      'track("player_ig_video", { result: "adopted", link_platform: platform })',
      'track("player_ig_video", { result: "no_video", link_platform: platform })',
      'track("player_ig_video", { result, link_platform: platform })',
    ]);
    expect(calls.filter((c) => c.startsWith('track("player_frame_failed"') || c.startsWith('track("player_filmstrip"') || c.startsWith('track("player_to_ai"'))).toEqual([]);
  });

  it("STATISTIQUES.md dit que l'ancienne « platform » de ces événements montre l'appareil, et de prendre link_platform", () => {
    const guide = read("STATISTIQUES.md").replace(/\s+/g, " ");
    const sentence = guide.slice(guide.indexOf("Dans `player_opened`"), guide.indexOf("`plan_b_screenshot_chosen`.", guide.indexOf("Dans `player_opened`")));
    for (const event of LINK_EVENTS) expect(sentence).toContain(`\`${event}\``);
    expect(sentence).toContain("l'ancienne propriété `platform` montre donc l'appareil : pour TikTok ou Instagram, utilisez `link_platform`");
    expect(guide).not.toContain("(seulement dans `journey_started`, `video_link_ai_result` et `plan_b_screenshot_chosen`)");
  });
});
