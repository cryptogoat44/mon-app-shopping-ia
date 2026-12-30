import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AffiliationStatus, MembershipStatus } from "@monapp/shared-types";

// Les récompenses d'achat : la question devant une boutique partenaire ne retient jamais l'ouverture, ne se pose qu'une fois
// par session, et rien ne change sans serveur, sans récompense ou sans boutique partenaire.
const { authorizedFetch, platform, openBrowserAsync, track, native } = vi.hoisted(() => ({
  authorizedFetch: vi.fn(),
  platform: { OS: "ios" },
  openBrowserAsync: vi.fn(async () => ({ type: "cancel" })),
  track: vi.fn(),
  // Le module natif des boutiques (modules/shop-browser) : absent, sauf dans le test qui l'allume.
  native: { shopBrowser: null as { open: (url: string) => Promise<unknown> } | null },
}));
vi.mock("../src/lib/api", () => ({ authorizedFetch, forgetLaunchConsents: vi.fn(), trackProductMatchClick: vi.fn(async () => {}) }));
vi.mock("react-native", () => ({ Platform: platform }));
vi.mock("expo", () => ({ requireOptionalNativeModule: () => native.shopBrowser }));
vi.mock("@react-native-async-storage/async-storage", () => ({ default: { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} } }));
vi.mock("expo-web-browser", () => ({ openBrowserAsync }));
vi.mock("../src/lib/analytics", () => ({ track }));

const SHOP = "https://www.boutique-exemple.fr/robe?taille=38";
const REWARDED = "https://reseau.exemple/clic?ref=abc";
const MEMBER: MembershipStatus = {
  formula: "gratuit",
  periodEnd: "2027-01-13T23:00:00.000Z",
  resetsOn: "2027-01-14",
  willRenew: null,
  searches: { limit: 250, remaining: 212 },
  photos: { limit: 5, remaining: 3 },
  videos: null,
  live: null,
  purchaseBonus: { searches: 100, photos: 5 },
  offers: [],
};
const ASK: AffiliationStatus = { askFor: ["boutique-exemple.fr", "autre.exemple"], granted: false };
const json = (body: unknown, status = 200) => new Response(status === 204 ? null : JSON.stringify(body), { status });

interface Server {
  membership?: unknown;
  status?: unknown;
  consent?: () => Promise<Response>;
  link?: (signal: AbortSignal) => Promise<Response>;
}
/** L'app vient de s'ouvrir, le serveur a répondu ; `host` : la place de la question est à l'écran. */
async function start({ membership = MEMBER, status = ASK, consent = async () => json(null, 204), link = async () => json({ url: REWARDED, isAffiliate: true }) }: Server = {}, host = true) {
  vi.resetModules();
  authorizedFetch.mockImplementation(async (path: string, init?: RequestInit) => {
    if (path === "/api/membership") return json(membership);
    if (path === "/api/affiliation/status") {
      if (status instanceof Error) throw status;
      return json(status);
    }
    if (path === "/api/consents") return consent();
    if (path === "/api/affiliation/link") return link(init!.signal!);
    throw new Error(path);
  });
  const rewards = await import("../src/lib/rewards");
  const members = await import("../src/lib/membership");
  const { openMerchantLink } = await import("../src/lib/merchant-links");
  await Promise.all([members.ensureMembership("membre-1"), rewards.ensureRewards("membre-1")]);
  authorizedFetch.mockClear();
  if (host) rewards.mountRewardHost({});
  const open = (url = SHOP, matchId: string | null = null) => openMerchantLink({ url, matchId, context: "result" });
  return { rewards, members, open };
}
const sent = (path: string) => authorizedFetch.mock.calls.filter(([to]) => to === path).map(([, init]) => JSON.parse((init as RequestInit).body as string) as Record<string, unknown>);

