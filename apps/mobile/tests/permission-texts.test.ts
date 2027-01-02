import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Texte de la fenêtre d'autorisation d'iOS (accès aux photos) : écrit à trois
// endroits — app.json (deux modules), locales/fr.json (iPhone en français),
// locales/en.json. Lot 4 ter : le texte avait été changé dans app.json mais
// pas dans locales/fr.json, et iOS montrait encore l'ancien en français.
function lire(chemin: string): unknown {
  return JSON.parse(readFileSync(new URL(chemin, import.meta.url), "utf8"));
}

function champ(objet: unknown, cle: string): unknown {
  if (typeof objet !== "object" || objet === null || !(cle in objet)) throw new Error(`« ${cle} » absent`);
  return Reflect.get(objet, cle);
}

function texte(objet: unknown, cle: string): string {
  const valeur = champ(objet, cle);
  if (typeof valeur !== "string" || valeur.trim() === "") throw new Error(`« ${cle} » vide`);
  return valeur;
}

/** Texte « photosPermission » (ou une autre clé) d'un module dans app.json. */
function textePlugin(nom: string, cle = "photosPermission"): string {
  const plugins = champ(champ(lire("../app.json"), "expo"), "plugins");
  if (!Array.isArray(plugins)) throw new Error("plugins absents");
  const entree: unknown = plugins.find((p: unknown) => Array.isArray(p) && p[0] === nom);
  if (!Array.isArray(entree)) throw new Error(`${nom} absent`);
  return texte(entree[1], cle);
}

describe("texte de l'autorisation d'accès aux photos (iOS)", () => {
  it("le même en français partout : app.json (deux modules) et locales/fr.json", () => {
    const fr = texte(lire("../locales/fr.json"), "NSPhotoLibraryUsageDescription");
    expect(textePlugin("expo-media-library")).toBe(fr);
    expect(textePlugin("expo-image-picker")).toBe(fr);
  });

  it("présent en anglais, et traduit", () => {
    const en = texte(lire("../locales/en.json"), "NSPhotoLibraryUsageDescription");
    expect(en).not.toBe(texte(lire("../locales/fr.json"), "NSPhotoLibraryUsageDescription"));
  });
});

// Lot « app iPhone prête » (point 14) : bouton « Prendre une photo » du Spotter.
describe("texte de l'autorisation d'accès à l'appareil photo (iOS)", () => {
  it("le même en français dans app.json et locales/fr.json ; présent et traduit en anglais", () => {
    const fr = texte(lire("../locales/fr.json"), "NSCameraUsageDescription");
    expect(textePlugin("expo-image-picker", "cameraPermission")).toBe(fr);
    const en = texte(lire("../locales/en.json"), "NSCameraUsageDescription");
    expect(en).not.toBe(fr);
  });

  it("dit aussi l'essayage : la vidéo et le miroir se filment (croquis du 30 décembre 2026) ; expo-camera a le même texte", () => {
    expect(texte(lire("../locales/fr.json"), "NSCameraUsageDescription")).toContain("vous photographier ou vous filmer pour l'essayer sur vous");
    expect(texte(lire("../locales/en.json"), "NSCameraUsageDescription")).toContain("to take a photo or a video of yourself and try it on");
    expect(textePlugin("expo-camera", "cameraPermission")).toBe(textePlugin("expo-image-picker", "cameraPermission"));
  });

  it("le micro n'est jamais demandé", () => {
    const plugins = champ(champ(lire("../app.json"), "expo"), "plugins") as unknown[];
    const options = (nom: string) => (plugins.find((p: unknown) => Array.isArray(p) && p[0] === nom) as [string, Record<string, unknown>])[1];
    expect(options("expo-image-picker").microphonePermission).toBe(false);
    expect(options("expo-camera").microphonePermission).toBe(false);
    expect(options("expo-camera").recordAudioAndroid).toBe(false);
  });

  // 30 décembre 2026 : la bibliothèque du miroir (WebRTC) contient les appels du micro ; Apple refuse alors l'app sans ce
  // texte (ITMS-90683), même jamais montré. Il dit la vérité : aucun son. Posé par plugins/essayage-direct.js.
  it("le texte du micro : présent, le même partout, et il dit qu'aucun son n'est enregistré", () => {
    const fr = texte(lire("../locales/fr.json"), "NSMicrophoneUsageDescription");
    const en = texte(lire("../locales/en.json"), "NSMicrophoneUsageDescription");
    expect(textePlugin("./plugins/essayage-direct.js", "microphonePermission")).toBe(fr);
    expect(fr).toContain("n'enregistre aucun son");
    expect(en).toContain("records no sound");
    expect(fr).not.toMatch(/https?:/);
  });

  it("« Enregistrer » une vidéo ou une photo d'essayage : le droit d'ajouter à Photos a son texte, le même partout", () => {
    const fr = texte(lire("../locales/fr.json"), "NSPhotoLibraryAddUsageDescription");
    expect(textePlugin("expo-media-library", "savePhotosPermission")).toBe(fr);
    expect(texte(lire("../locales/en.json"), "NSPhotoLibraryAddUsageDescription")).not.toBe(fr);
  });
});
