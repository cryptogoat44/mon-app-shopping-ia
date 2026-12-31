import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MembershipStatus, ReportedPurchase } from "@monapp/shared-types";

// L'achat signalé par la boutique (décisions du fondateur du 30 décembre 2026) : il arrive tout seul, une seule fois, quand
// l'écran est calme, et n'annonce que ce que le serveur a dit. Logique pure et lecture des sources, comme les autres tests.
const { authorizedFetch } = vi.hoisted(() => ({ authorizedFetch: vi.fn() }));
vi.mock("../src/lib/api", () => ({ authorizedFetch }));

import { en } from "../src/i18n/en";
import { fr } from "../src/i18n/fr";
import { calmScreen, createPurchaseArrivals, lookForPurchases, onLookForPurchases, type Arrival, type ArrivalSources } from "../src/lib/purchase-arrivals";
import { neighboursOf, partyOf } from "../src/lib/purchase-party";
import { answerReportedPurchase, fetchReportedPurchases, readAskAgain, readPurchaseAnswer, readReportedPurchases } from "../src/lib/purchases-api";
import type { YesOutcome } from "../src/lib/purchase-question";
import { notificationHref, notificationTarget } from "../src/lib/push-state";
import { givenGain, rewardText } from "../src/lib/rewards";
import { SHOP_SILENCE_MS, VISIT_KEPT_MS, claimPieceQuestion, doubtsLeftAlone, forgetShopVisits, noteShopVisit, passDoubt, shopVisitsKey, silentVisit, type ShopVisit } from "../src/lib/shop-visits";
import { countWindow, onWindowsChange, windowsOpen } from "../src/lib/open-windows";

const SRC = join(__dirname, "../src");
const read = (path: string) => readFileSync(join(SRC, path), "utf8");
const code = (path: string) =>
  read(path)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*(\{\/\*.*\*\/\}|\/\/.*)$/gm, "");

const purchase = (id: string, sure = true): ReportedPurchase => ({ id, sure, matchId: `m-${id}`, title: `Pièce ${id}`, imageUrl: `https://images.example/${id}.jpg`, imageHdUrl: null, merchantName: "Maison Rivière" });
const added: YesOutcome = { kind: "added", vaultItemId: "v-1", alreadyInVault: false, verified: true, gain: { searches: 100, photos: 5 } };
const visit = (id: string, at: number): ShopVisit => ({ matchId: `m-${id}`, title: `Pièce ${id}`, imageUrl: `https://images.example/${id}.jpg`, imageHdUrl: null, context: "result", at });

/** L'app, son serveur, et ce qui paraît à l'écran. */
function app(change: Partial<ArrivalSources> = {}) {
  const screen = { calm: true, shown: null as Arrival | null, history: [] as string[] };
  const from = {
    reported: vi.fn(async (): Promise<ReportedPurchase[]> => []),
    accept: vi.fn(async (): Promise<YesOutcome> => added),
    neighbours: vi.fn(async () => []),
    silent: vi.fn(async (): Promise<ShopVisit | null> => null),
    claim: vi.fn(async () => true),
    quiet: () => screen.calm,
    show: (arrival: Arrival | null) => {
      screen.shown = arrival;
      if (arrival) screen.history.push(`${arrival.kind} ${arrival.target.matchId}`);
    },
    ...change,
  };
  return { screen, from, arrivals: createPurchaseArrivals(from) };
}

