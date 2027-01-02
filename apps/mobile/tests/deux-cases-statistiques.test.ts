// Point 13 de l'avocat (30 décembre 2026) : deux cases séparées et décochées,
// les statistiques d'usage (PostHog) et les pièces qui plaisent (notre serveur),
// avec ses textes mot pour mot partout où l'accord se donne.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ACCEPTED_CONSENT_VERSIONS, CONSENT_VERSIONS, type ConsentStatus } from "@monapp/shared-types";

const { consentSet } = vi.hoisted(() => {
  process.env.EXPO_PUBLIC_API_URL = "https://api.exemple.test";
  return { consentSet: vi.fn() };
});
vi.mock("../src/lib/analytics", () => ({ track: vi.fn(), setAnalyticsConsent: consentSet }));
vi.mock("../src/lib/supabase", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { access_token: "jeton" } } }) } } }));
vi.mock("../src/lib/image-file", () => ({ imageFileFromUri: vi.fn() }));

import { recordAnalyticsChoice, recordPieceTrendsChoice } from "../src/lib/api";
import { canAskQuestions, pieceTrendsShown, shouldAskAnalytics, shouldAskPieceTrends } from "../src/lib/policy-notice";
import { privacyPolicy } from "../src/legal/confidentialite";
import { privacyPolicyEn } from "../src/legal/confidentialite.en";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";

const source = (file: string) => readFileSync(join(__dirname, "../src", file), "utf8");
const plain = (text: string) => text.replace(/\u00a0/g, " ");
const status = (type: ConsentStatus["type"], fields: Partial<ConsentStatus> = {}): ConsentStatus => ({ type, grantedAt: null, decidedAt: null, version: null, isCurrent: false, ...fields });
const NOW = "2026-12-30T10:00:00Z";

describe("les textes", () => {
  it("français : mot pour mot ceux de l'avocat, à l'inscription, dans le message discret et sous l'interrupteur", () => {
    expect(plain(fr.legal.analyticsPrompt)).toBe(
      "Facultatif : partager des statistiques d'usage pour améliorer Spotto. Notre prestataire PostHog les reçoit. Vous pouvez retirer votre accord à tout moment dans Réglages."
    );
    expect(plain(fr.legal.pieceTrendsConsent)).toBe(
      "Facultatif : nous aider à savoir quelles pièces plaisent. Quand vous cherchez une pièce, ouvrez une boutique, ajoutez ou retirez une Envie, ou signalez un achat, Spotto note le jour, l'action, la pièce, sa marque, sa catégorie, son prix et le pays réglé sur votre téléphone. Pour une recherche, c'est la première pièce proposée. Ces informations sont rattachées à votre compte. Jamais vos photos, vos mots, la boutique ni l'heure. Le détail est effacé après 3 mois, ou dès que vous retirez votre accord dans Réglages. Les tendances par mois, sans lien avec un compte, sont conservées."
    );
  });

  it("anglais : les mêmes informations", () => {
    expect(en.legal.analyticsPrompt).toMatch(/^Optional: .*PostHog.*Settings\.$/);
    for (const part of ["Optional", "search", "shop", "Wish", "purchase", "the day", "brand", "category", "price", "country", "first piece", "linked to your account", "Never your photos, your words, the shop or the time", "3 months", "withdraw", "trends"]) expect(en.legal.pieceTrendsConsent, part).toContain(part);
  });

  it("chaque case a sa version ; l'accord d'avant aux statistiques d'usage reste valable, pour elles seules", () => {
    expect(ACCEPTED_CONSENT_VERSIONS.analytics).toEqual(["statistiques-2026-09-30", CONSENT_VERSIONS.analytics]);
    expect(ACCEPTED_CONSENT_VERSIONS.piece_trends).toEqual([CONSENT_VERSIONS.piece_trends]);
  });
});

