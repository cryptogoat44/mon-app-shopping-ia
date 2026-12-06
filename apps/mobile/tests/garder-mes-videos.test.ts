import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

// « Mes vidéos » (build 7, voie B, lot « garder ») : télécharger une
// publication sur le téléphone, la garder 30 jours, la retrouver, la retirer.
// Les règles pures (media-library-rules.ts), puis le module du téléphone
// (media-library.ts) sur un faux système de fichiers en mémoire (aucun
// réseau : les « adresses » sont des clés de ce faux disque), puis les écrans
// lus comme du texte. Aucun contenu réel : liens, pseudos et fichiers fabriqués.
// Un cas refusé et un cas permis par règle.

// ---- Faux expo-file-system (en mémoire) ----

const disk = vi.hoisted(() => {
  const files = new Map<string, Uint8Array>();
  const dirs = new Set<string>();
  const remote = new Map<string, { bytes: Uint8Array; announced?: number; fail?: boolean; hold?: Promise<void> }>();
  const downloads: { url: string; headers?: Record<string, string> }[] = [];
  return { files, dirs, remote, downloads, free: 50 * 1024 * 1024 * 1024 };
});

vi.hoisted(() => {
  process.env.EXPO_PUBLIC_API_URL = "https://api.exemple.test";
});
vi.mock("react-native", () => ({ Platform: { OS: "ios" } }));
vi.mock("../src/lib/supabase", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: null } }) } } }));
vi.mock("../src/lib/auth-context", () => ({ useAuth: () => ({ session: null }) }));
vi.mock("../src/lib/image-file", () => ({ imageFileFromUri: vi.fn() }));
vi.mock("../src/lib/analytics", () => ({ track: vi.fn() }));
vi.mock("../src/lib/media-poster", () => ({
  makePoster: vi.fn(async (first: { uri: string }, destination: { uri: string }) => {
    if (first.uri.includes("illisible")) throw new Error("video_unreadable");
    const bytes = new Uint8Array(2048).fill(7);
    disk.files.set(destination.uri.replace("file://", ""), bytes);
    return bytes.length;
  }),
}));
vi.mock("expo-file-system", () => {
  const pathOf = (parts: unknown[]): string =>
    parts
      .map((part) => (typeof part === "string" ? part : (part as { path: string }).path))
      .join("/")
      .replace(/\/+/g, "/");
  const parentOf = (path: string) => path.slice(0, path.lastIndexOf("/"));
  const baseOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
  class Node {
    path: string;
    constructor(...parts: unknown[]) {
      this.path = pathOf(parts);
    }
    get uri() {
      return `file://${this.path}`;
    }
    get name() {
      return baseOf(this.path);
    }
  }
  class Directory extends Node {
    get exists() {
      return disk.dirs.has(this.path);
    }
    create() {
      let path = this.path;
      while (path && path !== "/") {
        disk.dirs.add(path);
        path = parentOf(path);
      }
    }
    delete() {
      for (const key of [...disk.files.keys()]) if (key.startsWith(`${this.path}/`)) disk.files.delete(key);
      for (const key of [...disk.dirs]) if (key === this.path || key.startsWith(`${this.path}/`)) disk.dirs.delete(key);
    }
    list() {
      const children: Node[] = [];
      for (const key of disk.dirs) if (parentOf(key) === this.path) children.push(new Directory(key));
      for (const key of disk.files.keys()) if (parentOf(key) === this.path) children.push(new File(key));
      return children;
    }
    rename(name: string) {
      const target = `${parentOf(this.path)}/${name}`;
      for (const [key, value] of [...disk.files]) if (key.startsWith(`${this.path}/`)) {
        disk.files.delete(key);
        disk.files.set(target + key.slice(this.path.length), value);
      }
      for (const key of [...disk.dirs]) if (key === this.path || key.startsWith(`${this.path}/`)) {
        disk.dirs.delete(key);
        disk.dirs.add(target + key.slice(this.path.length));
      }
      this.path = target;
    }
  }
  class File extends Node {
    get exists() {
      return disk.files.has(this.path);
    }
    get size() {
      return disk.files.get(this.path)?.length ?? 0;
    }
    textSync() {
      return new TextDecoder().decode(disk.files.get(this.path));
    }
    write(content: string) {
      if (!disk.dirs.has(parentOf(this.path))) throw new Error("no_parent");
      disk.files.set(this.path, new TextEncoder().encode(content));
    }
    moveSync(destination: File) {
      const value = disk.files.get(this.path)!;
      disk.files.delete(this.path);
      disk.files.set(destination.path, value);
      this.path = destination.path;
    }
    delete() {
      disk.files.delete(this.path);
    }
    rename(name: string) {
      const target = `${parentOf(this.path)}/${name}`;
      disk.files.set(target, disk.files.get(this.path)!);
      disk.files.delete(this.path);
      this.path = target;
    }
    open() {
      const bytes = disk.files.get(this.path)!;
      return { readBytes: (length: number) => bytes.slice(0, length), close: () => {} };
    }
    static async downloadFileAsync(url: string, destination: File, options: { headers?: Record<string, string>; signal?: AbortSignal; onProgress?: (p: { bytesWritten: number; totalBytes: number }) => void }) {
      disk.downloads.push({ url, headers: options.headers });
      const source = disk.remote.get(url);
      if (!source || source.fail) throw new Error(`UnableToDownload ${url}`);
      const total = source.announced ?? source.bytes.length;
      options.onProgress?.({ bytesWritten: Math.floor(source.bytes.length / 2), totalBytes: total });
      if (source.hold) await source.hold;
      if (options.signal?.aborted) throw new Error("aborted");
      disk.files.set(destination.path, source.bytes);
      options.onProgress?.({ bytesWritten: source.bytes.length, totalBytes: total });
      return destination;
    }
  }
  const Paths = {
    get cache() {
      return new Directory("/cache");
    },
    get availableDiskSpace() {
      return disk.free;
    },
  };
  return { Directory, File, Paths };
});

