import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProductSearch } from "@monapp/shared-types";

// Build 8 (lot « attente », 1 bis) : le lancement d'une recherche avec sa photo part par XMLHttpRequest, pour que
// l'attente dise « Envoi de la photo… » puis « Photo envoyée ✓ » (lib/upload-request.ts, lib/upload-steps.ts). Ce
// chemin doit rendre EXACTEMENT ce que rend authorizedFetch par fetch : mêmes en-têtes, même ApiError, même « mise à
// jour obligatoire », même mesure de la première réponse, même abandon (« Annuler », délais de l'app), et une coupure
// du réseau reconnue comme aujourd'hui (la reprise d'une recherche coupée en dépend). Un faux XMLHttpRequest, qui
// reproduit celui de React Native (node_modules/react-native/Libraries/Network/XMLHttpRequest.js) : jamais un vrai
// appel réseau. api.ts importe le client Supabase réel et lit l'adresse du serveur au chargement : remplacés ici.
const { track, outcomes } = vi.hoisted(() => {
  process.env.EXPO_PUBLIC_API_URL = "https://api.exemple.test";
  return { track: vi.fn(), outcomes: [] as string[] };
});
vi.mock("../src/lib/supabase", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { access_token: "jeton-factice" } } }) } } }));
vi.mock("../src/lib/analytics", () => ({ track, setAnalyticsConsent: vi.fn(), analyticsAccount: () => "u-1" }));
vi.mock("../src/lib/image-file", () => ({ imageFileFromUri: vi.fn(async () => new Blob(["octets-de-la-photo"], { type: "image/jpeg" })) }));
// La mesure de la première réponse (server-first-response.ts) : on note l'issue que lui donne authorizedFetch.
vi.mock("../src/lib/server-first-response", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/lib/server-first-response")>()),
  serverRequestStarted: () => (outcome: string) => outcomes.push(outcome),
}));
// Les ports de la plateforme : le faux XMLHttpRequest, et les erreurs du fetch de l'iPhone (Expo) ou du site.
const platform = vi.hoisted(() => ({ kind: "ios" as "ios" | "web" }));
vi.mock("../src/lib/upload-body", async () => {
  const web = (await import("../src/lib/upload-body.web")).uploadPorts;
  return {
    uploadPorts: {
      createXhr: () => new (globalThis as unknown as { XMLHttpRequest: new () => XMLHttpRequest }).XMLHttpRequest(),
      encode: async (body: unknown) => ({ body, contentType: platform.kind === "ios" ? "multipart/form-data; boundary=----ExpoFetchFormBoundaryTEST" : null }),
      networkError: (description: string) => (platform.kind === "ios" ? new Error(`fetch failed: ${description}`) : web.networkError(description)),
      abortError: () => (platform.kind === "ios" ? new Error("fetch failed: The operation was aborted.") : web.abortError()),
    },
  };
});

import { ApiError, authorizedFetch, runSearch } from "../src/lib/api";
import { abortForTimeout } from "../src/lib/app-timeout";
import { __resetUpdateRequired, peekUpdateRequired, setAppBuild } from "../src/lib/app-update";
import { isNetworkError } from "../src/lib/network-error";
import { forgetShopsRequests } from "../src/lib/spot-shops";
import { launchOutcomeUnknown } from "../src/lib/spot-recovery";
import { fetchWithUploadSteps, uploadStepsAvailable, UPLOAD_STEPS_ENABLED, type UploadPorts } from "../src/lib/upload-request";
import { uploadPorts as webPorts } from "../src/lib/upload-body.web";
import { __resetUploadSteps, beginUploadSteps, currentUploadRun, currentUploadStep, onUploadStepChange, uploadStepSince } from "../src/lib/upload-steps";

const MOBILE = join(__dirname, "..");
const read = (path: string) => readFileSync(join(MOBILE, path), "utf8");

type Listener = (event: { loaded?: number; total?: number }) => void;

/** Le XMLHttpRequest de React Native, réduit à ce que le lancement utilise. Le numéro de la requête native arrive après
 * `send` (__didCreateRequest, lié dans send) ; abort() ne l'annule que s'il est déjà connu, puis remet tout à zéro. */
