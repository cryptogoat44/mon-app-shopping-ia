import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

// Vidéo et miroir de l'essayage : ce que plugins/essayage-direct.js pose dans l'app construite. LiveKit est préparé avant
// React Native (AppDelegate.swift), et le texte du micro reste, alors que deux modules le retirent.
const require = createRequire(import.meta.url);
const plugin = require("../plugins/essayage-direct.js") as {
  preparerAppDelegate: (contenu: string) => string;
  poserTexteMicro: (infoPlist: Record<string, unknown>, texte: unknown) => Record<string, unknown>;
};

/** Début d'AppDelegate.swift tel que le donne le modèle d'Expo (SDK 57). */
const APP_DELEGATE = `internal import Expo
import React
import ReactAppDependencyProvider

@main
class AppDelegate: ExpoAppDelegate {
  var window: UIWindow?

  public override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    let delegate = ReactNativeDelegate()
    let factory = ExpoReactNativeFactory(delegate: delegate)
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }
}
`;

describe("AppDelegate.swift : le miroir est préparé avant React Native", () => {
  it("l'import, puis l'appel, avant le premier objet de React Native", () => {
    const out = plugin.preparerAppDelegate(APP_DELEGATE);
    expect(out).toContain("import ReactAppDependencyProvider\nimport livekit_react_native\n");
    expect(out.indexOf("LivekitReactNative.setup()")).toBeGreaterThan(out.indexOf("didFinishLaunchingWithOptions"));
    expect(out.indexOf("LivekitReactNative.setup()")).toBeLessThan(out.indexOf("let delegate = ReactNativeDelegate()"));
    expect(out).toContain("    LivekitReactNative.setup()\n\n    let delegate = ReactNativeDelegate()\n");
    // Rien d'autre ne change.
    expect(out.replace("import livekit_react_native\n", "").replace(/ {4}\/\/ Le miroir.*\n {4}LivekitReactNative\.setup\(\)\n\n/, "")).toBe(APP_DELEGATE);
  });

  it("deux passages : une seule fois (prebuild relancé)", () => {
    const once = plugin.preparerAppDelegate(APP_DELEGATE);
    expect(plugin.preparerAppDelegate(once)).toBe(once);
  });

  it("fichier d'une autre forme : le build s'arrête, plutôt qu'un miroir sans image", () => {
    expect(() => plugin.preparerAppDelegate("import UIKit\n")).toThrow(/AppDelegate/);
    expect(() => plugin.preparerAppDelegate(APP_DELEGATE.replace("let delegate = ReactNativeDelegate()", "let other = 1"))).toThrow(/AppDelegate/);
  });

  it("l'appel existe bien dans le module installé, et ne touche pas à la session audio", () => {
    const source = readFileSync(new URL("../../../node_modules/@livekit/react-native/ios/LivekitReactNative.m", import.meta.url), "utf8");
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
