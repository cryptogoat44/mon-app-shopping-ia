// Lecteur officiel TikTok : le son sort de la vidéo elle-même (lib/tiktok-sound-script.ts). Retours du fondateur sur le
// build 14, 28 décembre 2026 : « toujours le bug son et image, en plus le bouton haut parleur ne fonctionne pas, il ne
// coupe pas le son ».
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { TIKTOK_SOUND_SCRIPT } from "../src/lib/tiktok-sound-script";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

/** Le script dans un cadre : ce qu'il reste de Web Audio, et tout ce qu'il a changé d'autre. */
function inFrame(origin: string, top: boolean) {
  const window: Record<string, unknown> = { AudioContext: class {}, webkitAudioContext: class {}, HTMLMediaElement: class {} };
  window.top = top ? window : {};
  const before = { ...window };
  runInNewContext(TIKTOK_SOUND_SCRIPT, { window, location: { origin } });
  const changed = Object.keys(window).filter((key) => window[key] !== before[key]);
  return { audio: window.AudioContext, webkit: window.webkitAudioContext, changed };
}

describe("le son de TikTok sort de la vidéo elle-même", () => {
  it("dans le cadre du lecteur de TikTok : plus de Web Audio, et rien d'autre n'est touché", () => {
    const frame = inFrame("https://www.tiktok.com", false);
    expect([frame.audio, frame.webkit]).toEqual([undefined, undefined]);
    expect(frame.changed.sort()).toEqual(["AudioContext", "webkitAudioContext"]);
  });

  it("partout ailleurs, il ne fait rien : notre page hôte, Instagram, un site au nom voisin", () => {
    expect(inFrame("https://hote.example", true).changed).toEqual([]);
    expect(inFrame("https://www.tiktok.com", true).changed).toEqual([]);
    for (const origin of ["https://www.instagram.com", "https://www.tiktok.com.exemple.fr", "http://www.tiktok.com", "null"]) expect(inFrame(origin, false).changed, origin).toEqual([]);
  });

  it("il ne lit pas la page, ne télécharge rien et ne parle à personne", () => {
    for (const forbidden of ["document", "querySelector", "fetch", "XMLHttpRequest", "postMessage", "ReactNativeWebView", ".src", "cookie"]) expect(TIKTOK_SOUND_SCRIPT, forbidden).not.toContain(forbidden);
  });

  it("donné au lecteur de TikTok seulement, dans les deux écrans, dès le début de la page", () => {
    const player = read("src/components/embedded-player.tsx");
    expect(player).toContain("{...(p.startScript && !p.frameScriptAtStart\n          ? { injectedJavaScriptBeforeContentLoaded: p.startScript, injectedJavaScriptBeforeContentLoadedForMainFrameOnly: false }\n          : null)}");
    const driver = read("src/lib/use-official-driver.ts");
    expect(driver).toContain("frameScriptAtStart: false,\n    startScript: TIKTOK_SOUND_SCRIPT,");
    expect(driver).toContain("frameScriptAtStart: scripted,\n    startScript: undefined,");
    expect(read("src/components/official-spot.tsx")).toContain("startScript={hook.startScript}");
    expect(read("src/components/official-stage.tsx")).toContain("startScript={p.startScript}");
    expect(read("src/app/(app)/spot/lecteur.tsx")).toContain("startScript={isEmbed ? undefined : TIKTOK_SOUND_SCRIPT}");
  });
});
