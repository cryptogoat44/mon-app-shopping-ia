import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Build 11, erreurs et hors ligne (croquis 35 « Hors ligne, un seul message », validé par le fondateur le 16 décembre
// 2026 : « Croquis 34 à 38 validés » ; approfondir/erreurs.md) : UNE capsule « Pas de connexion · Réessayer » /
// « Spotto se réveille… » pour toute l'app, nourrie par chaque appel ; une seule façon de dire un échec (jamais de
// texte technique) ; une session finie expliquée, l'e-mail rempli ; les écrans relus au retour dans l'app.
vi.hoisted(() => {
  process.env.EXPO_PUBLIC_API_URL = "https://api.exemple.test";
});
vi.mock("../src/lib/supabase", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { access_token: "jeton-factice" } } }) } } }));
vi.mock("../src/lib/image-file", () => ({ imageFileFromUri: vi.fn() }));

import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import { setActiveLocale } from "../src/i18n";
import { ApiError, memberErrorBody, NoSessionError } from "../src/lib/api-error";
import { connectivity, createConnectivity, OFFLINE_PROBE_DELAYS_MS, WAKING_AFTER_MS, AWAKE_PROBE_MS, PROBE_TIMEOUT_MS, type ConnectivityClock, type ProbeResult } from "../src/lib/connectivity";
import { errorKind, errorMessage, loadErrorMessage } from "../src/lib/load-error";
import { AttemptTimeoutError } from "../src/lib/retry";
import { RESUME_REFRESH_AFTER_MS, resumeRefreshDue } from "../src/lib/resume-refresh";
import { landedMessage, LOST_REPLY_CLOCK_MARGIN_MS } from "../src/lib/lost-reply";
import { authErrorKey, translateAuthError } from "../src/lib/auth-errors";
import { prepareFailureKind } from "../src/lib/spot-flow";
import { failureCorrections } from "../src/lib/spot-corrections";
import { __setSessionCheck, confirmSessionRejected, noteSessionEnded, onSessionRejected, reportUnauthorized, sessionEndedNoticePending, takeSessionEndedNotice } from "../src/lib/session-expiry";
import { rememberedEmail, forgetEmail } from "../src/lib/remembered-email";
import { fetchMyProfile } from "../src/lib/api";

const SRC = join(__dirname, "../src");
const read = (path: string) => readFileSync(join(SRC, path), "utf8");
const plain = (text: string) => text.replace(/[  ]/g, " ");

