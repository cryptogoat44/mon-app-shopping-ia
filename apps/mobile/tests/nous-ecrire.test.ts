import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SUPPORT_PUSH_DATA, SUPPORT_TOPICS, type SupportMessage, type SupportOverview } from "@monapp/shared-types";
import { en } from "../src/i18n/en";
import { fr } from "../src/i18n/fr";
import { setActiveLocale } from "../src/i18n";
import { ApiError } from "../src/lib/api-error";
import { ROUTE_BACK_GESTURES } from "../src/lib/back-gesture";
import { noteScreen, recentScreens, resetContactTrail } from "../src/lib/contact-trail";
import { notificationHref, notificationTarget } from "../src/lib/push-state";
import {
  detailLines,
  detailsToSend,
  keepSupportDraft,
  landedReply,
  landedThread,
  messageStamp,
  readSupportConversation,
  readSupportOverview,
  screenWord,
  SUPPORT_CLOSED,
  supportDetails,
  supportDraft,
  supportReachable,
  supportTopic,
  supportUnread,
  type SupportContext,
} from "../src/lib/support";

// « Nous écrire » (croquis validé par le fondateur le 31 décembre 2026) : écrire à l'équipe et lire sa réponse dans
// l'app. Tant que le serveur ne l'ouvre pas, « Nous contacter » reste l'e-mail d'avant.
const calls: { path: string; init?: RequestInit }[] = [];
let answers: (() => Response)[] = [];
vi.mock("../src/lib/api", () => ({
  authorizedFetch: async (path: string, init?: RequestInit) => {
    calls.push({ path, init });
    return answers.shift()!();
  },
}));
const store = await import("../src/lib/support-store");

const N = "\u00a0";
const SRC = join(import.meta.dirname, "../src");
const read = (path: string) => readFileSync(join(SRC, path), "utf8");
const json = (body: unknown) => () => new Response(JSON.stringify(body), { status: 200 });
const ID = "11111111-2222-4333-8444-555555555555";
const thread = (values: object = {}) => ({ id: ID, topic: "problem", closed: false, lastAt: "2026-12-31T08:20:00.000Z", excerpt: "Bonjour, la recherche", lastFromTeam: true, unread: true, ...values });
const context = (values: Partial<SupportContext> = {}): SupportContext => ({
  version: "1.0.3",
  build: 17,
  device: "iPhone 13, iOS 26.2",
  screens: ["spotter", "spot/result"],
  error: { text: "Recherche en pause. Réessayez plus tard.", code: "503 search_paused", at: new Date(2026, 11, 30, 11, 11).getTime() },
  ...values,
});

beforeEach(() => {
  calls.length = 0;
  answers = [];
  resetContactTrail();
  setActiveLocale("fr");
});
afterEach(() => setActiveLocale("fr"));

