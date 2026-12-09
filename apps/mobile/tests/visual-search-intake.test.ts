import { beforeEach, describe, expect, it, vi } from "vitest";

// Mission « liens vidéo » : réception d'une capture de la recherche d'image
// d'iOS. Identifiant strict (un UUID, jamais un chemin), capture copiée dans
// le cache, fichier du groupe d'apps effacé, capture mise en attente pour le
// Spotter (source « visual_intelligence »). Doubles : liens d'ouverture,
// fichiers, retour au premier plan.
const { linking, disk, appState } = vi.hoisted(() => {
  let onUrl: ((event: { url: string }) => void) | null = null;
  const linking = {
    getLinkingURL: vi.fn((): string | null => null),
    addEventListener: vi.fn((_type: string, handler: (event: { url: string }) => void) => {
      onUrl = handler;
      return { remove: () => (onUrl = null) };
    }),
    open: (url: string) => onUrl?.({ url }),
  };
  const GROUP = "file:///private/var/mobile/Containers/Shared/AppGroup/0D1E2F/";
  const CACHE = "file:///var/mobile/Containers/Data/Application/ABC/Library/Caches/";
  const disk = {
    GROUP,
    CACHE,
    files: new Map<string, number>(),
    /** Date de modification d'un fichier (ms), quand le test la donne. */
    times: new Map<string, number>(),
    texts: new Map<string, { content: string; at: number | null }>(),
    deleted: [] as string[],
    copied: [] as [string, string][],
    // Objet partagé (pas une copie) : le test peut le changer après coup.
    faults: { copy: false },
  };
  const join = (parts: (string | { uri: string })[]) => parts.map((part) => (typeof part === "string" ? part : part.uri)).reduce((base, part) => `${base.replace(/\/?$/, "/")}${part}`);
  class File {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = join(parts);
    }
    get exists() {
      return disk.files.has(this.uri) || disk.texts.has(this.uri);
    }
    get name() {
      return this.uri.split("/").pop() ?? "";
    }
    get lastModified() {
      return disk.texts.get(this.uri)?.at ?? disk.times.get(this.uri) ?? null;
    }
    textSync() {
      const text = disk.texts.get(this.uri);
      if (!text) throw new Error("introuvable");
      return text.content;
    }
    async copy(target: { uri: string }) {
      if (disk.faults.copy) throw new Error("copie impossible");
      const size = disk.files.get(this.uri);
      if (size === undefined) throw new Error("introuvable");
      disk.files.set(target.uri, size);
      disk.copied.push([this.uri, target.uri]);
    }
    async move(target: { uri: string }) {
      const size = disk.files.get(this.uri);
      if (size === undefined) throw new Error("introuvable");
      disk.files.delete(this.uri);
      disk.files.set(target.uri, size);
      this.uri = target.uri;
    }
    delete() {
      disk.files.delete(this.uri);
      disk.texts.delete(this.uri);
      disk.deleted.push(this.uri);
    }
  }
  class Directory {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = join(parts).replace(/\/?$/, "/");
    }
    get exists() {
      return [...disk.files.keys()].some((uri) => uri.startsWith(this.uri));
    }
    create() {}
    list() {
      return [...disk.files.keys()].filter((uri) => uri.startsWith(this.uri)).map((uri) => new File(uri));
    }
  }
  let onState: ((state: string) => void) | null = null;
  const appState = {
    addEventListener: vi.fn((_type: string, handler: (state: string) => void) => {
      onState = handler;
      return { remove: () => (onState = null) };
    }),
    change: (state: string) => onState?.(state),
  };
  return { linking, disk: { ...disk, File, Directory }, appState };
});

const { discardLocalFile } = vi.hoisted(() => ({ discardLocalFile: vi.fn() }));
vi.mock("react-native", () => ({ Platform: { OS: "ios" }, AppState: appState }));
vi.mock("../src/lib/video-frames", () => ({ discardLocalFile }));
vi.mock("expo-linking", () => ({ getLinkingURL: linking.getLinkingURL, addEventListener: linking.addEventListener }));
vi.mock("expo-file-system", () => ({
  File: disk.File,
  Directory: disk.Directory,
  Paths: { cache: new disk.Directory(disk.CACHE), appleSharedContainers: { "group.com.spottoshop.app": new disk.Directory(disk.GROUP) } },
}));