/** Une horloge à la main : les minuteurs ne partent que quand le test avance le temps. */
function manualClock() {
  let now = 0;
  let next = 1;
  const timers = new Map<number, { at: number; run: () => void }>();
  const clock: ConnectivityClock = {
    setTimeout: (run, ms) => {
      const id = next++;
      timers.set(id, { at: now + ms, run });
      return id;
    },
    clearTimeout: (id) => {
      timers.delete(id as number);
    },
  };
  async function advance(ms: number) {
    const end = now + ms;
    for (;;) {
      const due = [...timers.entries()].filter(([, timer]) => timer.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      timers.delete(due[0]);
      now = due[1].at;
      due[1].run();
      await flush();
    }
    now = end;
    await flush();
  }
  return { clock, advance, pending: () => timers.size };
}

const flush = async () => {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
};

/** Une sonde pilotée : chaque appel attend la réponse que le test lui donne. */
function controlledProbe() {
  const calls: { resolve: (result: ProbeResult) => void; signal: AbortSignal }[] = [];
  const probe = (signal: AbortSignal) =>
    new Promise<ProbeResult>((resolve) => {
      calls.push({ resolve, signal });
    });
  return { probe, calls };
}

describe("la capsule « Pas de connexion » : un seul état pour toute l'app (lib/connectivity.ts)", () => {
  it("un appel raté est d'abord vérifié par la sonde : réseau qui hoquette, rien ; vraiment coupé, « offline »", async () => {
    const { clock } = manualClock();
    const store = createConnectivity(clock);
    const { probe, calls } = controlledProbe();
    store.start(probe);
    store.networkFailed();
    expect(calls).toHaveLength(1);
    expect(store.state()).toBe("online");
    calls[0]!.resolve("answered");
    await flush();
    expect(store.state()).toBe("online");
    store.networkFailed();
    calls[1]!.resolve("unreachable");
    await flush();
    expect(store.state()).toBe("offline");
  });

  it("hors ligne : la sonde repasse à 3, 6, 12, 24 puis toutes les 30 s ; la première réponse la fait partir et les écrans se relisent", async () => {
    const { clock, advance } = manualClock();
    const store = createConnectivity(clock);
    const { probe, calls } = controlledProbe();
    store.start(probe);
    const recovered = vi.fn();
    store.onRecovered(recovered);
    store.browserOffline();
    expect(store.state()).toBe("offline");
    expect(OFFLINE_PROBE_DELAYS_MS).toEqual([3_000, 6_000, 12_000, 24_000, 30_000]);
    const seen: number[] = [];
    let elapsed = 0;
    for (const delay of [3_000, 6_000, 12_000, 24_000, 30_000, 30_000]) {
      await advance(delay - 1);
      expect(calls).toHaveLength(seen.length);
      await advance(1);
      elapsed += delay;
      seen.push(elapsed);
      expect(calls).toHaveLength(seen.length);
      calls.at(-1)!.resolve("unreachable");
      await flush();
    }
    expect(store.state()).toBe("offline");
    expect(recovered).not.toHaveBeenCalled();
    // N'importe quelle réponse (un autre appel de l'app) : de nouveau en ligne, plus de sonde.
    store.reached();
    expect(store.state()).toBe("online");
    expect(recovered).toHaveBeenCalledTimes(1);
    await advance(60_000);
    expect(calls).toHaveLength(seen.length);
  });

  it("« Réessayer », le retour dans l'app : la sonde passe tout de suite, la capsule tourne pendant ce temps", async () => {
    const { clock } = manualClock();
    const store = createConnectivity(clock);
    const { probe, calls } = controlledProbe();
    store.start(probe);
    store.browserOffline();
    store.retryNow();
    expect(calls).toHaveLength(1);
    expect(store.checking()).toBe(true);
    calls[0]!.resolve("answered");
    await flush();
    expect(store.checking()).toBe(false);
    expect(store.state()).toBe("online");
    // En ligne : « Réessayer » ne lance rien.
    store.retryNow();
    expect(calls).toHaveLength(1);
  });

  it("une sonde restée sans réponse 10 s : pas de réseau (réseau « connecté » qui ne passe rien)", async () => {
    const { clock, advance } = manualClock();
    const store = createConnectivity(clock);
    const { probe, calls } = controlledProbe();
    store.start(probe);
    store.networkFailed();
    await advance(PROBE_TIMEOUT_MS);
    expect(calls[0]!.signal.aborted).toBe(true);
    expect(store.state()).toBe("offline");
  });

  it("« Spotto se réveille… » : un appel attendu depuis plus de 6 s, et la sonde lente aussi ; parti avec la réponse", async () => {
    const { clock, advance } = manualClock();
    const store = createConnectivity(clock);
    const { probe, calls } = controlledProbe();
    store.start(probe);
    const done = store.waitStarted();
    await advance(WAKING_AFTER_MS - 1);
    expect(calls).toHaveLength(0);
    await advance(1);
    expect(calls).toHaveLength(1);
    expect(store.state()).toBe("online");
    await advance(AWAKE_PROBE_MS);
    expect(store.state()).toBe("waking");
    // La réponse arrive (le serveur est réveillé) : la capsule part.
    store.reached();
    done();
    expect(store.state()).toBe("online");
  });

  it("serveur éveillé mais occupé (recherche par les mots, boutiques) : la sonde répond vite, rien n'est dit", async () => {
    const { clock, advance } = manualClock();
    const store = createConnectivity(clock);
    const { probe, calls } = controlledProbe();
    store.start(probe);
    store.waitStarted();
    await advance(WAKING_AFTER_MS);
    calls[0]!.resolve("answered");
    await flush();
    await advance(AWAKE_PROBE_MS);
    expect(store.state()).toBe("online");
    // Une autre réponse arrivée depuis son départ : la sonde n'est même pas lancée.
    const { probe: probe2, calls: calls2 } = controlledProbe();
    const other = createConnectivity(clock);
    other.start(probe2);
    other.waitStarted();
    other.reached();
    await advance(WAKING_AFTER_MS);
    expect(calls2).toHaveLength(0);
  });

  it("appel abandonné pendant le réveil (« Annuler ») : plus rien d'attendu, la capsule part", async () => {
    const { clock, advance } = manualClock();
    const store = createConnectivity(clock);
    const { probe } = controlledProbe();
    store.start(probe);
    const done = store.waitStarted();
    await advance(WAKING_AFTER_MS + AWAKE_PROBE_MS);
    expect(store.state()).toBe("waking");
    done();
    expect(store.state()).toBe("online");
  });

  it("sans la capsule (tests, avant le lancement) : ni sonde ni minuteur ; l'état suit seulement les appels", async () => {
    const { clock, pending } = manualClock();
    const store = createConnectivity(clock);
    store.waitStarted();
    expect(pending()).toBe(0);
    store.networkFailed();
    expect(store.state()).toBe("offline");
    expect(pending()).toBe(0);
    store.reached();
    expect(store.state()).toBe("online");
  });
});

describe("authorizedFetch nourrit la capsule ; aucun texte technique dans une erreur", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    connectivity.reached();
  });

  it("réseau coupé : « offline » ; une réponse, même en erreur : en ligne", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("fetch failed: The Internet connection appears to be offline."))));
    await expect(fetchMyProfile()).rejects.toThrow(/fetch failed/);
    expect(connectivity.state()).toBe("offline");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>502</html>", { status: 502 })));
    const error = await fetchMyProfile().catch((e: unknown) => e);
    expect(connectivity.state()).toBe("online");
    // Page illisible d'un déploiement : jamais « Erreur inconnue », la phrase de l'app.
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).message).toBe(fr.common.serverDown);
    expect((error as ApiError).body.error).toBe("unknown");
  });

  it("abandonné par la personne (ou un délai de l'app) : rien à dire du réseau", async () => {
    const controller = new AbortController();
    controller.abort();
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("fetch failed: cancelled"))));
    await expect(fetchMyProfile(controller.signal)).rejects.toThrow();
    expect(connectivity.state()).toBe("online");
  });

  it("le code du serveur gardé ; « Jeton… », « Requête invalide. », l'erreur interne : la phrase de l'app", () => {
    setActiveLocale("fr");
    expect(memberErrorBody(401, { error: "unauthorized", message: "Jeton d'authentification invalide ou expiré." })).toEqual({ error: "unauthorized", message: fr.common.sessionEnded });
    expect(memberErrorBody(400, { error: "invalid_request", message: "Requête invalide." })).toEqual({ error: "invalid_request", message: fr.common.genericError });
    expect(memberErrorBody(500, { error: "internal_error", message: "Une erreur est survenue, réessayez." })).toEqual({ error: "internal_error", message: fr.common.genericError });
    expect(memberErrorBody(503, null)).toEqual({ error: "unknown", message: fr.common.serverDown });
    expect(memberErrorBody(413, null)).toEqual({ error: "unknown", message: fr.common.unknownServerError });
    expect(memberErrorBody(404, { error: "player_off" } as never)).toEqual({ error: "player_off", message: fr.common.unknownServerError });
    // Une phrase du serveur qui parle au membre : gardée telle quelle.
    const taken = { error: "username_taken", message: "Ce nom d'utilisateur est déjà pris." };
    expect(memberErrorBody(409, taken)).toBe(taken);
    setActiveLocale("en");
    expect(memberErrorBody(400, { error: "invalid_request", message: "Invalid request." }).message).toBe(en.common.genericError);
    setActiveLocale("fr");
  });

  it("le code : authorizedFetch compte chaque réponse et chaque coupure, un 401 part vers la session, une photo n'est pas « attendue »", () => {
    const api = read("lib/api.ts");
    expect(api).toContain("const waited = isFormData || upload ? null : connectivity.waitStarted();");
    expect(api).toContain("if (!signal?.aborted && isNetworkError(error)) connectivity.networkFailed();");
    expect(api).toContain("if (response.status === 401) reportUnauthorized();");
    expect(api).toContain("throw new NoSessionError();");
    expect(api).not.toContain('throw new Error("Aucune session active');
    // La lecture du build minimal (sans compte) la renseigne aussi, et sert de sonde.
    const version = api.slice(api.indexOf("export async function fetchAppVersionInfo"), api.indexOf("export async function fetchMyProfile"));
    expect(version).toContain("connectivity.networkFailed();");
    expect(version).toContain("connectivity.reached();");
    expect(version).toContain("export async function probeServer(signal: AbortSignal): Promise<ProbeResult>");
    // Les appels de Supabase (connexion, renouvellement du jeton) aussi.
    expect(read("lib/supabase.ts")).toContain("global: { fetch: reportingFetch }");
  });
});

