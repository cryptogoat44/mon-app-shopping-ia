import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MembershipOffer, MembershipStatus, TryonStatus } from "@monapp/shared-types";
import { APP_NAME_DISPLAY } from "../src/constants/brand";
import { setActiveLocale } from "../src/i18n";
import { formulesText } from "../src/i18n/formules";
import { formulesEn } from "../src/i18n/formules-en";
import { formulesFr } from "../src/i18n/formules-fr";
import { counterLines, dropSentence, firstChoice, formatLive, hasSubscription, isRunning, memberSees, mirrorRules, monthlySearches, offerLines, outcomeNotice, periodSentence } from "../src/lib/formulas";

// Les formules et l'abonnement : le catalogue (à part de fr.ts, tests/i18n.test.ts ne le lit pas), ce que les écrans montrent,
// et la règle du lot : aucun nombre ni aucun prix écrit dans l'app. Les nombres d'ici sont inventés.

/** Tous les textes d'un catalogue, fonctions appelées avec des valeurs d'exemple. */
function texts(node: unknown, args: readonly unknown[] = [2, 3]): string[] {
  if (typeof node === "string") return [node];
  if (typeof node === "function") return [String(node(...args))];
  if (node && typeof node === "object") return Object.values(node).flatMap((value) => texts(value, args));
  return [];
}
function keys(node: unknown, prefix = ""): string[] {
  if (!node || typeof node !== "object") return [`${prefix}:${typeof node}`];
  return Object.entries(node).flatMap(([key, value]) => keys(value, prefix ? `${prefix}.${key}` : key));
}
const read = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");
/** Un fichier sans ses commentaires. */
const code = (path: string) =>
  read(path)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|\s)\/\/.*$/gm, "");

const offer = (over: Partial<MembershipOffer> = {}): MembershipOffer => ({ formula: "video", productId: "essai.video", photos: 42, videos: 7, liveMinutes: 0, fairUseSearches: 1234, ...over });
const mirror = offer({ formula: "miroir", productId: "essai.miroir", photos: 84, videos: 14, liveMinutes: 21 });
const status = (over: Partial<MembershipStatus> = {}): MembershipStatus => ({
  formula: "gratuit",
  periodEnd: "2031-01-14T09:30:00.000Z",
  resetsOn: "2031-01-14",
  willRenew: null,
  searches: { limit: 77, remaining: 66 },
  photos: { limit: 9, remaining: 6 },
  videos: null,
  live: null,
  purchaseBonus: null,
  offers: [offer(), mirror],
  ...over,
});
const subscriber = (over: Partial<MembershipStatus> = {}) =>
  status({ formula: "miroir", willRenew: true, searches: null, photos: { limit: 84, remaining: 80 }, videos: { limit: 14, remaining: 0 }, live: { limit: 1260, remaining: 1105 }, ...over });
const plain = String;
/** Un nombre et son mot sont liés par une espace insécable ; lue ici comme une espace. */
const spaced = (text: string | undefined) => text?.replace(/\u00a0/g, " ");

afterEach(() => setActiveLocale("fr"));

