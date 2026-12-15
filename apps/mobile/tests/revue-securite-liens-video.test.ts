import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Revue de sécurité des liens vidéo, côté app : instantanés du lecteur rangés
// dans « lecteur-instantane/ » du cache et effacés au lancement, instantané
// illisible effacé, image à ne pas garder effacée quand on quitte « Entourez
// la pièce », lien en attente oublié à la déconnexion, et l'étiquette qui dit
// que les pièces trouvées seront ajoutées, sans le nom de la personne, à la
// vidéo. Doubles : fichiers, module natif, taille d'image, petite copie du
// contrôle « image noire » (retours du build 2 : une vraie image, ici).
const { disk, native, getSize, discardLocalFile, smallCopy } = vi.hoisted(() => {
  const CACHE = "file:///var/mobile/Containers/Data/Application/ABC/Library/Caches/";
  const disk = { CACHE, files: new Set<string>(), deleted: [] as string[] };
  const join = (parts: (string | { uri: string })[]) => parts.map((part) => (typeof part === "string" ? part : part.uri)).reduce((base, part) => `${base.replace(/\/?$/, "/")}${part}`);
  class File {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = join(parts);
    }
    delete() {
      disk.files.delete(this.uri);
      disk.deleted.push(this.uri);
    }
  }
  class Directory {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = join(parts).replace(/\/?$/, "/");
    }
    get exists() {
      return [...disk.files].some((uri) => uri.startsWith(this.uri));
    }
    list() {
      return [...disk.files].filter((uri) => uri.startsWith(this.uri)).map((uri) => new File(uri));
    }
  }
  return {
    disk: { ...disk, File, Directory },
    native: { snapshot: vi.fn(async (_tag: number) => `${CACHE}lecteur-instantane/lecteur-instantane-1.jpg`) },
    getSize: vi.fn((_uri: string, ok: (width: number, height: number) => void, _fail: (error: Error) => void) => ok(1600, 900)),
    discardLocalFile: vi.fn(),
    smallCopy: { uri: `${CACHE}ImageManipulator/controle.png`, base64: "" },
  };
});

vi.mock("react-native", () => ({ Platform: { OS: "ios" }, Image: { getSize } }));
vi.mock("expo", () => ({ requireOptionalNativeModule: () => native }));
vi.mock("expo-file-system", () => ({ File: disk.File, Directory: disk.Directory, Paths: { cache: new disk.Directory(disk.CACHE) } }));
vi.mock("../src/lib/video-frames", () => ({ discardLocalFile }));
vi.mock("expo-image-manipulator", () => ({
  SaveFormat: { PNG: "png" },
  ImageManipulator: { manipulate: () => ({ resize: () => {}, renderAsync: async () => ({ saveAsync: async () => ({ ...smallCopy }) }) }) },
}));

import { PLAYER_SNAPSHOT_FOLDER, clearPlayerSnapshots } from "../src/lib/player-snapshot-files";
import { snapshotPlayer } from "../src/lib/player-snapshot";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import { grayPngBase64 } from "./fake-png";

// Une vraie image (damier), que le contrôle « image noire » laisse passer.
smallCopy.base64 = grayPngBase64(96, 171, (x, y) => (((x >> 2) + (y >> 2)) % 2 ? 200 : 60));

const MOBILE = join(__dirname, "..");
const read = (path: string) => readFileSync(join(MOBILE, path), "utf8");
/** Code sans ses commentaires (« // … »). */
const code = (path: string) => read(path).replace(/^\s*\/\/.*$/gm, "");

beforeEach(() => {
  vi.clearAllMocks();
  disk.files.clear();
  disk.deleted.length = 0;
});