describe("une seule façon de dire un échec (lib/load-error.ts)", () => {
  beforeEach(() => setActiveLocale("fr"));

  it("hors ligne reconnu sur iPhone (expo/fetch) comme sur le site", () => {
    expect(errorKind(new Error("fetch failed: The Internet connection appears to be offline."))).toBe("offline");
    expect(errorKind(new TypeError("Failed to fetch"))).toBe("offline");
    expect(loadErrorMessage(new Error("fetch failed: La connexion Internet semble être hors ligne."), "Repli")).toBe(fr.common.offline);
  });

  it("lent, session finie, page illisible, limite, refus : chacun sa phrase ; le reste : la phrase de l'écran", () => {
    expect(errorMessage(new AttemptTimeoutError(15_000), "Repli")).toBe(fr.common.slow);
    expect(errorMessage(new NoSessionError(), "Repli")).toBe(fr.common.sessionEnded);
    expect(errorMessage(new SyntaxError("Unexpected token <"), "Repli")).toBe(fr.common.serverDown);
    expect(errorKind(new ApiError(429, { error: "rate_limited", message: "Trop de tentatives." }))).toBe("limited");
    expect(errorMessage(new ApiError(404, { error: "not_found", message: "Envie introuvable." }), "Repli")).toBe("Envie introuvable.");
    expect(errorMessage(new Error("autre"), "Repli")).toBe("Repli");
  });

  it("les phrases, FR et EN, en « vous », avec une suite à donner ; jamais « Jeton » ni « Requête invalide »", () => {
    expect(plain(fr.common.slow)).toBe("Spotto met du temps à répondre. Réessayez.");
    expect(plain(fr.common.serverDown)).toBe("Spotto ne répond pas pour le moment. Réessayez dans un instant.");
    expect(fr.common.sessionEnded).toBe("Votre session a pris fin. Reconnectez-vous.");
    expect(en.common.sessionEnded).toBe("Your session has ended. Sign in again.");
    expect(plain(en.common.serverDown)).toBe("Spotto isn't responding right now. Try again in a moment.");
    for (const text of [fr.common.slow, fr.common.serverDown, fr.common.sessionEnded, fr.common.loadMoreError, fr.result.offlineTip, fr.connection.offlineBody]) {
      expect(text).not.toMatch(/\btu\b|\bton\b|Jeton|Requête invalide|Erreur inconnue/);
    }
  });

  it("connexion, inscription, mot de passe oublié hors ligne : « Connexion impossible », plus « Une erreur est survenue »", () => {
    for (const message of ["fetch failed: The Internet connection appears to be offline.", "Failed to fetch", "Load failed", "NetworkError when attempting to fetch resource.", "Network request failed"]) {
      expect(authErrorKey(message), message).toBe("network");
    }
    expect(translateAuthError("Failed to fetch")).toBe(fr.auth.errors.network);
    expect(authErrorKey("Invalid login credentials")).toBe("invalidCredentials");
  });

  it("Spotter : la préparation hors ligne sur iPhone dit le réseau ; la recherche partie hors ligne n'accuse pas le service", () => {
    expect(prepareFailureKind(new Error("fetch failed: The request timed out."))).toBe("network");
    expect(prepareFailureKind(new Error("autre"))).toBe("other");
    expect(failureCorrections("offline", { hasDraft: true, hasVideo: false, fromLink: false })).toEqual(["retry", "reframe"]);
    const identify = read("lib/spot-identify.ts");
    const reason = identify.slice(identify.indexOf("function failReasonOf("), identify.indexOf("function failureOf("));
    expect(reason.indexOf('if (isNetworkError(error)) return "offline";')).toBeGreaterThan(-1);
    expect(reason.indexOf('if (isNetworkError(error)) return "offline";')).toBeLessThan(reason.indexOf("reportUnexpectedError(error"));
    expect(read("app/(app)/spot/result.tsx")).toContain("offline: [t.result.offlineTitle, t.result.offlineTip],");
    expect(fr.result.offlineTitle).toBe("Pas de connexion internet");
    expect(en.result.offlineTitle).toBe("No internet connection");
  });
});

