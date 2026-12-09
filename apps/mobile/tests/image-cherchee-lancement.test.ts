import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Intégration du build 7 : l'image prise dans le lecteur de Spotto (l'image de la vidéo, ou la photo réduite d'une
// publication de photos) ne reste pas sur le téléphone si l'app est fermée avant « Fermer » : elle est rangée dans le
// dossier « lecteur-instantane/ » du cache, celui que le lancement suivant vide (clearPlayerSnapshots). Doubles :
// fichiers (un disque en mémoire, déplacement et effacement).
const { disk } = vi.hoisted(() => {
  const CACHE = "file:///var/mobile/Containers/Data/Application/ABC/Library/Caches/";
  const state = { CACHE, files: new Set<string>(), refuseMove: false };
  const join = (parts: (string | { uri: string })[]) => parts.map((part) => (typeof part === "string" ? part : part.uri)).reduce((base, part) => `${base.replace(/\/?$/, "/")}${part}`);
  class File {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = join(parts);
    }
    get exists() {
      return state.files.has(this.uri);
    }
    delete() {
      state.files.delete(this.uri);
    }
    async move(folder: { uri: string }) {
      if (state.refuseMove) throw new Error("move refused");
      const target = `${folder.uri}${this.uri.split("/").pop()}`;
      state.files.delete(this.uri);
      state.files.add(target);
      this.uri = target;
    }
  }
  class Directory {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = join(parts).replace(/\/?$/, "/");
    }
    get exists() {
      return [...state.files].some((uri) => uri.startsWith(this.uri));
    }
    create() {}
    list() {
      return [...state.files].filter((uri) => uri.startsWith(this.uri)).map((uri) => new File(uri));
    }
  }
  return { disk: { state, File, Directory } };
});

vi.mock("react-native", () => ({ Platform: { OS: "ios" } }));
vi.mock("expo-file-system", () => ({ File: disk.File, Directory: disk.Directory, Paths: { cache: new disk.Directory(disk.state.CACHE) } }));

import { clearPlayerSnapshots, intoSnapshotFolder } from "../src/lib/player-snapshot-files";

const CACHE = disk.state.CACHE;
const read = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");

beforeEach(() => {
  disk.state.files.clear();
  disk.state.refuseMove = false;
});

describe("l'image cherchée du lecteur de Spotto ne survit pas à l'app", () => {
  it("permis : rangée dans « lecteur-instantane/ », elle est effacée au lancement suivant", async () => {
    disk.state.files.add(`${CACHE}ImageManipulator/image.jpg`);
    const moved = await intoSnapshotFolder(`${CACHE}ImageManipulator/image.jpg`);
    expect(moved).toBe(`${CACHE}lecteur-instantane/image.jpg`);
    expect([...disk.state.files]).toEqual([`${CACHE}lecteur-instantane/image.jpg`]);
    // L'app est tuée avant « Fermer » ; au lancement suivant, le dossier est vidé.
    clearPlayerSnapshots();
    expect(disk.state.files.size).toBe(0);
  });

  it("refusé : une image qui n'a pas pu être rangée est effacée et ne sert pas (jamais laissée dans le cache)", async () => {
    disk.state.files.add(`${CACHE}ImageManipulator/image.jpg`);
    disk.state.refuseMove = true;
    expect(await intoSnapshotFolder(`${CACHE}ImageManipulator/image.jpg`)).toBeNull();
    expect(disk.state.files.size).toBe(0);
  });

  it("le lecteur officiel (build 9) : l'image vient du module natif, écrite dans le dossier des instantanés, avant de s'en servir", () => {
    // Le lecteur de Spotto des builds 7-8 (NativeSpot) est retiré ; l'image du lecteur officiel est écrite par le module
    // natif dans `lecteur-instantane/` (lib/player-capture.ts), le dossier que le lancement vide.
    const spot = read("src/components/official-spot.tsx");
    const ensure = spot.slice(spot.indexOf("const ensureFrame = useCallback"), spot.indexOf("// ---- Les gestes ----"));
    expect(ensure.indexOf("shot = await captureNow();")).toBeLessThan(ensure.indexOf("beginFromPhoto("));
    expect(read("src/lib/player-capture.ts")).toContain("capturePlayer({");
    expect(read("src/lib/player-snapshot-files.ts")).toContain("lecteur-instantane");
    // Le lancement vide toujours ce dossier ; le site n'a rien à ranger.
    expect(read("src/app/_layout.tsx")).toContain("useEffect(clearPlayerSnapshots, [])");
    expect(read("src/lib/player-snapshot-files.web.ts")).toContain("export async function intoSnapshotFolder(uri: string): Promise<string | null> {\n  return uri;\n}");
  });
});
