import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Étape 0 avant la sortie : un compte suspendu ne lance plus de recherche (403 du serveur). L'app le dit : jamais « Le
// service de recherche n'a pas répondu », ni « Vérifiez votre connexion », ni un bouton « Réessayer » qui serait refusé.
const { reported } = vi.hoisted(() => {
  process.env.EXPO_PUBLIC_API_URL = "https://api.exemple.test";
  return { reported: vi.fn() };
});
vi.mock("../src/lib/supabase", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { access_token: "jeton-factice" } } }) } } }));
vi.mock("../src/lib/analytics", () => ({ track: vi.fn(), setAnalyticsConsent: vi.fn(), analyticsAccount: () => "u-1" }));
vi.mock("../src/lib/image-file", () => ({ imageFileFromUri: vi.fn() }));
vi.mock("../src/lib/error-tracking", () => ({ reportUnexpectedError: reported }));

import { ApiError } from "../src/lib/api-error";
import { en } from "../src/i18n/en";
import { fr } from "../src/i18n/fr";
import { WHOLE_IMAGE } from "../src/lib/crop-geometry";
import { failureCorrections } from "../src/lib/spot-corrections";
import { clearDraft, getDraft, startDraft } from "../src/lib/spot-draft";
import { prepareErrorMessage } from "../src/lib/spot-flow";
import { identifyDraft } from "../src/lib/spot-identify";
import { getLastSpotResult } from "../src/api/spotSession";
import { recoverTextSearch, textSearchFailure } from "../src/lib/spot-result";

const REFUSAL = { error: "account_suspended", message: "Votre compte est suspendu : cette action n'est plus possible." };
const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockImplementation(async () => new Response(JSON.stringify(REFUSAL), { status: 403, headers: { "Content-Type": "application/json" } }));
});
afterEach(() => {
  fetchMock.mockReset();
  reported.mockReset();
  clearDraft();
  vi.unstubAllGlobals();
});

describe("compte suspendu : la recherche refusée le dit", () => {
  it("refusée à la préparation : l'écran d'échec « Votre compte est suspendu », rien d'autre n'est tenté", async () => {
    const draft = startDraft({ searchId: null, localImageUri: "file:///photo.jpg", crop: WHOLE_IMAGE });
    expect(await identifyDraft(draft, new AbortController().signal)).toEqual({ kind: "done", searchId: null });
    expect(getLastSpotResult()).toMatchObject({ status: "failed", failReason: "suspended" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(reported).not.toHaveBeenCalled();
  });

  it("refusée au lancement (suspendu entre-temps) : le même écran, et plus rien à retrouver", async () => {
    const draft = startDraft({ searchId: "s-1", localImageUri: null, crop: WHOLE_IMAGE });
    expect(await identifyDraft(draft, new AbortController().signal)).toEqual({ kind: "done", searchId: null });
    expect(getLastSpotResult()).toMatchObject({ failReason: "suspended" });
    expect(getDraft()?.unsettled ?? null).toBeNull();
  });

  it("aucune solution proposée : un nouvel essai serait refusé", () => {
    expect(failureCorrections("suspended", { hasDraft: true, hasVideo: true, fromLink: false })).toEqual([]);
  });

  it("recherche avec des mots et image d'une vidéo : la phrase du serveur", async () => {
    const error = new ApiError(403, REFUSAL);
    const failure = textSearchFailure(error);
    expect(failure).toEqual({ kind: "suspended", message: REFUSAL.message });
    const read = vi.fn();
    expect(await recoverTextSearch(failure, read)).toEqual({ kind: "idle", failure });
    expect(read).not.toHaveBeenCalled();
    expect(prepareErrorMessage(error)).toBe(REFUSAL.message);
    expect(prepareErrorMessage(new ApiError(400, { error: "invalid_body", message: "Lien invalide." }))).not.toBe("Lien invalide.");
  });

  it("la notification de la suspension dit aussi que chercher n'est plus possible, dans les deux langues", () => {
    expect(fr.notifications.moderationSuspended).toContain("suspendu\u00a0: vous ne pouvez plus chercher, publier");
    expect(en.notifications.moderationSuspended).toContain("you can no longer search, post");
    expect(fr.moderationQueue.suspendWarning).toContain("ne pourra plus chercher, publier");
    expect(en.moderationQueue.suspendWarning).toContain("no longer be able to search, post");
  });
});
