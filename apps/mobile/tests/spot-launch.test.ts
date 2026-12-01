import { beforeEach, describe, expect, it, vi } from "vitest";
import { CONSENT_VERSIONS, type ConsentStatus, type ProductMatch, type ProductSearch } from "@monapp/shared-types";

// Lot 4 ter : parcours unique — une vidéo ou une photo, quelques mots,
// « Lancer », puis tout s'enchaîne. IA et SerpApi SIMULÉS (aucun appel réel).
const { findVideoMoments, runSearch, prepareSearch, fetchConsentStatus, fetchVideoAiEnabled, track, reportUnexpectedError, ApiError } = vi.hoisted(() => {
  class ApiError extends Error {
    constructor(
      public status: number,
      public body: { error: string; message: string }
    ) {
      super(body.message);
    }
  }
  return {
    findVideoMoments: vi.fn(),
    runSearch: vi.fn(),
    prepareSearch: vi.fn(),
    fetchConsentStatus: vi.fn(),
    fetchVideoAiEnabled: vi.fn(),
    track: vi.fn(),
    reportUnexpectedError: vi.fn(),
    ApiError,
  };
});
vi.mock("../src/lib/api", () => ({ ApiError, findVideoMoments, runSearch, prepareSearch, fetchConsentStatus, fetchVideoAiEnabled }));
vi.mock("../src/lib/analytics", () => ({ track }));
vi.mock("../src/lib/error-tracking", () => ({ reportUnexpectedError }));
vi.mock("../src/lib/video-frames", () => ({ discardLocalFile: vi.fn() }));
vi.mock("../src/lib/image-import", () => ({ SPOTTER_IMAGE_MAX_EDGE: 1600 }));

import { getLastSpotResult } from "../src/api/spotSession";
import { DEFAULT_CROP } from "../src/lib/crop-geometry";
import { getDraft, updateDraft } from "../src/lib/spot-draft";
import { beginFromPhoto } from "../src/lib/spot-flow";
import { identifyDraft } from "../src/lib/spot-identify";
import { checkVideoAi, identifyNextMoment, launchPhoto, launchVideo, videoAiChoice, videoLinkAiChoice } from "../src/lib/spot-launch";
import { remainingMoments } from "../src/lib/video-auto";
import { fakeVideo } from "./fake-video";

const BOX = { x: 0.2, y: 0.3, width: 0.5, height: 0.4 };

function consent(partial: Partial<ConsentStatus>): ConsentStatus {
  return { type: "analyse_video_ia", grantedAt: null, decidedAt: null, version: null, isCurrent: false, ...partial };
}

function search(id: string, matches: number): ProductSearch {
  const match: ProductMatch = {
    id: "m1",
    rank: 1,
    productName: "Veste en daim",
    brand: null,
    imageUrl: "https://example.com/v.jpg",
    priceMin: 120,
    priceMax: 120,
    currency: "EUR",
    merchantName: "Example",
    merchantUrl: "https://example.com/v",
    imageHdUrl: null,
    affiliateUrl: "https://example.com/v",
    feedbackReason: null,
  };
  return {
    id,
    sourceUrl: null,
    sourcePlatform: "photo",
    method: "manual_screenshot",
    status: "completed",
    errorMessage: null,
    query: "veste en daim",
    createdAt: "2026-10-07T08:00:00Z",
    matches: Array.from({ length: matches }, (_, index) => ({ ...match, id: `m${index + 1}`, rank: index + 1 })),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  prepareSearch.mockResolvedValue({ id: "recherche-1" });
  runSearch.mockResolvedValue(search("recherche-1", 3));
});

