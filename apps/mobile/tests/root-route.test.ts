import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Profile } from "@monapp/shared-types";
import { resolveRootRoute, shownRoute, rootContent, showsNavigator } from "../src/lib/root-route";
import { AttemptTimeoutError, RetryCancelledError, retryWithDelays, withTimeout } from "../src/lib/retry";

function profile(username: string | null): Profile {
  return {
    id: "u1",
    username,
    displayName: "Camille",
    avatarUrl: null,
    bio: null,
    locale: "fr",
    defaultPrivacy: "followers",
    followersCount: 0,
    followingCount: 0,
    postsCount: 0,
    createdAt: "2026-09-01T00:00:00.000Z",
    updatedAt: "2026-09-01T00:00:00.000Z",
    isAdmin: false,
    pieceSendsFrom: "following",
    messagesFrom: "everyone",
  };
}

const session = { user: { id: "u1" } };

describe("resolveRootRoute (audit Lot Q, ROB-01)", () => {
  it("attend la session avant toute décision", () => {
    expect(resolveRootRoute({ session: undefined, profileStatus: "idle", profile: null })).toBe("splash");
  });

  it("envoie vers l'accueil sans session", () => {
    expect(resolveRootRoute({ session: null, profileStatus: "idle", profile: null })).toBe("welcome");
  });

  it("garde l'écran de démarrage pendant le premier chargement du profil", () => {
    expect(resolveRootRoute({ session, profileStatus: "loading", profile: null })).toBe("splash");
  });

  it("n'envoie JAMAIS vers 'Dernière étape' quand le profil n'a pas pu être chargé", () => {
    expect(resolveRootRoute({ session, profileStatus: "retrying", profile: null })).toBe("unavailable");
    expect(resolveRootRoute({ session, profileStatus: "failed", profile: null })).toBe("unavailable");
  });

  it("envoie vers 'Dernière étape' uniquement pour un profil chargé et incomplet", () => {
    expect(resolveRootRoute({ session, profileStatus: "ready", profile: profile(null) })).toBe("complete-profile");
  });

  it("ouvre l'app pour un profil chargé et complet", () => {
    expect(resolveRootRoute({ session, profileStatus: "ready", profile: profile("camille") })).toBe("app");
  });
});