describe("catalogue des formules", () => {
  it("les deux langues ont les mêmes clés, dans le même ordre ; aucun texte vide, ni identique", () => {
    expect(keys(formulesEn)).toEqual(keys(formulesFr));
    const english = texts(formulesEn);
    expect(texts(formulesFr).filter((text, index) => text === english[index])).toEqual([]);
    for (const text of [...texts(formulesFr), ...english]) expect(text.trim(), text).not.toBe("");
  });

  it("aucun français dans l'anglais ; « vous » en français, jamais « tu »", () => {
    expect(texts(formulesEn).filter((text) => /[àâçéèêëîïôûùœ«»]|\b(vous|votre|le|la|les|des|une|pour|avec)\b/i.test(text))).toEqual([]);
    const french = texts(formulesFr).join("\n");
    expect(french).not.toMatch(/(?<!\p{L})(tu|te|toi|ton|ta|tes)(?!\p{L})|(?<!\p{L})t'/iu);
    expect(french).toMatch(/\bVotre\b/);
  });

  it("français : une espace insécable avant « : ; ! ? % » et dans les guillemets", () => {
    for (const text of texts(formulesFr)) {
      expect(text, text).not.toMatch(/(?:^|[^\u00a0])[:;!?%»]/);
      expect(text, text).not.toMatch(/«[^\u00a0]/);
    }
  });

  it("aucun nombre ni aucun prix dans les textes : seulement les « 24 heures » d'Apple et les « 14 jours » pour renoncer", () => {
    for (const path of ["i18n/formules-fr.ts", "i18n/formules-en.ts"]) {
      // `n === 1`, `n > 0` : l'accord, pas un nombre montré.
      const written = code(path).replace(/[=><]=?=?\s*[01]\b/g, "");
      expect(written.match(/\d+/g)?.filter((n) => n !== "24" && n !== "14") ?? [], path).toEqual([]);
      expect(written, path).not.toMatch(/€|EUR|\$(?!\{)/);
    }
    expect(spaced(formulesFr.offers.terms("PRIX"))).toContain("24 heures avant");
  });

  it("le singulier et le pluriel ; les fonctions acceptent aussi du texte", () => {
    expect([1, 2].map((n) => spaced(formulesFr.offers.photos(n)))).toEqual(["1 essai photo", "2 essais photo"]);
    expect([1, 2].map((n) => spaced(formulesEn.offers.photos(n)))).toEqual(["1 photo try-on", "2 photo try-ons"]);
    for (const catalog of [formulesFr, formulesEn]) for (const text of texts(catalog, ["un", "deux", "trois"])) expect(text).not.toMatch(/undefined|NaN|\[object/);
  });

  it("le nom de l'app vient de la marque ; la langue suit celle de l'app", () => {
    expect(formulesFr.outcome.otherMember).toContain(APP_NAME_DISPLAY);
    expect(code("i18n/formules-fr.ts") + code("i18n/formules-en.ts")).not.toContain(APP_NAME_DISPLAY);
    expect(formulesText.mine.free).toBe("Ma formule");
    setActiveLocale("en");
    expect(formulesText.mine.free).toBe("My plan");
  });

  it("ce qu'Apple demande près du bouton : prix, durée, renouvellement, résiliation et où", () => {
    for (const [catalog, words] of [
      [formulesFr, ["PRIX par mois", "compte Apple", "se renouvelle chaque mois", "sauf résiliation", "App Store"]],
      [formulesEn, ["PRIX per month", "Apple account", "renews every month", "unless you cancel", "App Store"]],
    ] as const) {
      for (const word of words) expect(catalog.offers.terms("PRIX")).toContain(word);
      expect(catalog.offers.subscribe("PRIX")).toContain("PRIX");
    }
  });
});

describe("« Ma formule » et « Mon abonnement »", () => {
  const { mine } = formulesFr;
  const shown = (value: MembershipStatus) => counterLines(value, mine, plain).map(({ key, value: words, share }) => [key, words, share === null ? null : Number(share.toFixed(2))]);

  it("compte gratuit : recherches et essais photo ; essayage éteint : aucun mot de l'essayage", () => {
    expect(shown(status())).toEqual([
      ["searches", "66 sur 77", 0.86],
      ["photos", "6 sur 9", 0.67],
    ]);
    expect(shown(status({ photos: null }))).toEqual([["searches", "66 sur 77", 0.86]]);
  });

  // Décision du fondateur (30 décembre 2026) : un nombre de recherches par mois, plus jamais « illimitées ».
  it("abonné : photos, vidéos, miroir à la seconde, puis ses recherches comme les autres compteurs", () => {
    expect(shown(subscriber({ searches: { limit: 1234, remaining: 1000 } }))).toEqual([
      ["photos", "80 sur 84", 0.95],
      ["videos", "0 sur 14", 0],
      ["live", "18\u00a0min\u00a025\u00a0s sur 21\u00a0min", 0.88],
      ["searches", "1000 sur 1234", 0.81],
    ]);
    // Serveur sans 0073 : le nombre du mois, sans ce qu'il en reste ; nombre inconnu : pas de ligne.
    expect(shown(subscriber()).at(-1)).toEqual(["searches", "1234 par mois", null]);
    expect(shown(subscriber({ offers: [] })).map(([key]) => key)).toEqual(["photos", "videos", "live"]);
    expect(spaced(counterLines(subscriber(), mine, plain).find(({ key }) => key === "live")?.spoken)).toBe("18 minutes 25 secondes sur 21 minutes");
  });

  it("le direct, à la seconde", () => {
    expect([0, 45, 60, 1125].map(formatLive)).toEqual(["0\u00a0s", "45\u00a0s", "1\u00a0min", "18\u00a0min\u00a045\u00a0s"]);
  });

  it("la date : renouvelée, terminée, ou seulement les compteurs quand le serveur ne sait pas", () => {
    const say = (value: MembershipStatus) => periodSentence(value, "14 janvier", mine, formulesFr.names);
    expect(say(status())).toBe("Les compteurs repartent le 14 janvier.");
    expect(say(subscriber())).toBe("Renouvelée le 14 janvier. Les compteurs repartent ce jour-là.");
    expect(say(subscriber({ willRenew: false }))).toBe("Elle se termine le 14 janvier. Vous retrouverez alors la formule gratuite.");
    expect(say(subscriber({ willRenew: null }))).toBe("Les compteurs repartent le 14 janvier.");
  });

  it("une autre formule choisie pour la suite : dite aussi après avoir fermé l'app, avec les mots de l'achat", () => {
    const say = (over: Partial<MembershipStatus>) => periodSentence(subscriber(over), "14 janvier", mine, formulesFr.names);
    expect(say({ nextFormula: "video" })).toBe("Votre formule Miroir dure jusqu'au 14 janvier, puis la formule Vidéo commence.");
    expect(formulesFr.outcome.later("Miroir", "14 janvier", "Vidéo")).toBe(`C'est noté. ${say({ nextFormula: "video" })}`);
    // La même, aucune, ou un serveur plus ancien ; résiliée ou pas encore sue, rien ne commence.
    for (const nextFormula of ["miroir", null, undefined] as const) expect(say({ nextFormula })).toBe("Renouvelée le 14 janvier. Les compteurs repartent ce jour-là.");
    expect(say({ nextFormula: "video", willRenew: false })).toMatch(/^Elle se termine le/);
    expect(say({ nextFormula: "video", willRenew: null })).toBe("Les compteurs repartent le 14 janvier.");
    expect(code("app/(app)/ma-formule.tsx")).toContain("periodSentence(status, day, mine, names)");
  });

  it("un quota qui baisse : dit avant, avec les nombres du serveur et la date ; rien quand rien ne baisse", () => {
    const say = (over: Partial<MembershipStatus>, text: typeof formulesFr.mine | typeof formulesEn.mine = mine) => spaced(dropSentence(subscriber(over), "14 janvier", text) ?? undefined);
    const quotaDrops = [
      { kind: "photos", from: 84, to: 64 },
      { kind: "live", from: 21, to: 11 },
      { kind: "searches", from: 1234, to: 1034 },
    ] as const satisfies MembershipStatus["quotaDrops"];
    expect(say({ quotaDrops: [quotaDrops[0]] })).toBe("À partir du 14 janvier, votre formule comprendra chaque mois : 64 essais photo au lieu de 84. Rien ne change avant, et vous pouvez résilier d'ici là.");
    expect(say({ quotaDrops: [...quotaDrops] })).toMatch(/chaque mois : 64 essais photo au lieu de 84, 11 minutes de miroir au lieu de 21, 1\D034 recherches au lieu de 1\D234\. Rien/);
    expect(say({ quotaDrops: [quotaDrops[0]] }, formulesEn.mine)).toContain("each month: 64 photo try-ons instead of 84. Nothing changes before then");
    expect(say({})).toBeUndefined();
    // Ce que ce membre ne voit pas (essayage éteint, mineur) ne s'annonce pas.
    expect(say({ quotaDrops: [quotaDrops[0]], photos: null })).toBeUndefined();
    expect(code("app/(app)/ma-formule.tsx")).toContain("dropSentence(status, day, mine)");
  });

  it("les recherches du mois d'un abonné : le nombre du serveur ; sinon rien", () => {
    expect(monthlySearches(subscriber())).toBe(1234);
    expect(monthlySearches(status())).toBeNull();
    expect(monthlySearches(subscriber({ offers: [] }))).toBeNull();
    expect(monthlySearches(subscriber({ searches: { limit: 1334, remaining: 0 } }))).toBe(1334);
    // Le vrai plafond de sa période, recherches gagnées comprises, passe devant celui de l'offre.
    expect(monthlySearches(subscriber({ fairUseSearches: 1334 }))).toBe(1334);
    expect(monthlySearches(subscriber({ fairUseSearches: null }))).toBe(1234);
    // Les mots validés par le fondateur, cités dans le document de l'avocat.
    expect(spaced(formulesFr.offers.searches(500))).toBe("500 recherches par mois");
    expect(formulesFr.offers.searchesMore(100)).toBe("Si vous activez les récompenses, un achat signalé par une boutique partenaire en ajoute 100, valables jusqu'au renouvellement.");
    expect(spaced(formulesEn.offers.searches(500))).toBe("500 searches per month");
    expect(formulesEn.offers.searchesMore(100)).toBe("If you turn on rewards, a purchase reported by a partner shop adds 100 more, valid until your plan renews.");
    expect(texts(formulesFr).join() + texts(formulesEn).join()).not.toMatch(/dans la journée|in one day|illimité|unlimited/i);
    // Point 27 de l'avocat (30 décembre 2026) : où la recherche s'arrête, dit avant de payer, et la même chose dans les conditions.
    const early = "Des limites par heure ou par jour, et des plafonds communs à tous les membres, peuvent l'arrêter plus tôt.";
    expect(spaced(formulesFr.offers.searchesStop(500))).toBe(`À 500 recherches, la recherche s'arrête jusqu'au renouvellement. ${early}`);
    expect(spaced(formulesEn.offers.searchesStop(500))).toBe("At 500 searches, searching stops until your plan renews. Hourly or daily limits, and caps shared by all members, can stop it sooner.");
    expect(read("legal/conditions.ts")).toContain(early);
    expect(read("legal/conditions.en.ts")).toContain("Hourly or daily limits, and caps shared by all members, can stop it sooner.");
    expect(code("app/(app)/formules.tsx")).toContain("const paidSearches = (chosen ?? sold?.offers[0])?.fairUseSearches ?? 0;");
    // Ce qu'un achat ajoute ne se dit que si le serveur a ouvert les récompenses.
    expect(code("app/(app)/formules.tsx")).toContain("const gain = rewardGain(sold);");
  });

  // Avocat, 30 décembre 2026 : la durée d'une séance et la façon de compter se disent avant l'achat ; le serveur donne la durée.
  it("les règles du miroir, avant « S'abonner » : la durée du serveur, la seconde, la quatrième fin non signalée", () => {
    const rules = (offers: MembershipOffer[], text: Pick<typeof formulesFr, "offers" | "mine"> = formulesFr) => mirrorRules(subscriber({ offers }), text);
    expect(rules([offer()])).toBeNull();
    expect(spaced(rules([offer(), { ...mirror, liveSessionSeconds: 180 }])!)).toBe(
      "Miroir : une séance dure 3 minutes au plus. Le temps de miroir est compté à la seconde, même si la séance s'arrête sur une panne. Si la fin d'une séance ne nous est pas signalée, à partir de la quatrième fois du mois, elle est comptée comme si elle avait duré jusqu'au bout."
    );
    expect(spaced(rules([{ ...mirror, liveSessionSeconds: 90 }], formulesEn as unknown as typeof formulesFr)!)).toContain("Mirror: a session lasts 1 minute 30 seconds at most. ");
    // Durée inconnue : le reste se dit quand même.
    expect(rules([mirror])).toBe(formulesFr.offers.mirrorCount);
    const paywall = code("app/(app)/formules.tsx");
    expect(paywall).toMatch(/const rules = sold \? mirrorRules\(sold, formulesText\) : null;/);
    expect(paywall).toContain('testID="regles-du-miroir"');
    // Le serveur : trois fois d'indulgence, puis la durée accordée en entier.
    expect(readFileSync(join(__dirname, "../../backend/supabase/migrations/0063_formules.sql"), "utf8")).toMatch(/\) >= 3 then p_event\.max_seconds else least\(p_seconds, p_event\.max_seconds\) end;/);
  });
});

describe("ce qui n'a pas ouvert de formule", () => {
  const text = formulesFr.outcome;

  it("refermé : rien ; sinon une phrase, et une sortie quand l'abonnement est à un autre compte", () => {
    expect(outcomeNotice({ kind: "cancelled" }, text, "buy")).toBeNull();
    expect(outcomeNotice({ kind: "failed" }, text, "buy")).toEqual({ text: text.failed, failed: true, manage: false });
    expect(outcomeNotice({ kind: "failed" }, text, "restore")).toEqual({ text: text.restoreFailed, failed: true, manage: false });
    expect(outcomeNotice({ kind: "kept" }, text, "buy")).toEqual({ text: text.kept, failed: false, manage: false });
    expect(outcomeNotice({ kind: "otherMember" }, text, "buy")).toEqual({ text: text.otherMember, failed: true, manage: true });
    // L'autre compte Apple n'est pas celui que cet iPhone ouvrirait : pas de bouton vers le mauvais compte.
    expect(outcomeNotice({ kind: "otherApple" }, text, "buy")).toEqual({ text: text.otherApple, failed: true, manage: false });
  });

  it("achat payé mais pas vérifié : dit qu'il est fait et gardé, jamais « Réessayez »", () => {
    for (const catalog of [formulesFr, formulesEn]) expect(catalog.outcome.unverified).not.toMatch(/Réessayez|Try again/i);
    expect(outcomeNotice({ kind: "unverified" }, text, "buy")?.text).toContain("Votre achat est fait");
  });
});

describe("un mineur", () => {
  it("ne voit rien de l'essayage : ni ses compteurs, ni ce qu'un achat y ajouterait", () => {
    const tryon = (over: { enabled?: boolean; ageGate?: "adult" | "minor" }) => ({ enabled: true, ageGate: "adult", ...over }) as TryonStatus;
    expect(memberSees(status(), tryon({ ageGate: "minor" }))).toEqual(status({ photos: null }));
    expect(memberSees(subscriber(), tryon({ ageGate: "minor" }))).toMatchObject({ photos: null, videos: null, live: null });
    // Majeur, âge pas encore dit, essayage éteint (le serveur ne donne alors aucun compteur) : tel quel.
    expect(memberSees(status(), tryon({}))).toEqual(status());
    expect(memberSees(status(), tryon({ enabled: false, ageGate: "minor" }))).toEqual(status());
    expect(memberSees(null, tryon({}))).toBeNull();
  });
});

describe("« Essayez avant d'acheter »", () => {
  const lines = (one: MembershipOffer) => offerLines(one, formulesFr.offers).map((line) => line.replace(/\u202f/g, " ").replace(/\u00a0/g, " "));
  const MONTHLY = "1 234 recherches par mois";

  it("les lignes d'une carte : celles des croquis, sans rien annoncer à zéro", () => {
    expect(lines(offer())).toEqual(["7 vidéos de vous avec la pièce", "42 essais photo", MONTHLY]);
    expect(lines(mirror)).toEqual(["21 minutes de miroir en direct", "14 vidéos, 84 essais photo", MONTHLY]);
    expect(lines(offer({ videos: 0 }))).toEqual(["42 essais photo", MONTHLY]);
    expect(lines(offer({ videos: 0, fairUseSearches: 0 }))).toEqual(["42 essais photo"]);
  });

  it("la formule en cours ne s'achète pas ; résiliée, elle se reprend", () => {
    expect(firstChoice(status())?.formula).toBe("video");
    expect(firstChoice(status({ formula: "video", willRenew: true }))?.formula).toBe("miroir");
    expect(firstChoice(status({ formula: "miroir", willRenew: false }))?.formula).toBe("miroir");
    expect(isRunning(status({ formula: "video", willRenew: null }), "video")).toBe(true);
    expect(firstChoice(status({ formula: "video", willRenew: true, offers: [offer()] }))).toBeNull();
  });

  it("une formule offerte : ni elle, ni celles qu'elle contient ne se vendent ; ce n'est pas un abonnement à gérer", () => {
    const offered = (formula: "video" | "miroir") => status({ formula, willRenew: null, paidWithApple: false });
    // Miroir offert : Vidéo se vendait, et l'app promettait qu'elle commencerait ensuite (Apple la commence tout de suite).
    expect(firstChoice(offered("miroir"))).toBeNull();
    expect(firstChoice(offered("video"))?.formula).toBe("miroir");
    expect(isRunning(offered("video"), "video")).toBe(true);
    for (const formula of ["video", "miroir"] as const) expect(hasSubscription(offered(formula))).toBe(false);
    // Miroir offert par-dessus une Vidéo payée : Apple prélève, l'abonnement se gère. Serveur plus ancien : comme avant.
    expect(hasSubscription(status({ formula: "miroir", willRenew: null, paidWithApple: true }))).toBe(true);
    expect(hasSubscription(status({ formula: "video", willRenew: null }))).toBe(true);
    expect(hasSubscription(status())).toBe(false);
    // Les trois endroits qui disent « Mon abonnement », « Gérer ou résilier » ou « Apple continue » suivent cette règle.
    expect(code("app/(app)/ma-formule.tsx")).toContain("const subscribed = status !== null && hasSubscription(status);");
    expect(code("components/my-formula-row.tsx")).toContain("title={hasSubscription(status) ? mine.subscribed : mine.free}");
    expect(code("app/(app)/formules.tsx")).toContain("if (bought && bought.formula !== outcome.formula && sold && hasSubscription(sold))");
  });

  it("en vente seulement avec des formules, l'essayage allumé et la boutique de l'iPhone ; jamais sur le site", async () => {
    const source = read("lib/formulas-for-sale.ts");
    // `tryonOpenFor` (relecture) : l'essayage éteint, ou fermé à un mineur, sur tous les chemins qui mènent aux formules.
    expect(source).toContain("status !== null && status.offers.length > 0 && storeAvailable() && tryonOpenFor(status, tryon)");
    vi.doMock("react-native", () => ({ Linking: {} }));
    const web = await import("../src/lib/store-purchase.web");
    vi.doUnmock("react-native");
    expect(web.storeAvailable()).toBe(false);
    expect(await web.loadPrices(["essai.video"])).toBeNull();
    expect(await web.buyFormula("essai.video")).toEqual({ kind: "failed" });
  });
});

describe("les écrans", () => {
  const screens = ["app/(app)/formules.tsx", "app/(app)/ma-formule.tsx", "components/formula-counter.tsx", "components/my-formula-row.tsx", "lib/formulas.ts", "lib/formulas-for-sale.ts"];

  it("aucun prix, aucun quota écrit : les prix de l'App Store, les nombres du serveur", () => {
    for (const path of screens) {
      // Une largeur de « 100% » n'est pas un quota.
      expect(code(path).replace(/"100%"|\* 100\}%/g, ""), path).not.toMatch(/€|EUR|24[,.]99|54[,.]99|\b(?:250|500|100|200|1000|1500)\b/);
    }
    const paywall = code("app/(app)/formules.tsx");
    expect(paywall).toContain("prices?.[chosen.productId]");
    // Sans prix, aucun bouton d'achat : une ligne et « Réessayer ».
    expect(paywall).toMatch(/price === undefined \? \([\s\S]*?text\.pricesFailed[\s\S]*?recharger-les-prix[\s\S]*?\) : \([\s\S]*?s-abonner/);
  });

  it("à côté du bouton : la phrase du renouvellement, Conditions, Confidentialité ; en haut : fermer, restaurer", () => {
    const paywall = code("app/(app)/formules.tsx");
    for (const part of ["text.terms(price)", 'href="/conditions"', 'href="/confidentialite"', 'testID="fermer-les-formules"', 'testID="restaurer-mes-achats"']) expect(paywall).toContain(part);
  });

  it("« Restaurer mes achats » est aussi dans « Ma formule » ; supprimer son compte dit qu'Apple continue de faire payer", () => {
    const mine = code("app/(app)/ma-formule.tsx");
    expect(mine).toMatch(/\{forSale \? <Button variant="tertiary" label=\{offers\.restoreLabel\} onPress=\{restore\}/);
    const deletion = code("components/delete-account-section.tsx");
    // Une formule offerte n'est prélevée nulle part ; un serveur plus ancien ne le dit pas : dit comme avant (la même règle, maintenant dans `hasSubscription`).
    expect(deletion).toContain("const pays = member !== null && hasSubscription(member) && member.willRenew !== false;");
    expect(deletion).toMatch(/\{pays \? \([\s\S]*?formulesText\.mine\.deletion[\s\S]*?manageSubscription\(\)/);
  });

  // Point 29 de l'avocat (30 décembre 2026).
  it("« Résilier votre contrat » et « Renoncer au contrat (14 jours) » : abonné seulement, vers les pages d'Apple", () => {
    expect([formulesFr.mine.cancelContract, formulesFr.mine.withdraw]).toEqual(["Résilier votre contrat", "Renoncer au contrat (14 jours)"]);
    expect(formulesFr.mine.withdrawNote).toBe("Pour un premier abonnement, vous pouvez aussi demander l'annulation à Apple dans les 14 jours suivant votre reçu.");
    const mine = code("app/(app)/ma-formule.tsx");
    const group = mine.slice(mine.indexOf("{subscribed ? (\n"), mine.indexOf(") : canChoose ? ("));
    // Déjà résilié : rien à résilier, « Gérer ou résilier » permet encore de reprendre.
    expect(group).toContain("status.willRenew === false ? mine.manage : mine.cancelContract");
    expect(group).toContain("{canWithdraw ? <AppleRow label={mine.withdraw}");
    expect(mine.match(/mine\.(?:cancelContract|withdraw)\b/g)).toHaveLength(2);
    // Un droit européen : pas là où l'app applique les règles américaines.
    expect(mine).toContain("const canWithdraw = subscribed && minimumAge === MINIMUM_AGE;");
    const links = read("lib/apple-links.ts");
    expect(links).toContain('"https://apps.apple.com/account/subscriptions"');
    expect(links).toContain('"https://reportaproblem.apple.com/"');
    for (const file of ["lib/store-purchase.ts", "lib/store-purchase.web.ts"]) expect(code(file), file).toMatch(/withdrawFromContract\(\)[^{]*\{\s*await Linking\.openURL\(APPLE_REFUND_URL\)/);
  });

  it("« Ma formule » est dans Réglages seulement quand le serveur a les formules", () => {
    // `formulasShown` (relecture) : sans aucune offre et sans abonnement, la ligne menait à un écran sans suite.
    expect(read("components/my-formula-row.tsx")).toContain("if (!formulasShown(status, storeAvailable())) return null;");
    expect(read("app/(app)/settings.tsx")).toContain("<MyFormulaRow />");
    expect(read("app/(app)/_layout.tsx")).toContain("useStorePurchases();");
  });

  it("les deux écrans existent à leur adresse, et l'app n'y mène que par « en vente »", () => {
    for (const name of ["formules", "ma-formule"]) expect(existsSync(join(__dirname, `../src/app/(app)/${name}.tsx`))).toBe(true);
    const mine = code("app/(app)/ma-formule.tsx");
    expect(mine.match(/router\.push\("\/formules"\)/g)).toHaveLength(2);
    // « En vente », et une formule à prendre : Miroir offert, l'écran s'ouvrait sans aucune carte à choisir.
    expect(mine).toContain("const canChoose = forSale && status !== null && firstChoice(status) !== null;");
    expect(mine).toMatch(/canChoose \? <SettingsRow title=\{mine\.change\}/);
    expect(mine).toMatch(/: canChoose \? \(\s*<Button label=\{mine\.see\}/);
  });

  it("18 ans : la date de naissance avant la feuille d'Apple, une seule fois ; le champ est celui du premier essayage", () => {
    const screen = code("app/(app)/formules.tsx");
    const buy = screen.slice(screen.indexOf("async function buy("), screen.indexOf("async function restore("));
    expect(buy.indexOf('sold?.subscriptionAge === "unknown"')).toBeGreaterThan(0);
    expect(buy.indexOf("if (!adult) return;")).toBeLessThan(buy.indexOf("buyFormula("));
    // La feuille d'Apple attend que celle-ci soit partie : la réponse n'est donnée qu'à `onDismiss`.
    const sheet = code("components/subscription-age-sheet.tsx");
    expect(sheet).toContain("onDismiss={() => onAnswer(adult.current)}");
    expect(sheet).toContain("text.body(SUBSCRIPTION_MINIMUM_AGE)");
    for (const file of ["components/subscription-age-sheet.tsx", "components/tryon-access-sheet.tsx"]) expect(code(file), file).toContain("<BirthDateField");
    // « Restaurer » ne demande rien : c'est déjà payé.
    expect(screen.slice(screen.indexOf("async function restore("), screen.indexOf("const [heights"))).not.toContain("askAge");
  });
});
