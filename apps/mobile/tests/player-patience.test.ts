import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { VideoLookupResponse } from "@monapp/shared-types";
import { ApiError } from "../src/lib/api-error";
import { PLAYER_RETRY_DELAYS_MS, lookupPatiently, patiently, worthReopening } from "../src/lib/player-patience";

// Retour du fondateur sur le build 15 (29 décembre 2026) : « quand on tape réessayer, la plupart du temps ça refonctionne.
// Donc essaie de me trouver la raison et fais en sorte que toutes les vidéos sans limite puissent être exploitées ».

const read = (path: string) => readFileSync(join(__dirname, "..", "src", path), "utf8");
const waits: number[] = [];
const sleep = async (ms: number) => void waits.push(ms);
const api = (status: number, error = "x") => new ApiError(status, { error, message: "x" });
const answer = (over: Partial<VideoLookupResponse> = {}): VideoLookupResponse => ({
  link: { platform: "instagram", videoKey: "C8abcDEF123", canonicalUrl: "https://www.instagram.com/reel/C8abcDEF123/", creatorHandle: null },
  linkIssue: null,
  players: { tiktok: true, instagram: true },
  memoryAvailable: true,
  products: [],
  ...over,
});

describe("une panne passagère est retentée toute seule, avant tout message", () => {
  it("réseau coupé un instant, serveur ou plateforme muets : deux relances, moins de 3 secondes d'attente", async () => {
    for (const failure of [new TypeError("Network request failed"), new Error("fetch failed: The network connection was lost."), api(503, "embed_busy"), api(502)]) {
      waits.length = 0;
      const call = vi.fn().mockRejectedValueOnce(failure).mockRejectedValueOnce(failure).mockResolvedValueOnce("ouvert");
      expect(await patiently(call, { sleep })).toBe("ouvert");
      expect(call).toHaveBeenCalledTimes(3);
      expect(waits).toEqual([...PLAYER_RETRY_DELAYS_MS]);
    }
    expect(PLAYER_RETRY_DELAYS_MS.reduce((sum, ms) => sum + ms, 0)).toBeLessThan(3_000);
  });

  it("refusé : relancer un refus (compte privé, session, lien refusé, lecteur coupé, nos limites) ou un écran quitté", async () => {
    for (const refusal of [api(404, "embed_unavailable"), api(404, "player_off"), api(401), api(403), api(422), api(426), api(429, "rate_limited")]) {
      const call = vi.fn().mockRejectedValue(refusal);
      await expect(patiently(call, { sleep })).rejects.toBe(refusal);
      expect(call).toHaveBeenCalledTimes(1);
    }
    const call = vi.fn().mockRejectedValue(api(503));
    let left = false;
    await expect(patiently(call, { sleep: async () => void (left = true), isCancelled: () => left })).rejects.toThrow();
    expect(call).toHaveBeenCalledTimes(1);
  });

  it("le lien : notre serveur muet (null après trois essais) ; un lien court que TikTok n'a pas ouvert est redemandé, puis sa dernière réponse", async () => {
    const down = vi.fn().mockRejectedValue(new TypeError("Network request failed"));
    expect(await lookupPatiently(down, { sleep })).toBeNull();
    expect(down).toHaveBeenCalledTimes(3);
    // Nos limites par membre : jamais avalées, l'écran dit dans combien de minutes réessayer.
    const limited = api(429, "rate_limited");
    await expect(lookupPatiently(vi.fn().mockRejectedValue(limited), { sleep })).rejects.toBe(limited);
    const silent = answer({ link: null, linkIssue: "unreachable" });
    const late = vi.fn().mockResolvedValueOnce(silent).mockResolvedValueOnce(answer());
    expect((await lookupPatiently(late, { sleep }))?.link?.videoKey).toBe("C8abcDEF123");
    expect(late).toHaveBeenCalledTimes(2);
    const never = vi.fn().mockResolvedValue(silent);
    expect(await lookupPatiently(never, { sleep })).toBe(silent);
    // Un lien vraiment inconnu : une seule lecture.
    const unknown = vi.fn().mockResolvedValue(answer({ link: null, linkIssue: "not_a_video" }));
    expect((await lookupPatiently(unknown, { sleep }))?.linkIssue).toBe("not_a_video");
    expect(unknown).toHaveBeenCalledTimes(1);
  });
});

describe("la page d'Instagram arrivée sans la vidéo est rouverte une fois, sous le même voile", () => {
  it("permis : vidéo pas trouvée, mise en page trop lente, page sans vidéo ; refusé : la page dit elle-même que la vidéo ne se lit pas ici", () => {
    expect((["not_found", "no_answer", "not_adopted", "not_primed", "no_video"] as const).every(worthReopening)).toBe(true);
    expect((["not_playable", "script_off", "lost", null] as const).some(worthReopening)).toBe(false);
  });

  it("une seule fois, avant toute carte ; le lecteur rouvert se lit tout seul comme le premier", () => {
    const gate = read("components/official-gate.tsx");
    const spot = read("components/official-spot.tsx");
    expect(gate).toContain("key={`${stage.mount}-${stage.reopened}`}");
    expect(gate).toContain('onReopen={stage.reopened ? undefined : () => setStage((current) => (current.kind === "instagram" ? { ...current, reopened: true } : current))}');
    expect(gate).toContain("playWhenReady={stage.playNow && stage.mount === 0}");
    expect(spot).toContain("const reopening = onReopen !== undefined && driver.card && worthReopening(driver.cardReason);");
    const effect = spot.slice(spot.indexOf("if (reopening) {"), spot.indexOf("}, [reopening, reopen,"));
    expect(effect).toContain('if (driver.cardReason === "not_playable") unplayable();');
    expect(effect).toContain('else if (driver.cardReason === "no_video") fallback("embed_busy");');
    expect(effect).toContain('else if (driver.cardReason === "no_answer") fallback("no_answer");');
    expect(read("lib/use-instagram-player.ts")).toContain("}, PLAYER_TIMINGS.noAnswerMs)");
    expect(spot).toContain("driver={reopening ? { ...driver, card: false, revealed: false, layersShown: true } : driver}");
  });

  it("un lien court TikTok resté muet, ou nos limites : « Réessayer » (avant : « ne peut pas être lue ici », sans rien à faire)", () => {
    const gate = read("components/official-gate.tsx");
    expect(gate).toContain('if (!target && response?.linkIssue === "unreachable") return setStage({ kind: "fallback", reason: "embed_busy" });');
    expect(gate).toContain('if (!target && response?.linkIssue === "rate_limited") return setStage({ kind: "fallback", reason: "embed_limited" });');
  });
});
