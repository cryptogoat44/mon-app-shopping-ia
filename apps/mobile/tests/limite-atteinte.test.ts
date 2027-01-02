import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MembershipStatus, SearchCapacityStatus, TryonStatus } from "@monapp/shared-types";
import { setActiveLocale } from "../src/i18n";
import { en } from "../src/i18n/en";
import { fr } from "../src/i18n/fr";
import {
  counterNotice,
  createMembershipRereads,
  dayNotice,
  firstOffer,
  formulasShown,
  higherFormulaOffered,
  limitSheetView,
  membershipMoved,
  monthReached,
  monthRefusal,
  monthSearches,
} from "../src/lib/month-searches";
import { blocksLaunch, capacityCopy, isQuietNotice, limitsNotice, noticeText, remainingNotice, type LocalClock } from "../src/lib/search-limits";
import { rewardPromise } from "../src/lib/rewards";

// Les recherches d'un compte gratuit (croquis « spotter », « limite » et « mois » validés par le fondateur le 30 décembre 2026) :
// le compteur toujours là, la feuille quand il est à zéro (jamais un mur, jamais d'elle-même), rien pour un abonné, et tout
// comme avant sans formules. Nombres et dates : ceux du serveur, inventés ici.

vi.mock("../src/lib/api", () => ({ authorizedFetch: vi.fn(), forgetLaunchConsents: vi.fn() }));

afterEach(() => setActiveLocale("fr"));

const NBSP = "\u00a0";
/** Les espaces insécables lues comme des espaces : les mots d'abord ; leur place est vérifiée à part. */
const plain = <T,>(value: T): T => JSON.parse(JSON.stringify(value).replaceAll(NBSP, " ")) as T;
// 30 décembre 2026, 13 h à Paris ; le compteur de ce membre repart le 14 janvier.
const NOW = Date.parse("2026-12-30T12:00:00Z");
const PERIOD_END = "2027-01-13T23:00:00.000Z";
const FREE: MembershipStatus = {
  formula: "gratuit",
  periodEnd: PERIOD_END,
  resetsOn: "2027-01-14",
  willRenew: null,
  searches: { limit: 250, remaining: 212 },
  photos: { limit: 5, remaining: 3 },
  videos: null,
  live: null,
  purchaseBonus: { searches: 100, photos: 5 },
  offers: [
    { formula: "miroir", productId: "essai.miroir", photos: 200, videos: 50, liveMinutes: 30, fairUseSearches: 500 },
    { formula: "video", productId: "essai.video", photos: 100, videos: 30, liveMinutes: 0, fairUseSearches: 500 },
  ],
};
const VIDEO: MembershipStatus = { ...FREE, formula: "video", willRenew: true, searches: null, photos: { limit: 100, remaining: 91 } };
const TRYON: TryonStatus = {
  enabled: true,
  ageGate: "adult",
  consent: { required: false, version: "1" },
  remaining: { free: 3, bonus: 0, nextReset: PERIOD_END, monthlyLimit: 5 },
} as TryonStatus;

function capacity({ month = 212, today = 40, day = 40, service = { status: "open" } }: { month?: number | null; today?: number; day?: number; service?: SearchCapacityStatus["service"] } = {}): SearchCapacityStatus {
  return {
    user: { used: 60 - day, limit: 60, remaining: day, resetsAt: "2026-12-30T23:00:00.000Z" },
    service,
    remainingToday: today,
    monthlyQuota: month === null ? null : { limit: 250, used: 250 - month, remaining: month, resetsOn: "2027-01-14", resetsAt: PERIOD_END },
  };
}