describe("un achat sûr", () => {
  it("la pièce est d'abord ajoutée, puis fêtée avec ce que le serveur a dit ; une seule fois", async () => {
    const reported = vi.fn().mockResolvedValueOnce([purchase("a")]).mockResolvedValue([]);
    const { screen, from, arrivals } = app({ reported });
    await arrivals.refresh();
    expect(from.accept).toHaveBeenCalledWith("a");
    expect(screen.shown).toMatchObject({ kind: "party", target: { title: "Pièce a" }, party: { vaultItemId: "v-1", verified: true, gain: { searches: 100, photos: 5 } } });
    arrivals.close();
    expect(screen.shown).toBeNull();
    await arrivals.refresh();
    expect(screen.history).toEqual(["party m-a"]);
  });

  it("l'écran n'est pas calme (une vidéo, une autre feuille, un message) : rien n'est ajouté ni montré avant qu'il le soit", async () => {
    const { screen, from, arrivals } = app({ reported: async () => [purchase("a")] });
    screen.calm = false;
    await arrivals.refresh();
    expect(from.accept).not.toHaveBeenCalled();
    screen.calm = true;
    await arrivals.settle();
    expect(screen.history).toEqual(["party m-a"]);
  });

  it("une feuille s'ouvre pendant l'ajout : la fête attend, sans rien ajouter de nouveau", async () => {
    let answer = (_: YesOutcome) => {};
    const accept = vi.fn(() => new Promise<YesOutcome>((resolve) => (answer = resolve)));
    const { screen, arrivals } = app({ reported: async () => [purchase("a")], accept });
    const asked = arrivals.refresh();
    await vi.waitFor(() => expect(accept).toHaveBeenCalled());
    screen.calm = false;
    answer(added);
    await asked;
    expect(screen.shown).toBeNull();
    screen.calm = true;
    await arrivals.settle();
    expect(screen.history).toEqual(["party m-a"]);
    expect(accept).toHaveBeenCalledTimes(1);
  });

  it("plusieurs achats : l'un après l'autre, jamais deux feuilles à la fois", async () => {
    const { screen, arrivals } = app({ reported: async () => [purchase("a"), purchase("b", false), purchase("c")] });
    await arrivals.refresh();
    await arrivals.settle();
    expect(screen.history).toEqual(["party m-a"]);
    arrivals.close();
    await arrivals.settle();
    arrivals.close();
    await arrivals.settle();
    expect(screen.history).toEqual(["party m-a", "doubt m-b", "party m-c"]);
  });

  it("déjà dans Mes achats, ou plus en attente : aucune fête, la suivante passe", async () => {
    const accept = vi.fn<ArrivalSources["accept"]>().mockResolvedValueOnce({ ...added, alreadyInVault: true }).mockResolvedValueOnce({ kind: "failed" }).mockResolvedValue(added);
    const { screen, arrivals } = app({ reported: async () => [purchase("a"), purchase("b"), purchase("c")], accept });
    await arrivals.refresh();
    expect(screen.history).toEqual(["party m-c"]);
  });

  it("panne ou réseau coupé : rien ne s'affiche ; redemandé à la prochaine ouverture", async () => {
    const reported = vi.fn<ArrivalSources["reported"]>().mockRejectedValueOnce(new TypeError("réseau")).mockResolvedValue([purchase("a")]);
    const accept = vi.fn<ArrivalSources["accept"]>().mockRejectedValueOnce(new Error("500")).mockResolvedValue(added);
    const { screen, from, arrivals } = app({ reported, accept });
    await arrivals.refresh();
    expect(from.silent).not.toHaveBeenCalled();
    await arrivals.refresh();
    await arrivals.settle();
    expect(screen.history).toEqual([]);
    expect(accept).toHaveBeenCalledTimes(1);
    await arrivals.refresh();
    expect(screen.history).toEqual(["party m-a"]);
  });

  it("l'iPhone n'a pas montré la feuille : elle revient à la prochaine ouverture, sans être ajoutée deux fois", async () => {
    const reported = vi.fn().mockResolvedValueOnce([purchase("a")]).mockResolvedValue([]);
    const { screen, from, arrivals } = app({ reported });
    await arrivals.refresh();
    arrivals.missed();
    await arrivals.settle();
    expect(screen.shown).toBeNull();
    await arrivals.refresh();
    expect(screen.history).toEqual(["party m-a", "party m-a"]);
    expect(from.accept).toHaveBeenCalledTimes(1);
  });

  it("compte refermé pendant la demande : rien ne paraît", async () => {
    const { screen, arrivals } = app({ reported: async () => [purchase("a")] });
    const asked = arrivals.refresh();
    arrivals.stop();
    await asked;
    expect(screen.history).toEqual([]);
  });
});