import { track } from "../src/lib/analytics";
import {
  ENTRY_MAX_BYTES,
  LIBRARY_MAX_BYTES,
  LIBRARY_MAX_ENTRIES,
  LIBRARY_TTL_MS,
  MIN_FREE_BYTES,
  addMoment,
  checkRemote,
  emptyIndex,
  expiresAt,
  forgetSearchPlan,
  isExpired,
  itemFileName,
  libraryKey,
  libraryKind,
  momentFor,
  normalizeMoment,
  overallProgress,
  ownerFolder,
  parseIndex,
  planKeep,
  planSweep,
  serializeIndex,
  sniffType,
  strangerFolders,
  typeMatches,
  visibleEntries,
  type LibraryEntry,
} from "../src/lib/media-library-rules";
import * as library from "../src/lib/media-library";
import * as webLibrary from "../src/lib/media-library.web";
import { MEDIA_ITEM_MAX_BYTES, MEDIA_MAX_ITEMS, type RemoteMedia } from "../src/lib/spot-media";
import { ANALYTICS_EVENTS, sanitizeProps } from "../src/lib/analytics-events";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import { setActiveLocale } from "../src/i18n";
import { eraseSheetText } from "../src/lib/history-erase";

const SRC = join(__dirname, "../src");
const source = (path: string) => readFileSync(join(SRC, path), "utf8");

const MB = 1024 * 1024;
const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 5, 12);
const USER = "11111111-2222-3333-4444-555555555555";
const OTHER = "99999999-8888-7777-6666-555555555555";
const REEL = "https://www.instagram.com/reel/AbCdEf12345/";
const POST = "https://www.instagram.com/p/XyZ98765abc/";
const TIKTOK = "https://www.tiktok.com/@exemple/video/7300000000000000001";

// Premiers octets d'un MP4 et d'un JPEG (fichiers fabriqués).
const mp4 = (size = 4096) => {
  const bytes = new Uint8Array(size);
  bytes.set([0, 0, 0, 0x18, ...new TextEncoder().encode("ftypisom")]);
  return bytes;
};
const jpeg = (size = 2048) => {
  const bytes = new Uint8Array(size);
  bytes.set([0xff, 0xd8, 0xff, 0xe0]);
  return bytes;
};

function entry(id: string, patch: Partial<LibraryEntry> = {}): LibraryEntry {
  return {
    id,
    key: "instagram:AbCdEf12345",
    url: REEL,
    platform: "instagram",
    creatorHandle: null,
    files: [{ name: "video-1.mp4", kind: "video", bytes: 10 * MB, width: 720, height: 1280, durationSeconds: 12 }],
    poster: { name: "affiche.jpg", bytes: 20_000 },
    bytes: 10 * MB + 20_000,
    importedAt: NOW - DAY,
    lastOpenedAt: NOW - DAY,
    moments: [],
    ...patch,
  };
}

function video(url = REEL, mediaUrl = "https://scontent-cdg4-1.cdninstagram.com/v/t50/fabrique.mp4?oh=signe&oe=expire"): RemoteMedia {
  return { context: { url, platform: url.includes("tiktok") ? "tiktok" : "instagram", creatorHandle: "exemple" }, items: [{ kind: "video", url: mediaUrl, width: 720, height: 1280, durationSeconds: 12 }], origin: "phone" };
}

function readIndexOnDisk(owner = USER) {
  const raw = disk.files.get(`/cache/mes-videos/${owner}/index.json`);
  return raw ? JSON.parse(new TextDecoder().decode(raw)) : null;
}

beforeEach(() => {
  disk.files.clear();
  disk.dirs.clear();
  disk.remote.clear();
  disk.downloads.length = 0;
  disk.free = 50 * 1024 * MB;
  vi.mocked(track).mockClear();
  setActiveLocale("fr");
});

// ---- Règles pures ----

describe("règles : comptes et liens", () => {
  it("refusé : un identifiant de compte qui pourrait désigner un autre chemin ; permis : un identifiant ordinaire", () => {
    for (const bad of ["../autre", "a/b", "", null, undefined, "x".repeat(65)]) expect(ownerFolder(bad as string)).toBeNull();
    expect(ownerFolder(USER)).toBe(USER);
    expect(strangerFolders([USER, OTHER, "vieux"], USER)).toEqual([OTHER, "vieux"]);
    expect(strangerFolders([USER, OTHER], null)).toEqual([USER, OTHER]);
  });

  it("le même lien, avec ou sans paramètres de suivi, a la même clé ; un lien inconnu n'en a pas", () => {
    expect(libraryKey(`${REEL}?igsh=suivi&utm_source=x`)).toMatchObject({ key: "instagram:AbCdEf12345", url: REEL });
    expect(libraryKey(TIKTOK)?.key).toBe("tiktok:7300000000000000001");
    expect(libraryKey("https://exemple.test/video")).toBeNull();
  });
});

describe("règles : l'index", () => {
  it("refusé : JSON cassé, autre version, autre compte → illisible (tout le dossier sera effacé) ; permis : l'index du compte", () => {
    expect(parseIndex("{cassé", USER)).toBeNull();
    expect(parseIndex(JSON.stringify({ v: 2, owner: USER, entries: [] }), USER)).toBeNull();
    expect(parseIndex(JSON.stringify({ v: 1, owner: OTHER, entries: [] }), USER)).toBeNull();
    expect(parseIndex(null, USER)).toEqual(emptyIndex(USER));
    const index = { v: 1, owner: USER, entries: [entry("m_a")] };
    expect(parseIndex(serializeIndex(index), USER)).toEqual(index);
  });

  it("refusé : une entrée dont l'adresse n'est pas le lien public de la publication (adresse d'un fichier), un nom de fichier qui sort du dossier, un doublon", () => {
    const cdn = entry("m_b", { url: "https://scontent.cdninstagram.com/v/fabrique.mp4" });
    const escape = entry("m_c", { key: "instagram:XyZ98765abc", url: POST, files: [{ name: "../../vol.mp4", kind: "video", bytes: 1, width: null, height: null, durationSeconds: null }] });
    const twin = entry("m_d");
    const parsed = parseIndex(JSON.stringify({ v: 1, owner: USER, entries: [entry("m_a"), cdn, escape, twin] }), USER)!;
    expect(parsed.entries.map((e) => e.id)).toEqual(["m_a"]);
  });
});

