import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { AuthApiError, AuthRefreshDiscardedError, AuthRetryableFetchError, AuthSessionMissingError, type Session } from "@supabase/supabase-js";

// Vitesse (31 décembre 2026) : l'app rouverte plus d'une heure après (jeton de connexion périmé) s'ouvre tout de suite avec la
// session enregistrée et le profil gardé ; le jeton se renouvelle derrière. Mesuré avant : 1,2 s au lieu de 0,8 s ; 3,9 s quand le
// service de connexion met 3 s ; sans réseau, 26 s puis « Créer un compte », profil gardé effacé. D'abord la règle seule, puis
// avec la VRAIE bibliothèque (GoTrueClient) et les vrais lib/supabase.ts et lib/api.ts : seuls le réseau, le rangement du
// téléphone et l'horloge sont simulés.

const phone = vi.hoisted(() => {
  process.env.EXPO_PUBLIC_API_URL = "https://api.exemple.test";
  process.env.EXPO_PUBLIC_SUPABASE_URL = "https://exemple.supabase.co";
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY = "cle-factice";
  const data = new Map<string, string>();
  return { data, broken: false };
});
vi.mock("react-native-url-polyfill/auto", () => ({}));
vi.mock("../src/lib/image-file", () => ({ imageFileFromUri: vi.fn() }));
vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: async (key: string) => {
      if (phone.broken) throw new Error("rangement illisible");
      return phone.data.get(key) ?? null;
    },
    setItem: async (key: string, value: string) => void phone.data.set(key, value),
    removeItem: async (key: string) => void phone.data.delete(key),
  },
}));

import { isNetworkError } from "../src/lib/network-error";
import { createKnownProfileStore, KNOWN_PROFILE_KEY } from "../src/lib/known-profile";
import { resolveRootRoute } from "../src/lib/root-route";
import { readStoredSession, revivesClosedSession, sessionAfter, SIGN_OUT_RENEWAL_MS } from "../src/lib/session-start";
import { withTimeout } from "../src/lib/retry";

const KEY = "sb-exemple-auth-token";
const HOUR = 3_600;
const now = () => Math.floor(Date.now() / 1000);
function session(id: string, token: string, expiresIn: number): Session {
  return { access_token: token, refresh_token: `r-${token}`, token_type: "bearer", expires_in: HOUR, expires_at: now() + expiresIn, user: { id, email: `${id}@exemple.test`, app_metadata: {}, user_metadata: {}, aud: "authenticated", created_at: "2026-09-01T00:00:00Z" } };
}