import { redirectSystemPath } from "../src/app/+native-intent";
import { peekSharedItem, receiveSharedItem, sharedRefusalMessage, takeSharedItem } from "../src/lib/shared-item";
import {
  PENDING_VISUAL_SEARCH_FILE,
  VISUAL_SEARCH_FOLDER,
  VISUAL_SEARCH_MAX_AGE_MS,
  isCaptureId,
  moveIntoCaptureCache,
  pendingVisualSearchOpening,
  startVisualSearchIntake,
  supportsVisualSearch,
  takeVisualSearchCapture,
  visualSearchCaptureId,
} from "../src/lib/visual-search-intake";

const ID = "3f2c8a1e-9b7d-4c21-a5e0-1d2b3c4d5e6f";
const opening = (id: string) => `spotto://recherche-image?fichier=${id}`;
const inGroup = (id: string) => `${disk.GROUP}${VISUAL_SEARCH_FOLDER}/${id}.jpg`;
const infoInGroup = (id: string) => `${disk.GROUP}${VISUAL_SEARCH_FOLDER}/${id}.json`;
const INFO = { width: 1260, height: 2574, call: 1, calls: 2, labelsCount: 3, labels: ["bag", "handbag", "tote"], at: 1_765_000_000_000 };
const inCache = (id: string) => `${disk.CACHE}recherche-image/${id}.jpg`;

beforeEach(() => {
  vi.clearAllMocks();
  takeSharedItem();
  disk.files.clear();
  disk.times.clear();
  disk.texts.clear();
  disk.deleted.length = 0;
  disk.copied.length = 0;
  disk.faults.copy = false;
  linking.getLinkingURL.mockReturnValue(null);
});

describe("lien d'ouverture de la recherche d'image : vérifié strictement", () => {
  it("l'adresse exacte écrite par le Swift : identifiant rendu", () => {
    expect(visualSearchCaptureId(opening(ID))).toBe(ID);
    expect(isCaptureId(ID)).toBe(true);
  });

  it.each([
    opening(ID.toUpperCase()),
    opening(`${ID}&x=1`),
    opening("../../Library/Preferences/x"),
    opening("..%2F..%2Fx"),
    opening(`${ID}/../x`),
    opening(""),
    opening("3f2c8a1e9b7d4c21a5e01d2b3c4d5e6f"),
    `autre://recherche-image?fichier=${ID}`,
    `spotto://recherche-image/?fichier=${ID}`,
    `spotto://dataUrl=spottoShareKey#media`,
    `https://spotto.example/recherche-image?fichier=${ID}`,
  ])("« %s » : refusé", (url) => {
    expect(visualSearchCaptureId(url)).toBeNull();
  });

  it("identifiant qui n'est pas un UUID : aucun fichier lu ni effacé (pas de chemin « ../ »)", async () => {
    disk.files.set(`${disk.GROUP}secret.jpg`, 10);
    for (const id of ["../secret", "..%2Fsecret", "", ID.toUpperCase(), `${ID}.jpg`]) expect(await takeVisualSearchCapture(id)).toBeNull();
    expect(disk.deleted).toEqual([]);
    expect(disk.copied).toEqual([]);
  });

  it("fichier d'attente : seule une adresse d'ouverture exacte, de moins de 10 minutes (au-delà, la capture est effacée)", () => {
    expect(VISUAL_SEARCH_MAX_AGE_MS).toBe(10 * 60_000);
    expect(pendingVisualSearchOpening(`  ${opening(ID)}\n`, 1_000, 1_000 + 9 * 60_000)).toBe(opening(ID));
    expect(pendingVisualSearchOpening(opening(ID), 1_000, 1_000 + 11 * 60_000)).toBeNull();
    expect(pendingVisualSearchOpening(opening(ID), null, 0)).toBe(opening(ID));
    expect(pendingVisualSearchOpening("spotto://ailleurs", null, 0)).toBeNull();
  });

  it("l'adresse ne désigne aucun écran : le routeur ne cherche pas de page", () => {
    expect(redirectSystemPath({ path: opening(ID), initial: true })).toBe("/");
    expect(redirectSystemPath({ path: opening(ID), initial: false })).toBeNull();
    expect(redirectSystemPath({ path: opening("../x"), initial: false })).toBe(opening("../x"));
  });

  it("iPhone sous iOS 26 ou suivant seulement", () => {
    expect(supportsVisualSearch("ios", "26.1")).toBe(true);
    expect(supportsVisualSearch("ios", 27)).toBe(true);
    expect(supportsVisualSearch("ios", "18.6")).toBe(false);
    expect(supportsVisualSearch("web", "26")).toBe(false);
  });
});