describe("règles : 30 jours à partir de l'import", () => {
  it("refusé : une publication importée il y a 30 jours n'est plus montrée ; permis : à 29 jours, et l'ouverture ne prolonge pas", () => {
    const old = entry("m_old", { importedAt: NOW - LIBRARY_TTL_MS, lastOpenedAt: NOW });
    const young = entry("m_young", { importedAt: NOW - 29 * DAY, lastOpenedAt: NOW - 2 * DAY });
    const recent = entry("m_recent", { importedAt: NOW - DAY, lastOpenedAt: NOW - DAY / 2 });
    expect(isExpired(old, NOW)).toBe(true);
    expect(expiresAt(young)).toBe(NOW + DAY);
    expect(visibleEntries([old, young, recent], NOW).map((e) => e.id)).toEqual(["m_recent", "m_young"]);
  });
});

describe("règles : garder ou non (400 Mo, 40 entrées, 100 Mo, 2 Go libres)", () => {
  const free = 10 * 1024 * MB;
  it("refusé : plus de 100 Mo, place libre inconnue ou sous 2 Go ; permis : une publication ordinaire", () => {
    expect(planKeep({ entries: [], candidateBytes: ENTRY_MAX_BYTES + 1, freeBytes: free, now: NOW })).toMatchObject({ keep: false, reason: "too_big" });
    expect(planKeep({ entries: [], candidateBytes: MB, freeBytes: null, now: NOW })).toMatchObject({ keep: false, reason: "low_space" });
    expect(planKeep({ entries: [], candidateBytes: MB, freeBytes: MIN_FREE_BYTES - 1, now: NOW })).toMatchObject({ keep: false, reason: "low_space" });
    expect(planKeep({ entries: [], candidateBytes: MB, freeBytes: free, now: NOW })).toEqual({ keep: true, evict: [] });
  });

  it("au-delà d'un plafond, la publication ouverte il y a le plus longtemps part d'abord ; jamais celle qui est à l'écran ; les expirées partent toujours", () => {
    const many = Array.from({ length: LIBRARY_MAX_ENTRIES }, (_, i) => entry(`m_${i}`, { key: `instagram:k${i}`, bytes: MB, lastOpenedAt: NOW - (i + 1) * 1000 }));
    // m_39 est la plus anciennement ouverte, mais elle est à l'écran : m_38 part.
    expect(planKeep({ entries: many, candidateBytes: MB, freeBytes: free, now: NOW, protectedIds: ["m_39"] })).toEqual({ keep: true, evict: ["m_38"] });
    const big = [entry("m_x", { bytes: LIBRARY_MAX_BYTES - 5 * MB, lastOpenedAt: NOW - 10 }), entry("m_y", { key: "tiktok:1", bytes: 4 * MB, lastOpenedAt: NOW - 5 })];
    expect(planKeep({ entries: big, candidateBytes: 2 * MB, freeBytes: free, now: NOW })).toEqual({ keep: true, evict: ["m_x"] });
    const expired = entry("m_exp", { importedAt: NOW - 31 * DAY });
    expect(planKeep({ entries: [expired], candidateBytes: MB, freeBytes: free, now: NOW })).toEqual({ keep: true, evict: ["m_exp"] });
    // Le téléphone manque de place même en retirant tout : rien n'est gardé, rien de non expiré n'est retiré pour rien.
    expect(planKeep({ entries: big, candidateBytes: MB, freeBytes: MB, now: NOW })).toMatchObject({ keep: false, evict: [], reason: "low_space" });
  });
});

describe("règles : moments et effacements", () => {
  it("un moment par recherche (la dernière gagne) ; refusé : un élément qui n'existe pas, une seconde négative", () => {
    const e = addMoment(addMoment(entry("m_a"), { searchId: "s1", itemIndex: 0, seconds: 3.9, searchedAt: NOW }), { searchId: "s1", itemIndex: 0, seconds: 4.2, searchedAt: NOW + 1 });
    expect(e.moments).toEqual([{ searchId: "s1", itemIndex: 0, seconds: 4.2, searchedAt: NOW + 1 }]);
    expect(momentFor(e, "s1")?.seconds).toBe(4.2);
    expect(momentFor(e, "inconnue")).toBeNull();
    expect(normalizeMoment({ searchId: "s2", photoIndex: 3 }, 2, NOW)).toBeNull();
    expect(normalizeMoment({ searchId: "s2", photoIndex: 1 }, 2, NOW)).toEqual({ searchId: "s2", itemIndex: 1, seconds: null, searchedAt: NOW });
    expect(normalizeMoment({ searchId: "s3", seconds: -1 }, 1, NOW)?.seconds).toBeNull();
  });

  it("supprimer une recherche retire son moment ; la publication part si elle n'en a plus aucun ; une autre publication sans ce moment ne bouge pas", () => {
    const two = entry("m_a", { moments: [{ searchId: "s1", itemIndex: 0, seconds: 1, searchedAt: NOW }, { searchId: "s2", itemIndex: 0, seconds: 2, searchedAt: NOW }] });
    const one = entry("m_b", { key: "tiktok:1", moments: [{ searchId: "s1", itemIndex: 0, seconds: 5, searchedAt: NOW }] });
    const none = entry("m_c", { key: "tiktok:2" });
    const plan = forgetSearchPlan({ v: 1, owner: USER, entries: [two, one, none] }, "s1");
    expect(plan.removedEntryIds).toEqual(["m_b"]);
    expect(plan.index.entries.map((e) => [e.id, e.moments.map((m) => m.searchId)])).toEqual([["m_a", ["s2"]], ["m_c", []]]);
    expect(forgetSearchPlan({ v: 1, owner: USER, entries: [none] }, "s9").changed).toBe(false);
  });
});