describe("retryWithDelays", () => {
  const noSleep = vi.fn(async () => {});

  it("réussit dès que la fonction réussit, après des échecs", async () => {
    const fn = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error("réseau"))
      .mockRejectedValueOnce(new Error("réseau"))
      .mockResolvedValue("ok");
    const onRetry = vi.fn();

    await expect(retryWithDelays(fn, { delaysMs: [1, 2, 3], sleep: noSleep, onRetry })).resolves.toBe("ok");
    expect(fn).toHaveBeenCalledTimes(3);
    expect(onRetry).toHaveBeenCalledTimes(2);
  });

  it("abandonne après le dernier délai en relevant la dernière erreur", async () => {
    const fn = vi.fn<() => Promise<string>>().mockRejectedValue(new Error("toujours en panne"));
    await expect(retryWithDelays(fn, { delaysMs: [1, 2], sleep: noSleep })).rejects.toThrow("toujours en panne");
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it("ne réessaie pas une erreur déclarée définitive", async () => {
    const fn = vi.fn<() => Promise<string>>().mockRejectedValue(new Error("401"));
    await expect(
      retryWithDelays(fn, { delaysMs: [1, 2], sleep: noSleep, shouldRetry: () => false })
    ).rejects.toThrow("401");
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("s'arrête dès que l'appelant annule", async () => {
    let cancelled = false;
    const fn = vi.fn<() => Promise<string>>().mockImplementation(async () => {
      cancelled = true;
      throw new Error("réseau");
    });
    await expect(
      retryWithDelays(fn, { delaysMs: [1, 2, 3], sleep: noSleep, isCancelled: () => cancelled })
    ).rejects.toBeInstanceOf(RetryCancelledError);
    expect(fn).toHaveBeenCalledTimes(1);
  });
});

describe("navigation pendant l'écran de démarrage (lot 3bis)", () => {
  it("retirée au démarrage et pendant le chargement du profil, affichée ensuite", () => {
    expect(showsNavigator("splash", "/", true)).toBe(false);
    expect(showsNavigator("splash", "/sign-in", true)).toBe(false);
    expect(showsNavigator("app", "/", true)).toBe(true);
  });

  it("gardée sur le nouveau mot de passe : la session du lien de l'e-mail recharge le profil sans fermer le formulaire", () => {
    // Constaté sur iPhone : lien ouvert app déconnectée → accueil de l'app, sans formulaire.
    expect(showsNavigator("splash", "/nouveau-mot-de-passe", true)).toBe(true);
  });

  it("police éditoriale pas encore prête : rien n'est affiché, nouveau mot de passe compris", () => {
    expect(showsNavigator("splash", "/nouveau-mot-de-passe", false)).toBe(false);
    expect(showsNavigator("splash", "/", false)).toBe(false);
  });
});

describe("démarrage du site : jamais une page vide (défaut repéré le 2026-10-16)", () => {
  it("site : l'écran d'attente pendant le démarrage, police prête ou non", () => {
    expect(rootContent("splash", "/", true, "web")).toBe("waiting");
    expect(rootContent("splash", "/", false, "web")).toBe("waiting");
    expect(rootContent("app", "/", false, "web")).toBe("waiting");
  });

  it("iPhone : l'écran de démarrage du système reste affiché", () => {
    expect(rootContent("splash", "/", true, "ios")).toBe("native-splash");
  });

  it("navigation affichée dès que la route est connue, sur le site comme sur iPhone", () => {
    expect(rootContent("app", "/", true, "web")).toBe("navigator");
    expect(rootContent("unavailable", "/", true, "ios")).toBe("navigator");
    expect(rootContent("splash", "/nouveau-mot-de-passe", true, "web")).toBe("navigator");
  });
});

// Build 11 (point 3 des retours du build 10, décision du fondateur du 14 décembre 2026) : un écran noir d'environ
// 0,6 s juste après la connexion. La session arrive, le profil se charge (route « splash ») : l'iPhone n'affichait
// rien, sur le fond noir de la fenêtre d'iOS, car l'écran de démarrage du système, déjà retiré, ne revient jamais.
describe("après la connexion : le fond de l'app, puis les onglets en fondu (build 11, point 3)", () => {
  it("iPhone, écran de démarrage déjà retiré : le fond de l'app pendant le chargement du profil", () => {
    for (const profileStatus of ["idle", "loading"] as const) {
      const route = resolveRootRoute({ session: {}, profileStatus, profile: null });
      expect(route).toBe("splash");
      expect(rootContent(route, "/sign-in", true, "ios", true)).toBe("app-background");
      // Refusé : rien (le fond noir de la fenêtre d'iOS).
      expect(rootContent(route, "/sign-in", true, "ios", true)).not.toBe("native-splash");
    }
    // Profil chargé : la navigation.
    expect(rootContent(resolveRootRoute({ session: {}, profileStatus: "ready", profile: profile("camille") }), "/sign-in", true, "ios", true)).toBe("navigator");
  });

  // Essai du build 17 (31 décembre 2026) : 0,97 s de page vide entre la roue de « Se connecter » et l'app (iPhone 17 Pro Max).
  it("juste après la connexion, l'écran touché reste avec sa roue jusqu'à ce que l'app soit prête ; jamais au lancement", () => {
    expect(shownRoute("splash", "welcome")).toBe("welcome");
    expect(rootContent(shownRoute("splash", "welcome"), "/sign-in", true, "ios", true)).toBe("navigator");
    for (const last of ["splash", "app", "unavailable", "complete-profile"] as const) expect(shownRoute("splash", last)).toBe("splash");
    for (const route of ["app", "unavailable", "complete-profile", "welcome"] as const) expect(shownRoute(route, "welcome")).toBe(route);
    const layout = readFileSync(join(__dirname, "../src/app/_layout.tsx"), "utf8");
    expect(layout).toContain('if (destination !== "splash" && destination !== last) setLast(destination);');
    expect(layout).toContain("const route = shownRoute(destination, last);");
    // La connexion et le code de l'inscription ne rendent pas la main quand ils réussissent.
    const signIn = readFileSync(join(__dirname, "../src/app/sign-in.tsx"), "utf8");
    expect(signIn.match(/setSubmitting\(false\)/g)).toHaveLength(1);
  });

  it("au lancement, l'écran du système reste affiché ; le site garde son écran d'attente", () => {
    expect(rootContent("splash", "/", true, "ios", false)).toBe("native-splash");
    expect(rootContent("splash", "/", false, "ios", true)).toBe("app-background");
    expect(rootContent("splash", "/", true, "web", true)).toBe("waiting");
    expect(rootContent("app", "/", true, "ios", true)).toBe("navigator");
  });

  it("branchement : l'écran du système retiré une fois pour toutes, le fond de l'app, la navigation en fondu posée sur ce fond", () => {
    const layout = readFileSync(join(__dirname, "../src/app/_layout.tsx"), "utf8");
    expect(layout).toContain('if (!nativeSplashHidden && (route !== "splash" || showUpdate)) setNativeSplashHidden(true);');
    expect(layout).toContain("const content = rootContent(route, pathname, fontsReady, Platform.OS, nativeSplashHidden);");
    expect(layout).toContain('if (content === "app-background") return <View style={styles.appBackground} />;');
    expect(layout).toContain("appBackground: { flex: 1, backgroundColor: color.porcelaine },");
    // Le fondu : à zéro pendant le fond de l'app, puis vers 1 quand la navigation paraît.
    expect(layout).toContain('if (content === "app-background") navigatorOpacity.setValue(0);');
    // Le fondu court commun (theme/motion.ts).
    expect(layout).toMatch(/else if \(content === "navigator"\) \{\s+Animated\.timing\(navigatorOpacity, \{ toValue: 1, duration: duration\.quick,/);
    // Pendant le fondu, c'est le fond de l'app qui transparaît (jamais celui de la fenêtre) ; sous l'accueil, l'ivoire du logo.
    expect(layout).toMatch(/<View style=\{\[styles\.appBackground, water \? styles\.water : null\]\}>\s+<Animated\.View style=\{\[styles\.fill, \{ opacity \}\]\}>\{children\}<\/Animated\.View>\s+<\/View>/);
    expect(layout).toContain("<OnAppBackground opacity={navigatorOpacity} water={route === \"welcome\"}>");
    // Tout le reste de la navigation est dedans (un seul retour de navigation).
    expect(layout.indexOf("<OnAppBackground opacity={navigatorOpacity} water={route === \"welcome\"}>")).toBeLessThan(layout.indexOf("<NewVersionBanner />"));
    expect(layout.indexOf("</OnAppBackground>")).toBeGreaterThan(layout.indexOf('<Stack.Screen name="look" />'));
  });
});

describe("essai de chargement du profil limité dans le temps", () => {
  it("un appel qui répond à temps passe tel quel", async () => {
    await expect(withTimeout(1_000, async () => "profil")).resolves.toBe("profil");
  });

  it("un appel sans réponse est abandonné : signal déclenché, AttemptTimeoutError", async () => {
    let received: AbortSignal | null = null;
    const neverAnswers = (signal: AbortSignal) => {
      received = signal;
      return new Promise<string>(() => {});
    };
    await expect(withTimeout(20, neverAnswers)).rejects.toBeInstanceOf(AttemptTimeoutError);
    expect(received!.aborted).toBe(true);
  });

  it("une autre erreur remonte telle quelle", async () => {
    await expect(withTimeout(1_000, async () => Promise.reject(new Error("401")))).rejects.toThrow("401");
  });

  it("avec les relances : le premier essai reste sans réponse, le second réussit", async () => {
    let calls = 0;
    const task = (signal: AbortSignal) => {
      calls += 1;
      if (calls === 1) return new Promise<string>((_, reject) => signal.addEventListener("abort", () => reject(new Error("abandonné"))));
      return Promise.resolve("profil");
    };
    const onRetry = vi.fn();
    const result = retryWithDelays(() => withTimeout(20, task), { delaysMs: [1], sleep: async () => {}, onRetry });
    await expect(result).resolves.toBe("profil");
    expect(calls).toBe(2);
    expect(onRetry.mock.calls[0]![1]).toBeInstanceOf(AttemptTimeoutError);
  });
});