describe("dans le doute", () => {
  it("« C'est bien cette pièce ? » : rien n'est ajouté sans « Oui » ; fermée, elle ne revient pas tant que l'app reste ouverte", async () => {
    const { screen, from, arrivals } = app({ reported: async () => [purchase("a", false)] });
    await arrivals.refresh();
    expect(screen.history).toEqual(["doubt m-a"]);
    expect(from.accept).not.toHaveBeenCalled();
    arrivals.close();
    await arrivals.refresh();
    expect(screen.history).toEqual(["doubt m-a"]);
  });

  it("fermée deux fois sans réponse : plus jamais pour cet achat, sur cet appareil", async () => {
    const store = memory();
    await passDoubt(store, "u-1", "a", 10);
    expect([...(await doubtsLeftAlone(store, "u-1", 20))]).toEqual([]);
    await passDoubt(store, "u-1", "b", 30);
    await passDoubt(store, "u-1", "a", 40);
    expect([...(await doubtsLeftAlone(store, "u-1", 50))]).toEqual(["a"]);
  });
});

function memory() {
  const kept = new Map<string, string>();
  return { getItem: async (key: string) => kept.get(key) ?? null, setItem: async (key: string, value: string) => void kept.set(key, value), kept };
}

describe("une boutique partenaire restée muette", () => {
  const now = Date.UTC(2026, 11, 30, 9);

  it("la question vient après un jour, pour la dernière boutique ouverte, et une seule fois pour toutes celles en retard", async () => {
    const store = memory();
    await noteShopVisit(store, "u-1", visit("a", now));
    await noteShopVisit(store, "u-1", visit("b", now + 60_000));
    expect(await silentVisit(store, "u-1", now + SHOP_SILENCE_MS - 1)).toBeNull();
    const late = now + SHOP_SILENCE_MS + 60_000;
    await noteShopVisit(store, "u-1", visit("c", late - 1000));
    expect(await silentVisit(store, "u-1", late)).toMatchObject({ matchId: "m-b" });
    expect(await claimPieceQuestion(store, "u-1", "m-b", late, "forget")).toBe(true);
    expect(await silentVisit(store, "u-1", late)).toBeNull();
    // Celle ouverte il y a une seconde garde son propre jour.
    expect(await silentVisit(store, "u-1", late + SHOP_SILENCE_MS)).toMatchObject({ matchId: "m-c" });
  });

  it("une fois par pièce, pour toujours, même rouverte ; un autre compte a sa propre mémoire", async () => {
    const store = memory();
    expect(await claimPieceQuestion(store, "u-1", "m-a", now)).toBe(true);
    expect(await claimPieceQuestion(store, "u-1", "m-a", now)).toBe(false);
    await noteShopVisit(store, "u-1", visit("a", now));
    expect(await silentVisit(store, "u-1", now + 2 * SHOP_SILENCE_MS)).toBeNull();
    expect(await claimPieceQuestion(store, "u-2", "m-a", now)).toBe(true);
  });

  it("signalée par la boutique, trop ancienne ou illisible : rien à demander", async () => {
    const store = memory();
    await noteShopVisit(store, "u-1", visit("a", now));
    await forgetShopVisits(store, "u-1", ["m-a"], now);
    expect(await silentVisit(store, "u-1", now + 2 * SHOP_SILENCE_MS)).toBeNull();
    await noteShopVisit(store, "u-1", visit("b", now));
    expect(await silentVisit(store, "u-1", now + VISIT_KEPT_MS + 1)).toBeNull();
    store.kept.set(shopVisitsKey("u-1"), "{abîmé");
    expect(await silentVisit(store, "u-1", now)).toBeNull();
    store.kept.set(shopVisitsKey("u-1"), JSON.stringify({ visits: [{ matchId: 3 }, null], asked: "non" }));
    expect(await silentVisit(store, "u-1", now)).toBeNull();
  });

  it("deux écritures à la fois ne se perdent pas ; dix visites au plus", async () => {
    const store = memory();
    await Promise.all(Array.from({ length: 14 }, (_, index) => noteShopVisit(store, "u-1", visit(String(index), now + index))));
    const kept = JSON.parse(store.kept.get(shopVisitsKey("u-1"))!) as { visits: ShopVisit[] };
    expect(kept.visits.map((one) => one.matchId)).toEqual(Array.from({ length: 10 }, (_, index) => `m-${index + 4}`));
  });

  it("elle passe après les achats signalés, et sa place est réservée avant de paraître", async () => {
    const late = visit("z", now);
    const { screen, from, arrivals } = app({ silent: vi.fn(async () => late) });
    await arrivals.refresh();
    expect(from.claim).toHaveBeenCalledWith(late);
    expect(screen.history).toEqual(["silent m-z"]);
    const reported = app({ silent: vi.fn(async () => late), reported: async () => [purchase("a")] });
    await reported.arrivals.refresh();
    reported.arrivals.close();
    await reported.arrivals.settle();
    expect(reported.screen.history).toEqual(["party m-a"]);
    const already = app({ silent: async () => late, claim: async () => false });
    await already.arrivals.refresh();
    expect(already.screen.history).toEqual([]);
  });

  it("au retour d'une boutique partenaire, rien n'est demandé tout de suite ; affiliation éteinte, tout reste comme avant", () => {
    const hook = code("lib/use-purchase-question.ts");
    expect(hook).toContain("if (back.target.partner && purchasesCanBeReported()) void remember(back).catch(() => {}).then(() => lookForPurchases(true));\n      else afterBrowser.schedule(() => void show(back));");
    expect(hook).toContain("(!purchasesCanBeReported() || (await claimPieceQuestion(");
  });
});