describe("règles : le ménage", () => {
  it("retire expirées, abîmées et dossiers sans entrée (partiels, séances) ; jamais un dossier en cours d'usage ni l'index", () => {
    const ok = entry("m_ok");
    const broken = entry("m_broken", { key: "tiktok:1" });
    const old = entry("m_old", { key: "tiktok:2", importedAt: NOW - 40 * DAY });
    const plan = planSweep({
      entries: [ok, broken, old],
      now: NOW,
      intact: (e) => e.id !== "m_broken",
      folders: ["index.json", "m_ok", "m_broken", "m_old", "partiel-1", "seance-1", "seance-2", "m_oublie"],
      liveFolders: new Set(["seance-2"]),
    });
    expect(plan.entries.map((e) => e.id)).toEqual(["m_ok"]);
    expect(plan.removedEntryIds.sort()).toEqual(["m_broken", "m_old"]);
    expect(plan.removedFolders.sort()).toEqual(["m_broken", "m_old", "m_oublie", "partiel-1", "seance-1"]);
    expect(plan.reasons).toEqual({ expired: 1, space: 0 });
  });
});

describe("règles : ce qui peut être téléchargé", () => {
  it("refusé : rien, plus de 20 éléments, une adresse qui n'est pas https (lue par le téléphone) ; permis : https, et http de notre serveur en développement", () => {
    expect(checkRemote({ ...video(), items: [] })).toBe("no_media");
    expect(checkRemote({ ...video(), items: Array.from({ length: MEDIA_MAX_ITEMS + 1 }, () => video().items[0]!) })).toBe("too_large");
    expect(checkRemote(video(REEL, "http://scontent.cdninstagram.com/x.mp4"))).toBe("no_media");
    expect(checkRemote(video(REEL, "file:///etc/passwd"))).toBe("no_media");
    expect(checkRemote(video())).toBeNull();
    expect(checkRemote({ ...video(REEL, "http://localhost:3000/api/video-links/media/abc"), origin: "server" })).toBeNull();
  });

  it("le type se lit aux premiers octets : une page HTML à la place d'une vidéo est refusée ; une vidéo à la place d'une photo aussi", () => {
    expect(sniffType(mp4())).toBe("mp4");
    expect(sniffType(jpeg())).toBe("jpeg");
    expect(sniffType(new TextEncoder().encode("<!doctype html><html>"))).toBeNull();
    expect(typeMatches("video", "mp4")).toBe(true);
    expect(typeMatches("photo", "mp4")).toBe(false);
    expect(typeMatches("photo", null)).toBe(false);
    expect(itemFileName(0, "video", "mp4")).toBe("video-1.mp4");
    expect(itemFileName(2, "photo", "jpeg")).toBe("photo-3.jpg");
  });

  it("l'avancement : exact quand chaque taille est connue, null sinon", () => {
    expect(overallProgress([{ done: true, written: 10, total: 10 }, { done: false, written: 5, total: 10 }])).toBe(0.75);
    expect(overallProgress([{ done: false, written: 5, total: null }])).toBeNull();
    // Relecture finale : un élément pas encore commencé compte pour 0 (4 téléchargements à la fois) — permis :
    // 8 éléments, 4 finis, 4 pas commencés → 0,5 ; un seul fini sur deux → 0,5.
    expect(overallProgress([{ done: false, written: 0, total: null }, { done: true, written: 1, total: 1 }])).toBe(0.5);
    const notStarted = { done: false, written: 0, total: null };
    const finished = { done: true, written: 10, total: 10 };
    expect(overallProgress([finished, finished, finished, finished, notStarted, notStarted, notStarted, notStarted])).toBe(0.5);
    // Refusé : rien de connu (aucun fini, aucune taille) → null, la ligne avance d'elle-même.
    expect(overallProgress([notStarted, notStarted])).toBeNull();
    expect(overallProgress([finished, { done: false, written: 3, total: null }, notStarted])).toBeNull();
  });

  it("la sorte : une vidéo seule, une photo, plusieurs éléments", () => {
    expect(libraryKind([{ kind: "video" }])).toBe("video");
    expect(libraryKind([{ kind: "photo" }])).toBe("photo");
    expect(libraryKind([{ kind: "photo" }, { kind: "video" }])).toBe("photos");
  });
});

// ---- Le module du téléphone ----