describe("lecteur-01 / reception-03 : instantanés du lecteur", () => {
  it("le module natif écrit dans le sous-dossier « lecteur-instantane/ » du cache, créé au besoin", () => {
    const swift = code("modules/spotto-player-snapshot/ios/SpottoPlayerSnapshotModule.swift");
    expect(swift).toContain(`static let folder = "${PLAYER_SNAPSHOT_FOLDER}"`);
    expect(swift).toContain("cache.appendingPathComponent(Self.folder, isDirectory: true)");
    expect(swift).toContain("FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)");
  });

  it("au lancement : tout le dossier des instantanés est vidé, rien d'autre du cache n'est touché", () => {
    disk.files.add(`${disk.CACHE}lecteur-instantane/lecteur-instantane-1.jpg`);
    disk.files.add(`${disk.CACHE}lecteur-instantane/lecteur-instantane-2.jpg`);
    disk.files.add(`${disk.CACHE}ImageManipulator/photo.jpg`);
    clearPlayerSnapshots();
    expect([...disk.files]).toEqual([`${disk.CACHE}ImageManipulator/photo.jpg`]);
    expect(disk.deleted).toHaveLength(2);
    expect(code("src/app/_layout.tsx")).toContain("useEffect(clearPlayerSnapshots, [])");
  });

  it("taille de l'instantané illisible : le fichier est effacé avant l'erreur (son adresse serait perdue)", async () => {
    getSize.mockImplementationOnce((_uri, _ok, fail) => fail(new Error("illisible")));
    await expect(snapshotPlayer(7, "tiktok")).rejects.toThrow("illisible");
    expect(discardLocalFile).toHaveBeenCalledWith(`${disk.CACHE}lecteur-instantane/lecteur-instantane-1.jpg`);
    // Taille lue, image non vide : l'instantané n'est pas effacé (seule la petite copie du contrôle l'est), l'adresse est rendue.
    await expect(snapshotPlayer(7, "tiktok")).resolves.toEqual({ uri: `${disk.CACHE}lecteur-instantane/lecteur-instantane-1.jpg`, width: 1600, height: 900 });
    expect(discardLocalFile.mock.calls.map(([uri]) => uri)).toEqual([`${disk.CACHE}lecteur-instantane/lecteur-instantane-1.jpg`, smallCopy.uri]);
  });

  it("retours du build 2 : image noire, blanche ou illisible refusée (« blank_frame ») et effacée ; l'écran y voit snapshot_failed", async () => {
    const snapshot = `${disk.CACHE}lecteur-instantane/lecteur-instantane-1.jpg`;
    const real = smallCopy.base64;
    try {
      smallCopy.base64 = grayPngBase64(96, 171, (x, y) => (x + y) % 20);
      await expect(snapshotPlayer(7, "tiktok")).rejects.toThrow("blank_frame");
      expect(discardLocalFile).toHaveBeenCalledWith(snapshot);
      discardLocalFile.mockClear();
      smallCopy.base64 = "";
      await expect(snapshotPlayer(7, "tiktok")).rejects.toThrow("blank_frame");
      expect(discardLocalFile).toHaveBeenCalledWith(snapshot);
    } finally {
      smallCopy.base64 = real;
    }
    // Permis : une vraie image passe.
    await expect(snapshotPlayer(7, "tiktok")).resolves.toMatchObject({ uri: snapshot });
    // Retours du build 3 : toute erreur de l'instantané passe par chooseSpotImage (lib/spot-moment.ts) ; sans
    // image du serveur : image noire, blanche ou illisible → le secours (snapshot_failed) ; lot 4b : image
    // floue → on reste sur le lecteur (jamais l'image envoyée, dans aucun des deux cas).
    const screen = code("src/app/(app)/spot/lecteur.tsx");
    expect(screen).toContain('snapshotResult.status === "rejected" ? snapshotErrorCode(snapshotResult.reason) : null');
    expect(screen).toMatch(/if \(choice\.source === "none"\) \{[\s\S]*?if \(choice\.reason === "snapshot_blurry"\) \{[\s\S]*?return;\s*\}\s*return fallback\("snapshot_failed"\);\s*\}/);
  });

  it("retours du build 3 : image floue refusée (« blurry_frame ») et effacée ; une image nette passe", async () => {
    const snapshot = `${disk.CACHE}lecteur-instantane/lecteur-instantane-1.jpg`;
    const real = smallCopy.base64;
    try {
      // Des bords étalés partout (larges ondulations), ni noir ni blanc : flou.
      // (Un dégradé sans aucun vrai bord n'a rien à juger : il passe.)
      smallCopy.base64 = grayPngBase64(96, 171, (x, y) => Math.round(120 + 70 * Math.sin(x / 8) * Math.cos(y / 11)));
      await expect(snapshotPlayer(7, "tiktok")).rejects.toThrow("blurry_frame");
      expect(discardLocalFile).toHaveBeenCalledWith(snapshot);
    } finally {
      smallCopy.base64 = real;
    }
    discardLocalFile.mockClear();
    await expect(snapshotPlayer(7, "tiktok")).resolves.toMatchObject({ uri: snapshot });
    expect(discardLocalFile).not.toHaveBeenCalledWith(snapshot);
  });

  it("instantané d'Instagram : une image floue n'est pas refusée pour flou (seul le contrôle noir ou blanc) ; TikTok la refuse", async () => {
    const snapshot = `${disk.CACHE}lecteur-instantane/lecteur-instantane-1.jpg`;
    const real = smallCopy.base64;
    try {
      // Gros plan net d'un satin uni à plis doux (amplitude 15 à 30) : la mesure le prend pour flou.
      for (const amplitude of [15, 30]) {
        smallCopy.base64 = grayPngBase64(96, 171, (x, y) => Math.round(110 + amplitude * Math.sin((2 * Math.PI * (x + 0.4 * y)) / 22)));
        // Permis : Instagram, l'instantané est la seule voie.
        await expect(snapshotPlayer(7, "instagram")).resolves.toMatchObject({ uri: snapshot });
        // Refusé : TikTok (fond flou de la capture 06), limite assumée quand l'image du serveur manque.
        await expect(snapshotPlayer(7, "tiktok")).rejects.toThrow("blurry_frame");
      }
      // Instagram garde le contrôle noir ou blanc.
      smallCopy.base64 = grayPngBase64(96, 171, (x, y) => (x + y) % 20);
      await expect(snapshotPlayer(7, "instagram")).rejects.toThrow("blank_frame");
    } finally {
      smallCopy.base64 = real;
    }
    // L'écran passe la plateforme du lien à l'instantané.
    expect(code("src/app/(app)/spot/lecteur.tsx")).toContain("snapshotPlayer(tag, platform)");
  });

  it("« Entourez la pièce » quitté : le brouillon dont l'image n'est pas à garder est abandonné (effet de démontage)", () => {
    expect(code("src/app/(app)/spot/lancer.tsx")).toContain("useEffect(() => leaveLaunchScreen, []);");
  });

  it("capture de la recherche d'image : l'image préparée est rangée dans « recherche-image/ » du cache", () => {
    expect(code("src/app/(app)/(tabs)/index.tsx")).toContain("await moveIntoCaptureCache(prepared.uri)");
  });
});