class FakeXhr {
  static all: FakeXhr[] = [];
  static nativeAborts: number[] = [];
  method = "";
  url = "";
  headers: Record<string, string> = {};
  body: unknown = undefined;
  status = 0;
  statusText = "";
  responseText = "";
  rawHeaders = "";
  sent = false;
  aborted = false;
  requestId: number | null = null;
  private created: ((id: number) => void) | null = null;
  private listeners = new Map<string, Listener[]>();
  private uploadListeners = new Map<string, Listener[]>();
  upload = {
    addEventListener: (type: string, listener: Listener) => this.uploadListeners.set(type, [...(this.uploadListeners.get(type) ?? []), listener]),
  };
  constructor() {
    FakeXhr.all.push(this);
  }
  __didCreateRequest(id: number) {
    this.requestId = id;
  }
  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }
  setRequestHeader(name: string, value: string) {
    this.headers[name.toLowerCase()] = String(value);
  }
  addEventListener(type: string, listener: Listener) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  getAllResponseHeaders() {
    return this.rawHeaders;
  }
  send(body: unknown) {
    this.sent = true;
    this.body = body;
    this.created = this.__didCreateRequest.bind(this);
  }
  abort() {
    this.aborted = true;
    if (this.requestId !== null) FakeXhr.nativeAborts.push(this.requestId);
    const wasSent = this.sent;
    this.requestId = null;
    this.sent = false;
    if (wasSent) this.emit("abort");
    this.listeners.clear();
    this.uploadListeners.clear();
  }
  // Ce que fait le natif.
  nativeCreated(id: number) {
    this.created?.(id);
  }
  progress(loaded: number, total: number) {
    for (const listener of this.uploadListeners.get("progress") ?? []) listener({ loaded, total });
  }
  respond(status: number, body: unknown, rawHeaders = "content-type: application/json; charset=utf-8\r\nx-exemple: 1\r\n") {
    this.status = status;
    this.responseText = typeof body === "string" ? body : JSON.stringify(body);
    this.rawHeaders = rawHeaders;
    this.emit("load");
  }
  fail(description: string, type: "error" | "timeout" = "error") {
    this.responseText = description;
    this.emit(type);
  }
  private emit(type: string) {
    for (const listener of this.listeners.get(type) ?? []) listener({});
  }
}

const last = () => FakeXhr.all[FakeXhr.all.length - 1]!;
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
/** Attend que le faux XMLHttpRequest ait envoyé (session lue, formulaire écrit). */
async function sentXhr(): Promise<FakeXhr> {
  await vi.waitFor(() => expect(FakeXhr.all.at(-1)?.sent).toBe(true));
  return last();
}

const SEARCH: ProductSearch = {
  id: "s1",
  sourceUrl: null,
  sourcePlatform: "photo",
  method: "manual_screenshot",
  status: "completed",
  errorMessage: null,
  query: null,
  createdAt: "2026-12-06T10:00:00.000Z",
  matches: [],
  complement: { status: null, suggestText: false, textStatus: null },
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  FakeXhr.all = [];
  FakeXhr.nativeAborts = [];
  outcomes.length = 0;
  platform.kind = "ios";
  __resetUploadSteps();
  __resetUpdateRequired();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("XMLHttpRequest", FakeXhr);
});

afterEach(() => {
  fetchMock.mockReset();
  track.mockReset();
  forgetShopsRequests();
  setAppBuild(null);
  vi.unstubAllGlobals();
});