describe("de retour d'une boutique partenaire", () => {
  it("le serveur le sait et relit les achats chez le réseau ; l'app redemande une fois, sans rien montrer d'ici là", () => {
    const host = code("components/purchase-arrivals.tsx");
    expect(host).toContain("const { purchases, askAgainInMs } = await fetchReportedPurchases(fromShop);\n      if (askAgainInMs !== null) askAgain(askAgainInMs);");
    // Redemandé sans dire « de retour d'une boutique » : le serveur ne propose donc plus d'attendre, et l'app s'arrête là.
    expect(host).toContain("clearTimeout(again);\n          again = setTimeout(() => void current.refresh(), inMs);");
    expect(host).toContain("onLookForPurchases((fromShop) => look.current(true, fromShop))");
  });

  it("une demande déjà en route : refaite juste après, une fois, en disant d'où il revient", async () => {
    let answer: (purchases: ReportedPurchase[]) => void = () => {};
    const reported = vi.fn((fromShop: boolean) => (fromShop ? Promise.resolve([purchase("a")]) : new Promise<ReportedPurchase[]>((resolve) => (answer = resolve))));
    const { screen, arrivals } = app({ reported });
    const opening = arrivals.refresh();
    void arrivals.refresh(true);
    void arrivals.refresh(true);
    await arrivals.refresh();
    expect(reported.mock.calls).toEqual([[false]]);
    answer([]);
    await opening;
    expect(reported.mock.calls).toEqual([[false], [true]]);
    expect(screen.history).toEqual(["party m-a"]);
  });

  it("chaque écran qui écoute est prévenu ; une notification ne vaut pas un retour de boutique", () => {
    const heard: boolean[] = [];
    const stop = onLookForPurchases((fromShop) => heard.push(fromShop));
    lookForPurchases(true);
    lookForPurchases();
    stop();
    lookForPurchases(true);
    expect(heard).toEqual([true, false]);
  });

  it("la notification reçue app ouverte : l'écran s'ouvre tout seul, sans bannière en plus", () => {
    expect(code("lib/push.ts")).toMatch(/const kind = notificationTarget\(data\)\?\.kind;\n {6}const confirmed = kind === "purchases";\n {6}if \(confirmed\) purchase\(\);\n[\s\S]{0,200}\n {6}const show = !confirmed && shouldShowBanner\(data\);/);
  });
});