describe("la règle seule (lib/session-start.ts)", () => {
  const camille = session("camille", "a", HOUR);
  const renewed = session("camille", "b", HOUR);
  const nora = session("nora", "n", HOUR);
  const offline = new AuthRetryableFetchError("fetch failed", 0);

  it("la session de l'appareil ouvre l'app ; elle ne remplace jamais ce que Supabase a dit", () => {
    expect(sessionAfter(undefined, { from: "device", session: camille })).toBe(camille);
    expect(sessionAfter(renewed, { from: "device", session: camille })).toBe(renewed);
    expect(sessionAfter(null, { from: "device", session: camille })).toBeNull();
    // Rien d'enregistré, ou illisible : on ne sait toujours pas, Supabase tranche.
    expect(sessionAfter(undefined, { from: "device", session: null })).toBeUndefined();
  });

  it("Supabase répond : sa session, renouvelée ou d'un autre compte, remplace celle de l'appareil", () => {
    expect(sessionAfter(camille, { from: "supabase", session: renewed, error: null })).toBe(renewed);
    expect(sessionAfter(camille, { from: "event", event: "TOKEN_REFRESHED", session: renewed })).toBe(renewed);
    expect(sessionAfter(camille, { from: "event", event: "SIGNED_IN", session: nora })).toBe(nora);
    expect(sessionAfter(null, { from: "event", event: "SIGNED_IN", session: nora })).toBe(nora);
  });

  it("la même session redonnée garde l'objet affiché (rien à redessiner) ; un compte modifié passe toujours", () => {
    const again = structuredClone(camille);
    for (const event of ["INITIAL_SESSION", "SIGNED_IN", "TOKEN_REFRESHED"] as const) expect(sessionAfter(camille, { from: "event", event, session: again }), event).toBe(camille);
    expect(sessionAfter(camille, { from: "supabase", session: again, error: null })).toBe(camille);
    expect(sessionAfter(camille, { from: "event", event: "USER_UPDATED", session: again })).toBe(again);
    const changes: Session[] = [{ ...camille, access_token: "z" }, { ...camille, refresh_token: "z" }, { ...camille, expires_at: 1 }, { ...camille, user: nora.user }, { ...camille, user: { ...camille.user, updated_at: "2026-12-31T00:00:00Z" } }];
    for (const changed of changes) expect(sessionAfter(camille, { from: "event", event: "SIGNED_IN", session: changed })).toBe(changed);
  });

  it("pas de réponse (réseau coupé, service en panne, rangement illisible) : jamais une déconnexion", () => {
    expect(sessionAfter(camille, { from: "supabase", session: null, error: offline })).toBe(camille);
    expect(sessionAfter(camille, { from: "supabase", session: null, error: new AuthRetryableFetchError("Bad Gateway", 502) })).toBe(camille);
    expect(sessionAfter(camille, { from: "supabase", session: null, error: new Error("rangement illisible") })).toBe(camille);
    // Jeton jeté : la session de l'appareil a changé pendant ce temps ; si elle est partie, « SIGNED_OUT » le dit.
    expect(sessionAfter(camille, { from: "supabase", session: null, error: new AuthRefreshDiscardedError() })).toBe(camille);
    expect(sessionAfter(camille, { from: "event", event: "INITIAL_SESSION", session: null })).toBe(camille);
    expect(sessionAfter(undefined, { from: "event", event: "INITIAL_SESSION", session: null })).toBeUndefined();
  });

  it("refus confirmé, ou aucune session enregistrée : personne n'est connecté", () => {
    expect(sessionAfter(camille, { from: "event", event: "SIGNED_OUT", session: null })).toBeNull();
    expect(sessionAfter(camille, { from: "supabase", session: null, error: null })).toBeNull();
    expect(sessionAfter(camille, { from: "supabase", session: null, error: new AuthApiError("Invalid Refresh Token", 400, "refresh_token_not_found") })).toBeNull();
    expect(sessionAfter(camille, { from: "supabase", session: null, error: new AuthSessionMissingError() })).toBeNull();
    expect(sessionAfter(undefined, { from: "supabase", session: null, error: null })).toBeNull();
    // Rien à montrer et pas de réponse : l'accueil, jamais un écran figé.
    expect(sessionAfter(undefined, { from: "supabase", session: null, error: offline })).toBeNull();
  });

  it("fermée pendant qu'on attendait : une réponse en retard ne la rouvre pas", () => {
    expect(sessionAfter(null, { from: "supabase", session: camille, error: null })).toBeNull();
    expect(sessionAfter(null, { from: "supabase", session: null, error: offline })).toBeNull();
    expect(sessionAfter(null, { from: "event", event: "INITIAL_SESSION", session: null })).toBeNull();
  });

  it("un changement du compte revenu après la déconnexion ne rouvre pas la session ; une connexion, si", () => {
    expect(revivesClosedSession(true, "USER_UPDATED")).toBe(true);
    expect(revivesClosedSession(false, "USER_UPDATED")).toBe(false);
    for (const event of ["SIGNED_IN", "TOKEN_REFRESHED", "PASSWORD_RECOVERY", "SIGNED_OUT", "INITIAL_SESSION"] as const) expect(revivesClosedSession(true, event), event).toBe(false);
  });

  it("lecture de l'appareil : entière et à quelqu'un, sinon rien (Supabase tranche seul)", async () => {
    const read = (raw: string | null) => readStoredSession({ getItem: async () => raw }, KEY);
    expect(await read(JSON.stringify(camille))).toEqual(camille);
    for (const raw of [null, "", "{", "null", "[]", '"texte"', "{}"]) expect(await read(raw), String(raw)).toBeNull();
    for (const missing of ["access_token", "refresh_token", "expires_at", "user"]) expect(await read(JSON.stringify({ ...camille, [missing]: undefined })), missing).toBeNull();
    expect(await read(JSON.stringify({ ...camille, refresh_token: "" }))).toBeNull();
    expect(await read(JSON.stringify({ ...camille, user: { id: "" } }))).toBeNull();
    expect(await readStoredSession({ getItem: () => Promise.reject(new Error("illisible")) }, KEY)).toBeNull();
  });
});