describe("le chemin : XMLHttpRequest seulement pour un lancement avec sa photo", () => {
  it("permis : avec une photo, le lancement part par XMLHttpRequest, POST vers la même adresse ; fetch n'est pas appelé", async () => {
    const run = runSearch("s1", { crop: null, imageUri: "file:///photo.jpg" });
    const xhr = await sentXhr();
    expect(xhr.method).toBe("POST");
    // 30 décembre 2026 : l'app dit aussi qu'elle sait écrire « Image générée par IA » sur un essai publié (« v=3 »).
    expect(xhr.url).toBe("https://api.exemple.test/api/searches/s1/run?v=3");
    expect(xhr.body).toBeInstanceOf(FormData);
    expect((xhr.body as FormData).get("complement")).toBe("deferred");
    expect((xhr.body as FormData).get("file")).toBeInstanceOf(Blob);
    xhr.respond(200, SEARCH);
    await expect(run).resolves.toEqual(SEARCH);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refusé : sans photo jointe, rien ne change — fetch, comme au build 7, et la ligne des étapes n'apparaît jamais", async () => {
    fetchMock.mockResolvedValueOnce(json(SEARCH));
    await runSearch("s1", { crop: null, imageUri: null });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(FakeXhr.all).toHaveLength(0);
    expect(currentUploadStep()).toBe("none");
  });

  it("refusé : aucun XMLHttpRequest (ou l'interrupteur éteint) : fetch ; permis : allumé et présent", async () => {
    expect(UPLOAD_STEPS_ENABLED).toBe(true);
    expect(uploadStepsAvailable()).toBe(true);
    vi.stubGlobal("XMLHttpRequest", undefined);
    expect(uploadStepsAvailable()).toBe(false);
    fetchMock.mockResolvedValueOnce(json(SEARCH));
    await runSearch("s1", { crop: null, imageUri: "file:///photo.jpg" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(FakeXhr.all).toHaveLength(0);
  });

  it("les autres appels au serveur ne changent pas : fetch (authorizedFetch sans `upload`)", async () => {
    fetchMock.mockResolvedValueOnce(json({}));
    await authorizedFetch("/api/me");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(FakeXhr.all).toHaveLength(0);
  });
});

describe("ce que rend le chemin par XMLHttpRequest : exactement ce que rend authorizedFetch par fetch", () => {
  it("mêmes en-têtes : jeton, langue, numéro de build ; le type du corps donné par le fetch d'Expo (iPhone)", async () => {
    setAppBuild(812);
    fetchMock.mockResolvedValueOnce(json(SEARCH));
    await runSearch("s1", { crop: null, imageUri: null });
    const fetched = Object.fromEntries(Object.entries(fetchMock.mock.calls[0]![1]!.headers as Record<string, string>).map(([name, value]) => [name.toLowerCase(), value]));
    const run = runSearch("s1", { crop: null, imageUri: "file:///photo.jpg" });
    const xhr = await sentXhr();
    const { "content-type": contentType, ...sent } = xhr.headers;
    expect(sent).toEqual(fetched);
    expect(sent).toEqual({ authorization: "Bearer jeton-factice", "accept-language": expect.any(String), "x-spotto-build": "812" });
    // Le fetch d'Expo envoie ce même en-tête pour un FormData (RequestUtils.ts, épinglé plus bas).
    expect(contentType).toBe("multipart/form-data; boundary=----ExpoFetchFormBoundaryTEST");
    xhr.respond(200, SEARCH);
    await run;
  });

  it("site : aucun type de corps posé à la main (le navigateur l'écrit pour un FormData, comme avec fetch)", async () => {
    platform.kind = "web";
    const run = runSearch("s1", { crop: null, imageUri: "blob:https://spotto.test/1" });
    const xhr = await sentXhr();
    expect(xhr.headers["content-type"]).toBeUndefined();
    xhr.respond(200, SEARCH);
    await run;
  });

  it("une réponse en erreur : la même ApiError (statut et corps) que par fetch", async () => {
    const body = { error: "search_capacity_user", message: "Limite atteinte" };
    fetchMock.mockResolvedValueOnce(json(body, 429));
    const viaFetch = await runSearch("s1", { crop: null, imageUri: null }).catch((error: unknown) => error);
    const run = runSearch("s1", { crop: null, imageUri: "file:///photo.jpg" }).catch((error: unknown) => error);
    (await sentXhr()).respond(429, body);
    const viaXhr = await run;
    expect(viaXhr).toBeInstanceOf(ApiError);
    expect(viaXhr).toMatchObject({ status: 429, body });
    expect(viaXhr).toEqual(viaFetch);
    expect(launchOutcomeUnknown(viaXhr)).toBe(false);
  });

  it("corps illisible : le même message « erreur inconnue » ; serveur en panne (5xx) : la reprise relit la recherche", async () => {
    const run = runSearch("s1", { crop: null, imageUri: "file:///photo.jpg" }).catch((error: unknown) => error);
    (await sentXhr()).respond(503, "<html>Service indisponible</html>", "content-type: text/html\r\n");
    const error = await run;
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).body.error).toBe("unknown");
    expect(launchOutcomeUnknown(error)).toBe(true);
  });

  it("« mise à jour obligatoire » (426) : l'écran « Mettez à jour Spotto » est demandé, comme par fetch", async () => {
    const run = runSearch("s1", { crop: null, imageUri: "file:///photo.jpg" }).catch((error: unknown) => error);
    (await sentXhr()).respond(426, { error: "update_required", message: "Mettez à jour", storeUrl: "https://apps.apple.com/app/id1" });
    expect(await run).toMatchObject({ status: 426 });
    expect(peekUpdateRequired()).toEqual({ storeUrl: "https://apps.apple.com/app/id1" });
  });

  it("mesure de la première réponse : « ok », puis « failed » pour une erreur et pour une coupure, comme par fetch", async () => {
    let run: Promise<unknown> = runSearch("s1", { crop: null, imageUri: "file:///photo.jpg" });
    (await sentXhr()).respond(200, SEARCH);
    await run;
    run = runSearch("s1", { crop: null, imageUri: "file:///photo.jpg" }).catch(() => {});
    await vi.waitFor(() => expect(FakeXhr.all).toHaveLength(2));
    (await sentXhr()).respond(500, { error: "internal_error", message: "x" });
    await run;
    run = runSearch("s1", { crop: null, imageUri: "file:///photo.jpg" }).catch(() => {});
    await vi.waitFor(() => expect(FakeXhr.all).toHaveLength(3));
    (await sentXhr()).fail("The network connection was lost.");
    await run;
    expect(outcomes).toEqual(["ok", "failed", "failed"]);
  });

  it("« Annuler » (signal) : la requête native est abandonnée, l'issue ne compte pas (« cancelled »), l'erreur est celle du fetch d'Expo", async () => {
    const controller = new AbortController();
    const run = runSearch("s1", { crop: null, imageUri: "file:///photo.jpg" }, controller.signal).catch((error: unknown) => error);
    const xhr = await sentXhr();
    xhr.nativeCreated(41);
    controller.abort();
    const error = await run;
    expect(xhr.aborted).toBe(true);
    expect(FakeXhr.nativeAborts).toEqual([41]);
    expect(outcomes).toEqual(["cancelled"]);
    expect(error).toEqual(new Error("fetch failed: The operation was aborted."));
    // Sur iPhone, le fetch d'Expo lève aussi « fetch failed: … » quand on l'abandonne (lib/network-error.ts le dit).
    expect(isNetworkError(error)).toBe(true);
  });

  it("site : « Annuler » lève une AbortError, comme le fetch du navigateur (jamais prise pour une coupure du réseau)", async () => {
    platform.kind = "web";
    const controller = new AbortController();
    const run = runSearch("s1", { crop: null, imageUri: "blob:https://spotto.test/1" }, controller.signal).catch((error: unknown) => error);
    await sentXhr();
    controller.abort();
    const error = await run;
    expect(error).toBeInstanceOf(DOMException);
    expect((error as DOMException).name).toBe("AbortError");
    expect(isNetworkError(error)).toBe(false);
  });

  it("délai de l'app (app-timeout.ts) : abandonnée, la requête compte comme un échec (« failed »), comme par fetch", async () => {
    const controller = new AbortController();
    const run = authorizedFetch("/api/searches/s1/run?v=2", { method: "POST", body: new FormData(), signal: controller.signal }, { onSending: () => {}, onUploaded: () => {}, onFailed: () => {} }).catch((error: unknown) => error);
    await sentXhr();
    abortForTimeout(controller);
    await run;
    expect(outcomes).toEqual(["failed"]);
  });

  it("déjà abandonnée avant de partir : rien n'est envoyé, rien ne compte (comme fetch)", async () => {
    const controller = new AbortController();
    controller.abort();
    const error = await authorizedFetch("/api/searches/s1/run?v=2", { method: "POST", body: new FormData(), signal: controller.signal }, { onSending: () => {}, onUploaded: () => {}, onFailed: () => {} }).catch((e: unknown) => e);
    expect(FakeXhr.all).toHaveLength(0);
    expect(outcomes).toEqual([]);
    expect(error).toEqual(new Error("fetch failed: The operation was aborted."));
  });

  it("coupure du réseau (iPhone) : « fetch failed: » et la description d'iOS, comme le fetch d'Expo — la reprise relit la recherche", async () => {
    const run = runSearch("s1", { crop: null, imageUri: "file:///photo.jpg" }).catch((error: unknown) => error);
    (await sentXhr()).fail("The Internet connection appears to be offline.");
    const error = await run;
    expect(error).toEqual(new Error("fetch failed: The Internet connection appears to be offline."));
    expect(isNetworkError(error)).toBe(true);
    expect(launchOutcomeUnknown(error)).toBe(true);
  });

  it("délai du système (timeout) : une coupure aussi ; site : une TypeError, comme le fetch du navigateur", async () => {
    let run = runSearch("s1", { crop: null, imageUri: "file:///photo.jpg" }).catch((error: unknown) => error);
    (await sentXhr()).fail("The request timed out.", "timeout");
    expect(launchOutcomeUnknown(await run)).toBe(true);
    platform.kind = "web";
    run = runSearch("s1", { crop: null, imageUri: "blob:https://spotto.test/1" }).catch((error: unknown) => error);
    await vi.waitFor(() => expect(FakeXhr.all).toHaveLength(2));
    (await sentXhr()).fail("");
    const error = await run;
    expect(error).toBeInstanceOf(TypeError);
    expect(launchOutcomeUnknown(error)).toBe(true);
  });

  it("après la réponse, rien ne change : les boutiques attendues sont demandées aussitôt (par fetch), une fois", async () => {
    fetchMock.mockResolvedValue(json({ ...SEARCH, complement: { status: "shown", suggestText: false, textStatus: null } }));
    const run = runSearch("s1", { crop: null, imageUri: "file:///photo.jpg" });
    (await sentXhr()).respond(200, { ...SEARCH, complement: { status: null, suggestText: false, textStatus: null, pending: true } });
    await run;
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(String(fetchMock.mock.calls[0]![0])).toBe("https://api.exemple.test/api/searches/s1/complement");
  });
});