describe("sans formules, rien ne change", () => {
  it("serveur sans formules, aucune en vente, ou une app qui ne sait pas acheter (le site) : les règles d'avant", () => {
    expect(monthSearches(null, capacity(), NOW, true)).toBeNull();
    expect(monthSearches({ ...FREE, offers: [] }, capacity(), NOW, true)).toBeNull();
    expect(monthSearches(FREE, capacity(), NOW, false)).toBeNull();
    expect(monthSearches({ ...FREE, searches: null }, capacity(), NOW, true)).toBeNull();
    // Les annonces d'avant : rien à 212, l'encadré et le bouton grisé à zéro.
    expect(limitsNotice(capacity(), NOW)).toBeNull();
    expect(blocksLaunch(limitsNotice(capacity({ month: 0, today: 0 }), NOW))).toBe(true);
    expect(monthReached(null)).toBe(false);
  });

  it("l'écran, le lancement et l'écran Résultat gardent leur chemin d'avant quand il n'y a pas de formules", () => {
    const hook = source("src/lib/use-search-limits.ts");
    // `known` (relecture) : l'annonce du mois attend la première réponse sur les formules, elle passait un instant puis partait.
    expect(hook).toContain("notice: month ? today : known(limitsNotice(status, now)),");
    expect(hook).toContain("remaining: month ? counterNotice(month, today) : known(remainingNotice(status, now)),");
    expect(hook).toContain('(reading && (notice?.kind === "month_used_up" || notice?.kind === "month_low") ? null : notice)');
    // `recalled` (avant : `reading`, faux dès la première lecture finie, même échouée) : le compteur gardé sur le téléphone
    // (tests/formule-connue.test.ts) se montre, sans rien arrêter tant que le serveur n'a pas répondu.
    expect(hook).toContain("month: month ? { reached: !recalled && monthReached(month) } : null,");
    expect(source("src/lib/use-spot-launch.ts")).toContain("if (!monthLimit || !refusal) return void flow.settle(id, outcome);");
    // Aucune feuille montée, aucune demande de plus.
    expect(source("src/components/limit-sheet.tsx")).toContain("return opened && formulasShown(member, storeAvailable()) ?");
  });
});