describe("ce que dit le serveur", () => {
  const json = (body: unknown) => new Response(JSON.stringify(body));
  beforeEach(() => authorizedFetch.mockReset());

  it("les deux appels, et rien d'autre", async () => {
    authorizedFetch.mockImplementation(async () => json({ purchases: [purchase("a")] }));
    expect(await fetchReportedPurchases()).toEqual({ purchases: [purchase("a")], askAgainInMs: null });
    authorizedFetch.mockImplementation(async () => json({ vaultItemId: "v-1", alreadyInVault: false, verified: true, bonus: { searches: 100, photos: 5 } }));
    expect(await answerReportedPurchase("a/b", "yes")).toEqual({ vaultItemId: "v-1", alreadyInVault: false, verified: true, reported: false, bonus: { searches: 100, photos: 5 } });
    expect(authorizedFetch.mock.calls).toEqual([
      ["/api/purchases/reported", { cache: "no-store" }],
      ["/api/purchases/reported/a%2Fb", { method: "POST", body: JSON.stringify({ answer: "yes" }) }],
    ]);
  });

  it("de retour d'une boutique, l'app le dit ; le temps avant de redemander reste raisonnable, ou absent", async () => {
    authorizedFetch.mockImplementation(async () => json({ purchases: [], askAgainInMs: 8_000 }));
    expect(await fetchReportedPurchases(true)).toEqual({ purchases: [], askAgainInMs: 8_000 });
    expect(authorizedFetch.mock.calls).toEqual([["/api/purchases/reported?from=shop", { cache: "no-store" }]]);
    expect([1, 999_999, 0, -5, "8000", 1.5, null, undefined].map((askAgainInMs) => readAskAgain({ askAgainInMs }))).toEqual([1_000, 60_000, null, null, null, null, null, null]);
    expect(readAskAgain(null)).toBeNull();
  });

  it("une réponse abîmée ne vaut rien ; un serveur plus ancien ne dit ni mention ni récompense", () => {
    expect(readReportedPurchases(null)).toEqual([]);
    expect(readReportedPurchases({ purchases: "non" })).toEqual([]);
    expect(readReportedPurchases({ purchases: [{ ...purchase("a"), sure: "oui" }, { ...purchase("b"), imageUrl: "javascript:alert(1)" }, { ...purchase("c"), imageHdUrl: undefined, merchantName: 4 }] })).toEqual([{ ...purchase("c"), merchantName: null }]);
    expect(readPurchaseAnswer("oui")).toBeNull();
    expect(readPurchaseAnswer({ vaultItemId: "v-1", alreadyInVault: false })).toEqual({ vaultItemId: "v-1", alreadyInVault: false, verified: false, reported: false, bonus: null });
    // Jamais les deux mentions à la fois : la vente acceptée l'emporte.
    expect(readPurchaseAnswer({ vaultItemId: "v-1", verified: true, reported: true })).toMatchObject({ verified: true, reported: false });
    expect(readPurchaseAnswer({ vaultItemId: "v-1", reported: true })).toMatchObject({ verified: false, reported: true });
    expect(readPurchaseAnswer({ vaultItemId: "v-1", bonus: { searches: "100", photos: 5 } })?.bonus).toBeNull();
  });
});