describe("l'envoi de la photo, tel que l'attente le montre", () => {
  it("« Envoi de la photo… » au premier événement, « Photo envoyée » une fois tout parti (loaded >= total), jamais deux fois", async () => {
    const steps: string[] = [];
    const unsubscribe = onUploadStepChange(() => steps.push(currentUploadStep()));
    const run = runSearch("s1", { crop: null, imageUri: "file:///photo.jpg" });
    const xhr = await sentXhr();
    xhr.progress(32_768, 400_000);
    xhr.progress(131_072, 400_000);
    xhr.progress(400_000, 400_000);
    xhr.progress(400_000, 400_000);
    xhr.respond(200, SEARCH);
    await run;
    unsubscribe();
    expect(steps).toEqual(["sending", "sent"]);
  });

  it("refusé : un événement sans total connu ne dit rien (jamais « Envoi… » bloqué) ; permis : rien n'arrive, rien n'est montré", async () => {
    const run = runSearch("s1", { crop: null, imageUri: "file:///photo.jpg" });
    const xhr = await sentXhr();
    xhr.progress(1_000, 0);
    xhr.progress(1_000, -1);
    expect(currentUploadStep()).toBe("none");
    xhr.respond(200, SEARCH);
    await run;
    expect(currentUploadStep()).toBe("none");
  });

  it("un seul événement, déjà complet : directement « Photo envoyée »", async () => {
    const run = runSearch("s1", { crop: null, imageUri: "file:///photo.jpg" });
    const xhr = await sentXhr();
    xhr.progress(5_000, 5_000);
    expect(currentUploadStep()).toBe("sent");
    xhr.respond(200, SEARCH);
    await run;
  });

  it("refusé : un envoi abandonné ne peut plus rien écrire, ni un lancement d'avant celui en cours", async () => {
    const controller = new AbortController();
    const first = runSearch("s1", { crop: null, imageUri: "file:///photo.jpg" }, controller.signal).catch(() => {});
    const old = await sentXhr();
    controller.abort();
    await first;
    old.progress(10, 100);
    expect(currentUploadStep()).toBe("none");
    // Un autre lancement : l'ancien envoi (même s'il signalait encore) n'écrit rien.
    const stale = beginUploadSteps();
    const current = beginUploadSteps();
    stale.onSending();
    stale.onUploaded();
    expect(currentUploadStep()).toBe("none");
    current.onSending();
    expect(currentUploadStep()).toBe("sending");
    stale.onFailed();
    expect(currentUploadStep()).toBe("sending");
    current.onUploaded();
    current.onFailed();
    current.onSending();
    expect(currentUploadStep()).toBe("sent");
  });

  // Relecture du lot : la 2e recherche d'une ouverture disait « Photo envoyée » dès la première image de l'attente (l'étape
  // de la 1re, restée « sent »), et n'annonçait jamais la vraie. Une attente lit le numéro du dernier lancement à son
  // premier rendu (currentUploadRun) et ne montre que l'étape d'un lancement commencé après (uploadStepSince).
  it("refusé : une attente qui paraît après une recherche ne montre jamais son « Photo envoyée », même avant le lancement suivant", async () => {
    const first = runSearch("s1", { crop: null, imageUri: "file:///photo.jpg" });
    const a = await sentXhr();
    a.progress(400_000, 400_000);
    a.respond(200, SEARCH);
    await first;
    expect(currentUploadStep()).toBe("sent");
    // La 2e attente paraît : rien n'est encore parti pour elle (la préparation passe avant le lancement).
    const since = currentUploadRun();
    expect(uploadStepSince(since)).toBe("none");
    // Un signal tardif de l'envoi d'avant n'y change rien.
    a.progress(400_000, 400_000);
    expect(uploadStepSince(since)).toBe("none");
  });

  it("permis : le lancement commencé après l'apparition de l'attente s'y montre — « Envoi de la photo… », puis « Photo envoyée », une fois", async () => {
    const first = runSearch("s1", { crop: null, imageUri: "file:///photo.jpg" });
    const a = await sentXhr();
    a.progress(400_000, 400_000);
    a.respond(200, SEARCH);
    await first;
    const since = currentUploadRun();
    const shown: string[] = [];
    const unsubscribe = onUploadStepChange(() => shown.push(uploadStepSince(since)));
    const second = runSearch("s1", { crop: null, imageUri: "file:///photo.jpg" });
    await vi.waitFor(() => expect(FakeXhr.all[1]?.sent).toBe(true));
    const b = FakeXhr.all[1]!;
    expect(uploadStepSince(since)).toBe("none");
    b.progress(100_000, 400_000);
    expect(uploadStepSince(since)).toBe("sending");
    b.progress(400_000, 400_000);
    expect(uploadStepSince(since)).toBe("sent");
    b.respond(200, SEARCH);
    await second;
    unsubscribe();
    expect(shown).toEqual(["none", "sending", "sent"]);
    // Celle qui était là avant (son numéro plus ancien encore) suit, elle aussi, le lancement en cours.
    expect(uploadStepSince(since - 1)).toBe("sent");
  });

  // Relecture finale du build 8 : l'envoi coupé après un premier événement laissait « Envoi de la photo… » à l'écran
  // pendant toute la relecture de la reprise (lib/spot-identify.ts, recoverSearch : 6 s hors ligne, jusqu'à 36 s).
  const cuts: [string, (xhr: FakeXhr, controller: AbortController) => void][] = [
    ["coupure du réseau", (xhr) => xhr.fail("The network connection was lost.")],
    ["délai du système", (xhr) => xhr.fail("The request timed out.", "timeout")],
    ["réponse en erreur (502)", (xhr) => xhr.respond(502, "<html>Bad Gateway</html>", "content-type: text/html\r\n")],
    ["« Annuler »", (_xhr, controller) => controller.abort()],
  ];
  async function cutAfter(loaded: number, cut: (xhr: FakeXhr, controller: AbortController) => void): Promise<{ since: number; before: string; error: unknown }> {
    const since = currentUploadRun();
    const controller = new AbortController();
    const run = runSearch("s1", { crop: null, imageUri: "file:///photo.jpg" }, controller.signal).catch((error: unknown) => error);
    const xhr = await sentXhr();
    xhr.progress(loaded, 500_000);
    const before = uploadStepSince(since);
    cut(xhr, controller);
    return { since, before, error: await run };
  }

  it("refusé : « Envoi de la photo… » qui reste après un envoi coupé avant la fin — l'étape revient à « none » pendant la relecture", async () => {
    for (const [name, cut] of cuts) {
      FakeXhr.all = [];
      const { since, before, error } = await cutAfter(1_000, cut);
      expect(before, name).toBe("sending");
      expect(uploadStepSince(since), name).toBe("none");
      expect(currentUploadStep(), name).toBe("none");
      if (name !== "« Annuler »") expect(launchOutcomeUnknown(error), name).toBe(true);
    }
  });

  it("permis : « Photo envoyée » atteint, puis la réponse manque ou est en erreur — l'étape reste « sent » (le serveur a la photo)", async () => {
    for (const [name, cut] of cuts) {
      FakeXhr.all = [];
      const { since, before, error } = await cutAfter(500_000, cut);
      expect(before, name).toBe("sent");
      expect(uploadStepSince(since), name).toBe("sent");
      if (name !== "« Annuler »") expect(launchOutcomeUnknown(error), name).toBe(true);
    }
  });
});