describe("importMedia : télécharger puis garder", () => {
  it("permis : une vidéo téléchargée est gardée ; l'index ne contient JAMAIS l'adresse du fichier, seulement le lien public", async () => {
    const remote = video();
    disk.remote.set(remote.items[0]!.url, { bytes: mp4() });
    const progress: (number | null)[] = [];
    const result = await library.importMedia(USER, remote, { onProgress: (f) => progress.push(f) });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.media.entryId).toMatch(/^m_/);
    expect(result.media.items[0]).toMatchObject({ kind: "video", bytes: 4096 });
    expect(result.media.items[0]!.uri).toMatch(new RegExp(`^file:///cache/mes-videos/${USER}/m_[a-z0-9]+/video-1\\.mp4$`));
    expect(progress.at(-1)).toBe(1);
    const raw = new TextDecoder().decode(disk.files.get(`/cache/mes-videos/${USER}/index.json`));
    expect(raw).not.toContain("cdninstagram");
    expect(raw).not.toContain("oh=");
    expect(JSON.parse(raw).entries[0]).toMatchObject({ url: REEL, key: "instagram:AbCdEf12345", creatorHandle: "exemple" });
    expect(track).toHaveBeenCalledWith("library_kept", { kind: "video", link_platform: "instagram" });
    expect(JSON.stringify(vi.mocked(track).mock.calls)).not.toContain("cdninstagram");
    // Aucun dossier partiel ne reste.
    expect([...disk.dirs].some((d) => d.includes("partiel-"))).toBe(false);
  });

  it("le même lien déjà gardé : rien n'est retéléchargé, il s'ouvre depuis le téléphone (findKept), date d'ouverture mise à jour", async () => {
    const remote = video();
    disk.remote.set(remote.items[0]!.url, { bytes: mp4() });
    await library.importMedia(USER, remote);
    const before = readIndexOnDisk().entries[0].lastOpenedAt;
    await new Promise((resolve) => setTimeout(resolve, 5));
    const kept = await library.findKept(USER, `${REEL}?igsh=suivi`);
    expect(kept?.origin).toBe("kept");
    expect(readIndexOnDisk().entries[0].lastOpenedAt).toBeGreaterThan(before);
    const again = await library.importMedia(USER, remote);
    expect(again.ok && again.media.origin).toBe("kept");
    expect(disk.downloads).toHaveLength(1);
  });

  it("jamais deux téléchargements du même lien à la fois : le second rejoint le premier", async () => {
    const remote = video();
    let release!: () => void;
    disk.remote.set(remote.items[0]!.url, { bytes: mp4(), hold: new Promise<void>((resolve) => (release = resolve)) });
    const first = library.importMedia(USER, remote);
    const second = library.importMedia(USER, remote);
    await new Promise((resolve) => setTimeout(resolve, 5));
    release();
    const [a, b] = await Promise.all([first, second]);
    expect(disk.downloads).toHaveLength(1);
    expect(a.ok && b.ok && a.media.entryId === b.media.entryId).toBe(true);
  });

  it("des photos : tous les éléments, dans l'ordre ; les en-têtes de notre serveur sont transmis à leur seul élément", async () => {
    const remote: RemoteMedia = {
      context: { url: POST, platform: "instagram", creatorHandle: null },
      origin: "server",
      items: [1, 2, 3].map((n) => ({ kind: "photo" as const, url: `https://api.exemple.test/api/video-links/media/m${n}`, width: 1080, height: 1350, headers: { Authorization: "Bearer factice" } })),
    };
    for (const item of remote.items) disk.remote.set(item.url, { bytes: jpeg() });
    const result = await library.importMedia(USER, remote);
    expect(result.ok && result.media.items.map((i) => i.uri.split("/").pop())).toEqual(["photo-1.jpg", "photo-2.jpg", "photo-3.jpg"]);
    expect(disk.downloads.every((d) => d.headers?.Authorization === "Bearer factice")).toBe(true);
    expect(track).toHaveBeenCalledWith("library_kept", { kind: "photos", link_platform: "instagram" });
  });

  it("refusé : élément trop lourd (taille annoncée) → too_large ; pas le type attendu ou incomplet → unreadable ; coupure → unreachable ; le dossier partiel est effacé", async () => {
    const big = video(REEL, "https://scontent.cdninstagram.com/gros.mp4");
    disk.remote.set(big.items[0]!.url, { bytes: mp4(), announced: MEDIA_ITEM_MAX_BYTES + 1 });
    expect(await library.importMedia(USER, big)).toEqual({ ok: false, reason: "too_large" });
    const html = video(REEL, "https://scontent.cdninstagram.com/page.mp4");
    disk.remote.set(html.items[0]!.url, { bytes: new TextEncoder().encode("<!doctype html><html></html>") });
    expect(await library.importMedia(USER, html)).toEqual({ ok: false, reason: "unreadable" });
    const cut = video(REEL, "https://scontent.cdninstagram.com/coupe.mp4");
    disk.remote.set(cut.items[0]!.url, { bytes: mp4(1000), announced: 4000 });
    expect(await library.importMedia(USER, cut)).toEqual({ ok: false, reason: "unreadable" });
    const offline = video(REEL, "https://scontent.cdninstagram.com/hors-ligne.mp4");
    disk.remote.set(offline.items[0]!.url, { bytes: mp4(), fail: true });
    expect(await library.importMedia(USER, offline)).toEqual({ ok: false, reason: "unreachable" });
    expect([...disk.dirs].filter((d) => d.includes("partiel-") || d.includes("/m_"))).toEqual([]);
    expect(readIndexOnDisk()).toBeNull();
  });

  it("annulé (signal) → cancelled, rien ne reste", async () => {
    const remote = video();
    let release!: () => void;
    disk.remote.set(remote.items[0]!.url, { bytes: mp4(), hold: new Promise<void>((resolve) => (release = resolve)) });
    const controller = new AbortController();
    const pending = library.importMedia(USER, remote, { signal: controller.signal });
    await new Promise((resolve) => setTimeout(resolve, 5));
    controller.abort();
    expect(await pending).toEqual({ ok: false, reason: "cancelled" });
    release();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect([...disk.dirs].some((d) => d.includes("partiel-") || d.includes("/m_"))).toBe(false);
  });

  it("pas gardée (téléphone presque plein, ou affiche impossible) : le média sert quand même pour la séance, entryId null", async () => {
    disk.free = MB;
    const remote = video();
    disk.remote.set(remote.items[0]!.url, { bytes: mp4() });
    const result = await library.importMedia(USER, remote);
    expect(result.ok && result.media.entryId).toBeNull();
    expect(result.ok && result.media.items[0]!.uri).toMatch(/\/seance-[a-z0-9]+\/video-1\.mp4$/);
    expect(track).toHaveBeenCalledWith("library_not_kept", { reason: "low_space" });
    expect(await library.listKept(USER)).toEqual([]);
  });
});