describe("accord pour l'analyse par IA : demandé une fois, puis plus jamais", () => {
  it("jamais demandé, ou donné sur un texte qui a changé : à demander", () => {
    expect(videoAiChoice([])).toBe("ask");
    expect(videoAiChoice([consent({ grantedAt: "2026-10-01T00:00:00Z", decidedAt: "2026-10-01T00:00:00Z", version: "analyse-video-ia-2026-10-05" })])).toBe("ask");
  });

  it("donné sur le texte en vigueur : accordé", () => {
    expect(videoAiChoice([consent({ grantedAt: "2026-10-07T00:00:00Z", decidedAt: "2026-10-07T00:00:00Z", isCurrent: true })])).toBe("granted");
  });

  it("refusé (lien « Choisir l'image moi-même ») ou retiré dans Réglages : on ne redemande pas", () => {
    expect(videoAiChoice([consent({ decidedAt: "2026-10-07T00:00:00Z" })])).toBe("declined");
  });

  it("lot 7B : le choix de la précision par écrit (namedPiece, à part) ne change jamais celui des vidéos", () => {
    const granted = { grantedAt: "2026-11-15T00:00:00Z", decidedAt: "2026-11-15T00:00:00Z", isCurrent: true, version: CONSENT_VERSIONS.analyse_video_ia };
    const namedPiece = (ok: boolean) => ({ grantedAt: ok ? "2026-12-01T00:00:00Z" : null, decidedAt: "2026-12-01T00:00:00Z", version: "piece-nommee-ia-2026-12-01" });
    expect(videoAiChoice([consent({ ...granted, namedPiece: namedPiece(true) })])).toBe("granted");
    expect(videoLinkAiChoice([consent({ ...granted, namedPiece: namedPiece(true) })])).toBe("granted");
    expect(videoAiChoice([consent({ ...granted, namedPiece: namedPiece(false) })])).toBe("granted");
    expect(videoAiChoice([consent({ namedPiece: namedPiece(true) })])).toBe("ask");
  });

  it("les autres accords ne comptent pas", () => {
    expect(videoAiChoice([consent({ type: "analytics", grantedAt: "x", decidedAt: "x", isCurrent: true })])).toBe("ask");
  });

  it("lien TikTok ou Instagram : seul l'accord donné sur le texte commun compte ; l'ancien texte (téléphone seulement) le fait redemander", () => {
    const granted = { grantedAt: "2026-11-15T00:00:00Z", decidedAt: "2026-11-15T00:00:00Z", isCurrent: true };
    const phoneOnly = consent({ ...granted, version: "analyse-video-ia-2026-10-06" });
    expect(CONSENT_VERSIONS.analyse_video_ia).toBe("analyse-video-ia-2026-11-15");
    // Toujours valable pour une vidéo du téléphone (le serveur le dit « en vigueur »)…
    expect(videoAiChoice([phoneOnly])).toBe("granted");
    // … mais pas pour un lien : l'écran d'accord s'affiche, avec le texte commun.
    expect(videoLinkAiChoice([phoneOnly])).toBe("ask");
    expect(videoLinkAiChoice([consent({ ...granted, version: null })])).toBe("ask");
    expect(videoLinkAiChoice([consent({ ...granted, version: CONSENT_VERSIONS.analyse_video_ia })])).toBe("granted");
    expect(videoLinkAiChoice([consent({ decidedAt: "2026-11-15T00:00:00Z", version: CONSENT_VERSIONS.analyse_video_ia })])).toBe("declined");
    expect(videoLinkAiChoice([])).toBe("ask");
  });

  it("disponibilité de l'IA et accord lus ensemble, en arrière-plan", async () => {
    fetchVideoAiEnabled.mockResolvedValue(true);
    fetchConsentStatus.mockResolvedValue([consent({ grantedAt: "x", decidedAt: "x", isCurrent: true })]);
    expect(await checkVideoAi()).toEqual({ enabled: true, choice: "granted" });
  });
});

