import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Build 9 (lot « traces ») : « Mes vidéos et photos » et « Une autre pièce de cette vidéo » sans AUCUN fichier de TikTok ni
// d'Instagram. Les règles pures (media-library-rules.ts), puis le magasin des traces du téléphone (media-library.ts,
// toujours par les traces depuis le lot « branchement ») sur un faux système de fichiers en mémoire, puis les écrans lus
// comme du texte.
// Aucun contenu réel : liens, comptes, images et recherches fabriqués. Un cas refusé et un cas permis par règle.

const disk = vi.hoisted(() => ({
  files: new Map<string, Uint8Array>(),
  dirs: new Set<string>(),
  free: 50 * 1024 * 1024 * 1024,
  copies: [] as { from: string; to: string }[],
}));

vi.hoisted(() => {
  process.env.EXPO_PUBLIC_API_URL = "https://api.exemple.test";
});
vi.mock("react-native", () => ({ Platform: { OS: "ios" } }));
vi.mock("../src/lib/supabase", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: null } }) } } }));
vi.mock("../src/lib/auth-context", () => ({ useAuth: () => ({ session: null }) }));
vi.mock("../src/lib/image-file", () => ({ imageFileFromUri: vi.fn() }));
vi.mock("../src/lib/analytics", () => ({ track: vi.fn() }));
vi.mock("expo-file-system", () => {
  const pathOf = (parts: unknown[]): string =>
    parts
      .map((part) => (typeof part === "string" ? part.replace(/^file:\/\//, "") : (part as { path: string }).path))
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
    copySync(destination: File) {
      if (!disk.dirs.has(parentOf(destination.path))) throw new Error("no_parent");
      disk.copies.push({ from: this.path, to: destination.path });
      disk.files.set(destination.path, disk.files.get(this.path)!.slice());
    }
    delete() {
      disk.files.delete(this.path);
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

import {
  INDEX_FILE,
  LIBRARY_TTL_MS,
  MOMENT_IMAGES_MAX_BYTES,
  MOMENT_IMAGE_MAX_BYTES,
  MOMENT_MIN_FREE_BYTES,
  TRACE_MAX_ENTRIES,
  TRACE_MAX_MOMENTS,
  TRACE_TTL_MS,
  addTraceMoment,
  emptyTraceIndex,
  findTrace,
  forgetTraceSearch,
  httpsUrl,
  libraryKey,
  mergeTraces,
  momentExtension,
  parseTraceIndex,
  planTraceSweep,
  pruneTraces,
  playerLinkParam,
  removeTraceEntry,
  samePlayerBelow,
  serializeIndex,
  serializeTraceIndex,
  traceExpiresAt,
  traceInputFromShown,
  traceKind,
  tracePoster,
  traceSeconds,
  traceView,
  tracesFromLegacy,
  type LibraryEntry,
  type TraceEntry,
  type TraceIndex,
  type TraceMoment,
} from "../src/lib/media-library-rules";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import { eraseAlertText } from "../src/lib/history-erase";

type Library = typeof import("../src/lib/media-library");

const SRC = join(__dirname, "../src");
const source = (path: string) => readFileSync(join(SRC, path), "utf8");

const MB = 1024 * 1024;
const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 8, 20);
const USER = "11111111-2222-3333-4444-555555555555";
const OTHER = "99999999-8888-7777-6666-555555555555";
const REEL = "https://www.instagram.com/reel/AbCdEf12345/";
const POST = "https://www.instagram.com/p/XyZ98765abc/";
const TIKTOK = "https://www.tiktok.com/@exemple/video/7300000000000000001";
const TIKTOK_PHOTOS = "https://www.tiktok.com/@exemple/photo/7300000000000000002";
const SHOP = "https://boutique.exemple/images/piece.jpg";
const SHOP_HD = "https://boutique.exemple/images/piece-hd.jpg";

const linkOf = (url: string) => libraryKey(url)!;
const moment = (searchId: string, extra: Partial<TraceMoment> = {}): TraceMoment => ({ searchId, itemIndex: 0, seconds: 3.2, searchedAt: NOW, image: null, pieceImage: null, ...extra });
const image = (name: string, bytes = 1000) => ({ name, bytes, width: 1170, height: 2080 });
const entry = (url: string, moments: TraceMoment[], extra: Partial<TraceEntry> = {}): TraceEntry => {
  const link = linkOf(url);
  return { key: link.key, url: link.url, platform: link.platform, creatorHandle: link.creatorHandle, kind: "video", addedAt: NOW, lastOpenedAt: NOW, moments, ...extra };
};
const indexOf = (...entries: TraceEntry[]): TraceIndex => ({ ...emptyTraceIndex(USER), entries });

// ---- Les règles pures ----

describe("l'instant, les adresses, la sorte de publication", () => {
  it("instant au dixième de seconde ; refusé : négatif, infini, au-delà de 24 h, texte", () => {
    expect(traceSeconds(3.26)).toBe(3.3);
    expect(traceSeconds(0)).toBe(0);
    expect(traceSeconds(12.04)).toBe(12);
    for (const bad of [-0.1, Number.NaN, Number.POSITIVE_INFINITY, 86_401, "3", null, undefined]) expect(traceSeconds(bad)).toBeNull();
  });

  it("photo de boutique : https seulement ; refusé : http, fichier du téléphone, adresse illisible", () => {
    expect(httpsUrl(SHOP)).toBe(SHOP);
    for (const bad of ["http://boutique.exemple/a.jpg", "file:///cache/lecteur-instantane/a.jpg", "pas une adresse", "", 42]) expect(httpsUrl(bad)).toBeNull();
  });

  it("l'extension de la copie suit l'image prise ; refusé : une extension de vidéo (rangée en jpg)", () => {
    expect(momentExtension("instantane.JPEG")).toBe("jpg");
    expect(momentExtension("instantane.png")).toBe("png");
    expect(momentExtension("sans-extension")).toBe("jpg");
    expect(momentExtension("video.mp4")).toBe("jpg");
  });

  it("la sorte : celle du lecteur d'abord ; sinon les photos se reconnaissent ; sinon une vidéo", () => {
    expect(traceKind(TIKTOK, 0, "photo")).toBe("photo");
    expect(traceKind(TIKTOK, 2)).toBe("photos");
    expect(traceKind(TIKTOK_PHOTOS, 0)).toBe("photos");
    expect(traceKind(POST, 0)).toBe("photos");
    expect(traceKind(REEL, 0)).toBe("video");
    expect(traceKind(TIKTOK, 0, null)).toBe("video");
  });
});

describe("l'index des traces", () => {
  it("permis : relu tel qu'écrit ; refusé : illisible, autre compte, autre version", () => {
    const index = indexOf(entry(REEL, [moment("s1", { image: image("moment-a.jpg"), pieceImage: { url: SHOP, hdUrl: SHOP_HD } })]));
    expect(parseTraceIndex(serializeTraceIndex(index), USER)).toEqual(index);
    expect(parseTraceIndex(null, USER)).toEqual(emptyTraceIndex(USER));
    expect(parseTraceIndex("{cassé", USER)).toBeNull();
    expect(parseTraceIndex(serializeTraceIndex(index), OTHER)).toBeNull();
    expect(parseTraceIndex(JSON.stringify({ ...index, v: 2 }), USER)).toBeNull();
  });

  it("refusé : une clé modifiée à la main, un moment sans recherche, une image hors du dossier, une adresse de boutique en http ; une image nommée deux fois n'est gardée qu'une fois", () => {
    const tampered = { ...entry(REEL, [moment("s1")]), key: "instagram:autre" };
    const moments = [
      moment("", {}),
      moment("s2", { image: { name: "../../ailleurs.jpg", bytes: 10, width: null, height: null } }),
      moment("s3", { pieceImage: { url: "http://boutique.exemple/a.jpg", hdUrl: null } }),
      moment("s4", { image: image("moment-double.jpg") }),
      moment("s5", { image: image("moment-double.jpg") }),
    ];
    const parsed = parseTraceIndex(JSON.stringify({ v: 1, owner: USER, entries: [tampered, entry(TIKTOK, moments)] }), USER)!;
    expect(parsed.entries.map((e) => e.key)).toEqual([linkOf(TIKTOK).key]);
    const kept = parsed.entries[0]!.moments;
    expect(kept.map((m) => m.searchId)).toEqual(["s2", "s3", "s4", "s5"]);
    expect(kept[0]!.image).toBeNull();
    expect(kept[1]!.pieceImage).toBeNull();
    expect(kept[2]!.image?.name).toBe("moment-double.jpg");
    expect(kept[3]!.image).toBeNull();
  });
});

describe("noter, retrouver, effacer une trace", () => {
  it("une nouvelle recherche : une entrée ; le même lien : un moment de plus ; la même recherche : remplacée, son ancienne image part", () => {
    const link = linkOf(TIKTOK);
    let plan = addTraceMoment(emptyTraceIndex(USER), { link, kind: "video", creatorHandle: null, moment: moment("s1", { image: image("moment-1.jpg") }) }, NOW);
    expect(plan.index.entries).toHaveLength(1);
    expect(plan.index.entries[0]!.creatorHandle).toBe("exemple");
    plan = addTraceMoment(plan.index, { link, kind: "video", creatorHandle: null, moment: moment("s2", { searchedAt: NOW + 1 }) }, NOW + 1);
    expect(plan.index.entries).toHaveLength(1);
    expect(plan.index.entries[0]!.moments.map((m) => m.searchId)).toEqual(["s1", "s2"]);
    plan = addTraceMoment(plan.index, { link, kind: "video", creatorHandle: null, moment: moment("s1", { image: image("moment-1b.jpg"), searchedAt: NOW + 2 }) }, NOW + 2);
    expect(plan.dropped).toEqual(["moment-1.jpg"]);
    expect(plan.index.entries[0]!.moments.map((m) => m.searchId)).toEqual(["s2", "s1"]);
    // Un élément au-delà du premier : « ces photos ».
    plan = addTraceMoment(plan.index, { link, kind: "video", creatorHandle: null, moment: moment("s3", { itemIndex: 2 }) }, NOW + 3);
    expect(plan.index.entries[0]!.kind).toBe("photos");
  });

  it("retrouver : la trace d'une recherche ; refusé : expirée (30 jours), inconnue", () => {
    const index = indexOf(entry(REEL, [moment("s1"), moment("vieux", { searchedAt: NOW - TRACE_TTL_MS })]));
    expect(findTrace(index, "s1", NOW)?.moment.seconds).toBe(3.2);
    expect(findTrace(index, "vieux", NOW)).toBeNull();
    expect(findTrace(index, "inconnue", NOW)).toBeNull();
    expect(TRACE_TTL_MS).toBe(LIBRARY_TTL_MS);
  });

  it("effacer une recherche : son moment et son image partent ; la publication aussi si c'était le dernier ; refusé : rien ne change pour une recherche inconnue", () => {
    const index = indexOf(entry(REEL, [moment("s1", { image: image("moment-1.jpg") }), moment("s2")]), entry(TIKTOK, [moment("s3", { image: image("moment-3.jpg") })]));
    const one = forgetTraceSearch(index, "s1");
    expect(one.dropped).toEqual(["moment-1.jpg"]);
    expect(one.index.entries.map((e) => e.moments.length)).toEqual([1, 1]);
    const last = forgetTraceSearch(index, "s3");
    expect(last.index.entries.map((e) => e.key)).toEqual([linkOf(REEL).key]);
    expect(last.dropped).toEqual(["moment-3.jpg"]);
    expect(forgetTraceSearch(index, "inconnue").changed).toBe(false);
  });

  it("« Retirer de Mes vidéos et photos » : la publication et ses images partent ; refusé : une clé inconnue ne change rien", () => {
    const index = indexOf(entry(REEL, [moment("s1", { image: image("moment-1.jpg") }), moment("s2", { image: image("moment-2.jpg") })]));
    const plan = removeTraceEntry(index, linkOf(REEL).key);
    expect(plan.index.entries).toEqual([]);
    expect(plan.dropped.sort()).toEqual(["moment-1.jpg", "moment-2.jpg"]);
    expect(removeTraceEntry(index, "tiktok:1").changed).toBe(false);
  });
});

describe("le ménage des traces : 30 jours et plafonds", () => {
  it("un moment de plus de 30 jours part avec son image ; la publication aussi quand plus rien ne la garde", () => {
    const old = NOW - TRACE_TTL_MS - 1;
    const index = indexOf(entry(REEL, [moment("vieux", { searchedAt: old, image: image("moment-v.jpg") }), moment("s2")], { addedAt: old }), entry(TIKTOK, [moment("vieux2", { searchedAt: old })], { addedAt: old }));
    const plan = pruneTraces(index, NOW);
    expect(plan.dropped).toEqual(["moment-v.jpg"]);
    expect(plan.index.entries.map((e) => [e.key, e.moments.map((m) => m.searchId)])).toEqual([[linkOf(REEL).key, ["s2"]]]);
    // Une entrée des builds 7-8 sans recherche vit 30 jours après son arrivée, comme au build 7.
    expect(pruneTraces(indexOf(entry(TIKTOK, [], { addedAt: NOW - 29 * DAY })), NOW).index.entries).toHaveLength(1);
    expect(pruneTraces(indexOf(entry(TIKTOK, [], { addedAt: NOW - 30 * DAY })), NOW).index.entries).toHaveLength(0);
  });

  it("au-delà de 40 publications, les ouvertes il y a le plus longtemps partent ; jamais celle qu'on vient de noter", () => {
    const many = Array.from({ length: TRACE_MAX_ENTRIES + 1 }, (_, i) => entry(`https://www.tiktok.com/@exemple/video/73000000000000001${String(i).padStart(2, "0")}`, [moment(`s${i}`, { image: image(`moment-${i}.jpg`) })], { lastOpenedAt: NOW - (i === 0 ? 10_000 : i) }));
    const plan = pruneTraces(indexOf(...many), NOW);
    expect(plan.index.entries).toHaveLength(TRACE_MAX_ENTRIES);
    expect(plan.dropped).toEqual(["moment-0.jpg"]);
    const protectedPlan = pruneTraces(indexOf(...many), NOW, "s0");
    expect(protectedPlan.index.entries.some((e) => e.moments[0]!.searchId === "s0")).toBe(true);
  });

  it("au-delà de 50 moments par publication, les plus anciens partent ; au-delà de 200 Mo d'images, les images les plus anciennes (les traces restent)", () => {
    const moments = Array.from({ length: TRACE_MAX_MOMENTS + 1 }, (_, i) => moment(`s${i}`, { searchedAt: NOW - 1000 + i, image: image(`moment-${i}.jpg`) }));
    const plan = pruneTraces(indexOf(entry(REEL, moments)), NOW);
    expect(plan.index.entries[0]!.moments).toHaveLength(TRACE_MAX_MOMENTS);
    expect(plan.dropped).toEqual(["moment-0.jpg"]);
    const heavy = [0, 1, 2].map((i) => moment(`h${i}`, { searchedAt: NOW - 100 + i, image: image(`moment-h${i}.jpg`, 90 * MB) }));
    const capped = pruneTraces(indexOf(entry(TIKTOK, heavy)), NOW, "h0");
    expect(MOMENT_IMAGES_MAX_BYTES).toBe(200 * MB);
    expect(capped.dropped).toEqual(["moment-h1.jpg"]);
    expect(capped.index.entries[0]!.moments.map((m) => m.image?.name ?? null)).toEqual(["moment-h0.jpg", null, "moment-h2.jpg"]);
  });

  it("le ménage d'une visite : image absente ou abîmée retirée de sa trace, fichiers sans trace effacés ; refusé : l'index et les images vivantes", () => {
    const index = indexOf(entry(REEL, [moment("s1", { image: image("moment-ok.jpg", 10) }), moment("s2", { image: image("moment-absente.jpg", 10) }), moment("s3", { image: image("moment-abimee.jpg", 10) })]));
    const sizes: Record<string, number> = { "moment-ok.jpg": 10, "moment-abimee.jpg": 3, "moment-orpheline.jpg": 10, [INDEX_FILE]: 50, "index.tmp": 50 };
    const plan = planTraceSweep({ index, now: NOW, files: Object.keys(sizes), sizeOf: (name) => sizes[name] ?? null });
    expect(plan.changed).toBe(true);
    expect(plan.index.entries[0]!.moments.map((m) => m.image?.name ?? null)).toEqual(["moment-ok.jpg", null, null]);
    expect(plan.removeFiles.sort()).toEqual(["moment-abimee.jpg", "moment-orpheline.jpg"]);
  });
});

describe("les builds 7-8 deviennent des traces", () => {
  const legacyEntry = (url: string, extra: Partial<LibraryEntry> = {}): LibraryEntry => {
    const link = linkOf(url);
    return {
      id: "m_ancienne",
      key: link.key,
      url: link.url,
      platform: link.platform,
      creatorHandle: "exemple",
      files: [{ name: "video-1.mp4", kind: "video", bytes: 4096, width: 720, height: 1280, durationSeconds: 12 }],
      poster: { name: "affiche.jpg", bytes: 2048 },
      bytes: 6144,
      importedAt: NOW - 5 * DAY,
      lastOpenedAt: NOW - DAY,
      moments: [{ searchId: "s1", itemIndex: 0, seconds: 4.26, searchedAt: NOW - 2 * DAY }],
      ...extra,
    };
  };

  it("permis : lien, compte, sorte, moments (instant au dixième) — jamais un fichier ni une affiche ; refusé : une entrée expirée", () => {
    const traces = tracesFromLegacy({ v: 1, owner: USER, entries: [legacyEntry(REEL), legacyEntry(TIKTOK, { id: "m_vieille", importedAt: NOW - 31 * DAY })] }, NOW);
    expect(traces).toEqual([
      { key: linkOf(REEL).key, url: linkOf(REEL).url, platform: "instagram", creatorHandle: "exemple", kind: "video", addedAt: NOW - 5 * DAY, lastOpenedAt: NOW - DAY, moments: [{ searchId: "s1", itemIndex: 0, seconds: 4.3, searchedAt: NOW - 2 * DAY, image: null, pieceImage: null }] },
    ]);
    expect(JSON.stringify(traces)).not.toMatch(/video-1\.mp4|affiche\.jpg|m_ancienne/);
  });

  it("une publication déjà tracée garde sa trace et reçoit seulement les moments qu'elle n'avait pas", () => {
    const current = indexOf(entry(REEL, [moment("s2", { image: image("moment-2.jpg") })]));
    const merged = mergeTraces(current, tracesFromLegacy({ v: 1, owner: USER, entries: [legacyEntry(REEL)] }, NOW), NOW);
    expect(merged.index.entries).toHaveLength(1);
    expect(merged.index.entries[0]!.moments.map((m) => m.searchId)).toEqual(["s1", "s2"]);
    expect(merged.index.entries[0]!.moments[1]!.image?.name).toBe("moment-2.jpg");
  });
});

describe("ce que voient les écrans", () => {
  it("l'affiche : la copie du moment la plus récente ; sinon la photo de boutique ; sinon la marque (le nom de la plateforme)", () => {
    expect(tracePoster({ moments: [moment("a", { searchedAt: NOW - 2, image: image("moment-a.jpg") }), moment("b", { searchedAt: NOW - 1, pieceImage: { url: SHOP, hdUrl: null } })] })).toEqual({ kind: "moment", image: image("moment-a.jpg") });
    expect(tracePoster({ moments: [moment("b", { pieceImage: { url: SHOP, hdUrl: SHOP_HD } })] })).toEqual({ kind: "piece", piece: { url: SHOP, hdUrl: SHOP_HD } });
    expect(tracePoster({ moments: [moment("c")] })).toEqual({ kind: "mark" });
  });

  it("la vue : copie présente → affiche ; copie disparue du téléphone → photo de boutique ; la dernière recherche rouvre", () => {
    const e = entry(REEL, [moment("s1", { searchedAt: NOW - 10, image: image("moment-1.jpg", 500), pieceImage: { url: SHOP, hdUrl: null } }), moment("s2", { searchedAt: NOW })]);
    const present = traceView(e, (img) => `file:///cache/mes-videos-traces/${USER}/${img.name}`);
    expect(present).toMatchObject({ id: linkOf(REEL).key, url: linkOf(REEL).url, platform: "instagram", kind: "video", pieces: 2, posterUri: `file:///cache/mes-videos-traces/${USER}/moment-1.jpg`, pieceImage: null, bytes: 500, lastSearchId: "s2" });
    expect(present.expiresAt).toBe(traceExpiresAt(e));
    const gone = traceView(e, () => null);
    expect(gone.posterUri).toBeNull();
    expect(gone.pieceImage).toEqual({ url: SHOP, hdUrl: null });
  });
});

describe("la trace d'une recherche montrée (traceInputFromShown)", () => {
  const draft = (source: string, url = TIKTOK) => ({ localImageUri: "file:///cache/lecteur-instantane/pose.jpg", imageSize: { width: 1170, height: 2080 }, video: { url, creatorHandle: "exemple", source, momentSeconds: 3 } });
  const shown = { id: "s1", matches: [{ imageUrl: "http://boutique.exemple/a.jpg", imageHdUrl: null }, { imageUrl: SHOP, imageHdUrl: SHOP_HD }] };

  it("permis : une recherche du lecteur, même lien — instant exact au dixième, élément, image entière posée, photo de boutique https", () => {
    expect(traceInputFromShown(draft("tiktok_player"), shown, { url: TIKTOK, shot: { itemIndex: 0, seconds: 3.26 } })).toEqual({
      url: linkOf(TIKTOK).url,
      searchId: "s1",
      seconds: 3.3,
      itemIndex: 0,
      kind: null,
      creatorHandle: "exemple",
      imageUri: "file:///cache/lecteur-instantane/pose.jpg",
      imageSize: { width: 1170, height: 2080 },
      pieceImage: { url: SHOP, hdUrl: SHOP_HD },
    });
    // Sans l'image exacte : la seconde du brouillon ; l'image donnée au lancement (saveMomentImage) l'emporte.
    const saved = traceInputFromShown(draft("instagram_player", REEL), shown, { saved: { uri: "file:///cache/lecteur-instantane/donnee.png", seconds: 7.04, itemIndex: 1 } })!;
    expect(saved).toMatchObject({ seconds: 7, itemIndex: 1, imageUri: "file:///cache/lecteur-instantane/donnee.png", imageSize: null });
    expect(traceInputFromShown(draft("tiktok_player"), { id: "s2" })?.seconds).toBe(3);
  });

  it("refusé : sans vidéo, une capture d'écran ou une image partagée (pas d'instant), un autre lien que le lecteur ouvert, une recherche sans numéro", () => {
    expect(traceInputFromShown({ localImageUri: "x", imageSize: null, video: null }, shown)).toBeNull();
    for (const source of ["share", "visual_intelligence", "app", "web"]) expect(traceInputFromShown(draft(source), shown)).toBeNull();
    expect(traceInputFromShown(draft("tiktok_player"), shown, { url: REEL })).toBeNull();
    expect(traceInputFromShown(draft("tiktok_player"), { id: "" })).toBeNull();
  });
});

describe("jamais deux vues web empilées (samePlayerBelow)", () => {
  const route = (name: string, url?: string, lien?: string) => ({ name, params: url ? (lien !== undefined ? { url, lien } : { url }) : {} });
  const SHORT = "https://vm.tiktok.com/ZMabcdef/";
  const SHARE = "https://www.instagram.com/share/reel/BAbCdEf123/";

  it("permis : le lecteur du même lien juste sous les résultats est repris (même lien écrit autrement)", () => {
    const state = { index: 2, routes: [route("(tabs)"), route("spot/lecteur", `${TIKTOK}?is_from_webapp=1`), route("spot/result")] };
    expect(samePlayerBelow(state, TIKTOK)).toEqual({ url: `${TIKTOK}?is_from_webapp=1` });
  });

  it("permis : un lecteur ouvert par un lien court TikTok ou un lien /share/ d'Instagram, qui porte son lien résolu — son url et son lien lui sont repassés", () => {
    expect(samePlayerBelow({ routes: [route("(tabs)"), route("spot/lecteur", SHORT, linkOf(TIKTOK).url), route("spot/result")] }, TIKTOK)).toEqual({ url: SHORT, lien: linkOf(TIKTOK).url });
    expect(samePlayerBelow({ routes: [route("spot/lecteur", SHARE, linkOf(REEL).url), route("spot/result")] }, REEL)).toEqual({ url: SHARE, lien: linkOf(REEL).url });
  });

  it("refusé : un autre lien, un lecteur du même lien plus bas qu'un autre lecteur, aucun lecteur, un lien court pas encore résolu", () => {
    expect(samePlayerBelow({ routes: [route("(tabs)"), route("spot/lecteur", REEL), route("spot/result")] }, TIKTOK)).toBeNull();
    expect(samePlayerBelow({ routes: [route("spot/lecteur", TIKTOK), route("spot/result"), route("spot/lecteur", REEL), route("spot/result")] }, TIKTOK)).toBeNull();
    expect(samePlayerBelow({ routes: [route("(tabs)"), route("spot/result")] }, TIKTOK)).toBeNull();
    expect(samePlayerBelow({ routes: [route("spot/lecteur", SHORT), route("spot/result")] }, TIKTOK)).toBeNull();
    expect(samePlayerBelow({ routes: [route("spot/lecteur", SHORT, "pas une adresse"), route("spot/result")] }, TIKTOK)).toBeNull();
    expect(samePlayerBelow({ routes: [route("spot/lecteur", SHORT, linkOf(REEL).url), route("spot/result")] }, TIKTOK)).toBeNull();
    expect(samePlayerBelow(null, TIKTOK)).toBeNull();
  });

  it("le lien que le lecteur pose dans la pile : l'adresse publique du lien résolu ; refusé : pas encore résolu, lien court, déjà posé", () => {
    expect(playerLinkParam(`${TIKTOK}?is_from_webapp=1`, undefined)).toBe(linkOf(TIKTOK).url);
    expect(playerLinkParam(REEL, linkOf(TIKTOK).url)).toBe(linkOf(REEL).url);
    expect(playerLinkParam(null, undefined)).toBeNull();
    expect(playerLinkParam(SHORT, undefined)).toBeNull();
    expect(playerLinkParam(SHARE, undefined)).toBeNull();
    expect(playerLinkParam(TIKTOK, linkOf(TIKTOK).url)).toBeNull();
  });
});

// ---- Le magasin des traces sur le téléphone (interrupteur allumé ici seulement) ----

const traceFolder = (owner: string) => `/cache/mes-videos-traces/${owner}`;
const readTraceFile = (owner: string): TraceIndex => JSON.parse(new TextDecoder().decode(disk.files.get(`${traceFolder(owner)}/index.json`)));
const putFile = (path: string, bytes: Uint8Array) => {
  let dir = path.slice(0, path.lastIndexOf("/"));
  while (dir && dir !== "/") {
    disk.dirs.add(dir);
    dir = dir.slice(0, dir.lastIndexOf("/"));
  }
  disk.files.set(path, bytes);
};
const POSED = "/cache/lecteur-instantane/pose-1.jpg";

describe("le magasin des traces (la seule voie depuis le lot « branchement »)", () => {
  let library: Library;

  beforeEach(async () => {
    disk.files.clear();
    disk.dirs.clear();
    disk.copies.length = 0;
    disk.free = 50 * 1024 * MB;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    vi.resetModules();
    library = await import("../src/lib/media-library");
    putFile(POSED, new Uint8Array(3000).fill(1));
  });

  it("une recherche du lecteur : la copie du moment est faite sur le téléphone (l'image posée reste au lecteur), la trace rouvre au dixième", async () => {
    await library.recordTrace(USER, { url: TIKTOK, searchId: "s1", seconds: 3.26, itemIndex: 0, imageUri: `file://${POSED}`, imageSize: { width: 1170, height: 2080 }, pieceImage: { url: SHOP, hdUrl: null } });
    expect(disk.files.has(POSED)).toBe(true);
    expect(disk.copies).toHaveLength(1);
    expect(disk.copies[0]!.to.startsWith(`${traceFolder(USER)}/moment-`)).toBe(true);
    const trace = await library.traceForSearch(USER, "s1");
    expect(trace).toMatchObject({ url: linkOf(TIKTOK).url, platform: "tiktok", kind: "video", seconds: 3.3, itemIndex: 0, creatorHandle: "exemple" });
    // Sans `opened` (le lien des résultats) : aucune image, aucune copie de plus.
    expect(trace!.image).toBeNull();
    expect(disk.copies).toHaveLength(1);
    expect(await library.anotherPieceFor(USER, "s1")).toEqual({ url: linkOf(TIKTOK).url, platform: "tiktok", kind: "video" });
    const [kept] = await library.listKept(USER);
    expect(kept).toMatchObject({ posterUri: `file://${disk.copies[0]!.to}`, pieces: 1, lastSearchId: "s1" });
    // Jamais un fichier de la plateforme : seulement l'index et la copie du moment.
    expect([...disk.files.keys()].filter((path) => path.startsWith(traceFolder(USER))).map((path) => path.slice(traceFolder(USER).length + 1)).sort()).toEqual([disk.copies[0]!.to.slice(traceFolder(USER).length + 1), "index.json"].sort());
  });

  it("refusé : une copie trop lourde, un téléphone presque plein (100 Mo libres), une image disparue — la trace est gardée, sans image", async () => {
    putFile("/cache/lecteur-instantane/lourde.jpg", new Uint8Array(MOMENT_IMAGE_MAX_BYTES + 1));
    await library.recordTrace(USER, { url: TIKTOK, searchId: "lourde", imageUri: "file:///cache/lecteur-instantane/lourde.jpg" });
    await library.recordTrace(USER, { url: TIKTOK, searchId: "absente", imageUri: "file:///cache/lecteur-instantane/absente.jpg" });
    disk.free = 100 * MB;
    await library.recordTrace(USER, { url: TIKTOK, searchId: "plein", imageUri: `file://${POSED}` });
    expect(disk.copies).toHaveLength(0);
    expect(readTraceFile(USER).entries[0]!.moments.map((m) => [m.searchId, m.image])).toEqual([
      ["lourde", null],
      ["absente", null],
      ["plein", null],
    ]);
    expect((await library.traceForSearch(USER, "plein", { opened: true }))?.image).toBeNull();
  });

  it("permis : 300 Mo libres suffisent pour la copie du moment (le seuil de 2 Go des vidéos des builds 7-8 ne s'applique pas)", async () => {
    expect(MOMENT_MIN_FREE_BYTES).toBe(200 * MB);
    disk.free = 300 * MB;
    await library.recordTrace(USER, { url: TIKTOK, searchId: "s1", imageUri: `file://${POSED}`, imageSize: { width: 1170, height: 2080 } });
    expect(disk.copies).toHaveLength(1);
    expect(readTraceFile(USER).entries[0]!.moments[0]!.image).toMatchObject({ bytes: 3000 });
  });

  it("le lecteur qui rouvre reçoit une copie JETABLE (lecteur-instantane/) : l'effacer ne touche pas le fichier gardé ; refusé : sans `opened`, aucune image", async () => {
    await library.recordTrace(USER, { url: TIKTOK, searchId: "s1", imageUri: `file://${POSED}`, imageSize: { width: 1170, height: 2080 } });
    const kept = disk.copies[0]!.to;
    expect((await library.traceForSearch(USER, "s1"))?.image).toBeNull();
    const opened = await library.traceForSearch(USER, "s1", { opened: true });
    const uri = opened!.image!.uri;
    expect(uri).toMatch(/^file:\/\/\/cache\/lecteur-instantane\/lecteur-instantane-[a-z0-9]+\.jpg$/);
    expect(uri).not.toBe(`file://${kept}`);
    expect(opened!.image).toMatchObject({ width: 1170, height: 2080 });
    expect(disk.files.get(uri.slice("file://".length))?.length).toBe(3000);
    // Le lecteur l'efface (« Fermer », brouillon abandonné, image suivante) : le fichier gardé reste, l'affiche aussi.
    disk.files.delete(uri.slice("file://".length));
    expect(disk.files.has(kept)).toBe(true);
    expect((await library.listKept(USER))[0]!.posterUri).toBe(`file://${kept}`);
    // La réouverture suivante a encore son image (une nouvelle copie jetable).
    const again = await library.traceForSearch(USER, "s1", { opened: true });
    expect(again!.image!.uri).not.toBe(uri);
    expect(disk.files.has(again!.image!.uri.slice("file://".length))).toBe(true);
  });

  it("refusé : un lien non reconnu, une recherche sans numéro — rien n'est écrit", async () => {
    await library.recordTrace(USER, { url: "https://exemple.test/video", searchId: "s1", imageUri: `file://${POSED}` });
    await library.recordTrace(USER, { url: TIKTOK, searchId: "", imageUri: `file://${POSED}` });
    expect([...disk.files.keys()].some((path) => path.startsWith("/cache/mes-videos-traces"))).toBe(false);
  });

  it("la déconnexion retire tout (traces, copies, restes des builds 7-8) ; après elle, aucune trace n'est écrite", async () => {
    await library.keepOnlyOwner(USER);
    await library.recordTrace(USER, { url: TIKTOK, searchId: "s1", imageUri: `file://${POSED}` });
    putFile(`/cache/mes-videos/${USER}/m_ancienne/video-1.mp4`, new Uint8Array(10));
    await library.keepOnlyOwner(null);
    expect([...disk.files.keys()].filter((path) => path.startsWith("/cache/mes-videos"))).toEqual([]);
    await library.recordTrace(USER, { url: TIKTOK, searchId: "s2", imageUri: `file://${POSED}` });
    expect([...disk.files.keys()].filter((path) => path.startsWith("/cache/mes-videos"))).toEqual([]);
  });

  it("un seul compte : les traces d'un autre compte sont effacées au changement de session ; refusé : celles du compte connecté", async () => {
    await library.recordTrace(OTHER, { url: REEL, searchId: "autre", imageUri: `file://${POSED}` });
    await library.recordTrace(USER, { url: TIKTOK, searchId: "mien", imageUri: `file://${POSED}` });
    await library.keepOnlyOwner(USER);
    expect([...disk.dirs].some((dir) => dir.includes(OTHER))).toBe(false);
    expect(await library.traceForSearch(USER, "mien")).not.toBeNull();
  });

  it("premier passage du build 9 : les entrées des builds 7-8 deviennent des traces, et TOUS leurs fichiers sont effacés", async () => {
    const link = linkOf(REEL);
    const legacyIndex = {
      v: 1,
      owner: USER,
      entries: [
        {
          id: "m_ancienne",
          key: link.key,
          url: link.url,
          platform: link.platform,
          creatorHandle: "exemple",
          files: [{ name: "video-1.mp4", kind: "video", bytes: 10, width: 720, height: 1280, durationSeconds: 12 }],
          poster: { name: "affiche.jpg", bytes: 5 },
          bytes: 15,
          importedAt: NOW - 3 * DAY,
          lastOpenedAt: NOW - DAY,
          moments: [{ searchId: "ancienne", itemIndex: 0, seconds: 4.26, searchedAt: NOW - 2 * DAY }],
        },
      ],
    };
    putFile(`/cache/mes-videos/${USER}/index.json`, new TextEncoder().encode(serializeIndex(legacyIndex as never)));
    putFile(`/cache/mes-videos/${USER}/m_ancienne/video-1.mp4`, new Uint8Array(10));
    putFile(`/cache/mes-videos/${USER}/m_ancienne/affiche.jpg`, new Uint8Array(5));
    putFile(`/cache/mes-videos/${USER}/seance-x/photo-1.jpg`, new Uint8Array(5));
    putFile(`/cache/mes-videos/${OTHER}/m_autre/video-1.mp4`, new Uint8Array(10));
    const kept = await library.listKept(USER);
    expect(kept).toHaveLength(1);
    expect(kept[0]).toMatchObject({ url: link.url, creatorHandle: "exemple", kind: "video", pieces: 1, posterUri: null, pieceImage: null, lastSearchId: "ancienne" });
    expect([...disk.files.keys()].filter((path) => path.startsWith("/cache/mes-videos/"))).toEqual([]);
    expect(disk.dirs.has("/cache/mes-videos")).toBe(false);
    expect(readTraceFile(USER).entries[0]!.moments).toEqual([{ searchId: "ancienne", itemIndex: 0, seconds: 4.3, searchedAt: NOW - 2 * DAY, image: null, pieceImage: null }]);
    expect((await library.traceForSearch(USER, "ancienne"))?.seconds).toBe(4.3);
  });

  it("effacer une recherche retire son moment et sa copie ; la publication part avec sa dernière recherche", async () => {
    await library.recordTrace(USER, { url: TIKTOK, searchId: "s1", imageUri: `file://${POSED}` });
    await library.recordTrace(USER, { url: TIKTOK, searchId: "s2" });
    const copy = disk.copies[0]!.to;
    await library.forgetSearch(USER, "s1");
    expect(disk.files.has(copy)).toBe(false);
    expect(await library.traceForSearch(USER, "s1")).toBeNull();
    expect(await library.listKept(USER)).toHaveLength(1);
    await library.forgetSearch(USER, "s2");
    expect(await library.listKept(USER)).toEqual([]);
  });

  it("« Effacer l'historique » vide Mes vidéos et photos ; « Retirer de Mes vidéos et photos » retire une publication et ses copies", async () => {
    await library.recordTrace(USER, { url: TIKTOK, searchId: "s1", imageUri: `file://${POSED}` });
    await library.recordTrace(USER, { url: REEL, searchId: "s2", imageUri: `file://${POSED}` });
    await library.remove(USER, linkOf(TIKTOK).key);
    expect((await library.listKept(USER)).map((k) => k.url)).toEqual([linkOf(REEL).url]);
    expect(disk.files.has(disk.copies[0]!.to)).toBe(false);
    await library.removeAll(USER, "history");
    expect(await library.listKept(USER)).toEqual([]);
    expect([...disk.files.keys()].filter((path) => path.startsWith(traceFolder(USER)))).toEqual([]);
  });

  it("le ménage d'une visite : après 30 jours, la trace et sa copie partent ; une copie sans trace aussi", async () => {
    await library.recordTrace(USER, { url: TIKTOK, searchId: "s1", imageUri: `file://${POSED}` });
    putFile(`${traceFolder(USER)}/moment-orpheline.jpg`, new Uint8Array(7));
    vi.setSystemTime(NOW + TRACE_TTL_MS);
    expect(await library.listKept(USER)).toEqual([]);
    await library.sweep(USER);
    expect([...disk.files.keys()].filter((path) => path.startsWith(traceFolder(USER))).map((path) => path.slice(traceFolder(USER).length + 1))).toEqual(["index.json"]);
    expect(readTraceFile(USER).entries).toEqual([]);
  });

  it("un index illisible : on repart de rien et le dossier est vidé (aucune copie sans trace ne reste)", async () => {
    await library.recordTrace(USER, { url: TIKTOK, searchId: "s1", imageUri: `file://${POSED}` });
    disk.files.set(`${traceFolder(USER)}/index.json`, new TextEncoder().encode("{cassé"));
    expect(await library.listKept(USER)).toEqual([]);
    expect([...disk.files.keys()].filter((path) => path.startsWith(traceFolder(USER)))).toEqual([]);
  });

  it("l'image donnée au lancement (saveMomentImage) : rendue une fois, à SA recherche ; refusé : au-delà de 10 minutes, sans numéro de recherche", () => {
    library.saveMomentImage("file:///cache/lecteur-instantane/donnee.jpg", { searchId: "s1", seconds: 2.5, itemIndex: 1 });
    expect(library.takeSavedMomentImage("s1")).toEqual({ uri: "file:///cache/lecteur-instantane/donnee.jpg", seconds: 2.5, itemIndex: 1 });
    expect(library.takeSavedMomentImage("s1")).toBeNull();
    library.saveMomentImage("file:///cache/lecteur-instantane/donnee.jpg", { searchId: "s2" });
    expect(library.takeSavedMomentImage("s2", NOW + library.SAVED_MOMENT_MAX_AGE_MS + 1)).toBeNull();
    library.saveMomentImage("file:///cache/lecteur-instantane/donnee.jpg", { searchId: "" });
    expect(library.takeSavedMomentImage("")).toBeNull();
  });

  it("une image gardée pour une recherche abandonnée (« Annuler ») n'est jamais prise par la suivante ; la déconnexion et « Effacer l'historique » vident la case", async () => {
    // Recherche A : image et 12,3 s donnés au lancement, puis « Annuler » (jamais montrée). Recherche B, à 41 s, sans image donnée.
    library.saveMomentImage("file:///cache/lecteur-instantane/image-a.jpg", { searchId: "a", seconds: 12.3 });
    expect(library.takeSavedMomentImage("b")).toBeNull();
    const draftB = { localImageUri: `file://${POSED}`, imageSize: null, video: { url: TIKTOK, creatorHandle: null, source: "tiktok_player", momentSeconds: 41 } };
    expect(traceInputFromShown(draftB, { id: "b" }, { url: TIKTOK, saved: library.takeSavedMomentImage("b") })).toMatchObject({ seconds: 41, imageUri: `file://${POSED}` });
    // La case a été vidée : même la recherche A ne la retrouverait plus.
    expect(library.takeSavedMomentImage("a")).toBeNull();
    library.saveMomentImage("file:///cache/lecteur-instantane/image-c.jpg", { searchId: "c" });
    await library.keepOnlyOwner(null);
    expect(library.takeSavedMomentImage("c")).toBeNull();
    await library.keepOnlyOwner(USER);
    library.saveMomentImage("file:///cache/lecteur-instantane/image-d.jpg", { searchId: "d" });
    await library.removeAll(USER, "history");
    expect(library.takeSavedMomentImage("d")).toBeNull();
  });

  it("le chemin des builds 7-8 est retiré (lot « branchement ») : ni rouvrir un fichier, ni en noter un", () => {
    const exported = library as unknown as Record<string, unknown>;
    for (const name of ["findKept", "mediaForSearch", "recordMoment", "keepMedia", "posterFor"]) expect(exported[name]).toBeUndefined();
    expect(source("lib/media-library.ts")).not.toMatch(/MOMENT_TRACES|downloadFileAsync|media-poster/);
  });
});

// ---- Écrans, textes (lus comme du texte) ----

describe("branchements du lot", () => {
  it("plus d'interrupteur : « Mes vidéos et photos » garde des traces, toujours (MOMENT_TRACES retiré par le lot « branchement »)", async () => {
    const flags = (await vi.importActual<typeof import("../src/lib/player-flags")>("../src/lib/player-flags")) as Record<string, unknown>;
    expect(flags.MOMENT_TRACES).toBeUndefined();
    for (const file of ["components/another-piece-link.tsx", "components/my-videos-row.tsx", "lib/use-moment-trace.ts", "lib/media-library.ts", "lib/history-erase.ts"])
      expect(source(file)).not.toContain("MOMENT_TRACES");
  });

  it("« Une autre pièce » : retour au lecteur du même lien (dismissTo) s'il est juste dessous ; sinon un lecteur s'ouvre", () => {
    const link = source("components/another-piece-link.tsx");
    expect(link).toContain('if (target.playerBelow) return router.dismissTo({ pathname: "/spot/lecteur", params: { ...target.playerBelow, search: target.searchId } });');
    expect(link).toContain('router.push({ pathname: "/spot/lecteur", params: { url: target.url, search: target.searchId } });');
    expect(link.match(/dismissTo\(/g)).toHaveLength(1);
    expect(link).toContain("const playerBelow = samePlayerBelow(state, found.target.url);");
    // Retours du fondateur sur le build 11 (points 17 et 20) : dans la pile, on REVIENT au lecteur tel quel (rien n'est
    // rouvert ni reposé en image figée), qui efface la zone et reprend la vidéo ; l'ancien chemin reste le repli.
    // Recette du build 12 (point 48) : la recherche de la page quittée part avec la demande (« ‹ » de la vidéo la rouvre).
    expect(link).toContain("if (target.playerBelow && target.backTo) return returnToVideo(router, target.backTo, target.searchId);");
    expect(link.indexOf("returnToVideo(router, target.backTo, target.searchId)")).toBeLessThan(link.indexOf("router.dismissTo("));
    expect(link).toContain("void anotherPieceFor(userId, searchId)");
    expect(link).not.toMatch(/mediaForSearch\(|expo-file-system|fetch\(/);
  });

  it("« Mes vidéos et photos » : l'affiche est la copie du moment, sinon la tuile de la pièce, sinon le nom de la plateforme ; le toucher rouvre au dernier moment spotté", () => {
    const row = source("components/my-videos-row.tsx");
    expect(row).toContain("<Image source={{ uri: item.posterUri }}");
    expect(row).toContain("<PieceTile variant=\"grid\" size=\"small\" fallbackUri={item.pieceImage.url} hdUri={item.pieceImage.hdUrl}");
    expect(row.match(/<Image /g)).toHaveLength(1);
    expect(row).toContain('if (item.lastSearchId) return router.push({ pathname: "/spot/lecteur", params: { url: item.url, search: item.lastSearchId } });');
    expect(row).toContain('router.push({ pathname: "/spot/lecteur", params: { url: item.url } });');
  });

  it("la trace est notée par le lecteur, sans réseau : abonnement aux recherches montrées, règle pure, recordTrace", () => {
    const hook = source("lib/use-moment-trace.ts");
    expect(hook).toContain("return onSearchShown((draft, shown) => {");
    expect(hook).toContain("traceInputFromShown(draft, shown, { url, shot, saved: takeSavedMomentImage(shown.id) })");
    // Le lien résolu (jamais le paramètre brut) : il est aussi posé dans les paramètres de la route du lecteur.
    expect(hook).toContain("export function useMomentTraceRecorder(resolvedUrl: string | null, lastShot?: () => TraceShot | null): void {");
    expect(hook).toContain("const next = playerLinkParam(resolvedUrl, lien);");
    expect(hook).toContain("if (next) navigation.setParams({ lien: next });");
    expect(hook).toContain("if (input) void recordTrace(userId, input);");
    expect(hook).not.toMatch(/fetch\(|from "\.\/api"|expo-file-system/);
  });

  it("le magasin des traces ne télécharge rien et ne déplace jamais l'image du lecteur : une copie", () => {
    const code = source("lib/media-library.ts");
    const traces = code.slice(code.indexOf("// ==== Build 9 (lot « traces »)"));
    expect(traces.length).toBeGreaterThan(1000);
    expect(traces).not.toMatch(/downloadFileAsync|fetch\(|XMLHttpRequest|console\.|reportUnexpectedError/);
    expect(traces).toContain("source.copySync(new File(folder, name));");
    expect(traces).not.toMatch(/source\.(move|rename)/);
    // Chaque fonction publique passe par les traces, sans condition (lot « branchement »).
    for (const line of [
      "return listTraces(userId);",
      "return removeTrace(userId, key);",
      "return removeAllTraces(userId, how);",
      "return forgetTrace(userId, searchId);",
      "return keepOnlyTraceOwner(userId);",
      "return sweepTraces(userId);",
    ])
      expect(code).toContain(line);
    expect(code).not.toContain("posterBytes");
  });

  it("le site ne garde rien : les fonctions des traces répondent « rien »", async () => {
    const web = await import("../src/lib/media-library.web");
    expect(await web.traceForSearch(USER, "s1")).toBeNull();
    expect(await web.anotherPieceFor(USER, "s1")).toBeNull();
    expect(web.takeSavedMomentImage("s1")).toBeNull();
    expect(source("lib/media-library.web.ts")).not.toMatch(/expo-file-system|fetch\(/);
  });
});

describe("textes FR et EN des traces", () => {
  it("mêmes clés, aucun texte vide, aucun mot interdit ; mot pour mot", () => {
    const frT = fr.retrouverPieces.library.traces;
    const enT = en.retrouverPieces.library.traces;
    expect(Object.keys(enT).sort()).toEqual(Object.keys(frT).sort());
    for (const catalog of [frT, enT]) {
      for (const value of Object.values(catalog)) {
        const text = typeof value === "function" ? (value as (...a: unknown[]) => string)("video", "4 janvier") : value;
        expect(String(text).trim().length).toBeGreaterThan(0);
        expect(String(text)).not.toMatch(/authentique|promotion|prix de référence|télécharg|download/i);
      }
    }
    // Charte d'homogénéité (R3, 16 décembre 2026) : l'alerte au centre, au plus une ligne courte, et le verbe du titre.
    expect(frT.removeBody("video", "7 janvier")).toBe("Vos recherches restent dans votre historique.");
    expect(enT.removeBody("video", "January 7")).toBe("Your searches stay in your history.");
    expect([frT.removeConfirm, enT.removeConfirm]).toEqual(["Retirer", "Remove"]);
    // Glossaire (16 décembre 2026) : « cet iPhone » dans un texte de l'app iPhone ; insécables entre le nombre et son nom.
    expect(frT.settingsHint(1)).toBe("1\u00a0publication, sur cet iPhone seulement, jusqu'à 30\u00a0jours.");
    expect(frT.settingsHint(3)).toBe("3\u00a0publications, sur cet iPhone seulement, jusqu'à 30\u00a0jours.");
    expect(frT.reopenHint).toBe("Rouvre la publication au moment spotté.");
    // Refusé avec les traces : « même sans réseau » (le lecteur officiel demande le réseau).
    expect(frT.reopenHint).not.toContain("sans réseau");
    expect(enT.reopenHint).not.toContain("offline");
  });

  // L'alerte vraiment affichée (eraseAlertText), et non plus l'ancienne feuille, retirée avant le build 16.
  it("l'alerte « Effacer l'historique » : elle dit que Mes vidéos et photos part ; refusé : la phrase « vidéos gardées » du build 8", () => {
    expect(eraseAlertText("all", false, true).message).toContain(fr.retrouverPieces.library.traces.eraseAllKept);
    // Les phrases du build 8 ont quitté les catalogues (16 décembre 2026, plus aucun code ne les lisait) : elles ne reviennent pas.
    expect(eraseAlertText("all", false, true).message).not.toContain("Les vidéos et photos gardées sur ce téléphone sont aussi retirées.");
    expect(eraseAlertText("one", false, true).message).toContain(fr.retrouverPieces.library.traces.eraseOneKept);
    expect(eraseAlertText("one", false, true).message).not.toContain("Si c'était la seule recherche encore liée à une vidéo gardée sur ce téléphone, la vidéo est aussi retirée.");
    expect(eraseAlertText("all", false, false).message).not.toContain(fr.retrouverPieces.library.traces.eraseAllKept);
    expect(source("lib/history-erase.ts")).not.toMatch(/library\.eraseAllKept|library\.eraseOneKept/);
  });
});
