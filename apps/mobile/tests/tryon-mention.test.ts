import { beforeEach, describe, expect, it, vi } from "vitest";

// La vidéo produite ne sort de l'app (« Enregistrer », « Avis ») qu'avec sa mention gravée (lib/tryon-clip.ts, mentionedClip).
const { files, label } = vi.hoisted(() => ({ files: new Set<string>(), label: vi.fn() }));
vi.mock("expo", () => ({ requireOptionalNativeModule: () => ({ label }) }));
vi.mock("expo-media-library", () => ({ Asset: { create: vi.fn() }, requestPermissionsAsync: vi.fn() }));
vi.mock("react-native", () => ({ Share: { share: vi.fn() } }));
vi.mock("../src/lib/foreign-screen", () => ({ afterForeignScreen: (run: Promise<unknown>) => run }));
vi.mock("expo-file-system", () => {
  class File {
    uri: string;
    constructor(uri: string) {
      this.uri = uri;
    }
    get exists() {
      return files.has(this.uri);
    }
    delete() {
      files.delete(this.uri);
    }
  }
  return { File, Directory: class {}, Paths: { cache: { uri: "file:///cache/" } } };
});

import { eraseFile, mentionedClip } from "../src/lib/tryon-clip";

const FILM = "file:///cache/essayage/essais/video-1.mp4";
const MARKED = "file:///cache/essayage/essais/video-1-mention.mp4";
const MENTION = "Vidéo générée par IA · App";

beforeEach(() => {
  files.clear();
  files.add(FILM);
  label.mockReset().mockImplementation(async (_source: string, target: string) => {
    files.add(target);
    return true;
  });
});

describe("la vidéo marquée", () => {
  it("faite au premier geste, gardée pour les suivants", async () => {
    expect(await mentionedClip(FILM, MENTION)).toBe(MARKED);
    expect(await mentionedClip(FILM, MENTION)).toBe(MARKED);
    expect(label.mock.calls).toEqual([[FILM, MARKED, MENTION]]);
  });

  it("pas faite (refus, panne) : rien ne sort, et la copie commencée est effacée", async () => {
    label.mockImplementationOnce(async (_source: string, target: string) => {
      files.add(target);
      return false;
    });
    expect(await mentionedClip(FILM, MENTION)).toBeNull();
    expect([...files]).toEqual([FILM]);
    label.mockRejectedValueOnce(new Error("panne"));
    expect(await mentionedClip(FILM, MENTION)).toBeNull();
  });

  it("effacée avec la vidéo ; jamais un fichier d'ailleurs", async () => {
    await mentionedClip(FILM, MENTION);
    eraseFile(FILM);
    expect([...files]).toEqual([]);
    files.add("file:///photos/video-1.mp4");
    eraseFile("file:///photos/video-1.mp4");
    expect(files.size).toBe(1);
  });
});