describe("vidéo : « Lancer » enchaîne analyse, cadrage et identification", () => {
  it("meilleur moment recadré par l'IA puis identifié (1 crédit) ; le résultat attend l'écran Résultat", async () => {
    const video = fakeVideo();
    findVideoMoments.mockResolvedValue([
      { frame: 1, box: BOX },
      { frame: 0, box: BOX },
    ]);
    const shown = vi.fn();
    const outcome = await launchVideo(video, " veste en daim ", new AbortController().signal, shown);
    expect(outcome).toEqual({ kind: "result", searchId: "recherche-1" });
    expect(prepareSearch).toHaveBeenCalledTimes(1);
    // « Préparer » part sans rien : jamais un lien, jamais une image.
    expect(prepareSearch).toHaveBeenCalledWith();
    expect(runSearch).toHaveBeenCalledTimes(1);
    const [, params] = runSearch.mock.calls[0]!;
    // Les mots ont servi à l'IA seulement : ils ne partent pas avec l'image (petit lot, 2026-10-25).
    // La zone de l'IA compte « ajustée » dans la statistique, même si c'est l'image entière.
    expect(params).toMatchObject({ crop: BOX, zoneByAi: true });
    expect(params).not.toHaveProperty("query");
    expect(params.imageUri).toMatch(/-1600\.jpg$/);
    expect(shown).toHaveBeenCalledWith(expect.objectContaining({ crop: BOX }));
    expect(getLastSpotResult()).toMatchObject({ searchId: "recherche-1", status: "success" });
    // Le deuxième moment reste proposé dans les corrections.
    expect(remainingMoments(video)).toEqual([1]);
  });

  it("« aucun moment » : un résultat, pas une panne ; aucune identification, donc aucun crédit SerpApi", async () => {
    findVideoMoments.mockResolvedValue([]);
    expect(await launchVideo(fakeVideo(), "veste", new AbortController().signal)).toEqual({ kind: "not_found" });
    expect(prepareSearch).not.toHaveBeenCalled();
    expect(runSearch).not.toHaveBeenCalled();
  });

  it("accord retiré entre-temps : l'écran d'accord revient, rien n'est identifié", async () => {
    findVideoMoments.mockRejectedValue(new ApiError(403, { error: "video_ai_consent_required", message: "…" }));
    expect(await launchVideo(fakeVideo(), "veste", new AbortController().signal)).toEqual({ kind: "consent_required" });
    expect(runSearch).not.toHaveBeenCalled();
  });

  it("plafond des recherches atteint avant l'analyse (lot 4 quater) : annoncé sur l'écran Résultat, rien n'est identifié", async () => {
    const body = { error: "search_capacity_month", message: "…", resumesOn: "2026-11-03" };
    findVideoMoments.mockRejectedValue(new ApiError(429, body));
    expect(await launchVideo(fakeVideo(), " veste ", new AbortController().signal)).toEqual({ kind: "result", searchId: null });
    expect(prepareSearch).not.toHaveBeenCalled();
    expect(runSearch).not.toHaveBeenCalled();
    expect(getLastSpotResult()).toMatchObject({ searchId: null, status: "failed", failReason: "capacity_month", resumesOn: "2026-11-03" });
    expect(getLastSpotResult()?.query ?? null).toBeNull();
  });

  it("limite quotidienne : repli avec son motif", async () => {
    findVideoMoments.mockRejectedValue(new ApiError(429, { error: "video_ai_user_limit", message: "…" }));
    expect(await launchVideo(fakeVideo(), "veste", new AbortController().signal)).toEqual({ kind: "failed", reason: "user_limit" });
  });

  it("image du moment impossible à extraire : repli ; réessayer ne rappelle pas l'IA", async () => {
    const video = fakeVideo();
    findVideoMoments.mockResolvedValue([{ frame: 0, box: BOX }]);
    video.frameFile.mockImplementation(async (timeMs: number, maxEdge: number) => {
      if (maxEdge === 1600) throw new Error("video_frame_missing");
      return { uri: `file:///cache/image-${timeMs}.jpg`, width: 288, height: 512 };
    });
    expect(await launchVideo(video, "veste", new AbortController().signal)).toEqual({ kind: "prepare_failed" });
    expect(runSearch).not.toHaveBeenCalled();
    video.frameFile.mockResolvedValue({ uri: "file:///cache/image-ok.jpg", width: 900, height: 1600 });
    expect(await identifyNextMoment(video, new AbortController().signal)).toEqual({ kind: "result", searchId: "recherche-1" });
    expect(findVideoMoments).toHaveBeenCalledTimes(1);
  });

  it("« Annuler » pendant l'identification : abandon silencieux, aucun résultat affiché", async () => {
    findVideoMoments.mockResolvedValue([{ frame: 0, box: BOX }]);
    const abort = new AbortController();
    runSearch.mockImplementation(async () => {
      abort.abort();
      throw new DOMException("Aborted", "AbortError");
    });
    expect(await launchVideo(fakeVideo(), "veste", abort.signal)).toEqual({ kind: "cancelled" });
    expect(reportUnexpectedError).not.toHaveBeenCalled();
  });
});