describe("à qui la question est posée", () => {
  it("pièces qui plaisent : seulement si le serveur la propose, et une seule fois ; sinon rien, serveur plus ancien compris", () => {
    expect(shouldAskPieceTrends([status("piece_trends", { offered: true })])).toBe(true);
    expect(shouldAskPieceTrends([status("piece_trends", { offered: true, decidedAt: NOW })])).toBe(false);
    for (const statuses of [[], [status("piece_trends")], [status("piece_trends", { offered: false })]]) {
      expect(shouldAskPieceTrends(statuses)).toBe(false);
      expect(pieceTrendsShown(statuses)).toBe(false);
    }
    // Déjà acceptée, puis plus proposée : toujours retirable dans Réglages, jamais redemandée.
    const given = [status("piece_trends", { offered: false, grantedAt: NOW, decidedAt: NOW, isCurrent: true })];
    expect([pieceTrendsShown(given), shouldAskPieceTrends(given)]).toEqual([true, false]);
  });

  it("un choix sur l'une ne répond pas pour l'autre", () => {
    const statuses = [status("analytics", { decidedAt: NOW }), status("piece_trends", { offered: true })];
    expect([shouldAskAnalytics(statuses), shouldAskPieceTrends(statuses)]).toEqual([false, true]);
    const other = [status("analytics"), status("piece_trends", { offered: true, decidedAt: NOW, grantedAt: NOW, isCurrent: true })];
    expect([shouldAskAnalytics(other), shouldAskPieceTrends(other)]).toEqual([true, false]);
  });

  it("une question à la fois : jamais les deux à la même ouverture ; jamais les pièces à l'inscription, où l'âge n'est pas connu", () => {
    expect(source("components/app-notices.tsx")).toContain('next.push("analytics");\n        else if (settledIn && shouldAskPieceTrends(statuses)) next.push("pieces");');
    for (const screen of ["app/sign-up.tsx", "app/complete-profile.tsx"]) expect(source(screen), screen).not.toMatch(/pieceTrends|piece_trends/i);
  });

  // Demande du fondateur du 1er janvier 2027 : rien de facultatif à l'inscription, ni pendant les trois premiers jours.
  it("jamais à l'inscription, ni à la dernière étape, ni pendant les trois premiers jours du compte", () => {
    for (const screen of ["app/sign-up.tsx", "app/complete-profile.tsx"]) expect(source(screen), screen).not.toMatch(/analytics|CheckboxRow/i);
    const created = Date.parse("2027-01-01T10:00:00Z");
    const day = 24 * 60 * 60_000;
    expect([0, 1, 2.9, 3, 30].map((days) => canAskQuestions("2027-01-01T10:00:00Z", created + days * day))).toEqual([false, false, false, true, true]);
    // Date inconnue ou illisible : rien n'est demandé.
    for (const unknown of [null, undefined, "", "hier"]) expect(canAskQuestions(unknown, created + 30 * day)).toBe(false);
    expect(source("components/app-notices.tsx")).toContain("const settledIn = canAskQuestions(createdAt, Date.now());");
  });
});

describe("ce qui part au serveur", () => {
  const sent: unknown[] = [];
  beforeEach(() => {
    sent.length = 0;
    consentSet.mockClear();
    vi.stubGlobal("fetch", async (_url: unknown, init?: { body?: string }) => {
      if (init?.body) sent.push(JSON.parse(init.body));
      return new Response(null, { status: 204 });
    });
  });

  it("chaque choix ne parle que de sa case ; celui des pièces ne touche pas à PostHog", async () => {
    await recordPieceTrendsChoice(true);
    await recordPieceTrendsChoice(false);
    expect(sent).toEqual([true, false].map((granted) => ({ consents: [{ type: "piece_trends", version: CONSENT_VERSIONS.piece_trends, granted }] })));
    expect(consentSet).not.toHaveBeenCalled();
    sent.length = 0;
    await recordAnalyticsChoice(true);
    expect(sent).toEqual([{ consents: [{ type: "analytics", version: CONSENT_VERSIONS.analytics, granted: true }] }]);
    expect(consentSet).toHaveBeenLastCalledWith(true);
  });
});

describe("la politique de confidentialité (points 11, 15, 18 et 19)", () => {
  const text = (doc: typeof privacyPolicy) => doc.sections.flatMap((section) => section.blocks.flat()).join("\n");

  it("français : les phrases de l'avocat, et plus aucune trace des anciennes", () => {
    for (const phrase of [
      "Ouvrir les liens vers les marchands et repérer les pannes : notre intérêt légitime. Comprendre quelles pièces intéressent : votre consentement.",
      "Ces statistiques ne sont pas vendues. Seuls nos hébergeurs les stockent pour nous.",
      "Si un réseau d'affiliation nous signale un achat, nous notons seulement la date. Les statistiques sur les pièces sont rattachées à votre compte.",
      "3 mois, ou dès que vous retirez votre accord ou supprimez votre compte. Les tendances déjà calculées, sans lien avec votre compte, restent.",
      "Effacer une recherche n'efface pas ce détail : retirez votre accord pour l'effacer aussitôt.",
      "Une copie peut rester un temps dans les sauvegardes de notre hébergeur, quand il en garde,",
      "nous referions les effacements demandés depuis.",
    ]) expect(text(privacyPolicy), phrase).toContain(phrase);
    for (const gone of ["user agent", "Mesurer les clics", "immédiatement et définitivement"]) expect(text(privacyPolicy), gone).not.toContain(gone);
  });

  it("anglais : la même chose", () => {
    for (const phrase of ["Opening links to retailers and spotting failures: our legitimate interest. Understanding which pieces are of interest: your consent.", "These statistics are not sold. Only our hosting providers store them for us.", "we only note the date", "3 months, or as soon as you withdraw your consent or delete your account.", "A copy may remain for a while in our hosting provider's backups, when it keeps any,", "we would redo the erasures requested since then."]) expect(text(privacyPolicyEn), phrase).toContain(phrase);
    for (const gone of ["user agent", "Measuring clicks", "immediately and permanently"]) expect(text(privacyPolicyEn), gone).not.toContain(gone);
  });
});