type Reply = "neuf" | "refus" | "panne" | "coupe";
/** Le réseau : la réponse du service de connexion à un renouvellement, et sa lenteur ; le serveur de Spotto note le jeton reçu. */
const network = { renewal: "neuf" as Reply, delay: 0, renewals: 0, tokens: [] as (string | null)[] };
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function answer(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = String(input);
  if (network.delay) await new Promise((resolve) => setTimeout(resolve, network.delay));
  if (network.renewal === "coupe") throw new TypeError("Network request failed");
  if (url.includes("grant_type=refresh_token")) {
    network.renewals += 1;
    if (network.renewal === "refus") return json(400, { error_code: "refresh_token_not_found", msg: "Invalid Refresh Token: Refresh Token Not Found" });
    if (network.renewal === "panne") return json(503, { msg: "Service Unavailable" });
    return json(200, session("camille", "neuf", HOUR));
  }
  // Le code du lien « Mot de passe oublié ».
  if (url.includes("grant_type=pkce")) return json(200, session("camille", "lien", HOUR));
  if (url.includes("grant_type=password")) return json(200, session("nora", "nora", HOUR));
  if (url.startsWith("https://api.exemple.test")) {
    network.tokens.push(new Headers(init?.headers).get("Authorization"));
    return json(200, { id: "camille" });
  }
  if (url.endsWith("/user") && init?.method === "PUT") {
    // Plus lent que la déconnexion : revient après elle.
    await new Promise((resolve) => setTimeout(resolve, 300));
    return json(200, session("camille", "", HOUR).user);
  }
  return json(200, {});
}

const opened: { stop: () => void }[] = [];

/** Comme removeLocalSession (lib/auth-context.tsx). */
const removeLocally = (supabase: { auth: unknown }) => (supabase.auth as { _removeSession: () => Promise<void> })._removeSession();

/** L'ouverture de l'app, comme lib/auth-context.tsx (le reste du test vérifie que son code dit la même chose). */
async function openApp() {
  vi.resetModules();
  const lib = await import("../src/lib/supabase");
  const api = await import("../src/lib/api");
  const { connectivity } = await import("../src/lib/connectivity");
  let shown: Session | null | undefined;
  const app = {
    events: [] as string[],
    /** Combien de fois l'app aurait été redessinée. */
    changes: 0,
    get session() {
      return shown;
    },
    set session(next: Session | null | undefined) {
      if (next !== shown) app.changes += 1;
      shown = next;
    },
  };
  void lib.storedSession().then((stored) => {
    app.session = sessionAfter(app.session, { from: "device", session: stored });
  });
  const answered = (found: Session | null, error: unknown) => {
    app.session = sessionAfter(app.session, { from: "supabase", session: found, error });
  };
  lib.supabase.auth.getSession().then(({ data, error }) => answered(data.session, error), (error: unknown) => answered(null, error));
  let closed = false;
  const { data } = lib.supabase.auth.onAuthStateChange((event, next) => {
    app.events.push(event);
    if (revivesClosedSession(closed, event)) return void removeLocally(lib.supabase);
    if (event === "SIGNED_OUT") closed = true;
    else if (next) closed = false;
    app.session = sessionAfter(app.session, { from: "event", event, session: next });
  });
  opened.push({ stop: () => (data.subscription.unsubscribe(), void lib.supabase.auth.stopAutoRefresh()) });
  return { app, api, connectivity, ...lib };
}
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

