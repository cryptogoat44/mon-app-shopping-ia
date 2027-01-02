import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseSearchCapacity, parseSearchMonthlyQuota, SEARCH_CAPACITY_ERRORS, SEARCH_MONTHLY_QUOTA_ERROR, type SearchCapacityStatus, type SearchMonthlyQuota } from "@monapp/shared-types";
import { en } from "../src/i18n/en";
import { fr } from "../src/i18n/fr";
import { setActiveLocale } from "../src/i18n";
import { blocksLaunch, capacityCopy, isQuietNotice, limitsNotice, nextBoundary, noticeText, type LocalClock } from "../src/lib/search-limits";
import { capacityFailure, capacityMonthTip, monthlyQuotaCopy } from "../src/lib/spot-capacity";
import { failureCorrections } from "../src/lib/spot-corrections";
import { termsOfUse } from "../src/legal/conditions";
import { termsOfUseEn } from "../src/legal/conditions.en";
import { privacyPolicy } from "../src/legal/confidentialite";
import { privacyPolicyEn } from "../src/legal/confidentialite.en";
import { privacyExtraEn, privacyExtraFr } from "../src/legal-extra/confidentialite-extra";

// Lot quotas (migration 0053) : la part du mois d'un compte gratuit, dite
// AVANT l'effort (« Il vous reste 12 recherches ce mois-ci » à 20 ou moins,
// pas en permanence) et à 0 avec le mois et la date du retour, dans la langue
// de l'app. Un serveur plus ancien n'envoie rien : rien ne change.

afterEach(() => setActiveLocale("fr"));

// 19 novembre 2026, 13 h à Paris ; minuit : 23 h UTC ; 1er décembre à Paris : 30 novembre, 23 h UTC.
const NOW = Date.parse("2026-11-19T12:00:00Z");
const MIDNIGHT = "2026-11-19T23:00:00.000Z";
const FIRST = "2026-11-30T23:00:00.000Z";
const PARIS: LocalClock = (ms) => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(new Date(ms))
      .map((part) => [part.type, part.value])
  );
  return { year: Number(parts.year), month: Number(parts.month), day: Number(parts.day), hour: Number(parts.hour), minute: Number(parts.minute) };
};

function quota(remaining: number, limit = 100, resetsOn = "2026-12-01", resetsAt = FIRST): SearchMonthlyQuota {
  return { limit, used: limit - remaining, remaining, resetsOn, resetsAt };
}

function status(options: { today?: number; userRemaining?: number; monthly?: SearchMonthlyQuota | null; service?: SearchCapacityStatus["service"] } = {}): SearchCapacityStatus {
  const userRemaining = options.userRemaining ?? 8;
  const base: SearchCapacityStatus = {
    user: { used: 8 - userRemaining, limit: 8, remaining: userRemaining, resetsAt: MIDNIGHT },
    service: options.service ?? { status: "open" },
    remainingToday: options.today ?? userRemaining,
  };
  return options.monthly === undefined ? base : { ...base, monthlyQuota: options.monthly };
}

describe("compteur reçu du serveur : la part du mois, lue sans lui faire confiance", () => {
  const body = { user: { used: 1, limit: 8, remaining: 7, resetsAt: MIDNIGHT }, service: { status: "open" }, remainingToday: 7 };

  it("présente : gardée ; null (abonné) : null ; absente (serveur plus ancien) : rien de plus", () => {
    expect(parseSearchCapacity({ ...body, monthlyQuota: quota(37) })).toEqual({ ...body, monthlyQuota: quota(37) });
    expect(parseSearchCapacity({ ...body, monthlyQuota: null })).toEqual({ ...body, monthlyQuota: null });
    expect(parseSearchCapacity(body)).toEqual(body);
  });

  it("illisible : null (rien n'est annoncé pour le mois), le reste du compteur gardé", () => {
    for (const bad of [{ ...quota(3), limit: 0 }, { ...quota(3), used: -1 }, { ...quota(3), resetsOn: "1er décembre" }, { ...quota(3), resetsAt: "demain" }, "100", 100]) {
      expect(parseSearchMonthlyQuota(bad), JSON.stringify(bad)).toBeNull();
    }
    expect(parseSearchCapacity({ ...body, monthlyQuota: { limit: "100" } })).toEqual({ ...body, monthlyQuota: null });
  });
});