describe("fetchWithUploadSteps, seul (faux XMLHttpRequest et ports injectés)", () => {
  const ports = (overrides: Partial<UploadPorts> = {}): UploadPorts => ({
    createXhr: () => new FakeXhr() as unknown as XMLHttpRequest,
    encode: async (body) => ({ body: body as XMLHttpRequestBodyInit, contentType: null }),
    networkError: (description) => new Error(`fetch failed: ${description}`),
    abortError: () => new Error("fetch failed: The operation was aborted."),
    ...overrides,
  });
  const watch = () => ({ onSending: vi.fn(), onUploaded: vi.fn(), onFailed: vi.fn() });

  it("la réponse : une Response au statut, au corps et aux en-têtes du serveur ; une réponse 4xx n'est pas une erreur ici (authorizedFetch en fait l'ApiError)", async () => {
    const pending = fetchWithUploadSteps("https://api.exemple.test/x", { method: "POST", headers: { Authorization: "Bearer t" }, body: "corps" }, watch(), ports());
    await flush();
    last().respond(404, { error: "not_found", message: "?" });
    const response = await pending;
    expect(response.status).toBe(404);
    expect(response.ok).toBe(false);
    expect(response.headers.get("x-exemple")).toBe("1");
    expect(await response.json()).toEqual({ error: "not_found", message: "?" });
    expect(last().headers).toEqual({ authorization: "Bearer t" });
  });

  it("le corps est écrit d'abord (son erreur remonte telle quelle, comme dans fetch), puis l'abandon déjà demandé est vu", async () => {
    const unreadable = new Error("File not found");
    await expect(fetchWithUploadSteps("u", { body: "x" }, watch(), ports({ encode: async () => Promise.reject(unreadable) }))).rejects.toBe(unreadable);
    const order: string[] = [];
    const controller = new AbortController();
    const encode: UploadPorts["encode"] = async () => {
      order.push("encode");
      controller.abort();
      return { body: null, contentType: null };
    };
    await expect(fetchWithUploadSteps("u", { signal: controller.signal }, watch(), ports({ encode }))).rejects.toThrow("aborted");
    expect(order).toEqual(["encode"]);
    expect(FakeXhr.all).toHaveLength(0);
  });

  it("React Native : abandonnée avant que le natif ait rendu son numéro, la requête native est annulée dès qu'il arrive", async () => {
    const controller = new AbortController();
    const pending = fetchWithUploadSteps("u", { method: "POST", signal: controller.signal }, watch(), ports()).catch((error: unknown) => error);
    await flush();
    const xhr = last();
    controller.abort();
    await pending;
    expect(FakeXhr.nativeAborts).toEqual([]);
    xhr.nativeCreated(7);
    expect(FakeXhr.nativeAborts).toEqual([7]);
  });

  it("permis : le numéro arrivé sans abandon, rien n'est annulé", async () => {
    const pending = fetchWithUploadSteps("u", { method: "POST" }, watch(), ports());
    await flush();
    last().nativeCreated(8);
    last().respond(200, {});
    await pending;
    expect(FakeXhr.nativeAborts).toEqual([]);
  });

  it("le type du corps donné par la plateforme remplace celui de l'appelant (comme le fetch d'Expo) ; sans lui, celui de l'appelant reste", async () => {
    let pending = fetchWithUploadSteps("u", { headers: { "Content-Type": "application/json" } }, watch(), ports({ encode: async () => ({ body: null, contentType: "multipart/form-data; boundary=b" }) }));
    await flush();
    expect(last().headers).toEqual({ "content-type": "multipart/form-data; boundary=b" });
    last().respond(200, {});
    await pending;
    pending = fetchWithUploadSteps("u", { headers: { "Content-Type": "application/json" } }, watch(), ports());
    await flush();
    expect(last().headers).toEqual({ "content-type": "application/json" });
    last().respond(200, {});
    await pending;
  });

  it("une réponse sans statut HTTP (0) est une coupure, comme pour fetch", async () => {
    const pending = fetchWithUploadSteps("u", {}, watch(), ports()).catch((error: unknown) => error);
    await flush();
    last().respond(0, "");
    expect(isNetworkError(await pending)).toBe(true);
  });

  it("chaque signal au plus une fois : « onSending » au premier événement partiel, « onUploaded » au premier complet", async () => {
    const w = watch();
    const pending = fetchWithUploadSteps("u", {}, w, ports());
    await flush();
    const xhr = last();
    xhr.progress(1, 10);
    xhr.progress(5, 10);
    expect(w.onSending).toHaveBeenCalledTimes(1);
    expect(w.onUploaded).not.toHaveBeenCalled();
    xhr.progress(10, 10);
    xhr.progress(10, 10);
    xhr.progress(7, 10);
    expect(w.onUploaded).toHaveBeenCalledTimes(1);
    expect(w.onSending).toHaveBeenCalledTimes(1);
    xhr.respond(200, {});
    await pending;
  });

  it("après la réponse, plus rien n'est signalé ; un écran qui lève une erreur ne casse jamais la recherche", async () => {
    const w = { onSending: vi.fn(() => { throw new Error("écran"); }), onUploaded: vi.fn(), onFailed: vi.fn() };
    const pending = fetchWithUploadSteps("u", {}, w, ports());
    await flush();
    const xhr = last();
    xhr.progress(1, 10);
    xhr.respond(200, {});
    await expect(pending).resolves.toBeInstanceOf(Response);
    xhr.progress(10, 10);
    expect(w.onSending).toHaveBeenCalledTimes(1);
    expect(w.onUploaded).not.toHaveBeenCalled();
    // Une réponse réussie n'est pas un échec de l'envoi.
    expect(w.onFailed).not.toHaveBeenCalled();
  });

  it("« onFailed » une fois, à la fin sans réponse réussie et avant « onUploaded » ; refusé : après « onUploaded », ou après une réponse réussie", async () => {
    const failed = watch();
    let pending = fetchWithUploadSteps("u", {}, failed, ports()).catch(() => {});
    await flush();
    last().progress(1, 10);
    last().fail("The network connection was lost.");
    last().fail("The network connection was lost.");
    await pending;
    expect(failed.onFailed).toHaveBeenCalledTimes(1);
    const sent = watch();
    pending = fetchWithUploadSteps("u", {}, sent, ports()).catch(() => {});
    await flush();
    last().progress(10, 10);
    last().respond(502, "");
    await pending;
    expect(sent.onUploaded).toHaveBeenCalledTimes(1);
    expect(sent.onFailed).not.toHaveBeenCalled();
    const answered = watch();
    pending = fetchWithUploadSteps("u", {}, answered, ports()).catch(() => {});
    await flush();
    last().progress(1, 10);
    last().respond(200, {});
    await pending;
    expect(answered.onFailed).not.toHaveBeenCalled();
  });

  it("le site : TypeError quand le réseau manque, AbortError à l'abandon, le FormData envoyé tel quel", async () => {
    expect(webPorts.networkError("")).toBeInstanceOf(TypeError);
    expect(isNetworkError(webPorts.networkError(""))).toBe(true);
    expect(webPorts.abortError()).toMatchObject({ name: "AbortError" });
    const form = new FormData();
    expect(await webPorts.encode(form)).toEqual({ body: form, contentType: null });
  });
});