describe("avec la vraie bibliothèque : l'app rouverte", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // Le téléphone : une fenêtre, pas de document (lib/supabase.ts et GoTrueClient s'y comportent comme sur l'iPhone).
    vi.stubGlobal("window", {});
    vi.stubGlobal("fetch", answer);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    phone.data.clear();
    phone.broken = false;
    Object.assign(network, { renewal: "neuf", delay: 0, renewals: 0, tokens: [] });
  });
  afterEach(() => {
    for (const app of opened.splice(0)) app.stop();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });
  const keep = (value: Session) => phone.data.set(KEY, JSON.stringify(value));
  const kept = () => JSON.parse(phone.data.get(KEY) ?? "null") as Session | null;

  it("jeton valide : ouverte, sans renouvellement", async () => {
    keep(session("camille", "bon", HOUR));
    const { app, api } = await openApp();
    await wait(0);
    expect(app.session?.access_token).toBe("bon");
    await api.fetchMyProfile();
    expect(network.tokens).toEqual(["Bearer bon"]);
    expect(network.renewals).toBe(0);
    // Redonnée par getSession() et par l'annonce de départ, dessinée une fois.
    expect(app.events).toContain("INITIAL_SESSION");
    expect(app.changes).toBe(1);
  });

  it("jeton périmé, service de connexion lent (3 s) : ouverte tout de suite ; les appels attendent LE nouveau jeton, sans échouer", async () => {
    keep(session("camille", "vieux", -2 * HOUR));
    network.delay = 3_000;
    const { app, api } = await openApp();
    await wait(1);
    expect(app.session?.user.id).toBe("camille");
    const calls = Promise.all([api.fetchMyProfile(), api.fetchMyProfile(), api.fetchMyProfile()]);
    await wait(2_900);
    expect(network.tokens).toEqual([]);
    await wait(3_200);
    await calls;
    expect(network.tokens).toEqual(["Bearer neuf", "Bearer neuf", "Bearer neuf"]);
    expect(network.renewals).toBe(1);
    expect(app.session?.access_token).toBe("neuf");
    expect(kept()?.access_token).toBe("neuf");
    expect(app.events).not.toContain("SIGNED_OUT");
    // L'ouverture, puis le nouveau jeton : deux dessins, pas quatre.
    expect(app.changes).toBe(2);
  });

  it("sans réseau : ouverte et connectée, session gardée ; les appels disent « hors ligne », jamais « session finie » ; tout repart au retour du réseau", async () => {
    keep(session("camille", "vieux", -2 * HOUR));
    network.renewal = "coupe";
    const { app, api, connectivity, forgetRenewalFailure } = await openApp();
    connectivity.onRecovered(forgetRenewalFailure);
    await wait(1);
    expect(app.session?.user.id).toBe("camille");
    const failure = api.fetchMyProfile().catch((error: unknown) => error);
    await wait(30_000);
    // La vraie bibliothèque a rendu une session vide : ni l'app ni l'appareil ne la perdent.
    expect(app.events).toEqual(["INITIAL_SESSION"]);
    expect(app.session?.user.id).toBe("camille");
    expect(kept()?.refresh_token).toBe("r-vieux");
    expect(isNetworkError(await failure)).toBe(true);
    expect(connectivity.state()).toBe("offline");

    // Réseau revenu : sans oublier l'échec gardé une minute par la bibliothèque, cet appel échouerait encore.
    network.renewal = "neuf";
    connectivity.reached();
    await api.fetchMyProfile();
    expect(network.tokens).toEqual(["Bearer neuf"]);
    expect(app.session?.access_token).toBe("neuf");
  });

  it("service de connexion en panne (503) : comme sans réseau, jamais une déconnexion", async () => {
    keep(session("camille", "vieux", -2 * HOUR));
    network.renewal = "panne";
    const { app } = await openApp();
    await wait(30_000);
    expect(app.session?.user.id).toBe("camille");
    expect(kept()).not.toBeNull();
  });

  it("refus confirmé (session fermée, compte supprimé) : déconnectée dès la réponse, et la session quitte l'appareil", async () => {
    keep(session("camille", "vieux", -2 * HOUR));
    network.renewal = "refus";
    network.delay = 500;
    const { app, api } = await openApp();
    await wait(1);
    expect(app.session?.user.id).toBe("camille");
    const failure = api.fetchMyProfile().catch((error: Error) => error.name);
    await wait(600);
    expect(app.session).toBeNull();
    expect(app.events).toContain("SIGNED_OUT");
    expect(kept()).toBeNull();
    expect(await failure).toBe("NoSessionError");
    expect(network.tokens).toEqual([]);
  });

  it("aucune session, ou abîmée, ou rangement illisible : rien n'est montré, l'accueil", async () => {
    for (const raw of [null, "{abîmé", JSON.stringify({ access_token: "seul" })]) {
      if (raw === null) phone.data.clear();
      else phone.data.set(KEY, raw);
      const { app } = await openApp();
      await wait(1);
      expect(app.session, String(raw)).toBeNull();
    }
    vi.spyOn(console, "error").mockImplementation(() => {});
    phone.broken = true;
    // L'annonce de départ de la bibliothèque échoue aussi sur un rangement illisible (promesse interne) : sans effet ici.
    const ignore = () => {};
    process.on("unhandledRejection", ignore);
    const { app } = await openApp();
    await wait(1);
    expect(app.session).toBeNull();
    vi.useRealTimers();
    await new Promise((resolve) => setTimeout(resolve, 0));
    process.off("unhandledRejection", ignore);
  });

  it("« Se déconnecter » pendant le renouvellement : sans attendre, et un jeton arrivé après est jeté", async () => {
    keep(session("camille", "vieux", -2 * HOUR));
    network.delay = 10_000;
    const { app, supabase } = await openApp();
    await wait(1);
    expect(app.session?.user.id).toBe("camille");
    // Comme closeSession.
    let closed = false;
    void (async () => {
      const renewed = await withTimeout(SIGN_OUT_RENEWAL_MS, () => supabase.auth.getSession()).then((reply) => !reply.error, () => false);
      expect(renewed).toBe(false);
      await removeLocally(supabase);
      app.session = null;
      closed = true;
    })();
    await wait(SIGN_OUT_RENEWAL_MS + 1);
    expect(closed).toBe(true);
    expect(kept()).toBeNull();
    await wait(20_000);
    expect(network.renewals).toBe(1);
    expect(app.session).toBeNull();
    expect(kept()).toBeNull();
    expect(app.events).not.toContain("TOKEN_REFRESHED");
  });

  it("déconnecté sans réseau au démarrage, puis connecté aussitôt : annoncé à la fin du renouvellement, toujours sur le bon compte", async () => {
    keep(session("camille", "vieux", -2 * HOUR));
    network.renewal = "coupe";
    const { app, supabase } = await openApp();
    const shown = () => app.session?.user.id ?? null;
    await wait(12_700);
    // Comme closeSession, sans jeton à temps.
    await removeLocally(supabase);
    app.session = null;
    network.renewal = "neuf";
    await wait(1_000);
    const { error } = await supabase.auth.signInWithPassword({ email: "nora@exemple.test", password: "mot-de-passe" });
    expect(error).toBeNull();
    // Acceptée, mais pas encore annoncée : la roue de la connexion reste (app/sign-in.tsx).
    await wait(1_000);
    expect(shown()).toBeNull();
    await wait(30_000);
    expect(app.events.filter((event) => event !== "INITIAL_SESSION")).toEqual(["SIGNED_OUT", "SIGNED_IN"]);
    expect(shown()).toBe("nora");
    expect(kept()?.user.id).toBe("nora");
  });

  it("« Se déconnecter » dès le jeton renouvelé, la langue du compte encore en route : la session ne revient pas", async () => {
    keep(session("camille", "vieux", -2 * HOUR));
    network.delay = 1_000;
    const { app, supabase } = await openApp();
    await wait(1);
    // Parti avant (lib/preferences-context.tsx), il attend le nouveau jeton comme la déconnexion, et revient après elle : la bibliothèque
    // ré-enregistre alors la session.
    const language = supabase.auth.updateUser({ data: { locale: "fr" } });
    const leaving = supabase.auth.signOut({ scope: "local" });
    await wait(5_000);
    await Promise.all([language, leaving]);
    expect(app.events.indexOf("USER_UPDATED")).toBeGreaterThan(app.events.indexOf("SIGNED_OUT"));
    expect(app.session).toBeNull();
    expect(kept()).toBeNull();
    // Se reconnecter ensuite marche toujours.
    const again = supabase.auth.setSession({ access_token: `e30.${btoa(JSON.stringify({ exp: now() + HOUR })).replace(/=+$/, "")}.c2ln`, refresh_token: "r" });
    await wait(3_000);
    await again;
    expect(app.session).not.toBeNull();
    expect(kept()).not.toBeNull();
  });

  // Relecture du 31 décembre 2026 : ce lien annonce « PASSWORD_RECOVERY », jamais « SIGNED_IN ». Prise pour une session revenue
  // après la déconnexion, la sienne était retirée dès le nouveau mot de passe enregistré.
  describe.each(["choisie", "refusée par Supabase"])("« Mot de passe oublié » après une déconnexion %s", (ending) => {
    async function openRecoveryLink() {
      if (ending === "choisie") keep(session("camille", "bon", HOUR));
      else {
        keep(session("camille", "vieux", -2 * HOUR));
        Object.assign(network, { renewal: "refus", delay: 500 });
      }
      const opening = await openApp();
      const { app, supabase } = opening;
      await wait(600);
      if (ending === "choisie") await supabase.auth.signOut({ scope: "local" });
      expect(app.events).toContain("SIGNED_OUT");
      expect(app.session).toBeNull();
      expect(kept()).toBeNull();
      Object.assign(network, { renewal: "neuf", delay: 0 });
      app.events.length = 0;
      await supabase.auth.resetPasswordForEmail("camille@exemple.test", { redirectTo: "spotto://nouveau-mot-de-passe" });
      expect((await supabase.auth.exchangeCodeForSession("code-de-l-email")).error).toBeNull();
      expect(app.events).toEqual(["PASSWORD_RECOVERY"]);
      return opening;
    }
    const stillIn = (app: { events: string[]; session: Session | null | undefined }) => {
      expect(app.events).not.toContain("SIGNED_OUT");
      expect(app.session?.user.id).toBe("camille");
      expect(kept()?.refresh_token).toBe("r-lien");
    };

    it("le nouveau mot de passe enregistré : toujours connecté, dans l'app et sur l'appareil", async () => {
      const { app, supabase } = await openRecoveryLink();
      const saving = supabase.auth.updateUser({ password: "nouveau-mot" });
      await wait(1_000);
      expect((await saving).error).toBeNull();
      expect(app.events).toContain("USER_UPDATED");
      stillIn(app);
    });

    it("la langue du compte, changée dès le lien ouvert ou 20 minutes après, ne ferme rien ; le mot de passe s'enregistre", async () => {
      const { app, supabase } = await openRecoveryLink();
      // Comme lib/preferences-context.tsx.
      void supabase.auth.updateUser({ data: { locale: "en" } });
      await wait(1_000);
      stillIn(app);
      const saving = supabase.auth.updateUser({ password: "nouveau-mot" });
      await wait(20 * 60_000);
      expect((await saving).error).toBeNull();
      void supabase.auth.updateUser({ data: { locale: "fr" } });
      await wait(1_000);
      stillIn(app);
    });
  });

  it("session rouverte par un jeton périmé (setSession) après une déconnexion : « TOKEN_REFRESHED » seul, et un changement du compte ne la ferme pas", async () => {
    keep(session("camille", "bon", HOUR));
    const { app, supabase } = await openApp();
    await wait(1);
    await supabase.auth.signOut({ scope: "local" });
    app.events.length = 0;
    await supabase.auth.setSession({ access_token: `e30.${btoa(JSON.stringify({ exp: now() - HOUR })).replace(/=+$/, "")}.c2ln`, refresh_token: "r" });
    expect(app.events).toEqual(["TOKEN_REFRESHED"]);
    void supabase.auth.updateUser({ data: { locale: "en" } });
    await wait(1_000);
    expect(app.events).toEqual(["TOKEN_REFRESHED", "USER_UPDATED"]);
    expect(app.session?.user.id).toBe("camille");
    expect(kept()).not.toBeNull();
  });

  it("un autre compte : jamais le profil d'un autre ; sans réseau, le sien reste gardé", async () => {
    const profile = { id: "camille", username: "camille", displayName: "Camille", avatarUrl: null, bio: null, locale: "fr", defaultPrivacy: "followers", followersCount: 0, followingCount: 0, postsCount: 0, createdAt: "2026-09-01", updatedAt: "2026-09-01", isAdmin: false, pieceSendsFrom: "following", messagesFrom: "everyone" } as never;
    const store = createKnownProfileStore({ getItem: async (key) => phone.data.get(key) ?? null, setItem: async (key, value) => void phone.data.set(key, value), removeItem: async (key) => void phone.data.delete(key) });
    await store.keep(profile);
    keep(session("camille", "vieux", -2 * HOUR));
    network.renewal = "coupe";
    const first = await openApp();
    await wait(30_000);
    await store.keepOnly(first.app.session?.user.id ?? null);
    const own = await store.read(first.app.session!.user.id);
    expect(resolveRootRoute({ session: first.app.session, profileStatus: "ready", profile: own })).toBe("app");
    // La session enregistrée est maintenant celle de Nora : le profil de Camille n'est pas lu, et quitte le téléphone.
    keep(session("nora", "vieux-n", -2 * HOUR));
    const second = await openApp();
    await wait(1);
    expect(second.app.session?.user.id).toBe("nora");
    expect(await store.read("nora")).toBeNull();
    await store.keepOnly("nora");
    expect(phone.data.has(KNOWN_PROFILE_KEY)).toBe(false);
  });

  it("les noms internes lus dans la bibliothèque installée existent toujours (à revoir si elle change)", async () => {
    keep(session("camille", "vieux", -2 * HOUR));
    network.renewal = "coupe";
    const { supabase, forgetRenewalFailure } = await openApp();
    await wait(30_000);
    const auth = supabase.auth as unknown as { storageKey: string; lastRefreshFailure: unknown; _removeSession: unknown };
    expect(auth.storageKey).toBe(KEY);
    expect(auth.lastRefreshFailure).not.toBeNull();
    forgetRenewalFailure();
    expect(auth.lastRefreshFailure).toBeNull();
    expect(typeof auth._removeSession).toBe("function");
  });
});