describe("session finie : expliquée, l'e-mail rempli, rien ne reste ouvert (lib/session-expiry.ts)", () => {
  afterEach(() => {
    __setSessionCheck(null);
    forgetEmail();
  });

  it("un 401 : UNE question à Supabase, même pour plusieurs refus à la fois ; confirmé, la session se ferme", async () => {
    let answer: (rejected: boolean) => void = () => {};
    const ask = vi.fn(() => new Promise<boolean>((resolve) => (answer = resolve)));
    __setSessionCheck(ask);
    const close = vi.fn();
    onSessionRejected(close);
    reportUnauthorized();
    reportUnauthorized();
    const shared = confirmSessionRejected();
    expect(ask).toHaveBeenCalledTimes(1);
    answer(true);
    expect(await shared).toBe(true);
    await flush();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("Supabase dit que la session est valable (coupure passagère) : on ne ferme rien", async () => {
    __setSessionCheck(async () => false);
    const close = vi.fn();
    onSessionRejected(close);
    reportUnauthorized();
    await flush();
    expect(close).not.toHaveBeenCalled();
  });

  it("la connexion le dit une fois, avec l'e-mail déjà rempli", () => {
    noteSessionEnded("louise@example.com");
    expect(sessionEndedNoticePending()).toBe(true);
    expect(rememberedEmail()).toBe("louise@example.com");
    expect(takeSessionEndedNotice()).toBe(true);
    expect(takeSessionEndedNotice()).toBe(false);
  });

  it("le code : auth-context s'inscrit, note une fin non choisie, et se déconnecte même hors ligne", () => {
    const auth = read("lib/auth-context.tsx");
    expect(auth).toContain('if (event === "SIGNED_OUT" && !signOutChosenRef.current) noteSessionEnded(emailRef.current);');
    expect(auth).toContain("onSessionRejected(async () => {");
    expect(auth).toContain("const rejected = await confirmSessionRejected();");
    expect(auth).toContain("if (error) await removeLocalSession();");
    const welcome = read("app/bienvenue.tsx");
    expect(welcome).toContain('if (sessionEndedNoticePending()) router.push("/sign-in");');
    const signIn = read("app/sign-in.tsx");
    expect(signIn).toContain("const [sessionEnded] = useState(takeSessionEndedNotice);");
    expect(signIn).toContain("{t.common.sessionEnded}");
  });
});

describe("relire au retour, garder ce qui est affiché", () => {
  it("retour dans l'app après 5 min ou plus : relu ; moins : rien", () => {
    expect(RESUME_REFRESH_AFTER_MS).toBe(300_000);
    expect(resumeRefreshDue(0, 299_999)).toBe(false);
    expect(resumeRefreshDue(0, 300_000)).toBe(true);
    expect(resumeRefreshDue(null, 10_000_000)).toBe(false);
  });

  it("les onglets, les pastilles, Spotter et les messages se relisent au retour et quand la connexion revient", () => {
    for (const file of ["app/(app)/(tabs)/feed/index.tsx", "app/(app)/(tabs)/activite.tsx", "app/(app)/(tabs)/profile/index.tsx", "app/(app)/(tabs)/_layout.tsx", "app/(app)/(tabs)/messages.tsx", "lib/use-search-history.ts"]) {
      expect(read(file), file).toContain("useResumeRefresh(");
    }
    expect(read("lib/use-resume-refresh.ts")).toContain("connectivity.onRecovered(trigger)");
  });

  it("une relecture ratée ne remplace plus une conversation ni une envie déjà affichées", () => {
    for (const file of ["app/(app)/conversation.tsx", "app/(app)/envie.tsx"]) {
      expect(read(file), file).toContain('else setState((current) => (current === "ready" ? current : "error"));');
    }
    // La liste des messages : plus de ligne rouge à chaque relecture ratée (toutes les 5 s).
    expect(read("app/(app)/(tabs)/messages.tsx")).toContain("if (!shownRef.current) setError(loadErrorMessage(e, t.messages.loadError));");
  });

  it("la suite d'une liste qui ne vient pas : « La suite n'a pas pu être chargée. Réessayez. » et « Réessayer »", () => {
    expect(fr.common.loadMoreError).toBe("La suite n'a pas pu être chargée. Réessayez.");
    expect(en.common.loadMoreError).toBe("Couldn't load more. Try again.");
    const feed = read("app/(app)/(tabs)/feed/index.tsx");
    expect(feed).toContain('<EmptyState variant="error" message={moreError} onRetry={() => handleLoadMore(true)} />');
    expect(feed).toContain('<EmptyState variant="error" message={forYouMoreError} onRetry={() => handleForYouMore(true)} />');
    expect(feed).not.toContain("silencieux : re-scroller");
    expect(read("app/(app)/(tabs)/profile/index.tsx")).toContain('<EmptyState variant="error" message={vaultMoreError} onRetry={() => handleLoadMoreVault(true)} />');
    expect(read("app/(app)/profil.tsx")).toContain("<LoadFailure message={moreError} onRetry={() => void handleLoadMore(true)} />");
    // Le Fil, premier chargement raté : l'état d'erreur commun avec « Réessayer ».
    expect(feed).toContain("<LoadFailure message={error} onRetry={retryFollowing} />");
  });

  it("message renvoyé après une réponse perdue : déjà arrivé, il ne part pas deux fois", () => {
    const at = Date.parse("2026-12-16T10:00:00Z");
    const mine = (text: string, createdAt: string, extra = {}) => ({ id: createdAt, mine: true, text, wish: null, createdAt, ...extra });
    const messages = [mine("Bonjour", "2026-12-16T09:00:00Z"), { ...mine("Salut", "2026-12-16T10:00:01Z"), mine: false }, mine("On se voit ?", "2026-12-16T10:00:02Z")];
    expect(landedMessage(messages, { text: "On se voit ?", startedAt: at })?.createdAt).toBe("2026-12-16T10:00:02Z");
    expect(landedMessage(messages, { text: "Salut", startedAt: at })).toBeNull();
    // Le même texte envoyé bien avant : un autre message.
    expect(landedMessage(messages, { text: "Bonjour", startedAt: at })).toBeNull();
    expect(LOST_REPLY_CLOCK_MARGIN_MS).toBe(120_000);
    // 1er janvier 2027 (essai du build 16) : la file des messages qui partent s'en charge (lib/outbox.ts, tests/messages-qui-partent.test.ts) ; l'écran lui
    // donne de quoi relire la conversation avant de renvoyer.
    expect(read("lib/outbox.ts")).toContain("const message = landedMessage(");
    const conversation = read("app/(app)/conversation.tsx");
    expect(conversation).toContain("return conversationId ? (await fetchConversation(conversationId)).messages : [];");
    expect(conversation).toContain('uncertain: kind === "offline" || kind === "slow",');
  });
});

describe("la capsule à l'écran (croquis 35)", () => {
  const capsule = read("components/connection-capsule.tsx");
  const root = read("app/_layout.tsx");

  it("montée UNE fois, à la racine, la sonde branchée dès le lancement", () => {
    expect(root.match(/<ConnectionCapsule \/>/g)).toHaveLength(1);
    expect(root.match(/<ConnectivityWatch \/>/g)).toHaveLength(1);
    const elsewhere = ["app/(app)/_layout.tsx", "app/(app)/(tabs)/_layout.tsx", "app/(app)/(tabs)/messages.tsx"].filter((file) => read(file).includes("ConnectionCapsule"));
    expect(elsewhere).toEqual([]);
  });

  // Simulateur du fondateur sur 5e8f1b9 (26 décembre 2026) : elle couvrait les titres de la connexion et de l'inscription.
  it("la même place partout ; connexion et inscription : dans la barre du haut, sans couvrir le titre ni « ‹ »", () => {
    expect(capsule).toContain('const IN_BAR_ON = new Set(["/sign-in", "/sign-up", "/mot-de-passe-oublie", "/nouveau-mot-de-passe"]);');
    for (const path of ["sign-in", "sign-up", "mot-de-passe-oublie", "nouveau-mot-de-passe"]) expect(read(`app/${path}.tsx`), path).toContain("onBack={");
    expect(capsule).toContain("const inBar = IN_BAR_ON.has(pathname) && fontScale < ACCESSIBILITY_TEXT_SCALE_FROM;");
    expect(capsule).toContain("inBar: { left: IN_BAR_SIDE, right: IN_BAR_SIDE },");
    expect(capsule).toContain("const IN_BAR_SIDE = size.touchTarget + space.sm;");
  });

  it("« Pas de connexion Réessayer » qui se touche ; « Spotto se réveille… » avec sa roue ; sans verre (R15), jetons seulement", () => {
    // Nouveau look : plus de « · » entre les deux ; une espace large, « Réessayer » en demi-gras.
    expect(capsule).toContain("{`${t.connectivity.offline}\\u2002`}");
    expect(capsule).toContain("action: { fontWeight: weight.semibold },");
    expect(capsule).toContain("<Text style={styles.action}>{t.connectivity.retry}</Text>");
    expect(capsule).toContain("onPress={() => connectivity.retryNow()}");
    expect(capsule).toContain("{t.connectivity.waking}");
    expect(capsule).not.toMatch(/GlassView|expo-glass-effect|#[0-9A-Fa-f]{3,8}\b|rgba\(/);
    expect(capsule).toContain('accessibilityRole="button"');
    expect(capsule).toContain("AccessibilityInfo.announceForAccessibility(text)");
    expect(plain(fr.connectivity.waking)).toBe("Spotto se réveille…");
    expect(fr.connectivity.offline).toBe("Pas de connexion");
    expect(fr.connectivity.retry).toBe("Réessayer");
    expect(en.connectivity.offline).toBe("No connection");
  });

  it("au démarrage hors ligne : « Pas de connexion internet » et « Réessayer » tout de suite, réessayé seul au retour du réseau", () => {
    const screen = read("app/connexion.tsx");
    expect(screen).toContain('<ConnectingNotice state={offline ? "offline" : failed ? "failed" : "waking"} />');
    expect(screen).toContain("useEffect(() => connectivity.onRecovered(retryProfile), [retryProfile]);");
    expect(read("lib/auth-context.tsx")).toContain("setProfileOffline(isNetworkError(error));");
    expect(fr.connection.offlineTitle).toBe("Pas de connexion internet");
  });
});