describe("capture reçue : copiée dans le cache, fichier du groupe d'apps effacé", () => {
  it("copie dans le cache de l'app, puis effacement dans le groupe d'apps", async () => {
    disk.files.set(inGroup(ID), 120_000);
    expect(await takeVisualSearchCapture(ID)).toBe(inCache(ID));
    expect(disk.copied).toEqual([[inGroup(ID), inCache(ID)]]);
    expect(disk.deleted).toEqual([inGroup(ID)]);
    expect(disk.files.has(inGroup(ID))).toBe(false);
  });

  it("copie impossible : le fichier du groupe d'apps est effacé quand même, rien n'est rendu", async () => {
    disk.files.set(inGroup(ID), 120_000);
    disk.faults.copy = true;
    expect(await takeVisualSearchCapture(ID)).toBeNull();
    expect(disk.deleted).toEqual([inGroup(ID)]);
  });

  it("app ouverte par le lien : la capture attend le Spotter, comme une image partagée (source « visual_intelligence »)", async () => {
    disk.files.set(inGroup(ID), 120_000);
    const stop = startVisualSearchIntake();
    linking.open(opening(ID));
    linking.open(opening(ID));
    // Sans petit fichier (Swift d'avant le build 9) : capture null, la capture s'ouvre comme avant.
    await vi.waitFor(() => expect(peekSharedItem()).toEqual({ kind: "image", uri: inCache(ID), width: null, height: null, origin: "visual_intelligence", capture: null }));
    expect(disk.copied).toHaveLength(1);
    stop();
  });

  it("build 9 : le petit fichier « <id>.json » est lu, joint à la capture (des nombres seulement), puis effacé du groupe d'apps", async () => {
    disk.files.set(inGroup(ID), 120_000);
    disk.texts.set(infoInGroup(ID), { content: JSON.stringify({ ...INFO, inconnu: "ignoré" }), at: Date.now() });
    const stop = startVisualSearchIntake();
    linking.open(opening(ID));
    await vi.waitFor(() =>
      expect(peekSharedItem()).toEqual({
        kind: "image",
        uri: inCache(ID),
        width: null,
        height: null,
        origin: "visual_intelligence",
        capture: { width: 1260, height: 2574, call: 1, calls: 2, labels: 3, words: ["bag", "handbag", "tote"], at: 1_765_000_000_000 },
      })
    );
    expect(disk.deleted).toContain(infoInGroup(ID));
    expect(disk.texts.has(infoInGroup(ID))).toBe(false);
    stop();
  });

  it("build 9 : petit fichier abîmé → capture null (elle s'ouvre quand même), et il est effacé", async () => {
    disk.files.set(inGroup(ID), 120_000);
    disk.texts.set(infoInGroup(ID), { content: "{ abîmé", at: Date.now() });
    const stop = startVisualSearchIntake();
    linking.open(opening(ID));
    await vi.waitFor(() => expect(peekSharedItem()).toMatchObject({ kind: "image", uri: inCache(ID), capture: null }));
    expect(disk.texts.has(infoInGroup(ID))).toBe(false);
    stop();
  });

  it("app lancée par le lien, ou lien noté dans le fichier d'attente : lu une seule fois, fichier d'attente effacé", async () => {
    disk.files.set(inGroup(ID), 120_000);
    disk.texts.set(`${disk.GROUP}${PENDING_VISUAL_SEARCH_FILE}`, { content: opening(ID), at: Date.now() });
    linking.getLinkingURL.mockReturnValue(opening(ID));
    const stop = startVisualSearchIntake();
    await vi.waitFor(() => expect(peekSharedItem()).toMatchObject({ kind: "image", origin: "visual_intelligence" }));
    expect(disk.copied).toHaveLength(1);
    expect(disk.deleted).toContain(`${disk.GROUP}${PENDING_VISUAL_SEARCH_FILE}`);
    stop();
  });

  // Build 9 (lot 7a) : capture introuvable = dite au Spotter (« Cette capture n'est plus disponible… »), mais jamais au
  // prix de l'élément qui l'attend déjà (un lien forgé par une autre app ne peut rien obtenir de plus que ce message).
  it("revue de sécurité : capture introuvable (lien forgé, capture effacée) alors qu'un élément attend : il reste, sa copie aussi", async () => {
    const shared = { kind: "image" as const, uri: `${disk.CACHE}partage/photo.jpg`, width: 10, height: 10 };
    receiveSharedItem(shared);
    const stop = startVisualSearchIntake();
    linking.open(opening(ID));
    linking.open(opening("0a0b0c0d-0000-4000-8000-000000000000"));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(peekSharedItem()).toEqual(shared);
    expect(discardLocalFile).not.toHaveBeenCalled();
    stop();
  });

  it("build 9 : capture introuvable et rien n'attend : refus « capture plus disponible », dit par le Spotter (au lieu du silence)", async () => {
    const stop = startVisualSearchIntake();
    linking.open(opening(ID));
    await vi.waitFor(() => expect(peekSharedItem()).toEqual({ kind: "refused", reason: "captureGone", origin: "visual_intelligence" }));
    expect(sharedRefusalMessage("captureGone")).toBe("Cette capture n'est plus disponible. Refaites la recherche d'image.");
    stop();
  });

  // Relecture du lot 7a : le fichier d'attente d'une capture déjà prise par le lien restait ; un lancement suivant, dans
  // les 10 minutes, disait à tort « Cette capture n'est plus disponible » (et comptait un faux « missing »).
  it("build 9 : lien relu dans le fichier d'attente pour une capture absente (déjà prise) : le silence d'avant, rien n'est mis en attente", async () => {
    disk.texts.set(`${disk.GROUP}${PENDING_VISUAL_SEARCH_FILE}`, { content: opening(ID), at: Date.now() });
    const stop = startVisualSearchIntake();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(peekSharedItem()).toBeNull();
    expect(disk.texts.has(`${disk.GROUP}${PENDING_VISUAL_SEARCH_FILE}`)).toBe(false);
    // Même chose au retour au premier plan.
    disk.texts.set(`${disk.GROUP}${PENDING_VISUAL_SEARCH_FILE}`, { content: opening("0a0b0c0d-0000-4000-8000-000000000000"), at: Date.now() });
    appState.change("active");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(peekSharedItem()).toBeNull();
    stop();
  });

  it("build 9 : la capture arrive par le lien d'iOS : le fichier d'attente qui la désigne est effacé ; celui d'une autre capture reste", async () => {
    disk.files.set(inGroup(ID), 120_000);
    const stop = startVisualSearchIntake();
    const pending = `${disk.GROUP}${PENDING_VISUAL_SEARCH_FILE}`;
    disk.texts.set(pending, { content: opening(ID), at: Date.now() });
    linking.open(opening(ID));
    expect(disk.texts.has(pending)).toBe(false);
    await vi.waitFor(() => expect(peekSharedItem()).toMatchObject({ kind: "image", uri: inCache(ID) }));
    takeSharedItem();
    const OTHER = "11111111-2222-4333-8444-555555555555";
    disk.texts.set(pending, { content: opening(OTHER), at: Date.now() });
    linking.open(opening(ID));
    expect(disk.texts.has(pending)).toBe(true);
    stop();
  });

  it("build 9 : image absente mais petit fichier présent : refus « plus disponible », et le petit fichier ne reste pas", async () => {
    disk.texts.set(infoInGroup(ID), { content: JSON.stringify(INFO), at: Date.now() });
    const stop = startVisualSearchIntake();
    linking.open(opening(ID));
    await vi.waitFor(() => expect(peekSharedItem()).toMatchObject({ kind: "refused", reason: "captureGone" }));
    expect(disk.texts.has(infoInGroup(ID))).toBe(false);
    stop();
  });

  it("copie impossible : refus « illisible », dit par le Spotter (venu de la recherche d'image d'iOS)", async () => {
    disk.files.set(inGroup(ID), 120_000);
    disk.faults.copy = true;
    const stop = startVisualSearchIntake();
    linking.open(opening(ID));
    await vi.waitFor(() => expect(peekSharedItem()).toEqual({ kind: "refused", reason: "unreadable", origin: "visual_intelligence" }));
    stop();
  });

  it("revue de sécurité : la capture remplace un élément partagé en attente : la copie de celui-ci est effacée", async () => {
    receiveSharedItem({ kind: "video", uri: `${disk.CACHE}partage/video.mov`, sizeBytes: 10 } as Parameters<typeof receiveSharedItem>[0]);
    disk.files.set(inGroup(ID), 120_000);
    const stop = startVisualSearchIntake();
    linking.open(opening(ID));
    await vi.waitFor(() => expect(peekSharedItem()).toMatchObject({ kind: "image", origin: "visual_intelligence" }));
    expect(discardLocalFile).toHaveBeenCalledWith(`${disk.CACHE}partage/video.mov`);
    stop();
  });

  it("retour au premier plan : le fichier d'attente est relu", async () => {
    disk.files.set(inGroup(ID), 120_000);
    const stop = startVisualSearchIntake();
    disk.texts.set(`${disk.GROUP}${PENDING_VISUAL_SEARCH_FILE}`, { content: opening(ID), at: null });
    appState.change("active");
    await vi.waitFor(() => expect(peekSharedItem()).toMatchObject({ kind: "image" }));
    stop();
  });
});