describe("retrouver, noter, retirer", () => {
  async function keep(url = REEL, mediaUrl?: string) {
    const remote = video(url, mediaUrl ?? `https://scontent.cdninstagram.com/${encodeURIComponent(url)}.mp4`);
    disk.remote.set(remote.items[0]!.url, { bytes: mp4() });
    const result = await library.importMedia(USER, remote);
    if (!result.ok || !result.media.entryId) throw new Error("not kept");
    return result.media.entryId;
  }

  it("un moment noté se retrouve par la recherche (« Une autre pièce ») ; supprimer la recherche retire la publication qui n'en a plus d'autre", async () => {
    const id = await keep();
    await library.recordMoment(USER, id, { searchId: "s1", seconds: 3.9 });
    expect(await library.mediaForSearch(USER, "s1")).toMatchObject({ seconds: 3.9, itemIndex: 0, media: { entryId: id, origin: "kept" } });
    expect((await library.listKept(USER))[0]).toMatchObject({ id, pieces: 1, kind: "video", platform: "instagram" });
    await library.forgetSearch(USER, "s1");
    expect(await library.mediaForSearch(USER, "s1")).toBeNull();
    expect(await library.listKept(USER)).toEqual([]);
    expect(track).toHaveBeenCalledWith("library_removed", { how: "history" });
  });

  it("une publication dont un fichier a disparu (iOS a vidé le cache) est retirée, jamais montrée cassée", async () => {
    const id = await keep();
    disk.files.delete(`/cache/mes-videos/${USER}/${id}/video-1.mp4`);
    expect(await library.findKept(USER, REEL)).toBeNull();
    expect(readIndexOnDisk().entries).toEqual([]);
  });

  it("retirer une, puis toutes ; l'effacement de l'historique emporte tout", async () => {
    const a = await keep(REEL);
    await keep(TIKTOK);
    await library.remove(USER, a);
    expect((await library.listKept(USER)).map((k) => k.url)).toEqual([TIKTOK]);
    await library.removeAll(USER, "history");
    expect(await library.listKept(USER)).toEqual([]);
    expect(track).toHaveBeenCalledWith("library_removed", { how: "one" });
    expect(track).toHaveBeenCalledWith("library_removed", { how: "history" });
  });

  it("un autre compte ne voit jamais les médias d'un autre : son dossier est effacé au changement de compte, et tout à la déconnexion", async () => {
    await keep();
    expect(await library.listKept(OTHER)).toEqual([]);
    await library.keepOnlyOwner(OTHER);
    expect([...disk.dirs].some((d) => d.includes(USER))).toBe(false);
    disk.dirs.add(`/cache/mes-videos/${OTHER}`);
    await library.keepOnlyOwner(null);
    expect([...disk.dirs].filter((d) => d.startsWith("/cache/mes-videos/"))).toEqual([]);
  });

  it("le ménage efface un dossier partiel laissé par un téléchargement interrompu (une fois par visite)", async () => {
    await keep();
    disk.dirs.add(`/cache/mes-videos/${USER}/partiel-ancien`);
    disk.files.set(`/cache/mes-videos/${USER}/partiel-ancien/element-1`, mp4(16));
    await library.sweep(USER);
    expect([...disk.dirs].some((d) => d.includes("partiel-ancien"))).toBe(false);
    expect(await library.listKept(USER)).toHaveLength(1);
  });
});

