import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

// Vidéo et miroir de l'essayage : ce que plugins/essayage-direct.js pose dans l'app construite (le texte du micro, alors que
// deux modules le retirent), et ce qu'il n'y pose plus : rien de LiveKit au lancement de l'app. Avant, sa préparation tournait
// dans AppDelegate.swift, chez tous les membres à chaque ouverture, vidéo et miroir éteints compris.
const require = createRequire(import.meta.url);
const plugin = require("../plugins/essayage-direct.js") as {
  poserTexteMicro: (infoPlist: Record<string, unknown>, texte: unknown) => Record<string, unknown>;
};
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

describe("LiveKit se prépare au premier miroir, jamais au lancement de l'app", () => {
  it("aucun plugin ne touche à AppDelegate.swift pour lui", () => {
    for (const name of readdirSync(new URL("../plugins", import.meta.url)).filter((file) => file.endsWith(".js"))) expect(read(`../plugins/${name}`), name).not.toMatch(/LivekitReactNative|livekit_react_native/);
  });

  it("notre module le fait, et le moteur l'appelle avant de lire LiveKit ; sans lui, le miroir s'ouvre quand même", () => {
    const swift = read("../modules/mirror-picture/ios/MirrorPictureModule.swift");
    expect(swift).toMatch(/AsyncFunction\("prepare"\) \{ \(\) -> Void in\s*LivekitReactNative\.setup\(\)/);
    expect(read("../modules/mirror-picture/ios/MirrorPicture.podspec")).toContain("s.dependency 'livekit-react-native'\n");
    const engine = read("../src/lib/tryon-live-engine.ts");
    expect(engine).toContain('requireOptionalNativeModule<{ prepare?: () => Promise<void> }>("MirrorPicture")?.prepare?.().catch(() => {})');
    expect(engine.indexOf("?.prepare?.()")).toBeLessThan(engine.indexOf('await import("@livekit/react-native")'));
  });

  it("l'appel existe bien dans le module installé, et ne touche pas à la session audio", () => {
    const source = read("../../../node_modules/@livekit/react-native/ios/LivekitReactNative.m");
    expect(source).toContain("+(void)setup");
    expect(source).not.toMatch(/AVAudioSession|RTCAudioSession|setCategory|setActive/);
  });
});

describe("Info.plist : le texte du micro", () => {
  it("posé sans toucher au reste ; absent d'app.json : le build s'arrête", () => {
    expect(plugin.poserTexteMicro({ CFBundleName: "x" }, "Aucun son.")).toEqual({ CFBundleName: "x", NSMicrophoneUsageDescription: "Aucun son." });
    expect(() => plugin.poserTexteMicro({}, undefined)).toThrow(/micro/);
    expect(() => plugin.poserTexteMicro({}, " ")).toThrow(/micro/);
  });

  it("dans app.json, avant les modules qui le retirent : ils s'exécutent en ordre inverse, celui-ci a le dernier mot", () => {
    const { expo } = JSON.parse(readFileSync(new URL("../app.json", import.meta.url), "utf8")) as { expo: { plugins: unknown[] } };
    const names = expo.plugins.map((entry) => (Array.isArray(entry) ? entry[0] : entry));
    const own = names.indexOf("./plugins/essayage-direct.js");
    expect(own).toBeGreaterThanOrEqual(0);
    for (const remover of ["expo-image-picker", "expo-camera"]) expect(names.indexOf(remover), remover).toBeGreaterThan(own);
  });

  it("la caméra vient sans son lecteur de codes-barres : rien à lire, une bibliothèque de moins dans l'app", () => {
    const { expo } = JSON.parse(readFileSync(new URL("../app.json", import.meta.url), "utf8")) as { expo: { plugins: unknown[] } };
    const camera = expo.plugins.find((entry) => Array.isArray(entry) && entry[0] === "expo-camera") as [string, Record<string, unknown>];
    expect(camera[1].barcodeScannerEnabled).toBe(false);
  });
});