describe("la fête", () => {
  const MEMBER = { searches: { limit: 250, remaining: 12 }, photos: { limit: 5, remaining: 0 }, purchaseBonus: { searches: 1, photos: 1 } } as MembershipStatus;
  const gain = (bonus: { searches: number; photos: number } | null, from: MembershipStatus | null = MEMBER, words = fr.purchaseParty.gain) => {
    const given = givenGain(from, bonus);
    return given && rewardText(given, words).replace(/\u00a0/g, " ");
  };

  it("les crédits vraiment donnés, jamais un chiffre écrit dans l'app", () => {
    expect(gain({ searches: 100, photos: 5 })).toBe("+ 100 recherches et + 5 essais photo");
    expect(gain({ searches: 40, photos: 2 })).toBe("+ 40 recherches et + 2 essais photo");
    expect(gain({ searches: 1, photos: 0 })).toBe("+ 1 recherche");
    expect(gain({ searches: 0, photos: 1 })).toBe("+ 1 essai photo");
    expect(gain({ searches: 100, photos: 5 }, MEMBER, en.purchaseParty.gain)).toBe("+ 100 searches and + 5 photo try-ons");
    // L'essayage éteint : jamais un essai photo. Un abonné aussi a un nombre de recherches : elles s'y ajoutent.
    expect(gain({ searches: 100, photos: 5 }, { ...MEMBER, photos: null })).toBe("+ 100 recherches");
    expect(gain({ searches: 100, photos: 0 }, { ...MEMBER, searches: null })).toBe("+ 100 recherches");
    expect(gain(null)).toBeNull();
    expect(gain({ searches: 0, photos: 0 })).toBeNull();
    for (const file of ["components/purchase-party.tsx", "components/purchase-arrivals.tsx", "lib/purchase-party.ts", "lib/purchase-arrivals.ts"]) expect(code(file), file).not.toMatch(/\b(100|5) ?(recherches|essais)|searches: \d|photos: \d/);
  });

  it("« Achat signalé » tant que la boutique peut refuser, « Achat vérifié » ensuite ; rien après un simple « Oui »", () => {
    expect(partyOf(added as Extract<YesOutcome, { kind: "added" }>, []).verified).toBe(true);
    expect(partyOf({ kind: "added", vaultItemId: "v-1", alreadyInVault: false }, [])).toEqual({ vaultItemId: "v-1", alreadyInVault: false, verified: false, reported: false, gain: null, audience: "setting", neighbours: [] });
    const uses = files(SRC).filter((file) => /purchaseParty[\s\S]*\bverified\b|text\.verified/.test(read(file)) && !file.startsWith("i18n/"));
    expect(uses).toContain("components/purchase-party.tsx");
    expect(code("components/purchase-party.tsx").match(/text\.verified/g)).toHaveLength(1);
    expect(code("components/purchase-arrivals.tsx")).toContain("return { kind: \"added\", vaultItemId, alreadyInVault, verified, reported, gain:");
    // Une vente en attente n'est ni « vérifiée » ni « confirmée », dans aucune langue (consigne du 30 décembre 2026).
    for (const catalogue of [fr, en])
      for (const words of [catalogue.purchaseParty.reported, catalogue.profile.reported, catalogue.profile.reportedShort]) expect(words).not.toMatch(/vérifi|confirm|verif/i);
    expect([fr.profile.reported, fr.profile.reportedShort]).toEqual(["Achat signalé par la boutique", "Achat signalé"]);
  });

  it("ajoutée toute seule : « Vous seul la voyez. », et la montrer est un geste ; ajoutée par « Oui » : son réglage, comme avant", () => {
    const own = { kind: "added", vaultItemId: "v-1", alreadyInVault: false } as const;
    expect(partyOf(own, []).audience).toBe("setting");
    expect(partyOf({ ...own, reported: true, signalled: true }, []).audience).toBe("self");
    // Déjà dans Mes achats avant le signalement : rien n'a changé pour elle, rien n'est dit.
    expect(partyOf({ ...own, alreadyInVault: true, signalled: true }, []).audience).toBeNull();
    expect(code("components/purchase-arrivals.tsx")).toContain("signalled: true };");
    const party = code("components/purchase-party.tsx");
    expect(party).toContain('party.audience === "setting" && vaultShownNow(profile) ? text.friends : null');
    expect(party).toContain('{party.audience === "self" ? (');
    // Le bouton seulement si son réglage montre ses achats : sinon, personne ne la verrait.
    expect(party).toContain("canShow={vaultShownNow(profile)}");
    expect(party).toContain("await updateVaultItem(vaultItemId, { friendsSee: next });");
    expect([fr.purchaseParty.onlyYou, fr.purchaseParty.showFriends, fr.purchaseParty.keepToMyself]).toEqual(["Vous seul la voyez.", "Montrer à mes amis", "Garder pour moi"]);
    const detail = code("app/(app)/vault-item/[id].tsx");
    expect(detail).toContain("{item.friendsSee !== undefined && vaultShownNow(profile) ? (");
    expect(detail).toContain("vaultItemNote(profile, item)");
  });

  it("ses deux derniers achats, sans la pièce ; trop lents ou en panne, elle se passe d'eux", async () => {
    const item = (id: string) => ({ id, productMatchId: `m-${id}`, imageUrl: `https://images.example/${id}.jpg`, imageHdUrl: null });
    const page = { items: ["a", "b", "c", "d"].map(item) } as never;
    expect((await neighboursOf("m-b", async () => page)).map((one) => one.id)).toEqual(["a", "c"]);
    expect(await neighboursOf("m-b", async () => Promise.reject(new Error("500")))).toEqual([]);
    expect(await neighboursOf("m-b", () => new Promise(() => {}), 5)).toEqual([]);
  });

  it("une seule fois, sur le fil de l'affichage, et immobile avec « Réduire les animations »", () => {
    const party = code("components/purchase-party.tsx");
    expect(party).toContain("const PartyScene = memo(function PartyScene(");
    expect(party).toContain("const [still] = useState(reduceMotionNow);");
    expect(party).toContain("new Animated.Value(still ? 1 : 0)");
    expect(party).toContain("if (still || drop === null) return;");
    // La feuille grandit vers le haut : la photo part de la place de sa vignette, mesurée au toucher de « Oui ».
    expect(party).toContain("useState<number | null>(still || from === null ? 0 : null)");
    expect(code("components/purchase-question-sheet.tsx")).toContain("if (height > 0) thumbTop.current = top;");
    expect(party).toContain("{still ? null : (");
    expect(party).not.toMatch(/Animated\.loop|transformOrigin|useNativeDriver: false/);
    // Les boutons ne montent pas : ils servent dès la première image.
    const buttons = party.slice(party.indexOf("<Text style={styles.share}"), party.indexOf("const PartyScene"));
    expect(buttons).toContain("purchaseQuestion.publish");
    expect(buttons).not.toContain("<Rise");
  });

  it("« Publier » : la publication qui existe déjà, la pièce choisie, et rien ne part sans son bouton", () => {
    const publish = code("app/(app)/post-item/new.tsx");
    expect(publish).toContain('useState<"photo" | "vault">(bought ? "vault" : "photo")');
    expect(publish).toContain("useState<string | null>(bought ?? null)");
    expect(publish.match(/sharePurchasePost\(/g)).toHaveLength(1);
    expect(publish.indexOf("sharePurchasePost(")).toBeGreaterThan(publish.indexOf("async function handleSubmit()"));
    // La pièce choisie d'avance n'est pas une saisie : « Annuler » ne demande rien.
    expect(publish).toContain("vaultItemId !== (bought ?? null)");
  });

  it("jamais le suivi de commande : son croquis n'est pas validé", () => {
    expect(JSON.stringify([fr.purchaseParty, en.purchaseParty])).not.toMatch(/commande|order/i);
  });
});

describe("la notification", () => {
  it("« La boutique nous signale votre achat. » ouvre Mes achats et demande tout de suite", () => {
    expect(notificationTarget({ screen: "purchases" })).toEqual({ kind: "purchases" });
    expect(notificationTarget({ screen: "purchases", title: "Veste" })).toBeNull();
    expect(notificationHref({ kind: "purchases" })).toEqual({ pathname: "/profile", params: { segment: "vault" } });
    const look = vi.fn();
    const stop = onLookForPurchases(look);
    lookForPurchases();
    stop();
    lookForPurchases();
    expect(look).toHaveBeenCalledTimes(1);
  });
});

describe("quand l'écran est calme", () => {
  it("les onglets, un résultat, la fiche d'une Envie ou d'un achat ; jamais une vidéo, un entourage, une recherche, une conversation ou un formulaire", () => {
    for (const calm of ["(app)/(tabs)", "(app)/(tabs)/feed", "(app)/(tabs)/messages", "(app)/(tabs)/profile", "(app)/envie", "(app)/spot/result", "(app)/vault-item/[id]"]) expect(calmScreen(calm.split("/")), calm).toBe(true);
    for (const busy of ["spot/lecteur", "spot/piece-video", "spot/video", "spot/ciblage", "spot/lancer", "spot/analysis", "conversation", "post-item/new", "vault-item/new", "settings", "ma-formule", "publication"]) expect(calmScreen(["(app)", ...busy.split("/")]), busy).toBe(false);
    expect(calmScreen(["bienvenue"])).toBe(false);
    expect(calmScreen([""])).toBe(false);
  });

  it("chaque fenêtre de l'app se compte, et se décompte une seule fois", () => {
    const heard = vi.fn();
    const stop = onWindowsChange(heard);
    const first = countWindow();
    const second = countWindow();
    first();
    first();
    expect(windowsOpen()).toBe(true);
    second();
    expect(windowsOpen()).toBe(false);
    expect(heard).toHaveBeenCalledTimes(4);
    stop();
    const windows = files(SRC).filter((file) => /<Modal\b/.test(code(file)));
    expect(windows.length).toBeGreaterThan(4);
    for (const file of windows) expect(code(file), file).toMatch(/useWindowOpen\(/);
  });

  it("à l'ouverture et à chaque retour au premier plan ; jamais sans affiliation", () => {
    const host = code("components/purchase-arrivals.tsx");
    expect(host).toContain("useForegroundReturn(() => look.current());");
    expect(host).toContain("return userId && known ? <ArrivalsHost key={userId} userId={userId} /> : null;");
    for (const calm of ["openingOver &&", "calm.current &&", "!windowsOpen() &&", "rewardQuestion() === null &&", "!isWriting();"]) expect(host).toContain(calm);
    expect(code("app/(app)/_layout.tsx")).toContain("<PurchaseArrivals />");
  });
});

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.tsx?$/.test(name) ? [relative(SRC, path)] : [];
  });
}