describe("revue de sécurité : captures jamais ouvertes, effacées par l'app", () => {
  const OTHER = "11111111-2222-4333-8444-555555555555";
  const OLD = Date.now() - 11 * 60_000;

  it("au lancement : les captures du groupe d'apps de plus de 10 minutes sont effacées, sauf celle qu'on ouvre ; les récentes restent", async () => {
    const RECENT = "22222222-3333-4444-8555-666666666666";
    for (const [id, at] of [[ID, OLD], [OTHER, OLD], [RECENT, Date.now() - 60_000]] as const) {
      disk.files.set(inGroup(id), 1);
      disk.times.set(inGroup(id), at);
    }
    linking.getLinkingURL.mockReturnValue(opening(ID));
    const stop = startVisualSearchIntake();
    expect(disk.deleted).toContain(inGroup(OTHER));
    expect(disk.files.has(inGroup(RECENT))).toBe(true);
    // La capture ouverte n'est pas effacée par le nettoyage : elle est copiée d'abord.
    await vi.waitFor(() => expect(peekSharedItem()).toMatchObject({ kind: "image", uri: inCache(ID) }));
    expect(disk.copied).toEqual([[inGroup(ID), inCache(ID)]]);
    stop();
  });

  it("au retour au premier plan : même nettoyage", () => {
    const stop = startVisualSearchIntake();
    disk.files.set(inGroup(OTHER), 1);
    disk.times.set(inGroup(OTHER), OLD);
    appState.change("background");
    expect(disk.files.has(inGroup(OTHER))).toBe(true);
    appState.change("active");
    expect(disk.files.has(inGroup(OTHER))).toBe(false);
    stop();
  });

  it("image préparée d'une capture : rangée dans « recherche-image/ » du cache (vidé à chaque lancement)", async () => {
    disk.files.set(`${disk.CACHE}ImageManipulator/abc.jpg`, 5);
    expect(await moveIntoCaptureCache(`${disk.CACHE}ImageManipulator/abc.jpg`)).toBe(`${disk.CACHE}recherche-image/abc.jpg`);
    expect(disk.files.has(`${disk.CACHE}ImageManipulator/abc.jpg`)).toBe(false);
    // Déjà rangée, ou introuvable : l'adresse reste la même.
    expect(await moveIntoCaptureCache(`${disk.CACHE}recherche-image/abc.jpg`)).toBe(`${disk.CACHE}recherche-image/abc.jpg`);
    expect(await moveIntoCaptureCache(`${disk.CACHE}ImageManipulator/absente.jpg`)).toBe(`${disk.CACHE}ImageManipulator/absente.jpg`);
  });
});