beforeEach(() => {
  platform.OS = "ios";
  native.shopBrowser = null;
  authorizedFetch.mockReset();
  openBrowserAsync.mockClear();
  track.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("la boutique partenaire", () => {
  it("« www. » et les sous-domaines comptent ; un nom qui finit pareil, non", async () => {
    const { isPartnerShop } = (await start()).rewards;
    for (const url of ["https://boutique-exemple.fr/a", "http://WWW.Boutique-Exemple.fr", "https://m.fr.boutique-exemple.fr:8443/x", "https://boutique-exemple.fr./a"]) expect(isPartnerShop(url, ASK.askFor)).toBe(true);
    for (const url of ["https://fausse-boutique-exemple.fr/", "https://boutique-exemple.fr.pirate.exemple/", "https://exemple/?u=boutique-exemple.fr", "pas une adresse"]) expect(isPartnerShop(url, ASK.askFor)).toBe(false);
  });
});

describe("rien ne change", () => {
  const cases: [string, Server][] = [
    ["le serveur n'a pas l'affiliation", { status: new Error("404") }],
    ["la réponse est illisible", { status: { statusCode: 200 } }],
    ["le serveur se tait", { status: new TypeError("Network request failed") }],
    ["aucune boutique à demander", { status: { askFor: [], granted: false } }],
    ["l'accord est déjà donné", { status: { askFor: ["boutique-exemple.fr"], granted: true } }],
    ["une réponse à moitié lisible", { status: { askFor: ["boutique-exemple.fr", 3], granted: false } }],
    ["le serveur n'a pas les formules", { membership: { statusCode: 404 } }],
    ["aucune récompense annoncée", { membership: { ...MEMBER, purchaseBonus: null } }],
    ["une récompense de zéro", { membership: { ...MEMBER, purchaseBonus: { searches: 0, photos: 0 } } }],
    ["seulement des essais photo, essayage éteint", { membership: { ...MEMBER, photos: null, purchaseBonus: { searches: 0, photos: 5 } } }],
  ];
  it.each(cases)("%s : la boutique s'ouvre tout de suite, par son lien direct", async (_name, server) => {
    const { rewards, open } = await start(server);
    expect(await open()).toEqual({ blocked: false });
    expect(rewards.rewardQuestion()).toBeNull();
    expect(openBrowserAsync.mock.calls).toEqual([[SHOP]]);
    expect(authorizedFetch).not.toHaveBeenCalled();
  });

  it("une autre boutique, ou un écran sans place pour la question (page look, sans compte)", async () => {
    const elsewhere = await start();
    await elsewhere.open("https://inconnue.exemple/a");
    const noHost = await start({}, false);
    await noHost.open();
    expect(openBrowserAsync.mock.calls).toEqual([["https://inconnue.exemple/a"], [SHOP]]);
  });

  it("autre compte, ou déconnexion : la réponse du compte précédent est oubliée", async () => {
    const { rewards } = await start();
    expect(rewards.rewards()).toEqual(ASK);
    await rewards.ensureRewards(null);
    expect(rewards.rewards()).toBeNull();
  });
});

describe("la question (iPhone)", () => {
  it("la boutique attend la réponse, puis s'ouvre ; une seule question par session, le clic compté une fois", async () => {
    const { rewards, open } = await start();
    const opened = open(SHOP, "proposition-1");
    const question = rewards.rewardQuestion()!;
    expect(question).toMatchObject({ url: SHOP, gain: { searches: 100, photos: 5, unlimited: false } });
    expect(openBrowserAsync).not.toHaveBeenCalled();
    // Le doigt retouche le bouton pendant que la feuille arrive : une seule ouverture.
    expect(await open(SHOP, "proposition-2")).toEqual({ blocked: false });
    expect(openBrowserAsync).not.toHaveBeenCalled();

    question.open(question.url);
    rewards.endRewardQuestion(question);
    // L'anti-double-toucher n'avale pas l'ouverture qui suit la réponse. `openedAt` (relecture) : le temps passé dans la boutique
    // se compte depuis l'ouverture, pas depuis le toucher.
    expect(await opened).toEqual({ blocked: false, openedAt: expect.any(Number) });
    expect(openBrowserAsync.mock.calls).toEqual([[SHOP]]);
    expect(track.mock.calls.map(([name]) => name)).toEqual(["merchant_link_opened"]);

    await open("https://autre.exemple/b");
    expect(rewards.rewardQuestion()).toBeNull();
    expect(openBrowserAsync).toHaveBeenCalledTimes(2);
  });

  it("l'écran quitté avant la réponse : rien ne s'ouvre, et rien ne reste bloqué", async () => {
    const { rewards, open } = await start();
    const opened = open();
    const question = rewards.rewardQuestion()!;
    question.cancel();
    rewards.endRewardQuestion(question);
    // `null` (relecture) : jamais ouverte, donc pas de « Vous l'avez achetée ? » au retour.
    expect(await opened).toEqual({ blocked: false, openedAt: null });
    expect(openBrowserAsync).not.toHaveBeenCalled();
    await open("https://autre.exemple/b");
    expect(openBrowserAsync).toHaveBeenCalledOnce();
  });

  it("elle s'affiche dans la fenêtre du dessus, et revient à celle d'avant quand elle se ferme", async () => {
    const { rewards, open } = await start();
    const sheet = {};
    const leave = rewards.mountRewardHost(sheet);
    void open();
    expect(rewards.rewardQuestion()?.host).toBe(sheet);
    leave();
    rewards.endRewardQuestion(rewards.rewardQuestion()!);
    expect(rewards.rewardQuestion()).toBeNull();
  });

  it("« Activer » : l'accord d'abord, puis le lien du membre", async () => {
    const { rewards } = await start();
    expect(await rewards.rewardedLink(SHOP, null)).toBe(REWARDED);
    expect(authorizedFetch.mock.calls.map(([path]) => path)).toEqual(["/api/consents", "/api/affiliation/link"]);
    expect(sent("/api/consents")[0]).toMatchObject({ consents: [{ type: "affiliate_links", granted: true }] });
    expect(sent("/api/affiliation/link")).toEqual([{ url: SHOP }]);
    expect(rewards.rewards()).toEqual({ ...ASK, granted: true });
  });

  it("la pièce ouverte part avec le lien : c'est elle que la boutique signalera", async () => {
    const { rewards, open } = await start();
    void open(SHOP, "7b0d0f8e-3b1a-4c7e-9a55-0c2f6f1f2a10");
    const asked = rewards.rewardQuestion()!;
    expect(asked.matchId).toBe("7b0d0f8e-3b1a-4c7e-9a55-0c2f6f1f2a10");
    await rewards.rewardedLink(asked.url, asked.matchId);
    expect(sent("/api/affiliation/link")).toEqual([{ url: SHOP, matchId: asked.matchId }]);
    expect(readFileSync(join(__dirname, "../src/components/reward-question.tsx"), "utf8")).toContain("rewardedLink(question.url, question.matchId)");
  });

  it("le retour sait si la boutique ouverte est partenaire : « Activer » oui, « Non merci » non", async () => {
    const { rewards, open } = await start();
    const activated = open();
    const first = rewards.rewardQuestion()!;
    rewards.endRewardQuestion(first);
    first.open(REWARDED);
    expect(await activated).toMatchObject({ partner: true });
    const again = await start();
    const refused = again.open();
    const second = again.rewards.rewardQuestion()!;
    again.rewards.endRewardQuestion(second);
    second.open(second.url);
    expect(await refused).not.toHaveProperty("partner");
  });

  it("« Activer » devant une annonce retirée : elle est retenue sous le lien touché, jamais sous le lien affilié", async () => {
    native.shopBrowser = { open: vi.fn(async () => ({ type: "cancel", loaded: true, redirectedTo: "https://www.boutique-exemple.fr/robes" })) };
    const { rewards, open } = await start();
    const opened = open("https://www.boutique-exemple.fr/items/99887766-robe-lin");
    const asked = rewards.rewardQuestion()!;
    rewards.endRewardQuestion(asked);
    asked.open(REWARDED);
    await opened;
    expect(native.shopBrowser.open).toHaveBeenCalledWith(REWARDED);
    const { goneListings } = await import("../src/lib/gone-listings-store");
    expect(goneListings.isGone("https://www.boutique-exemple.fr/items/99887766-robe-lin")).toBe(true);
    expect(goneListings.isGone(REWARDED)).toBe(false);
  });

  it("n'importe quel échec : le lien direct, jamais une erreur", async () => {
    const failures: Server[] = [
      { consent: async () => Promise.reject(new TypeError("Network request failed")) },
      { link: async () => Promise.reject(new Error("500")) },
      { link: async () => json({ url: "javascript:alert(1)", isAffiliate: true }) },
      { link: async () => json({}) },
    ];
    for (const server of failures) expect(await (await start(server)).rewards.rewardedLink(SHOP, null)).toBe(SHOP);
  });

  it("accord non enregistré : les récompenses restent éteintes, et aucun lien n'est demandé", async () => {
    const { rewards } = await start({ consent: async () => Promise.reject(new Error("500")) });
    await rewards.rewardedLink(SHOP, null);
    expect(rewards.rewards()).toEqual(ASK);
    expect(sent("/api/affiliation/link")).toEqual([]);
  });

  it("1,5 s en tout ; l'accord arrivé après vaut quand même, sans demander de lien", async () => {
    let recorded = () => {};
    const { rewards } = await start({ consent: () => new Promise((resolve) => (recorded = () => resolve(json(null, 204)))) });
    vi.useFakeTimers();
    const link = rewards.rewardedLink(SHOP, null);
    await vi.advanceTimersByTimeAsync(rewards.REWARD_LINK_TIMEOUT_MS);
    expect(await link).toBe(SHOP);
    recorded();
    await vi.advanceTimersByTimeAsync(0);
    expect(rewards.rewards()?.granted).toBe(true);
    expect(sent("/api/affiliation/link")).toEqual([]);
    expect(rewards.REWARD_LINK_TIMEOUT_MS).toBe(1_500);
  });

  it("un choix fait dans Réglages tient lieu de réponse ; refusé, plus rien n'est promis ailleurs", async () => {
    const { rewards, open } = await start();
    expect(rewards.rewardPromise(MEMBER, rewards.rewards())).not.toBeNull();
    await rewards.chooseRewards(false);
    // Comme le dirait le serveur, sans attendre la prochaine ouverture de l'app.
    expect(rewards.rewards()).toEqual({ askFor: [], granted: false });
    expect(rewards.rewardPromise(MEMBER, rewards.rewards())).toBeNull();
    await open();
    expect(rewards.rewardQuestion()).toBeNull();
    expect(openBrowserAsync.mock.calls).toEqual([[SHOP]]);
  });
});

describe("la question (site)", () => {
  it("la boutique s'ouvre dans le geste même de la réponse ; bloquée, le lien de secours revient à l'écran qui l'a demandée", async () => {
    platform.OS = "web";
    const windowOpen = vi.fn(() => null);
    vi.stubGlobal("window", { open: windowOpen });
    const { rewards, open } = await start();
    const opened = open();
    expect(windowOpen).not.toHaveBeenCalled();
    rewards.rewardQuestion()!.open(SHOP);
    // Aucune attente entre la réponse et `window.open`.
    expect(windowOpen.mock.calls).toEqual([[SHOP, "_blank"]]);
    expect(await opened).toEqual({ blocked: true, url: SHOP });
  });

  it("sans question, l'ouverture reste synchrone, comme avant", async () => {
    platform.OS = "web";
    const windowOpen = vi.fn(() => ({ opener: {} }));
    vi.stubGlobal("window", { open: windowOpen });
    const { open } = await start({ status: { askFor: [], granted: false } });
    void open();
    expect(windowOpen).toHaveBeenCalledOnce();
  });
});

describe("ce qu'on promet ailleurs (la limite, « Ma formule », la cabine)", () => {
  it("accepté, ou une boutique partenaire peut encore le demander ; sinon rien", async () => {
    const { rewardPromise } = (await start()).rewards;
    const gain = { searches: 100, photos: 5, unlimited: false };
    expect(rewardPromise(MEMBER, ASK)).toEqual(gain);
    expect(rewardPromise(MEMBER, { askFor: [], granted: true })).toEqual(gain);
    for (const affiliation of [null, { askFor: [], granted: false }]) expect(rewardPromise(MEMBER, affiliation)).toBeNull();
    expect(rewardPromise({ ...MEMBER, purchaseBonus: null }, ASK)).toBeNull();
  });
});

describe("les nombres du serveur", () => {
  it("jamais un essai photo quand l'essayage est éteint ; un abonné repousse seulement sa limite", async () => {
    const { rewardGain, rewardText } = (await start()).rewards;
    const { fr } = await import("../src/i18n/fr");
    // Insécables (relecture) : un nombre ne reste pas seul en fin de ligne.
    expect(rewardText(rewardGain(MEMBER)!, fr.rewards.gain)).toBe("100\u00a0recherches et 5\u00a0essais photo de plus");
    const say = (status: MembershipStatus) => rewardText(rewardGain(status)!, fr.rewards.gain).replaceAll("\u00a0", " ");
    expect(say(MEMBER)).toBe("100 recherches et 5 essais photo de plus");
    expect(say({ ...MEMBER, photos: null })).toBe("100 recherches de plus");
    expect(say({ ...MEMBER, purchaseBonus: { searches: 0, photos: 1 } })).toBe("1 essai photo de plus");
    expect(say({ ...MEMBER, formula: "video", searches: null, purchaseBonus: { searches: 100, photos: 0 } })).toBe("100 recherches de plus avant une pause possible");
    expect(rewardGain(null)).toBeNull();
  });

  it("le texte validé, mot pour mot", async () => {
    const { fr } = await import("../src/i18n/fr");
    expect(fr.rewards.title).toBe("Vos achats vous rapportent");
    expect(fr.rewards.body(fr.rewards.gain.both(100, 5)).replace(/\u00a0/g, " ")).toBe(
      "À chaque achat dans une boutique partenaire : 100 recherches et 5 essais photo de plus. La boutique nous signale votre achat et peut nous verser une commission. Vous payez le même prix."
    );
    expect([fr.rewards.without, fr.rewards.activate, fr.rewards.reversible]).toEqual(["Ouvrir sans", "Activer", "Votre choix se change à tout moment dans Réglages."]);
  });
});

describe("l'écran", () => {
  const src = join(__dirname, "../src");
  const read = (file: string) => readFileSync(join(src, file), "utf8");
  const question = read("components/reward-question.tsx");

  it("deux réponses de même poids ; tirer la feuille ouvre la boutique et vaut un refus", () => {
    expect(question.match(/<Button variant="secondary" plain/g)).toHaveLength(2);
    expect(question.match(/style=\{each\}/g)).toHaveLength(2);
    expect(question).toMatch(/onClose=\{openWithout\}[\s\S]*?closeViaVisible/);
    expect(question).toMatch(/function openWithout\(\) \{\s*if \(!first\(\)\) return;\s*leaveFor\(question\.url\);[\s\S]*?chooseRewards\(false\)/);
  });

  it("iPhone : la boutique s'ouvre une fois la feuille partie, et même si la feuille n'est jamais venue", () => {
    expect(question).toContain('afterSheetClose(Platform.OS !== "ios")');
    expect(question).toContain("onDismiss={next.flush}");
    expect(question).toContain("QUESTION_SHOWN_TIMEOUT_MS");
  });

  it("une boutique ouverte depuis une feuille ou une fenêtre y a sa place pour la question", () => {
    // L'iPhone n'ouvre une fenêtre que depuis celle du dessus : sans cette place, la question ne viendrait pas.
    const files = readdirSync(src, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".tsx") && !file.endsWith(".web.tsx"));
    const openers = files.filter((file) => /openMerchantLink\(|<MerchantLinkButton/.test(read(file)) && /<Sheet\s|<Modal\s/.test(read(file)));
    expect(openers.length).toBeGreaterThan(0);
    for (const file of [...openers, "components/tryon-cabin.tsx", "app/(app)/_layout.tsx"]) expect(read(file), file).toContain("<RewardQuestionHost />");
  });
});