describe("ouvert seulement si le serveur le dit", () => {
  it("toute autre réponse : fermé, et l'e-mail reste", () => {
    for (const value of [null, undefined, "oui", {}, { open: "true" }, { open: 1, threads: "non" }]) {
      expect(readSupportOverview(value)).toEqual(SUPPORT_CLOSED);
      expect(supportReachable(readSupportOverview(value))).toBe(false);
    }
    expect(supportReachable(readSupportOverview({ open: true, threads: [] }))).toBe(true);
  });

  it("refermé, une conversation déjà commencée reste à lire ; une ligne illisible ne cache pas les autres", () => {
    const overview = readSupportOverview({ open: false, threads: [thread(), thread({ topic: "sujet_futur" }), thread({ lastAt: "hier" }), null] });
    expect(overview.threads).toHaveLength(1);
    expect(supportReachable(overview)).toBe(true);
    expect(supportUnread(overview)).toBe(true);
  });

  it("serveur plus ancien (404) : fermé ; hors ligne : l'erreur, et ce qu'on savait reste ; un autre compte repart de rien", async () => {
    answers = [json({ open: true, threads: [thread()] })];
    await store.readSupport("a");
    expect(store.knownSupport()).toMatchObject({ userId: "a", overview: { open: true } });
    answers = [
      () => {
        throw new TypeError("Network request failed");
      },
    ];
    await expect(store.readSupport("a")).rejects.toThrow();
    expect(store.knownSupport().overview.open).toBe(true);
    answers = [
      () => {
        throw new ApiError(404, { error: "not_found", message: "Route inconnue" });
      },
    ];
    expect(await store.readSupport("b")).toEqual(SUPPORT_CLOSED);
    expect(store.knownSupport()).toEqual({ userId: "b", overview: SUPPORT_CLOSED });
    expect(read("lib/use-support.ts")).toContain("overview: known ? last.overview : SUPPORT_CLOSED");
  });

  it("Réglages et l'Aide : la page si elle est ouverte, sinon l'e-mail, sous le même nom", () => {
    for (const file of ["app/(app)/settings.tsx", "app/aide.tsx"]) {
      const code = read(file);
      expect(code, file).toMatch(/supportReachable\(support\) \? \([\s\S]{0,400}\/nous-ecrire[\s\S]{0,200}\) : CONTACT_EMAIL \? \([\s\S]{0,200}<ContactEntry/);
      expect(code, file).toMatch(/(?:title|label)=\{t\.contact\.link\}/);
    }
    // Personne de connecté (l'Aide est publique) : aucune demande au serveur.
    expect(read("lib/use-support.ts")).toContain('if (!userId) return "done";');
  });
});

describe("les appels", () => {
  it("deux écrans qui relisent ensemble : un seul appel", async () => {
    answers = [json({ open: true, threads: [] })];
    await Promise.all([store.readSupport("c"), store.readSupport("c")]);
    expect(calls).toHaveLength(1);
  });

  it("ouvrir une conversation la marque lue ici aussi", async () => {
    answers = [json({ open: true, threads: [thread()] }), json({ id: ID, topic: "problem", closed: false, messages: [] })];
    await store.readSupport("d");
    await store.openSupportConversation(ID);
    expect(supportUnread(store.knownSupport().overview)).toBe(false);
  });

  it("un message part avec son sujet et ses détails ; une réponse, avec son texte seul", async () => {
    answers = [json({ id: ID }), json({ id: ID })];
    const details = detailsToSend(context(), true);
    expect(await store.sendSupportMessage("problem", "Bonjour, rien ne vient.", details)).toBe(ID);
    await store.sendSupportReply(ID, "Merci");
    expect(calls.map(({ path }) => path)).toEqual(["/api/support", `/api/support/${ID}/messages`]);
    expect(JSON.parse(String(calls[0]!.init!.body))).toEqual({ topic: "problem", body: "Bonjour, rien ne vient.", details });
    expect(JSON.parse(String(calls[1]!.init!.body))).toEqual({ body: "Merci" });
  });
});

describe("ce qui est joint", () => {
  it("part sous la forme que le serveur accepte (lib/support.ts du serveur) : le code de l'erreur, jamais sa phrase", () => {
    const details = supportDetails(context({ screens: ["feed", "vault-item/…", "spot/result"] }));
    expect(details).toEqual({ version: "1.0.3 (17)", device: "iPhone 13, iOS 26.2", screen: "feed > vault-item/… > spot/result", errorCode: "503 search_paused", errorAt: new Date(2026, 11, 30, 11, 11).toISOString() });
    expect(details.version).toMatch(/^\d{1,4}(\.\d{1,4}){1,3}( \(\d{1,6}\))?$/);
    expect(details.device).toMatch(/^[\p{L}\p{N} ,.()'-]{1,60}$/u);
    expect(details.screen).toMatch(/^[a-z…/ >-]{1,120}$/);
    expect(details.errorCode).toMatch(/^[0-9a-z_ ]{1,60}$/);
    expect(JSON.stringify(details)).not.toContain("pause.");
  });

  it("se lit en mots, comme sur le croquis", () => {
    expect(detailLines(context(), "fr")).toEqual([
      { label: "Version", value: "1.0.3 (17)" },
      { label: "iPhone", value: "iPhone 13, iOS 26.2" },
      { label: "Écrans", value: "Spotter, puis Résultats" },
      { label: "Erreur", value: `Recherche en pause, 11${N}h${N}11` },
    ]);
    setActiveLocale("en");
    expect(detailLines(context(), "en")[2]).toEqual({ label: "Screens", value: "Spotter, then Results" });
  });

  it("chaque détail envoyé est montré, et rien de plus ; « Retirer » : rien ne part", () => {
    for (const part of [{ version: null }, { device: null }, { screens: [] }, { error: null }] as Partial<SupportContext>[]) {
      const { errorAt: _, ...sent } = supportDetails(context(part));
      expect(detailLines(context(part), "fr")).toHaveLength(Object.values(sent).filter((value) => value !== null).length);
    }
    // Hors ligne : aucun code, ni envoyé ni montré.
    const offline = context({ error: { text: "Vous êtes hors ligne.", code: null, at: 0 } });
    expect(supportDetails(offline)).toMatchObject({ errorCode: null, errorAt: null });
    expect(detailLines(offline, "fr").map(({ label }) => label)).not.toContain("Erreur");
    expect(Object.values(detailsToSend(context(), false)).every((value) => value === null)).toBe(true);
  });

  it("les noms d'écran existent encore ; un écran sans nom se dit « un autre écran » ; deux pareils de suite, une fois", () => {
    const routes = new Set(Object.keys(ROUTE_BACK_GESTURES).flatMap((route) => [route, route.split("/")[0]!]));
    const tabs = ["spotter", "feed", "messages", "activite", "profile"];
    expect(Object.keys(fr.support.screens).filter((name) => !routes.has(name) && !tabs.includes(name))).toEqual([]);
    expect(screenWord("vault-item/…")).toBe("Une pièce de Mes achats");
    expect(screenWord("constructor")).toBe("Un autre écran");
    expect(detailLines(context({ screens: ["spot/video", "spot/ciblage", "spot/result"] }), "fr")[2]!.value).toBe("Recherche, puis Résultats");
  });

  it("les pages de « Nous écrire » ne sont pas dans les derniers écrans", () => {
    for (const path of ["/feed", "/settings", "/nous-ecrire", "/nous-ecrire/nouveau", `/nous-ecrire/${ID}`]) noteScreen(path);
    expect(recentScreens()).toEqual(["feed"]);
  });
});

describe("la conversation", () => {
  const now = new Date(2026, 11, 31, 12, 0);
  const message = (at: Date, fromTeam: boolean): SupportMessage => ({ id: ID, fromTeam, body: "x", at: at.toISOString() });
  it("l'heure sous chaque bulle, comme sur le croquis", () => {
    expect(messageStamp(message(new Date(2026, 11, 30, 11, 12), false), "fr", now)).toBe(`Hier, 11${N}h${N}12`);
    expect(messageStamp(message(new Date(2026, 11, 31, 9, 20), true), "fr", now)).toBe(`Spotto, 9${N}h${N}20`);
    expect(messageStamp(message(new Date(2026, 11, 30, 9, 20), true), "fr", now)).toBe(`Spotto, hier, 9${N}h${N}20`);
    expect(messageStamp(message(new Date(2026, 11, 28, 9, 20), true), "fr", now)).toBe(`Spotto, lundi, 9${N}h${N}20`);
    setActiveLocale("en");
    expect(messageStamp(message(new Date(2026, 11, 30, 9, 20), true), "en", now)).toBe(`Spotto, yesterday, 9:20${N}am`);
    expect(messageStamp(message(new Date(2026, 11, 28, 9, 20), true), "en", now)).toBe(`Spotto, Monday, 9:20${N}am`);
  });

  it("un message illisible est laissé de côté ; un sujet inconnu, rien", () => {
    const talk = readSupportConversation({ id: ID, topic: "idea", messages: [{ id: ID, fromTeam: true, body: "Merci", at: "2026-12-31T08:20:00Z" }, { id: 4 }, null] });
    expect(talk).toMatchObject({ topic: "idea", closed: false });
    expect(talk!.messages).toHaveLength(1);
    expect(readSupportConversation({ id: ID, topic: "autre", messages: [] })).toBeNull();
  });
});

describe("rien ne se perd, rien ne part deux fois", () => {
  it("ce qui est commencé reste, par compte et par sujet, et part une fois envoyé", () => {
    keepSupportDraft("a", "problem", "Bonjour");
    expect(supportDraft("a", "problem")).toBe("Bonjour");
    expect(supportDraft("a", "idea")).toBe("");
    expect(supportDraft("b", "problem")).toBe("");
    keepSupportDraft("a", "problem", "");
    expect(supportDraft("a", "problem")).toBe("");
  });

  it("un envoi resté sans réponse, mais arrivé, est reconnu", () => {
    const startedAt = Date.parse("2026-12-31T08:19:00.000Z");
    const text = "Bonjour,\n\nla recherche ne marche plus depuis ce matin.";
    const list = (values: object): SupportOverview => readSupportOverview({ open: true, threads: [thread({ lastFromTeam: false, excerpt: "Bonjour, la recherche ne…", ...values })] });
    expect(landedThread(list({}), "problem", { text, startedAt })).toBe(ID);
    expect(landedThread(list({ lastFromTeam: true }), "problem", { text, startedAt })).toBeNull();
    expect(landedThread(list({ lastAt: "2026-12-30T08:20:00.000Z" }), "problem", { text, startedAt })).toBeNull();
    expect(landedThread(list({ excerpt: "Autre chose" }), "problem", { text, startedAt })).toBeNull();
    expect(landedThread(list({}), "idea", { text, startedAt })).toBeNull();
    const talk = { id: ID, topic: "problem" as const, closed: false, messages: [{ id: ID, fromTeam: false, body: "Merci", at: "2026-12-31T08:20:00.000Z" }] };
    expect(landedReply(talk, { text: "Merci", startedAt })).toBe(true);
    expect(landedReply(talk, { text: "Merci beaucoup", startedAt })).toBe(false);
  });
});

describe("la notification d'une réponse", () => {
  it("ouvre « Nous écrire », et seulement avec les données exactes du serveur", () => {
    expect(notificationTarget(SUPPORT_PUSH_DATA)).toEqual({ kind: "support" });
    expect(notificationHref({ kind: "support" })).toBe("/nous-ecrire");
    expect(notificationTarget({ ...SUPPORT_PUSH_DATA, id: ID })?.kind).not.toBe("support");
  });

  it("app ouverte : la page déjà affichée se relit", () => {
    const seen = vi.fn();
    const stop = store.onSupportNews(seen);
    store.noteSupportNews();
    stop();
    store.noteSupportNews();
    expect(seen).toHaveBeenCalledTimes(1);
    expect(read("lib/push.ts")).toContain('if (kind === "support") noteSupportNews();');
  });
});

describe("les textes", () => {
  it("chaque sujet a son nom et ce qu'il couvre, dans les deux langues ; aucun délai de réponse n'est annoncé", () => {
    for (const catalogue of [fr, en]) {
      expect(Object.keys(catalogue.support.topics)).toEqual([...SUPPORT_TOPICS]);
      expect(JSON.stringify(catalogue.support)).not.toMatch(/\d+ ?(jour|heure|day|hour)|sous \d|within/i);
    }
    expect(supportTopic("decision")).toBe("decision");
    expect(supportTopic(["problem"])).toBeNull();
  });

  it("sous une réponse : l'équipe ne demande jamais le mot de passe", () => {
    expect(fr.support.neverPassword).toBe("Spotto ne demande jamais votre mot de passe.");
    expect(read("app/(app)/nous-ecrire/[id].tsx")).toContain("answered ? support.neverPassword");
  });
});