describe("reception-05 : lien de vidéo en attente oublié à la déconnexion et au changement de compte", () => {
  it("signOut l'efface avant de fermer la session ; un changement de compte aussi", () => {
    const auth = code("src/lib/auth-context.tsx");
    const signOut = auth.slice(auth.indexOf("const closeSession = useCallback"));
    expect(signOut.indexOf("await pendingVideoLinks.clear()")).toBeGreaterThan(-1);
    // « supabase.auth.signOut( » : avec ou sans options (« local » depuis le lot « durcissement des alertes »).
    expect(signOut.indexOf("supabase.auth.signOut(")).toBeGreaterThan(-1);
    expect(signOut.indexOf("await pendingVideoLinks.clear()")).toBeLessThan(signOut.indexOf("supabase.auth.signOut("));
    expect(auth).toContain("if (sessionUserChanged(previousUserRef.current, current)) void pendingVideoLinks.clear();");
  });
});

describe("reception-02 : l'étiquette dit ce que devient la recherche", () => {
  it("les pièces trouvées seront ajoutées, sans votre nom, aux pièces repérées de cette vidéo (français et anglais)", () => {
    expect(fr.videoLink.sharedAnonymously).toBe("Les pièces trouvées seront ajoutées, sans votre nom, aux pièces repérées de cette vidéo.");
    expect(en.videoLink.sharedAnonymously).toBe("The pieces found will be added, without your name, to the pieces spotted in this video.");
    expect(code("src/components/video-context-label.tsx")).toContain("{t.videoLink.sharedAnonymously}");
  });
});