describe("corrections après relecture", () => {
  const seances = (owner = USER) => [...disk.dirs].filter((d) => d.startsWith(`/cache/mes-videos/${owner}/seance-`));
  const seanceFiles = (owner = USER) => [...disk.files.keys()].filter((f) => f.startsWith(`/cache/mes-videos/${owner}/seance-`));

  it("séances : une seule à la fois (la précédente part) ; refusé : « Effacer l'historique » ou « tout retirer » qui laisse une séance sur le téléphone", async () => {
    disk.free = MB;
    const a = video(REEL, "https://scontent.cdninstagram.com/seance-a.mp4");
    const b = video(TIKTOK, "https://scontent.cdninstagram.com/seance-b.mp4");
    disk.remote.set(a.items[0]!.url, { bytes: mp4() });
    disk.remote.set(b.items[0]!.url, { bytes: mp4() });
    const first = await library.importMedia(USER, a);
    expect(first.ok && first.media.entryId).toBeNull();
    expect(seances()).toHaveLength(1);
    const second = await library.importMedia(USER, b);
    expect(second.ok && second.media.entryId).toBeNull();
    // Permis : la séance servie reste tant que rien ne l'efface.
    expect(seances()).toHaveLength(1);
    expect(second.ok && disk.files.has(second.media.items[0]!.uri.replace("file://", ""))).toBe(true);
    await library.removeAll(USER, "history");
    expect(seances()).toEqual([]);
    expect(seanceFiles()).toEqual([]);
    const third = await library.importMedia(USER, a);
    expect(third.ok && third.media.entryId).toBeNull();
    await library.removeAll(USER, "all");
    expect(seanceFiles()).toEqual([]);
  });

  it("le ménage efface les séances d'avant ; permis : il garde la seule séance servie", async () => {
    disk.free = MB;
    const remote = video(REEL, "https://scontent.cdninstagram.com/seance-menage.mp4");
    disk.remote.set(remote.items[0]!.url, { bytes: mp4() });
    const result = await library.importMedia(OTHER, remote);
    const served = result.ok ? result.media.items[0]!.uri.replace("file://", "") : "";
    disk.dirs.add(`/cache/mes-videos/${OTHER}/seance-ancienne`);
    disk.files.set(`/cache/mes-videos/${OTHER}/seance-ancienne/video-1.mp4`, mp4(16));
    await library.sweep(OTHER);
    expect(seances(OTHER).some((d) => d.endsWith("seance-ancienne"))).toBe(false);
    expect(disk.files.has(served)).toBe(true);
  });

  it("index.json disparu entre les deux temps du remplacement : index.tmp est repris, rien n'est perdu ; refusé : un index.tmp illisible est effacé", async () => {
    const remote = video();
    disk.remote.set(remote.items[0]!.url, { bytes: mp4() });
    const kept = await library.importMedia(USER, remote);
    const id = kept.ok ? kept.media.entryId : null;
    const folder = `/cache/mes-videos/${USER}`;
    disk.files.set(`${folder}/index.tmp`, disk.files.get(`${folder}/index.json`)!);
    disk.files.delete(`${folder}/index.json`);
    expect((await library.listKept(USER)).map((k) => k.id)).toEqual([id]);
    expect(disk.files.has(`${folder}/index.json`)).toBe(true);
    expect(disk.files.has(`${folder}/index.tmp`)).toBe(false);
    expect(disk.dirs.has(`${folder}/${id}`)).toBe(true);
    disk.files.delete(`${folder}/index.json`);
    disk.files.set(`${folder}/index.tmp`, new TextEncoder().encode("{cassé"));
    expect(await library.listKept(USER)).toEqual([]);
    expect(disk.files.has(`${folder}/index.tmp`)).toBe(false);
  });

  it("permis : après un abandon, le même lien rouvert se retélécharge et s'ouvre (il ne rejoint pas le téléchargement abandonné)", async () => {
    const remote = video(REEL, "https://scontent.cdninstagram.com/rejoindre.mp4");
    disk.remote.set(remote.items[0]!.url, { bytes: mp4() });
    const { makePoster } = await import("../src/lib/media-poster");
    let releasePoster!: () => void;
    const posterHeld = new Promise<void>((resolve) => (releasePoster = resolve));
    vi.mocked(makePoster).mockImplementationOnce(async (_first, destination) => {
      await posterHeld;
      disk.files.set(destination.uri.replace("file://", ""), new Uint8Array(2048).fill(7));
      return 2048;
    });
    const controller = new AbortController();
    const abandoned = library.importMedia(USER, remote, { signal: controller.signal });
    await new Promise((resolve) => setTimeout(resolve, 5));
    controller.abort();
    expect(await abandoned).toEqual({ ok: false, reason: "cancelled" });
    const again = library.importMedia(USER, remote);
    await new Promise((resolve) => setTimeout(resolve, 5));
    releasePoster();
    const result = await again;
    expect(result.ok && typeof result.media.entryId).toBe("string");
    expect(disk.downloads).toHaveLength(2);
  });

  it("refusé : un signal annulé pendant la recherche dans « Mes vidéos » ne lance aucun téléchargement", async () => {
    const remote = video(REEL, "https://scontent.cdninstagram.com/annule-tot.mp4");
    disk.remote.set(remote.items[0]!.url, { bytes: mp4() });
    const controller = new AbortController();
    const pending = library.importMedia(USER, remote, { signal: controller.signal });
    controller.abort();
    expect(await pending).toEqual({ ok: false, reason: "cancelled" });
    expect(disk.downloads).toHaveLength(0);
  });
});

