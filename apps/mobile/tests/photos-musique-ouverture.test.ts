import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { HostMessage } from "../src/lib/player-state";
import { tiktokRevealed, tiktokStart, tiktokStep, type TikTokCommand, type TikTokState } from "../src/lib/tiktok-official";

// Build 10, demande du fondateur du 13 décembre 2026 : « je veux que la musique soit mise par défaut », puis
// « le son n'est toujours pas activé par défaut ». Son terminal du même jour : à l'ouverture, le lecteur annonçait
// 3002 juste après notre « pause », sans avoir jamais annoncé de lecture. Une pause qui tombe sur une lecture en train
// de démarrer la fait échouer : avec la musique par défaut, l'ouverture n'envoie donc plus ni « mute » ni « pause »,
// et laisse démarrer la musique que TikTok lance lui-même.

const NOW = 1_000;
const say = (state: TikTokState, message: HostMessage) => tiktokStep(state, { type: "message", message, now: NOW });
const sent = (commands: readonly TikTokCommand[]) => commands.flatMap((command) => (command.kind === "send" ? [command.command] : command.kind === "navigate" ? [`navigate ${command.index}`] : command.kind === "reload" ? ["reload"] : []));

describe("photos TikTok, musique par défaut : l'ouverture ne l'arrête jamais", () => {
  const start = tiktokStart({ kind: "photos", autoplay: true }).state;

  it("« prêt » : seulement la question du nombre, ni son coupé ni pause", () => {
    const step = say(start, { kind: "ready" });
    expect(step.state.phase).toBe("probing");
    expect(sent(step.commands)).toEqual(["navigate 99"]);
  });

  it("la musique part avant « prêt », ou pendant la question du nombre : on la laisse jouer", () => {
    expect(sent(say(start, { kind: "state", state: "playing" }).commands)).toEqual([]);
    const probing = say(start, { kind: "ready" }).state;
    expect(sent(say(probing, { kind: "state", state: "playing" }).commands)).toEqual([]);
  });

  it("le nombre arrive : le voile se lève, le son puis la lecture, puis le retour à la première photo ; jamais de pause", () => {
    const probing = say(start, { kind: "ready" }).state;
    const step = say(probing, { kind: "image", index: 14 });
    expect(step.state.phase).toBe("ready");
    expect(tiktokRevealed(step.state)).toBe(true);
    expect(step.state.music).toBe(true);
    expect(step.state.photoCount).toBe(15);
    expect(sent(step.commands)).toEqual(["unMute", "play", "navigate 0"]);
  });

  it("la musique refusée (3002) ou en échec (3001) avant que les photos soient prêtes : on y renonce, les photos s'ouvrent quand même", () => {
    for (const code of [3001, 3002]) {
      const probing = say(start, { kind: "ready" }).state;
      const refused = say(probing, { kind: "error", code, errorType: null });
      // Ni rechargement ni repli : son coupé et pause, pour que le lecteur ne fasse pas défiler les photos sans le son.
      expect(refused.state.phase).toBe("probing");
      expect(sent(refused.commands)).toEqual(["mute", "pause"]);
      const ready = say(refused.state, { kind: "image", index: 14 });
      expect(ready.state.phase).toBe("ready");
      expect(ready.state.music).toBe(false);
      expect(sent(ready.commands)).toEqual(["navigate 0"]);
      // Avant même « prêt ».
      const early = say(start, { kind: "error", code, errorType: null });
      expect(early.state.phase).toBe("loading");
      expect(sent(early.commands)).toEqual(["mute", "pause"]);
      expect(sent(say(early.state, { kind: "ready" }).commands)).toEqual(["mute", "pause", "navigate 99"]);
    }
  });

  it("la musique refusée une fois les photos prêtes : arrêtée, les photos restent (inchangé)", () => {
    const probing = say(start, { kind: "ready" }).state;
    const ready = say(probing, { kind: "image", index: 14 }).state;
    const refused = say(ready, { kind: "error", code: 3002, errorType: "AUTOPLAY_ERROR" });
    expect(refused.state.phase).toBe("ready");
    expect(refused.state.music).toBe(false);
    expect(sent(refused.commands)).toEqual(["pause"]);
  });
});

describe("photos TikTok, sans musique par défaut : l'ouverture d'avant", () => {
  const start = tiktokStart({ kind: "photos" }).state;

  it("« prêt » : son coupé, pause, puis la question du nombre ; une lecture annoncée est remise en pause", () => {
    const step = say(start, { kind: "ready" });
    expect(sent(step.commands)).toEqual(["mute", "pause", "navigate 99"]);
    expect(sent(say(step.state, { kind: "state", state: "playing" }).commands)).toEqual(["pause"]);
    const ready = say(step.state, { kind: "image", index: 14 });
    expect(ready.state.music).toBe(false);
    expect(sent(ready.commands)).toEqual(["navigate 0"]);
  });
});

describe("photos TikTok, la musique joue : l'écran suit le diaporama", () => {
  const SCREEN = readFileSync(join(__dirname, "..", "src", "components", "official-spot.tsx"), "utf8");

  it("l'image posée de la photo d'avant s'efface dès que TikTok annonce une autre photo (la nouvelle est prise à l'arrêt)", () => {
    expect(SCREEN).toContain("if (isPhotos && kept && !kept.early && kept.photoIndex !== tk.photoIndex) dropPosed();");
    expect(SCREEN).toContain("}, [isPhotos, tk.photoIndex, dropPosed]);");
  });
});