describe("photo : même parcours, sans attendre le serveur avant « Lancer »", () => {
  it("le choix d'une photo ne prépare rien sur le serveur ; lancée sans zone (aucun écran ne le fait plus) : l'ancienne zone centrale, sans mots", async () => {
    const draft = beginFromPhoto("file:///cache/photo.jpg", { width: 1200, height: 1600 });
    expect(prepareSearch).not.toHaveBeenCalled();
    expect(draft.searchId).toBeNull();
    expect(await launchPhoto(draft, new AbortController().signal)).toEqual({ kind: "result", searchId: "recherche-1" });
    expect(prepareSearch).toHaveBeenCalledTimes(1);
    expect(runSearch).toHaveBeenCalledWith("recherche-1", { crop: DEFAULT_CROP, imageUri: "file:///cache/photo.jpg", words: null, shopWords: false }, expect.anything());
  });

  it("option B : la zone entourée sur l'écran (cadre « Entourez la pièce ») est celle envoyée", async () => {
    const draft = beginFromPhoto("file:///cache/photo.jpg", { width: 1200, height: 1600 });
    await launchPhoto(draft, new AbortController().signal, BOX);
    expect(runSearch.mock.calls[0]![1]).toEqual({ crop: BOX, imageUri: "file:///cache/photo.jpg", words: null, shopWords: false });
    expect(getDraft()?.crop).toEqual(BOX);
  });

  it("une zone déjà recadrée est gardée", async () => {
    beginFromPhoto("file:///cache/photo.jpg", { width: 1200, height: 1600 });
    const draft = updateDraft({ crop: BOX })!;
    await launchPhoto(draft, new AbortController().signal);
    expect(runSearch.mock.calls[0]![1]).toMatchObject({ crop: BOX });
  });

  // Petit lot 2 (décision du fondateur du 2026-10-27) : les mots facultatifs d'une photo trient les propositions.
  it("les mots tapés sous la photo partent avec la demande, pour trier ; des espaces seuls : aucun mot", async () => {
    const draft = beginFromPhoto("file:///cache/photo.jpg", { width: 1200, height: 1600 });
    await launchPhoto(draft, new AbortController().signal, BOX, "  la veste en cuir noir ");
    expect(runSearch.mock.calls[0]![1]).toEqual({ crop: BOX, imageUri: "file:///cache/photo.jpg", words: "la veste en cuir noir", shopWords: false });

    const autre = beginFromPhoto("file:///cache/photo.jpg", { width: 1200, height: 1600 });
    await launchPhoto(autre, new AbortController().signal, BOX, "   ");
    expect(runSearch.mock.calls[1]![1]).toMatchObject({ words: null });
  });

  it("« Recadrer » reprend les mots de la photo", async () => {
    const draft = beginFromPhoto("file:///cache/photo.jpg", { width: 1200, height: 1600 });
    await launchPhoto(draft, new AbortController().signal, BOX, "sac noir");
    const recadre = updateDraft({ crop: DEFAULT_CROP, searchId: null })!;
    await identifyDraft(recadre, new AbortController().signal);
    expect(runSearch.mock.calls[1]![1]).toEqual({ crop: DEFAULT_CROP, imageUri: "file:///cache/photo.jpg", words: "sac noir", shopWords: false });
  });

  // Précision par écrit (lot 7A), correction du tour 1 : les mots ne vont vers les boutiques que si la note l'annonçait.
  it("refusé : note non affichée — shopWords faux ; permis : note affichée et mots tapés — shopWords vrai ; sans mots : faux", async () => {
    const shown = beginFromPhoto("file:///cache/photo.jpg", { width: 1200, height: 1600 });
    await launchPhoto(shown, new AbortController().signal, BOX, "pantalon rose", true);
    expect(runSearch.mock.calls[0]![1]).toMatchObject({ words: "pantalon rose", shopWords: true });
    const empty = beginFromPhoto("file:///cache/photo.jpg", { width: 1200, height: 1600 });
    await launchPhoto(empty, new AbortController().signal, BOX, "  ", true);
    expect(runSearch.mock.calls[1]![1]).toMatchObject({ words: null, shopWords: false });
    const hidden = beginFromPhoto("file:///cache/photo.jpg", { width: 1200, height: 1600 });
    await launchPhoto(hidden, new AbortController().signal, BOX, "pantalon rose", false);
    expect(runSearch.mock.calls[2]![1]).toMatchObject({ words: "pantalon rose", shopWords: false });
  });
});

