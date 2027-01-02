import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { keepOpenMirrorOf, OPEN_MIRROR_KEY, openMirror } from "../src/lib/tryon-open-mirror";

// Le direct resté ouvert, noté pour redire sa fin après un arrêt net : son numéro et son compte, rien d'autre.
function shelf(first?: string) {
  const kept = new Map<string, string>(first === undefined ? [] : [[OPEN_MIRROR_KEY, first]]);
  return {
    kept,
    getItem: async (key: string) => kept.get(key) ?? null,
    setItem: async (key: string, value: string) => void kept.set(key, value),
    removeItem: async (key: string) => void kept.delete(key),
  };
}

describe("la note du miroir resté ouvert", () => {
  it("ne garde que le numéro du direct et le compte", async () => {
    const storage = shelf();
    await openMirror(storage, "membre-1").write("direct-1");
    expect(JSON.parse(storage.kept.get(OPEN_MIRROR_KEY)!)).toEqual({ owner: "membre-1", eventId: "direct-1" });
    expect(await openMirror(storage, "membre-1").read()).toBe("direct-1");
  });

  it("ne se lit pas depuis un autre compte, ni sans compte, et n'y est pas effacée", async () => {
    const storage = shelf();
    await openMirror(storage, "membre-1").write("direct-1");
    for (const owner of ["membre-2", null]) {
      const memo = openMirror(storage, owner);
      expect(await memo.read()).toBeNull();
      await memo.clear("direct-1");
    }
    expect(storage.kept.size).toBe(1);
    const nobody = shelf();
    await openMirror(nobody, null).write("direct-1");
    expect(nobody.kept.size).toBe(0);
  });

  it("n'efface que le direct dont la fin est dite", async () => {
    const storage = shelf();
    const memo = openMirror(storage, "membre-1");
    await memo.write("direct-2");
    await memo.clear("direct-1");
    expect(await memo.read()).toBe("direct-2");
    await memo.clear("direct-2");
    expect(storage.kept.size).toBe(0);
  });

  it("abîmée, elle ne dit rien", async () => {
    for (const raw of ["", "{", "null", "[]", '{"owner":"membre-1"}', '{"owner":"membre-1","eventId":4}']) expect(await openMirror(shelf(raw), "membre-1").read()).toBeNull();
  });

  it("quitte le téléphone à la déconnexion et quand un AUTRE compte se connecte ; reste au sien", async () => {
    const storage = shelf();
    await openMirror(storage, "membre-1").write("direct-1");
    await keepOpenMirrorOf(storage, "membre-1");
    expect(await openMirror(storage, "membre-1").read()).toBe("direct-1");
    await keepOpenMirrorOf(storage, "membre-2");
    expect(storage.kept.size).toBe(0);
    await openMirror(storage, "membre-1").write("direct-2");
    await keepOpenMirrorOf(storage, null);
    expect(storage.kept.size).toBe(0);
    const broken = shelf("{");
    await keepOpenMirrorOf(broken, "membre-1");
    expect(broken.kept.size).toBe(0);
  });

  it("la session l'efface : à chaque départ, et à l'arrivée d'un autre compte (une session expirée ne l'efface pas)", () => {
    const session = readFileSync(join(__dirname, "../src/lib/auth-context.tsx"), "utf8");
    expect(session).toContain("if (current) void keepOpenMirror(current).catch(() => {});");
    expect(session).toContain("await keepOpenMirror(null).catch(() => {});");
  });
});
