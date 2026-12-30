import { describe, expect, it, vi } from "vitest";
import { WAITING_VIDEOS_KEEP_MS, WAITING_VIDEOS_KEY, WAITING_VIDEOS_MAX, createWaitingVideos, parseWaitingVideos, type WaitingVideo } from "../src/lib/tryon-waiting";

// Ce qui est noté sur le téléphone d'une vidéo d'essayage qui se prépare : son numéro et sa pièce, pour ce compte seulement.

const video = (n: number, at = 1_000): WaitingVideo => ({ eventId: `essai-${n}`, itemId: `piece-${n}`, name: `Robe ${n}`, at });

function phone(start: Record<string, string> = {}) {
  const kept = new Map(Object.entries(start));
  return {
    kept,
    getItem: async (key: string) => kept.get(key) ?? null,
    setItem: async (key: string, value: string) => void kept.set(key, value),
    removeItem: async (key: string) => void kept.delete(key),
  };
}
const written = (owner: string, videos: unknown[]) => ({ [WAITING_VIDEOS_KEY]: JSON.stringify({ owner, videos }) });
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("les vidéos qui attendent un membre", () => {
  it("retrouvées au lancement suivant, par le même compte seulement", async () => {
    const storage = phone();
    const first = createWaitingVideos(storage, () => 1_000);
    await first.keepOnly("alba");
    first.add("alba", video(1));
    await settled();
    const next = createWaitingVideos(storage, () => 2_000);
    expect(next.of("alba")).toEqual([]);
    await next.keepOnly("alba");
    expect(next.of("alba")).toEqual([video(1)]);
    expect([next.of("nour"), next.of(null)]).toEqual([[], []]);
    const other = createWaitingVideos(storage, () => 2_000);
    await other.keepOnly("nour");
    expect(other.of("nour")).toEqual([]);
    expect(storage.kept.size).toBe(0);
  });

  it("jamais une vidéo, une adresse de fichier ni rien d'autre que le numéro, la pièce et l'heure", async () => {
    const storage = phone();
    const list = createWaitingVideos(storage, () => 1_000);
    list.add("alba", video(1));
    await settled();
    expect(JSON.parse(storage.kept.get(WAITING_VIDEOS_KEY)!)).toEqual({ owner: "alba", videos: [{ eventId: "essai-1", itemId: "piece-1", name: "Robe 1", at: 1_000 }] });
  });

  it("oubliée ; la dernière oubliée ne laisse rien sur le téléphone", async () => {
    const storage = phone(written("alba", [video(2), video(1)]));
    const list = createWaitingVideos(storage, () => 1_000);
    await list.keepOnly("alba");
    list.forget("alba", video(2));
    list.forget("nour", video(1));
    expect(list.of("alba")).toEqual([video(1)]);
    list.forget("alba", video(1));
    await settled();
    expect(storage.kept.size).toBe(0);
  });

  it("notée au départ, avant son numéro ; le numéro prend la place du départ, et de lui seul", async () => {
    const storage = phone();
    const list = createWaitingVideos(storage, () => 1_000);
    list.add("alba", video(2));
    list.add("alba", { ...video(1), eventId: null });
    await settled();
    // L'app s'arrête net ici : le départ se relit au lancement suivant.
    expect(parseWaitingVideos(storage.kept.get(WAITING_VIDEOS_KEY)!, "alba", 1_000)).toEqual([{ ...video(1), eventId: null }, video(2)]);
    list.add("alba", video(1));
    expect(list.of("alba")).toEqual([video(1), video(2)]);
    list.add("alba", { ...video(1), eventId: null });
    list.forget("alba", { eventId: null, itemId: "piece-1" });
    expect(list.of("alba")).toEqual([video(1), video(2)]);
  });

  it("déjà vue : gardée d'un lancement à l'autre, jusqu'à ce qu'on l'oublie", async () => {
    const storage = phone();
    const list = createWaitingVideos(storage, () => 1_000);
    list.add("alba", video(1));
    list.see("nour", video(1));
    expect(list.of("alba")).toEqual([video(1)]);
    list.see("alba", video(1));
    await settled();
    const next = createWaitingVideos(storage, () => 2_000);
    await next.keepOnly("alba");
    expect(next.of("alba")).toEqual([{ ...video(1), seen: true }]);
    next.forget("alba", video(1));
    await settled();
    expect(storage.kept.size).toBe(0);
  });

  it("déconnexion : tout s'efface et ce qui tourne est prévenu, une fois", async () => {
    const storage = phone(written("alba", [video(1)]));
    const list = createWaitingVideos(storage, () => 1_000);
    const gone = vi.fn();
    list.onOwnerGone(gone);
    await list.keepOnly("alba");
    expect(gone).not.toHaveBeenCalled();
    await list.clear();
    await list.keepOnly(null);
    expect(gone).toHaveBeenCalledTimes(1);
    expect([list.of("alba"), storage.kept.size]).toEqual([[], 0]);
  });

  it("notée pendant la lecture du téléphone : gardée avec les autres, la plus récente devant", async () => {
    const list = createWaitingVideos(phone(written("alba", [video(1), video(3)])), () => 1_000);
    const reading = list.keepOnly("alba");
    list.add("alba", video(3, 9_000));
    await reading;
    expect(list.of("alba")).toEqual([video(3, 9_000), video(1)]);
  });

  it("une note illisible, trop vieille ou trop longue ne casse rien", () => {
    const read = (raw: string | null, now = 1_000) => parseWaitingVideos(raw, "alba", now);
    expect([read(null), read("{"), read("3"), read(JSON.stringify({ owner: "nour", videos: [video(1)] }))]).toEqual([[], [], [], []]);
    expect(read(JSON.stringify({ owner: "alba", videos: [{ ...video(1), at: "hier" }, null, { ...video(2), itemId: "" }, video(3)] }))).toEqual([video(3)]);
    expect(read(JSON.stringify({ owner: "alba", videos: [video(1)] }), 1_001 + WAITING_VIDEOS_KEEP_MS)).toEqual([]);
    expect(read(JSON.stringify({ owner: "alba", videos: Array.from({ length: 9 }, (_, n) => video(n)) }))).toHaveLength(WAITING_VIDEOS_MAX);
  });

  it("un stockage en panne n'empêche ni l'essai ni la déconnexion", async () => {
    const broken = { getItem: () => Promise.reject(new Error("plein")), setItem: () => Promise.reject(new Error("plein")), removeItem: async () => undefined };
    const list = createWaitingVideos(broken, () => 1_000);
    await expect(list.keepOnly("alba")).rejects.toThrow();
    list.add("alba", video(1));
    await settled();
    expect(list.of("alba")).toEqual([video(1)]);
    await expect(list.clear()).resolves.toBeUndefined();
  });
});