describe("ce qui est annoncé avant de chercher", () => {
  it("à 20 ou moins : une ligne discrète, « Il vous reste 12 recherches ce mois-ci. » ; à 21, rien", () => {
    const low = limitsNotice(status({ monthly: quota(12), today: 8 }), NOW);
    expect(low).toEqual({ kind: "month_low", remaining: 12 });
    expect(isQuietNotice(low)).toBe(true);
    expect(blocksLaunch(low)).toBe(false);
    expect(noticeText(low!, NOW, "fr")).toEqual({ title: "Il vous reste 12 recherches ce mois-ci.", body: null });
    expect(limitsNotice(status({ monthly: quota(20) }), NOW)).toEqual({ kind: "month_low", remaining: 20 });
    expect(limitsNotice(status({ monthly: quota(21) }), NOW)).toBeNull();
    expect(noticeText({ kind: "month_low", remaining: 1 }, NOW, "fr").title).toBe("Il vous reste 1 recherche ce mois-ci.");
    setActiveLocale("en");
    expect(noticeText({ kind: "month_low", remaining: 12 }, NOW, "en").title).toBe("You have 12 searches left this month.");
  });

  it("à 0 : « Vous avez utilisé vos 100 recherches de novembre. Elles reviennent le 1er décembre. », et « Lancer » est bloqué", () => {
    const usedUp = limitsNotice(status({ monthly: quota(0), today: 0 }), NOW);
    expect(usedUp).toEqual({ kind: "month_used_up", limit: 100, resetsOn: "2026-12-01" });
    expect(blocksLaunch(usedUp)).toBe(true);
    expect(isQuietNotice(usedUp)).toBe(false);
    expect(noticeText(usedUp!, NOW, "fr", PARIS)).toEqual({ title: "Vous avez utilisé vos 100 recherches de novembre.", body: "Elles reviennent le 1er décembre." });
    setActiveLocale("en");
    expect(noticeText(usedUp!, NOW, "en", PARIS)).toEqual({ title: "You've used your 100 searches for November.", body: "They'll be back on December 1." });
  });

  it("le mois dans la langue de l'app, avec l'élision du français (« d'avril », « d'août », « d'octobre »)", () => {
    expect(monthlyQuotaCopy(100, "2027-05-01", "fr")[0]).toBe("Vous avez utilisé vos 100 recherches d'avril.");
    expect(monthlyQuotaCopy(100, "2027-09-01", "fr")[0]).toBe("Vous avez utilisé vos 100 recherches d'août.");
    expect(monthlyQuotaCopy(100, "2026-11-01", "fr")[0]).toBe("Vous avez utilisé vos 100 recherches d'octobre.");
    expect(monthlyQuotaCopy(100, "2027-01-01", "fr")).toEqual(["Vous avez utilisé vos 100 recherches de décembre.", "Elles reviennent le 1er janvier."]);
    // Limite ou date inconnues : sans elles, jamais un chiffre inventé.
    // 30 décembre 2026, avec les formules, la part repart à la date de chaque membre ; « ce mois-ci » et « le début du mois
    // prochain » seraient faux pour lui. Sans elles (serveur d'aujourd'hui), les phrases d'avant restent, mot pour mot (relecture).
    expect(monthlyQuotaCopy(null, null, "fr")).toEqual(["Vous avez utilisé toutes vos recherches de ce mois-ci.", "Elles reviennent au début du mois prochain."]);
    expect(monthlyQuotaCopy(null, null, "fr", true)).toEqual(["Vous avez utilisé toutes vos recherches.", "Elles reviennent chaque mois."]);
  });

  it("une date qui n'est pas un 1er : jamais un nom de mois, « ce mois-ci » ni « le mois prochain »", () => {
    const mine = (remaining: number) => quota(remaining, 250, "2027-01-14", "2027-01-13T23:00:00.000Z");
    expect(monthlyQuotaCopy(250, "2027-01-14", "fr")).toEqual(["Vous avez utilisé vos 250 recherches.", "Elles reviennent le 14 janvier."]);
    const low = limitsNotice(status({ monthly: mine(12) }), NOW);
    expect(low).toEqual({ kind: "month_low", remaining: 12, until: "2027-01-14" });
    expect(noticeText(low!, NOW, "fr").title).toBe("Il vous reste 12 recherches jusqu'au 14 janvier.");
    const usedUp = limitsNotice(status({ monthly: mine(0), today: 0 }), NOW);
    expect(noticeText(usedUp!, NOW, "fr")).toEqual({ title: "Vous avez utilisé vos 250 recherches.", body: "Elles reviennent le 14 janvier." });
    expect(capacityCopy("capacity_user_month", "2027-01-14", status({ monthly: mine(0) }), NOW, "fr")[1]).toBe("Elles reviennent le 14 janvier.");
    setActiveLocale("en");
    expect(noticeText(low!, NOW, "en").title).toBe("You have 12 searches left until January 14.");
    expect(monthlyQuotaCopy(250, "2027-01-14", "en")).toEqual(["You've used your 250 searches.", "They'll be back on January 14."]);
  });

  it("la part du mois épuisée passe avant tout, sauf la pause du service ; elle bloque encore après minuit, jusqu'au 1er", () => {
    expect(limitsNotice(status({ monthly: quota(0), userRemaining: 0, today: 0 }), NOW)).toMatchObject({ kind: "month_used_up" });
    expect(limitsNotice(status({ monthly: quota(0), service: { status: "paused", reason: "day", reopensAt: MIDNIGHT } }), NOW)).toMatchObject({ kind: "paused" });
    const afterMidnight = Date.parse("2026-11-20T08:00:00Z");
    expect(limitsNotice(status({ monthly: quota(0), today: 0 }), afterMidnight)).toMatchObject({ kind: "month_used_up" });
    // Le 1er décembre passé : la lecture est périmée, rien n'est bloqué.
    expect(limitsNotice(status({ monthly: quota(0), today: 0 }), Date.parse("2026-12-01T08:00:00Z"))).toBeNull();
  });

  it("la part du jour, plus petite, est dite d'abord ; égales, la part du mois", () => {
    expect(limitsNotice(status({ monthly: quota(15), userRemaining: 2, today: 2 }), NOW)).toEqual({ kind: "low", remaining: 2 });
    expect(limitsNotice(status({ monthly: quota(3), today: 3 }), NOW)).toEqual({ kind: "month_low", remaining: 3 });
  });

  it("abonné (part du mois null) ou serveur sans quotas : exactement comme avant", () => {
    expect(limitsNotice(status({ monthly: null }), NOW)).toBeNull();
    expect(limitsNotice(status({ monthly: null, today: 2, userRemaining: 2 }), NOW)).toEqual({ kind: "low", remaining: 2 });
    expect(limitsNotice(status(), NOW)).toBeNull();
  });

  it("le 1er du mois est une échéance : l'annonce tombe d'elle-même", () => {
    // Avant minuit : minuit d'abord (la part du jour) ; après, le 1er du mois.
    expect(nextBoundary(status({ monthly: quota(0) }), NOW)).toBe(Date.parse(MIDNIGHT));
    expect(nextBoundary(status({ monthly: quota(0) }), Date.parse("2026-11-20T08:00:00Z"))).toBe(Date.parse(FIRST));
  });
});

