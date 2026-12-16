import { existsSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ProductMatch, ProductSearch } from "@monapp/shared-types";

// Lot 4 ter : parcours unique — une photo (ou l'image d'une vidéo), la zone
// entourée, « Spotter cette pièce », puis tout s'enchaîne. SerpApi SIMULÉ
// (aucun appel réel). Décision du fondateur du 16 décembre 2026 (au soir) :
// l'analyse automatique d'une vidéo par l'IA est retirée ; une vidéo passe par
// le choix du moment, puis suit ce même chemin (tests/video-moment-retire.test.ts).
const { runSearch, prepareSearch, track, reportUnexpectedError, ApiError } = vi.hoisted(() => {
  class ApiError extends Error {
    constructor(
      public status: number,
      public body: { error: string; message: string }
    ) {
      super(body.message);
    }
  }
  return {
    runSearch: vi.fn(),
    prepareSearch: vi.fn(),
    track: vi.fn(),
    reportUnexpectedError: vi.fn(),
    ApiError,
  };
});
vi.mock("../src/lib/api", () => ({ ApiError, runSearch, prepareSearch }));
vi.mock("../src/lib/analytics", () => ({ track }));
vi.mock("../src/lib/error-tracking", () => ({ reportUnexpectedError }));
vi.mock("../src/lib/video-frames", () => ({ discardLocalFile: vi.fn() }));
vi.mock("../src/lib/image-import", () => ({ SPOTTER_IMAGE_MAX_EDGE: 1600 }));

import { getLastSpotResult } from "../src/api/spotSession";
import { DEFAULT_CROP } from "../src/lib/crop-geometry";
import { getDraft, updateDraft } from "../src/lib/spot-draft";
import { beginFromPhoto } from "../src/lib/spot-flow";
import { identifyDraft } from "../src/lib/spot-identify";
import * as spotLaunch from "../src/lib/spot-launch";
import { launchPhoto } from "../src/lib/spot-launch";

const BOX = { x: 0.2, y: 0.3, width: 0.5, height: 0.4 };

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

describe("vidéo : plus d'analyse automatique par l'IA (décision du fondateur du 16 décembre 2026, au soir)", () => {
  it("refusé : lancer une vidéo par l'IA, préparer un moment de l'IA, lire l'accord des vidéos ; le module de l'analyse n'existe plus", () => {
    for (const gone of ["launchVideo", "identifyNextMoment", "checkVideoAi", "videoAiChoice", "videoLinkAiChoice"]) expect(gone in spotLaunch, gone).toBe(false);
    expect(existsSync(join(__dirname, "../src/lib/video-auto.ts"))).toBe(false);
    expect(existsSync(join(__dirname, "../src/lib/video-stage1.ts"))).toBe(false);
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
