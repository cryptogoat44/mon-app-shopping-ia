import { afterEach, describe, expect, it, vi } from "vitest";
import type { TryonStatus } from "@monapp/shared-types";
import { setActiveLocale } from "../src/i18n";
import { tryonLiveText } from "../src/i18n/tryon-live";
import type { LiveFailure } from "../src/lib/tryon-live-flow";
import { failedView } from "../src/lib/tryon-video-words";

// Une vidéo qui n'a pas abouti : ce qui est dit, et si elle a été comptée.
vi.mock("../src/lib/api", () => ({ authorizedFetch: vi.fn() }));
afterEach(() => setActiveLocale("fr"));

const consent = { required: false, version: "v" };
const STATUS: TryonStatus = { enabled: true, ageGate: "adult", consent, remaining: { free: 4, bonus: 0, nextReset: "2027-01-14T10:00:00.000Z" }, video: { available: true, limit: 30, remaining: 12, consent } };
const refused = (code: string, status = 422): LiveFailure => ({ kind: "server", code, message: "Phrase du serveur.", status, retryAfterSeconds: null });
const view = (failure: LiveFailure, lost = false) => failedView({ kind: "server", failure, lost }, STATUS, null, "fr");

describe("une vidéo qui n'a pas abouti", () => {
  it("un refus certain n'est pas compté, et le dit une seule fois", () => {
    const { notCounted } = tryonLiveText.video.failed;
    for (const code of ["tryon_video_invalid", "tryon_video_duration", "file_too_large", "tryon_moderation_blocked", "tryon_item_not_wearable"]) expect(view(refused(code)).note, code).toBe(notCounted);
    for (const code of ["tryon_video_failed", "tryon_provider_unavailable"]) {
      expect(view(refused(code)).note, code).toBe(null);
      expect(view(refused(code)).message, code).toMatch(/pas été compté/);
    }
    // Le compteur, la formule, la limite du jour : ce n'est pas la question.
    for (const code of ["tryon_quota_exhausted", "tryon_not_included", "tryon_rate_limited", "tryon_not_found"]) expect(view(refused(code)).note, code).toBe(null);
  });

  it("une réponse perdue ne promet rien : elle a pu être comptée", () => {
    const offline: LiveFailure = { kind: "offline", status: null, retryAfterSeconds: null };
    expect(view(offline, true)).toMatchObject({ message: tryonLiveText.video.failed.cut, note: null, action: "retry" });
    expect(view(offline).message).not.toBe(tryonLiveText.video.failed.cut);
    expect(view({ kind: "no_answer", status: null, retryAfterSeconds: null }, true)).toMatchObject({ message: tryonLiveText.videoErrors.noAnswer, note: null });
    expect(view(refused("unknown", 502), true).note).toBe(null);
  });

  it("le même clip repart quand il n'y est pour rien ; un clip refusé se refait", () => {
    for (const code of ["tryon_video_failed", "tryon_provider_unavailable", "tryon_in_progress"]) expect(view(refused(code)).action, code).toBe("retry");
    for (const code of ["tryon_video_invalid", "tryon_video_duration", "file_too_large"]) expect(view(refused(code)).action, code).toBe("restart");
    expect(view(refused("tryon_moderation_blocked")).action).toBe("piece");
  });

  it("plus de place : la vidéo n'est pas perdue, on réessaie", () => {
    expect(failedView({ kind: "storage" }, STATUS, null, "fr")).toMatchObject({ title: tryonLiveText.video.failed.storageTitle, action: "retry", note: null });
  });
});