describe("identification : une panne n'est jamais présentée comme « pièce introuvable »", () => {
  function photoDraft() {
    return beginFromPhoto("file:///cache/photo.jpg", { width: 1200, height: 1600 });
  }

  it("chaque lancement consomme sa recherche : un nouvel essai en prépare une autre", async () => {
    await identifyDraft(photoDraft(), new AbortController().signal);
    expect(getDraft()?.searchId).toBeNull();
  });

  // Réponse perdue (réseau, délai dépassé, serveur en panne) : la recherche
  // est relue au lieu d'être montrée en échec (tests/search-recovery.test.ts).
  it.each([
    [new ApiError(429, { error: "rate_limited", message: "…" }), "rate_limited", false],
    [new ApiError(400, { error: "image_required", message: "…" }), "technical", false],
    [new Error("image illisible"), "technical", true],
  ])("échec %#: « %s », signalé à Sentry seulement s'il vient de l'app", async (error, failReason, reported) => {
    runSearch.mockRejectedValue(error);
    expect(await identifyDraft(photoDraft(), new AbortController().signal)).toEqual({ kind: "done", searchId: null });
    expect(getLastSpotResult()).toMatchObject({ status: "failed", failReason });
    expect(reportUnexpectedError).toHaveBeenCalledTimes(reported ? 1 : 0);
  });

  it.each([
    ["search_capacity_day", "capacity_day", null],
    ["search_capacity_month", "capacity_month", "2026-11-03"],
    ["search_capacity_user", "capacity_user", null],
  ])("plafond des recherches atteint (lot 4 quater, %s) : son propre motif (et la date de reprise du mois), jamais « trop de recherches d'un coup »", async (error, failReason, resumesOn) => {
    const body = { error, message: "…", resumesOn: "2026-11-03" };
    runSearch.mockRejectedValue(new ApiError(429, body));
    await identifyDraft(photoDraft(), new AbortController().signal);
    expect(getLastSpotResult()).toMatchObject({ status: "failed", failReason, resumesOn });
    expect(reportUnexpectedError).not.toHaveBeenCalled();
  });

  it("aucune correspondance : « aucune pièce trouvée », un vrai résultat", async () => {
    runSearch.mockResolvedValue(search("recherche-1", 0));
    await identifyDraft(photoDraft(), new AbortController().signal);
    expect(getLastSpotResult()).toMatchObject({ status: "failed", failReason: "no_match" });
  });
});