describe("refus du serveur : part du mois atteinte", () => {
  it("son code, son motif et la date du retour ; les autres plafonds gardent les leurs", () => {
    expect(capacityFailure({ error: SEARCH_MONTHLY_QUOTA_ERROR, message: "…", resumesOn: "2026-12-01" })).toEqual({ reason: "capacity_user_month", resumesOn: "2026-12-01" });
    expect(capacityFailure({ error: SEARCH_MONTHLY_QUOTA_ERROR, resumesOn: "le 1er" })).toEqual({ reason: "capacity_user_month", resumesOn: null });
    expect(capacityFailure({ error: SEARCH_CAPACITY_ERRORS.user })).toEqual({ reason: "capacity_user", resumesOn: null });
  });

  it("le message de l'écran Résultat : la limite du dernier compteur lu, sinon sans chiffre", () => {
    expect(capacityCopy("capacity_user_month", "2026-12-01", status({ monthly: quota(0) }), NOW, "fr")).toEqual([
      "Vous avez utilisé vos 100 recherches de novembre.",
      "Elles reviennent le 1er décembre.",
    ]);
    expect(capacityCopy("capacity_user_month", "2026-12-01", null, NOW, "fr")).toEqual(["Vous avez utilisé toutes vos recherches de ce mois-ci.", "Elles reviennent le 1er décembre."]);
    // La date d'un membre (formules) n'est pas un 1er : pas de « ce mois-ci ».
    expect(capacityCopy("capacity_user_month", "2027-01-14", null, NOW, "fr", undefined, "gratuit")).toEqual(["Vous avez utilisé toutes vos recherches.", "Elles reviennent le 14 janvier."]);
  });

  it("aucune correction proposée : un nouvel essai serait refusé", () => {
    expect(failureCorrections("capacity_user_month", { hasDraft: true, hasVideo: true, fromLink: false })).toEqual([]);
  });

  it("une app d'avant ce lot (sans v=2) reçoit le plafond du mois, qu'elle connaît : la bonne date, jamais « par heure »", () => {
    // Le corps que le serveur envoie à une app qui ne dit pas comprendre la part du mois.
    const older = capacityFailure({ error: SEARCH_CAPACITY_ERRORS.month, message: "Vous avez utilisé toutes vos recherches de ce mois-ci.", resumesOn: "2026-12-01" });
    expect(older).toEqual({ reason: "capacity_month", resumesOn: "2026-12-01" });
    expect(capacityMonthTip(older!.resumesOn, "fr")).toBe("Réessayez à partir du 1er décembre.");
    expect(failureCorrections(older!.reason, { hasDraft: true, hasVideo: true, fromLink: false })).toEqual([]);
  });
});