describe("le code (lib/auth-context.tsx) dit la même chose", () => {
  const auth = readFileSync(join(__dirname, "../src/lib/auth-context.tsx"), "utf8");

  it("chaque nouvelle de la session passe par la règle ; seul « Se déconnecter » la ferme lui-même", () => {
    expect(auth).toContain('void storedSession().then((stored) => {');
    expect(auth).toContain('setSession((current) => sessionAfter(current, { from: "device", session: stored }));');
    expect(auth).toContain('setSession((current) => sessionAfter(current, { from: "supabase", session: found, error }));');
    expect(auth).toContain('setSession((current) => sessionAfter(current, { from: "event", event, session: nextSession }));');
    expect(auth.match(/setSession\(/g)).toHaveLength(4);
    // Relecture du 31 décembre 2026 : toute session annoncée rouvre (« PASSWORD_RECOVERY » aussi), pas « SIGNED_IN » seulement.
    expect(auth).toMatch(/if \(revivesClosedSession\(closed, event\)\) \{\s+void removeLocalSession\(\);\s+return;\s+\}\s+(?:\/\/[^\n]*\s+)*if \(event === "SIGNED_OUT"\) closed = true;\s+else if \(nextSession\) closed = false;/);
    const close = auth.slice(auth.indexOf("const closeSession = useCallback("), auth.indexOf("const signOut = useCallback("));
    expect(close).toMatch(/const renewal = withTimeout\(SIGN_OUT_RENEWAL_MS, \(\) => supabase\.auth\.getSession\(\)\)\.then\(\s+\(answer\) => !answer\.error,\s+\(\) => false\s+\);/);
    expect(close).toMatch(/if \(!\(await renewal\)\) \{\s+await removeLocalSession\(\);[\s\S]*?setSession\(null\);\s+return;\s+\}/);
    // Un départ choisi, dit avant tout ce qui peut faire répondre Supabase ; l'attente du jeton court pendant le reste (4 s
    // au plus en tout, pas 4 + 3) ; le profil gardé quitte le téléphone avant la session, quoi qu'il arrive ensuite.
    const order = ["signOutChosenRef.current = true;", "const renewal =", "await forgetPushToken()", "await knownProfile.clear()", "if (!(await renewal))", "supabase.auth.signOut("].map((step) => close.indexOf(step));
    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(auth).toContain("useEffect(() => connectivity.onRecovered(forgetRenewalFailure), []);");
  });
});