describe("le compteur du mois", () => {
  it("compte gratuit : toujours là, à toute hauteur ; le compteur relu à chaque visite l'emporte sur la formule", () => {
    const month = monthSearches(FREE, capacity({ month: 180 }), NOW, true)!;
    expect(counterNotice(month)).toEqual({ kind: "counter", remaining: 180, today: null });
    expect(isQuietNotice(counterNotice(month))).toBe(true);
    // Compteur pas encore lu : celui de la formule.
    expect(counterNotice(monthSearches(FREE, null, NOW, true)!)).toEqual({ kind: "counter", remaining: 212, today: null });
    const text = (remaining: number) => noticeText({ kind: "counter", remaining, today: null }, NOW, "fr").title;
    expect(plain([text(212), text(1), text(0)])).toEqual(["212 recherches restantes", "1 recherche restante", "0 recherche restante"]);
    expect(plain([en.searchLimits.month.counter(212), en.searchLimits.month.counter(1), en.searchLimits.month.counter(0)])).toEqual(["212 searches left", "1 search left", "0 searches left"]);
    // Relecture : au très grand texte, le nombre ne reste pas seul en fin de ligne.
    expect([text(212), en.searchLimits.month.counter(212)]).toEqual([`212${NBSP}recherches restantes`, `212${NBSP}searches left`]);
  });

  it("la date du membre passée : plus l'ancien nombre, jusqu'à la relecture", () => {
    const month = monthSearches(FREE, capacity({ month: 0 }), Date.parse(PERIOD_END) + 1, true)!;
    expect(month).toEqual({ formula: "free", counter: null });
    expect(monthReached(month)).toBe(false);
    expect(counterNotice(month)).toBeNull();
  });

  it("la part du jour et la pause gardent leurs messages ; plus rien du mois à côté du compteur", () => {
    const lowDay = capacity({ today: 2, day: 2 });
    const month = monthSearches(FREE, lowDay, NOW, true)!;
    const today = dayNotice(month, lowDay, NOW);
    expect(today).toEqual({ kind: "low", remaining: 2 });
    expect(counterNotice(month, today)).toEqual({ kind: "counter", remaining: 212, today: 2 });
    // Ce qui reste maintenant est borné par le mois : une seule ligne, jamais « aujourd'hui » à tort.
    const lowMonth = capacity({ month: 2, today: 2 });
    expect(dayNotice(monthSearches(FREE, lowMonth, NOW, true)!, lowMonth, NOW)).toBeNull();
    for (const refused of [capacity({ today: 0, day: 0 }), capacity({ service: { status: "paused", reason: "day", reopensAt: "2026-12-30T23:00:00.000Z" } })]) {
      const notice = dayNotice(monthSearches(FREE, refused, NOW, true)!, refused, NOW);
      expect(blocksLaunch(notice)).toBe(true);
      expect(notice?.kind).not.toBe("month_used_up");
    }
  });

  it("un abonné n'a aucun décompte, même du jour ; la pause du service se dit toujours", () => {
    const status = capacity({ month: null, today: 2, day: 2 });
    const month = monthSearches(VIDEO, status, NOW, true)!;
    expect(counterNotice(month, dayNotice(month, status, NOW))).toBeNull();
    // Sans la règle, l'écran où l'on entoure lui compterait ses recherches.
    expect(remainingNotice(status, NOW)).not.toBeNull();
    const paused = capacity({ month: null, service: { status: "paused", reason: "month", reopensAt: "2027-01-03T00:00:00.000Z" } });
    expect(dayNotice(monthSearches(VIDEO, paused, NOW, true)!, paused, NOW)?.kind).toBe("paused");
  });

  // Relecture : « Vous avez utilisé vos 50 recherches du jour » contredirait le nombre par mois de sa formule.
  it("abonné, limite du jour atteinte : une pause jusqu'à minuit, sans nombre ; la recherche ne part pas", () => {
    const status = capacity({ month: null, today: 0, day: 0 });
    const notice = dayNotice(monthSearches(VIDEO, status, NOW, true)!, status, NOW)!;
    expect(notice).toEqual({ kind: "day_pause", resetsAt: "2026-12-30T23:00:00.000Z" });
    expect(blocksLaunch(notice)).toBe(true);
    // Paris, l'hiver.
    const paris: LocalClock = (ms) => {
      const at = new Date(ms + 3_600_000);
      return { year: at.getUTCFullYear(), month: at.getUTCMonth() + 1, day: at.getUTCDate(), hour: at.getUTCHours(), minute: at.getUTCMinutes() };
    };
    const said = ["Vos recherches font une pause jusqu'à minuit.", "Une pause s'applique après un grand nombre de recherches. Vous n'avez rien à faire."];
    expect(noticeText(notice, NOW, "fr", paris)).toEqual({ title: said[0], body: said[1] });
    // Le refus du serveur dit la même chose sur l'écran Résultat.
    expect(capacityCopy("capacity_user", null, status, NOW, "fr", paris, "video")).toEqual(said);
    // Le compte gratuit garde son chiffre.
    expect(dayNotice(monthSearches(FREE, capacity({ today: 0, day: 0 }), NOW, true)!, capacity({ today: 0, day: 0 }), NOW)).toMatchObject({ kind: "used_up", limit: 60 });
  });

  it("44 pt sous le doigt, un lien vers « Ma formule », sur l'accueil et sur l'écran où l'on entoure", () => {
    const notice = source("src/components/search-limits-notice.tsx");
    expect(notice).toContain('<Link href="/ma-formule" asChild>');
    expect(notice).toContain("minHeight: size.touchTarget");
    expect(source("src/app/(app)/(tabs)/index.tsx")).toContain("<SearchLimitsNotice notice={limits.counter}");
    // Le mois vient de finir, le nouveau nombre n'est pas lu : la ligne garde sa hauteur, la page ne monte ni ne descend.
    expect(source("src/app/(app)/(tabs)/index.tsx")).toContain("room={limits.counterRoom}");
    expect(source("src/lib/use-search-limits.ts")).toContain('counterRoom: month?.formula === "free" && month.counter === null,');
    expect(monthSearches(FREE, null, Date.parse(FREE.periodEnd) + 1, true)).toEqual({ formula: "free", counter: null });
    expect(notice).toMatch(/return room \? \(\s*<View style=\{style\}>\s*<View style=\{styles\.counter\} \/>/);
  });
});

describe("la part du mois utilisée : la feuille", () => {
  // `gain` (relecture) : ce qu'un achat rapportera vraiment à ce membre, plus seulement ce que la formule annonce.
  const PARTNERS = { askFor: [{ site: "boutique-exemple.fr", network: "Awin" }], networks: ["Awin"], granted: false };
  const view = (member: MembershipStatus, change: Partial<Parameters<typeof limitSheetView>[0]> = {}) =>
    plain(limitSheetView({ member, resumesOn: null, sells: 500, price: null, gain: rewardPromise(member, PARTNERS), now: NOW, locale: "fr", ...change }));

  it("une recherche demandée l'ouvre au lieu de partir ; rien n'est grisé, rien ne part tout seul", () => {
    const month = monthSearches(FREE, capacity({ month: 0, today: 0 }), NOW, true)!;
    expect(monthReached(month)).toBe(true);
    // Ni encadré ni bouton grisé : « Spotter cette pièce » répond.
    expect(dayNotice(month, capacity({ month: 0, today: 0 }), NOW)).toBeNull();
    const launch = source("src/lib/use-spot-launch.ts");
    expect(launch.indexOf("if (monthLimit?.reached) return monthLimit.show(null);")).toBeLessThan(launch.indexOf("flow.begin(draftImage(draft, zone))"));
    const question = source("src/lib/use-spot-question.ts");
    expect(question).toContain('auto: params.auto === "1" && !blocked && month?.reached !== true');
    // Ouverte seulement par le lancement : aucun effet ne l'ouvre.
    expect(question.match(/showLimit\(|show: showLimit/g)).toEqual(["show: showLimit"]);
    // La recherche automatique (lien vidéo sans prix) n'ouvre rien : seulement « Chercher ».
    expect(source("src/components/text-search-prompt.tsx")).toContain('{asked && failure?.kind === "limit" && failure.reason === "capacity_user_month" ?');
  });

  it("le refus du serveur garde l'écran (photo, pièce entourée, mots) et donne sa date", () => {
    expect(monthRefusal({ failReason: "capacity_user_month", resumesOn: "2027-01-14" } as never)).toEqual({ resumesOn: "2027-01-14" });
    expect(monthRefusal({ failReason: "capacity_user" } as never)).toBeNull();
    expect(monthRefusal(null)).toBeNull();
    const launch = source("src/lib/use-spot-launch.ts");
    expect(launch).toMatch(/flow\.stop\(\);\s*clearLastSpotResult\(\);\s*setPhase\(\{ kind: "ask" \}\);\s*monthLimit\.show\(refusal\.resumesOn\);/);
    for (const issue of ["launchPhoto(", "relaunchDraft(", "recheckSearch("]) expect(launch).toContain(`    settle(id, await ${issue}`);
  });

  it("les mots du croquis, les nombres du serveur, le prix de l'App Store", () => {
    expect(view(FREE, { price: "24,99 €" })).toEqual({
      title: "Vos 250 recherches sont utilisées",
      text: "Elles reviennent le 14 janvier. Vous pouvez aussi :",
      buy: "+ 100 recherches et + 5 essais photo, en boutique partenaire",
      // « par mois » (relecture) : un prix d'abonnement ne se dit jamais sans sa durée.
      formulas: "500 recherches, à partir de 24,99 € par mois",
      wait: "Attendre le 14 janvier",
    });
    // Ni un nombre et son mot, ni une date, ne se coupent en fin de ligne.
    const raw = limitSheetView({ member: FREE, resumesOn: null, sells: 500, price: null, gain: rewardPromise(FREE, PARTNERS), now: NOW, locale: "fr" });
    expect(raw.text).toBe(`Elles reviennent le 14${NBSP}janvier. Vous pouvez aussi${NBSP}:`);
    expect(raw.buy).toContain(`+${NBSP}100${NBSP}recherches`);
    // Prix pas encore lu : aucun prix, jamais inventé.
    expect(view(FREE).formulas).toBe("500 recherches par mois");
    expect(source("src/components/limit-sheet.tsx")).toContain("sells: offer?.fairUseSearches ?? null,");
    // Recherches gagnées : la part grandit, le serveur le dit.
    expect(view({ ...FREE, searches: { limit: 350, remaining: 0 } }).title).toBe("Vos 350 recherches sont utilisées");
    setActiveLocale("en");
    expect(view(FREE, { price: "€24.99", locale: "en" })).toMatchObject({ title: "You've used your 250 searches", text: "They'll be back on January 14. You can also:", wait: "Wait until January 14" });
  });

  it("une ligne n'existe que si elle est vraie", () => {
    // Refusées, aucune boutique partenaire, ou état pas encore lu (relecture) : rien n'est promis ; acceptées : si.
    for (const affiliation of [null, { askFor: [], networks: [], granted: false }]) expect(view(FREE, { gain: rewardPromise(FREE, affiliation) }).buy).toBeNull();
    expect(view(FREE, { gain: rewardPromise(FREE, { askFor: [], networks: [], granted: true }) }).buy).not.toBeNull();
    // Récompenses fermées : pas un mot d'elles.
    expect(view({ ...FREE, purchaseBonus: null }).buy).toBeNull();
    expect(view({ ...FREE, purchaseBonus: { searches: 0, photos: 5 } }).buy).toBeNull();
    // Essayage fermé : rien des essais.
    expect(view({ ...FREE, photos: null }).buy).toBe("+ 100 recherches, en boutique partenaire");
    // Rien d'autre à proposer : la date, sans « Vous pouvez aussi ».
    const alone = view({ ...FREE, purchaseBonus: null }, { sells: null });
    expect(alone).toMatchObject({ text: "Elles reviennent le 14 janvier.", buy: null, formulas: null, wait: "Attendre le 14 janvier" });
    // La date du refus passe devant ; date passée et refus sans date : aucune date supposée.
    expect(view(FREE, { resumesOn: "2027-02-14" }).wait).toBe("Attendre le 14 février");
    expect(view(FREE, { now: Date.parse(PERIOD_END) + 1 })).toMatchObject({ wait: "Attendre", text: "Elles reviennent chaque mois. Vous pouvez aussi :" });
  });

  it("« Prendre une formule » : en vente et l'essayage ouvert à ce membre ; la moins chère donne son prix", () => {
    expect(firstOffer(FREE, TRYON)?.productId).toBe("essai.video");
    expect(firstOffer({ ...FREE, offers: [] }, TRYON)).toBeNull();
    expect(firstOffer({ ...FREE, photos: null }, TRYON)).toBeNull();
    expect(firstOffer(FREE, { enabled: false } as TryonStatus)).toBeNull();
    expect(firstOffer(FREE, { ...TRYON, ageGate: "minor" } as TryonStatus)).toBeNull();
    // Moins de 18 ans déclaré avant un achat : plus rien à vendre, quel que soit l'âge demandé par l'essayage.
    expect(firstOffer({ ...FREE, subscriptionAge: "minor" }, TRYON)).toBeNull();
    expect(firstOffer({ ...FREE, subscriptionAge: "unknown" }, TRYON)).not.toBeNull();
    expect(firstOffer(VIDEO, TRYON)).toBeNull();
    // `tryon` (relecture) : l'écran des formules suit la même règle, un mineur n'y arrive par aucun chemin.
    expect(source("src/components/limit-sheet.tsx")).toContain("const offer = formulasForSale(member, tryon) ? firstOffer(member, tryon) : null;");
  });

  it("abonné, recherches de sa formule utilisées : une phrase et la date, rien à payer", () => {
    const status = capacity({ month: null, today: 0, day: 40 });
    expect(monthReached(monthSearches(VIDEO, status, NOW, true))).toBe(true);
    // La part du jour finie, ou le service en pause : c'est autre chose, et c'est déjà dit.
    expect(monthReached(monthSearches(VIDEO, capacity({ month: null, today: 0, day: 0 }), NOW, true))).toBe(false);
    expect(monthReached(monthSearches(VIDEO, capacity({ month: null, today: 0, service: { status: "paused", reason: "day", reopensAt: "2026-12-30T23:00:00.000Z" } }), NOW, true))).toBe(false);
    const capped = (member: MembershipStatus) => view(member, { sells: null, resumesOn: "2027-01-14" });
    // Des achats ont pu repousser sa limite (relecture) : le nombre de l'offre serait faux. Le vrai plafond vient du serveur ; un
    // serveur plus ancien ne le donne pas, aucun nombre n'est dit.
    expect(capped({ ...VIDEO, fairUseSearches: 600 }).text).toBe("Vos 600 recherches du mois sont utilisées. Vous n'avez rien à faire.");
    // Avec 0073, son compteur (achats compris) le dit aussi.
    expect(capped({ ...VIDEO, searches: { limit: 700, remaining: 0 } }).text).toBe("Vos 700 recherches du mois sont utilisées. Vous n'avez rien à faire.");
    expect(capped(VIDEO).text).toBe("Une pause s'applique après un grand nombre de recherches. Vous n'avez rien à faire.");
    expect(capped({ ...VIDEO, purchaseBonus: null })).toEqual({
      title: "Vos recherches reviennent le 14 janvier",
      text: "Vos 500 recherches du mois sont utilisées. Vous n'avez rien à faire.",
      buy: null,
      formulas: null,
      wait: "OK",
    });
    // Même quand l'app ne sait pas acheter : un abonné n'a rien à acheter.
    expect(formulasShown(VIDEO, false)).toBe(true);
  });

  it("très grand texte : un nombre lié à son mot ne se coupe pas au milieu, et le bouton suit les lignes", () => {
    const sheet = source("src/components/limit-sheet.tsx");
    expect(sheet).toContain("wordSafeMaxScale(view.text, font.secondary, contentWidth(width))");
    expect(sheet.match(/detailMaxScale=\{detailScale\(view\.(?:buy|formulas)\)\}/g)).toHaveLength(2);
    expect(sheet).toContain("footer={large ? undefined : wait}");
    expect(source("src/components/reward-question.tsx")).toContain("wordSafeMaxScale(paragraph, font.secondary, row)");
    expect(source("src/components/search-limits-notice.tsx")).toContain("wordSafeMaxScale(label, font.caption, contentWidth(width) - CHEVRON - space.xs)");
  });

  it("se referme d'un geste, et la suite attend qu'elle soit partie", () => {
    const sheet = source("src/components/limit-sheet.tsx");
    expect(sheet).toContain("onDismiss={() => afterClose.flush()}");
    expect(sheet).not.toMatch(/dismissible=\{/);
    expect(sheet).toContain('router.push("/formules")');
    // Les pièces gardées s'ouvrent par-dessus (relecture) : passer par l'onglet effaçait la photo et la pièce entourée.
    expect(sheet).toContain('router.push(savedHubRoute("pieces"))');
    expect(sheet).not.toContain("openWishlistFromSpotter");
  });
});

describe("la cabine, essais utilisés", () => {
  it("les formules au-dessus de la sienne, sinon la date seule ; ce que rapporte un achat vient du serveur", () => {
    expect(higherFormulaOffered(FREE)).toBe(true);
    expect(higherFormulaOffered(VIDEO)).toBe(true);
    expect(higherFormulaOffered({ ...VIDEO, formula: "miroir" })).toBe(false);
    expect(higherFormulaOffered({ ...FREE, offers: [] })).toBe(false);
    expect(higherFormulaOffered({ ...FREE, photos: null })).toBe(false);
    expect(higherFormulaOffered(null)).toBe(false);
    const cabin = source("src/components/tryon-cabin.tsx");
    // La règle de l'essayage ouvert, et ce qu'un achat rapportera vraiment (relecture).
    expect(cabin).toContain("{formulasForSale(member, status) && higherFormulaOffered(member) ?");
    expect(cabin).toContain("const gained = rewardPromise(member, useRewards())?.photos ?? 0;");
    expect(cabin).toContain("{gained > 0 ?");
  });
});

describe("relire la formule, sans boucle", () => {
  const DAY = 86_400_000;

  it("après une recherche partie, une fois ; à la date du membre, une fois par date", async () => {
    let known: MembershipStatus | null = FREE;
    const read = vi.fn(async () => undefined);
    const rereads = createMembershipRereads(() => known, read);
    await rereads.check(NOW);
    expect(read).toHaveBeenCalledTimes(0);
    rereads.markLaunched();
    await rereads.check(NOW);
    await rereads.check(NOW);
    expect(read).toHaveBeenCalledTimes(1);
    // La date passe ; le serveur redonne la même (horloge en avance) : pas de seconde demande.
    const after = Date.parse(PERIOD_END) + 1;
    await rereads.check(after);
    await rereads.check(after + DAY);
    expect(read).toHaveBeenCalledTimes(2);
    known = { ...FREE, periodEnd: "2027-02-13T23:00:00.000Z" };
    await rereads.check(after);
    expect(read).toHaveBeenCalledTimes(2);
    await rereads.check(Date.parse(known.periodEnd));
    expect(read).toHaveBeenCalledTimes(3);
  });

  it("hors ligne : redemandée à la visite suivante ; serveur sans formules : jamais", async () => {
    const offline = vi.fn(async () => Promise.reject(new TypeError("Network request failed")));
    const rereads = createMembershipRereads(() => FREE, offline);
    rereads.markLaunched();
    await rereads.check(NOW);
    await rereads.check(NOW);
    expect(offline).toHaveBeenCalledTimes(2);
    const never = vi.fn(async () => undefined);
    const none = createMembershipRereads(() => null, never);
    none.markLaunched();
    await none.check(NOW);
    expect(never).not.toHaveBeenCalled();
  });

  it("autre formule, nouvelle période, recherches gagnées : le compteur lu avant ne vaut plus ; une recherche de moins ne le périme pas", () => {
    expect(membershipMoved(FREE, VIDEO)).toBe(true);
    expect(membershipMoved(FREE, { ...FREE, periodEnd: "2027-02-13T23:00:00.000Z" })).toBe(true);
    expect(membershipMoved(FREE, { ...FREE, searches: { limit: 350, remaining: 312 } })).toBe(true);
    expect(membershipMoved(FREE, { ...FREE, searches: { limit: 250, remaining: 211 } })).toBe(false);
    // Un abonné arrêté à son plafond, puis un achat signalé : ce qui était lu ne vaut plus.
    expect(membershipMoved({ ...VIDEO, fairUseSearches: 500 }, { ...VIDEO, fairUseSearches: 600 })).toBe(true);
    expect(membershipMoved(VIDEO, { ...VIDEO, photos: { limit: 100, remaining: 90 } })).toBe(false);
    expect(membershipMoved(null, FREE)).toBe(false);
  });
});

describe("textes FR et EN", () => {
  it("les mêmes clés, jamais le même texte, aucun nombre ni prix écrit, au vouvoiement", () => {
    const [french, english] = [fr.searchLimits.month, en.searchLimits.month] as unknown as Record<string, unknown>[];
    expect(Object.keys(english!)).toEqual(Object.keys(french!));
    // Des arguments en chaîne : tests/i18n.test.ts en passe à toutes les fonctions.
    const said = (value: unknown) => (typeof value === "function" ? String(value("N", "P")) : String(value));
    for (const key of Object.keys(french!)) {
      expect(said(english![key]), key).not.toBe(said(french![key]));
      for (const text of [said(french![key]), said(english![key])]) expect(text, key).not.toMatch(/\d|€|\b(tu|toi|ton|ta|tes)\b/i);
    }
  });

  // `backSoon` et `usedUpUnknown` ont repris leurs mots d'avant (relecture : sans formules, rien ne change) ; avec des formules,
  // ce sont `backMonthly` et `usedUpAll`.
  it("avec des formules, aucune phrase des limites ne suppose un 1er du mois", () => {
    const all = JSON.stringify([fr.searchLimits, fr.monthlyQuota.backMonthly, fr.monthlyQuota.usedUpAll, en.monthlyQuota.backMonthly, en.monthlyQuota.usedUpAll, ...(["gratuit", "video"] as const).flatMap((formula) => capacityCopy("capacity_user_month", null, null, NOW, "fr", undefined, formula))]);
    expect(all).not.toMatch(/mois prochain|next month|le 1er|the 1st|ce mois-ci|this month/);
  });
});

/** Un fichier de l'app, sans ses lignes de commentaire. */
function source(path: string): string {
  return readFileSync(join(__dirname, "..", path), "utf8").replace(/^\s*(\/\/|\{?\/\*|\*).*$/gm, "");
}