describe("le fichier de l'iPhone : le corps et les erreurs du fetch d'Expo (source)", () => {
  const require = createRequire(import.meta.url);
  const body = read("src/lib/upload-body.ts");

  it("le corps : la fonction même que le fetch d'Expo appelle pour un FormData, et le même en-tête", () => {
    const requestUtils = readFileSync(require.resolve("expo/src/winter/fetch/RequestUtils.ts"), "utf8");
    expect(requestUtils).toContain("import { convertFormDataAsync } from './convertFormData';");
    expect(requestUtils).toContain("const { body: result, boundary } = await convertFormDataAsync(body);");
    expect(requestUtils).toContain("[['Content-Type', `multipart/form-data; boundary=${boundary}`]]");
    expect(readFileSync(require.resolve("expo/src/winter/fetch/convertFormData.ts"), "utf8")).toContain("export async function convertFormDataAsync(");
    expect(body).toContain('require("expo/src/winter/fetch/convertFormData")');
    expect(body).toContain("contentType: `multipart/form-data; boundary=${boundary}`");
    // Lu à la demande seulement : jamais au chargement du module.
    expect(body.indexOf('require("expo/src/winter/fetch/convertFormData")')).toBeGreaterThan(body.indexOf("function convertFormData()"));
  });

  it("les erreurs : « fetch failed: » et la description d'iOS (FetchError d'Expo), reconnues comme une coupure", () => {
    expect(body).toContain("networkError: (description) => new Error(`fetch failed: ${description}`)");
    expect(body).toContain('abortError: () => new Error("fetch failed: The operation was aborted.")');
    const fetchSource = readFileSync(require.resolve("expo/src/winter/fetch/fetch.ts"), "utf8");
    expect(fetchSource).toContain("throw new FetchError('The operation was aborted.', { cause: signal.reason });");
  });

  it("le XMLHttpRequest de React Native : progression de l'envoi sur `upload`, sans événement « load » sur `upload` ; le texte d'une erreur dans responseText", () => {
    const xhr = readFileSync(require.resolve("react-native/Libraries/Network/XMLHttpRequest.js"), "utf8");
    expect(xhr).toContain("__didUploadProgress(");
    expect(xhr).toMatch(/dispatchTrustedEvent\(\s*this\.upload,\s*new ProgressEvent\('progress', \{/);
    expect(xhr).toContain("RCTNetworking.addListener('didSendNetworkData', args =>");
    expect(xhr).not.toMatch(/dispatchTrustedEvent\(\s*this\.upload,\s*new (ProgressEvent|Event)\('load'/);
    expect(xhr).toContain("this.__didCreateRequest.bind(this),");
    expect(xhr).toContain("if (this._requestId) {\n      RCTNetworking.abortRequest(this._requestId);");
    expect(xhr).toMatch(/if \(error\) \{\s+if \(this\._responseType === '' \|\| this\._responseType === 'text'\) \{\s+this\._response = error;/);
  });
});