describe("l'app dit au serveur qu'elle comprend la part du mois (v=2)", () => {
  const api = readFileSync(join(__dirname, "../src/lib/api.ts"), "utf8");

  it("sur les lancements (photo, vos mots) et sur le compteur", () => {
    // Build 8 (l'attente, 1 bis) : le lancement porte aussi le suivi de l'envoi de la photo (lib/upload-request.ts).
    expect(api).toContain("authorizedFetch(`/api/searches/${searchId}/run?${SPEAKS}`, { method: \"POST\", body: formData, signal }, params.imageUri ? uploadSteps : undefined)");
    expect(api).toContain("authorizedFetch(`/api/searches/${searchId}/text?${SPEAKS}`, { method: \"POST\", body: JSON.stringify(payload), signal })");
    // Build 9 : l'analyse d'un lien par l'IA est retirée de l'app (plus aucun appel à /api/video-links/analyze).
    // Décision du fondateur du 16 décembre 2026 (au soir) : l'analyse d'une vidéo du téléphone aussi (plus aucun appel
    // à /api/video-moments, ni à son état).
    expect(api.replace(/^\s*\/\/.*$/gm, "")).not.toContain("/api/video-links/analyze");
    expect(api.replace(/^\s*\/\/.*$/gm, "")).not.toContain("/api/video-moments");
    expect(api).toContain("authorizedFetch(`/api/searches/capacity?${SPEAKS}`)");
    // Aucune autre forme de ces adresses, sans le paramètre.
    expect(api).not.toMatch(/authorizedFetch\((["'`])\/api\/(searches\/capacity|video-moments|video-links\/analyze)\1/);
  });
});

describe("textes FR et EN", () => {
  it("la section est ajoutée à la fin des deux catalogues, après celle du lot précédent, avec les mêmes clés, au vouvoiement", () => {
    // Juste après celle du lot précédent (« messages, plus de confort »), dans les deux catalogues ;
    // les sections des lots fusionnés après elle (vie sociale, découverte) viennent à sa suite.
    for (const catalog of [fr, en]) {
      const keys = Object.keys(catalog);
      expect(keys.indexOf("monthlyQuota")).toBe(keys.indexOf("messageActions") + 1);
    }
    expect(Object.keys(en)).toEqual(Object.keys(fr));
    expect(Object.keys(en.monthlyQuota).sort()).toEqual(Object.keys(fr.monthlyQuota).sort());
    const texts = [fr.monthlyQuota.remaining(3), fr.monthlyQuota.usedUp(100, "novembre"), fr.monthlyQuota.usedUpUnknown, fr.monthlyQuota.backOn("1er décembre"), fr.monthlyQuota.backSoon];
    for (const text of texts) expect(text).not.toMatch(/\b(tu|toi|ton|ta|tes)\b/i);
  });

  it("aucun prix, aucune mention d'abonnement dans ce lot", () => {
    const all = JSON.stringify([fr.monthlyQuota, en.monthlyQuota, fr.monthlyQuota.usedUp(100, "mai"), en.monthlyQuota.usedUp(100, "May")]);
    expect(all).not.toMatch(/abonn|subscri|€|\$|prix|price|premium|Vidéo|Miroir/i);
  });
});

describe("textes juridiques (sans nouvelle version)", () => {
  const text = (document: { sections: readonly { blocks: readonly unknown[] }[] }) => JSON.stringify(document.sections);

  // 30 décembre 2026 (formules) : « 100 par mois civil » et « 8 par jour » se règlent sur le serveur et changent avec les formules ;
  // le mois devient celui de chaque compte. Le texte dit qu'il y a des limites et que l'app les annonce, sans nombre à démentir.
  // Même jour : la part du jour ne vaut plus que pour un compte gratuit ; une formule payante n'a que son plafond du mois.
  it("conditions d'utilisation : des recherches limitées par mois et par jour, sans nombre ni 1er du mois, en français et en anglais", () => {
    expect(text(termsOfUse)).toContain("un compte gratuit peut lancer un nombre limité de recherches par mois et par jour");
    // La phrase qui reste vraie pour tous, abonnés compris.
    expect(text(termsOfUse)).toContain("Quand le service entier est très sollicité, les recherches peuvent aussi être suspendues pour un temps");
    expect(text(termsOfUse)).toContain("quand elles sont utilisées, elle vous dit quand elles reviennent");
    expect(text(termsOfUseEn)).toContain("a free account can run a limited number of searches per month and per day");
    expect(text(termsOfUseEn)).toContain("When the whole service is under heavy demand, searches may also be paused for a while");
    expect(text(termsOfUseEn)).toContain("when they are used up, it tells you when they come back");
    for (const document of [termsOfUse, termsOfUseEn]) {
      expect(text(document)).not.toMatch(/\b\d+ (?:recherches|searches)\b|mois civil|calendar month/);
    }
    // Le cache ne compte pas, une panne non plus.
    expect(text(termsOfUse)).toContain("une recherche servie par notre mémoire des recherches récentes, ou qui échoue pour une raison technique, n'est pas comptée");
  });

  it("conditions : les formules payantes, vraies aussi tant qu'aucune n'est en vente, sans prix ni nombre d'essais", () => {
    const section = (document: typeof termsOfUse, title: string) => JSON.stringify(document.sections.find((one) => one.title === title)?.blocks);
    const french = section(termsOfUse, "Formules payantes");
    const english = section(termsOfUseEn, "Paid plans");
    for (const part of ["peut proposer des formules payantes", "avec votre compte Apple", "Il se renouvelle chaque mois, sauf si vous le résiliez", "Supprimer l'app ou votre compte Spotto ne le résilie pas", "jusqu'au renouvellement", "Un remboursement se demande à Apple"]) expect(french).toContain(part);
    // Décision du fondateur (30 décembre 2026) : un nombre de recherches par mois, plus jamais « illimitées ».
    expect(french).toContain("Une formule comprend un nombre de recherches par mois, écrit dans l'app avant l'achat.");
    expect(english).toContain("A plan includes a number of searches per month, shown in the app before you buy.");
    for (const one of [french, english]) expect(one).not.toMatch(/illimité|unlimited/);
    // 18 ans, dans tous les pays.
    expect(french).toContain("réservées aux personnes de 18 ans et plus, dans tous les pays");
    expect(english).toContain("for people aged 18 and over, in every country");
    for (const part of ["may offer paid plans", "with your Apple account", "It renews every month, unless you cancel it", "Deleting the app or your Spotto account does not cancel it", "until the renewal", "Refunds are requested from Apple"]) expect(english).toContain(part);
    for (const one of [french, english]) expect(one).not.toMatch(/€|\$|\b(?:250|500|100|200)\b/);
    // « Spotto ne vend rien » serait faux avec un abonnement : il ne vend aucune pièce.
    expect(text(termsOfUse)).toContain("Spotto ne vend aucune pièce.");
    expect(text(termsOfUseEn)).toContain("Spotto does not sell any piece.");
    for (const document of [termsOfUse, termsOfUseEn]) expect(text(document)).not.toMatch(/ne vend rien|sells nothing/);
  });

  it("politique : le compteur du mois, le statut d'abonnement conservé (sans nommer de prestataire), l'export et la suppression", () => {
    for (const policy of [text(privacyPolicy), text(privacyPolicyEn)]) {
      expect(policy).not.toMatch(/revenuecat|revenue cat/i);
    }
    // 30 décembre 2026 (formules) : « mois civil » et « aucun compteur de plus n'est enregistré » deviennent faux : le mois est celui
    // du compte, et le serveur garde ce que chaque compte utilise.
    expect(text(privacyPolicy)).toContain("compte vos recherches du jour et du mois à partir de l'historique de vos recherches, y compris les recherches que vous avez effacées pendant le mois en cours.");
    expect(text(privacyPolicy)).toContain("Spotto enregistre aussi ce que votre compte utilise chaque mois");
    expect(text(privacyPolicyEn)).toContain("Spotto also records what your account uses each month");
    for (const policy of [text(privacyPolicy), text(privacyPolicyEn)]) expect(policy).not.toMatch(/aucun compteur de plus|no other counter|ne sont pas enregistrés|counters are not stored/);
    // L'achat chez Apple : ce qui part, ce qui revient, et combien de temps c'est gardé. « Jamais après la suppression » serait faux :
    // l'achat en cours reste, sans la personne, jusqu'à la fin du mois payé (0063), pour ne pas servir deux fois.
    expect(text(privacyPolicy)).toContain("ne reçoit jamais votre moyen de paiement");
    expect(text(privacyPolicyEn)).toContain("never receives your payment method");
    expect(text(privacyPolicy)).toContain("Vos achats d'abonnement et ce que votre compte utilise chaque mois\u00a0: 13 mois après la fin du mois concerné. Si vous supprimez votre compte, tout cela est effacé, sauf l'achat d'un mois payé encore en cours\u00a0: son numéro, sa formule, ses dates et ce qui en a été utilisé restent jusqu'à la fin de ce mois, sans votre nom ni votre numéro de membre");
    expect(text(privacyPolicyEn)).toContain("Your subscription purchases and what your account uses each month: 13 months after the end of the month concerned. If you delete your account, all of this is erased, except the purchase of a paid month that is still running: its number, its plan, its dates and what was used of it stay until the end of that month, without your name or your member number");
    expect(text(privacyPolicy)).toContain("Si vous avez un abonnement, Spotto conserve son type, sa date de fin, d'où vient l'information et la date de sa dernière mise à jour");
    expect(text(privacyPolicy)).toContain("Votre statut d'abonnement : gardé tant que votre compte existe, mis à jour à chaque changement, et effacé avec votre compte.");
    expect(text(privacyPolicyEn)).toContain("If you have a subscription, Spotto keeps its type, its end date, where the information came from and the date it was last updated");
  });

  // 30 décembre 2026 : l'essayage est dans l'app aussi, et la date de retour est propre à chaque membre : jamais « le 1er du mois ».
  it("essayage : 5 essais par mois pour un compte gratuit, leur retour écrit dans l'essayage ; rien dans les conditions", () => {
    expect(JSON.stringify(privacyExtraFr.sections)).toContain("un compte gratuit a 5 essais par mois ; la date à laquelle ils reviennent est écrite dans l'essayage");
    expect(JSON.stringify(privacyExtraEn.sections)).toContain("a free account has 5 try-ons per month; the date they come back is shown in the try-on");
    for (const extra of [privacyExtraFr, privacyExtraEn]) expect(JSON.stringify(extra)).not.toMatch(/mois civil|calendar month|1er de chaque mois/);
    for (const document of [termsOfUse, termsOfUseEn]) expect(text(document)).not.toMatch(/essayage|5 essais|try-on/i);
  });
});
