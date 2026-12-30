import { afterEach, describe, expect, it, vi } from "vitest";
import type { TryonLiveErrorCode, TryonStatus } from "@monapp/shared-types";
import { setActiveLocale } from "../src/i18n";
import { ApiError } from "../src/lib/api-error";
import { failureOf } from "../src/lib/tryon-flow";
import { VIDEO_POLL_MS, isPassing, jobFailure, liveFailureOf, liveFailureView, liveNeedsStatus, waitBeforeRetry, type LiveFailure } from "../src/lib/tryon-live-flow";

// Vidéo et miroir : ce qu'une erreur veut dire, ce qu'on en dit et ce que le membre peut faire.
vi.mock("../src/lib/api", () => ({ authorizedFetch: vi.fn() }));

const consent = { required: false, version: "v" };
const STATUS: TryonStatus = {
  enabled: true,
  ageGate: "adult",
  consent,
  remaining: { free: 4, bonus: 0, nextReset: "2027-01-14T10:00:00.000Z" },
  video: { available: true, limit: 30, remaining: 0, consent },
  live: { available: true, limit: 1800, remaining: 0, consent },
};
const refused = (code: string, status = 422, message: string | null = "Phrase du serveur.", retryAfterSeconds: number | null = null): LiveFailure => ({ kind: "server", code, message, status, retryAfterSeconds });
const view = (mode: "video" | "miroir", failure: LiveFailure) => liveFailureView(mode, failure, STATUS, null, "fr");
afterEach(() => setActiveLocale("fr"));

describe("lire une erreur", () => {
  it("refus du serveur : son code, son statut et l'attente d'un 429 ; le reste comme pour la photo", () => {
    expect(liveFailureOf(new ApiError(429, { error: "tryon_rate_limited", message: "Doucement." }, 30))).toEqual(refused("tryon_rate_limited", 429, "Doucement.", 30));
    expect(liveFailureOf(new TypeError("Failed to fetch"))).toEqual({ kind: "offline", status: null, retryAfterSeconds: null });
    expect(liveFailureOf(new Error("autre"))).toEqual({ ...failureOf(new Error("autre")), status: null, retryAfterSeconds: null });
  });

  it("délai dépassé : pas de réponse ; abandonné par l'écran : rien à dire", async () => {
    const { LiveCancelledError, LiveTimeoutError } = await import("../src/lib/tryon-live-api");
    expect(liveFailureOf(new LiveTimeoutError())).toEqual({ kind: "no_answer", status: null, retryAfterSeconds: null });
    expect(liveFailureOf(new LiveCancelledError())).toBeNull();
  });
});

describe("pendant que la vidéo se prépare", () => {
  it("un accroc qui passe se redemande sans rien montrer ; un refus est définitif", () => {
    for (const passing of [{ kind: "offline" as const, status: null, retryAfterSeconds: null }, { kind: "no_answer" as const, status: null, retryAfterSeconds: null }, refused("tryon_rate_limited", 429), refused("server_busy", 503), refused("internal_error", 500)])
      expect(isPassing(passing)).toBe(true);
    for (const final of [refused("tryon_not_found", 404), refused("feature_disabled", 503), jobFailure("tryon_video_failed", null)]) expect(isPassing(final)).toBe(false);
  });

  it("l'attente demandée par le serveur, sinon de plus en plus longue, jamais plus de 30 s", () => {
    expect(waitBeforeRetry(refused("tryon_rate_limited", 429, null, 40), 1)).toBe(40_000);
    expect(waitBeforeRetry(refused("tryon_rate_limited", 429, null, 1), 1)).toBe(VIDEO_POLL_MS);
    const offline = { kind: "offline" as const, status: null, retryAfterSeconds: null };
    expect([1, 2, 3, 4, 5, 60].map((attempt) => waitBeforeRetry(offline, attempt))).toEqual([4_000, 8_000, 16_000, 30_000, 30_000, 30_000]);
  });
});

describe("ce qu'on dit, et ce qui reste à faire", () => {
  it("chaque code de la vidéo et du miroir a sa phrase, dans les deux langues, et son geste", () => {
    const expected: Record<TryonLiveErrorCode, string> = {
      tryon_not_found: "restart",
      tryon_not_included: "status",
      tryon_video_invalid: "restart",
      tryon_video_duration: "restart",
      tryon_video_failed: "restart",
      tryon_live_ended: "restart",
      tryon_live_unreported: "later",
    };
    for (const [code, action] of Object.entries(expected)) {
      const fr = view("video", refused(code));
      expect(fr.message, code).not.toBe("Phrase du serveur.");
      expect(fr.action, code).toBe(action);
      setActiveLocale("en");
      expect(liveFailureView("video", refused(code), STATUS, null, "en").message, code).not.toBe(fr.message);
      setActiveLocale("fr");
    }
  });

  it("la vidéo et le miroir ne parlent jamais d'une photo à refaire", () => {
    for (const code of ["file_too_large", "tryon_attest_required", "tryon_image_unreadable", "tryon_moderation_blocked", "tryon_provider_unavailable", "tryon_quota_exhausted"])
      for (const mode of ["video", "miroir"] as const) expect(view(mode, refused(code)).message, `${mode} ${code}`).not.toMatch(/photo/i);
  });

  it("maillots et lingerie : une autre pièce ; quota : la date, dans la bonne unité", () => {
    expect(view("miroir", refused("tryon_moderation_blocked"))).toMatchObject({ action: "piece", message: "Les maillots de bain et la lingerie ne peuvent pas être essayés. Choisissez une autre pièce." });
    expect(view("video", refused("tryon_quota_exhausted", 429)).message).toBe("Vos 30 vidéos reviennent le 14 janvier.");
    expect(view("miroir", refused("tryon_quota_exhausted", 429)).message).toBe("Vos 30\u00a0min de miroir reviennent le 14 janvier.");
  });

  it("hors ligne et sans réponse : renvoyer, et la vidéo dit qu'elle peut être comptée", () => {
    const none = { kind: "no_answer" as const, status: null, retryAfterSeconds: null };
    expect(view("video", none)).toMatchObject({ action: "retry" });
    expect(view("video", none).message).toContain("peut tout de même être compté");
    expect(view("miroir", none).message).not.toBe(view("video", none).message);
  });

  it("code inconnu : la phrase du serveur ; trop d'essais : la sienne aussi (il dit laquelle des limites) ; session finie : rien à refaire", () => {
    expect(view("video", refused("nouveau_code")).message).toBe("Phrase du serveur.");
    expect(view("video", refused("nouveau_code", 422, null)).message).toBe("La vidéo n'a pas abouti. Réessayez.");
    expect(view("video", refused("tryon_rate_limited", 429))).toMatchObject({ message: "Phrase du serveur.", action: "later" });
    expect(view("video", refused("unauthorized", 401)).action).toBe("later");
  });

  it("ce qui demande de relire le statut", () => {
    for (const code of ["tryon_not_included", "tryon_quota_exhausted", "tryon_consent_outdated", "feature_disabled"]) expect(liveNeedsStatus(refused(code))).toBe(true);
    expect(liveNeedsStatus(refused("tryon_moderation_blocked"))).toBe(false);
    expect(liveNeedsStatus({ kind: "offline", status: null, retryAfterSeconds: null })).toBe(true);
  });
});