describe("le site ne garde rien, ne télécharge rien", () => {
  it("chaque fonction répond « rien »", async () => {
    expect(await webLibrary.importMedia(USER, video())).toEqual({ ok: false, reason: "no_media" });
    expect(await webLibrary.findKept(USER, REEL)).toBeNull();
    expect(await webLibrary.listKept(USER)).toEqual([]);
    expect(await webLibrary.mediaForSearch(USER, "s1")).toBeNull();
    expect(source("lib/media-library.web.ts")).not.toMatch(/expo-file-system|fetch\(/);
  });
});

// ---- Écrans, textes, statistiques (lus comme du texte) ----

describe("branchements de ce lot", () => {
  it("« Mes vidéos » est sur l'accueil, juste au-dessus de « Récemment spottées » ; la ligne de Réglages après l'effacement de l'historique", () => {
    const home = source("app/(app)/(tabs)/index.tsx");
    expect(home.indexOf("<MyVideosRow />")).toBeGreaterThan(-1);
    expect(home.indexOf("<MyVideosRow />")).toBeLessThan(home.indexOf("<HistoryHeader history={history} />"));
    const row = source("components/my-videos-row.tsx");
    expect(row).toContain("if (items.length === 0) return null;");
    expect(row).toContain('router.push({ pathname: "/spot/lecteur", params: { url: item.url } });');
    expect(row).toContain("onLongPress={onRemove}");
    expect(row).toContain("setTimeout(() => void sweep(userId), SWEEP_DELAY_MS)");
    const settings = source("app/(app)/settings.tsx");
    expect(settings.indexOf("<MediaLibrarySetting />")).toBeGreaterThan(settings.indexOf("<HistoryEraseSetting />"));
    expect(source("components/media-library-setting.tsx")).toContain("if (items.length === 0 || !userId) return null;");
  });

  it("la déconnexion retire tout AVANT de fermer la session ; le changement de compte garde seulement le compte connecté", () => {
    const auth = source("lib/auth-context.tsx");
    const signOut = auth.slice(auth.indexOf("const signOut = useCallback"));
    expect(signOut.indexOf("await keepOnlyOwner(null)")).toBeGreaterThan(-1);
    expect(signOut.indexOf("await keepOnlyOwner(null)")).toBeLessThan(signOut.indexOf("await supabase.auth.signOut("));
    expect(auth).toContain("void keepOnlyOwner(current).catch(() => {});");
  });

  it("les effacements de l'historique retirent les médias, seulement après la réponse « fait » du serveur", () => {
    const sheet = source("components/history-erase-sheet.tsx");
    expect(sheet).toContain('if (result === "done" && userId) await (current.scope === "one" ? forgetSearch(userId, current.searchId) : removeAll(userId, "history")).catch(() => {});');
    expect(sheet).toContain('if (result === "done" && userId) await forgetSearch(userId, searchId).catch(() => {});');
    expect(source("components/history-erase-setting.tsx")).toContain('if (result === "done" && userId) await removeAll(userId, "history").catch(() => {});');
  });

  it("le lien des résultats : un seul chemin de code ; lecteur.tsx et result.tsx ne lisent pas la bibliothèque eux-mêmes", () => {
    // Build 7 (lot « branchement ») : result.tsx pose la ligne par another-piece-link (ses textes, son toucher) ;
    // lecteur.tsx passe par components/spot-viewer-gate.tsx. Aucun des deux n'importe media-library directement.
    for (const file of ["app/(app)/spot/result.tsx", "app/(app)/spot/lecteur.tsx"]) {
      expect(source(file)).not.toMatch(/media-library|MyVideosRow/);
    }
    // Retours du build 7 : le bouton seul (résultat rouvert sans vignette) vient du même fichier, avec ses textes et son toucher.
    expect(source("app/(app)/spot/result.tsx")).toContain('import { AnotherPieceButton, openAnotherPiece, useAnotherPieceLookup } from "@/components/another-piece-link";');
    const link = source("components/another-piece-link.tsx");
    expect(link).toContain("if (!target) return null;");
    expect(link).toContain("...lienSouligne");
    expect(link).toContain('router.push({ pathname: "/spot/lecteur", params: { url: target.url, search: target.searchId } });');
  });

  it("aucune adresse de média n'est écrite dans un journal ni remontée : pas de console, pas d'erreur transmise", () => {
    const code = source("lib/media-library.ts");
    expect(code).not.toMatch(/console\.|reportUnexpectedError|captureException/);
    expect(code).toContain("// Jamais l'erreur elle-même plus loin : elle peut contenir l'adresse.");
  });
});

describe("textes FR et EN", () => {
  it("mêmes clés, aucun texte vide, aucun mot interdit ; la feuille dit jusqu'à quand", () => {
    expect(Object.keys(en.retrouverPieces.library).sort()).toEqual(Object.keys(fr.retrouverPieces.library).sort());
    expect(fr.retrouverPieces.library.title).toBe("Mes vidéos");
    expect(en.retrouverPieces.library.title).toBe("My videos");
    expect(fr.retrouverPieces.library.removeTitle("video")).toBe("Retirer cette vidéo ?");
    expect(fr.retrouverPieces.library.removeBody("video", "4 janvier")).toBe("Gardée sur ce téléphone jusqu'au 4 janvier. Vos recherches restent dans votre historique.");
    expect(fr.retrouverPieces.library.removeAction).toBe("Retirer de Mes vidéos");
    expect(fr.retrouverPieces.library.another("video")).toBe("Une autre pièce de cette vidéo ›");
    expect(fr.retrouverPieces.library.another("photo")).toBe("Une autre pièce de cette photo ›");
    expect(fr.retrouverPieces.library.another("photos")).toBe("Une autre pièce de ces photos ›");
    expect(fr.retrouverPieces.library.pieces(2)).toBe("2 pièces");
    expect(fr.retrouverPieces.library.settingsHint(3, 140)).toContain("jusqu'à 30 jours");
    for (const catalog of [fr.retrouverPieces.library, en.retrouverPieces.library]) {
      for (const value of Object.values(catalog)) {
        const text = typeof value === "function" ? (value as (...a: unknown[]) => string)("video", "Instagram", null, 2) : value;
        expect(String(text).trim().length).toBeGreaterThan(0);
        expect(String(text)).not.toMatch(/authentique|promotion|prix de référence/i);
      }
    }
  });

  it("refusé : la phrase « vidéos gardées » quand rien n'est gardé ; permis : ajoutée quand il y en a", () => {
    expect(eraseSheetText("all", false).body).not.toContain(fr.retrouverPieces.library.eraseAllKept);
    expect(eraseSheetText("all", false, true).body).toContain(fr.retrouverPieces.library.eraseAllKept);
    expect(eraseSheetText("one", false, true).body).toContain(fr.retrouverPieces.library.eraseOneKept);
    // Mot pour mot, aligné sur la politique (« la seule recherche qui restait liée »), FR et EN ; plus « la dernière
    // recherche faite » (refusé : faux quand une recherche plus ancienne reste liée).
    expect(fr.retrouverPieces.library.eraseOneKept).toBe("Si c'était la seule recherche encore liée à une vidéo gardée sur ce téléphone, la vidéo est aussi retirée.");
    expect(en.retrouverPieces.library.eraseOneKept).toBe("If it was the only search still linked to a video kept on this phone, the video is removed too.");
    expect(fr.retrouverPieces.library.eraseOneKept).not.toContain("la dernière recherche faite");
    expect(eraseSheetText("all", true, true).body).toContain(fr.retrouverPieces.eraseAllWhileSearching);
  });
});

describe("statistiques : ajouts seulement, jamais de contenu", () => {
  it("permis : les valeurs de la liste ; refusé : lien, pseudo, adresse, identifiant de recherche, platform", () => {
    expect(sanitizeProps("library_kept", { kind: "video", link_platform: "tiktok", url: REEL, handle: "exemple", platform: "ios" })).toEqual({ kind: "video", link_platform: "tiktok" });
    expect(sanitizeProps("library_removed", { how: "history", searchId: "s1" })).toEqual({ how: "history" });
    expect(sanitizeProps("library_not_kept", { reason: "autre" })).toEqual({});
    expect(sanitizeProps("library_reopened", { from: "list", kind: "photos" })).toEqual({ from: "list", kind: "photos" });
    expect(Object.keys(ANALYTICS_EVENTS).slice(-1)).toEqual(["piece_gallery_swiped"]);
    const doc = readFileSync(join(__dirname, "../STATISTIQUES.md"), "utf8");
    for (const name of ["library_kept", "library_not_kept", "library_reopened", "library_removed"]) expect(doc).toContain(`\`${name}\``);
  });
});
